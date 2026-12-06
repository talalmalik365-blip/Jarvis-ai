# JARVIS Custom Backend

A self-owned Node.js API service for the JARVIS web and Android clients. It uses SQLite for persistence and keeps AI provider secrets on the server (never in browser or APK code).

## Run locally

Requires Node.js 22.5+.

```bash
cd backend
cp .env.example .env
# Set JWT_SECRET to a random string of 32+ characters.
# Add GROQ_API_KEY and/or GEMINI_API_KEY for AI replies.
npm install
npm start
```

Health check: `GET /health`.

## Environment

- `PORT`: HTTP port (default 8787)
- `JWT_SECRET`: required, 32+ characters
- `DB_PATH`: SQLite database path (default ./jarvis.sqlite)
- `GROQ_API_KEY`: optional primary model provider
- `GEMINI_API_KEY`: optional fallback provider
- `CORS_ORIGIN`: comma-separated allowed browser origins

## API

- `POST /v1/auth/register` and `POST /v1/auth/login`
- `GET /v1/me`
- `POST /v1/chat` (Groq primary, Gemini fallback)
- `GET/DELETE /v1/messages`
- `POST /v1/devices/pair-code`, `POST /v1/devices/pair`, `GET /v1/devices`
- `GET/POST /v1/reminders`, `DELETE /v1/reminders/:id`

All /v1 routes except auth register/login require `Authorization: Bearer <token>`.

## Privacy and security notes

- PERSONAL mode is not written to message history and does not load saved history.
- Passwords are stored as scrypt hashes; auth uses signed JWTs.
- Provider keys are read only from server environment variables.
- Pair codes expire after five minutes and are single-use.
- This first backend foundation does not yet deliver push notifications, WebRTC calls, background reminder delivery, social-app integrations, or a complete production hardening pass. Those require subsequent client and service work.
- Use HTTPS, persistent disk for the SQLite file, backups, request rate limiting, and a managed secret store before exposing this service publicly.
