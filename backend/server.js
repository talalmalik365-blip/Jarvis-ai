import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const app = express();
const PORT = Number(process.env.PORT || 8787);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be set to a random value of at least 32 characters.');
  process.exit(1);
}
const db = new DatabaseSync(process.env.DB_PATH || './jarvis.sqlite');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mode TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT NOT NULL, paired_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pairing_codes(code TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, remind_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL);
`);
app.use(helmet());
app.use(cors({ origin(origin, cb) {
  const allowed = (process.env.CORS_ORIGIN || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!origin || allowed.length === 0 || allowed.includes(origin)) return cb(null, true);
  return cb(new Error('Origin not allowed'));
}}));
app.use(express.json({ limit: '1mb' }));
const now = () => new Date().toISOString();
const hashPassword = (password, salt = randomBytes(16).toString('hex')) =>
  salt + ':' + scryptSync(password, salt, 64).toString('hex');
const verifyPassword = (password, stored) => {
  const [salt, hash] = stored.split(':');
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};
const auth = (req, res, next) => {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Authentication required' }); }
};
const clean = v => typeof v === 'string' ? v.trim() : '';
app.get('/health', (_req, res) => res.json({ service: 'JARVIS API', status: 'ok', version: '1.0.0', time: now() }));

app.post('/v1/auth/register', (req, res) => {
  const email = clean(req.body.email).toLowerCase();
  const password = clean(req.body.password);
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 10)
    return res.status(400).json({ error: 'Valid email and password (10+ characters) required' });
  const id = randomUUID();
  try {
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, email, hashPassword(password), now());
    const token = jwt.sign({ sub: id, email }, JWT_SECRET, { expiresIn: '30d' });
    res.status(201).json({ token, user: { id, email } });
  } catch { res.status(409).json({ error: 'Account already exists' }); }
});
app.post('/v1/auth/login', (req, res) => {
  const email = clean(req.body.email).toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!row || !verifyPassword(clean(req.body.password), row.password_hash))
    return res.status(401).json({ error: 'Invalid email or password' });
  res.json({ token: jwt.sign({ sub: row.id, email }, JWT_SECRET, { expiresIn: '30d' }), user: { id: row.id, email } });
});
app.get('/v1/me', auth, (req, res) => res.json({ id: req.user.sub, email: req.user.email }));

app.get('/v1/messages', auth, (req, res) => {
  const mode = clean(req.query.mode);
  const rows = mode
    ? db.prepare('SELECT id,mode,role,content,created_at FROM messages WHERE user_id=? AND mode=? ORDER BY created_at DESC LIMIT 100').all(req.user.sub, mode)
    : db.prepare('SELECT id,mode,role,content,created_at FROM messages WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(req.user.sub);
  res.json({ messages: rows.reverse() });
});
app.delete('/v1/messages', auth, (req, res) => {
  const mode = clean(req.query.mode);
  if (mode === 'PERSONAL') return res.json({ deleted: 0, note: 'Personal mode is never stored.' });
  const result = mode
    ? db.prepare('DELETE FROM messages WHERE user_id=? AND mode=?').run(req.user.sub, mode)
    : db.prepare('DELETE FROM messages WHERE user_id=?').run(req.user.sub);
  res.json({ deleted: result.changes });
});

app.post('/v1/chat', auth, async (req, res) => {
  const mode = clean(req.body.mode).toUpperCase() || 'JARVIS';
  const prompt = clean(req.body.message);
  if (!prompt || prompt.length > 12000) return res.status(400).json({ error: 'Message is required (max 12,000 characters)' });
  const personal = mode === 'PERSONAL';
  const history = personal ? [] : db.prepare('SELECT role,content FROM messages WHERE user_id=? AND mode=? ORDER BY created_at DESC LIMIT 20').all(req.user.sub, mode).reverse();
  const system = 'You are JARVIS, a helpful personal assistant. Be concise, capable, and honest about actions you cannot perform. Never claim a task was completed unless a connected tool confirms it. Current mode: ' + mode + '.';
  let reply, provider;
  if (process.env.GROQ_API_KEY) {
    try {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + process.env.GROQ_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'llama-3.3-70b-versatile', messages: [{role:'system',content:system}, ...history, {role:'user',content:prompt}], temperature:0.6 })
      });
      if (!r.ok) throw new Error('Groq HTTP ' + r.status);
      const data = await r.json(); reply = data.choices?.[0]?.message?.content; provider = 'groq';
    } catch (e) { console.warn('Groq unavailable:', e.message); }
  }
  if (!reply && process.env.GEMINI_API_KEY) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(process.env.GEMINI_API_KEY), {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ contents: [...history.map(x => ({role:x.role === 'assistant' ? 'model' : 'user',parts:[{text:x.content}]})), {role:'user',parts:[{text:system+'\n\n'+prompt}]}] })
    });
    if (!r.ok) return res.status(502).json({ error: 'AI providers unavailable', detail: 'Check configured provider keys' });
    const data = await r.json(); reply = data.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join(''); provider = 'gemini';
  }
  if (!reply) return res.status(503).json({ error: 'No AI provider configured. Add GROQ_API_KEY or GEMINI_API_KEY to backend environment.' });
  if (!personal) {
    const insert = db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)');
    insert.run(randomUUID(), req.user.sub, mode, 'user', prompt, now());
    insert.run(randomUUID(), req.user.sub, mode, 'assistant', reply, now());
  }
  res.json({ reply, provider, stored: !personal, mode });
});

app.post('/v1/devices/pair-code', auth, (req, res) => {
  const code = randomBytes(3).toString('hex').toUpperCase();
  db.prepare('INSERT INTO pairing_codes VALUES(?,?,?)').run(code, req.user.sub, Date.now() + 5*60*1000);
  res.json({ code, expiresInSeconds: 300 });
});
app.post('/v1/devices/pair', auth, (req, res) => {
  const code = clean(req.body.code).toUpperCase();
  const row = db.prepare('SELECT * FROM pairing_codes WHERE code=? AND expires_at>?').get(code, Date.now());
  if (!row || row.user_id !== req.user.sub) return res.status(400).json({ error: 'Invalid or expired pairing code' });
  db.prepare('DELETE FROM pairing_codes WHERE code=?').run(code);
  const id = randomUUID();
  db.prepare('INSERT INTO devices VALUES(?,?,?,?)').run(id, req.user.sub, clean(req.body.label) || 'JARVIS device', now());
  res.status(201).json({ device: { id, label: clean(req.body.label) || 'JARVIS device' } });
});
app.get('/v1/devices', auth, (req, res) => res.json({ devices: db.prepare('SELECT id,label,paired_at FROM devices WHERE user_id=?').all(req.user.sub) }));

app.get('/v1/reminders', auth, (req, res) => res.json({ reminders: db.prepare('SELECT * FROM reminders WHERE user_id=? ORDER BY remind_at ASC LIMIT 100').all(req.user.sub) }));
app.post('/v1/reminders', auth, (req, res) => {
  const title = clean(req.body.title), date = new Date(req.body.remindAt);
  if (!title || Number.isNaN(date.getTime()) || date <= new Date()) return res.status(400).json({ error: 'Future remindAt date and title required' });
  const id = randomUUID();
  db.prepare('INSERT INTO reminders(id,user_id,title,remind_at,status,created_at) VALUES(?,?,?,?,?,?)').run(id, req.user.sub, title, date.toISOString(), 'pending', now());
  res.status(201).json({ id, title, remindAt: date.toISOString(), status: 'pending' });
});
app.delete('/v1/reminders/:id', auth, (req, res) => {
  const result = db.prepare('DELETE FROM reminders WHERE id=? AND user_id=?').run(req.params.id, req.user.sub);
  res.json({ deleted: result.changes });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});
app.listen(PORT, '0.0.0.0', () => console.log('JARVIS API listening on ' + PORT));
