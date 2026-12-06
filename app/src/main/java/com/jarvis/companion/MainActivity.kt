package com.jarvis.companion

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private val bg = Color.rgb(7, 15, 29)
    private val cyan = Color.rgb(80, 220, 255)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = bg
        window.navigationBarColor = bg

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(28, 54, 28, 28)
            setBackgroundColor(bg)
        }

        root.addView(TextView(this).apply {
            text = "J.A.R.V.I.S"
            textSize = 34f
            setTextColor(cyan)
            letterSpacing = 0.12f
        })
        root.addView(TextView(this).apply {
            text = "PERSONAL AI COMPANION"
            textSize = 12f
            letterSpacing = 0.18f
            setTextColor(Color.LTGRAY)
            setPadding(0, 4, 0, 34)
        })
        root.addView(TextView(this).apply {
            text = "CHROMEBOOK  •  NOT PAIRED"
            textSize = 13f
            setTextColor(Color.rgb(255, 190, 90))
            setPadding(0, 8, 0, 28)
        })

        addAction(root, "PAIR WITH CHROMEBOOK") {
            toast("Pairing service needs the JARVIS server to be configured.")
        }
        addAction(root, "VOICE CALL") {
            requestAudioPermissions()
            toast("Voice calling becomes available after device pairing and server setup.")
        }
        addAction(root, "REMINDERS") {
            toast("Reminder sync will be enabled after server setup.")
        }
        addAction(root, "PERMISSION REQUESTS") {
            toast("No pending permission requests.")
        }

        root.addView(TextView(this).apply {
            text = "SECURE COMPANION  •  VERSION 0.1.0\nConnect a JARVIS server to enable live features."
            textSize = 11f
            setTextColor(Color.GRAY)
            setPadding(0, 34, 0, 0)
        })
        setContentView(root)
    }

    private fun addAction(root: LinearLayout, label: String, action: () -> Unit) {
        val button = Button(this).apply {
            text = label
            textSize = 13f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.rgb(18, 49, 75))
            isAllCaps = false
            setOnClickListener { action() }
        }
        val params = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = 14 }
        root.addView(button, params)
    }

    private fun requestAudioPermissions() {
        val permissions = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) permissions.add(Manifest.permission.POST_NOTIFICATIONS)
        val missing = permissions.filter {
            checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) requestPermissions(missing.toTypedArray(), 100)
    }

    private fun toast(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
}
