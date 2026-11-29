package com.cloudwatchdashboard

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class NotificationBridgeModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val CHANNEL_ID = "critical_alerts"
        const val CHANNEL_NAME = "Alertas Criticos de Infraestrutura"
    }

    override fun getName(): String = "NotificationBridgeModule"

    private fun ensureHighPriorityChannel(manager: NotificationManager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val existing = manager.getNotificationChannel(CHANNEL_ID)
            if (existing != null) return

            val defaultSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()

            val channel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Alertas criticos e avisos operacionais multi-cloud do CloudWatch Dashboard"
                enableLights(true)
                lightColor = Color.parseColor("#EF4444")
                enableVibration(true)
                vibrationPattern = longArrayOf(0L, 300L, 150L, 300L)
                setSound(defaultSoundUri, audioAttributes)
            }
            manager.createNotificationChannel(channel)
        }
    }

    @ReactMethod
    fun ensureChannel(promise: Promise) {
        try {
            val manager =
                reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            ensureHighPriorityChannel(manager)
            promise.resolve(CHANNEL_ID)
        } catch (e: Exception) {
            promise.reject("CHANNEL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun displayHighPriorityNotification(payload: ReadableMap, promise: Promise) {
        try {
            val manager =
                reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            ensureHighPriorityChannel(manager)

            val title = if (payload.hasKey("title")) {
                payload.getString("title") ?: "Alerta Critico CloudWatch"
            } else {
                "Alerta Critico CloudWatch"
            }
            val body = if (payload.hasKey("body")) {
                payload.getString("body") ?: "Anomalia operacional detectada na infraestrutura."
            } else {
                "Anomalia operacional detectada na infraestrutura."
            }
            val severity = if (payload.hasKey("severity")) {
                payload.getString("severity") ?: "CRITICAL"
            } else {
                "CRITICAL"
            }
            val rawId = if (payload.hasKey("id")) {
                payload.getString("id") ?: System.currentTimeMillis().toString()
            } else {
                System.currentTimeMillis().toString()
            }

            val launchIntent = Intent(reactContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("alertId", rawId)
            }
            val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pendingIntent = PendingIntent.getActivity(
                reactContext,
                rawId.hashCode(),
                launchIntent,
                pendingFlags
            )

            val accentColor = if (severity == "CRITICAL") {
                Color.parseColor("#DC2626")
            } else {
                Color.parseColor("#D97706")
            }

            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val notification = NotificationCompat.Builder(reactContext, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setSound(soundUri)
                .setVibrate(longArrayOf(0L, 300L, 150L, 300L))
                .setColor(accentColor)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .build()

            val notificationId = (rawId.hashCode() and 0x7FFFFFFF).coerceAtLeast(1001)
            manager.notify(notificationId, notification)

            val result = Arguments.createMap().apply {
                putInt("notificationId", notificationId)
                putString("channelId", CHANNEL_ID)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("NOTIFY_ERROR", "Falha ao exibir notificacao nativa: ${e.message}", e)
        }
    }
}
