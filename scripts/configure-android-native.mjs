import fs from 'node:fs';
import path from 'node:path';

const APP_PACKAGE = 'com.familydeen.chat';
const PACKAGE_DIR_PARTS = APP_PACKAGE.split('.');

const REQUIRED_ANDROID_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  'android.permission.USE_FULL_SCREEN_INTENT',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.FOREGROUND_SERVICE_CAMERA',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.READ_MEDIA_AUDIO',
  'android.permission.READ_MEDIA_VIDEO',
];

const SCOPED_LEGACY_PERMISSIONS = [
  {
    name: 'android.permission.READ_EXTERNAL_STORAGE',
    tag: '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  },
  {
    name: 'android.permission.WRITE_EXTERNAL_STORAGE',
    tag: '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  },
];

const MESSAGING_SERVICE_REMOVE_MARKER =
  '<service android:name="com.capacitorjs.plugins.pushnotifications.MessagingService" tools:node="remove" />';

const KEEP_ALIVE_SERVICE_TAG =
  '<service android:name=".KeepAliveForegroundService" android:exported="false" android:foregroundServiceType="mediaPlayback|microphone|camera" />';

const KEEP_ALIVE_FOREGROUND_SERVICE_JAVA = `package ${APP_PACKAGE};

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

public class KeepAliveForegroundService extends Service {
    public static final String ACTION_START_OR_UPDATE = "${APP_PACKAGE}.ACTION_KEEP_ALIVE_START";
    public static final String ACTION_STOP = "${APP_PACKAGE}.ACTION_KEEP_ALIVE_STOP";

    public static final String EXTRA_MODE = "mode";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_CALL_TYPE = "callType";
    public static final String EXTRA_RINGING = "ringing";

    private static final String CHANNEL_ID = "family_deen_background_session";
    private static final int NOTIFICATION_ID = 41088;

    private PowerManager.WakeLock partialWakeLock;
    private WifiManager.WifiLock wifiLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;
    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        // Maintain graceful playback/call continuity without abrupt drops
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            releaseLocksAndAudioFocus();
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        String mode = intent != null && intent.getStringExtra(EXTRA_MODE) != null
            ? intent.getStringExtra(EXTRA_MODE)
            : "media";
        String title = intent != null && intent.getStringExtra(EXTRA_TITLE) != null
            ? intent.getStringExtra(EXTRA_TITLE)
            : ("call".equals(mode) ? "Family Deen Call" : "Family Deen Audio");
        String subtitle = intent != null && intent.getStringExtra(EXTRA_SUBTITLE) != null
            ? intent.getStringExtra(EXTRA_SUBTITLE)
            : ("call".equals(mode) ? "Call active in background" : "Playing audio in background");
        String callType = intent != null && intent.getStringExtra(EXTRA_CALL_TYPE) != null
            ? intent.getStringExtra(EXTRA_CALL_TYPE)
            : "voice";
        boolean ringing = intent != null && intent.getBooleanExtra(EXTRA_RINGING, false);

        acquireLocks();
        configureAudioFocus(mode, ringing);

        Notification notification = buildOngoingNotification(mode, title, subtitle);
        startForegroundCompat(notification, mode, callType);

        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        releaseLocksAndAudioFocus();
        stopForegroundCompat();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Background Audio & Calls",
                    NotificationManager.IMPORTANCE_LOW
                );
                channel.setDescription("Keeps Quran/Hadith audio and voice/video calls active while screen is locked.");
                channel.setShowBadge(false);
                channel.setSound(null, null);
                nm.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildOngoingNotification(String mode, String title, String subtitle) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags);

        int iconRes = getApplicationInfo().icon;
        if (iconRes == 0) {
            iconRes = android.R.drawable.ic_lock_silent_mode_off;
        }

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setSilent(true)
            .setCategory("call".equals(mode) ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_TRANSPORT)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }

    private void startForegroundCompat(Notification notification, String mode, String callType) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if ("call".equals(mode) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    boolean hasMic = ContextCompat.checkSelfPermission(
                        this,
                        Manifest.permission.RECORD_AUDIO
                    ) == PackageManager.PERMISSION_GRANTED;
                    boolean hasCam = ContextCompat.checkSelfPermission(
                        this,
                        Manifest.permission.CAMERA
                    ) == PackageManager.PERMISSION_GRANTED;

                    if (hasMic) {
                        serviceType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                    }
                    if ("video".equals(callType) && hasCam) {
                        serviceType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                    }
                }
                startForeground(NOTIFICATION_ID, notification, serviceType);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Throwable ignored) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            } catch (Throwable innerIgnored) {
                // Non-fatal fallback
            }
        }
    }

    private void stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                @SuppressWarnings("deprecation")
                boolean remove = true;
                stopForeground(remove);
            }
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private void acquireLocks() {
        try {
            if (partialWakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    partialWakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "${APP_PACKAGE}:BackgroundMediaCallLock"
                    );
                    partialWakeLock.setReferenceCounted(false);
                }
            }
            if (partialWakeLock != null && !partialWakeLock.isHeld()) {
                partialWakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Throwable ignored) {
        }

        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int lockType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(lockType, "${APP_PACKAGE}:BackgroundWifiLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Throwable ignored) {
        }
    }

    private void configureAudioFocus(String mode, boolean ringing) {
        if (audioManager == null) return;
        try {
            if ("call".equals(mode)) {
                audioManager.setMode(ringing ? AudioManager.MODE_NORMAL : AudioManager.MODE_IN_COMMUNICATION);
            } else {
                audioManager.setMode(AudioManager.MODE_NORMAL);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                int usage = "call".equals(mode)
                    ? (ringing ? AudioAttributes.USAGE_NOTIFICATION_RINGTONE : AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    : AudioAttributes.USAGE_MEDIA;
                int contentType = "call".equals(mode)
                    ? (ringing ? AudioAttributes.CONTENT_TYPE_SONIFICATION : AudioAttributes.CONTENT_TYPE_SPEECH)
                    : AudioAttributes.CONTENT_TYPE_SPEECH;
                int focusGain = "call".equals(mode)
                    ? AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                    : AudioManager.AUDIOFOCUS_GAIN;

                if (audioFocusRequest != null && hasAudioFocus) {
                    audioManager.abandonAudioFocusRequest(audioFocusRequest);
                    hasAudioFocus = false;
                }
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(usage)
                    .setContentType(contentType)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(focusGain)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(focusChangeListener)
                    .build();
                int res = audioManager.requestAudioFocus(audioFocusRequest);
                hasAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            } else {
                @SuppressWarnings("deprecation")
                int res = audioManager.requestAudioFocus(
                    focusChangeListener,
                    "call".equals(mode) ? AudioManager.STREAM_VOICE_CALL : AudioManager.STREAM_MUSIC,
                    "call".equals(mode) ? AudioManager.AUDIOFOCUS_GAIN_TRANSIENT : AudioManager.AUDIOFOCUS_GAIN
                );
                hasAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            }
        } catch (Throwable ignored) {
        }
    }

    private void releaseLocksAndAudioFocus() {
        try {
            if (partialWakeLock != null && partialWakeLock.isHeld()) {
                partialWakeLock.release();
            }
        } catch (Throwable ignored) {
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Throwable ignored) {
        }
        try {
            if (audioManager != null) {
                audioManager.setMode(AudioManager.MODE_NORMAL);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    if (audioFocusRequest != null) {
                        audioManager.abandonAudioFocusRequest(audioFocusRequest);
                        audioFocusRequest = null;
                    }
                } else {
                    @SuppressWarnings("deprecation")
                    int ignoredRes = audioManager.abandonAudioFocus(focusChangeListener);
                }
            }
            hasAudioFocus = false;
        } catch (Throwable ignored) {
        }
    }
}
`;

const SCREEN_SECURITY_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.util.List;

@CapacitorPlugin(name = "ScreenSecurity")
public class ScreenSecurityPlugin extends Plugin {
    private void applySecureScreenFlag(final boolean secure, final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            JSObject result = new JSObject();
            result.put("secure", secure);
            call.resolve(result);
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                if (secure) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            } catch (Throwable ignored) {
                // Non-fatal window flag failure
            }
            JSObject result = new JSObject();
            result.put("secure", secure);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void enable(PluginCall call) {
        applySecureScreenFlag(true, call);
    }

    @PluginMethod
    public void disable(PluginCall call) {
        applySecureScreenFlag(false, call);
    }

    @PluginMethod
    public void setSecureScreen(PluginCall call) {
        Boolean secureVal = call.getBoolean("secure", false);
        final boolean secure = Boolean.TRUE.equals(secureVal);
        applySecureScreenFlag(secure, call);
    }

    @PluginMethod
    public void isFirebasePushAvailable(PluginCall call) {
        boolean configured = false;
        try {
            Context ctx = getContext();
            if (ctx != null) {
                int resId = ctx.getResources().getIdentifier(
                    "google_app_id",
                    "string",
                    ctx.getPackageName()
                );
                if (resId != 0) {
                    String googleAppId = ctx.getString(resId);
                    if (googleAppId != null && !googleAppId.trim().isEmpty()) {
                        Class<?> firebaseAppClass = Class.forName("com.google.firebase.FirebaseApp");
                        Method getAppsMethod = firebaseAppClass.getMethod("getApps", Context.class);
                        Object appsObj = getAppsMethod.invoke(null, ctx);
                        if (appsObj instanceof List<?>) {
                            configured = !((List<?>) appsObj).isEmpty();
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            configured = false;
        }
        JSObject result = new JSObject();
        result.put("available", configured);
        call.resolve(result);
    }

    @PluginMethod
    public void setBackgroundSessionState(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        String mode = call.getString("mode", "media");
        String title = call.getString("title", "Family Deen Chat");
        String subtitle = call.getString("subtitle", "Active in background");
        String callType = call.getString("callType", "voice");
        boolean ringing = Boolean.TRUE.equals(call.getBoolean("ringing", false));

        boolean isCall = "call".equals(mode);
        Activity activity = getActivity();
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setKeepWebViewAliveState(active, isCall);
        }

        Context ctx = getContext();
        if (ctx != null) {
            try {
                Intent serviceIntent = new Intent(ctx, KeepAliveForegroundService.class);
                if (active) {
                    serviceIntent.setAction(KeepAliveForegroundService.ACTION_START_OR_UPDATE);
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_MODE, isCall ? "call" : "media");
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_TITLE, title);
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_SUBTITLE, subtitle);
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_CALL_TYPE, callType);
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_RINGING, ringing);
                    ContextCompat.startForegroundService(ctx, serviceIntent);
                } else {
                    serviceIntent.setAction(KeepAliveForegroundService.ACTION_STOP);
                    ctx.stopService(serviceIntent);
                }
            } catch (Throwable ignored) {
                // Non-fatal if OS restricts background service start from certain states
            }
        }

        JSObject result = new JSObject();
        result.put("active", active);
        call.resolve(result);
    }

    @PluginMethod
    public void saveMediaToDownloads(PluginCall call) {
        String base64Data = call.getString("base64Data");
        String fileName = call.getString("fileName", "family-deen-file");
        String mimeType = call.getString("mimeType", "application/octet-stream");

        if (base64Data == null || base64Data.trim().isEmpty()) {
            call.reject("Missing file data.");
            return;
        }

        String pureBase64 = base64Data;
        int commaIdx = pureBase64.indexOf(',');
        if (commaIdx != -1) {
            pureBase64 = pureBase64.substring(commaIdx + 1);
        }

        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Android context unavailable.");
            return;
        }

        try {
            byte[] bytes = Base64.decode(pureBase64, Base64.DEFAULT);
            String safeName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
            String lowerMime = mimeType != null ? mimeType.toLowerCase() : "application/octet-stream";
            boolean isImage = lowerMime.startsWith("image/");
            boolean isVideo = lowerMime.startsWith("video/");
            boolean isAudio = lowerMime.startsWith("audio/");

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = ctx.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, lowerMime);

                Uri collection;
                String relPath;
                if (isImage) {
                    collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    relPath = Environment.DIRECTORY_PICTURES + "/FamilyDeenChat";
                } else if (isVideo) {
                    collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                    relPath = Environment.DIRECTORY_MOVIES + "/FamilyDeenChat";
                } else if (isAudio) {
                    collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    relPath = Environment.DIRECTORY_MUSIC + "/FamilyDeenChat";
                } else {
                    collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    relPath = Environment.DIRECTORY_DOWNLOADS + "/FamilyDeenChat";
                }
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, relPath);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri itemUri = resolver.insert(collection, values);
                if (itemUri == null) {
                    call.reject("Failed to create MediaStore destination.");
                    return;
                }
                try (OutputStream out = resolver.openOutputStream(itemUri)) {
                    if (out == null) {
                        call.reject("Failed to open destination stream.");
                        return;
                    }
                    out.write(bytes);
                    out.flush();
                }
                values.clear();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, values, null, null);

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("uri", itemUri.toString());
                result.put("location", relPath + "/" + safeName);
                call.resolve(result);
                return;
            }

            File targetDir = Environment.getExternalStoragePublicDirectory(
                isImage ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS
            );
            File appDir = new File(targetDir, "FamilyDeenChat");
            if (!appDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                appDir.mkdirs();
            }
            File outFile = new File(appDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            MediaScannerConnection.scanFile(
                ctx,
                new String[]{ outFile.getAbsolutePath() },
                new String[]{ lowerMime },
                null
            );

            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("uri", outFile.toURI().toString());
            result.put("location", outFile.getAbsolutePath());
            call.resolve(result);
        } catch (Throwable err) {
            call.reject("Unable to save file: " + err.getMessage());
        }
    }
}
`;

const MAIN_ACTIVITY_JAVA = `package ${APP_PACKAGE};

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private volatile boolean keepWebViewAliveInBackground = false;

    private static class FamilyDeenWebChromeClient extends BridgeWebChromeClient {
        private final Bridge bridgeRef;

        FamilyDeenWebChromeClient(Bridge bridge) {
            super(bridge);
            this.bridgeRef = bridge;
        }

        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            if (request == null || bridgeRef == null || bridgeRef.getActivity() == null) {
                super.onPermissionRequest(request);
                return;
            }
            String[] resources = request.getResources();
            if (resources == null || resources.length == 0) {
                super.onPermissionRequest(request);
                return;
            }

            List<String> needed = new ArrayList<>();
            for (String res : resources) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                    needed.add(Manifest.permission.CAMERA);
                } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                    needed.add(Manifest.permission.RECORD_AUDIO);
                    needed.add(Manifest.permission.MODIFY_AUDIO_SETTINGS);
                }
            }

            boolean allGranted = true;
            for (String perm : needed) {
                if (ContextCompat.checkSelfPermission(bridgeRef.getContext(), perm) != PackageManager.PERMISSION_GRANTED) {
                    allGranted = false;
                    break;
                }
            }

            if (allGranted) {
                bridgeRef.getActivity().runOnUiThread(() -> {
                    try {
                        request.grant(resources);
                    } catch (Throwable ignored) {
                    }
                });
                return;
            }

            super.onPermissionRequest(request);
        }

        @Override
        public boolean onShowFileChooser(
            WebView webView,
            ValueCallback<Uri[]> filePathCallback,
            FileChooserParams fileChooserParams
        ) {
            try {
                return super.onShowFileChooser(webView, filePathCallback, fileChooserParams);
            } catch (Throwable ignored) {
                try {
                    Intent fallbackIntent = new Intent(Intent.ACTION_GET_CONTENT);
                    fallbackIntent.addCategory(Intent.CATEGORY_OPENABLE);
                    fallbackIntent.setType("*/*");
                    if (bridgeRef != null && bridgeRef.getActivity() != null) {
                        bridgeRef.getActivity().startActivity(Intent.createChooser(fallbackIntent, "Select file"));
                    }
                } catch (Throwable innerIgnored) {
                }
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                return true;
            }
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenSecurityPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        } catch (Throwable ignored) {
        }
        try {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        } catch (Throwable ignored) {
        }

        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                webView.setWebChromeClient(new FamilyDeenWebChromeClient(this.bridge));
                webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
                    if (url == null || url.startsWith("blob:") || url.startsWith("data:")) {
                        return;
                    }
                    try {
                        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                        if (mimeType != null && !mimeType.isEmpty()) {
                            req.setMimeType(mimeType);
                        }
                        String cookies = CookieManager.getInstance().getCookie(url);
                        if (cookies != null) {
                            req.addRequestHeader("cookie", cookies);
                        }
                        req.addRequestHeader("User-Agent", userAgent);
                        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                        String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                        req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (dm != null) {
                            dm.enqueue(req);
                        }
                    } catch (Throwable ignored) {
                    }
                });
            }
        } catch (Throwable ignored) {
        }
    }

    public void setKeepWebViewAliveState(final boolean active, final boolean isCall) {
        this.keepWebViewAliveInBackground = active;
        runOnUiThread(() -> {
            try {
                boolean showOnLock = active && isCall;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                    setShowWhenLocked(showOnLock);
                    setTurnScreenOn(showOnLock);
                } else if (showOnLock) {
                    getWindow().addFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    );
                } else {
                    getWindow().clearFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    );
                }
            } catch (Throwable ignored) {
            }
        });
    }

    @Override
    public void onPause() {
        super.onPause();
        if (keepWebViewAliveInBackground && this.bridge != null && this.bridge.getWebView() != null) {
            try {
                WebView webView = this.bridge.getWebView();
                webView.onResume();
                webView.resumeTimers();
            } catch (Throwable ignored) {
            }
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (keepWebViewAliveInBackground && this.bridge != null && this.bridge.getWebView() != null) {
            try {
                WebView webView = this.bridge.getWebView();
                webView.onResume();
                webView.resumeTimers();
            } catch (Throwable ignored) {
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            try {
                WebView webView = this.bridge.getWebView();
                webView.onResume();
                webView.resumeTimers();
            } catch (Throwable ignored) {
            }
        }
    }
}
`;

const MAIN_ACTIVITY_KT = `package ${APP_PACKAGE}

import android.Manifest
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebChromeClient

class MainActivity : BridgeActivity() {
    @Volatile
    private var keepWebViewAliveInBackground: Boolean = false

    private class FamilyDeenWebChromeClient(private val bridgeRef: Bridge) : BridgeWebChromeClient(bridgeRef) {
        override fun onPermissionRequest(request: PermissionRequest?) {
            val resources = request?.resources
            if (request == null || resources == null || resources.isEmpty()) {
                super.onPermissionRequest(request)
                return
            }

            val needed = mutableListOf<String>()
            for (res in resources) {
                if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE) {
                    needed.add(Manifest.permission.CAMERA)
                } else if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE) {
                    needed.add(Manifest.permission.RECORD_AUDIO)
                    needed.add(Manifest.permission.MODIFY_AUDIO_SETTINGS)
                }
            }

            val allGranted = needed.all {
                ContextCompat.checkSelfPermission(bridgeRef.context, it) == PackageManager.PERMISSION_GRANTED
            }

            if (allGranted) {
                bridgeRef.activity?.runOnUiThread {
                    try {
                        request.grant(resources)
                    } catch (_: Throwable) {
                    }
                }
                return
            }

            super.onPermissionRequest(request)
        }

        override fun onShowFileChooser(
            webView: WebView?,
            filePathCallback: ValueCallback<Array<Uri>>?,
            fileChooserParams: FileChooserParams?
        ): Boolean {
            return try {
                super.onShowFileChooser(webView, filePathCallback, fileChooserParams)
            } catch (_: Throwable) {
                try {
                    val fallbackIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    bridgeRef.activity?.startActivity(Intent.createChooser(fallbackIntent, "Select file"))
                } catch (_: Throwable) {
                }
                filePathCallback?.onReceiveValue(null)
                true
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ScreenSecurityPlugin::class.java)
        super.onCreate(savedInstanceState)
        try {
            WindowCompat.setDecorFitsSystemWindows(window, true)
        } catch (_: Throwable) {
        }
        try {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } catch (_: Throwable) {
        }

        try {
            val currentBridge = this.bridge
            val webView = currentBridge?.webView
            if (currentBridge != null && webView != null) {
                webView.webChromeClient = FamilyDeenWebChromeClient(currentBridge)
                webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
                    if (url.isNullOrBlank() || url.startsWith("blob:") || url.startsWith("data:")) {
                        return@setDownloadListener
                    }
                    try {
                        val req = DownloadManager.Request(Uri.parse(url))
                        if (!mimeType.isNullOrBlank()) {
                            req.setMimeType(mimeType)
                        }
                        val cookies = CookieManager.getInstance().getCookie(url)
                        if (cookies != null) {
                            req.addRequestHeader("cookie", cookies)
                        }
                        req.addRequestHeader("User-Agent", userAgent)
                        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                        req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                        val dm = getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
                        dm?.enqueue(req)
                    } catch (_: Throwable) {
                    }
                }
            }
        } catch (_: Throwable) {
        }
    }

    fun setKeepWebViewAliveState(active: Boolean, isCall: Boolean) {
        keepWebViewAliveInBackground = active
        runOnUiThread {
            try {
                val showOnLock = active && isCall
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                    setShowWhenLocked(showOnLock)
                    setTurnScreenOn(showOnLock)
                } else if (showOnLock) {
                    @Suppress("DEPRECATION")
                    window.addFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    )
                } else {
                    @Suppress("DEPRECATION")
                    window.clearFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    )
                }
            } catch (_: Throwable) {
            }
        }
    }

    override fun onPause() {
        super.onPause()
        if (keepWebViewAliveInBackground) {
            try {
                this.bridge?.webView?.onResume()
                this.bridge?.webView?.resumeTimers()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onStop() {
        super.onStop()
        if (keepWebViewAliveInBackground) {
            try {
                this.bridge?.webView?.onResume()
                this.bridge?.webView?.resumeTimers()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onResume() {
        super.onResume()
        try {
            this.bridge?.webView?.onResume()
            this.bridge?.webView?.resumeTimers()
        } catch (_: Throwable) {
        }
    }
}
`;

function ensureToolsNamespace(xml) {
  if (xml.includes('xmlns:tools=')) {
    return xml;
  }
  return xml.replace(
    /<manifest\b([^>]*)>/,
    '<manifest$1 xmlns:tools="http://schemas.android.com/tools">'
  );
}

function stripUnconfiguredFirebaseManifestEntries(xml) {
  let cleaned = xml;

  cleaned = cleaned.replace(
    /\s*<service\b[^>]*>[\s\S]*?(?:MESSAGING_EVENT|FirebaseMessagingService)[\s\S]*?<\/service>/g,
    ''
  );
  cleaned = cleaned.replace(
    /\s*<service\b[^>]*(?:FirebaseMessagingService|MessagingService)[^>]*\/>/g,
    ''
  );
  cleaned = cleaned.replace(
    /\s*<meta-data\b[^>]*android:name="com\.google\.firebase\.[^"]*"[^>]*\/>/g,
    ''
  );

  return cleaned;
}

function patchAndroidManifest(manifestPath, hasGoogleServices) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }
  let xml = fs.readFileSync(manifestPath, 'utf8');

  const missingPermissions = REQUIRED_ANDROID_PERMISSIONS.filter(
    (perm) => !xml.includes(`android:name="${perm}"`)
  );
  const missingLegacy = SCOPED_LEGACY_PERMISSIONS.filter(
    (item) => !xml.includes(`android:name="${item.name}"`)
  );

  const permissionLines = [
    ...missingPermissions.map((perm) => `    <uses-permission android:name="${perm}" />`),
    ...missingLegacy.map((item) => item.tag),
  ];

  if (permissionLines.length > 0) {
    if (xml.includes('</manifest>')) {
      xml = xml.replace(
        '</manifest>',
        `\n    <!-- Family Deen Chat required permissions -->\n${permissionLines.join('\n')}\n</manifest>`
      );
    } else {
      throw new Error(
        'Could not locate closing </manifest> tag in AndroidManifest.xml'
      );
    }
  }

  // Ensure KeepAliveForegroundService is declared inside <application>
  xml = xml.replace(
    /\s*<service[^>]*android:name="\.KeepAliveForegroundService"[^>]*\/>/g,
    ''
  );
  if (xml.includes('</application>')) {
    xml = xml.replace(
      '</application>',
      `\n        <!-- Keep Quran/Hadith audio and voice/video calls alive while screen is locked -->\n        ${KEEP_ALIVE_SERVICE_TAG}\n    </application>`
    );
  } else {
    throw new Error(
      'Could not locate closing </application> tag in AndroidManifest.xml'
    );
  }

  if (!hasGoogleServices) {
    xml = stripUnconfiguredFirebaseManifestEntries(xml);
    xml = ensureToolsNamespace(xml);
    if (!xml.includes(MESSAGING_SERVICE_REMOVE_MARKER)) {
      xml = xml.replace(
        '</application>',
        `\n        <!-- Prevent unconfigured Firebase MessagingService crash when google-services.json is absent -->\n        ${MESSAGING_SERVICE_REMOVE_MARKER}\n    </application>`
      );
    }
    console.log(
      '[configure-android-native] google-services.json not found — stripped Firebase metadata/services and added MessagingService tools:node="remove".'
    );
  } else {
    xml = xml.replace(
      /\s*<!-- Prevent unconfigured Firebase MessagingService crash when google-services\.json is absent -->/g,
      ''
    );
    xml = xml.replace(
      /\s*<service android:name="com\.capacitorjs\.plugins\.pushnotifications\.MessagingService" tools:node="remove" \/>/g,
      ''
    );
    console.log(
      '[configure-android-native] google-services.json detected — Firebase MessagingService enabled.'
    );
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log(
    `[configure-android-native] Verified ${REQUIRED_ANDROID_PERMISSIONS.length + SCOPED_LEGACY_PERMISSIONS.length} permissions + KeepAliveForegroundService in AndroidManifest.xml (added ${permissionLines.length}).`
  );
}

function findMainActivityFile(javaRootDir) {
  const expectedJava = path.join(
    javaRootDir,
    ...PACKAGE_DIR_PARTS,
    'MainActivity.java'
  );
  if (fs.existsSync(expectedJava)) return expectedJava;

  const expectedKt = path.join(
    javaRootDir,
    ...PACKAGE_DIR_PARTS,
    'MainActivity.kt'
  );
  if (fs.existsSync(expectedKt)) return expectedKt;

  const stack = [javaRootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || !fs.existsSync(current)) continue;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (
        entry.name === 'MainActivity.java' ||
        entry.name === 'MainActivity.kt'
      ) {
        return fullPath;
      }
    }
  }
  return null;
}

function patchAndroidNativeClasses(androidAppDir) {
  const javaRootDir = path.join(androidAppDir, 'src', 'main', 'java');
  const targetPkgDir = path.join(javaRootDir, ...PACKAGE_DIR_PARTS);
  fs.mkdirSync(targetPkgDir, { recursive: true });

  const keepAlivePath = path.join(targetPkgDir, 'KeepAliveForegroundService.java');
  fs.writeFileSync(keepAlivePath, KEEP_ALIVE_FOREGROUND_SERVICE_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${keepAlivePath}`);

  const pluginPath = path.join(targetPkgDir, 'ScreenSecurityPlugin.java');
  fs.writeFileSync(pluginPath, SCREEN_SECURITY_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${pluginPath}`);

  const mainActivityPath = findMainActivityFile(javaRootDir);
  if (!mainActivityPath) {
    throw new Error(`MainActivity not found under ${javaRootDir}`);
  }

  if (mainActivityPath.endsWith('.kt')) {
    fs.writeFileSync(mainActivityPath, MAIN_ACTIVITY_KT, 'utf8');
  } else {
    fs.writeFileSync(mainActivityPath, MAIN_ACTIVITY_JAVA, 'utf8');
  }

  console.log(
    `[configure-android-native] Patched ${mainActivityPath} with ScreenSecurityPlugin, FamilyDeenWebChromeClient (WebRTC + FileChooser), DownloadListener, and background WebView keep-alive.`
  );
}

function main() {
  const repoRoot = process.cwd();
  const androidAppDir = path.join(repoRoot, 'android', 'app');
  if (!fs.existsSync(androidAppDir)) {
    throw new Error(
      `android/app directory not found at ${androidAppDir}. Run "npx cap add android" first.`
    );
  }

  const rootGoogleServices = path.join(repoRoot, 'google-services.json');
  const androidGoogleServices = path.join(androidAppDir, 'google-services.json');
  if (!fs.existsSync(androidGoogleServices) && fs.existsSync(rootGoogleServices)) {
    fs.copyFileSync(rootGoogleServices, androidGoogleServices);
    console.log(
      '[configure-android-native] Copied root google-services.json to android/app/google-services.json.'
    );
  }

  const hasGoogleServices = fs.existsSync(androidGoogleServices);

  patchAndroidManifest(
    path.join(androidAppDir, 'src', 'main', 'AndroidManifest.xml'),
    hasGoogleServices
  );
  patchAndroidNativeClasses(androidAppDir);
}

main();
