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
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_PHONE_CALL',
  'android.permission.MANAGE_OWN_CALLS',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.FOREGROUND_SERVICE_CAMERA',
  'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
  'android.permission.REQUEST_INSTALL_PACKAGES',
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
  {
    name: 'android.permission.SCHEDULE_EXACT_ALARM',
    tag: '    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />',
  },
];

const MESSAGING_SERVICE_REMOVE_MARKER =
  '<service android:name="com.capacitorjs.plugins.pushnotifications.MessagingService" tools:node="remove" />';

const KEEP_ALIVE_SERVICE_TAG = `<service
            android:name=".KeepAliveForegroundService"
            android:exported="false"
            android:stopWithTask="false"
            android:foregroundServiceType="mediaPlayback|phoneCall|microphone|camera|dataSync|specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Maintains incoming family voice and video call detection when the app is minimized or closed." />
        </service>`;

const INCOMING_CALL_ACTIVITY_TAG = `<activity
            android:name=".IncomingCallActivity"
            android:exported="false"
            android:launchMode="singleInstance"
            android:excludeFromRecents="true"
            android:showOnLockScreen="true"
            android:showWhenLocked="true"
            android:turnScreenOn="true"
            android:screenOrientation="portrait"
            android:taskAffinity=""
            android:theme="@style/Theme.AppCompat.NoActionBar" />`;

const CALL_RESTART_RECEIVER_TAG = `<receiver
            android:name=".CallServiceRestartReceiver"
            android:enabled="true"
            android:exported="true"
            android:directBootAware="false">
            <intent-filter>
                <action android:name="${APP_PACKAGE}.ACTION_RESTART_CALL_WATCHER" />
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.LOCKED_BOOT_COMPLETED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="com.htc.intent.action.QUICKBOOT_POWERON" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>`;

const CALL_ACTION_RECEIVER_TAG = `<receiver
            android:name=".IncomingCallActionReceiver"
            android:enabled="true"
            android:exported="false" />`;

const FAMILY_DEEN_MESSAGING_SERVICE_TAG = `<service
            android:name=".FamilyDeenMessagingService"
            android:exported="false">
            <intent-filter android:priority="1000">
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>`;

const SCREEN_CAPTURE_SERVICE_TAG = `<service
            android:name=".ScreenCaptureForegroundService"
            android:exported="false"
            android:stopWithTask="false"
            android:foregroundServiceType="mediaProjection" />`;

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
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

public class KeepAliveForegroundService extends Service {
    public static final String ACTION_START_OR_UPDATE = "${APP_PACKAGE}.ACTION_KEEP_ALIVE_START";
    public static final String ACTION_STOP = "${APP_PACKAGE}.ACTION_KEEP_ALIVE_STOP";
    public static final String ACTION_START_TTS_KEEPALIVE = "${APP_PACKAGE}.ACTION_START_TTS_KEEPALIVE";
    public static final String ACTION_STOP_TTS_KEEPALIVE = "${APP_PACKAGE}.ACTION_STOP_TTS_KEEPALIVE";
    public static final String ACTION_SET_CALL_AUDIO_ROUTE = "${APP_PACKAGE}.ACTION_SET_CALL_AUDIO_ROUTE";
    public static final String ACTION_START_CALL_WATCHER = "${APP_PACKAGE}.ACTION_START_CALL_WATCHER";
    public static final String ACTION_STOP_CALL_WATCHER = "${APP_PACKAGE}.ACTION_STOP_CALL_WATCHER";
    public static final String ACTION_NATIVE_INCOMING_CALL = "${APP_PACKAGE}.ACTION_NATIVE_INCOMING_CALL";
    public static final String ACTION_CANCEL_NATIVE_INCOMING_CALL = "${APP_PACKAGE}.ACTION_CANCEL_NATIVE_INCOMING_CALL";
    public static final String ACTION_CLOSE_INCOMING_CALL_UI = "${APP_PACKAGE}.ACTION_CLOSE_INCOMING_CALL_UI";
    public static final String ACTION_START_EMERGENCY_SIREN = "${APP_PACKAGE}.ACTION_START_EMERGENCY_SIREN";
    public static final String ACTION_STOP_EMERGENCY_SIREN = "${APP_PACKAGE}.ACTION_STOP_EMERGENCY_SIREN";

    public static final String ACTION_PLAY_PLAYLIST = "${APP_PACKAGE}.ACTION_PLAY_PLAYLIST";
    public static final String ACTION_PAUSE_PLAYLIST = "${APP_PACKAGE}.ACTION_PAUSE_PLAYLIST";
    public static final String ACTION_RESUME_PLAYLIST = "${APP_PACKAGE}.ACTION_RESUME_PLAYLIST";
    public static final String ACTION_STOP_PLAYLIST = "${APP_PACKAGE}.ACTION_STOP_PLAYLIST";
    public static final String ACTION_NEXT_TRACK = "${APP_PACKAGE}.ACTION_NEXT_TRACK";
    public static final String ACTION_PREV_TRACK = "${APP_PACKAGE}.ACTION_PREV_TRACK";
    public static final String ACTION_SEEK_AYAH = "${APP_PACKAGE}.ACTION_SEEK_AYAH";
    public static final String ACTION_SET_SPEED = "${APP_PACKAGE}.ACTION_SET_SPEED";
    public static final String ACTION_SET_LOOP = "${APP_PACKAGE}.ACTION_SET_LOOP";
    public static final String ACTION_TOGGLE_PLAY_PAUSE = "${APP_PACKAGE}.ACTION_TOGGLE_PLAY_PAUSE";

    public static final String EXTRA_MODE = "mode";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_CALL_TYPE = "callType";
    public static final String EXTRA_CALL_ID = "callId";
    public static final String EXTRA_CALLER_ID = "callerId";
    public static final String EXTRA_CALLER_NAME = "callerName";
    public static final String EXTRA_CALLER_AVATAR = "callerAvatar";
    public static final String EXTRA_RINGING = "ringing";
    public static final String EXTRA_INCOMING_RINGING = "incomingRinging";
    public static final String EXTRA_SPEAKER = "speaker";
    public static final String EXTRA_AYAH_INDEX = "ayahIndex";
    public static final String EXTRA_RATE = "rate";
    public static final String EXTRA_LOOP_MODE = "loopMode";
    public static final String EXTRA_SIREN_KIND = "sirenKind";
    public static final String EXTRA_SIREN_MAX_MS = "sirenMaxMs";

    private static final String CHANNEL_ID = "family_deen_background_session";
    private static final String STANDBY_CHANNEL_ID = "family_deen_call_listener_silent";
    private static final String INCOMING_CALL_CHANNEL_ID = "family_deen_incoming_call_v3";
    private static final String SOS_ALARM_CHANNEL_ID = "fdc_sos_alarm_v2";
    private static final int NOTIFICATION_ID = 41088;
    public static final int INCOMING_CALL_NOTIFICATION_ID = 41090;
    public static final int SOS_ALARM_NOTIFICATION_ID = 41095;
    private static final long DEFAULT_SIREN_MAX_MS = 120_000L;
    private static final long HARD_CAP_SIREN_MAX_MS = 300_000L;
    private static final long POLL_INTERVAL_RINGING_MS = 2000L;
    private static final long POLL_INTERVAL_SCREEN_ON_BG_MS = 3000L;
    private static final long POLL_INTERVAL_BACKGROUND_MS = 4000L;
    private static final long POLL_INTERVAL_FOREGROUND_MS = 4000L;
    private static final long POLL_INTERVAL_SCREEN_OFF_MS = 5000L;
    private static final long POLL_INTERVAL_ERROR_BACKOFF_MAX_MS = 8000L;
    private static final long MAX_NATIVE_RING_DURATION_MS = 65_000L;
    private static final String PLAYLIST_CACHE_FILE = "quran_playlist_queue.json";

    public interface PlaylistStateListener {
        void onStateChanged(JSONObject state);
    }

    public static class PlaylistTrack {
        public String type = "audio"; // "audio" | "pause" | "tts"
        public String url = "";
        public String fallbackUrl = "";
        public String text = "";
        public String lang = "hi-IN";
        public String title = "Al-Quran";
        public String subtitle = "";
        public int ayahIndex = 0;
        public int ayahNumber = 1;
        public String step = "arabic"; // "arabic" | "pausing_between" | "hindi"
        public long durationMs = 2500L;
    }

    private static final Object QUEUE_LOCK = new Object();
    private static List<PlaylistTrack> sharedTracks = new ArrayList<>();
    private static int sharedStartIndex = 0;
    private static int sharedSurahNumber = 1;
    private static String sharedSurahName = "Al-Quran";
    private static String sharedLoopMode = "off";
    private static float sharedPlaybackRate = 1.0f;
    private static boolean sharedSoloMode = false;
    private static JSONObject lastEmittedState = new JSONObject();
    private static volatile PlaylistStateListener stateListener = null;

    static {
        try {
            lastEmittedState.put("state", "idle");
            lastEmittedState.put("queueIndex", 0);
            lastEmittedState.put("ayahIndex", 0);
            lastEmittedState.put("ayahNumber", 1);
            lastEmittedState.put("step", "arabic");
            lastEmittedState.put("surahNumber", 1);
        } catch (Throwable ignored) {
        }
    }

    public static void setPlaylistStateListener(@Nullable PlaylistStateListener listener) {
        stateListener = listener;
    }

    public static JSONObject getLastPlaylistState() {
        synchronized (QUEUE_LOCK) {
            try {
                return new JSONObject(lastEmittedState.toString());
            } catch (Throwable ignored) {
                return new JSONObject();
            }
        }
    }

    public static void setPendingPlaylist(
        @Nullable Context ctx,
        List<PlaylistTrack> tracks,
        int startIndex,
        int surahNumber,
        String surahName,
        String loopMode,
        float playbackRate,
        boolean soloMode
    ) {
        synchronized (QUEUE_LOCK) {
            sharedTracks = new ArrayList<>(tracks);
            sharedStartIndex = Math.max(0, Math.min(startIndex, Math.max(0, tracks.size() - 1)));
            sharedSurahNumber = surahNumber;
            sharedSurahName = surahName != null && !surahName.isEmpty() ? surahName : "Al-Quran";
            sharedLoopMode = loopMode != null ? loopMode : "off";
            sharedPlaybackRate = playbackRate > 0f ? playbackRate : 1.0f;
            sharedSoloMode = soloMode;
        }
        if (ctx != null) {
            persistQueueToDisk(ctx, tracks, sharedStartIndex, sharedSurahNumber, sharedSurahName, sharedLoopMode, sharedPlaybackRate, sharedSoloMode);
        }
    }

    private static void persistQueueToDisk(
        Context ctx,
        List<PlaylistTrack> tracks,
        int startIndex,
        int surahNumber,
        String surahName,
        String loopMode,
        float playbackRate,
        boolean soloMode
    ) {
        try {
            JSONObject root = new JSONObject();
            root.put("startIndex", startIndex);
            root.put("surahNumber", surahNumber);
            root.put("surahName", surahName);
            root.put("loopMode", loopMode);
            root.put("playbackRate", playbackRate);
            root.put("soloMode", soloMode);
            JSONArray arr = new JSONArray();
            for (PlaylistTrack t : tracks) {
                JSONObject obj = new JSONObject();
                obj.put("type", t.type);
                obj.put("url", t.url);
                obj.put("fallbackUrl", t.fallbackUrl);
                obj.put("text", t.text);
                obj.put("lang", t.lang);
                obj.put("title", t.title);
                obj.put("subtitle", t.subtitle);
                obj.put("ayahIndex", t.ayahIndex);
                obj.put("ayahNumber", t.ayahNumber);
                obj.put("step", t.step);
                obj.put("durationMs", t.durationMs);
                arr.put(obj);
            }
            root.put("tracks", arr);
            File file = new File(ctx.getCacheDir(), PLAYLIST_CACHE_FILE);
            try (FileOutputStream fos = new FileOutputStream(file)) {
                fos.write(root.toString().getBytes(StandardCharsets.UTF_8));
                fos.flush();
            }
        } catch (Throwable ignored) {
        }
    }

    private static void loadQueueFromDiskIfEmpty(Context ctx) {
        synchronized (QUEUE_LOCK) {
            if (!sharedTracks.isEmpty() || ctx == null) return;
            try {
                File file = new File(ctx.getCacheDir(), PLAYLIST_CACHE_FILE);
                if (!file.exists()) return;
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        sb.append(line);
                    }
                }
                JSONObject root = new JSONObject(sb.toString());
                JSONArray arr = root.optJSONArray("tracks");
                if (arr == null || arr.length() == 0) return;
                List<PlaylistTrack> loaded = new ArrayList<>(arr.length());
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj == null) continue;
                    PlaylistTrack t = new PlaylistTrack();
                    t.type = obj.optString("type", "audio");
                    t.url = obj.optString("url", "");
                    t.fallbackUrl = obj.optString("fallbackUrl", "");
                    t.text = obj.optString("text", "");
                    t.lang = obj.optString("lang", "hi-IN");
                    t.title = obj.optString("title", "Al-Quran");
                    t.subtitle = obj.optString("subtitle", "");
                    t.ayahIndex = obj.optInt("ayahIndex", 0);
                    t.ayahNumber = obj.optInt("ayahNumber", 1);
                    t.step = obj.optString("step", "arabic");
                    t.durationMs = obj.optLong("durationMs", 2500L);
                    loaded.add(t);
                }
                sharedTracks = loaded;
                sharedStartIndex = root.optInt("startIndex", 0);
                sharedSurahNumber = root.optInt("surahNumber", 1);
                sharedSurahName = root.optString("surahName", "Al-Quran");
                sharedLoopMode = root.optString("loopMode", "off");
                sharedPlaybackRate = (float) root.optDouble("playbackRate", 1.0);
                sharedSoloMode = root.optBoolean("soloMode", false);
            } catch (Throwable ignored) {
            }
        }
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private PowerManager cachedPowerManager;
    private PowerManager.WakeLock partialWakeLock;
    private PowerManager.WakeLock screenWakeLock;
    private WifiManager.WifiLock wifiLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;

    // Dedicated incoming call ringtone + vibrator (strictly isolated from Quran mediaPlayer)
    private MediaPlayer callRingtonePlayer;
    private Ringtone callRingtoneFallback;
    private boolean callRingtonePlaying = false;
    private Vibrator callVibrator;
    private boolean callVibrating = false;

    // Dedicated full-volume STREAM_ALARM emergency siren for SOS & urgent Check-In alerts
    private MediaPlayer sosSirenPlayer;
    private ToneGenerator sosToneGenerator;
    private Runnable sosTonePulseRunnable;
    private Vibrator sosVibrator;
    private AudioFocusRequest sosAudioFocusRequest;
    private volatile boolean sosSirenActive = false;
    private int sosSavedAlarmVolume = -1;
    private final Runnable sosAutoStopRunnable = () -> stopEmergencySirenInternal(true);

    // Background/killed-state native Supabase incoming call watcher
    private HandlerThread callWatcherThread;
    private Handler callWatcherHandler;
    private volatile boolean callWatcherActive = false;
    private volatile boolean explicitWatcherStop = false;
    private volatile String activeNativeRingingCallId = null;
    private volatile long activeNativeRingingStartedAtMs = 0L;
    private volatile int consecutivePollErrors = 0;
    private final Runnable callRingTimeoutRunnable = () -> {
        String cid = activeNativeRingingCallId;
        if (cid != null && !cid.isEmpty()) {
            CallSessionPrefs.markCallDismissed(getApplicationContext(), cid);
            cancelNativeIncomingCallAlert(cid);
        }
    };
    private long computeSmartPollDelayMs() {
        // Keep fast caller-cancel detection while an incoming call is actively ringing
        if (activeNativeRingingCallId != null) {
            return POLL_INTERVAL_RINGING_MS;
        }
        long baseDelay;
        if (MainActivity.isInForeground) {
            baseDelay = POLL_INTERVAL_FOREGROUND_MS;
        } else {
            PowerManager pm = cachedPowerManager;
            if (pm == null) {
                pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                cachedPowerManager = pm;
            }
            if (pm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
                baseDelay = pm.isInteractive()
                    ? POLL_INTERVAL_SCREEN_ON_BG_MS
                    : POLL_INTERVAL_SCREEN_OFF_MS;
            } else {
                baseDelay = POLL_INTERVAL_BACKGROUND_MS;
            }
        }
        int errs = consecutivePollErrors;
        if (errs >= 2) {
            long backedOff = baseDelay + ((long) (errs - 1) * 1000L);
            return Math.min(POLL_INTERVAL_ERROR_BACKOFF_MAX_MS, backedOff);
        }
        return baseDelay;
    }
    private final Runnable callPollRunnable = new Runnable() {
        @Override
        public void run() {
            if (!callWatcherActive) return;
            try {
                runNativeCallPollCycle();
                consecutivePollErrors = 0;
            } catch (Throwable ignored) {
                if (consecutivePollErrors < 6) {
                    consecutivePollErrors += 1;
                }
            }
            if (callWatcherActive && callWatcherHandler != null) {
                callWatcherHandler.postDelayed(this, computeSmartPollDelayMs());
            }
        }
    };

    private MediaPlayer mediaPlayer;
    private boolean mediaPlayerPrepared = false;
    private MediaSession mediaSession;
    private TextToSpeech ttsEngine;
    private boolean ttsInitializing = false;
    private boolean ttsReady = false;
    private long pendingTtsTrackToken = -1L;
    private String activeTtsFinalUtteranceId = "";
    private Runnable pauseAdvanceRunnable = null;

    private List<PlaylistTrack> activeTracks = new ArrayList<>();
    private int currentIndex = 0;
    private int surahNumber = 1;
    private String surahName = "Al-Quran";
    private String loopMode = "off";
    private float playbackRate = 1.0f;
    private boolean soloMode = false;

    private boolean playlistActive = false;
    private boolean playlistPaused = false;
    private boolean manualSessionActive = false;
    private boolean ttsKeepAliveActive = false;
    private long activeTrackToken = 0L;
    private boolean usedFallbackForTrack = false;

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        // Keep background continuity resilient during temporary focus ducks
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        cachedPowerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        setupMediaSession();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // When Android auto-restarts a START_STICKY service after process kill, intent can be null.
        if (intent == null) {
            if (CallSessionPrefs.isEnabled(getApplicationContext())) {
                enterStandbyCallWatcherMode();
                return START_STICKY;
            }
            stopSelf();
            return START_NOT_STICKY;
        }

        String action = intent.getAction() != null
            ? intent.getAction()
            : ACTION_START_OR_UPDATE;

        if (ACTION_START_EMERGENCY_SIREN.equals(action)) {
            String sTitle = intent.getStringExtra(EXTRA_TITLE);
            String sBody = intent.getStringExtra(EXTRA_SUBTITLE);
            String sKind = intent.getStringExtra(EXTRA_SIREN_KIND);
            long sMaxMs = intent.getLongExtra(EXTRA_SIREN_MAX_MS, DEFAULT_SIREN_MAX_MS);
            startEmergencySirenInternal(sTitle, sBody, sKind, sMaxMs);
            return START_STICKY;
        }

        if (ACTION_STOP_EMERGENCY_SIREN.equals(action)) {
            stopEmergencySirenInternal(true);
            if (!playlistActive && !ttsKeepAliveActive && !manualSessionActive && activeNativeRingingCallId == null && !CallSessionPrefs.isEnabled(getApplicationContext())) {
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }

        if (ACTION_START_CALL_WATCHER.equals(action)) {
            explicitWatcherStop = false;
            if (CallSessionPrefs.isEnabled(getApplicationContext())) {
                enterStandbyCallWatcherMode();
                return START_STICKY;
            }
            if (!playlistActive && !ttsKeepAliveActive && !manualSessionActive && activeNativeRingingCallId == null && !sosSirenActive) {
                stopForegroundCompat();
                stopSelf();
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }

        if (ACTION_STOP_CALL_WATCHER.equals(action)) {
            explicitWatcherStop = true;
            stopCallWatcherLoop();
            cancelNativeIncomingCallAlert(null);
            if (!playlistActive && !ttsKeepAliveActive && !manualSessionActive) {
                releaseLocksAndAudioFocus();
                stopForegroundCompat();
                stopSelf();
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }

        if (ACTION_NATIVE_INCOMING_CALL.equals(action)) {
            explicitWatcherStop = false;
            String callId = intent.getStringExtra(EXTRA_CALL_ID);
            String callerId = intent.getStringExtra(EXTRA_CALLER_ID);
            String callerName = intent.getStringExtra(EXTRA_CALLER_NAME);
            String callerAvatar = intent.getStringExtra(EXTRA_CALLER_AVATAR);
            String callType = intent.getStringExtra(EXTRA_CALL_TYPE);
            if (callType == null || callType.trim().isEmpty()) {
                callType = "video";
            }
            if (CallSessionPrefs.isEnabled(getApplicationContext())) {
                startCallWatcherLoop();
            }
            triggerNativeIncomingCallAlert(callId, callerId, callerName, callType, callerAvatar);
            return START_STICKY;
        }

        if (ACTION_CANCEL_NATIVE_INCOMING_CALL.equals(action)) {
            String callId = intent.getStringExtra(EXTRA_CALL_ID);
            if (callId != null && !callId.trim().isEmpty()) {
                CallSessionPrefs.markCallDismissed(getApplicationContext(), callId);
            }
            cancelNativeIncomingCallAlert(callId);
            return START_STICKY;
        }

        if (ACTION_STOP.equals(action)) {
            manualSessionActive = false;
            cancelIncomingCallNotificationOnly();
            broadcastCloseIncomingCallUi(activeNativeRingingCallId);
            activeNativeRingingCallId = null;
            CallSessionPrefs.clearActiveRingingCall(getApplicationContext());
            mainHandler.removeCallbacks(callRingTimeoutRunnable);
            stopIncomingCallRingtoneAndVibration();
            releaseScreenWakeLock();
            clearCallAudioRoute();
            if (playlistActive || ttsKeepAliveActive) {
                return START_STICKY;
            }
            if (CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop) {
                enterStandbyCallWatcherMode();
                return START_STICKY;
            }
            releaseLocksAndAudioFocus();
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_SET_CALL_AUDIO_ROUTE.equals(action) && intent != null) {
            boolean speaker = intent.getBooleanExtra(EXTRA_SPEAKER, false);
            applyCallAudioRoute(speaker, true);
            return START_STICKY;
        }

        if (ACTION_START_TTS_KEEPALIVE.equals(action)) {
            ttsKeepAliveActive = true;
            String title = intent != null && intent.getStringExtra(EXTRA_TITLE) != null
                ? intent.getStringExtra(EXTRA_TITLE)
                : "Family Deen Audio";
            String subtitle = intent != null && intent.getStringExtra(EXTRA_SUBTITLE) != null
                ? intent.getStringExtra(EXTRA_SUBTITLE)
                : "Speaking Hindi translation...";
            acquireLocks();
            configureAudioFocus("media", false);
            if (!playlistActive && !manualSessionActive) {
                Notification notif = buildOngoingNotification("media", title, subtitle, false, false);
                startForegroundCompat(notif, "media", "voice");
            }
            return START_STICKY;
        }

        if (ACTION_STOP_TTS_KEEPALIVE.equals(action)) {
            ttsKeepAliveActive = false;
            if (!playlistActive && !manualSessionActive && activeNativeRingingCallId == null) {
                if (CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop) {
                    enterStandbyCallWatcherMode();
                    return START_STICKY;
                }
                releaseLocksAndAudioFocus();
                stopForegroundCompat();
                stopSelf();
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }

        if (ACTION_PLAY_PLAYLIST.equals(action)) {
            loadQueueFromDiskIfEmpty(getApplicationContext());
            synchronized (QUEUE_LOCK) {
                activeTracks = new ArrayList<>(sharedTracks);
                currentIndex = Math.max(0, Math.min(sharedStartIndex, Math.max(0, activeTracks.size() - 1)));
                surahNumber = sharedSurahNumber;
                surahName = sharedSurahName;
                loopMode = sharedLoopMode;
                playbackRate = sharedPlaybackRate;
                soloMode = sharedSoloMode;
            }
            if (activeTracks.isEmpty()) {
                stopPlaylistAndMaybeService("idle", "No playlist tracks queued");
                return START_NOT_STICKY;
            }
            playlistActive = true;
            playlistPaused = false;
            acquireLocks();
            configureAudioFocus("media", false);
            for (PlaylistTrack t : activeTracks) {
                if ("tts".equals(t.type) || "hindi".equals(t.step)) {
                    ensureTtsInitialized();
                    break;
                }
            }
            playTrackAtIndex(currentIndex);
            return START_STICKY;
        }

        if (ACTION_PAUSE_PLAYLIST.equals(action)) {
            if (playlistActive && !playlistPaused) {
                pausePlaylistInternal();
            }
            return START_STICKY;
        }

        if (ACTION_RESUME_PLAYLIST.equals(action)) {
            if (playlistActive && playlistPaused) {
                resumePlaylistInternal();
            }
            return START_STICKY;
        }

        if (ACTION_TOGGLE_PLAY_PAUSE.equals(action)) {
            if (playlistActive) {
                if (playlistPaused) {
                    resumePlaylistInternal();
                } else {
                    pausePlaylistInternal();
                }
            }
            return START_STICKY;
        }

        if (ACTION_STOP_PLAYLIST.equals(action)) {
            stopPlaylistAndMaybeService("idle", null);
            return START_NOT_STICKY;
        }

        if (ACTION_NEXT_TRACK.equals(action)) {
            if (playlistActive && !activeTracks.isEmpty()) {
                jumpByAyahDelta(1);
            }
            return START_STICKY;
        }

        if (ACTION_PREV_TRACK.equals(action)) {
            if (playlistActive && !activeTracks.isEmpty()) {
                jumpByAyahDelta(-1);
            }
            return START_STICKY;
        }

        if (ACTION_SEEK_AYAH.equals(action)) {
            if (playlistActive && !activeTracks.isEmpty() && intent != null) {
                int targetAyahIndex = intent.getIntExtra(EXTRA_AYAH_INDEX, 0);
                seekToAyahIndex(targetAyahIndex);
            }
            return START_STICKY;
        }

        if (ACTION_SET_SPEED.equals(action) && intent != null) {
            float nextRate = intent.getFloatExtra(EXTRA_RATE, 1.0f);
            if (nextRate > 0.4f && nextRate <= 2.5f) {
                playbackRate = nextRate;
                synchronized (QUEUE_LOCK) {
                    sharedPlaybackRate = nextRate;
                }
                applyLiveMediaPlayerSpeed();
            }
            return START_STICKY;
        }

        if (ACTION_SET_LOOP.equals(action) && intent != null) {
            String nextLoop = intent.getStringExtra(EXTRA_LOOP_MODE);
            if (nextLoop != null) {
                loopMode = nextLoop;
                synchronized (QUEUE_LOCK) {
                    sharedLoopMode = nextLoop;
                }
            }
            return START_STICKY;
        }

        // Standard ACTION_START_OR_UPDATE (Calls or general keep-alive)
        manualSessionActive = true;
        String mode = intent.getStringExtra(EXTRA_MODE) != null
            ? intent.getStringExtra(EXTRA_MODE)
            : "media";
        String title = intent.getStringExtra(EXTRA_TITLE) != null
            ? intent.getStringExtra(EXTRA_TITLE)
            : ("call".equals(mode) ? "Family Deen Call" : "Family Deen Audio");
        String subtitle = intent.getStringExtra(EXTRA_SUBTITLE) != null
            ? intent.getStringExtra(EXTRA_SUBTITLE)
            : ("call".equals(mode) ? "Call active in background" : "Playing audio in background");
        String callType = intent.getStringExtra(EXTRA_CALL_TYPE) != null
            ? intent.getStringExtra(EXTRA_CALL_TYPE)
            : "voice";
        String callId = intent.getStringExtra(EXTRA_CALL_ID);
        String callerId = intent.getStringExtra(EXTRA_CALLER_ID);
        String callerAvatar = intent.getStringExtra(EXTRA_CALLER_AVATAR);
        boolean ringing = intent.getBooleanExtra(EXTRA_RINGING, false);
        boolean incomingRinging = intent.getBooleanExtra(EXTRA_INCOMING_RINGING, false);
        boolean defaultSpeaker = "video".equals(callType);
        boolean speaker = intent.getBooleanExtra(EXTRA_SPEAKER, defaultSpeaker);

        acquireLocks();
        configureAudioFocus(mode, ringing);

        if ("call".equals(mode) && incomingRinging) {
            if (callId != null && !callId.trim().isEmpty()) {
                activeNativeRingingCallId = callId;
                activeNativeRingingStartedAtMs = System.currentTimeMillis();
                CallSessionPrefs.setActiveRingingCall(
                    getApplicationContext(),
                    callId,
                    callerId != null ? callerId : "",
                    title,
                    callerAvatar != null ? callerAvatar : "",
                    callType
                );
            }
            acquireScreenWakeLock();
            startIncomingCallRingtoneAndVibration();
            Notification callNotif = buildIncomingCallNotification(
                callId,
                callerId,
                title,
                subtitle,
                callType,
                callerAvatar
            );
            Notification ongoingBase = buildOngoingNotification(
                "call",
                title,
                subtitle,
                false,
                false
            );
            startForegroundCompat(ongoingBase, "call_ringing", callType);
            if (!MainActivity.isInForeground) {
                postIncomingCallNotification(callNotif);
                launchIncomingCallActivityIfAllowed(callId, callerId, title, callType, callerAvatar);
            }
        } else {
            cancelIncomingCallNotificationOnly();
            broadcastCloseIncomingCallUi(activeNativeRingingCallId);
            activeNativeRingingCallId = null;
            CallSessionPrefs.clearActiveRingingCall(getApplicationContext());
            mainHandler.removeCallbacks(callRingTimeoutRunnable);
            stopIncomingCallRingtoneAndVibration();
            releaseScreenWakeLock();
            if ("call".equals(mode)) {
                applyCallAudioRoute(speaker, false);
            }
            Notification notification = buildOngoingNotification(mode, title, subtitle, false, false);
            startForegroundCompat(notification, mode, callType);
        }
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop) {
            CallSessionPrefs.scheduleServiceRestart(getApplicationContext(), 1000L);
        }
        super.onTaskRemoved(rootIntent);
    }

    public void onTimeout(int startId, int fgsType) {
        if (CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop) {
            CallSessionPrefs.scheduleServiceRestart(getApplicationContext(), 1200L);
        }
        stopForegroundCompat();
        stopSelf();
    }

    @Override
    public void onDestroy() {
        boolean shouldRestart = CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop;
        stopCallWatcherLoop();
        mainHandler.removeCallbacks(callRingTimeoutRunnable);
        cancelIncomingCallNotificationOnly();
        stopIncomingCallRingtoneAndVibration();
        stopEmergencySirenInternal(false);
        releaseScreenWakeLock();
        clearCallAudioRoute();
        stopActiveTrackEngines();
        releaseMediaSession();
        shutdownTtsEngine();
        releaseLocksAndAudioFocus();
        stopForegroundCompat();
        if (shouldRestart) {
            CallSessionPrefs.scheduleServiceRestart(getApplicationContext(), 1000L);
        }
        super.onDestroy();
    }

    private void enterStandbyCallWatcherMode() {
        startCallWatcherLoop();
        acquireStandbyWakeLock();
        if (!playlistActive && !ttsKeepAliveActive && !manualSessionActive && activeNativeRingingCallId == null) {
            Notification standby = buildStandbyNotification();
            startForegroundCompat(standby, "standby", "voice");
        }
    }

    private synchronized void startCallWatcherLoop() {
        if (callWatcherActive) return;
        callWatcherActive = true;
        if (callWatcherThread == null || !callWatcherThread.isAlive()) {
            callWatcherThread = new HandlerThread("FamilyDeenCallWatcher");
            callWatcherThread.start();
            callWatcherHandler = new Handler(callWatcherThread.getLooper());
        }
        callWatcherHandler.removeCallbacks(callPollRunnable);
        callWatcherHandler.post(callPollRunnable);
    }

    private synchronized void stopCallWatcherLoop() {
        callWatcherActive = false;
        if (callWatcherHandler != null) {
            callWatcherHandler.removeCallbacks(callPollRunnable);
        }
        if (callWatcherThread != null) {
            try {
                callWatcherThread.quitSafely();
            } catch (Throwable ignored) {
            }
            callWatcherThread = null;
            callWatcherHandler = null;
        }
    }

    private void runNativeCallPollCycle() {
        Context appCtx = getApplicationContext();
        if (!CallSessionPrefs.isEnabled(appCtx)) {
            return;
        }

        String currentRingingId = activeNativeRingingCallId;
        if (currentRingingId != null && !currentRingingId.isEmpty()) {
            // While ringing natively, verify call is still 'ringing' on Supabase so caller cancel stops ring immediately
            if (System.currentTimeMillis() - activeNativeRingingStartedAtMs > MAX_NATIVE_RING_DURATION_MS) {
                CallSessionPrefs.markCallDismissed(appCtx, currentRingingId);
                mainHandler.post(() -> cancelNativeIncomingCallAlert(currentRingingId));
                return;
            }
            String liveStatus = CallSessionPrefs.fetchCallStatus(appCtx, currentRingingId);
            if (liveStatus != null && !"ringing".equals(liveStatus)) {
                CallSessionPrefs.markCallDismissed(appCtx, currentRingingId);
                mainHandler.post(() -> cancelNativeIncomingCallAlert(currentRingingId));
            }
            return;
        }

        // Do not ring over an already active connected call
        if (manualSessionActive) {
            return;
        }

        JSONObject callRow = CallSessionPrefs.fetchLatestRingingCall(appCtx);
        if (callRow == null) {
            return;
        }
        final String callId = callRow.optString("id", "").trim();
        final String callerId = callRow.optString("caller_id", "").trim();
        final String callType = "voice".equalsIgnoreCase(callRow.optString("call_type", "video")) ? "voice" : "video";
        final String callerAvatar = callRow.optString("caller_avatar", "").trim();
        String rawCallerName = callRow.optString("caller_name", "").trim();
        if (callId.isEmpty() || CallSessionPrefs.isCallDismissed(appCtx, callId)) {
            return;
        }
        if (rawCallerName.isEmpty() && !callerId.isEmpty()) {
            String fetchedName = CallSessionPrefs.fetchProfileDisplayName(appCtx, callerId);
            if (fetchedName != null && !fetchedName.trim().isEmpty()) {
                rawCallerName = fetchedName.trim();
            }
        }
        final String callerName = !rawCallerName.isEmpty() ? rawCallerName : "Family Member";

        mainHandler.post(() -> triggerNativeIncomingCallAlert(callId, callerId, callerName, callType, callerAvatar));
    }

    private void triggerNativeIncomingCallAlert(
        @Nullable String callId,
        @Nullable String callerId,
        @Nullable String callerName,
        @Nullable String callType,
        @Nullable String callerAvatar
    ) {
        String safeCallId = callId != null ? callId.trim() : "";
        String safeCallerId = callerId != null ? callerId.trim() : "";
        String safeName = callerName != null && !callerName.trim().isEmpty() ? callerName.trim() : "Family Member";
        String safeType = "voice".equalsIgnoreCase(callType) ? "voice" : "video";
        String safeAvatar = callerAvatar != null ? callerAvatar.trim() : "";

        if (!safeCallId.isEmpty() && CallSessionPrefs.isCallDismissed(getApplicationContext(), safeCallId)) {
            return;
        }
        if (!safeCallId.isEmpty() && safeCallId.equals(activeNativeRingingCallId)) {
            return;
        }

        // Pause Quran playback gently if a live family call arrives
        if (playlistActive && !playlistPaused) {
            pausePlaylistInternal();
        }

        activeNativeRingingCallId = !safeCallId.isEmpty() ? safeCallId : ("call_" + System.currentTimeMillis());
        activeNativeRingingStartedAtMs = System.currentTimeMillis();
        CallSessionPrefs.setActiveRingingCall(
            getApplicationContext(),
            activeNativeRingingCallId,
            safeCallerId,
            safeName,
            safeAvatar,
            safeType
        );

        acquireLocks();
        acquireScreenWakeLock();
        configureAudioFocus("call", true);
        startIncomingCallRingtoneAndVibration();

        mainHandler.removeCallbacks(callRingTimeoutRunnable);
        mainHandler.postDelayed(callRingTimeoutRunnable, MAX_NATIVE_RING_DURATION_MS);

        if (MainActivity.isInForeground) {
            // App is already visible in foreground: hand off straight to React CallOverlayModal without stacking native screen
            Notification ongoing = buildOngoingNotification(
                "call",
                safeName,
                "video".equals(safeType) ? "Incoming Video Call" : "Incoming Voice Call",
                false,
                false
            );
            startForegroundCompat(ongoing, "call_ringing", safeType);
            ScreenSecurityPlugin.emitIncomingCallToJs(
                activeNativeRingingCallId,
                safeCallerId,
                safeName,
                safeAvatar,
                safeType,
                "ring"
            );
            return;
        }

        Notification standbyOrCallBase = buildOngoingNotification(
            "call",
            safeName,
            "video".equals(safeType) ? "Incoming Video Call" : "Incoming Voice Call",
            false,
            false
        );
        startForegroundCompat(standbyOrCallBase, "call_ringing", safeType);

        Notification callNotif = buildIncomingCallNotification(
            activeNativeRingingCallId,
            safeCallerId,
            safeName,
            "video".equals(safeType) ? "Incoming Video Call" : "Incoming Voice Call",
            safeType,
            safeAvatar
        );
        postIncomingCallNotification(callNotif);
        launchIncomingCallActivityIfAllowed(
            activeNativeRingingCallId,
            safeCallerId,
            safeName,
            safeType,
            safeAvatar
        );
    }

    private void cancelNativeIncomingCallAlert(@Nullable String targetCallId) {
        String currentId = activeNativeRingingCallId;
        if (targetCallId != null && !targetCallId.trim().isEmpty() && currentId != null && !currentId.equals(targetCallId.trim())) {
            return;
        }
        mainHandler.removeCallbacks(callRingTimeoutRunnable);
        activeNativeRingingCallId = null;
        CallSessionPrefs.clearActiveRingingCall(getApplicationContext());
        cancelIncomingCallNotificationOnly();
        broadcastCloseIncomingCallUi(currentId != null ? currentId : targetCallId);
        stopIncomingCallRingtoneAndVibration();
        releaseScreenWakeLock();

        if (!manualSessionActive && !playlistActive && !ttsKeepAliveActive) {
            if (CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop) {
                enterStandbyCallWatcherMode();
            } else {
                releaseLocksAndAudioFocus();
                stopForegroundCompat();
                stopSelf();
            }
        }
    }

    private void cancelIncomingCallNotificationOnly() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(INCOMING_CALL_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }
    }

    private void broadcastCloseIncomingCallUi(@Nullable String callId) {
        try {
            Intent closeIntent = new Intent(ACTION_CLOSE_INCOMING_CALL_UI);
            closeIntent.setPackage(getPackageName());
            if (callId != null) {
                closeIntent.putExtra(EXTRA_CALL_ID, callId);
            }
            sendBroadcast(closeIntent);
        } catch (Throwable ignored) {
        }
    }

    private void postIncomingCallNotification(Notification notification) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(INCOMING_CALL_NOTIFICATION_ID, notification);
            }
        } catch (Throwable err) {
            // Fallback in case an OEM rejects CallStyle via notify()
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    Notification fallback = buildSimpleIncomingCallNotification(
                        activeNativeRingingCallId,
                        CallSessionPrefs.getActiveRingingCallerId(getApplicationContext()),
                        CallSessionPrefs.getActiveRingingCallerName(getApplicationContext()),
                        "Incoming Call",
                        CallSessionPrefs.getActiveRingingCallType(getApplicationContext()),
                        CallSessionPrefs.getActiveRingingCallerAvatar(getApplicationContext())
                    );
                    nm.notify(INCOMING_CALL_NOTIFICATION_ID, fallback);
                }
            } catch (Throwable ignored) {
            }
        }
    }

    private void launchIncomingCallActivityIfAllowed(
        @Nullable String callId,
        @Nullable String callerId,
        String callerName,
        String callType,
        @Nullable String callerAvatar
    ) {
        try {
            Intent fullIntent = buildIncomingCallActivityIntent(callId, callerId, callerName, callType, callerAvatar);
            startActivity(fullIntent);
        } catch (Throwable ignored) {
            // Android 10+ may restrict direct startActivity from background when unlocked;
            // fullScreenIntent + CallStyle heads-up WhatsApp banner automatically handles it!
        }
    }

    private Intent buildIncomingCallActivityIntent(
        @Nullable String callId,
        @Nullable String callerId,
        String callerName,
        String callType,
        @Nullable String callerAvatar
    ) {
        Intent intent = new Intent(this, IncomingCallActivity.class);
        intent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_NO_USER_ACTION
        );
        intent.putExtra(EXTRA_CALL_ID, callId != null ? callId : "");
        intent.putExtra(EXTRA_CALLER_ID, callerId != null ? callerId : "");
        intent.putExtra(EXTRA_CALLER_NAME, callerName != null ? callerName : "Family Member");
        intent.putExtra(EXTRA_CALL_TYPE, callType != null ? callType : "video");
        intent.putExtra(EXTRA_CALLER_AVATAR, callerAvatar != null ? callerAvatar : "");
        return intent;
    }

    private Intent buildMainActivityCallIntent(
        @Nullable String callId,
        @Nullable String callerId,
        String callerName,
        String callType,
        @Nullable String callerAvatar,
        String callAction
    ) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setAction("${APP_PACKAGE}.ACTION_OPEN_INCOMING_CALL_" + callAction);
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        launchIntent.putExtra("incomingCallId", callId != null ? callId : "");
        launchIntent.putExtra("senderId", callerId != null ? callerId : "");
        launchIntent.putExtra("callerName", callerName != null ? callerName : "Family Member");
        launchIntent.putExtra("callerAvatar", callerAvatar != null ? callerAvatar : "");
        launchIntent.putExtra("callType", callType != null ? callType : "video");
        launchIntent.putExtra("callAction", callAction);
        return launchIntent;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void setupMediaSession() {
        try {
            mediaSession = new MediaSession(this, "FamilyDeenQuranSession");
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    if (playlistActive && playlistPaused) {
                        resumePlaylistInternal();
                    }
                }

                @Override
                public void onPause() {
                    if (playlistActive && !playlistPaused) {
                        pausePlaylistInternal();
                    }
                }

                @Override
                public void onSkipToNext() {
                    if (playlistActive) {
                        jumpByAyahDelta(1);
                    }
                }

                @Override
                public void onSkipToPrevious() {
                    if (playlistActive) {
                        jumpByAyahDelta(-1);
                    }
                }

                @Override
                public void onStop() {
                    if (playlistActive) {
                        stopPlaylistAndMaybeService("idle", null);
                    }
                }
            }, mainHandler);
        } catch (Throwable ignored) {
        }
    }

    private void releaseMediaSession() {
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
                mediaSession = null;
            }
        } catch (Throwable ignored) {
        }
    }

    private void updateMediaSessionState(PlaylistTrack track, boolean playing) {
        if (mediaSession == null) return;
        try {
            mediaSession.setActive(true);
            MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, track.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, track.subtitle)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "Family Deen Chat · " + surahName);
            mediaSession.setMetadata(metaBuilder.build());

            long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_STOP;

            PlaybackState state = new PlaybackState.Builder()
                .setActions(actions)
                .setState(
                    playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                    PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                    playing ? playbackRate : 0f
                )
                .build();
            mediaSession.setPlaybackState(state);
        } catch (Throwable ignored) {
        }
    }

    private void ensureTtsInitialized() {
        if (ttsReady || ttsInitializing) return;
        ttsInitializing = true;
        try {
            ttsEngine = new TextToSpeech(getApplicationContext(), status -> {
                ttsInitializing = false;
                if (status == TextToSpeech.SUCCESS && ttsEngine != null) {
                    ttsReady = true;
                    configureTtsListener();
                    if (pendingTtsTrackToken == activeTrackToken && playlistActive && !playlistPaused) {
                        PlaylistTrack track = getCurrentTrackSafe();
                        if (track != null && ("tts".equals(track.type) || "hindi".equals(track.step))) {
                            mainHandler.post(() -> speakWithTtsEngine(track.text, track.lang, playbackRate, activeTrackToken));
                        }
                    }
                } else {
                    ttsReady = false;
                }
            });
        } catch (Throwable ignored) {
            ttsInitializing = false;
            ttsReady = false;
        }
    }

    private void configureTtsListener() {
        if (ttsEngine == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                ttsEngine.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
            }
            ttsEngine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                }

                @Override
                public void onDone(String utteranceId) {
                    if (utteranceId != null && utteranceId.equals(activeTtsFinalUtteranceId)) {
                        final long tokenAtDone = activeTrackToken;
                        mainHandler.post(() -> onCurrentTrackCompleted(tokenAtDone));
                    }
                }

                @Override
                @SuppressWarnings("deprecation")
                public void onError(String utteranceId) {
                    final long tokenAtErr = activeTrackToken;
                    mainHandler.post(() -> onCurrentTrackCompleted(tokenAtErr));
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    final long tokenAtErr = activeTrackToken;
                    mainHandler.post(() -> onCurrentTrackCompleted(tokenAtErr));
                }
            });
        } catch (Throwable ignored) {
        }
    }

    private void shutdownTtsEngine() {
        try {
            if (ttsEngine != null) {
                ttsEngine.stop();
                ttsEngine.shutdown();
                ttsEngine = null;
            }
        } catch (Throwable ignored) {
        }
        ttsReady = false;
        ttsInitializing = false;
    }

    @Nullable
    private PlaylistTrack getCurrentTrackSafe() {
        if (currentIndex < 0 || currentIndex >= activeTracks.size()) return null;
        return activeTracks.get(currentIndex);
    }

    private void stopActiveTrackEngines() {
        activeTrackToken++;
        pendingTtsTrackToken = -1L;
        activeTtsFinalUtteranceId = "";
        if (pauseAdvanceRunnable != null) {
            mainHandler.removeCallbacks(pauseAdvanceRunnable);
            pauseAdvanceRunnable = null;
        }
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.stop();
                }
            } catch (Throwable ignored) {
            }
            try {
                mediaPlayer.reset();
            } catch (Throwable ignored) {
            }
            mediaPlayerPrepared = false;
        }
        if (ttsEngine != null) {
            try {
                ttsEngine.stop();
            } catch (Throwable ignored) {
            }
        }
    }

    private void playTrackAtIndex(int idx) {
        if (idx < 0 || idx >= activeTracks.size()) {
            stopPlaylistAndMaybeService("completed", null);
            return;
        }

        stopActiveTrackEngines();
        currentIndex = idx;
        playlistActive = true;
        playlistPaused = false;
        usedFallbackForTrack = false;
        final long trackToken = activeTrackToken;

        final PlaylistTrack track = activeTracks.get(idx);
        updateMediaSessionState(track, true);
        Notification notif = buildOngoingNotification("media", track.title, track.subtitle, true, false);
        startForegroundCompat(notif, "media", "voice");
        emitPlaylistState("playing", track, null);

        if ("pause".equals(track.type)) {
            long delayMs = track.durationMs > 0L ? track.durationMs : 2500L;
            pauseAdvanceRunnable = () -> onCurrentTrackCompleted(trackToken);
            mainHandler.postDelayed(pauseAdvanceRunnable, delayMs);
            return;
        }

        if ("tts".equals(track.type)) {
            speakWithTtsEngine(track.text, track.lang, playbackRate, trackToken);
            return;
        }

        // Standard "audio" URL playback with native MediaPlayer
        startMediaPlayerForUrl(track.url, track, trackToken);
    }

    private void startMediaPlayerForUrl(String urlToPlay, PlaylistTrack track, long trackToken) {
        if (urlToPlay == null || urlToPlay.trim().isEmpty()) {
            if ("hindi".equals(track.step) && track.text != null && !track.text.trim().isEmpty()) {
                speakWithTtsEngine(track.text, track.lang, playbackRate, trackToken);
            } else {
                onCurrentTrackCompleted(trackToken);
            }
            return;
        }
        try {
            if (mediaPlayer == null) {
                mediaPlayer = new MediaPlayer();
            } else {
                mediaPlayer.reset();
            }
            mediaPlayerPrepared = false;
            mediaPlayer.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            mediaPlayer.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            );

            mediaPlayer.setOnPreparedListener(mp -> {
                if (trackToken != activeTrackToken || !playlistActive || playlistPaused) {
                    return;
                }
                mediaPlayerPrepared = true;
                applySpeedOnPlayer(mp);
                try {
                    mp.start();
                } catch (Throwable ignored) {
                }
            });

            mediaPlayer.setOnCompletionListener(mp -> {
                if (trackToken != activeTrackToken || !playlistActive) {
                    return;
                }
                mainHandler.post(() -> onCurrentTrackCompleted(trackToken));
            });

            mediaPlayer.setOnErrorListener((mp, what, extra) -> {
                if (trackToken != activeTrackToken || !playlistActive) {
                    return true;
                }
                if (!usedFallbackForTrack && track.fallbackUrl != null && !track.fallbackUrl.trim().isEmpty()) {
                    usedFallbackForTrack = true;
                    mainHandler.post(() -> startMediaPlayerForUrl(track.fallbackUrl, track, trackToken));
                    return true;
                }
                if ("hindi".equals(track.step) && track.text != null && !track.text.trim().isEmpty()) {
                    mainHandler.post(() -> speakWithTtsEngine(track.text, track.lang, playbackRate, trackToken));
                    return true;
                }
                mainHandler.post(() -> stopPlaylistAndMaybeService("error", "Audio stream unavailable."));
                return true;
            });

            mediaPlayer.setDataSource(urlToPlay);
            mediaPlayer.prepareAsync();
        } catch (Throwable err) {
            if (!usedFallbackForTrack && track.fallbackUrl != null && !track.fallbackUrl.trim().isEmpty()) {
                usedFallbackForTrack = true;
                startMediaPlayerForUrl(track.fallbackUrl, track, trackToken);
            } else if ("hindi".equals(track.step) && track.text != null && !track.text.trim().isEmpty()) {
                speakWithTtsEngine(track.text, track.lang, playbackRate, trackToken);
            } else {
                stopPlaylistAndMaybeService("error", "Unable to start audio stream.");
            }
        }
    }

    private void applyLiveMediaPlayerSpeed() {
        if (mediaPlayer != null && mediaPlayerPrepared) {
            applySpeedOnPlayer(mediaPlayer);
        }
    }

    private void applySpeedOnPlayer(MediaPlayer mp) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PlaybackParams params = mp.getPlaybackParams();
                params.setSpeed(playbackRate);
                mp.setPlaybackParams(params);
            } catch (Throwable ignored) {
            }
        }
    }

    private void speakWithTtsEngine(String rawText, String langTag, float rate, long trackToken) {
        if (rawText == null || rawText.trim().isEmpty()) {
            onCurrentTrackCompleted(trackToken);
            return;
        }
        ensureTtsInitialized();
        if (!ttsReady || ttsEngine == null) {
            pendingTtsTrackToken = trackToken;
            return;
        }

        try {
            Locale locale = resolveBestLocale(ttsEngine, langTag);
            if (locale != null) {
                ttsEngine.setLanguage(locale);
            }
            ttsEngine.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));

            List<String> chunks = splitTtsText(rawText.trim(), 3000);
            if (chunks.isEmpty()) {
                onCurrentTrackCompleted(trackToken);
                return;
            }
            activeTtsFinalUtteranceId = "fdc_q_" + trackToken + "_" + (chunks.size() - 1);
            Bundle params = new Bundle();
            params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC);

            for (int i = 0; i < chunks.size(); i++) {
                String uid = "fdc_q_" + trackToken + "_" + i;
                int queueMode = i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                ttsEngine.speak(chunks.get(i), queueMode, params, uid);
            }
        } catch (Throwable ignored) {
            onCurrentTrackCompleted(trackToken);
        }
    }

    @Nullable
    public static Locale resolveBestLocale(TextToSpeech tts, @Nullable String langTag) {
        if (tts == null) return null;
        String lower = langTag != null ? langTag.trim().toLowerCase(Locale.ROOT) : "hi-in";
        List<Locale> candidates = new ArrayList<>();
        if (lower.startsWith("ar")) {
            candidates.add(new Locale("ar", "SA"));
            candidates.add(new Locale("ar"));
            candidates.add(Locale.ENGLISH);
        } else if (lower.startsWith("en")) {
            candidates.add(Locale.US);
            candidates.add(Locale.ENGLISH);
        } else {
            candidates.add(new Locale("hi", "IN"));
            candidates.add(new Locale("hi"));
            candidates.add(Locale.ENGLISH);
        }
        for (Locale loc : candidates) {
            try {
                int avail = tts.isLanguageAvailable(loc);
                if (avail >= TextToSpeech.LANG_AVAILABLE) {
                    return loc;
                }
            } catch (Throwable ignored) {
            }
        }
        return Locale.ENGLISH;
    }

    public static List<String> splitTtsText(String text, int maxLen) {
        List<String> chunks = new ArrayList<>();
        if (text == null) return chunks;
        String remaining = text.trim();
        while (!remaining.isEmpty()) {
            if (remaining.length() <= maxLen) {
                chunks.add(remaining);
                break;
            }
            int cut = -1;
            for (int i = maxLen; i >= Math.max(0, maxLen - 500); i--) {
                char c = remaining.charAt(i);
                if (c == '\\u0964' || c == '.' || c == '?' || c == '!' || c == '\\n' || c == ' ') {
                    cut = i + 1;
                    break;
                }
            }
            if (cut <= 0) cut = maxLen;
            chunks.add(remaining.substring(0, cut).trim());
            remaining = remaining.substring(cut).trim();
        }
        return chunks;
    }

    private void onCurrentTrackCompleted(long completedToken) {
        if (completedToken != activeTrackToken || !playlistActive || playlistPaused) {
            return;
        }
        PlaylistTrack finished = getCurrentTrackSafe();
        if (finished == null) {
            stopPlaylistAndMaybeService("completed", null);
            return;
        }

        if (soloMode) {
            stopPlaylistAndMaybeService("completed", null);
            return;
        }

        int finishedAyahIdx = finished.ayahIndex;
        int nextIdx = currentIndex + 1;

        if ("ayah".equals(loopMode)) {
            if (nextIdx < activeTracks.size() && activeTracks.get(nextIdx).ayahIndex == finishedAyahIdx) {
                playTrackAtIndex(nextIdx);
                return;
            }
            // Loop back to first track of same ayah
            for (int i = 0; i < activeTracks.size(); i++) {
                if (activeTracks.get(i).ayahIndex == finishedAyahIdx) {
                    playTrackAtIndex(i);
                    return;
                }
            }
        }

        if (nextIdx < activeTracks.size()) {
            playTrackAtIndex(nextIdx);
            return;
        }

        if ("surah".equals(loopMode) && !activeTracks.isEmpty()) {
            playTrackAtIndex(0);
            return;
        }

        stopPlaylistAndMaybeService("completed", null);
    }

    private void pausePlaylistInternal() {
        PlaylistTrack track = getCurrentTrackSafe();
        playlistPaused = true;
        if (pauseAdvanceRunnable != null) {
            mainHandler.removeCallbacks(pauseAdvanceRunnable);
            pauseAdvanceRunnable = null;
        }
        if ("audio".equals(track != null ? track.type : "") && mediaPlayer != null && mediaPlayerPrepared) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.pause();
                }
            } catch (Throwable ignored) {
            }
        } else {
            // Cancel TTS / gap cleanly so Resume replays the current step cleanly
            if (ttsEngine != null) {
                try {
                    ttsEngine.stop();
                } catch (Throwable ignored) {
                }
            }
            activeTrackToken++;
        }

        if (track != null) {
            updateMediaSessionState(track, false);
            Notification notif = buildOngoingNotification("media", track.title, "Paused · " + track.subtitle, true, true);
            startForegroundCompat(notif, "media", "voice");
            emitPlaylistState("paused", track, null);
        }
    }

    private void resumePlaylistInternal() {
        PlaylistTrack track = getCurrentTrackSafe();
        if (track == null) return;
        playlistPaused = false;
        acquireLocks();
        configureAudioFocus("media", false);

        if ("audio".equals(track.type) && mediaPlayer != null && mediaPlayerPrepared) {
            try {
                applySpeedOnPlayer(mediaPlayer);
                mediaPlayer.start();
                updateMediaSessionState(track, true);
                Notification notif = buildOngoingNotification("media", track.title, track.subtitle, true, false);
                startForegroundCompat(notif, "media", "voice");
                emitPlaylistState("playing", track, null);
                return;
            } catch (Throwable ignored) {
            }
        }
        playTrackAtIndex(currentIndex);
    }

    private void jumpByAyahDelta(int delta) {
        if (activeTracks.isEmpty()) return;
        PlaylistTrack curr = getCurrentTrackSafe();
        int currentAyahIdx = curr != null ? curr.ayahIndex : 0;
        int targetAyahIdx = currentAyahIdx + delta;
        if (targetAyahIdx < 0) targetAyahIdx = 0;

        int foundIndex = -1;
        for (int i = 0; i < activeTracks.size(); i++) {
            if (activeTracks.get(i).ayahIndex == targetAyahIdx) {
                foundIndex = i;
                break;
            }
        }
        if (foundIndex == -1 && delta > 0) {
            // Stay on or wrap to start if surah loop
            if ("surah".equals(loopMode)) {
                foundIndex = 0;
            } else {
                return;
            }
        }
        if (foundIndex == -1) {
            foundIndex = 0;
        }
        playTrackAtIndex(foundIndex);
    }

    private void seekToAyahIndex(int targetAyahIndex) {
        for (int i = 0; i < activeTracks.size(); i++) {
            if (activeTracks.get(i).ayahIndex == targetAyahIndex) {
                playTrackAtIndex(i);
                return;
            }
        }
    }

    private void stopPlaylistAndMaybeService(String terminalState, @Nullable String message) {
        PlaylistTrack lastTrack = getCurrentTrackSafe();
        stopActiveTrackEngines();
        playlistActive = false;
        playlistPaused = false;
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                PlaybackState stopped = new PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, 0L, 0f)
                    .build();
                mediaSession.setPlaybackState(stopped);
            } catch (Throwable ignored) {
            }
        }
        emitPlaylistState(terminalState, lastTrack, message);

        if (!manualSessionActive && !ttsKeepAliveActive && activeNativeRingingCallId == null) {
            if (CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop) {
                enterStandbyCallWatcherMode();
                return;
            }
            releaseLocksAndAudioFocus();
            stopForegroundCompat();
            stopSelf();
        }
    }

    private void emitPlaylistState(String state, @Nullable PlaylistTrack track, @Nullable String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("state", state);
            obj.put("queueIndex", currentIndex);
            obj.put("ayahIndex", track != null ? track.ayahIndex : 0);
            obj.put("ayahNumber", track != null ? track.ayahNumber : 1);
            obj.put("step", track != null ? track.step : "arabic");
            obj.put("surahNumber", surahNumber);
            obj.put("surahName", surahName);
            if (message != null && !message.isEmpty()) {
                obj.put("message", message);
            }
            synchronized (QUEUE_LOCK) {
                lastEmittedState = obj;
            }
            PlaylistStateListener listener = stateListener;
            if (listener != null) {
                listener.onStateChanged(new JSONObject(obj.toString()));
            }
        } catch (Throwable ignored) {
        }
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
            if (nm != null && nm.getNotificationChannel(STANDBY_CHANNEL_ID) == null) {
                NotificationChannel standbyChannel = new NotificationChannel(
                    STANDBY_CHANNEL_ID,
                    "Family Call Listener (Silent)",
                    NotificationManager.IMPORTANCE_MIN
                );
                standbyChannel.setDescription("Silently listens for incoming family voice and video calls when the app is closed.");
                standbyChannel.setShowBadge(false);
                standbyChannel.setSound(null, null);
                standbyChannel.enableVibration(false);
                standbyChannel.enableLights(false);
                standbyChannel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
                nm.createNotificationChannel(standbyChannel);
            }
            if (nm != null && nm.getNotificationChannel(INCOMING_CALL_CHANNEL_ID) == null) {
                NotificationChannel callChannel = new NotificationChannel(
                    INCOMING_CALL_CHANNEL_ID,
                    "Incoming Family Calls",
                    NotificationManager.IMPORTANCE_HIGH
                );
                callChannel.setDescription("WhatsApp-style full-screen and banner alerts for incoming family voice and video calls.");
                callChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                callChannel.enableLights(true);
                callChannel.setLightColor(0xFF16A34A);
                callChannel.enableVibration(false);
                callChannel.setSound(null, null);
                callChannel.setShowBadge(true);
                try {
                    callChannel.setBypassDnd(true);
                } catch (Throwable ignored) {
                }
                nm.createNotificationChannel(callChannel);
            }
            if (nm != null && nm.getNotificationChannel(SOS_ALARM_CHANNEL_ID) == null) {
                NotificationChannel sosChannel = new NotificationChannel(
                    SOS_ALARM_CHANNEL_ID,
                    "SOS & Safety Alarms",
                    NotificationManager.IMPORTANCE_HIGH
                );
                sosChannel.setDescription("Full-volume emergency SOS and overdue check-in siren alerts.");
                sosChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                sosChannel.enableLights(true);
                sosChannel.setLightColor(0xFFDC2626);
                sosChannel.enableVibration(true);
                sosChannel.setSound(null, null);
                sosChannel.setShowBadge(true);
                try {
                    sosChannel.setBypassDnd(true);
                } catch (Throwable ignored) {
                }
                nm.createNotificationChannel(sosChannel);
            }
        }
    }

    private Notification buildStandbyNotification() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 41087, launchIntent, piFlags);
        int iconRes = getApplicationInfo().icon;
        if (iconRes == 0) {
            iconRes = android.R.drawable.sym_call_incoming;
        }
        return new NotificationCompat.Builder(this, STANDBY_CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle("Family Deen Chat")
            .setContentText("Ready for incoming family calls")
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .build();
    }

    private Notification buildIncomingCallNotification(
        @Nullable String callId,
        @Nullable String callerId,
        String title,
        String subtitle,
        String callType,
        @Nullable String callerAvatar
    ) {
        String safeTitle = title != null && !title.trim().isEmpty() ? title.trim() : "Family Member";
        String safeType = "voice".equalsIgnoreCase(callType) ? "voice" : "video";
        String displaySub = subtitle != null && !subtitle.trim().isEmpty()
            ? subtitle
            : ("video".equals(safeType) ? "Incoming Video Call" : "Incoming Voice Call");

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        // Direct Activity PendingIntents (compliant with Android 12+ notification trampoline ban)
        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            41091,
            buildMainActivityCallIntent(callId, callerId, safeTitle, safeType, callerAvatar, "ring"),
            piFlags
        );
        PendingIntent answerPi = PendingIntent.getActivity(
            this,
            41092,
            buildMainActivityCallIntent(callId, callerId, safeTitle, safeType, callerAvatar, "accept"),
            piFlags
        );
        PendingIntent fullScreenPi = PendingIntent.getActivity(
            this,
            41093,
            buildIncomingCallActivityIntent(callId, callerId, safeTitle, safeType, callerAvatar),
            piFlags
        );

        Intent declineIntent = new Intent(this, IncomingCallActionReceiver.class);
        declineIntent.setAction(IncomingCallActionReceiver.ACTION_DECLINE_CALL);
        declineIntent.putExtra(EXTRA_CALL_ID, callId != null ? callId : "");
        declineIntent.putExtra(EXTRA_CALLER_ID, callerId != null ? callerId : "");
        PendingIntent declinePi = PendingIntent.getBroadcast(this, 41094, declineIntent, piFlags);

        int iconRes = getApplicationInfo().icon;
        if (iconRes == 0) {
            iconRes = android.R.drawable.sym_call_incoming;
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, INCOMING_CALL_CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(safeTitle)
            .setContentText(displaySub)
            .setSubText("Family Deen Chat")
            .setColor(0xFF15803D)
            .setColorized(true)
            .setContentIntent(contentPi)
            .setFullScreenIntent(fullScreenPi, true)
            .setOngoing(true)
            .setAutoCancel(false)
            .setOnlyAlertOnce(false)
            .setTimeoutAfter(MAX_NATIVE_RING_DURATION_MS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX);

        try {
            Person callerPerson = new Person.Builder()
                .setName(safeTitle)
                .setImportant(true)
                .build();
            NotificationCompat.CallStyle callStyle = NotificationCompat.CallStyle
                .forIncomingCall(callerPerson, declinePi, answerPi)
                .setIsVideo("video".equals(safeType))
                .setAnswerButtonColorHint(0xFF16A34A)
                .setDeclineButtonColorHint(0xFFDC2626);
            builder.setStyle(callStyle);
        } catch (Throwable ignored) {
            builder.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", declinePi);
            builder.addAction(android.R.drawable.ic_menu_call, "Accept", answerPi);
        }

        Notification built = builder.build();
        built.flags |= Notification.FLAG_INSISTENT | Notification.FLAG_ONGOING_EVENT | Notification.FLAG_NO_CLEAR;
        return built;
    }

    private Notification buildSimpleIncomingCallNotification(
        @Nullable String callId,
        @Nullable String callerId,
        String title,
        String subtitle,
        String callType,
        @Nullable String callerAvatar
    ) {
        String safeTitle = title != null && !title.trim().isEmpty() ? title.trim() : "Family Member";
        String safeType = "voice".equalsIgnoreCase(callType) ? "voice" : "video";
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            41091,
            buildMainActivityCallIntent(callId, callerId, safeTitle, safeType, callerAvatar, "ring"),
            piFlags
        );
        PendingIntent answerPi = PendingIntent.getActivity(
            this,
            41092,
            buildMainActivityCallIntent(callId, callerId, safeTitle, safeType, callerAvatar, "accept"),
            piFlags
        );
        PendingIntent fullScreenPi = PendingIntent.getActivity(
            this,
            41093,
            buildIncomingCallActivityIntent(callId, callerId, safeTitle, safeType, callerAvatar),
            piFlags
        );
        Intent declineIntent = new Intent(this, IncomingCallActionReceiver.class);
        declineIntent.setAction(IncomingCallActionReceiver.ACTION_DECLINE_CALL);
        declineIntent.putExtra(EXTRA_CALL_ID, callId != null ? callId : "");
        PendingIntent declinePi = PendingIntent.getBroadcast(this, 41094, declineIntent, piFlags);
        int iconRes = getApplicationInfo().icon;
        if (iconRes == 0) {
            iconRes = android.R.drawable.sym_call_incoming;
        }
        return new NotificationCompat.Builder(this, INCOMING_CALL_CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(safeTitle)
            .setContentText(subtitle != null ? subtitle : "Incoming Call")
            .setContentIntent(contentPi)
            .setFullScreenIntent(fullScreenPi, true)
            .setOngoing(true)
            .setAutoCancel(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", declinePi)
            .addAction(android.R.drawable.ic_menu_call, "Accept", answerPi)
            .build();
    }

    @SuppressWarnings("deprecation")
    private void acquireScreenWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH && pm.isInteractive()) {
                return;
            }
            if (screenWakeLock == null) {
                screenWakeLock = pm.newWakeLock(
                    PowerManager.FULL_WAKE_LOCK
                        | PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | PowerManager.ON_AFTER_RELEASE,
                    "${APP_PACKAGE}:IncomingCallScreenWake"
                );
                screenWakeLock.setReferenceCounted(false);
            }
            if (!screenWakeLock.isHeld()) {
                screenWakeLock.acquire(48_000L);
            }
        } catch (Throwable ignored) {
        }
    }

    private void releaseScreenWakeLock() {
        try {
            if (screenWakeLock != null && screenWakeLock.isHeld()) {
                screenWakeLock.release();
            }
        } catch (Throwable ignored) {
        }
    }

    private void startIncomingCallRingtoneAndVibration() {
        int ringerMode = AudioManager.RINGER_MODE_NORMAL;
        try {
            if (audioManager != null) {
                ringerMode = audioManager.getRingerMode();
            }
        } catch (Throwable ignored) {
        }

        // Start looping native system ringtone only in NORMAL ringer mode
        if (ringerMode == AudioManager.RINGER_MODE_NORMAL && !callRingtonePlaying) {
            try {
                Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                if (ringUri == null) {
                    ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                }
                if (ringUri != null) {
                    if (callRingtonePlayer != null) {
                        try {
                            callRingtonePlayer.stop();
                            callRingtonePlayer.release();
                        } catch (Throwable ignored) {
                        }
                        callRingtonePlayer = null;
                    }
                    MediaPlayer mp = new MediaPlayer();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        mp.setAudioAttributes(
                            new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build()
                        );
                    } else {
                        @SuppressWarnings("deprecation")
                        int streamType = AudioManager.STREAM_RING;
                        mp.setAudioStreamType(streamType);
                    }
                    mp.setDataSource(getApplicationContext(), ringUri);
                    mp.setLooping(true);
                    mp.prepare();
                    mp.start();
                    callRingtonePlayer = mp;
                    callRingtonePlaying = true;
                }
            } catch (Throwable ignored) {
                callRingtonePlaying = false;
                // Fallback to Android Ringtone API for OEM ROMs where MediaPlayer blocks default ringtone URI
                try {
                    Uri fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                    if (fallbackUri == null) {
                        fallbackUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                    }
                    if (fallbackUri != null) {
                        Ringtone rt = RingtoneManager.getRingtone(getApplicationContext(), fallbackUri);
                        if (rt != null) {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                                rt.setAudioAttributes(
                                    new AudioAttributes.Builder()
                                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                        .build()
                                );
                            }
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                                rt.setLooping(true);
                            }
                            rt.play();
                            callRingtoneFallback = rt;
                            callRingtonePlaying = true;
                        }
                    }
                } catch (Throwable fallbackIgnored) {
                    callRingtonePlaying = false;
                }
            }
        }

        // Start repeating WhatsApp-style vibration in NORMAL or VIBRATE ringer mode
        if (ringerMode != AudioManager.RINGER_MODE_SILENT && !callVibrating) {
            try {
                if (callVibrator == null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                        if (vm != null) {
                            callVibrator = vm.getDefaultVibrator();
                        }
                    } else {
                        @SuppressWarnings("deprecation")
                        Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                        callVibrator = v;
                    }
                }
                if (callVibrator != null && callVibrator.hasVibrator()) {
                    long[] pattern = new long[]{0L, 800L, 1200L};
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        AudioAttributes vibAttrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();
                        @SuppressWarnings("deprecation")
                        VibrationEffect effect = VibrationEffect.createWaveform(pattern, 0);
                        callVibrator.vibrate(effect, vibAttrs);
                    } else {
                        @SuppressWarnings("deprecation")
                        int repeatIdx = 0;
                        callVibrator.vibrate(pattern, repeatIdx);
                    }
                    callVibrating = true;
                }
            } catch (Throwable ignored) {
                callVibrating = false;
            }
        }
    }

    private void stopIncomingCallRingtoneAndVibration() {
        callRingtonePlaying = false;
        if (callRingtonePlayer != null) {
            try {
                if (callRingtonePlayer.isPlaying()) {
                    callRingtonePlayer.stop();
                }
            } catch (Throwable ignored) {
            }
            try {
                callRingtonePlayer.release();
            } catch (Throwable ignored) {
            }
            callRingtonePlayer = null;
        }
        if (callRingtoneFallback != null) {
            try {
                if (callRingtoneFallback.isPlaying()) {
                    callRingtoneFallback.stop();
                }
            } catch (Throwable ignored) {
            }
            callRingtoneFallback = null;
        }
        callVibrating = false;
        if (callVibrator != null) {
            try {
                callVibrator.cancel();
            } catch (Throwable ignored) {
            }
        }
    }

    private void startEmergencySirenInternal(
        @Nullable String rawTitle,
        @Nullable String rawBody,
        @Nullable String rawKind,
        long requestedMaxMs
    ) {
        createNotificationChannel();
        if (audioManager == null) {
            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        }

        String safeTitle = rawTitle != null && !rawTitle.trim().isEmpty()
            ? rawTitle.trim()
            : "SOS Emergency Alert";
        String safeBody = rawBody != null && !rawBody.trim().isEmpty()
            ? rawBody.trim()
            : "Emergency siren active. Tap to open app & view live GPS.";
        String safeKind = rawKind != null && !rawKind.trim().isEmpty()
            ? rawKind.trim().toLowerCase(Locale.US)
            : "sos";
        long clampedMaxMs = Math.min(Math.max(requestedMaxMs, 10_000L), HARD_CAP_SIREN_MAX_MS);

        if (playlistActive && !playlistPaused) {
            pausePlaylistInternal();
        }

        acquireLocks();
        acquireScreenWakeLock();

        // Save previous STREAM_ALARM volume once so we always restore the user's exact setting on stop
        if (audioManager != null) {
            try {
                if (sosSavedAlarmVolume < 0) {
                    sosSavedAlarmVolume = audioManager.getStreamVolume(AudioManager.STREAM_ALARM);
                }
                int maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_ALARM);
                if (maxVol > 0) {
                    audioManager.setStreamVolume(AudioManager.STREAM_ALARM, maxVol, 0);
                }
            } catch (Throwable ignored) {
                // DND restriction on some devices may deny programmatic volume boost; audio still routes via USAGE_ALARM
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    AudioAttributes alarmAttrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                    sosAudioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                        .setAudioAttributes(alarmAttrs)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build();
                    audioManager.requestAudioFocus(sosAudioFocusRequest);
                } else {
                    @SuppressWarnings("deprecation")
                    int ignoredFocus = audioManager.requestAudioFocus(
                        focusChangeListener,
                        AudioManager.STREAM_ALARM,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE
                    );
                }
            } catch (Throwable ignored) {
            }
        }

        // Stop any previous siren engine without restoring volume yet
        releaseSosAudioOnly();

        boolean startedPlayer = false;
        try {
            Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (alarmUri == null) {
                alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            }
            if (alarmUri == null) {
                alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }
            if (alarmUri != null) {
                MediaPlayer mp = new MediaPlayer();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    mp.setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    );
                } else {
                    @SuppressWarnings("deprecation")
                    int legacyStream = AudioManager.STREAM_ALARM;
                    mp.setAudioStreamType(legacyStream);
                }
                mp.setDataSource(getApplicationContext(), alarmUri);
                mp.setLooping(true);
                mp.setVolume(1.0f, 1.0f);
                mp.prepare();
                mp.start();
                sosSirenPlayer = mp;
                startedPlayer = true;
            }
        } catch (Throwable ignored) {
            startedPlayer = false;
        }

        // Fallback to loud STREAM_ALARM ToneGenerator pulses if default alarm URI is unavailable
        if (!startedPlayer) {
            try {
                sosToneGenerator = new ToneGenerator(AudioManager.STREAM_ALARM, 100);
                sosTonePulseRunnable = new Runnable() {
                    @Override
                    public void run() {
                        if (!sosSirenActive || sosToneGenerator == null) return;
                        try {
                            sosToneGenerator.startTone(ToneGenerator.TONE_CDMA_EMERGENCY_RINGBACK, 700);
                        } catch (Throwable ignored) {
                        }
                        mainHandler.postDelayed(this, 900L);
                    }
                };
                sosSirenActive = true;
                mainHandler.post(sosTonePulseRunnable);
            } catch (Throwable ignored) {
            }
        }

        sosSirenActive = true;

        // Continuous USAGE_ALARM vibration (bypasses normal Silent mode)
        try {
            if (sosVibrator == null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    if (vm != null) {
                        sosVibrator = vm.getDefaultVibrator();
                    }
                } else {
                    @SuppressWarnings("deprecation")
                    Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                    sosVibrator = v;
                }
            }
            if (sosVibrator != null && sosVibrator.hasVibrator()) {
                long[] pattern = new long[]{0L, 600L, 200L, 600L, 200L, 1000L};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    AudioAttributes vibAttrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                    @SuppressWarnings("deprecation")
                    VibrationEffect effect = VibrationEffect.createWaveform(pattern, 0);
                    sosVibrator.vibrate(effect, vibAttrs);
                } else {
                    @SuppressWarnings("deprecation")
                    int repeatIdx = 0;
                    sosVibrator.vibrate(pattern, repeatIdx);
                }
            }
        } catch (Throwable ignored) {
        }

        // Post bypass-DND full-screen alarm notification with direct Stop Siren button
        try {
            Intent launchIntent = new Intent(this, MainActivity.class);
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            boolean isSosKind = "sos".equals(safeKind);
            launchIntent.putExtra("eventType", isSosKind ? "sos_emergency" : "safe_checkin");
            if (!isSosKind) {
                launchIntent.putExtra("url", "/?openModal=safe-checkin&tab=family");
                launchIntent.putExtra("tab", "family");
            }
            launchIntent.putExtra("urgentAlarm", "true");
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent launchPi = PendingIntent.getActivity(this, 41095, launchIntent, piFlags);

            Intent stopIntent = new Intent(this, KeepAliveForegroundService.class);
            stopIntent.setAction(ACTION_STOP_EMERGENCY_SIREN);
            PendingIntent stopPi = PendingIntent.getService(this, 41096, stopIntent, piFlags);

            int iconRes = getApplicationInfo().icon;
            if (iconRes == 0) iconRes = android.R.drawable.ic_dialog_alert;

            Notification alarmNotif = new NotificationCompat.Builder(this, SOS_ALARM_CHANNEL_ID)
                .setSmallIcon(iconRes)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                .setContentIntent(launchPi)
                .setFullScreenIntent(launchPi, true)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setOnlyAlertOnce(false)
                .setColor(0xFFDC2626)
                .addAction(android.R.drawable.ic_lock_silent_mode, "Stop Siren", stopPi)
                .build();

            if (!playlistActive && !ttsKeepAliveActive && !manualSessionActive && activeNativeRingingCallId == null) {
                startForegroundCompat(alarmNotif, "emergency_siren", "voice");
            }
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(SOS_ALARM_NOTIFICATION_ID, alarmNotif);
            }
        } catch (Throwable ignored) {
        }

        mainHandler.removeCallbacks(sosAutoStopRunnable);
        mainHandler.postDelayed(sosAutoStopRunnable, clampedMaxMs);
    }

    private void releaseSosAudioOnly() {
        if (sosTonePulseRunnable != null) {
            mainHandler.removeCallbacks(sosTonePulseRunnable);
            sosTonePulseRunnable = null;
        }
        if (sosSirenPlayer != null) {
            try {
                if (sosSirenPlayer.isPlaying()) {
                    sosSirenPlayer.stop();
                }
            } catch (Throwable ignored) {
            }
            try {
                sosSirenPlayer.release();
            } catch (Throwable ignored) {
            }
            sosSirenPlayer = null;
        }
        if (sosToneGenerator != null) {
            try {
                sosToneGenerator.stopTone();
                sosToneGenerator.release();
            } catch (Throwable ignored) {
            }
            sosToneGenerator = null;
        }
    }

    private void stopEmergencySirenInternal(boolean mayStopService) {
        sosSirenActive = false;
        mainHandler.removeCallbacks(sosAutoStopRunnable);
        releaseSosAudioOnly();

        if (sosVibrator != null) {
            try {
                sosVibrator.cancel();
            } catch (Throwable ignored) {
            }
        }

        if (audioManager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && sosAudioFocusRequest != null) {
                try {
                    audioManager.abandonAudioFocusRequest(sosAudioFocusRequest);
                } catch (Throwable ignored) {
                }
                sosAudioFocusRequest = null;
            }
            if (sosSavedAlarmVolume >= 0) {
                try {
                    int maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_ALARM);
                    int restoreVol = Math.min(Math.max(sosSavedAlarmVolume, 0), maxVol);
                    audioManager.setStreamVolume(AudioManager.STREAM_ALARM, restoreVol, 0);
                } catch (Throwable ignored) {
                }
                sosSavedAlarmVolume = -1;
            }
        }

        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(SOS_ALARM_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }

        if (mayStopService && !playlistActive && !ttsKeepAliveActive && !manualSessionActive && activeNativeRingingCallId == null) {
            if (CallSessionPrefs.isEnabled(getApplicationContext()) && !explicitWatcherStop) {
                enterStandbyCallWatcherMode();
            } else {
                releaseScreenWakeLock();
                stopForegroundCompat();
                stopSelf();
            }
        }
    }

    private void applyCallAudioRoute(boolean speaker, boolean forceExplicit) {
        if (audioManager == null) return;
        try {
            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
                if (devices != null && !devices.isEmpty()) {
                    // When not explicitly overridden, prefer connected Bluetooth / wired headset automatically
                    if (!forceExplicit) {
                        for (AudioDeviceInfo dev : devices) {
                            int type = dev.getType();
                            if (
                                type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                                    || type == AudioDeviceInfo.TYPE_BLE_HEADSET
                                    || type == AudioDeviceInfo.TYPE_WIRED_HEADSET
                                    || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                                    || type == AudioDeviceInfo.TYPE_USB_HEADSET
                            ) {
                                audioManager.setCommunicationDevice(dev);
                                return;
                            }
                        }
                    }
                    int desiredType = speaker
                        ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                        : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                    for (AudioDeviceInfo dev : devices) {
                        if (dev.getType() == desiredType) {
                            audioManager.setCommunicationDevice(dev);
                            return;
                        }
                    }
                }
            }
            @SuppressWarnings("deprecation")
            boolean hasBt = audioManager.isBluetoothScoOn() || audioManager.isWiredHeadsetOn();
            if (!forceExplicit && hasBt) {
                return;
            }
            @SuppressWarnings("deprecation")
            boolean target = speaker;
            audioManager.setSpeakerphoneOn(target);
        } catch (Throwable ignored) {
        }
    }

    private void clearCallAudioRoute() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice();
            }
            @SuppressWarnings("deprecation")
            boolean off = false;
            audioManager.setSpeakerphoneOn(off);
            if (!playlistActive && !ttsKeepAliveActive) {
                audioManager.setMode(AudioManager.MODE_NORMAL);
            }
        } catch (Throwable ignored) {
        }
    }

    private PendingIntent buildServiceActionPendingIntent(String action, int requestCode) {
        Intent actionIntent = new Intent(this, KeepAliveForegroundService.class);
        actionIntent.setAction(action);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getService(this, requestCode, actionIntent, piFlags);
    }

    private Notification buildOngoingNotification(
        String mode,
        String title,
        String subtitle,
        boolean showMediaActions,
        boolean isPaused
    ) {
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

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory("call".equals(mode) ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_TRANSPORT)
            .setPriority(NotificationCompat.PRIORITY_LOW);

        if (showMediaActions) {
            builder.addAction(
                android.R.drawable.ic_media_previous,
                "Prev",
                buildServiceActionPendingIntent(ACTION_PREV_TRACK, 101)
            );
            builder.addAction(
                isPaused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause,
                isPaused ? "Play" : "Pause",
                buildServiceActionPendingIntent(ACTION_TOGGLE_PLAY_PAUSE, 102)
            );
            builder.addAction(
                android.R.drawable.ic_media_next,
                "Next",
                buildServiceActionPendingIntent(ACTION_NEXT_TRACK, 103)
            );
            builder.addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Stop",
                buildServiceActionPendingIntent(ACTION_STOP_PLAYLIST, 104)
            );
        }

        return builder.build();
    }

    private void startForegroundCompat(Notification notification, String mode, String callType) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if ("call_ringing".equals(mode)) {
                    if (Build.VERSION.SDK_INT >= 34) {
                        serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL;
                    } else {
                        serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
                    }
                } else if ("standby".equals(mode)) {
                    if (Build.VERSION.SDK_INT >= 34) {
                        serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
                    } else {
                        serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
                    }
                } else if ("emergency_siren".equals(mode)) {
                    serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                } else if ("call".equals(mode) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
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
                if (Build.VERSION.SDK_INT >= 34) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            } catch (Throwable secondIgnored) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
                    } else {
                        startForeground(NOTIFICATION_ID, notification);
                    }
                } catch (Throwable innerIgnored) {
                    // Non-fatal fallback
                }
            }
        }
    }

    private void acquireStandbyWakeLock() {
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
                partialWakeLock.acquire(12 * 60 * 60 * 1000L);
            }
        } catch (Throwable ignored) {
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
        stopIncomingCallRingtoneAndVibration();
        releaseScreenWakeLock();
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
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    audioManager.clearCommunicationDevice();
                }
                @SuppressWarnings("deprecation")
                boolean spkOff = false;
                audioManager.setSpeakerphoneOn(spkOff);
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

const CALL_SESSION_PREFS_JAVA = `package ${APP_PACKAGE};

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public final class CallSessionPrefs {
    private static final String PREFS_NAME = "fdc_call_watcher_prefs";
    private static final String AUTH_PREFS_NAME = "fdc_auth_prefs";
    private static final String KEY_LATEST_NATIVE_AUTH_TOKENS = "fdc_latest_native_auth_tokens_v1";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_SUPABASE_URL = "supabase_url";
    private static final String KEY_SUPABASE_ANON_KEY = "supabase_anon_key";
    private static final String KEY_USER_ID = "user_id";
    private static final String KEY_ACCESS_TOKEN = "access_token";
    private static final String KEY_REFRESH_TOKEN = "refresh_token";
    private static final String KEY_EXPIRES_AT_MS = "expires_at_ms";
    private static final String KEY_UPDATED_AT_MS = "tokens_updated_at_ms";
    private static final String KEY_DISMISSED_IDS = "dismissed_call_ids";
    private static final String KEY_PENDING_LAUNCH_JSON = "pending_launch_call_json";
    private static final String KEY_PENDING_SAFE_CHECKIN_JSON = "pending_safe_checkin_json";

    private static final String KEY_RING_CALL_ID = "ring_call_id";
    private static final String KEY_RING_CALLER_ID = "ring_caller_id";
    private static final String KEY_RING_CALLER_NAME = "ring_caller_name";
    private static final String KEY_RING_CALLER_AVATAR = "ring_caller_avatar";
    private static final String KEY_RING_CALL_TYPE = "ring_call_type";

    private static final long MAX_RING_AGE_MS = 70_000L;
    private static final long MAX_PENDING_LAUNCH_AGE_MS = 90_000L;
    private static final int CONNECT_TIMEOUT_MS = 4500;
    private static final int READ_TIMEOUT_MS = 5000;
    private static final int MAX_DISMISSED_HISTORY = 40;
    private static final String MSG_DEDUP_PREFS_NAME = "fdc_msg_dedup_prefs";
    private static final String KEY_SEEN_MSG_IDS = "seen_message_ids_json";
    private static final int MAX_SEEN_MSG_IDS = 200;
    private static int msgNotifSeq = 50000;

    private static final Object LOCK = new Object();

    private CallSessionPrefs() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static SharedPreferences authPrefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static void mirrorAuthTokensToAuthPrefsLocked(
        Context ctx,
        @Nullable String userId,
        @Nullable String accessToken,
        @Nullable String refreshToken,
        long expiresAtMs,
        long updatedAtMs
    ) {
        if (ctx == null || accessToken == null || accessToken.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("userId", userId != null ? userId.trim() : "");
            obj.put("accessToken", accessToken.trim());
            obj.put("refreshToken", refreshToken != null ? refreshToken.trim() : "");
            obj.put("expiresAtMs", expiresAtMs);
            obj.put("updatedAtMs", updatedAtMs);
            authPrefs(ctx).edit().putString(KEY_LATEST_NATIVE_AUTH_TOKENS, obj.toString()).apply();
        } catch (Throwable ignored) {
        }
    }

    private static void clearAuthTokensMirrorLocked(Context ctx) {
        if (ctx == null) return;
        try {
            authPrefs(ctx).edit().remove(KEY_LATEST_NATIVE_AUTH_TOKENS).apply();
        } catch (Throwable ignored) {
        }
    }

    public static JSONObject getLatestAuthTokens(Context ctx) {
        JSONObject empty = new JSONObject();
        if (ctx == null) return empty;
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String watcherUid = sp.getString(KEY_USER_ID, "");
            String watcherAccess = sp.getString(KEY_ACCESS_TOKEN, "");
            String watcherRefresh = sp.getString(KEY_REFRESH_TOKEN, "");
            long watcherExpires = sp.getLong(KEY_EXPIRES_AT_MS, 0L);
            long watcherUpdated = sp.getLong(KEY_UPDATED_AT_MS, 0L);

            String authUid = "";
            String authAccess = "";
            String authRefresh = "";
            long authExpires = 0L;
            long authUpdated = 0L;
            try {
                String raw = authPrefs(ctx).getString(KEY_LATEST_NATIVE_AUTH_TOKENS, null);
                if (raw != null && !raw.trim().isEmpty()) {
                    JSONObject obj = new JSONObject(raw);
                    authUid = obj.optString("userId", "").trim();
                    authAccess = obj.optString("accessToken", "").trim();
                    authRefresh = obj.optString("refreshToken", "").trim();
                    authExpires = obj.optLong("expiresAtMs", 0L);
                    authUpdated = obj.optLong("updatedAtMs", 0L);
                }
            } catch (Throwable ignored) {
            }

            boolean hasWatcher = watcherAccess != null && !watcherAccess.trim().isEmpty()
                && watcherRefresh != null && !watcherRefresh.trim().isEmpty();
            boolean hasAuth = !authAccess.isEmpty() && !authRefresh.isEmpty();

            boolean pickAuth = false;
            if (hasAuth && !hasWatcher) {
                pickAuth = true;
            } else if (hasAuth && hasWatcher) {
                if (authUpdated > watcherUpdated || (authUpdated == watcherUpdated && authExpires > watcherExpires)) {
                    pickAuth = true;
                }
            }

            try {
                if (pickAuth) {
                    empty.put("userId", authUid);
                    empty.put("accessToken", authAccess);
                    empty.put("refreshToken", authRefresh);
                    empty.put("expiresAtMs", authExpires);
                    empty.put("updatedAtMs", authUpdated);
                } else if (hasWatcher) {
                    empty.put("userId", watcherUid != null ? watcherUid.trim() : "");
                    empty.put("accessToken", watcherAccess.trim());
                    empty.put("refreshToken", watcherRefresh.trim());
                    empty.put("expiresAtMs", watcherExpires);
                    empty.put("updatedAtMs", watcherUpdated);
                }
            } catch (Throwable ignored) {
            }
            return empty;
        }
    }

    public static void saveSession(
        Context ctx,
        boolean enabled,
        @Nullable String supabaseUrl,
        @Nullable String anonKey,
        @Nullable String userId,
        @Nullable String accessToken,
        @Nullable String refreshToken,
        long expiresAtMs
    ) {
        if (ctx == null) return;
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            SharedPreferences.Editor ed = sp.edit();
            if (!enabled || userId == null || userId.trim().isEmpty() || accessToken == null || accessToken.trim().isEmpty()) {
                ed.putBoolean(KEY_ENABLED, false);
                ed.remove(KEY_USER_ID);
                ed.remove(KEY_ACCESS_TOKEN);
                ed.remove(KEY_REFRESH_TOKEN);
                ed.remove(KEY_EXPIRES_AT_MS);
                ed.remove(KEY_UPDATED_AT_MS);
                ed.apply();
                clearAuthTokensMirrorLocked(ctx);
                return;
            }
            String cleanUrl = supabaseUrl != null ? supabaseUrl.trim().replaceAll("/+$", "") : "";
            String cleanAnon = anonKey != null ? anonKey.trim() : "";
            if (!cleanUrl.startsWith("https://") && !cleanUrl.startsWith("http://")) {
                return;
            }
            String cleanUid = userId.trim();
            String cleanAccess = accessToken.trim();
            String cleanRefresh = refreshToken != null ? refreshToken.trim() : "";
            String existingRefresh = sp.getString(KEY_REFRESH_TOKEN, "");
            if (cleanRefresh.isEmpty() && existingRefresh != null) {
                cleanRefresh = existingRefresh.trim();
            }
            long nowMs = System.currentTimeMillis();
            ed.putBoolean(KEY_ENABLED, true);
            ed.putString(KEY_SUPABASE_URL, cleanUrl);
            ed.putString(KEY_SUPABASE_ANON_KEY, cleanAnon);
            ed.putString(KEY_USER_ID, cleanUid);
            ed.putString(KEY_ACCESS_TOKEN, cleanAccess);
            if (!cleanRefresh.isEmpty()) {
                ed.putString(KEY_REFRESH_TOKEN, cleanRefresh);
            }
            if (expiresAtMs > 0L) {
                ed.putLong(KEY_EXPIRES_AT_MS, expiresAtMs);
            }
            ed.putLong(KEY_UPDATED_AT_MS, nowMs);
            ed.apply();
            mirrorAuthTokensToAuthPrefsLocked(
                ctx,
                cleanUid,
                cleanAccess,
                cleanRefresh,
                expiresAtMs > 0L ? expiresAtMs : sp.getLong(KEY_EXPIRES_AT_MS, 0L),
                nowMs
            );
        }
    }

    public static void clearSession(Context ctx) {
        if (ctx == null) return;
        synchronized (LOCK) {
            prefs(ctx).edit()
                .putBoolean(KEY_ENABLED, false)
                .remove(KEY_USER_ID)
                .remove(KEY_ACCESS_TOKEN)
                .remove(KEY_REFRESH_TOKEN)
                .remove(KEY_EXPIRES_AT_MS)
                .remove(KEY_UPDATED_AT_MS)
                .remove(KEY_PENDING_LAUNCH_JSON)
                .remove(KEY_PENDING_SAFE_CHECKIN_JSON)
                .apply();
            clearAuthTokensMirrorLocked(ctx);
        }
    }

    public static boolean isEnabled(Context ctx) {
        if (ctx == null) return false;
        SharedPreferences sp = prefs(ctx);
        if (!sp.getBoolean(KEY_ENABLED, false)) return false;
        String url = sp.getString(KEY_SUPABASE_URL, "");
        String uid = sp.getString(KEY_USER_ID, "");
        String tok = sp.getString(KEY_ACCESS_TOKEN, "");
        String anon = sp.getString(KEY_SUPABASE_ANON_KEY, "");
        return url != null && !url.isEmpty()
            && uid != null && !uid.isEmpty()
            && tok != null && !tok.isEmpty()
            && anon != null && !anon.isEmpty();
    }

    public static void markCallDismissed(Context ctx, @Nullable String callId) {
        if (ctx == null || callId == null || callId.trim().isEmpty()) return;
        String clean = callId.trim();
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String existing = sp.getString(KEY_DISMISSED_IDS, "");
            Set<String> set = new LinkedHashSet<>();
            if (existing != null && !existing.isEmpty()) {
                for (String part : existing.split(",")) {
                    String p = part.trim();
                    if (!p.isEmpty() && !p.equals(clean)) {
                        set.add(p);
                    }
                }
            }
            set.add(clean);
            List<String> list = new ArrayList<>(set);
            while (list.size() > MAX_DISMISSED_HISTORY) {
                list.remove(0);
            }
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < list.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append(list.get(i));
            }
            sp.edit().putString(KEY_DISMISSED_IDS, sb.toString()).apply();
        }
    }

    public static boolean isCallDismissed(Context ctx, @Nullable String callId) {
        if (ctx == null || callId == null || callId.trim().isEmpty()) return false;
        String clean = callId.trim();
        synchronized (LOCK) {
            String existing = prefs(ctx).getString(KEY_DISMISSED_IDS, "");
            if (existing == null || existing.isEmpty()) return false;
            for (String part : existing.split(",")) {
                if (clean.equals(part.trim())) {
                    return true;
                }
            }
            return false;
        }
    }

    public static void setActiveRingingCall(
        Context ctx,
        String callId,
        String callerId,
        String callerName,
        String callerAvatar,
        String callType
    ) {
        if (ctx == null) return;
        prefs(ctx).edit()
            .putString(KEY_RING_CALL_ID, callId != null ? callId : "")
            .putString(KEY_RING_CALLER_ID, callerId != null ? callerId : "")
            .putString(KEY_RING_CALLER_NAME, callerName != null ? callerName : "Family Member")
            .putString(KEY_RING_CALLER_AVATAR, callerAvatar != null ? callerAvatar : "")
            .putString(KEY_RING_CALL_TYPE, callType != null ? callType : "video")
            .apply();
    }

    public static void clearActiveRingingCall(Context ctx) {
        if (ctx == null) return;
        prefs(ctx).edit()
            .remove(KEY_RING_CALL_ID)
            .remove(KEY_RING_CALLER_ID)
            .remove(KEY_RING_CALLER_NAME)
            .remove(KEY_RING_CALLER_AVATAR)
            .remove(KEY_RING_CALL_TYPE)
            .apply();
    }

    public static String getActiveRingingCallerId(Context ctx) {
        return ctx != null ? prefs(ctx).getString(KEY_RING_CALLER_ID, "") : "";
    }

    public static String getActiveRingingCallerName(Context ctx) {
        String name = ctx != null ? prefs(ctx).getString(KEY_RING_CALLER_NAME, "Family Member") : "Family Member";
        return name != null && !name.isEmpty() ? name : "Family Member";
    }

    public static String getActiveRingingCallerAvatar(Context ctx) {
        return ctx != null ? prefs(ctx).getString(KEY_RING_CALLER_AVATAR, "") : "";
    }

    public static String getActiveRingingCallType(Context ctx) {
        String t = ctx != null ? prefs(ctx).getString(KEY_RING_CALL_TYPE, "video") : "video";
        return "voice".equalsIgnoreCase(t) ? "voice" : "video";
    }

    public static void setPendingLaunchCall(
        Context ctx,
        String callId,
        @Nullable String senderId,
        @Nullable String callerName,
        @Nullable String callerAvatar,
        @Nullable String callType,
        @Nullable String action
    ) {
        if (ctx == null || callId == null || callId.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("callId", callId.trim());
            obj.put("senderId", senderId != null ? senderId.trim() : "");
            obj.put("callerName", callerName != null ? callerName.trim() : "");
            obj.put("callerAvatar", callerAvatar != null ? callerAvatar.trim() : "");
            obj.put("callType", "voice".equalsIgnoreCase(callType) ? "voice" : "video");
            String safeAction = "accept".equals(action) ? "accept" : ("reject".equals(action) ? "reject" : "ring");
            obj.put("action", safeAction);
            obj.put("timestampMs", System.currentTimeMillis());
            synchronized (LOCK) {
                prefs(ctx).edit().putString(KEY_PENDING_LAUNCH_JSON, obj.toString()).apply();
            }
        } catch (Throwable ignored) {
        }
    }

    @Nullable
    public static JSONObject consumePendingLaunchCall(Context ctx) {
        if (ctx == null) return null;
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String raw = sp.getString(KEY_PENDING_LAUNCH_JSON, null);
            if (raw == null || raw.trim().isEmpty()) return null;
            sp.edit().remove(KEY_PENDING_LAUNCH_JSON).apply();
            try {
                JSONObject obj = new JSONObject(raw);
                long ts = obj.optLong("timestampMs", 0L);
                if (ts > 0L && (System.currentTimeMillis() - ts) > MAX_PENDING_LAUNCH_AGE_MS) {
                    return null;
                }
                String cid = obj.optString("callId", "").trim();
                if (cid.isEmpty()) return null;
                return obj;
            } catch (Throwable ignored) {
                return null;
            }
        }
    }

    public static void setPendingSafeCheckInDeepLink(
        Context ctx,
        @Nullable String url,
        @Nullable String tab,
        @Nullable String alertId
    ) {
        if (ctx == null) return;
        try {
            String safeTab = "mine".equalsIgnoreCase(tab) ? "mine" : "family";
            String safeUrl = url != null && !url.trim().isEmpty()
                ? url.trim()
                : ("/?openModal=safe-checkin&tab=" + safeTab);
            JSONObject obj = new JSONObject();
            obj.put("url", safeUrl);
            obj.put("tab", safeTab);
            obj.put("alertId", alertId != null ? alertId.trim() : "");
            obj.put("timestampMs", System.currentTimeMillis());
            synchronized (LOCK) {
                prefs(ctx).edit().putString(KEY_PENDING_SAFE_CHECKIN_JSON, obj.toString()).apply();
            }
        } catch (Throwable ignored) {
        }
    }

    @Nullable
    public static JSONObject consumePendingSafeCheckInDeepLink(Context ctx) {
        if (ctx == null) return null;
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String raw = sp.getString(KEY_PENDING_SAFE_CHECKIN_JSON, null);
            if (raw == null || raw.trim().isEmpty()) return null;
            sp.edit().remove(KEY_PENDING_SAFE_CHECKIN_JSON).apply();
            try {
                JSONObject obj = new JSONObject(raw);
                long ts = obj.optLong("timestampMs", 0L);
                if (ts > 0L && (System.currentTimeMillis() - ts) > MAX_PENDING_LAUNCH_AGE_MS) {
                    return null;
                }
                return obj;
            } catch (Throwable ignored) {
                return null;
            }
        }
    }

    public static void scheduleServiceRestart(Context ctx, long delayMs) {
        if (ctx == null) return;
        try {
            Context appCtx = ctx.getApplicationContext();
            Intent restartIntent = new Intent(appCtx, CallServiceRestartReceiver.class);
            restartIntent.setAction("${APP_PACKAGE}.ACTION_RESTART_CALL_WATCHER");
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pi = PendingIntent.getBroadcast(appCtx, 41095, restartIntent, piFlags);
            AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            long triggerAt = SystemClock.elapsedRealtime() + Math.max(800L, delayMs);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                boolean canExact = false;
                try {
                    canExact = am.canScheduleExactAlarms();
                } catch (Throwable ignored) {
                }
                if (!canExact) {
                    try {
                        PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
                        canExact = pm != null && pm.isIgnoringBatteryOptimizations(appCtx.getPackageName());
                    } catch (Throwable ignored) {
                    }
                }
                if (canExact) {
                    try {
                        am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                        return;
                    } catch (Throwable ignored) {
                    }
                }
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                am.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Throwable ignored) {
        }
    }

    public static void startWatcherServiceSafely(Context ctx, Intent intent) {
        if (ctx == null || intent == null) return;
        try {
            ContextCompat.startForegroundService(ctx.getApplicationContext(), intent);
        } catch (Throwable ignored) {
            try {
                ctx.getApplicationContext().startService(intent);
            } catch (Throwable innerIgnored) {
            }
        }
    }

    public static boolean refreshAccessTokenIfNeeded(Context ctx, boolean force) {
        if (ctx == null) return false;
        SharedPreferences sp = prefs(ctx);
        String baseUrl = sp.getString(KEY_SUPABASE_URL, "");
        String anonKey = sp.getString(KEY_SUPABASE_ANON_KEY, "");
        String refreshToken = sp.getString(KEY_REFRESH_TOKEN, "");
        String userId = sp.getString(KEY_USER_ID, "");
        long expiresAtMs = sp.getLong(KEY_EXPIRES_AT_MS, 0L);

        if (baseUrl == null || baseUrl.isEmpty() || anonKey == null || anonKey.isEmpty() || refreshToken == null || refreshToken.isEmpty()) {
            return false;
        }
        // Prevent split-brain refresh token rotation race while WebView JS owns the foreground session
        if (!force && MainActivity.isInForeground) {
            return true;
        }
        if (!force && expiresAtMs > 0L && (expiresAtMs - System.currentTimeMillis()) > 120_000L) {
            return true;
        }

        HttpURLConnection conn = null;
        try {
            URL url = new URL(baseUrl + "/auth/v1/token?grant_type=refresh_token");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");

            JSONObject body = new JSONObject();
            body.put("refresh_token", refreshToken);
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                String resp = readStream(conn.getInputStream());
                JSONObject json = new JSONObject(resp);
                String newAccess = json.optString("access_token", "").trim();
                String newRefresh = json.optString("refresh_token", "").trim();
                long expiresInSec = json.optLong("expires_in", 3600L);
                if (!newAccess.isEmpty()) {
                    long nowMs = System.currentTimeMillis();
                    long newExpiresAtMs = nowMs + (expiresInSec * 1000L);
                    String resolvedRefresh = !newRefresh.isEmpty() ? newRefresh : refreshToken.trim();
                    synchronized (LOCK) {
                        SharedPreferences.Editor ed = sp.edit();
                        ed.putString(KEY_ACCESS_TOKEN, newAccess);
                        if (!resolvedRefresh.isEmpty()) {
                            ed.putString(KEY_REFRESH_TOKEN, resolvedRefresh);
                        }
                        ed.putLong(KEY_EXPIRES_AT_MS, newExpiresAtMs);
                        ed.putLong(KEY_UPDATED_AT_MS, nowMs);
                        ed.apply();
                        mirrorAuthTokensToAuthPrefsLocked(
                            ctx,
                            userId,
                            newAccess,
                            resolvedRefresh,
                            newExpiresAtMs,
                            nowMs
                        );
                    }
                    return true;
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return false;
    }

    @Nullable
    public static JSONObject fetchLatestRingingCall(Context ctx) {
        if (!isEnabled(ctx)) return null;
        refreshAccessTokenIfNeeded(ctx, false);
        JSONObject row = fetchLatestRingingCallOnce(ctx, false);
        return row;
    }

    @Nullable
    private static JSONObject fetchLatestRingingCallOnce(Context ctx, boolean alreadyRetried) {
        SharedPreferences sp = prefs(ctx);
        String baseUrl = sp.getString(KEY_SUPABASE_URL, "");
        String anonKey = sp.getString(KEY_SUPABASE_ANON_KEY, "");
        String userId = sp.getString(KEY_USER_ID, "");
        String accessToken = sp.getString(KEY_ACCESS_TOKEN, "");
        if (baseUrl == null || anonKey == null || userId == null || accessToken == null) return null;

        HttpURLConnection conn = null;
        try {
            String encodedUid = URLEncoder.encode(userId, "UTF-8");
            String endpoint = baseUrl
                + "/rest/v1/calls?select=id,caller_id,caller_name,caller_avatar,call_type,status,created_at"
                + "&receiver_id=eq." + encodedUid
                + "&status=eq.ringing"
                + "&order=created_at.desc&limit=1";
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setUseCaches(false);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Cache-Control", "no-cache");

            int code = conn.getResponseCode();
            if (code == 401 && !alreadyRetried) {
                conn.disconnect();
                conn = null;
                if (refreshAccessTokenIfNeeded(ctx, true)) {
                    return fetchLatestRingingCallOnce(ctx, true);
                }
                return null;
            }
            if (code < 200 || code >= 300) {
                return null;
            }
            String body = readStream(conn.getInputStream());
            JSONArray arr = new JSONArray(body);
            if (arr.length() == 0) return null;
            JSONObject obj = arr.optJSONObject(0);
            if (obj == null) return null;
            String createdAt = obj.optString("created_at", "").trim();
            if (!createdAt.isEmpty()) {
                long createdMs = parseIsoTimestampMs(createdAt);
                if (createdMs > 0L) {
                    long ageMs = System.currentTimeMillis() - createdMs;
                    if (ageMs > MAX_RING_AGE_MS) {
                        return null;
                    }
                }
            }
            return obj;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @Nullable
    public static String fetchCallStatus(Context ctx, String callId) {
        if (!isEnabled(ctx) || callId == null || callId.trim().isEmpty()) return null;
        return fetchCallStatusOnce(ctx, callId.trim(), false);
    }

    @Nullable
    private static String fetchCallStatusOnce(Context ctx, String callId, boolean alreadyRetried) {
        SharedPreferences sp = prefs(ctx);
        String baseUrl = sp.getString(KEY_SUPABASE_URL, "");
        String anonKey = sp.getString(KEY_SUPABASE_ANON_KEY, "");
        String accessToken = sp.getString(KEY_ACCESS_TOKEN, "");
        if (baseUrl == null || anonKey == null || accessToken == null) return null;

        HttpURLConnection conn = null;
        try {
            String encodedId = URLEncoder.encode(callId, "UTF-8");
            String endpoint = baseUrl + "/rest/v1/calls?select=status&id=eq." + encodedId + "&limit=1";
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setUseCaches(false);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Accept", "application/json");

            int code = conn.getResponseCode();
            if (code == 401 && !alreadyRetried) {
                conn.disconnect();
                conn = null;
                if (refreshAccessTokenIfNeeded(ctx, true)) {
                    return fetchCallStatusOnce(ctx, callId, true);
                }
                return null;
            }
            if (code < 200 || code >= 300) return null;
            String body = readStream(conn.getInputStream());
            JSONArray arr = new JSONArray(body);
            if (arr.length() == 0) return "ended";
            JSONObject obj = arr.optJSONObject(0);
            return obj != null ? obj.optString("status", "ringing") : null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @Nullable
    public static String fetchProfileDisplayName(Context ctx, String profileId) {
        if (!isEnabled(ctx) || profileId == null || profileId.trim().isEmpty()) return null;
        SharedPreferences sp = prefs(ctx);
        String baseUrl = sp.getString(KEY_SUPABASE_URL, "");
        String anonKey = sp.getString(KEY_SUPABASE_ANON_KEY, "");
        String accessToken = sp.getString(KEY_ACCESS_TOKEN, "");
        if (baseUrl == null || anonKey == null || accessToken == null) return null;

        HttpURLConnection conn = null;
        try {
            String encodedId = URLEncoder.encode(profileId.trim(), "UTF-8");
            String endpoint = baseUrl + "/rest/v1/profiles?select=full_name&id=eq." + encodedId + "&limit=1";
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Accept", "application/json");
            if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                JSONArray arr = new JSONArray(readStream(conn.getInputStream()));
                if (arr.length() > 0) {
                    JSONObject obj = arr.optJSONObject(0);
                    if (obj != null) {
                        String name = obj.optString("full_name", "").trim();
                        if (!name.isEmpty()) return name;
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    public static void patchCallRejected(Context ctx, @Nullable String callId) {
        if (!isEnabled(ctx) || callId == null || callId.trim().isEmpty()) return;
        patchCallRejectedOnce(ctx, callId.trim(), false);
    }

    private static void patchCallRejectedOnce(Context ctx, String callId, boolean alreadyRetried) {
        SharedPreferences sp = prefs(ctx);
        String baseUrl = sp.getString(KEY_SUPABASE_URL, "");
        String anonKey = sp.getString(KEY_SUPABASE_ANON_KEY, "");
        String accessToken = sp.getString(KEY_ACCESS_TOKEN, "");
        if (baseUrl == null || anonKey == null || accessToken == null) return;

        HttpURLConnection conn = null;
        try {
            String encodedId = URLEncoder.encode(callId, "UTF-8");
            String endpoint = baseUrl + "/rest/v1/calls?id=eq." + encodedId + "&status=eq.ringing";
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("PATCH");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Prefer", "return=minimal");

            JSONObject body = new JSONObject();
            body.put("status", "rejected");
            body.put("updated_at", Instant.now().toString());
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            int code = conn.getResponseCode();
            if (code == 401 && !alreadyRetried) {
                conn.disconnect();
                conn = null;
                if (refreshAccessTokenIfNeeded(ctx, true)) {
                    patchCallRejectedOnce(ctx, callId, true);
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static void acknowledgePendingMessagesDeliveredAsync(Context ctx, @Nullable String messageId) {
        if (ctx == null) return;
        final Context appCtx = ctx.getApplicationContext();
        final String cleanMsgId = messageId != null ? messageId.trim() : "";
        Thread t = new Thread(() -> {
            try {
                SharedPreferences sp = prefs(appCtx);
                String baseUrl = sp.getString(KEY_SUPABASE_URL, "");
                String anonKey = sp.getString(KEY_SUPABASE_ANON_KEY, "");
                String userId = sp.getString(KEY_USER_ID, "");
                String accessToken = sp.getString(KEY_ACCESS_TOKEN, "");
                if (baseUrl == null || baseUrl.isEmpty()
                    || anonKey == null || anonKey.isEmpty()
                    || userId == null || userId.isEmpty()
                    || accessToken == null || accessToken.isEmpty()) {
                    return;
                }
                refreshAccessTokenIfNeeded(appCtx, false);
                patchMessagesDeliveredOnce(appCtx, cleanMsgId, false);
            } catch (Throwable ignored) {
            }
        }, "FdcDeliveryAck");
        t.setDaemon(true);
        t.start();
    }

    private static void patchMessagesDeliveredOnce(Context ctx, String messageId, boolean alreadyRetried) {
        SharedPreferences sp = prefs(ctx);
        String baseUrl = sp.getString(KEY_SUPABASE_URL, "");
        String anonKey = sp.getString(KEY_SUPABASE_ANON_KEY, "");
        String userId = sp.getString(KEY_USER_ID, "");
        String accessToken = sp.getString(KEY_ACCESS_TOKEN, "");
        if (baseUrl == null || baseUrl.isEmpty()
            || anonKey == null || anonKey.isEmpty()
            || userId == null || userId.isEmpty()
            || accessToken == null || accessToken.isEmpty()) {
            return;
        }

        HttpURLConnection conn = null;
        try {
            String encodedUid = URLEncoder.encode(userId, "UTF-8");
            StringBuilder endpointSb = new StringBuilder(baseUrl)
                .append("/rest/v1/messages?receiver_id=eq.")
                .append(encodedUid)
                .append("&delivered_at=is.null&read_at=is.null");
            if (messageId != null && !messageId.isEmpty() && messageId.length() <= 64) {
                // Still acknowledge all pending undelivered messages for this recipient so queued pushes also get ✓✓
            }
            conn = (HttpURLConnection) new URL(endpointSb.toString()).openConnection();
            conn.setRequestMethod("PATCH");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Prefer", "return=minimal");

            JSONObject body = new JSONObject();
            body.put("status", "delivered");
            body.put("delivered_at", Instant.now().toString());
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            int code = conn.getResponseCode();
            if (code == 401 && !alreadyRetried) {
                conn.disconnect();
                conn = null;
                if (refreshAccessTokenIfNeeded(ctx, true)) {
                    patchMessagesDeliveredOnce(ctx, messageId, true);
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static long parseIsoTimestampMs(String iso) {
        try {
            return Instant.parse(iso).toEpochMilli();
        } catch (Throwable ignored) {
        }
        try {
            return OffsetDateTime.parse(iso).toInstant().toEpochMilli();
        } catch (Throwable ignored) {
        }
        return 0L;
    }

    private static String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    /**
     * Thread-safe exact message-ID deduplication shared across FamilyDeenMessagingService (FCM)
     * and ScreenSecurityPlugin (Realtime local fallback). Returns true the FIRST time an exact
     * messageId is seen, false on duplicate delivery of the same messageId. Never suppresses
     * consecutive distinct messages from the same sender.
     */
    public static boolean claimMessageNotificationId(Context ctx, @Nullable String messageId) {
        if (ctx == null || messageId == null) return true;
        String clean = messageId.trim();
        if (clean.isEmpty()) return true;
        synchronized (LOCK) {
            try {
                SharedPreferences sp = ctx.getApplicationContext().getSharedPreferences(
                    MSG_DEDUP_PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                String raw = sp.getString(KEY_SEEN_MSG_IDS, "[]");
                JSONArray arr;
                try {
                    arr = new JSONArray(raw != null ? raw : "[]");
                } catch (Throwable ignored) {
                    arr = new JSONArray();
                }
                List<String> list = new ArrayList<>();
                for (int i = 0; i < arr.length(); i++) {
                    String item = arr.optString(i, "");
                    if (!item.isEmpty()) {
                        if (clean.equals(item)) {
                            return false;
                        }
                        list.add(item);
                    }
                }
                list.add(clean);
                while (list.size() > MAX_SEEN_MSG_IDS) {
                    list.remove(0);
                }
                JSONArray next = new JSONArray();
                for (String id : list) {
                    next.put(id);
                }
                sp.edit().putString(KEY_SEEN_MSG_IDS, next.toString()).apply();
                return true;
            } catch (Throwable ignored) {
                return true;
            }
        }
    }

    /**
     * Generates a unique positive Android notification ID per message (offset >= 50000 so it
     * never collides with ongoing foreground service IDs 41088/41090/41095).
     */
    public static int nextMessageNotificationId(@Nullable String messageId) {
        if (messageId != null && !messageId.trim().isEmpty()) {
            int hash = messageId.trim().hashCode() & 0x7fffffff;
            return 50000 + (hash % 2000000000);
        }
        synchronized (LOCK) {
            msgNotifSeq += 1;
            if (msgNotifSeq > 2000000000 || msgNotifSeq < 50000) {
                msgNotifSeq = 50000;
            }
            return msgNotifSeq;
        }
    }
}
`;

const CALL_SERVICE_RESTART_RECEIVER_JAVA = `package ${APP_PACKAGE};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class CallServiceRestartReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        try {
            if (!CallSessionPrefs.isEnabled(context)) {
                return;
            }
            Intent serviceIntent = new Intent(context.getApplicationContext(), KeepAliveForegroundService.class);
            serviceIntent.setAction(KeepAliveForegroundService.ACTION_START_CALL_WATCHER);
            CallSessionPrefs.startWatcherServiceSafely(context, serviceIntent);
        } catch (Throwable ignored) {
        }
    }
}
`;

const INCOMING_CALL_ACTION_RECEIVER_JAVA = `package ${APP_PACKAGE};

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.annotation.Nullable;
import java.util.concurrent.Executors;

public class IncomingCallActionReceiver extends BroadcastReceiver {
    public static final String ACTION_DECLINE_CALL = "${APP_PACKAGE}.ACTION_DECLINE_INCOMING_CALL";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!ACTION_DECLINE_CALL.equals(action)) return;

        final String callId = intent.getStringExtra(KeepAliveForegroundService.EXTRA_CALL_ID);
        final Context appCtx = context.getApplicationContext();
        stopLocalAlertImmediately(appCtx, callId);

        final PendingResult pendingResult = goAsync();
        Executors.newSingleThreadExecutor().execute(() -> {
            try {
                CallSessionPrefs.patchCallRejected(appCtx, callId);
            } catch (Throwable ignored) {
            } finally {
                try {
                    pendingResult.finish();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    public static void performDeclineFromUi(Context context, @Nullable String callId) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        stopLocalAlertImmediately(appCtx, callId);
        Executors.newSingleThreadExecutor().execute(() -> {
            try {
                CallSessionPrefs.patchCallRejected(appCtx, callId);
            } catch (Throwable ignored) {
            }
        });
    }

    public static void stopLocalAlertImmediately(Context appCtx, @Nullable String callId) {
        if (callId != null && !callId.trim().isEmpty()) {
            CallSessionPrefs.markCallDismissed(appCtx, callId);
        }
        try {
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(KeepAliveForegroundService.INCOMING_CALL_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }
        try {
            Intent closeUi = new Intent(KeepAliveForegroundService.ACTION_CLOSE_INCOMING_CALL_UI);
            closeUi.setPackage(appCtx.getPackageName());
            if (callId != null) {
                closeUi.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, callId);
            }
            appCtx.sendBroadcast(closeUi);
        } catch (Throwable ignored) {
        }
        try {
            Intent stopRing = new Intent(appCtx, KeepAliveForegroundService.class);
            stopRing.setAction(KeepAliveForegroundService.ACTION_CANCEL_NATIVE_INCOMING_CALL);
            if (callId != null) {
                stopRing.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, callId);
            }
            appCtx.startService(stopRing);
        } catch (Throwable ignored) {
        }
    }
}
`;

const INCOMING_CALL_ACTIVITY_JAVA = `package ${APP_PACKAGE};

import android.animation.AnimatorSet;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.Executors;

public class IncomingCallActivity extends AppCompatActivity {
    private String callId = "";
    private String callerId = "";
    private String callerName = "Family Member";
    private String callerAvatar = "";
    private String callType = "video";

    private TextView callerNameView;
    private TextView callSubtitleView;
    private TextView avatarInitialView;
    private ImageView avatarImageView;
    private AnimatorSet pulseAnimatorSet;
    private boolean closeReceiverRegistered = false;

    private final BroadcastReceiver closeUiReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String targetId = intent.getStringExtra(KeepAliveForegroundService.EXTRA_CALL_ID);
            if (targetId == null || targetId.isEmpty() || callId.isEmpty() || targetId.equals(callId)) {
                finishCleanly();
            }
        }
    };

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyLockScreenWakeFlags();
        extractIntentExtras(getIntent());
        setContentView(buildWhatsAppStyleCallLayout());
        bindCallInfo();
        registerCloseReceiver();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyLockScreenWakeFlags();
        extractIntentExtras(intent);
        bindCallInfo();
    }

    @SuppressWarnings("deprecation")
    private void applyLockScreenWakeFlags() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            }
            Window w = getWindow();
            if (w != null) {
                w.addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                        | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                        | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                        | WindowManager.LayoutParams.FLAG_ALLOW_LOCK_WHILE_SCREEN_ON
                );
                w.setStatusBarColor(Color.parseColor("#0B1F16"));
                w.setNavigationBarColor(Color.parseColor("#07130E"));
            }
        } catch (Throwable ignored) {
        }
    }

    private void extractIntentExtras(@Nullable Intent intent) {
        if (intent == null) return;
        String cid = intent.getStringExtra(KeepAliveForegroundService.EXTRA_CALL_ID);
        String sid = intent.getStringExtra(KeepAliveForegroundService.EXTRA_CALLER_ID);
        String name = intent.getStringExtra(KeepAliveForegroundService.EXTRA_CALLER_NAME);
        String avatar = intent.getStringExtra(KeepAliveForegroundService.EXTRA_CALLER_AVATAR);
        String type = intent.getStringExtra(KeepAliveForegroundService.EXTRA_CALL_TYPE);
        if (cid != null) callId = cid.trim();
        if (sid != null) callerId = sid.trim();
        if (name != null && !name.trim().isEmpty()) callerName = name.trim();
        if (avatar != null) callerAvatar = avatar.trim();
        callType = "voice".equalsIgnoreCase(type) ? "voice" : "video";
    }

    private void registerCloseReceiver() {
        if (closeReceiverRegistered) return;
        try {
            IntentFilter filter = new IntentFilter(KeepAliveForegroundService.ACTION_CLOSE_INCOMING_CALL_UI);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(closeUiReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(closeUiReceiver, filter);
            }
            closeReceiverRegistered = true;
        } catch (Throwable ignored) {
        }
    }

    private View buildWhatsAppStyleCallLayout() {
        FrameLayout root = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{
                Color.parseColor("#0B1F16"),
                Color.parseColor("#0F2E21"),
                Color.parseColor("#07130E")
            }
        );
        root.setBackground(bg);

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        content.setPadding(dp(24), dp(58), dp(24), dp(48));
        root.addView(content, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // Top encrypted pill badge
        TextView encryptedBadge = new TextView(this);
        encryptedBadge.setText("FAMILY DEEN CHAT  \\u00B7  ENCRYPTED");
        encryptedBadge.setTextColor(Color.parseColor("#A7F3D0"));
        encryptedBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        encryptedBadge.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        encryptedBadge.setLetterSpacing(0.08f);
        encryptedBadge.setPadding(dp(14), dp(6), dp(14), dp(6));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#2416A34A"));
        badgeBg.setStroke(dp(1), Color.parseColor("#4434D399"));
        badgeBg.setCornerRadius(dp(999));
        encryptedBadge.setBackground(badgeBg);
        content.addView(encryptedBadge, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        // Caller Name
        callerNameView = new TextView(this);
        callerNameView.setTextColor(Color.WHITE);
        callerNameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        callerNameView.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        callerNameView.setGravity(Gravity.CENTER);
        callerNameView.setMaxLines(2);
        LinearLayout.LayoutParams nameLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        nameLp.topMargin = dp(26);
        content.addView(callerNameView, nameLp);

        // Call type subtitle
        callSubtitleView = new TextView(this);
        callSubtitleView.setTextColor(Color.parseColor("#D1FAE5"));
        callSubtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        callSubtitleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dp(8);
        content.addView(callSubtitleView, subLp);

        // Center Avatar with animated WhatsApp-style emerald pulse rings
        FrameLayout avatarStage = new FrameLayout(this);
        LinearLayout.LayoutParams stageLp = new LinearLayout.LayoutParams(
            dp(220),
            dp(220)
        );
        stageLp.topMargin = dp(24);
        stageLp.weight = 1f;
        stageLp.gravity = Gravity.CENTER;
        content.addView(avatarStage, stageLp);

        View outerRing = new View(this);
        GradientDrawable outerRingBg = new GradientDrawable();
        outerRingBg.setShape(GradientDrawable.OVAL);
        outerRingBg.setColor(Color.parseColor("#2210B981"));
        outerRing.setBackground(outerRingBg);
        FrameLayout.LayoutParams outerLp = new FrameLayout.LayoutParams(dp(128), dp(128), Gravity.CENTER);
        avatarStage.addView(outerRing, outerLp);

        View innerRing = new View(this);
        GradientDrawable innerRingBg = new GradientDrawable();
        innerRingBg.setShape(GradientDrawable.OVAL);
        innerRingBg.setColor(Color.parseColor("#3316A34A"));
        innerRing.setBackground(innerRingBg);
        FrameLayout.LayoutParams innerLp = new FrameLayout.LayoutParams(dp(128), dp(128), Gravity.CENTER);
        avatarStage.addView(innerRing, innerLp);

        FrameLayout avatarCircle = new FrameLayout(this);
        GradientDrawable circleBg = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{ Color.parseColor("#15803D"), Color.parseColor("#065F46") }
        );
        circleBg.setShape(GradientDrawable.OVAL);
        circleBg.setStroke(dp(3), Color.parseColor("#6EE7B7"));
        avatarCircle.setBackground(circleBg);
        avatarCircle.setElevation(dp(8));
        FrameLayout.LayoutParams circleLp = new FrameLayout.LayoutParams(dp(124), dp(124), Gravity.CENTER);
        avatarStage.addView(avatarCircle, circleLp);

        avatarInitialView = new TextView(this);
        avatarInitialView.setTextColor(Color.WHITE);
        avatarInitialView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 44);
        avatarInitialView.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        avatarInitialView.setGravity(Gravity.CENTER);
        avatarCircle.addView(avatarInitialView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        avatarImageView = new ImageView(this);
        avatarImageView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        avatarImageView.setVisibility(View.GONE);
        avatarCircle.addView(avatarImageView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // Bottom WhatsApp-style Decline / Accept action row
        LinearLayout actionsRow = new LinearLayout(this);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);
        actionsRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        rowLp.bottomMargin = dp(20);
        content.addView(actionsRow, rowLp);

        // Decline button column
        LinearLayout declineCol = buildRoundCallButton(
            Color.parseColor("#DC2626"),
            "Decline",
            false,
            v -> handleDeclineClicked()
        );
        LinearLayout.LayoutParams colLeftLp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        );
        actionsRow.addView(declineCol, colLeftLp);

        // Accept button column
        LinearLayout acceptCol = buildRoundCallButton(
            Color.parseColor("#16A34A"),
            "Accept",
            true,
            v -> handleAcceptClicked()
        );
        LinearLayout.LayoutParams colRightLp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        );
        actionsRow.addView(acceptCol, colRightLp);

        // Subtle footer hint
        TextView hintView = new TextView(this);
        hintView.setText("Tap Accept to answer or Decline to reject");
        hintView.setTextColor(Color.parseColor("#86EFAC"));
        hintView.setAlpha(0.7f);
        hintView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        hintView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        hintLp.topMargin = dp(6);
        content.addView(hintView, hintLp);

        startPulseAnimations(outerRing, innerRing, acceptCol.getChildAt(0));
        return root;
    }

    private LinearLayout buildRoundCallButton(
        int circleColor,
        String label,
        boolean isAccept,
        View.OnClickListener onClick
    ) {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);

        FrameLayout btn = new FrameLayout(this);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setShape(GradientDrawable.OVAL);
        btnBg.setColor(circleColor);
        btn.setBackground(btnBg);
        btn.setElevation(dp(10));
        btn.setClickable(true);
        btn.setFocusable(true);
        btn.setContentDescription(label);
        btn.setOnClickListener(onClick);

        View iconView = new CallGlyphView(this, isAccept, "video".equals(callType) && isAccept);
        FrameLayout.LayoutParams iconLp = new FrameLayout.LayoutParams(dp(34), dp(34), Gravity.CENTER);
        btn.addView(iconView, iconLp);

        col.addView(btn, new LinearLayout.LayoutParams(dp(74), dp(74)));

        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.WHITE);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        tv.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        tv.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tvLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        tvLp.topMargin = dp(12);
        col.addView(tv, tvLp);
        return col;
    }

    private void startPulseAnimations(View outerRing, View innerRing, View acceptBtn) {
        try {
            ObjectAnimator oSx = ObjectAnimator.ofFloat(outerRing, "scaleX", 1f, 1.65f);
            ObjectAnimator oSy = ObjectAnimator.ofFloat(outerRing, "scaleY", 1f, 1.65f);
            ObjectAnimator oAlpha = ObjectAnimator.ofFloat(outerRing, "alpha", 0.75f, 0f);
            for (ObjectAnimator a : new ObjectAnimator[]{oSx, oSy, oAlpha}) {
                a.setDuration(1800L);
                a.setRepeatCount(ValueAnimator.INFINITE);
                a.setInterpolator(new AccelerateDecelerateInterpolator());
            }

            ObjectAnimator iSx = ObjectAnimator.ofFloat(innerRing, "scaleX", 1f, 1.38f);
            ObjectAnimator iSy = ObjectAnimator.ofFloat(innerRing, "scaleY", 1f, 1.38f);
            ObjectAnimator iAlpha = ObjectAnimator.ofFloat(innerRing, "alpha", 0.85f, 0f);
            for (ObjectAnimator a : new ObjectAnimator[]{iSx, iSy, iAlpha}) {
                a.setDuration(1800L);
                a.setStartDelay(450L);
                a.setRepeatCount(ValueAnimator.INFINITE);
                a.setInterpolator(new AccelerateDecelerateInterpolator());
            }

            ObjectAnimator bY = ObjectAnimator.ofFloat(acceptBtn, "translationY", 0f, -dp(6), 0f);
            bY.setDuration(1100L);
            bY.setRepeatCount(ValueAnimator.INFINITE);
            bY.setInterpolator(new AccelerateDecelerateInterpolator());

            pulseAnimatorSet = new AnimatorSet();
            pulseAnimatorSet.playTogether(oSx, oSy, oAlpha, iSx, iSy, iAlpha, bY);
            pulseAnimatorSet.start();
        } catch (Throwable ignored) {
        }
    }

    private void bindCallInfo() {
        if (callerNameView != null) {
            callerNameView.setText(callerName);
        }
        if (callSubtitleView != null) {
            callSubtitleView.setText(
                "video".equals(callType) ? "Incoming Video Call..." : "Incoming Voice Call..."
            );
        }
        if (avatarInitialView != null) {
            avatarInitialView.setText(extractInitials(callerName));
        }
        if (avatarImageView != null && callerAvatar != null && (callerAvatar.startsWith("https://") || callerAvatar.startsWith("http://"))) {
            final String urlStr = callerAvatar;
            Executors.newSingleThreadExecutor().execute(() -> {
                Bitmap bmp = fetchCircularBitmap(urlStr);
                if (bmp != null && !isFinishing() && !isDestroyed()) {
                    runOnUiThread(() -> {
                        if (avatarImageView != null && !isFinishing() && !isDestroyed()) {
                            avatarImageView.setImageBitmap(bmp);
                            avatarImageView.setVisibility(View.VISIBLE);
                            if (avatarInitialView != null) {
                                avatarInitialView.setVisibility(View.GONE);
                            }
                        }
                    });
                }
            });
        }
    }

    private static String extractInitials(String name) {
        if (name == null || name.trim().isEmpty()) return "F";
        String[] parts = name.trim().split("\\\\s+");
        if (parts.length == 1) {
            return parts[0].substring(0, 1).toUpperCase();
        }
        return (parts[0].substring(0, 1) + parts[parts.length - 1].substring(0, 1)).toUpperCase();
    }

    @Nullable
    private static Bitmap fetchCircularBitmap(String urlStr) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
            if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                try (InputStream is = conn.getInputStream()) {
                    Bitmap raw = BitmapFactory.decodeStream(is);
                    if (raw == null) return null;
                    int size = Math.min(raw.getWidth(), raw.getHeight());
                    int x = (raw.getWidth() - size) / 2;
                    int y = (raw.getHeight() - size) / 2;
                    Bitmap squared = Bitmap.createBitmap(raw, x, y, size, size);
                    Bitmap output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                    Canvas canvas = new Canvas(output);
                    Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                    paint.setShader(new BitmapShader(squared, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
                    float r = size / 2f;
                    canvas.drawCircle(r, r, r, paint);
                    return output;
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private void handleDeclineClicked() {
        IncomingCallActionReceiver.performDeclineFromUi(getApplicationContext(), callId);
        finishCleanly();
    }

    private void handleAcceptClicked() {
        Context appCtx = getApplicationContext();
        // Cancel incoming notification and stop native ringtone immediately
        try {
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(KeepAliveForegroundService.INCOMING_CALL_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }
        try {
            Intent stopRing = new Intent(appCtx, KeepAliveForegroundService.class);
            stopRing.setAction(KeepAliveForegroundService.ACTION_CANCEL_NATIVE_INCOMING_CALL);
            stopRing.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, "");
            appCtx.startService(stopRing);
        } catch (Throwable ignored) {
        }

        // Mark handled natively so 2s background poller never re-opens IncomingCallActivity while WebView cold-starts
        if (callId != null && !callId.isEmpty()) {
            CallSessionPrefs.markCallDismissed(appCtx, callId);
        }

        // Persist cold-start payload so React picks it up even if WebView boots slowly
        CallSessionPrefs.setPendingLaunchCall(
            appCtx,
            callId,
            callerId,
            callerName,
            callerAvatar,
            callType,
            "accept"
        );

        final Intent mainIntent = new Intent(appCtx, MainActivity.class);
        mainIntent.setAction("${APP_PACKAGE}.ACTION_OPEN_INCOMING_CALL_accept");
        mainIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        mainIntent.putExtra("incomingCallId", callId);
        mainIntent.putExtra("senderId", callerId);
        mainIntent.putExtra("callerName", callerName);
        mainIntent.putExtra("callerAvatar", callerAvatar);
        mainIntent.putExtra("callType", callType);
        mainIntent.putExtra("callAction", "accept");

        startActivity(mainIntent);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                if (km != null && km.isKeyguardLocked()) {
                    km.requestDismissKeyguard(this, null);
                }
            } catch (Throwable ignored) {
            }
        }
        finishCleanly();
    }

    private void finishCleanly() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                finishAndRemoveTask();
            } else {
                finish();
            }
        } catch (Throwable ignored) {
            try {
                finish();
            } catch (Throwable innerIgnored) {
            }
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Keep full-screen incoming call screen visible until user taps Accept or Decline (matches WhatsApp)
    }

    @Override
    protected void onDestroy() {
        if (pulseAnimatorSet != null) {
            try {
                pulseAnimatorSet.cancel();
            } catch (Throwable ignored) {
            }
            pulseAnimatorSet = null;
        }
        if (closeReceiverRegistered) {
            try {
                unregisterReceiver(closeUiReceiver);
            } catch (Throwable ignored) {
            }
            closeReceiverRegistered = false;
        }
        super.onDestroy();
    }

    private static final class CallGlyphView extends View {
        private final boolean isAccept;
        private final boolean isVideo;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        CallGlyphView(Context ctx, boolean isAccept, boolean isVideo) {
            super(ctx);
            this.isAccept = isAccept;
            this.isVideo = isVideo;
            paint.setColor(Color.WHITE);
            paint.setStyle(Paint.Style.FILL);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            if (isVideo) {
                RectF body = new RectF(w * 0.12f, h * 0.28f, w * 0.66f, h * 0.72f);
                canvas.drawRoundRect(body, w * 0.10f, w * 0.10f, paint);
                Path lens = new Path();
                lens.moveTo(w * 0.68f, h * 0.42f);
                lens.lineTo(w * 0.90f, h * 0.28f);
                lens.lineTo(w * 0.90f, h * 0.72f);
                lens.lineTo(w * 0.68f, h * 0.58f);
                lens.close();
                canvas.drawPath(lens, paint);
                return;
            }
            canvas.save();
            if (!isAccept) {
                // Horizontal hang-up handset
                canvas.rotate(135f, w / 2f, h / 2f);
            }
            // Classic tilted WhatsApp handset arc drawn cleanly
            Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
            stroke.setColor(Color.WHITE);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(w * 0.17f);
            stroke.setStrokeCap(Paint.Cap.ROUND);
            RectF arc = new RectF(w * 0.18f, h * 0.18f, w * 0.82f, h * 0.82f);
            canvas.drawArc(arc, 150f, 120f, false, stroke);
            // Handset earpieces
            canvas.drawCircle(w * 0.24f, h * 0.34f, w * 0.11f, paint);
            canvas.drawCircle(w * 0.66f, h * 0.76f, w * 0.11f, paint);
            canvas.restore();
        }
    }
}
`;

const FAMILY_DEEN_MESSAGING_SERVICE_JAVA = `package ${APP_PACKAGE};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class FamilyDeenMessagingService extends FirebaseMessagingService {
    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        try {
            PushNotificationsPlugin.onNewToken(token);
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> data = remoteMessage.getData();
        if (data != null && !data.isEmpty()) {
            String type = safeGet(data, "type");
            String eventType = safeGet(data, "eventType");

            boolean isIncomingCall = "incoming_call".equalsIgnoreCase(type)
                || "call".equalsIgnoreCase(eventType);
            boolean isCallCancel = "call_cancel".equalsIgnoreCase(type)
                || "call_cancel".equalsIgnoreCase(eventType);

            if (isIncomingCall) {
                acquireBriefWakeLock();
                String callId = safeGet(data, "callId");
                if (callId.isEmpty()) callId = safeGet(data, "call_id");
                String senderId = safeGet(data, "senderId");
                if (senderId.isEmpty()) senderId = safeGet(data, "callerId");
                String senderName = safeGet(data, "senderName");
                if (senderName.isEmpty()) senderName = safeGet(data, "callerName");
                if (senderName.isEmpty()) senderName = safeGet(data, "title");
                if (senderName.isEmpty()) senderName = "Family Member";
                String senderAvatar = safeGet(data, "senderAvatar");
                if (senderAvatar.isEmpty()) senderAvatar = safeGet(data, "callerAvatar");
                String callType = "voice".equalsIgnoreCase(safeGet(data, "callType")) ? "voice" : "video";

                if (!callId.isEmpty() && CallSessionPrefs.isCallDismissed(getApplicationContext(), callId)) {
                    return;
                }

                Intent svcIntent = new Intent(getApplicationContext(), KeepAliveForegroundService.class);
                svcIntent.setAction(KeepAliveForegroundService.ACTION_NATIVE_INCOMING_CALL);
                svcIntent.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, callId);
                svcIntent.putExtra(KeepAliveForegroundService.EXTRA_CALLER_ID, senderId);
                svcIntent.putExtra(KeepAliveForegroundService.EXTRA_CALLER_NAME, senderName);
                svcIntent.putExtra(KeepAliveForegroundService.EXTRA_CALLER_AVATAR, senderAvatar);
                svcIntent.putExtra(KeepAliveForegroundService.EXTRA_CALL_TYPE, callType);
                CallSessionPrefs.startWatcherServiceSafely(getApplicationContext(), svcIntent);

                if (MainActivity.isInForeground) {
                    try {
                        PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
                    } catch (Throwable ignored) {
                    }
                }
                return;
            }

            if (isCallCancel) {
                String callId = safeGet(data, "callId");
                if (callId.isEmpty()) callId = safeGet(data, "call_id");
                IncomingCallActionReceiver.stopLocalAlertImmediately(getApplicationContext(), callId);
                return;
            }

            boolean isSosEmergency = "sos_emergency".equalsIgnoreCase(eventType)
                || "sos".equalsIgnoreCase(type);
            boolean isUrgentCheckIn = ("safe_checkin".equalsIgnoreCase(eventType)
                || "safe_checkin".equalsIgnoreCase(type))
                && "true".equalsIgnoreCase(safeGet(data, "urgentAlarm"));

            if (isSosEmergency || isUrgentCheckIn) {
                acquireBriefWakeLock();
                String sTitle = safeGet(data, "title");
                if (sTitle.isEmpty()) {
                    sTitle = isSosEmergency ? "SOS Emergency Alert" : "Safe Check-In Alert";
                }
                String sBody = safeGet(data, "body");
                if (sBody.isEmpty()) {
                    sBody = isSosEmergency
                        ? "Triggered an emergency SOS alert! Tap immediately to check live GPS."
                        : "Urgent family Safe Check-In alert! Tap to check live GPS.";
                }
                Intent sirenIntent = new Intent(getApplicationContext(), KeepAliveForegroundService.class);
                sirenIntent.setAction(KeepAliveForegroundService.ACTION_START_EMERGENCY_SIREN);
                sirenIntent.putExtra(KeepAliveForegroundService.EXTRA_TITLE, sTitle);
                sirenIntent.putExtra(KeepAliveForegroundService.EXTRA_SUBTITLE, sBody);
                sirenIntent.putExtra(KeepAliveForegroundService.EXTRA_SIREN_KIND, isSosEmergency ? "sos" : "overdue");
                sirenIntent.putExtra(KeepAliveForegroundService.EXTRA_SIREN_MAX_MS, isSosEmergency ? 120_000L : 60_000L);
                CallSessionPrefs.startWatcherServiceSafely(getApplicationContext(), sirenIntent);
                try {
                    PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
                } catch (Throwable ignored) {
                }
                return;
            }

            String msgId = safeGet(data, "messageId");
            if ("message".equalsIgnoreCase(eventType) || !msgId.isEmpty()) {
                CallSessionPrefs.acknowledgePendingMessagesDeliveredAsync(
                    getApplicationContext(),
                    msgId
                );
            }

            // Data-only non-call messages while app is backgrounded/killed: show a distinct Android notification per message
            if (!MainActivity.isInForeground && remoteMessage.getNotification() == null) {
                String title = safeGet(data, "title");
                String body = safeGet(data, "body");
                if (!title.isEmpty() || !body.isEmpty()) {
                    showBackgroundDataNotification(title, body, data);
                }
            }
        }

        try {
            PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
        } catch (Throwable ignored) {
        }
    }

    private void acquireBriefWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "${APP_PACKAGE}:FcmCallWakeLock"
                );
                wl.setReferenceCounted(false);
                wl.acquire(10_000L);
            }
        } catch (Throwable ignored) {
        }
    }

    private void showBackgroundDataNotification(String title, String body, Map<String, String> data) {
        try {
            String messageId = safeGet(data, "messageId");
            if (!messageId.isEmpty() && !CallSessionPrefs.claimMessageNotificationId(getApplicationContext(), messageId)) {
                return;
            }
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            String eventType = safeGet(data, "eventType");
            String payloadType = safeGet(data, "type");
            boolean isSafeCheckInEvent = "safe_checkin".equalsIgnoreCase(eventType)
                || "safe_checkin".equalsIgnoreCase(payloadType);
            String channelId = isSafeCheckInEvent
                ? "family_deen_safe_checkin_v1"
                : "family_deen_messages";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(channelId) == null) {
                NotificationChannel ch = new NotificationChannel(
                    channelId,
                    isSafeCheckInEvent ? "Safe Check-In & Check-Out Alerts" : "Family Messages & Alerts",
                    NotificationManager.IMPORTANCE_HIGH
                );
                if (isSafeCheckInEvent) {
                    ch.setDescription("Audible alerts when family members start Safe Check-In, Check-Out Journey, or confirm safety.");
                }
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                ch.enableVibration(true);
                if (isSafeCheckInEvent) {
                    ch.setVibrationPattern(new long[]{0L, 260L, 120L, 260L, 120L, 320L});
                }
                ch.enableLights(true);
                ch.setShowBadge(true);
                Uri defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (defaultSound == null && isSafeCheckInEvent) {
                    defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                }
                if (defaultSound != null) {
                    AudioAttributes soundAttrs = new AudioAttributes.Builder()
                        .setUsage(isSafeCheckInEvent ? AudioAttributes.USAGE_NOTIFICATION_EVENT : AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                    ch.setSound(defaultSound, soundAttrs);
                }
                nm.createNotificationChannel(ch);
            }
            int notifId = CallSessionPrefs.nextMessageNotificationId(messageId);
            Intent launch = new Intent(this, MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            for (Map.Entry<String, String> entry : data.entrySet()) {
                launch.putExtra(entry.getKey(), entry.getValue());
            }
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pi = PendingIntent.getActivity(
                this,
                notifId,
                launch,
                piFlags
            );
            int iconRes = getApplicationInfo().icon;
            if (iconRes == 0) iconRes = android.R.drawable.ic_dialog_info;
            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
                .setSmallIcon(iconRes)
                .setContentTitle(!title.isEmpty() ? title : "Family Deen Chat")
                .setContentText(!body.isEmpty() ? body : "New family alert")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(!body.isEmpty() ? body : "New family alert"))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setOnlyAlertOnce(false)
                .setCategory(isSafeCheckInEvent ? NotificationCompat.CATEGORY_STATUS : NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL);
            if (isSafeCheckInEvent) {
                builder.setVibrate(new long[]{0L, 260L, 120L, 260L, 120L, 320L});
            }
            Notification notif = builder.build();
            nm.notify(notifId, notif);
        } catch (Throwable ignored) {
        }
    }

    private static String safeGet(Map<String, String> map, String key) {
        String v = map.get(key);
        return v != null ? v.trim() : "";
    }
}
`;

const NATIVE_AUDIO_PLAYER_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

@CapacitorPlugin(name = "NativeAudioPlayer")
public class NativeAudioPlayerPlugin extends Plugin {
    @Override
    public void load() {
        super.load();
        KeepAliveForegroundService.setPlaylistStateListener(state -> {
            try {
                JSObject payload = JSObject.fromJSONObject(state);
                Activity activity = getActivity();
                if (activity != null) {
                    activity.runOnUiThread(() -> {
                        try {
                            notifyListeners("playbackStateChanged", payload, true);
                        } catch (Throwable ignored) {
                        }
                    });
                } else {
                    notifyListeners("playbackStateChanged", payload, true);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        KeepAliveForegroundService.setPlaylistStateListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void playPlaylist(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Android context unavailable.");
            return;
        }

        List<KeepAliveForegroundService.PlaylistTrack> queue = new ArrayList<>();
        JSArray tracksArr = call.getArray("tracks");
        JSArray urlsArr = call.getArray("urls");
        JSArray titlesArr = call.getArray("titles");

        try {
            if (tracksArr != null && tracksArr.length() > 0) {
                for (int i = 0; i < tracksArr.length(); i++) {
                    JSONObject obj = tracksArr.optJSONObject(i);
                    if (obj == null) continue;
                    KeepAliveForegroundService.PlaylistTrack t = new KeepAliveForegroundService.PlaylistTrack();
                    t.type = obj.optString("type", "audio");
                    t.url = obj.optString("url", "");
                    t.fallbackUrl = obj.optString("fallbackUrl", "");
                    t.text = obj.optString("text", "");
                    t.lang = obj.optString("lang", "hi-IN");
                    t.title = obj.optString("title", "Al-Quran");
                    t.subtitle = obj.optString("subtitle", "");
                    t.ayahIndex = obj.optInt("ayahIndex", i);
                    t.ayahNumber = obj.optInt("ayahNumber", i + 1);
                    t.step = obj.optString("step", "arabic");
                    t.durationMs = obj.optLong("durationMs", 2500L);
                    queue.add(t);
                }
            } else if (urlsArr != null && urlsArr.length() > 0) {
                for (int i = 0; i < urlsArr.length(); i++) {
                    String u = urlsArr.optString(i, "");
                    if (u.isEmpty()) continue;
                    KeepAliveForegroundService.PlaylistTrack t = new KeepAliveForegroundService.PlaylistTrack();
                    t.type = "audio";
                    t.url = u;
                    t.title = titlesArr != null ? titlesArr.optString(i, "Ayah " + (i + 1)) : "Ayah " + (i + 1);
                    t.subtitle = "Reciting Arabic";
                    t.ayahIndex = i;
                    t.ayahNumber = i + 1;
                    t.step = "arabic";
                    queue.add(t);
                }
            }
        } catch (Throwable err) {
            call.reject("Invalid playlist tracks: " + err.getMessage());
            return;
        }

        if (queue.isEmpty()) {
            call.reject("Playlist is empty.");
            return;
        }

        int startIndex = call.getInt("startIndex", 0);
        int surahNumber = call.getInt("surahNumber", 1);
        String surahName = call.getString("surahName", "Al-Quran");
        String loopMode = call.getString("loopMode", "off");
        Float rateObj = call.getFloat("playbackRate", 1.0f);
        float playbackRate = rateObj != null ? rateObj : 1.0f;
        boolean soloMode = Boolean.TRUE.equals(call.getBoolean("solo", false));

        KeepAliveForegroundService.setPendingPlaylist(
            ctx,
            queue,
            startIndex,
            surahNumber,
            surahName,
            loopMode,
            playbackRate,
            soloMode
        );

        try {
            Intent intent = new Intent(ctx, KeepAliveForegroundService.class);
            intent.setAction(KeepAliveForegroundService.ACTION_PLAY_PLAYLIST);
            ContextCompat.startForegroundService(ctx, intent);
            JSObject res = new JSObject();
            res.put("started", true);
            res.put("count", queue.size());
            call.resolve(res);
        } catch (Throwable err) {
            call.reject("Unable to start background playlist service: " + err.getMessage());
        }
    }

    private void dispatchPlaylistAction(String action, IntentModifier modifier, PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }
        try {
            Intent intent = new Intent(ctx, KeepAliveForegroundService.class);
            intent.setAction(action);
            if (modifier != null) {
                modifier.modify(intent);
            }
            ctx.startService(intent);
        } catch (Throwable ignored) {
        }
        call.resolve();
    }

    private interface IntentModifier {
        void modify(Intent intent);
    }

    @PluginMethod
    public void pause(PluginCall call) {
        dispatchPlaylistAction(KeepAliveForegroundService.ACTION_PAUSE_PLAYLIST, null, call);
    }

    @PluginMethod
    public void resume(PluginCall call) {
        dispatchPlaylistAction(KeepAliveForegroundService.ACTION_RESUME_PLAYLIST, null, call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        dispatchPlaylistAction(KeepAliveForegroundService.ACTION_STOP_PLAYLIST, null, call);
    }

    @PluginMethod
    public void next(PluginCall call) {
        dispatchPlaylistAction(KeepAliveForegroundService.ACTION_NEXT_TRACK, null, call);
    }

    @PluginMethod
    public void previous(PluginCall call) {
        dispatchPlaylistAction(KeepAliveForegroundService.ACTION_PREV_TRACK, null, call);
    }

    @PluginMethod
    public void seekToAyah(PluginCall call) {
        int ayahIndex = call.getInt("ayahIndex", 0);
        dispatchPlaylistAction(
            KeepAliveForegroundService.ACTION_SEEK_AYAH,
            intent -> intent.putExtra(KeepAliveForegroundService.EXTRA_AYAH_INDEX, ayahIndex),
            call
        );
    }

    @PluginMethod
    public void setPlaybackRate(PluginCall call) {
        Float rateVal = call.getFloat("rate", 1.0f);
        float rate = rateVal != null ? rateVal : 1.0f;
        dispatchPlaylistAction(
            KeepAliveForegroundService.ACTION_SET_SPEED,
            intent -> intent.putExtra(KeepAliveForegroundService.EXTRA_RATE, rate),
            call
        );
    }

    @PluginMethod
    public void setLoopMode(PluginCall call) {
        String loopMode = call.getString("loopMode", "off");
        dispatchPlaylistAction(
            KeepAliveForegroundService.ACTION_SET_LOOP,
            intent -> intent.putExtra(KeepAliveForegroundService.EXTRA_LOOP_MODE, loopMode),
            call
        );
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) {
        try {
            JSObject state = JSObject.fromJSONObject(KeepAliveForegroundService.getLastPlaylistState());
            call.resolve(state);
        } catch (Throwable err) {
            JSObject fallback = new JSObject();
            fallback.put("state", "idle");
            call.resolve(fallback);
        }
    }
}
`;

const NATIVE_TTS_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;
import java.util.Locale;

@CapacitorPlugin(name = "NativeTTS")
public class NativeTTSPlugin extends Plugin {
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private boolean ttsInitializing = false;
    private PluginCall pendingSpeakCall = null;
    private String pendingText = null;
    private String pendingLang = "hi-IN";
    private float pendingRate = 1.0f;
    private float pendingPitch = 1.0f;
    private boolean pendingKeepAlive = true;
    private String pendingTitle = "Family Deen Audio";
    private String pendingSubtitle = "Speaking Hindi...";
    private boolean keepAliveStartedByTts = false;
    private long speakToken = 0L;
    private String finalUtteranceId = "";

    private synchronized void initTtsIfNeeded(final Runnable onReadyCallback) {
        if (ttsReady && tts != null) {
            if (onReadyCallback != null) onReadyCallback.run();
            return;
        }
        Context ctx = getContext();
        if (ctx == null) {
            if (onReadyCallback != null) onReadyCallback.run();
            return;
        }
        if (ttsInitializing) return;
        ttsInitializing = true;
        try {
            tts = new TextToSpeech(ctx.getApplicationContext(), status -> {
                synchronized (NativeTTSPlugin.this) {
                    ttsInitializing = false;
                    if (status == TextToSpeech.SUCCESS && tts != null) {
                        ttsReady = true;
                        configureTtsEngine();
                    } else {
                        ttsReady = false;
                    }
                }
                if (onReadyCallback != null) {
                    onReadyCallback.run();
                } else {
                    flushPendingSpeakCall();
                }
            });
        } catch (Throwable ignored) {
            ttsInitializing = false;
            ttsReady = false;
            if (onReadyCallback != null) onReadyCallback.run();
        }
    }

    private void configureTtsEngine() {
        if (tts == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                tts.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
            }
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                }

                @Override
                public void onDone(String utteranceId) {
                    if (utteranceId != null && utteranceId.equals(finalUtteranceId)) {
                        resolvePendingSpeakCall(true, false, null);
                    }
                }

                @Override
                @SuppressWarnings("deprecation")
                public void onError(String utteranceId) {
                    if (utteranceId != null && utteranceId.startsWith("fdc_tts_" + speakToken + "_")) {
                        resolvePendingSpeakCall(false, false, "Android TTS playback failed.");
                    }
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    if (utteranceId != null && utteranceId.startsWith("fdc_tts_" + speakToken + "_")) {
                        resolvePendingSpeakCall(false, false, "Android TTS error code " + errorCode);
                    }
                }
            });
        } catch (Throwable ignored) {
        }
    }

    private synchronized void flushPendingSpeakCall() {
        if (pendingSpeakCall == null || pendingText == null) return;
        if (!ttsReady || tts == null) {
            resolvePendingSpeakCall(false, false, "Android TextToSpeech engine failed to initialize.");
            return;
        }
        startSpeakingLocked(
            pendingSpeakCall,
            pendingText,
            pendingLang,
            pendingRate,
            pendingPitch,
            pendingKeepAlive,
            pendingTitle,
            pendingSubtitle
        );
    }

    private synchronized void startSpeakingLocked(
        PluginCall call,
        String text,
        String lang,
        float rate,
        float pitch,
        boolean keepAlive,
        String title,
        String subtitle
    ) {
        if (pendingSpeakCall != null && pendingSpeakCall != call) {
            JSObject abortedPrev = new JSObject();
            abortedPrev.put("completed", false);
            abortedPrev.put("aborted", true);
            pendingSpeakCall.resolve(abortedPrev);
        }

        pendingSpeakCall = call;
        pendingText = text;
        pendingLang = lang;
        pendingRate = rate;
        pendingPitch = pitch;
        pendingKeepAlive = keepAlive;
        pendingTitle = title;
        pendingSubtitle = subtitle;

        if (keepAlive) {
            startTtsKeepAliveService(title, subtitle);
        }

        try {
            Locale chosenLocale = KeepAliveForegroundService.resolveBestLocale(tts, lang);
            if (chosenLocale != null) {
                tts.setLanguage(chosenLocale);
            }
            tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
            tts.setPitch(Math.max(0.5f, Math.min(2.0f, pitch)));

            speakToken++;
            List<String> chunks = KeepAliveForegroundService.splitTtsText(text.trim(), 3000);
            if (chunks.isEmpty()) {
                resolvePendingSpeakCall(true, false, null);
                return;
            }
            finalUtteranceId = "fdc_tts_" + speakToken + "_" + (chunks.size() - 1);
            Bundle params = new Bundle();
            params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC);

            for (int i = 0; i < chunks.size(); i++) {
                String uid = "fdc_tts_" + speakToken + "_" + i;
                int queueMode = i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                int res = tts.speak(chunks.get(i), queueMode, params, uid);
                if (res == TextToSpeech.ERROR) {
                    resolvePendingSpeakCall(false, false, "Unable to queue TTS utterance.");
                    return;
                }
            }
        } catch (Throwable err) {
            resolvePendingSpeakCall(false, false, err.getMessage());
        }
    }

    private synchronized void resolvePendingSpeakCall(boolean completed, boolean aborted, String errorMsg) {
        if (keepAliveStartedByTts) {
            stopTtsKeepAliveService();
        }
        PluginCall callToFinish = pendingSpeakCall;
        pendingSpeakCall = null;
        pendingText = null;
        finalUtteranceId = "";

        if (callToFinish != null) {
            if (errorMsg != null && !completed && !aborted) {
                callToFinish.reject(errorMsg);
            } else {
                JSObject res = new JSObject();
                res.put("completed", completed);
                res.put("aborted", aborted);
                callToFinish.resolve(res);
            }
        }
    }

    private void startTtsKeepAliveService(String title, String subtitle) {
        Context ctx = getContext();
        if (ctx == null) return;
        try {
            Intent intent = new Intent(ctx, KeepAliveForegroundService.class);
            intent.setAction(KeepAliveForegroundService.ACTION_START_TTS_KEEPALIVE);
            intent.putExtra(KeepAliveForegroundService.EXTRA_TITLE, title);
            intent.putExtra(KeepAliveForegroundService.EXTRA_SUBTITLE, subtitle);
            ContextCompat.startForegroundService(ctx, intent);
            keepAliveStartedByTts = true;
        } catch (Throwable ignored) {
        }
    }

    private void stopTtsKeepAliveService() {
        keepAliveStartedByTts = false;
        Context ctx = getContext();
        if (ctx == null) return;
        try {
            Intent intent = new Intent(ctx, KeepAliveForegroundService.class);
            intent.setAction(KeepAliveForegroundService.ACTION_STOP_TTS_KEEPALIVE);
            ctx.startService(intent);
        } catch (Throwable ignored) {
        }
    }

    @PluginMethod
    public synchronized void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            JSObject emptyRes = new JSObject();
            emptyRes.put("completed", true);
            emptyRes.put("aborted", false);
            call.resolve(emptyRes);
            return;
        }
        String lang = call.getString("lang", "hi-IN");
        Float rateVal = call.getFloat("rate", 1.0f);
        Float pitchVal = call.getFloat("pitch", 1.0f);
        float rate = rateVal != null ? rateVal : 1.0f;
        float pitch = pitchVal != null ? pitchVal : 1.0f;
        boolean keepAlive = !Boolean.FALSE.equals(call.getBoolean("keepAlive", true));
        String title = call.getString("title", "Family Deen Audio");
        String subtitle = call.getString("subtitle", "Hindi Voice Playback");

        if (!ttsReady || tts == null) {
            if (pendingSpeakCall != null && pendingSpeakCall != call) {
                JSObject abortedPrev = new JSObject();
                abortedPrev.put("completed", false);
                abortedPrev.put("aborted", true);
                pendingSpeakCall.resolve(abortedPrev);
            }
            pendingSpeakCall = call;
            pendingText = text;
            pendingLang = lang;
            pendingRate = rate;
            pendingPitch = pitch;
            pendingKeepAlive = keepAlive;
            pendingTitle = title;
            pendingSubtitle = subtitle;
            initTtsIfNeeded(this::flushPendingSpeakCall);
            return;
        }

        startSpeakingLocked(call, text, lang, rate, pitch, keepAlive, title, subtitle);
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        speakToken++;
        if (tts != null) {
            try {
                tts.stop();
            } catch (Throwable ignored) {
            }
        }
        resolvePendingSpeakCall(false, true, null);
        call.resolve();
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        if (ttsReady && tts != null) {
            resolveAvailability(call);
            return;
        }
        initTtsIfNeeded(() -> resolveAvailability(call));
    }

    private void resolveAvailability(PluginCall call) {
        boolean hindiOk = false;
        boolean englishOk = false;
        if (ttsReady && tts != null) {
            try {
                hindiOk = tts.isLanguageAvailable(new Locale("hi", "IN")) >= TextToSpeech.LANG_AVAILABLE
                    || tts.isLanguageAvailable(new Locale("hi")) >= TextToSpeech.LANG_AVAILABLE;
                englishOk = tts.isLanguageAvailable(Locale.ENGLISH) >= TextToSpeech.LANG_AVAILABLE;
            } catch (Throwable ignored) {
            }
        }
        JSObject res = new JSObject();
        res.put("available", ttsReady);
        res.put("hindiAvailable", hindiOk);
        res.put("englishAvailable", englishOk);
        call.resolve(res);
    }

    @Override
    protected void handleOnDestroy() {
        try {
            if (keepAliveStartedByTts) {
                stopTtsKeepAliveService();
            }
            if (tts != null) {
                tts.stop();
                tts.shutdown();
                tts = null;
            }
        } catch (Throwable ignored) {
        }
        ttsReady = false;
        super.handleOnDestroy();
    }
}
`;

const SCREEN_SECURITY_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaScannerConnection;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.WindowManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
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
import org.json.JSONObject;

@CapacitorPlugin(name = "ScreenSecurity")
public class ScreenSecurityPlugin extends Plugin {
    private static volatile ScreenSecurityPlugin activeInstance = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    public static void emitIncomingCallToJs(
        @Nullable String callId,
        @Nullable String senderId,
        @Nullable String callerName,
        @Nullable String callerAvatar,
        @Nullable String callType,
        @Nullable String action
    ) {
        if (callId == null || callId.trim().isEmpty()) return;
        final ScreenSecurityPlugin plugin = activeInstance;
        if (plugin == null) return;
        try {
            JSObject payload = new JSObject();
            payload.put("callId", callId.trim());
            payload.put("senderId", senderId != null ? senderId.trim() : "");
            payload.put("callerName", callerName != null ? callerName.trim() : "");
            payload.put("callerAvatar", callerAvatar != null ? callerAvatar.trim() : "");
            payload.put("callType", "voice".equalsIgnoreCase(callType) ? "voice" : "video");
            String safeAction = "accept".equals(action) ? "accept" : ("reject".equals(action) ? "reject" : "ring");
            payload.put("action", safeAction);
            Activity act = plugin.getActivity();
            if (act != null) {
                act.runOnUiThread(() -> {
                    try {
                        plugin.notifyListeners("nativeIncomingCall", payload, true);
                    } catch (Throwable ignored) {
                    }
                });
            } else {
                plugin.notifyListeners("nativeIncomingCall", payload, true);
            }
        } catch (Throwable ignored) {
        }
    }

    public static void emitSafeCheckInToJs(
        @Nullable String url,
        @Nullable String tab,
        @Nullable String alertId
    ) {
        final ScreenSecurityPlugin plugin = activeInstance;
        if (plugin == null) return;
        try {
            String safeTab = "mine".equalsIgnoreCase(tab) ? "mine" : "family";
            String safeUrl = url != null && !url.trim().isEmpty()
                ? url.trim()
                : ("/?openModal=safe-checkin&tab=" + safeTab);
            JSObject payload = new JSObject();
            payload.put("url", safeUrl);
            payload.put("tab", safeTab);
            payload.put("alertId", alertId != null ? alertId.trim() : "");
            Activity act = plugin.getActivity();
            if (act != null) {
                act.runOnUiThread(() -> {
                    try {
                        plugin.notifyListeners("nativeSafeCheckInDeepLink", payload, true);
                    } catch (Throwable ignored) {
                    }
                });
            } else {
                plugin.notifyListeners("nativeSafeCheckInDeepLink", payload, true);
            }
        } catch (Throwable ignored) {
        }
    }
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
        String callId = call.getString("callId", "");
        String callerId = call.getString("callerId", "");
        String callerAvatar = call.getString("callerAvatar", "");
        boolean ringing = Boolean.TRUE.equals(call.getBoolean("ringing", false));
        boolean incomingRinging = Boolean.TRUE.equals(call.getBoolean("incomingRinging", false));
        boolean defaultSpeaker = "video".equals(callType);
        boolean speaker = Boolean.TRUE.equals(call.getBoolean("speaker", defaultSpeaker));

        boolean isCall = "call".equals(mode);
        boolean serviceStarted = false;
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
                    if (callId != null && !callId.isEmpty()) {
                        serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, callId);
                    }
                    if (callerId != null && !callerId.isEmpty()) {
                        serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_CALLER_ID, callerId);
                    }
                    if (callerAvatar != null && !callerAvatar.isEmpty()) {
                        serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_CALLER_AVATAR, callerAvatar);
                    }
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_RINGING, ringing);
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_INCOMING_RINGING, incomingRinging);
                    serviceIntent.putExtra(KeepAliveForegroundService.EXTRA_SPEAKER, speaker);
                    ContextCompat.startForegroundService(ctx, serviceIntent);
                    serviceStarted = true;
                } else {
                    serviceIntent.setAction(KeepAliveForegroundService.ACTION_STOP);
                    ctx.startService(serviceIntent);
                }
            } catch (Throwable ignored) {
                // Non-fatal if OS restricts background service start from certain states
            }
        }

        JSObject result = new JSObject();
        result.put("active", active);
        result.put("nativeRingtoneActive", active && isCall && incomingRinging && serviceStarted);
        call.resolve(result);
    }

    @PluginMethod
    public void syncCallWatcherSession(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            JSObject errRes = new JSObject();
            errRes.put("enabled", false);
            call.resolve(errRes);
            return;
        }
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        String supabaseUrl = call.getString("supabaseUrl", "");
        String anonKey = call.getString("supabaseAnonKey", "");
        String userId = call.getString("userId", "");
        String accessToken = call.getString("accessToken", "");
        String refreshToken = call.getString("refreshToken", "");
        Long expiresAtObj = call.getLong("expiresAtMs", 0L);
        long expiresAtMs = expiresAtObj != null ? expiresAtObj : 0L;

        if (!enabled || userId == null || userId.trim().isEmpty() || accessToken == null || accessToken.trim().isEmpty()) {
            CallSessionPrefs.clearSession(ctx);
            try {
                Intent stopIntent = new Intent(ctx, KeepAliveForegroundService.class);
                stopIntent.setAction(KeepAliveForegroundService.ACTION_STOP_CALL_WATCHER);
                ctx.startService(stopIntent);
            } catch (Throwable ignored) {
            }
            JSObject res = new JSObject();
            res.put("enabled", false);
            call.resolve(res);
            return;
        }

        CallSessionPrefs.saveSession(ctx, true, supabaseUrl, anonKey, userId, accessToken, refreshToken, expiresAtMs);
        boolean started = false;
        try {
            Intent startIntent = new Intent(ctx, KeepAliveForegroundService.class);
            startIntent.setAction(KeepAliveForegroundService.ACTION_START_CALL_WATCHER);
            CallSessionPrefs.startWatcherServiceSafely(ctx, startIntent);
            started = true;
        } catch (Throwable ignored) {
        }
        JSObject res = new JSObject();
        res.put("enabled", started);
        call.resolve(res);
    }

    @PluginMethod
    public void markCallDismissed(PluginCall call) {
        Context ctx = getContext();
        String callId = call.getString("callId", "");
        if (ctx != null && callId != null && !callId.trim().isEmpty()) {
            IncomingCallActionReceiver.stopLocalAlertImmediately(ctx.getApplicationContext(), callId.trim());
        }
        JSObject res = new JSObject();
        res.put("dismissed", true);
        call.resolve(res);
    }

    @PluginMethod
    public void consumePendingIncomingCall(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(new JSObject());
            return;
        }
        JSONObject pending = CallSessionPrefs.consumePendingLaunchCall(ctx);
        if (pending == null) {
            call.resolve(new JSObject());
            return;
        }
        try {
            call.resolve(JSObject.fromJSONObject(pending));
        } catch (Throwable ignored) {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void consumePendingSafeCheckInDeepLink(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(new JSObject());
            return;
        }
        JSONObject pending = CallSessionPrefs.consumePendingSafeCheckInDeepLink(ctx);
        if (pending == null) {
            call.resolve(new JSObject());
            return;
        }
        try {
            call.resolve(JSObject.fromJSONObject(pending));
        } catch (Throwable ignored) {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void getCallWakePermissions(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        res.put("sdkInt", Build.VERSION.SDK_INT);
        res.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
        if (ctx == null) {
            res.put("ignoringBatteryOptimizations", true);
            res.put("canUseFullScreenIntent", true);
            res.put("notificationsEnabled", true);
            call.resolve(res);
            return;
        }
        boolean batteryOk = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                batteryOk = pm == null || pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
            } catch (Throwable ignored) {
                batteryOk = true;
            }
        }
        boolean fullScreenOk = true;
        boolean notifOk = true;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                notifOk = nm.areNotificationsEnabled();
                if (Build.VERSION.SDK_INT >= 34) {
                    fullScreenOk = nm.canUseFullScreenIntent();
                }
            }
        } catch (Throwable ignored) {
        }
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                int granted = ContextCompat.checkSelfPermission(ctx, "android.permission.POST_NOTIFICATIONS");
                if (granted != PackageManager.PERMISSION_GRANTED) {
                    notifOk = false;
                }
            } catch (Throwable ignored) {
            }
        }
        res.put("ignoringBatteryOptimizations", batteryOk);
        res.put("canUseFullScreenIntent", fullScreenOk);
        res.put("notificationsEnabled", notifOk);
        call.resolve(res);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                    JSObject already = new JSObject();
                    already.put("opened", false);
                    already.put("alreadyGranted", true);
                    call.resolve(already);
                    return;
                }
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } catch (Throwable ignored) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(fallback);
                    opened = true;
                } catch (Throwable innerIgnored) {
                }
            }
        }
        JSObject res = new JSObject();
        res.put("opened", opened);
        res.put("alreadyGranted", false);
        call.resolve(res);
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (ctx != null) {
            if (Build.VERSION.SDK_INT >= 34) {
                try {
                    Intent intent = new Intent("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT");
                    intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(intent);
                    opened = true;
                } catch (Throwable ignored) {
                }
            }
            if (!opened) {
                opened = launchAppNotificationSettings(ctx);
            }
        }
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void openAppNotificationSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = ctx != null && launchAppNotificationSettings(ctx);
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    private static boolean launchAppNotificationSettings(Context ctx) {
        try {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            return true;
        } catch (Throwable ignored) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + ctx.getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                return true;
            } catch (Throwable innerIgnored) {
                return false;
            }
        }
    }

    @PluginMethod
    public void openAppLocationSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = ctx != null && launchAppLocationSettings(ctx);
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    private static boolean launchAppLocationSettings(Context ctx) {
        try {
            Intent detailsIntent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            detailsIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
            detailsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(detailsIntent);
            return true;
        } catch (Throwable ignored) {
            try {
                Intent locIntent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                locIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(locIntent);
                return true;
            } catch (Throwable innerIgnored) {
                return false;
            }
        }
    }

    @PluginMethod
    public void setCallAudioRoute(PluginCall call) {
        boolean speaker = Boolean.TRUE.equals(call.getBoolean("speaker", false));
        boolean applied = false;
        Context ctx = getContext();
        if (ctx != null) {
            try {
                AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        List<AudioDeviceInfo> devices = am.getAvailableCommunicationDevices();
                        int desiredType = speaker
                            ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                            : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                        if (devices != null) {
                            for (AudioDeviceInfo dev : devices) {
                                if (dev.getType() == desiredType) {
                                    applied = am.setCommunicationDevice(dev);
                                    break;
                                }
                            }
                        }
                    }
                    if (!applied) {
                        @SuppressWarnings("deprecation")
                        boolean target = speaker;
                        am.setSpeakerphoneOn(target);
                        applied = true;
                    }
                }
                Intent routeIntent = new Intent(ctx, KeepAliveForegroundService.class);
                routeIntent.setAction(KeepAliveForegroundService.ACTION_SET_CALL_AUDIO_ROUTE);
                routeIntent.putExtra(KeepAliveForegroundService.EXTRA_SPEAKER, speaker);
                ctx.startService(routeIntent);
            } catch (Throwable ignored) {
            }
        }
        JSObject result = new JSObject();
        result.put("speaker", speaker);
        result.put("applied", applied);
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

    @PluginMethod
    public void showTestNotification(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Android context unavailable.");
            return;
        }
        String title = call.getString("title", "Family Deen Chat · Native Test Alert");
        String body = call.getString("body", "Local Android lock-screen notification check succeeded.");

        if (Build.VERSION.SDK_INT >= 33) {
            int perm = ContextCompat.checkSelfPermission(ctx, "android.permission.POST_NOTIFICATIONS");
            if (perm != PackageManager.PERMISSION_GRANTED) {
                JSObject denied = new JSObject();
                denied.put("triggered", false);
                denied.put("reason", "Android POST_NOTIFICATIONS permission not granted.");
                call.resolve(denied);
                return;
            }
        }

        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) {
                call.reject("NotificationManager unavailable.");
                return;
            }
            String channelId = "family_deen_test_alerts";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = nm.getNotificationChannel(channelId);
                if (channel == null) {
                    channel = new NotificationChannel(
                        channelId,
                        "Family Deen Test Alerts",
                        NotificationManager.IMPORTANCE_HIGH
                    );
                    channel.setDescription("High-priority native Android lock-screen test alerts.");
                    channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                    channel.enableVibration(true);
                    channel.enableLights(true);
                    channel.setShowBadge(true);
                    nm.createNotificationChannel(channel);
                }
            }

            Intent launchIntent = new Intent(ctx, MainActivity.class);
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getActivity(ctx, 41099, launchIntent, piFlags);

            int iconRes = ctx.getApplicationInfo().icon;
            if (iconRes == 0) {
                iconRes = android.R.drawable.ic_dialog_info;
            }

            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, channelId)
                .setSmallIcon(iconRes)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setDefaults(NotificationCompat.DEFAULT_ALL);

            int notifId = (int) (System.currentTimeMillis() & 0x7fffffff);
            nm.notify(notifId, builder.build());

            JSObject res = new JSObject();
            res.put("triggered", true);
            res.put("channelId", channelId);
            call.resolve(res);
        } catch (Throwable err) {
            call.reject("Unable to display test notification: " + err.getMessage());
        }
    }

    private static final String AUTH_PREFS_NAME = "fdc_auth_prefs";
    private static final int MAX_AUTH_KEY_LEN = 256;

    @PluginMethod
    public void authStorageGet(PluginCall call) {
        Context ctx = getContext();
        String key = call.getString("key", "");
        JSObject res = new JSObject();
        if (ctx == null || key == null || key.isEmpty() || key.length() > MAX_AUTH_KEY_LEN) {
            res.put("value", JSONObject.NULL);
            call.resolve(res);
            return;
        }
        try {
            SharedPreferences sp = ctx.getApplicationContext().getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE);
            String val = sp.getString(key, null);
            res.put("value", val != null ? val : JSONObject.NULL);
            call.resolve(res);
        } catch (Throwable ignored) {
            res.put("value", JSONObject.NULL);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void authStorageSet(PluginCall call) {
        Context ctx = getContext();
        String key = call.getString("key", "");
        String value = call.getString("value", null);
        JSObject res = new JSObject();
        if (ctx == null || key == null || key.isEmpty() || key.length() > MAX_AUTH_KEY_LEN || value == null) {
            res.put("saved", false);
            call.resolve(res);
            return;
        }
        try {
            SharedPreferences sp = ctx.getApplicationContext().getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE);
            sp.edit().putString(key, value).apply();
            res.put("saved", true);
            call.resolve(res);
        } catch (Throwable ignored) {
            res.put("saved", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void authStorageRemove(PluginCall call) {
        Context ctx = getContext();
        String key = call.getString("key", "");
        JSObject res = new JSObject();
        if (ctx == null || key == null || key.isEmpty() || key.length() > MAX_AUTH_KEY_LEN) {
            res.put("removed", false);
            call.resolve(res);
            return;
        }
        try {
            SharedPreferences sp = ctx.getApplicationContext().getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE);
            sp.edit().remove(key).apply();
            res.put("removed", true);
            call.resolve(res);
        } catch (Throwable ignored) {
            res.put("removed", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void authStorageClear(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        if (ctx == null) {
            res.put("cleared", false);
            call.resolve(res);
            return;
        }
        try {
            SharedPreferences sp = ctx.getApplicationContext().getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE);
            sp.edit().clear().apply();
            res.put("cleared", true);
            call.resolve(res);
        } catch (Throwable ignored) {
            res.put("cleared", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void getLatestNativeAuthTokens(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        if (ctx == null) {
            call.resolve(res);
            return;
        }
        try {
            JSONObject tokens = CallSessionPrefs.getLatestAuthTokens(ctx);
            String uid = tokens.optString("userId", "");
            String access = tokens.optString("accessToken", "");
            String refresh = tokens.optString("refreshToken", "");
            long expiresAtMs = tokens.optLong("expiresAtMs", 0L);
            long updatedAtMs = tokens.optLong("updatedAtMs", 0L);
            res.put("userId", !uid.isEmpty() ? uid : JSONObject.NULL);
            res.put("accessToken", !access.isEmpty() ? access : JSONObject.NULL);
            res.put("refreshToken", !refresh.isEmpty() ? refresh : JSONObject.NULL);
            res.put("expiresAtMs", expiresAtMs);
            res.put("updatedAtMs", updatedAtMs);
            call.resolve(res);
        } catch (Throwable ignored) {
            call.resolve(res);
        }
    }

    @PluginMethod
    public void startEmergencySiren(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        if (ctx == null) {
            res.put("started", false);
            call.resolve(res);
            return;
        }
        try {
            String title = call.getString("title", "SOS Emergency Alert");
            String body = call.getString("body", "Emergency siren active. Tap to open app & view live GPS.");
            String kind = call.getString("kind", "sos");
            Long maxMsObj = call.getLong("maxDurationMs", 120_000L);
            long maxMs = maxMsObj != null ? Math.min(Math.max(maxMsObj, 10_000L), 300_000L) : 120_000L;
            Intent intent = new Intent(ctx.getApplicationContext(), KeepAliveForegroundService.class);
            intent.setAction(KeepAliveForegroundService.ACTION_START_EMERGENCY_SIREN);
            intent.putExtra(KeepAliveForegroundService.EXTRA_TITLE, title);
            intent.putExtra(KeepAliveForegroundService.EXTRA_SUBTITLE, body);
            intent.putExtra(KeepAliveForegroundService.EXTRA_SIREN_KIND, kind);
            intent.putExtra(KeepAliveForegroundService.EXTRA_SIREN_MAX_MS, maxMs);
            CallSessionPrefs.startWatcherServiceSafely(ctx.getApplicationContext(), intent);
            res.put("started", true);
            call.resolve(res);
        } catch (Throwable ignored) {
            res.put("started", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void stopEmergencySiren(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        if (ctx == null) {
            res.put("stopped", false);
            call.resolve(res);
            return;
        }
        try {
            Intent intent = new Intent(ctx.getApplicationContext(), KeepAliveForegroundService.class);
            intent.setAction(KeepAliveForegroundService.ACTION_STOP_EMERGENCY_SIREN);
            ctx.getApplicationContext().startService(intent);
            res.put("stopped", true);
            call.resolve(res);
        } catch (Throwable ignored) {
            res.put("stopped", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void showMessageNotification(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        if (ctx == null) {
            res.put("triggered", false);
            call.resolve(res);
            return;
        }
        String messageId = call.getString("messageId", "");
        String title = call.getString("title", "Family Deen Chat");
        String body = call.getString("body", "New family message");
        String senderId = call.getString("senderId", "");
        String eventType = call.getString("eventType", "message");

        if (messageId != null && !messageId.trim().isEmpty()) {
            if (!CallSessionPrefs.claimMessageNotificationId(ctx, messageId)) {
                res.put("triggered", false);
                res.put("deduplicated", true);
                call.resolve(res);
                return;
            }
        }

        if (Build.VERSION.SDK_INT >= 33) {
            int perm = ContextCompat.checkSelfPermission(ctx, "android.permission.POST_NOTIFICATIONS");
            if (perm != PackageManager.PERMISSION_GRANTED) {
                res.put("triggered", false);
                call.resolve(res);
                return;
            }
        }

        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) {
                res.put("triggered", false);
                call.resolve(res);
                return;
            }
            String channelId = "family_deen_messages";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(channelId) == null) {
                NotificationChannel ch = new NotificationChannel(
                    channelId,
                    "Family Messages & Alerts",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("Real-time family messages, photos, voice notes, and PDF alerts.");
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                ch.enableVibration(true);
                ch.enableLights(true);
                ch.setShowBadge(true);
                Uri defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (defaultSound != null) {
                    AudioAttributes soundAttrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                    ch.setSound(defaultSound, soundAttrs);
                }
                nm.createNotificationChannel(ch);
            }

            int notifId = CallSessionPrefs.nextMessageNotificationId(messageId);
            Intent launchIntent = new Intent(ctx, MainActivity.class);
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (senderId != null && !senderId.trim().isEmpty()) {
                launchIntent.putExtra("senderId", senderId.trim());
            }
            if (eventType != null && !eventType.trim().isEmpty()) {
                launchIntent.putExtra("eventType", eventType.trim());
            }
            if (messageId != null && !messageId.trim().isEmpty()) {
                launchIntent.putExtra("messageId", messageId.trim());
            }
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getActivity(ctx, notifId, launchIntent, piFlags);

            int iconRes = ctx.getApplicationInfo().icon;
            if (iconRes == 0) {
                iconRes = android.R.drawable.ic_dialog_info;
            }

            String safeTitle = title != null && !title.trim().isEmpty() ? title.trim() : "Family Deen Chat";
            String safeBody = body != null && !body.trim().isEmpty() ? body.trim() : "New family message";

            Notification notif = new NotificationCompat.Builder(ctx, channelId)
                .setSmallIcon(iconRes)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .setOnlyAlertOnce(false)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .build();

            nm.notify(notifId, notif);
            res.put("triggered", true);
            res.put("deduplicated", false);
            res.put("channelId", channelId);
            call.resolve(res);
        } catch (Throwable ignored) {
            res.put("triggered", false);
            call.resolve(res);
        }
    }
}
`;

const SCREEN_CAPTURE_FOREGROUND_SERVICE_JAVA = `package ${APP_PACKAGE};

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.WindowMetrics;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Dedicated foreground service (FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION) for live 1-on-1 call
 * screen sharing on Android 8-16+. Kept independent from KeepAliveForegroundService so Quran
 * playlist, TTS, and incoming-call standby watcher stay unaffected.
 */
public class ScreenCaptureForegroundService extends Service {
    public static final String ACTION_START_CAPTURE = "${APP_PACKAGE}.ACTION_START_SCREEN_CAPTURE";
    public static final String ACTION_STOP_CAPTURE = "${APP_PACKAGE}.ACTION_STOP_SCREEN_CAPTURE";
    public static final String ACTION_SET_SHARE_AUDIO = "${APP_PACKAGE}.ACTION_SET_SCREEN_SHARE_AUDIO";

    public static final String EXTRA_RESULT_CODE = "resultCode";
    public static final String EXTRA_RESULT_DATA = "resultData";
    public static final String EXTRA_MAX_DIMENSION = "maxDimension";
    public static final String EXTRA_FPS = "fps";
    public static final String EXTRA_QUALITY = "quality";
    public static final String EXTRA_SHARE_AUDIO = "shareAudio";

    private static final String CHANNEL_ID = "family_deen_screen_share";
    private static final int NOTIFICATION_ID = 41092;
    private static final int DEFAULT_MAX_DIMENSION = 960;
    private static final int DEFAULT_FPS = 12;
    private static final int DEFAULT_QUALITY = 70;
    private static final int PREFERRED_AUDIO_SAMPLE_RATE = 24000;
    private static final int FALLBACK_AUDIO_SAMPLE_RATE = 16000;
    private static final int AUDIO_CHUNK_MS = 40;
    private static final int SILENCE_SKIP_THRESHOLD_CHUNKS = 10;

    private static volatile boolean capturing = false;
    private static volatile boolean audioCapturing = false;
    private static volatile boolean shareAudioEnabled = true;
    private static volatile int currentCaptureWidth = 0;
    private static volatile int currentCaptureHeight = 0;

    private final Object captureLock = new Object();
    private final AtomicBoolean encodingFrame = new AtomicBoolean(false);
    private final AtomicLong frameSequence = new AtomicLong(0L);

    private HandlerThread captureThread = null;
    private Handler captureHandler = null;
    private MediaProjection mediaProjection = null;
    private MediaProjection.Callback projectionCallback = null;
    private VirtualDisplay virtualDisplay = null;
    private ImageReader imageReader = null;
    private AudioRecord audioRecord = null;
    private Thread audioCaptureThread = null;
    private volatile int audioSampleRate = PREFERRED_AUDIO_SAMPLE_RATE;
    private volatile boolean shareAudioRequested = true;
    private Bitmap paddedBitmap = null;
    private Bitmap croppedBitmap = null;
    private final ByteArrayOutputStream jpegBuffer = new ByteArrayOutputStream(48 * 1024);

    private int maxDimension = DEFAULT_MAX_DIMENSION;
    private long minFrameIntervalMs = 1000L / DEFAULT_FPS;
    private int jpegQuality = DEFAULT_QUALITY;
    private int densityDpi = DisplayMetrics.DENSITY_DEFAULT;
    private int captureWidth = 540;
    private int captureHeight = 960;
    private volatile long lastEncodedAtMs = 0L;
    private boolean notifiedStop = false;

    public static boolean isCapturing() {
        return capturing;
    }

    public static boolean isAudioCapturing() {
        return audioCapturing;
    }

    public static boolean isShareAudioEnabled() {
        return shareAudioEnabled;
    }

    public static void setShareAudioEnabledLive(boolean enabled) {
        shareAudioEnabled = enabled;
    }

    public static int getCurrentWidth() {
        return currentCaptureWidth;
    }

    public static int getCurrentHeight() {
        return currentCaptureHeight;
    }

    public static void requestSetShareAudio(Context context, boolean enabled) {
        shareAudioEnabled = enabled;
        if (context == null || !capturing) return;
        try {
            Intent audioIntent = new Intent(context.getApplicationContext(), ScreenCaptureForegroundService.class);
            audioIntent.setAction(ACTION_SET_SHARE_AUDIO);
            audioIntent.putExtra(EXTRA_SHARE_AUDIO, enabled);
            context.getApplicationContext().startService(audioIntent);
        } catch (Throwable ignored) {
            // volatile flag is already updated in-process
        }
    }

    public static void requestStop(Context context) {
        if (context == null) return;
        try {
            Intent stopIntent = new Intent(context.getApplicationContext(), ScreenCaptureForegroundService.class);
            stopIntent.setAction(ACTION_STOP_CAPTURE);
            context.getApplicationContext().startService(stopIntent);
        } catch (Throwable ignored) {
            try {
                context.getApplicationContext().stopService(
                    new Intent(context.getApplicationContext(), ScreenCaptureForegroundService.class)
                );
            } catch (Throwable innerIgnored) {
                // ignore
            }
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP_CAPTURE.equals(action)) {
            stopCaptureInternal("user_stopped", true);
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_SET_SHARE_AUDIO.equals(action) && intent != null) {
            boolean nextEnabled = intent.getBooleanExtra(EXTRA_SHARE_AUDIO, true);
            shareAudioEnabled = nextEnabled;
            shareAudioRequested = nextEnabled;
            synchronized (captureLock) {
                if (nextEnabled && capturing && !audioCapturing && mediaProjection != null) {
                    startInternalAudioCaptureLocked(mediaProjection);
                }
            }
            return START_NOT_STICKY;
        }

        if (!ACTION_START_CAPTURE.equals(action) || intent == null) {
            if (!capturing) {
                stopSelf();
            }
            return START_NOT_STICKY;
        }

        // Android 10+/14+ strictly requires startForeground(..., MEDIA_PROJECTION) right after
        // user grants consent and BEFORE MediaProjectionManager.getMediaProjection().
        ensureChannel();
        Notification notification = buildOngoingNotification();
        if (!startForegroundProjectionCompat(notification)) {
            NativeScreenSharePlugin.onCaptureFailed("Could not start Android screen share foreground service.");
            stopSelf();
            return START_NOT_STICKY;
        }

        int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
        Intent resultData = getParcelableIntentExtra(intent, EXTRA_RESULT_DATA);
        if (resultCode != Activity.RESULT_OK || resultData == null) {
            NativeScreenSharePlugin.onCaptureFailed("Screen share permission was not granted.");
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        int reqMax = intent.getIntExtra(EXTRA_MAX_DIMENSION, DEFAULT_MAX_DIMENSION);
        int reqFps = intent.getIntExtra(EXTRA_FPS, DEFAULT_FPS);
        int reqQuality = intent.getIntExtra(EXTRA_QUALITY, DEFAULT_QUALITY);
        boolean reqAudio = intent.getBooleanExtra(EXTRA_SHARE_AUDIO, true);

        maxDimension = Math.max(480, Math.min(1280, reqMax));
        int safeFps = Math.max(5, Math.min(20, reqFps));
        minFrameIntervalMs = Math.max(45L, 1000L / safeFps);
        jpegQuality = Math.max(40, Math.min(90, reqQuality));
        shareAudioRequested = reqAudio;
        shareAudioEnabled = reqAudio;

        startProjectionCapture(resultCode, resultData);
        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation")
    @Nullable
    private static Intent getParcelableIntentExtra(Intent source, String key) {
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                return source.getParcelableExtra(key, Intent.class);
            }
            return source.getParcelableExtra(key);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Active Screen Sharing",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Shown while your screen is being shared during a family call.");
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private Notification buildOngoingNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            41092,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, ScreenCaptureForegroundService.class);
        stopIntent.setAction(ACTION_STOP_CAPTURE);
        PendingIntent stopPi = PendingIntent.getService(
            this,
            41093,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        int smallIcon = getApplicationInfo().icon != 0
            ? getApplicationInfo().icon
            : android.R.drawable.ic_menu_share;

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(smallIcon)
            .setContentTitle("You're sharing your screen")
            .setContentText("Your screen is visible in the active call. Tap Stop to end.")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentPi)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPi)
            .build();
    }

    private boolean startForegroundProjectionCompat(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            return true;
        } catch (Throwable err) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private void stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {
            // ignore
        }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
            // ignore
        }
    }

    @SuppressWarnings("deprecation")
    private int[] computeDisplayBounds() {
        DisplayMetrics resMetrics = getResources().getDisplayMetrics();
        int rawW = resMetrics.widthPixels;
        int rawH = resMetrics.heightPixels;
        int dpi = resMetrics.densityDpi > 0 ? resMetrics.densityDpi : DisplayMetrics.DENSITY_DEFAULT;

        try {
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowMetrics metrics = wm.getMaximumWindowMetrics();
                    if (metrics != null) {
                        Rect bounds = metrics.getBounds();
                        if (bounds.width() > 0 && bounds.height() > 0) {
                            rawW = bounds.width();
                            rawH = bounds.height();
                        }
                    }
                } else {
                    DisplayMetrics dm = new DisplayMetrics();
                    wm.getDefaultDisplay().getRealMetrics(dm);
                    if (dm.widthPixels > 0 && dm.heightPixels > 0) {
                        rawW = dm.widthPixels;
                        rawH = dm.heightPixels;
                        if (dm.densityDpi > 0) {
                            dpi = dm.densityDpi;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // fallback to resources DisplayMetrics
        }

        int[] scaled = scaleToMaxEven(rawW, rawH, maxDimension);
        return new int[] { scaled[0], scaled[1], dpi };
    }

    private static int[] scaleToMaxEven(int rawW, int rawH, int maxDim) {
        int safeW = Math.max(120, rawW);
        int safeH = Math.max(120, rawH);
        int longest = Math.max(safeW, safeH);
        float scale = longest > maxDim ? ((float) maxDim / (float) longest) : 1.0f;
        int outW = Math.max(2, Math.round(safeW * scale) & ~1);
        int outH = Math.max(2, Math.round(safeH * scale) & ~1);
        return new int[] { outW, outH };
    }

    private void startProjectionCapture(int resultCode, Intent resultData) {
        // Clean any stale previous session without firing premature stop to JS
        releaseCaptureObjectsLockedOnly();

        try {
            MediaProjectionManager mpm =
                (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                throw new IllegalStateException("MediaProjectionManager unavailable");
            }

            MediaProjection projection = mpm.getMediaProjection(resultCode, resultData);
            if (projection == null) {
                throw new IllegalStateException("Could not acquire MediaProjection token");
            }

            int[] bounds = computeDisplayBounds();
            synchronized (captureLock) {
                captureWidth = bounds[0];
                captureHeight = bounds[1];
                densityDpi = bounds[2];
                notifiedStop = false;
                lastEncodedAtMs = 0L;
                frameSequence.set(0L);
                encodingFrame.set(false);

                captureThread = new HandlerThread("FdcScreenCapture");
                captureThread.start();
                captureHandler = new Handler(captureThread.getLooper());

                mediaProjection = projection;
                projectionCallback = new MediaProjection.Callback() {
                    @Override
                    public void onStop() {
                        stopCaptureInternal("system_revoked", true);
                        stopSelf();
                    }

                    // Invoked on Android 14+ (API 34+) when single-app or rotated capture resizes
                    public void onCapturedContentResize(int width, int height) {
                        if (width > 0 && height > 0 && capturing) {
                            int[] next = scaleToMaxEven(width, height, maxDimension);
                            reconfigureCaptureSurface(next[0], next[1]);
                        }
                    }
                };

                // Mandatory on Android 14+ (API 34+) BEFORE createVirtualDisplay()
                mediaProjection.registerCallback(projectionCallback, captureHandler);

                imageReader = ImageReader.newInstance(
                    captureWidth,
                    captureHeight,
                    PixelFormat.RGBA_8888,
                    2
                );
                imageReader.setOnImageAvailableListener(this::handleImageAvailable, captureHandler);

                virtualDisplay = mediaProjection.createVirtualDisplay(
                    "FamilyDeenScreenShare",
                    captureWidth,
                    captureHeight,
                    densityDpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                    imageReader.getSurface(),
                    null,
                    captureHandler
                );

                capturing = true;
                currentCaptureWidth = captureWidth;
                currentCaptureHeight = captureHeight;
                audioCapturing = false;
                if (shareAudioRequested) {
                    startInternalAudioCaptureLocked(projection);
                }
            }

            NativeScreenSharePlugin.onCaptureStarted(captureWidth, captureHeight, audioCapturing);
        } catch (Throwable err) {
            stopCaptureInternal("start_failed", false);
            String msg = err.getMessage() != null ? err.getMessage() : "Unable to start screen capture";
            NativeScreenSharePlugin.onCaptureFailed(msg);
            stopSelf();
        }
    }

    /**
     * Captures internal device / YouTube / media playback audio on Android 10+ (API 29+) using
     * AudioPlaybackCaptureConfiguration. Wrapped completely in try/catch so DRM, missing
     * RECORD_AUDIO permission, or Android < 10 devices never block video screen sharing.
     */
    private void startInternalAudioCaptureLocked(MediaProjection projection) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || projection == null) {
            audioCapturing = false;
            return;
        }
        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            audioCapturing = false;
            return;
        }

        try {
            AudioPlaybackCaptureConfiguration captureConfig =
                new AudioPlaybackCaptureConfiguration.Builder(projection)
                    .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                    .addMatchingUsage(AudioAttributes.USAGE_GAME)
                    .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                    .build();

            int[] candidateRates = new int[] {
                PREFERRED_AUDIO_SAMPLE_RATE,
                FALLBACK_AUDIO_SAMPLE_RATE
            };
            AudioRecord createdRecord = null;
            int chosenRate = PREFERRED_AUDIO_SAMPLE_RATE;

            for (int rate : candidateRates) {
                try {
                    int minBuf = AudioRecord.getMinBufferSize(
                        rate,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT
                    );
                    if (minBuf <= 0) {
                        continue;
                    }
                    int chunkBytes = (rate * 2 * AUDIO_CHUNK_MS) / 1000;
                    int bufferSize = Math.max(minBuf * 2, chunkBytes * 4);
                    AudioFormat format = new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(rate)
                        .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                        .build();
                    AudioRecord candidate = new AudioRecord.Builder()
                        .setAudioFormat(format)
                        .setBufferSizeInBytes(bufferSize)
                        .setAudioPlaybackCaptureConfig(captureConfig)
                        .build();
                    if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                        createdRecord = candidate;
                        chosenRate = rate;
                        break;
                    } else {
                        try {
                            candidate.release();
                        } catch (Throwable ignored) {
                        }
                    }
                } catch (Throwable ignored) {
                    // Try fallback sample rate cleanly
                }
            }

            if (createdRecord == null) {
                audioCapturing = false;
                return;
            }

            createdRecord.startRecording();
            audioRecord = createdRecord;
            audioSampleRate = chosenRate;
            audioCapturing = true;

            final AudioRecord activeRecord = createdRecord;
            final int activeRate = chosenRate;
            final int chunkBytes = Math.max(640, ((activeRate * 2 * AUDIO_CHUNK_MS) / 1000) & ~1);

            Thread worker = new Thread(() -> {
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
                byte[] pcmBuf = new byte[chunkBytes];
                int consecutiveSilentChunks = 0;
                while (capturing && audioCapturing && !Thread.currentThread().isInterrupted()) {
                    try {
                        int read = activeRecord.read(pcmBuf, 0, pcmBuf.length);
                        if (read <= 0) {
                            if (read < 0) {
                                break;
                            }
                            continue;
                        }
                        if (!shareAudioEnabled) {
                            consecutiveSilentChunks = SILENCE_SKIP_THRESHOLD_CHUNKS;
                            continue;
                        }
                        int evenRead = read & ~1;
                        if (evenRead <= 0) {
                            continue;
                        }
                        boolean nonSilent = false;
                        for (int i = 0; i < evenRead; i += 2) {
                            int lo = pcmBuf[i] & 0xFF;
                            int hi = pcmBuf[i + 1];
                            int sample = (hi << 8) | lo;
                            if (sample > 16 || sample < -16) {
                                nonSilent = true;
                                break;
                            }
                        }
                        if (nonSilent) {
                            consecutiveSilentChunks = 0;
                        } else {
                            consecutiveSilentChunks++;
                            if (consecutiveSilentChunks > SILENCE_SKIP_THRESHOLD_CHUNKS) {
                                continue;
                            }
                        }
                        String b64 = Base64.encodeToString(pcmBuf, 0, evenRead, Base64.NO_WRAP);
                        NativeScreenSharePlugin.onAudioChunkAvailable(b64, activeRate, 1);
                    } catch (Throwable ignored) {
                        if (!capturing || !audioCapturing) {
                            break;
                        }
                    }
                }
            }, "FdcScreenAudioCapture");
            worker.setDaemon(true);
            audioCaptureThread = worker;
            worker.start();
        } catch (Throwable ignored) {
            audioCapturing = false;
        }
    }

    private void reconfigureCaptureSurface(int nextW, int nextH) {
        synchronized (captureLock) {
            if (!capturing || virtualDisplay == null || captureHandler == null) {
                return;
            }
            if (nextW == captureWidth && nextH == captureHeight) {
                return;
            }
            try {
                ImageReader oldReader = imageReader;
                ImageReader newReader = ImageReader.newInstance(
                    nextW,
                    nextH,
                    PixelFormat.RGBA_8888,
                    2
                );
                newReader.setOnImageAvailableListener(this::handleImageAvailable, captureHandler);
                virtualDisplay.resize(nextW, nextH, densityDpi);
                virtualDisplay.setSurface(newReader.getSurface());
                imageReader = newReader;
                captureWidth = nextW;
                captureHeight = nextH;
                currentCaptureWidth = nextW;
                currentCaptureHeight = nextH;
                recycleBitmapsLocked();
                if (oldReader != null) {
                    try {
                        oldReader.setOnImageAvailableListener(null, null);
                        oldReader.close();
                    } catch (Throwable ignored) {
                        // ignore
                    }
                }
            } catch (Throwable ignored) {
                // Keep previous surface active on transient OEM resize error
            }
        }
    }

    private void handleImageAvailable(ImageReader reader) {
        Image image = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null || !capturing) {
                return;
            }

            long now = SystemClock.elapsedRealtime();
            if (now - lastEncodedAtMs < minFrameIntervalMs) {
                return;
            }
            if (!NativeScreenSharePlugin.canAcceptFrame(now)) {
                return;
            }
            if (!encodingFrame.compareAndSet(false, true)) {
                return;
            }

            try {
                Image.Plane[] planes = image.getPlanes();
                if (planes == null || planes.length == 0) {
                    return;
                }
                int imgW = image.getWidth();
                int imgH = image.getHeight();
                if (imgW <= 0 || imgH <= 0) {
                    return;
                }

                Image.Plane plane = planes[0];
                ByteBuffer buffer = plane.getBuffer();
                if (buffer == null) {
                    return;
                }
                int pixelStride = plane.getPixelStride();
                int rowStride = plane.getRowStride();
                if (pixelStride <= 0) {
                    return;
                }
                int rowPadding = rowStride - pixelStride * imgW;
                int paddedW = imgW + (rowPadding > 0 ? (rowPadding / pixelStride) : 0);

                String base64Jpeg;
                synchronized (captureLock) {
                    if (!capturing) {
                        return;
                    }
                    if (
                        paddedBitmap == null ||
                        paddedBitmap.isRecycled() ||
                        paddedBitmap.getWidth() != paddedW ||
                        paddedBitmap.getHeight() != imgH
                    ) {
                        if (paddedBitmap != null && !paddedBitmap.isRecycled()) {
                            paddedBitmap.recycle();
                        }
                        paddedBitmap = Bitmap.createBitmap(paddedW, imgH, Bitmap.Config.ARGB_8888);
                    }
                    buffer.rewind();
                    paddedBitmap.copyPixelsFromBuffer(buffer);

                    Bitmap targetBitmap = paddedBitmap;
                    if (paddedW != imgW) {
                        if (
                            croppedBitmap == null ||
                            croppedBitmap.isRecycled() ||
                            croppedBitmap.getWidth() != imgW ||
                            croppedBitmap.getHeight() != imgH
                        ) {
                            if (croppedBitmap != null && !croppedBitmap.isRecycled()) {
                                croppedBitmap.recycle();
                            }
                            croppedBitmap = Bitmap.createBitmap(imgW, imgH, Bitmap.Config.ARGB_8888);
                        }
                        Canvas canvas = new Canvas(croppedBitmap);
                        Rect src = new Rect(0, 0, imgW, imgH);
                        Rect dst = new Rect(0, 0, imgW, imgH);
                        canvas.drawBitmap(paddedBitmap, src, dst, null);
                        targetBitmap = croppedBitmap;
                    }

                    jpegBuffer.reset();
                    targetBitmap.compress(Bitmap.CompressFormat.JPEG, jpegQuality, jpegBuffer);
                    byte[] bytes = jpegBuffer.toByteArray();
                    base64Jpeg = Base64.encodeToString(bytes, Base64.NO_WRAP);
                }

                lastEncodedAtMs = now;
                long seq = frameSequence.incrementAndGet();
                NativeScreenSharePlugin.onFrameAvailable(base64Jpeg, imgW, imgH, seq, now);
            } finally {
                encodingFrame.set(false);
            }
        } catch (Throwable ignored) {
            // Skip occasional transient buffer frame on rotation or OEM redraw
        } finally {
            if (image != null) {
                try {
                    image.close();
                } catch (Throwable ignored) {
                    // ignore
                }
            }
        }
    }

    private void recycleBitmapsLocked() {
        if (croppedBitmap != null) {
            try {
                if (!croppedBitmap.isRecycled()) croppedBitmap.recycle();
            } catch (Throwable ignored) {
            }
            croppedBitmap = null;
        }
        if (paddedBitmap != null) {
            try {
                if (!paddedBitmap.isRecycled()) paddedBitmap.recycle();
            } catch (Throwable ignored) {
            }
            paddedBitmap = null;
        }
    }

    private void releaseCaptureObjectsLockedOnly() {
        MediaProjection projToStop;
        MediaProjection.Callback cbToUnregister;
        VirtualDisplay vdToRelease;
        ImageReader readerToClose;
        HandlerThread threadToQuit;
        AudioRecord recordToRelease;
        Thread audioThreadToStop;

        synchronized (captureLock) {
            capturing = false;
            audioCapturing = false;
            currentCaptureWidth = 0;
            currentCaptureHeight = 0;
            recordToRelease = audioRecord;
            audioRecord = null;
            audioThreadToStop = audioCaptureThread;
            audioCaptureThread = null;
            vdToRelease = virtualDisplay;
            virtualDisplay = null;
            readerToClose = imageReader;
            imageReader = null;
            cbToUnregister = projectionCallback;
            projectionCallback = null;
            projToStop = mediaProjection;
            mediaProjection = null;
            threadToQuit = captureThread;
            captureThread = null;
            captureHandler = null;
            recycleBitmapsLocked();
        }

        if (recordToRelease != null) {
            try {
                if (recordToRelease.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                    recordToRelease.stop();
                }
            } catch (Throwable ignored) {
            }
            try {
                recordToRelease.release();
            } catch (Throwable ignored) {
            }
        }
        if (audioThreadToStop != null) {
            try {
                audioThreadToStop.interrupt();
                audioThreadToStop.join(250L);
            } catch (Throwable ignored) {
            }
        }
        if (vdToRelease != null) {
            try {
                vdToRelease.release();
            } catch (Throwable ignored) {
            }
        }
        if (readerToClose != null) {
            try {
                readerToClose.setOnImageAvailableListener(null, null);
                readerToClose.close();
            } catch (Throwable ignored) {
            }
        }
        if (projToStop != null) {
            if (cbToUnregister != null) {
                try {
                    projToStop.unregisterCallback(cbToUnregister);
                } catch (Throwable ignored) {
                }
            }
            try {
                projToStop.stop();
            } catch (Throwable ignored) {
            }
        }
        if (threadToQuit != null) {
            try {
                threadToQuit.quitSafely();
            } catch (Throwable ignored) {
            }
        }
    }

    private void stopCaptureInternal(String reason, boolean notifyJs) {
        boolean shouldNotify = false;
        synchronized (captureLock) {
            if (notifyJs && !notifiedStop) {
                notifiedStop = true;
                shouldNotify = true;
            }
        }
        releaseCaptureObjectsLockedOnly();
        stopForegroundCompat();
        if (shouldNotify) {
            NativeScreenSharePlugin.onCaptureStopped(reason);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (!capturing) return;
        int[] bounds = computeDisplayBounds();
        reconfigureCaptureSurface(bounds[0], bounds[1]);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopCaptureInternal("task_removed", true);
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        stopCaptureInternal("service_destroyed", true);
        super.onDestroy();
    }
}
`;

const NATIVE_SCREEN_SHARE_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor bridge exposing native Android MediaProjection screen sharing to WebRTC calls.
 */
@CapacitorPlugin(name = "NativeScreenShare")
public class NativeScreenSharePlugin extends Plugin {
    private static final Object STATE_LOCK = new Object();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final long START_TIMEOUT_MS = 8500L;
    private static final long BACKPRESSURE_STALL_RESET_MS = 480L;

    private static volatile NativeScreenSharePlugin activeInstance = null;
    private static volatile String pendingStartCallbackId = null;
    private static volatile Runnable pendingTimeoutRunnable = null;
    private static volatile long lastEmittedSeq = 0L;
    private static volatile long lastAckedSeq = 0L;
    private static volatile long lastEmitAtMs = 0L;

    private int requestedMaxDimension = 960;
    private int requestedFps = 12;
    private int requestedQuality = 70;
    private boolean requestedShareAudio = true;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        Activity act = getActivity();
        if (act != null && act.isFinishing() && ScreenCaptureForegroundService.isCapturing()) {
            ScreenCaptureForegroundService.requestStop(act.getApplicationContext());
        }
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject res = new JSObject();
        res.put("supported", true);
        res.put("audioSupported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        res.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void isActive(PluginCall call) {
        JSObject res = new JSObject();
        res.put("active", ScreenCaptureForegroundService.isCapturing());
        res.put("audioActive", ScreenCaptureForegroundService.isAudioCapturing());
        res.put("shareAudioEnabled", ScreenCaptureForegroundService.isShareAudioEnabled());
        res.put("width", ScreenCaptureForegroundService.getCurrentWidth());
        res.put("height", ScreenCaptureForegroundService.getCurrentHeight());
        call.resolve(res);
    }

    @PluginMethod
    public void start(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable for screen sharing");
            return;
        }

        if (ScreenCaptureForegroundService.isCapturing()) {
            JSObject already = new JSObject();
            already.put("started", true);
            already.put("audioActive", ScreenCaptureForegroundService.isAudioCapturing());
            already.put("width", ScreenCaptureForegroundService.getCurrentWidth());
            already.put("height", ScreenCaptureForegroundService.getCurrentHeight());
            call.resolve(already);
            return;
        }

        Integer maxDim = call.getInt("maxDimension", 960);
        Integer fps = call.getInt("fps", 12);
        Integer quality = call.getInt("quality", 70);
        Boolean shareAudio = call.getBoolean("shareAudio", true);
        requestedMaxDimension = maxDim != null ? Math.max(480, Math.min(1280, maxDim)) : 960;
        requestedFps = fps != null ? Math.max(5, Math.min(20, fps)) : 12;
        requestedQuality = quality != null ? Math.max(40, Math.min(90, quality)) : 70;
        requestedShareAudio = shareAudio == null || shareAudio;

        // Clear FLAG_SECURE immediately so capturing our own app screen does not turn black
        activity.runOnUiThread(() -> {
            try {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            } catch (Throwable ignored) {
            }
        });

        try {
            MediaProjectionManager mpm =
                (MediaProjectionManager) activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                call.reject("Screen sharing is not supported on this Android device.");
                return;
            }
            Intent captureIntent = mpm.createScreenCaptureIntent();
            startActivityForResult(call, captureIntent, "handleScreenCaptureResult");
        } catch (Throwable err) {
            call.reject("Unable to launch screen share permission prompt: " + err.getMessage());
        }
    }

    @ActivityCallback
    private void handleScreenCaptureResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Screen share permission cancelled by user", "CANCELLED");
            return;
        }

        Activity activity = getActivity();
        Context ctx = activity != null ? activity.getApplicationContext() : getContext();
        if (ctx == null) {
            call.reject("Context unavailable to start screen capture service");
            return;
        }

        if (activity instanceof MainActivity) {
            try {
                ((MainActivity) activity).setKeepWebViewAliveState(true, true);
            } catch (Throwable ignored) {
            }
        }

        Bridge bridge = getBridge();
        if (bridge == null) {
            call.reject("Bridge unavailable");
            return;
        }

        clearPendingStartCall("Superseded by a newer screen share request");
        synchronized (STATE_LOCK) {
            lastEmittedSeq = 0L;
            lastAckedSeq = 0L;
            lastEmitAtMs = 0L;
            bridge.saveCall(call);
            pendingStartCallbackId = call.getCallbackId();
            Runnable timeout = () -> onCaptureFailed("Timed out waiting for Android screen capture to start.");
            pendingTimeoutRunnable = timeout;
            MAIN_HANDLER.postDelayed(timeout, START_TIMEOUT_MS);
        }

        try {
            Intent svcIntent = new Intent(ctx, ScreenCaptureForegroundService.class);
            svcIntent.setAction(ScreenCaptureForegroundService.ACTION_START_CAPTURE);
            svcIntent.putExtra(ScreenCaptureForegroundService.EXTRA_RESULT_CODE, result.getResultCode());
            svcIntent.putExtra(ScreenCaptureForegroundService.EXTRA_RESULT_DATA, result.getData());
            svcIntent.putExtra(ScreenCaptureForegroundService.EXTRA_MAX_DIMENSION, requestedMaxDimension);
            svcIntent.putExtra(ScreenCaptureForegroundService.EXTRA_FPS, requestedFps);
            svcIntent.putExtra(ScreenCaptureForegroundService.EXTRA_QUALITY, requestedQuality);
            svcIntent.putExtra(ScreenCaptureForegroundService.EXTRA_SHARE_AUDIO, requestedShareAudio);
            ContextCompat.startForegroundService(ctx, svcIntent);
        } catch (Throwable err) {
            onCaptureFailed("Failed to start screen share service: " + err.getMessage());
        }
    }

    @PluginMethod
    public void setShareAudioEnabled(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled", true);
        boolean next = enabled == null || enabled;
        requestedShareAudio = next;
        Context ctx = getContext();
        if (ctx != null) {
            ScreenCaptureForegroundService.requestSetShareAudio(ctx, next);
        } else {
            ScreenCaptureForegroundService.setShareAudioEnabledLive(next);
        }
        JSObject res = new JSObject();
        res.put("enabled", next);
        res.put("audioActive", ScreenCaptureForegroundService.isAudioCapturing());
        call.resolve(res);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        clearPendingStartCall("Screen share stopped");
        Context ctx = getContext();
        if (ctx != null) {
            ScreenCaptureForegroundService.requestStop(ctx);
        }
        JSObject res = new JSObject();
        res.put("stopped", true);
        call.resolve(res);
    }

    @PluginMethod
    public void ackFrame(PluginCall call) {
        Long seq = call.getLong("seq", 0L);
        if (seq != null && seq > lastAckedSeq) {
            lastAckedSeq = seq;
        }
        call.resolve();
    }

    public static boolean canAcceptFrame(long nowElapsedMs) {
        long pending = lastEmittedSeq - lastAckedSeq;
        if (pending <= 2L) {
            return true;
        }
        // Auto-release after brief stall so backgrounded WebView timer jitter never freezes share
        return (nowElapsedMs - lastEmitAtMs) >= BACKPRESSURE_STALL_RESET_MS;
    }

    public static void onCaptureStarted(final int width, final int height, final boolean audioActive) {
        MAIN_HANDLER.post(() -> {
            PluginCall saved = takePendingStartCall();
            if (saved != null) {
                JSObject res = new JSObject();
                res.put("started", true);
                res.put("audioActive", audioActive);
                res.put("width", width);
                res.put("height", height);
                saved.resolve(res);
            }
        });
    }

    public static void onCaptureFailed(final String message) {
        MAIN_HANDLER.post(() -> {
            PluginCall saved = takePendingStartCall();
            if (saved != null) {
                saved.reject(message != null ? message : "Unable to start screen capture");
            }
        });
    }

    public static void onFrameAvailable(
        final String base64Jpeg,
        final int width,
        final int height,
        final long seq,
        final long nowElapsedMs
    ) {
        final NativeScreenSharePlugin plugin = activeInstance;
        if (plugin == null || base64Jpeg == null || base64Jpeg.isEmpty()) {
            return;
        }
        lastEmittedSeq = seq;
        lastEmitAtMs = nowElapsedMs > 0L ? nowElapsedMs : SystemClock.elapsedRealtime();

        JSObject payload = new JSObject();
        payload.put("data", base64Jpeg);
        payload.put("width", width);
        payload.put("height", height);
        payload.put("seq", seq);
        try {
            plugin.notifyListeners("screenFrame", payload);
        } catch (Throwable ignored) {
            // ignore transient bridge detach
        }
    }

    public static void onAudioChunkAvailable(
        final String base64Pcm,
        final int sampleRate,
        final int channels
    ) {
        final NativeScreenSharePlugin plugin = activeInstance;
        if (plugin == null || base64Pcm == null || base64Pcm.isEmpty()) {
            return;
        }
        JSObject payload = new JSObject();
        payload.put("data", base64Pcm);
        payload.put("sampleRate", sampleRate);
        payload.put("channels", channels);
        try {
            plugin.notifyListeners("screenAudio", payload);
        } catch (Throwable ignored) {
            // ignore transient bridge detach
        }
    }

    public static void onCaptureStopped(final String reason) {
        MAIN_HANDLER.post(() -> {
            PluginCall saved = takePendingStartCall();
            if (saved != null) {
                saved.reject("Screen share stopped (" + (reason != null ? reason : "stopped") + ")", "CANCELLED");
            }
            NativeScreenSharePlugin plugin = activeInstance;
            if (plugin != null) {
                JSObject payload = new JSObject();
                payload.put("reason", reason != null ? reason : "stopped");
                try {
                    plugin.notifyListeners("screenShareStopped", payload);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private static PluginCall takePendingStartCall() {
        String cbId;
        Runnable timeout;
        synchronized (STATE_LOCK) {
            cbId = pendingStartCallbackId;
            pendingStartCallbackId = null;
            timeout = pendingTimeoutRunnable;
            pendingTimeoutRunnable = null;
        }
        if (timeout != null) {
            MAIN_HANDLER.removeCallbacks(timeout);
        }
        if (cbId == null) {
            return null;
        }
        NativeScreenSharePlugin plugin = activeInstance;
        if (plugin == null || plugin.getBridge() == null) {
            return null;
        }
        PluginCall saved = plugin.getBridge().getSavedCall(cbId);
        if (saved != null) {
            plugin.getBridge().releaseCall(cbId);
        }
        return saved;
    }

    private static void clearPendingStartCall(String rejectMsg) {
        PluginCall saved = takePendingStartCall();
        if (saved != null) {
            try {
                saved.reject(rejectMsg, "CANCELLED");
            } catch (Throwable ignored) {
            }
        }
    }
}
`;

const APP_UPDATER_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Zero-browser native in-app APK downloader & Package Installer trigger.
 * Downloads FamilyDeenChat.apk into app-private external cache (or internal cache fallback),
 * streams real-time progress events to WebView, verifies APK magic bytes, checks
 * REQUEST_INSTALL_PACKAGES permission, and commits via Android PackageInstaller.Session
 * inside the active Activity task (with clean ACTION_VIEW fallback).
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final String UPDATES_SUBDIR = "updates";
    private static final String APK_FILE_NAME = "FamilyDeenChat.apk";
    private static final String APK_TMP_NAME = "FamilyDeenChat.apk.tmp";
    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final String ACTION_PACKAGE_INSTALL_STATUS = "${APP_PACKAGE}.ACTION_PACKAGE_INSTALL_STATUS";
    private static final int PACKAGE_INSTALL_STATUS_REQ_CODE = 42077;
    private static final int CONNECT_TIMEOUT_MS = 20_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final int MAX_REDIRECTS = 8;
    private static final int BUFFER_SIZE = 32 * 1024;
    private static final long MIN_VALID_APK_BYTES = 512L * 1024L;
    private static final long PROGRESS_THROTTLE_MS = 110L;
    private static final long STALE_APK_AGE_MS = 24L * 60L * 60L * 1000L;

    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean DOWNLOADING = new AtomicBoolean(false);
    private static final AtomicBoolean CANCEL_REQUESTED = new AtomicBoolean(false);

    private static volatile AppUpdaterPlugin activeInstance = null;
    private static volatile HttpURLConnection activeConnection = null;
    private static volatile String lastDownloadedApkPath = null;
    private static volatile int activeInstallSessionId = -1;
    private volatile BroadcastReceiver installStatusReceiver = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        final Context ctx = getContext() != null ? getContext().getApplicationContext() : null;
        if (ctx != null) {
            ensureInstallStatusReceiver(ctx);
            EXECUTOR.execute(() -> cleanupStaleFiles(ctx, STALE_APK_AGE_MS));
        }
    }

    @Override
    protected void handleOnDestroy() {
        BroadcastReceiver receiver = this.installStatusReceiver;
        this.installStatusReceiver = null;
        if (receiver != null) {
            Context ctx = getContext() != null ? getContext().getApplicationContext() : null;
            if (ctx != null) {
                try {
                    ctx.unregisterReceiver(receiver);
                } catch (Throwable ignored) {
                }
            }
        }
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    private static boolean isAllowedDownloadHost(URL url) {
        if (url == null) return false;
        String protocol = url.getProtocol();
        if (!"https".equalsIgnoreCase(protocol)) return false;
        if (url.getUserInfo() != null && !url.getUserInfo().isEmpty()) return false;
        String host = url.getHost();
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.US).trim();
        return "github.com".equals(lower)
            || "api.github.com".equals(lower)
            || lower.endsWith(".githubusercontent.com");
    }

    private static File resolveUpdatesDir(Context ctx) {
        File base = ctx.getExternalCacheDir();
        if (base == null || (!base.exists() && !base.mkdirs())) {
            base = ctx.getCacheDir();
        }
        File dir = new File(base, UPDATES_SUBDIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static File resolveFinalApkFile(Context ctx) {
        if (lastDownloadedApkPath != null) {
            File f = new File(lastDownloadedApkPath);
            if (f.exists() && f.isFile() && isValidApkFile(f)) {
                return f;
            }
        }
        File dir = resolveUpdatesDir(ctx);
        File f = new File(dir, APK_FILE_NAME);
        if (f.exists() && f.isFile() && isValidApkFile(f)) {
            lastDownloadedApkPath = f.getAbsolutePath();
            return f;
        }
        // Also check internal cache fallback in case external cache state changed
        File internalDir = new File(ctx.getCacheDir(), UPDATES_SUBDIR);
        File internalFile = new File(internalDir, APK_FILE_NAME);
        if (internalFile.exists() && internalFile.isFile() && isValidApkFile(internalFile)) {
            lastDownloadedApkPath = internalFile.getAbsolutePath();
            return internalFile;
        }
        return null;
    }

    private static boolean isValidApkFile(File file) {
        if (file == null || !file.exists() || !file.isFile()) return false;
        if (file.length() < MIN_VALID_APK_BYTES) return false;
        try (FileInputStream fis = new FileInputStream(file)) {
            int b0 = fis.read();
            int b1 = fis.read();
            return b0 == 0x50 && b1 == 0x4B; // ZIP/APK magic header "PK"
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void cleanupStaleFiles(Context ctx, long maxAgeMs) {
        if (DOWNLOADING.get()) return;
        long now = System.currentTimeMillis();
        File[] roots = new File[] { ctx.getExternalCacheDir(), ctx.getCacheDir() };
        for (File root : roots) {
            if (root == null) continue;
            File dir = new File(root, UPDATES_SUBDIR);
            if (!dir.exists() || !dir.isDirectory()) continue;
            File[] children = dir.listFiles();
            if (children == null) continue;
            for (File child : children) {
                if (child == null || !child.isFile()) continue;
                boolean isTmp = child.getName().endsWith(".tmp");
                boolean isExpired = maxAgeMs <= 0L || (now - child.lastModified() > maxAgeMs);
                if (isTmp || isExpired) {
                    //noinspection ResultOfMethodCallIgnored
                    child.delete();
                }
            }
        }
    }

    private static boolean canInstallPackagesCompat(Context ctx) {
        if (ctx == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                return ctx.getPackageManager().canRequestPackageInstalls();
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void emitProgress(
        final String status,
        final int progress,
        final long downloadedBytes,
        final long totalBytes,
        final String message
    ) {
        final AppUpdaterPlugin plugin = activeInstance;
        if (plugin == null) return;
        JSObject payload = new JSObject();
        payload.put("status", status);
        payload.put("progress", Math.max(0, Math.min(100, progress)));
        payload.put("downloadedBytes", Math.max(0L, downloadedBytes));
        payload.put("totalBytes", Math.max(0L, totalBytes));
        if (message != null && !message.isEmpty()) {
            payload.put("message", message);
        }
        try {
            plugin.notifyListeners("updateProgress", payload);
        } catch (Throwable ignored) {
            // ignore transient bridge detach
        }
    }

    private synchronized void ensureInstallStatusReceiver(final Context appCtx) {
        if (appCtx == null || this.installStatusReceiver != null) {
            return;
        }
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null || !ACTION_PACKAGE_INSTALL_STATUS.equals(intent.getAction())) {
                    return;
                }
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                String statusMsg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);

                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    final Intent confirmIntent;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        confirmIntent = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
                    } else {
                        @SuppressWarnings("deprecation")
                        Intent legacyConfirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                        confirmIntent = legacyConfirm;
                    }
                    if (confirmIntent == null) {
                        activeInstallSessionId = -1;
                        emitProgress("error", 100, 0L, 0L, "Installer confirmation screen could not be opened.");
                        return;
                    }
                    MAIN_HANDLER.post(() -> {
                        AppUpdaterPlugin plugin = activeInstance;
                        Activity act = plugin != null ? plugin.getActivity() : null;
                        clearActivityLockScreenForInstaller(act);
                        try {
                            if (act != null && !act.isFinishing() && !act.isDestroyed()) {
                                // Keep confirmation & fingerprint/PIN prompt bound to the foreground Activity task
                                confirmIntent.setFlags(
                                    confirmIntent.getFlags()
                                        & ~(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                                );
                                act.startActivity(confirmIntent);
                            } else {
                                confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                appCtx.startActivity(confirmIntent);
                            }
                        } catch (Throwable launchErr) {
                            activeInstallSessionId = -1;
                            emitProgress("error", 100, 0L, 0L, "Could not launch system install prompt.");
                        }
                    });
                    return;
                }

                activeInstallSessionId = -1;
                if (status == PackageInstaller.STATUS_SUCCESS) {
                    emitProgress("installing", 100, 0L, 0L, "Update installed.");
                } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                    emitProgress(
                        "install_cancelled",
                        100,
                        0L,
                        0L,
                        statusMsg != null && !statusMsg.trim().isEmpty()
                            ? statusMsg.trim()
                            : "Install prompt cancelled or dismissed."
                    );
                } else {
                    String errMsg;
                    if (status == PackageInstaller.STATUS_FAILURE_BLOCKED) {
                        errMsg = "Install blocked by Play Protect or Restricted Settings. Follow the Android 14/15/16 steps below.";
                    } else if (status == PackageInstaller.STATUS_FAILURE_STORAGE) {
                        errMsg = "Not enough free phone storage to install update.";
                    } else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
                        errMsg = "Signature or version conflict with installed app.";
                    } else if (status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE) {
                        errMsg = "This APK is not compatible with this device.";
                    } else if (status == PackageInstaller.STATUS_FAILURE_INVALID) {
                        errMsg = "Downloaded APK file could not be verified. Please retry.";
                    } else {
                        errMsg = (statusMsg != null && !statusMsg.trim().isEmpty())
                            ? statusMsg.trim()
                            : "Android package installer failed to complete.";
                    }
                    emitProgress("error", 100, 0L, 0L, errMsg);
                }
            }
        };

        try {
            IntentFilter filter = new IntentFilter(ACTION_PACKAGE_INSTALL_STATUS);
            if (Build.VERSION.SDK_INT >= 33) {
                appCtx.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                appCtx.registerReceiver(receiver, filter);
            }
            this.installStatusReceiver = receiver;
        } catch (Throwable ignored) {
        }
    }

    private static void clearActivityLockScreenForInstaller(Activity activity) {
        if (activity instanceof MainActivity) {
            try {
                MainActivity main = (MainActivity) activity;
                if (!main.isLockScreenShowActive()) {
                    main.applyLockScreenFlags(false);
                }
            } catch (Throwable ignored) {
            }
        }
    }

    private static void abandonStaleInstallerSessions(PackageInstaller packageInstaller) {
        if (packageInstaller == null) return;
        int prevId = activeInstallSessionId;
        activeInstallSessionId = -1;
        if (prevId > 0) {
            try {
                packageInstaller.abandonSession(prevId);
            } catch (Throwable ignored) {
            }
        }
        try {
            List<PackageInstaller.SessionInfo> mySessions = packageInstaller.getMySessions();
            if (mySessions != null) {
                for (PackageInstaller.SessionInfo info : mySessions) {
                    if (info != null && !info.isActive()) {
                        try {
                            packageInstaller.abandonSession(info.getSessionId());
                        } catch (Throwable ignored) {
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static boolean launchViaPackageInstallerSession(Context appCtx, File apkFile) {
        if (appCtx == null || apkFile == null || !apkFile.exists()) {
            return false;
        }
        AppUpdaterPlugin plugin = activeInstance;
        if (plugin != null) {
            plugin.ensureInstallStatusReceiver(appCtx);
        }

        PackageInstaller packageInstaller = appCtx.getPackageManager().getPackageInstaller();
        if (packageInstaller == null) {
            return false;
        }
        abandonStaleInstallerSessions(packageInstaller);

        PackageInstaller.Session session = null;
        boolean committed = false;
        try {
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL
            );
            params.setAppPackageName(appCtx.getPackageName());
            params.setSize(apkFile.length());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            }

            int sessionId = packageInstaller.createSession(params);
            activeInstallSessionId = sessionId;
            session = packageInstaller.openSession(sessionId);

            try (
                FileInputStream in = new FileInputStream(apkFile);
                OutputStream out = session.openWrite("FamilyDeenChat.apk", 0, apkFile.length())
            ) {
                byte[] buf = new byte[BUFFER_SIZE];
                int len;
                while ((len = in.read(buf)) != -1) {
                    out.write(buf, 0, len);
                }
                session.fsync(out);
            }

            Intent callbackIntent = new Intent(ACTION_PACKAGE_INSTALL_STATUS);
            callbackIntent.setPackage(appCtx.getPackageName());
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                piFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent statusPi = PendingIntent.getBroadcast(
                appCtx,
                PACKAGE_INSTALL_STATUS_REQ_CODE,
                callbackIntent,
                piFlags
            );
            session.commit(statusPi.getIntentSender());
            committed = true;
            return true;
        } catch (Throwable sessionErr) {
            activeInstallSessionId = -1;
            return false;
        } finally {
            if (session != null) {
                if (!committed) {
                    try {
                        session.abandon();
                    } catch (Throwable ignored) {
                    }
                }
                try {
                    session.close();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private static boolean launchLegacyViewInstaller(Context appCtx, Activity activity, File apkFile) {
        if (appCtx == null || apkFile == null || !apkFile.exists()) {
            return false;
        }
        String authority = appCtx.getPackageName() + ".fileprovider";
        Uri apkUri = FileProvider.getUriForFile(appCtx, authority, apkFile);
        boolean hasActiveActivity = activity != null && !activity.isFinishing() && !activity.isDestroyed();

        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
        viewIntent.setDataAndType(apkUri, APK_MIME_TYPE);
        viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (!hasActiveActivity) {
            viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }

        try {
            if (hasActiveActivity) {
                activity.startActivity(viewIntent);
            } else {
                appCtx.startActivity(viewIntent);
            }
            return true;
        } catch (Throwable primaryErr) {
            try {
                @SuppressWarnings("deprecation")
                Intent legacyIntent = new Intent(Intent.ACTION_INSTALL_PACKAGE);
                legacyIntent.setData(apkUri);
                legacyIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (!hasActiveActivity) {
                    legacyIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                }
                if (hasActiveActivity) {
                    activity.startActivity(legacyIntent);
                } else {
                    appCtx.startActivity(legacyIntent);
                }
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }
    }

    private static boolean launchNativeInstaller(Context appCtx, Activity activity, File apkFile) {
        if (appCtx == null || apkFile == null || !apkFile.exists()) {
            return false;
        }
        MAIN_HANDLER.post(() -> clearActivityLockScreenForInstaller(activity));

        if (launchViaPackageInstallerSession(appCtx, apkFile)) {
            return true;
        }

        final AtomicBoolean fallbackOk = new AtomicBoolean(false);
        final Object lock = new Object();
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return launchLegacyViewInstaller(appCtx, activity, apkFile);
        }
        MAIN_HANDLER.post(() -> {
            synchronized (lock) {
                fallbackOk.set(launchLegacyViewInstaller(appCtx, activity, apkFile));
                lock.notifyAll();
            }
        });
        synchronized (lock) {
            try {
                lock.wait(1500L);
            } catch (InterruptedException ignored) {
            }
        }
        return fallbackOk.get();
    }

    private static HttpURLConnection openFollowingAllowedRedirects(String initialUrl) throws IOException {
        URL currentUrl = new URL(initialUrl);
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (CANCEL_REQUESTED.get()) {
                throw new IOException("CANCELLED");
            }
            if (!isAllowedDownloadHost(currentUrl)) {
                throw new IOException("Untrusted update host blocked");
            }

            HttpURLConnection conn = (HttpURLConnection) currentUrl.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
            conn.setRequestProperty("User-Agent", "FamilyDeenChat-AndroidUpdater/1.0");
            activeConnection = conn;

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                activeConnection = null;
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("Empty redirect location");
                }
                currentUrl = new URL(currentUrl, location.trim());
                continue;
            }

            if (code < 200 || code >= 300) {
                conn.disconnect();
                activeConnection = null;
                throw new IOException("Server returned HTTP " + code);
            }
            return conn;
        }
        throw new IOException("Too many redirects while fetching update");
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject res = new JSObject();
        res.put("supported", true);
        res.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        res.put("allowed", canInstallPackagesCompat(ctx));
        call.resolve(res);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        Activity activity = getActivity();
        boolean hasActiveActivity = activity != null && !activity.isFinishing() && !activity.isDestroyed();
        Context ctx = hasActiveActivity ? activity : getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                if (!hasActiveActivity) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                }
                ctx.startActivity(intent);
            }
            JSObject res = new JSObject();
            res.put("opened", true);
            call.resolve(res);
        } catch (Throwable err) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + ctx.getPackageName()));
                if (!hasActiveActivity) {
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                }
                ctx.startActivity(fallback);
                JSObject res = new JSObject();
                res.put("opened", true);
                call.resolve(res);
            } catch (Throwable innerErr) {
                JSObject res = new JSObject();
                res.put("opened", false);
                call.resolve(res);
            }
        }
    }

    @PluginMethod
    public void openAppDetailsSettings(PluginCall call) {
        Activity activity = getActivity();
        boolean hasActiveActivity = activity != null && !activity.isFinishing() && !activity.isDestroyed();
        Context ctx = hasActiveActivity ? activity : getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            if (!hasActiveActivity) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            }
            ctx.startActivity(intent);
            JSObject res = new JSObject();
            res.put("opened", true);
            call.resolve(res);
        } catch (Throwable err) {
            JSObject res = new JSObject();
            res.put("opened", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        Context ctx = getContext() != null ? getContext().getApplicationContext() : null;
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }

        File apkFile = resolveFinalApkFile(ctx);
        if (apkFile == null) {
            JSObject res = new JSObject();
            res.put("launched", false);
            res.put("needsPermission", false);
            res.put("missingFile", true);
            res.put("error", "Downloaded update file not found. Please download again.");
            call.resolve(res);
            return;
        }

        if (!canInstallPackagesCompat(ctx)) {
            JSObject res = new JSObject();
            res.put("launched", false);
            res.put("needsPermission", true);
            call.resolve(res);
            return;
        }

        final Activity activity = getActivity();
        final File targetFile = apkFile;
        EXECUTOR.execute(() -> {
            boolean launched = launchNativeInstaller(ctx, activity, targetFile);
            MAIN_HANDLER.post(() -> {
                JSObject res = new JSObject();
                res.put("launched", launched);
                res.put("needsPermission", false);
                if (!launched) {
                    res.put("error", "Could not open Android package installer.");
                }
                call.resolve(res);
            });
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        CANCEL_REQUESTED.set(true);
        HttpURLConnection conn = activeConnection;
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Throwable ignored) {
            }
        }
        JSObject res = new JSObject();
        res.put("cancelled", true);
        call.resolve(res);
    }

    @PluginMethod
    public void cleanupCachedApk(PluginCall call) {
        Context ctx = getContext() != null ? getContext().getApplicationContext() : null;
        if (ctx != null && !DOWNLOADING.get()) {
            lastDownloadedApkPath = null;
            EXECUTOR.execute(() -> cleanupStaleFiles(ctx, 0L));
        }
        JSObject res = new JSObject();
        res.put("cleaned", true);
        call.resolve(res);
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final String rawUrl = call.getString("url", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Update download URL is missing.");
            return;
        }
        final String safeUrl = rawUrl.trim();
        try {
            URL parsed = new URL(safeUrl);
            if (!isAllowedDownloadHost(parsed)) {
                call.reject("Update URL is not from an allowed source.");
                return;
            }
        } catch (Throwable err) {
            call.reject("Invalid update URL.");
            return;
        }

        Long expectedObj = call.getLong("expectedBytes", 0L);
        final long expectedBytes = expectedObj != null && expectedObj > 0L ? expectedObj : 0L;

        final Context appCtx = getContext() != null ? getContext().getApplicationContext() : null;
        if (appCtx == null) {
            call.reject("Application context unavailable.");
            return;
        }

        if (!DOWNLOADING.compareAndSet(false, true)) {
            JSObject busy = new JSObject();
            busy.put("started", true);
            busy.put("alreadyRunning", true);
            call.resolve(busy);
            return;
        }

        CANCEL_REQUESTED.set(false);
        JSObject ack = new JSObject();
        ack.put("started", true);
        call.resolve(ack);

        EXECUTOR.execute(() -> runDownloadJob(appCtx, safeUrl, expectedBytes));
    }

    private static void runDownloadJob(Context appCtx, String downloadUrl, long expectedBytes) {
        File updatesDir = resolveUpdatesDir(appCtx);
        File tmpFile = new File(updatesDir, APK_TMP_NAME);
        File finalFile = new File(updatesDir, APK_FILE_NAME);
        HttpURLConnection conn = null;

        try {
            if (tmpFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmpFile.delete();
            }
            emitProgress("downloading", 0, 0L, expectedBytes, "Connecting...");

            conn = openFollowingAllowedRedirects(downloadUrl);
            long contentLength = conn.getContentLengthLong();
            long totalBytes = contentLength > 0L ? contentLength : expectedBytes;

            long downloaded = 0L;
            int lastPercent = -1;
            long lastEmitAt = 0L;
            byte[] buffer = new byte[BUFFER_SIZE];

            try (
                InputStream rawIn = conn.getInputStream();
                BufferedInputStream in = new BufferedInputStream(rawIn, BUFFER_SIZE);
                FileOutputStream out = new FileOutputStream(tmpFile)
            ) {
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (CANCEL_REQUESTED.get()) {
                        throw new IOException("CANCELLED");
                    }
                    out.write(buffer, 0, read);
                    downloaded += read;

                    long now = SystemClock.elapsedRealtime();
                    int pct = totalBytes > 0L
                        ? (int) Math.min(99L, (downloaded * 100L) / totalBytes)
                        : 0;
                    if (pct != lastPercent && (now - lastEmitAt >= PROGRESS_THROTTLE_MS || pct == 99)
                        || (now - lastEmitAt >= 260L)) {
                        lastPercent = pct;
                        lastEmitAt = now;
                        emitProgress("downloading", pct, downloaded, totalBytes, null);
                    }
                }
                out.flush();
            }

            if (CANCEL_REQUESTED.get()) {
                throw new IOException("CANCELLED");
            }

            long finalTotal = totalBytes > 0L ? Math.max(totalBytes, downloaded) : downloaded;
            emitProgress("verifying", 100, downloaded, finalTotal, "Verifying update...");

            if (!isValidApkFile(tmpFile)) {
                throw new IOException("Downloaded package was incomplete or corrupted.");
            }

            if (finalFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                finalFile.delete();
            }
            if (!tmpFile.renameTo(finalFile)) {
                throw new IOException("Could not prepare update package in app cache.");
            }
            lastDownloadedApkPath = finalFile.getAbsolutePath();

            if (!canInstallPackagesCompat(appCtx)) {
                emitProgress(
                    "permission_required",
                    100,
                    downloaded,
                    finalTotal,
                    "Allow app installs permission to finish updating."
                );
                return;
            }

            emitProgress("installing", 100, downloaded, finalTotal, "Installing...");
            final File apkReady = finalFile;
            final long doneBytes = downloaded;
            final long doneTotal = finalTotal;
            AppUpdaterPlugin plugin = activeInstance;
            Activity act = plugin != null ? plugin.getActivity() : null;
            boolean launched = launchNativeInstaller(appCtx, act, apkReady);
            if (!launched) {
                emitProgress(
                    "error",
                    100,
                    doneBytes,
                    doneTotal,
                    "Could not open Android package installer."
                );
            }
        } catch (Throwable err) {
            if (tmpFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmpFile.delete();
            }
            if (CANCEL_REQUESTED.get() || "CANCELLED".equals(err.getMessage())) {
                emitProgress("cancelled", 0, 0L, 0L, "Update cancelled.");
            } else {
                emitProgress(
                    "error",
                    0,
                    0L,
                    0L,
                    "Unable to download update. Please check your internet and try again."
                );
            }
        } finally {
            activeConnection = null;
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {
                }
            }
            DOWNLOADING.set(false);
        }
    }
}
`;

const DEVICE_HARDWARE_INFO_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Build;
import android.provider.Settings;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Privacy-safe Android 10-15 hardware fingerprint & network operator reader.
 * Uses only Settings.Secure.ANDROID_ID, android.os.Build fields, and
 * non-privileged TelephonyManager operator display names.
 * Never invokes restricted TelephonyManager identifiers or Build serial APIs.
 */
@CapacitorPlugin(name = "DeviceHardwareInfo")
public class DeviceHardwareInfoPlugin extends Plugin {

    private static String safeTrim(String value) {
        if (value == null) return "";
        String trimmed = value.trim();
        if (trimmed.isEmpty() || "unknown".equalsIgnoreCase(trimmed)) {
            return "";
        }
        return trimmed;
    }

    private static String formatBrandLabel(String rawBrand, String rawManufacturer) {
        String source = safeTrim(rawBrand);
        if (source.isEmpty()) {
            source = safeTrim(rawManufacturer);
        }
        if (source.isEmpty()) {
            return "";
        }
        String lower = source.toLowerCase(Locale.US);
        if ("oneplus".equals(lower)) return "OnePlus";
        if ("iqoo".equals(lower)) return "iQOO";
        if ("realme".equals(lower)) return "Realme";
        if ("xiaomi".equals(lower)) return "Xiaomi";
        if ("redmi".equals(lower)) return "Redmi";
        if ("poco".equals(lower)) return "POCO";
        if ("samsung".equals(lower)) return "Samsung";
        if ("vivo".equals(lower)) return "Vivo";
        if ("oppo".equals(lower)) return "OPPO";
        if ("motorola".equals(lower) || "moto".equals(lower)) return "Motorola";
        if ("nothing".equals(lower)) return "Nothing";
        if ("google".equals(lower)) return "Google";
        if ("infinix".equals(lower)) return "Infinix";
        if ("tecno".equals(lower)) return "TECNO";
        if ("itel".equals(lower)) return "Itel";
        if ("lava".equals(lower)) return "Lava";
        if ("nokia".equals(lower) || "hmd global".equals(lower)) return "Nokia";
        if ("honor".equals(lower)) return "HONOR";
        if ("huawei".equals(lower)) return "Huawei";
        if ("asus".equals(lower)) return "ASUS";
        if ("lenovo".equals(lower)) return "Lenovo";
        if ("sony".equals(lower)) return "Sony";
        if ("lg".equals(lower) || "lge".equals(lower)) return "LG";
        if (source.length() <= 3 && source.equals(source.toUpperCase(Locale.US))) {
            return source;
        }
        return source.substring(0, 1).toUpperCase(Locale.US) + source.substring(1).toLowerCase(Locale.US);
    }

    @SuppressLint("HardwareIds")
    @PluginMethod
    public void getHardwareInfo(PluginCall call) {
        JSObject result = new JSObject();
        Context ctx = getContext();

        String androidId = "";
        if (ctx != null) {
            try {
                String rawId = Settings.Secure.getString(
                    ctx.getContentResolver(),
                    Settings.Secure.ANDROID_ID
                );
                androidId = safeTrim(rawId);
                // Ignore known legacy emulator sentinel value
                if ("9774d56d682e549c".equalsIgnoreCase(androidId)) {
                    androidId = "";
                }
            } catch (Throwable ignored) {
                androidId = "";
            }
        }

        String rawBrand = safeTrim(Build.BRAND);
        String rawManufacturer = safeTrim(Build.MANUFACTURER);
        String brand = formatBrandLabel(rawBrand, rawManufacturer);
        String manufacturer = formatBrandLabel(rawManufacturer, rawBrand);
        String model = safeTrim(Build.MODEL);
        String deviceCode = safeTrim(Build.DEVICE);
        String androidRelease = safeTrim(Build.VERSION.RELEASE);
        int sdkInt = Build.VERSION.SDK_INT;
        String securityPatch = "";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                securityPatch = safeTrim(Build.VERSION.SECURITY_PATCH);
            } catch (Throwable ignored) {
                securityPatch = "";
            }
        }

        List<String> simCarriers = resolveSimCarriers(ctx);
        String networkOperator = "";
        if (!simCarriers.isEmpty()) {
            StringBuilder joined = new StringBuilder();
            for (int i = 0; i < simCarriers.size(); i++) {
                if (i > 0) {
                    joined.append(" \\u2022 ");
                }
                joined.append(simCarriers.get(i));
            }
            networkOperator = joined.toString();
        }

        JSArray carriersArray = new JSArray();
        for (String c : simCarriers) {
            carriersArray.put(c);
        }

        result.put("androidId", androidId);
        result.put("brand", brand);
        result.put("manufacturer", manufacturer);
        result.put("model", model);
        result.put("deviceCode", deviceCode);
        result.put("androidRelease", androidRelease);
        result.put("androidSdkInt", sdkInt);
        result.put("securityPatch", securityPatch);
        result.put("networkOperator", networkOperator);
        result.put("simCarriers", carriersArray);
        result.put("simCount", simCarriers.size());
        call.resolve(result);
    }

    private static void addCleanCarrier(Map<String, String> unique, CharSequence rawSeq) {
        if (rawSeq == null || unique.size() >= 3) return;
        String label = safeTrim(rawSeq.toString());
        if (label.isEmpty()) return;
        if (label.matches("^[0-9\\\\s-]+$")) return;
        String lower = label.toLowerCase(Locale.US);
        if (
            "no service".equals(lower) ||
            "emergency calls only".equals(lower) ||
            "searching for service".equals(lower) ||
            "null".equals(lower) ||
            "none".equals(lower) ||
            lower.matches("^(sim|card|slot)\\\\s*[0-9]+$")
        ) {
            return;
        }
        String key = lower.replaceAll("[^a-z0-9]", "");
        if (key.isEmpty()) return;
        if (!unique.containsKey(key)) {
            unique.put(key, label);
        }
    }

    private static List<String> resolveSimCarriers(Context ctx) {
        Map<String, String> unique = new LinkedHashMap<>();
        if (ctx == null) {
            return new ArrayList<>();
        }

        TelephonyManager tm = null;
        try {
            tm = (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
        } catch (Throwable ignored) {
            tm = null;
        }

        // Source 1: SubscriptionManager active dual-SIM list (when permission is available)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
            try {
                SubscriptionManager sm = (SubscriptionManager) ctx.getSystemService(
                    Context.TELEPHONY_SUBSCRIPTION_SERVICE
                );
                if (sm != null) {
                    try {
                        List<SubscriptionInfo> infos = sm.getActiveSubscriptionInfoList();
                        if (infos != null) {
                            for (SubscriptionInfo info : infos) {
                                if (info == null) continue;
                                CharSequence carrier = info.getCarrierName();
                                CharSequence display = info.getDisplayName();
                                int before = unique.size();
                                addCleanCarrier(unique, carrier);
                                if (unique.size() == before) {
                                    addCleanCarrier(unique, display);
                                }
                            }
                        }
                    } catch (SecurityException ignored) {
                        // READ_PHONE_STATE not granted on Android 10+; fall through to non-privileged sources
                    }
                }
            } catch (Throwable ignored) {
                // Ignore OEM subscription manager quirks
            }
        }

        // Source 2: Non-privileged per-default-subscription TelephonyManager queries (captures voice SIM + data SIM)
        if (tm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                int[] subIds = new int[] {
                    SubscriptionManager.getDefaultVoiceSubscriptionId(),
                    SubscriptionManager.getDefaultDataSubscriptionId(),
                    SubscriptionManager.getDefaultSmsSubscriptionId()
                };
                for (int subId : subIds) {
                    if (subId == SubscriptionManager.INVALID_SUBSCRIPTION_ID) continue;
                    try {
                        TelephonyManager subTm = tm.createForSubscriptionId(subId);
                        if (subTm != null) {
                            addCleanCarrier(unique, subTm.getNetworkOperatorName());
                            addCleanCarrier(unique, subTm.getSimOperatorName());
                        }
                    } catch (Throwable ignored) {
                    }
                }
            } catch (Throwable ignored) {
            }
        }

        // Source 3: Primary TelephonyManager fallback
        if (tm != null) {
            try {
                addCleanCarrier(unique, tm.getNetworkOperatorName());
                addCleanCarrier(unique, tm.getSimOperatorName());
                if (unique.isEmpty()) {
                    String rawFallback = safeTrim(tm.getNetworkOperatorName());
                    if (!rawFallback.isEmpty()) {
                        unique.put(rawFallback.toLowerCase(Locale.US), rawFallback);
                    }
                }
            } catch (Throwable ignored) {
            }
        }

        return new ArrayList<>(unique.values());
    }
}
`;

const PDF_DOWNLOAD_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@CapacitorPlugin(name = "PdfDownload")
public class PdfDownloadPlugin extends Plugin {

    private static final String MIME_PDF = "application/pdf";
    private static final String MIME_OCTET = "application/octet-stream";
    private static final String APP_SUBFOLDER = "FamilyDeenChat";
    private static final String CACHE_PDF_SUBDIR = "shared_pdfs";
    private static final String CACHE_FILES_SUBDIR = "shared_downloads";
    private static final String DEFAULT_PDF_NAME = "FamilyDeenArchive.pdf";
    private static final String DEFAULT_GENERIC_BASE = "family-deen-file";
    private static final int MAX_BASE64_CHARS = 70 * 1024 * 1024;
    private static final int MAX_FILE_BYTES = 50 * 1024 * 1024;
    private static final int MAX_CACHED_PDFS = 3;
    private static final int MAX_CACHED_FILES = 6;
    private static final int MAX_BASE_NAME_LEN = 80;

    private static final Set<String> BLOCKED_EXTENSIONS = new HashSet<String>(Arrays.asList(
        "apk", "apks", "aab", "xapk", "dex", "so", "sh", "bash", "bat", "cmd",
        "exe", "msi", "jar", "js", "mjs", "cjs", "html", "htm", "xhtml",
        "svg", "svgz", "xml", "php", "py", "rb", "pl", "ps1", "vbs"
    ));

    private static final Map<String, String> EXT_TO_MIME = new HashMap<String, String>();
    private static final Map<String, String> MIME_TO_EXT = new HashMap<String, String>();

    static {
        EXT_TO_MIME.put("jpg", "image/jpeg");
        EXT_TO_MIME.put("jpeg", "image/jpeg");
        EXT_TO_MIME.put("png", "image/png");
        EXT_TO_MIME.put("webp", "image/webp");
        EXT_TO_MIME.put("gif", "image/gif");
        EXT_TO_MIME.put("pdf", MIME_PDF);
        EXT_TO_MIME.put("webm", "audio/webm");
        EXT_TO_MIME.put("ogg", "audio/ogg");
        EXT_TO_MIME.put("opus", "audio/ogg");
        EXT_TO_MIME.put("m4a", "audio/mp4");
        EXT_TO_MIME.put("mp3", "audio/mpeg");
        EXT_TO_MIME.put("wav", "audio/wav");
        EXT_TO_MIME.put("aac", "audio/aac");
        EXT_TO_MIME.put("mp4", "video/mp4");
        EXT_TO_MIME.put("mov", "video/quicktime");
        EXT_TO_MIME.put("txt", "text/plain");
        EXT_TO_MIME.put("csv", "text/csv");
        EXT_TO_MIME.put("json", "application/json");
        EXT_TO_MIME.put("fdcbackup", MIME_OCTET);
        EXT_TO_MIME.put("doc", "application/msword");
        EXT_TO_MIME.put("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        EXT_TO_MIME.put("xls", "application/vnd.ms-excel");
        EXT_TO_MIME.put("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        EXT_TO_MIME.put("ppt", "application/vnd.ms-powerpoint");
        EXT_TO_MIME.put("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
        EXT_TO_MIME.put("zip", "application/zip");

        MIME_TO_EXT.put("image/jpeg", "jpg");
        MIME_TO_EXT.put("image/jpg", "jpg");
        MIME_TO_EXT.put("image/png", "png");
        MIME_TO_EXT.put("image/webp", "webp");
        MIME_TO_EXT.put("image/gif", "gif");
        MIME_TO_EXT.put(MIME_PDF, "pdf");
        MIME_TO_EXT.put("audio/webm", "webm");
        MIME_TO_EXT.put("audio/ogg", "ogg");
        MIME_TO_EXT.put("audio/opus", "ogg");
        MIME_TO_EXT.put("audio/mp4", "m4a");
        MIME_TO_EXT.put("audio/x-m4a", "m4a");
        MIME_TO_EXT.put("audio/mpeg", "mp3");
        MIME_TO_EXT.put("audio/wav", "wav");
        MIME_TO_EXT.put("audio/aac", "aac");
        MIME_TO_EXT.put("video/mp4", "mp4");
        MIME_TO_EXT.put("video/webm", "webm");
        MIME_TO_EXT.put("video/quicktime", "mov");
        MIME_TO_EXT.put("text/plain", "txt");
        MIME_TO_EXT.put("text/csv", "csv");
        MIME_TO_EXT.put("application/json", "json");
        MIME_TO_EXT.put("application/zip", "zip");
    }

    private static final class ResolvedFileMeta {
        final String safeFileName;
        final String extension;
        final String mimeType;
        final String category;

        ResolvedFileMeta(String safeFileName, String extension, String mimeType, String category) {
            this.safeFileName = safeFileName;
            this.extension = extension;
            this.mimeType = mimeType;
            this.category = category;
        }
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private static String normalizeBaseMime(String rawMime) {
        if (rawMime == null) {
            return "";
        }
        String trimmed = rawMime.trim().toLowerCase(Locale.US);
        int semi = trimmed.indexOf(';');
        if (semi >= 0) {
            trimmed = trimmed.substring(0, semi).trim();
        }
        return trimmed;
    }

    private static String sanitizeRawSegment(String raw) {
        if (raw == null) {
            return "";
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        int lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\\\'));
        String segment = lastSlash >= 0 ? trimmed.substring(lastSlash + 1) : trimmed;
        segment = segment.replaceAll("[^A-Za-z0-9._-]", "_");
        while (segment.contains("..")) {
            segment = segment.replace("..", ".");
        }
        while (segment.contains("__")) {
            segment = segment.replace("__", "_");
        }
        while (segment.startsWith(".") || segment.startsWith("_") || segment.startsWith("-")) {
            segment = segment.substring(1);
        }
        return segment;
    }

    private static String sanitizePdfFileName(String raw) {
        String segment = sanitizeRawSegment(raw);
        if (segment.isEmpty()) {
            return DEFAULT_PDF_NAME;
        }
        String lower = segment.toLowerCase(Locale.US);
        String base = lower.endsWith(".pdf")
            ? segment.substring(0, segment.length() - 4)
            : segment;
        while (base.endsWith(".") || base.endsWith("_")) {
            base = base.substring(0, base.length() - 1);
        }
        if (base.isEmpty()) {
            return DEFAULT_PDF_NAME;
        }
        if (base.length() > MAX_BASE_NAME_LEN) {
            base = base.substring(0, MAX_BASE_NAME_LEN);
        }
        return base + ".pdf";
    }

    private static ResolvedFileMeta resolveGenericFileMeta(
        String rawName,
        String rawMime,
        String rawCategory
    ) {
        String segment = sanitizeRawSegment(rawName);
        String base = segment;
        String ext = "";
        int dotIdx = segment.lastIndexOf('.');
        if (dotIdx > 0 && dotIdx < segment.length() - 1) {
            base = segment.substring(0, dotIdx);
            ext = segment.substring(dotIdx + 1).toLowerCase(Locale.US);
        }
        while (base.endsWith(".") || base.endsWith("_") || base.endsWith("-")) {
            base = base.substring(0, base.length() - 1);
        }
        if (base.isEmpty()) {
            base = DEFAULT_GENERIC_BASE;
        }
        if (base.length() > MAX_BASE_NAME_LEN) {
            base = base.substring(0, MAX_BASE_NAME_LEN);
        }

        if (!ext.isEmpty() && BLOCKED_EXTENSIONS.contains(ext)) {
            return null;
        }

        String normMime = normalizeBaseMime(rawMime);
        String normCat = rawCategory != null ? rawCategory.trim().toLowerCase(Locale.US) : "";

        if (ext.isEmpty() || !EXT_TO_MIME.containsKey(ext)) {
            String mappedExt = MIME_TO_EXT.get(normMime);
            if (mappedExt != null) {
                ext = mappedExt;
            } else if ("photo".equals(normCat)) {
                ext = "jpg";
            } else if ("pdf".equals(normCat)) {
                ext = "pdf";
            } else if ("audio".equals(normCat)) {
                ext = "webm";
            } else if ("video".equals(normCat)) {
                ext = "mp4";
            } else if (ext.isEmpty()) {
                ext = "bin";
            }
        }

        if (BLOCKED_EXTENSIONS.contains(ext)) {
            return null;
        }

        String safeMime = EXT_TO_MIME.get(ext);
        if ("webm".equals(ext) && ("video".equals(normCat) || normMime.startsWith("video/"))) {
            safeMime = "video/webm";
        }
        if (safeMime == null) {
            safeMime = MIME_OCTET;
        }

        String category;
        if (safeMime.startsWith("image/")) {
            category = "photo";
        } else if (MIME_PDF.equals(safeMime)) {
            category = "pdf";
        } else if (safeMime.startsWith("video/")) {
            category = "video";
        } else if (safeMime.startsWith("audio/")) {
            category = "audio";
        } else {
            category = "document";
        }

        return new ResolvedFileMeta(base + "." + ext, ext, safeMime, category);
    }

    private static boolean hasValidPdfHeader(byte[] data) {
        return data != null
            && data.length >= 5
            && data[0] == 0x25
            && data[1] == 0x50
            && data[2] == 0x44
            && data[3] == 0x46
            && data[4] == 0x2D;
    }

    private static boolean hasValidImageHeader(byte[] data) {
        if (data == null || data.length < 4) {
            return false;
        }
        // JPEG: FF D8 FF
        if ((data[0] & 0xFF) == 0xFF && (data[1] & 0xFF) == 0xD8 && (data[2] & 0xFF) == 0xFF) {
            return true;
        }
        // PNG: 89 50 4E 47
        if ((data[0] & 0xFF) == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47) {
            return true;
        }
        // GIF: GIF8
        if (data[0] == 0x47 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x38) {
            return true;
        }
        // WebP: RIFF....WEBP
        if (data.length >= 12
            && data[0] == 0x52 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x46
            && data[8] == 0x57 && data[9] == 0x45 && data[10] == 0x42 && data[11] == 0x50) {
            return true;
        }
        return false;
    }

    private static String stripBase64Prefix(String input) {
        String s = input.trim();
        if (s.regionMatches(true, 0, "data:", 0, 5)) {
            int commaIdx = s.indexOf(',');
            if (commaIdx > 0 && commaIdx < 128) {
                return s.substring(commaIdx + 1);
            }
        }
        return s;
    }

    private static boolean isInsideDirectory(File dir, File candidate) throws IOException {
        String dirPath = dir.getCanonicalPath();
        String filePath = candidate.getCanonicalPath();
        String prefix = dirPath.endsWith(File.separator) ? dirPath : (dirPath + File.separator);
        return filePath.startsWith(prefix);
    }

    private static File pickUniqueFile(File dir, String safeFileName) throws IOException {
        File direct = new File(dir, safeFileName);
        if (!isInsideDirectory(dir, direct)) {
            throw new IOException("Invalid target path.");
        }
        if (!direct.exists()) {
            return direct;
        }
        int dotIdx = safeFileName.lastIndexOf('.');
        String base = dotIdx > 0 ? safeFileName.substring(0, dotIdx) : safeFileName;
        String extSuffix = dotIdx > 0 ? safeFileName.substring(dotIdx) : "";
        for (int i = 1; i <= 99; i++) {
            File alt = new File(dir, base + "_" + i + extSuffix);
            if (!isInsideDirectory(dir, alt)) {
                throw new IOException("Invalid target path.");
            }
            if (!alt.exists()) {
                return alt;
            }
        }
        File fallback = new File(dir, base + "_" + System.currentTimeMillis() + extSuffix);
        if (!isInsideDirectory(dir, fallback)) {
            throw new IOException("Invalid target path.");
        }
        return fallback;
    }

    private static String queryDisplayName(ContentResolver resolver, Uri uri, String fallbackName) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(
                uri,
                new String[] { OpenableColumns.DISPLAY_NAME },
                null,
                null,
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Throwable ignored) {
                }
            }
        }
        return fallbackName;
    }

    private static File writeShareableCacheCopy(
        Context appCtx,
        String subdir,
        String safeName,
        byte[] fileBytes,
        int maxFiles
    ) {
        try {
            File cacheDir = new File(appCtx.getCacheDir(), subdir);
            if (!cacheDir.exists() && !cacheDir.mkdirs()) {
                return null;
            }
            File target = new File(cacheDir, safeName);
            if (!isInsideDirectory(cacheDir, target)) {
                return null;
            }
            FileOutputStream fos = new FileOutputStream(target, false);
            try {
                fos.write(fileBytes);
                fos.flush();
            } finally {
                try {
                    fos.close();
                } catch (Throwable ignored) {
                }
            }
            pruneOldCachedFiles(cacheDir, target, maxFiles);
            return target;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void pruneOldCachedFiles(File cacheDir, File keepFile, int maxFiles) {
        try {
            File[] files = cacheDir.listFiles();
            if (files == null || files.length <= maxFiles) {
                return;
            }
            Arrays.sort(files, new Comparator<File>() {
                @Override
                public int compare(File a, File b) {
                    return Long.compare(a.lastModified(), b.lastModified());
                }
            });
            String keepCanonical = keepFile.getCanonicalPath();
            int remaining = files.length;
            for (File f : files) {
                if (remaining <= maxFiles) {
                    break;
                }
                if (f != null && f.isFile() && !f.getCanonicalPath().equals(keepCanonical)) {
                    if (f.delete()) {
                        remaining--;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static String chooserTitleForMime(String mimeType, boolean isShare) {
        if (isShare) {
            if (mimeType.startsWith("image/")) return "Share Photo";
            if (MIME_PDF.equals(mimeType)) return "Share PDF";
            if (mimeType.startsWith("audio/")) return "Share Voice Note";
            if (mimeType.startsWith("video/")) return "Share Video";
            return "Share File";
        }
        if (mimeType.startsWith("image/")) return "Open Photo";
        if (MIME_PDF.equals(mimeType)) return "Open PDF";
        if (mimeType.startsWith("audio/")) return "Play Audio";
        if (mimeType.startsWith("video/")) return "Open Video";
        return "Open File";
    }

    private String launchFileIntent(
        Context appCtx,
        File file,
        String displayName,
        String mimeType,
        String requestedMode
    ) {
        String safeMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType : MIME_OCTET;
        String authority = appCtx.getPackageName() + ".fileprovider";
        Uri contentUri = FileProvider.getUriForFile(appCtx, authority, file);
        boolean preferShare = "share".equalsIgnoreCase(requestedMode);

        if (!preferShare) {
            try {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                viewIntent.setDataAndType(contentUri, safeMime);
                viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                viewIntent.setClipData(ClipData.newRawUri(displayName, contentUri));
                Intent chooser = Intent.createChooser(
                    viewIntent,
                    chooserTitleForMime(safeMime, false)
                );
                chooser.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
                chooser.setClipData(ClipData.newRawUri(displayName, contentUri));
                appCtx.startActivity(chooser);
                return "view";
            } catch (ActivityNotFoundException ignored) {
                // Fall back to Android share sheet when no viewer app is installed.
            }
        }

        Intent shareIntent = new Intent(Intent.ACTION_SEND);
        shareIntent.setType(safeMime);
        shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
        shareIntent.putExtra(Intent.EXTRA_SUBJECT, displayName);
        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        shareIntent.setClipData(ClipData.newRawUri(displayName, contentUri));
        Intent chooser = Intent.createChooser(
            shareIntent,
            chooserTitleForMime(safeMime, true)
        );
        chooser.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION
        );
        chooser.setClipData(ClipData.newRawUri(displayName, contentUri));
        appCtx.startActivity(chooser);
        return "share";
    }

    private static final class PublicSaveOutcome {
        final String displayName;
        final boolean savedToPublic;
        final String folderLabel;
        final String contentUri;

        PublicSaveOutcome(
            String displayName,
            boolean savedToPublic,
            String folderLabel,
            String contentUri
        ) {
            this.displayName = displayName;
            this.savedToPublic = savedToPublic;
            this.folderLabel = folderLabel;
            this.contentUri = contentUri;
        }
    }

    private static PublicSaveOutcome writeBytesToPublicFolder(
        Context appCtx,
        String safeFileName,
        String safeMime,
        boolean isPhoto,
        byte[] bytes
    ) throws IOException {
        String baseEnvDir = isPhoto
            ? Environment.DIRECTORY_PICTURES
            : Environment.DIRECTORY_DOWNLOADS;
        String relPath = baseEnvDir + "/" + APP_SUBFOLDER;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = appCtx.getContentResolver();
            Uri collection = isPhoto
                ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeFileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, safeMime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relPath);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri itemUri = null;
            try {
                itemUri = resolver.insert(collection, values);
                if (itemUri == null) {
                    throw new IOException("Unable to create MediaStore entry.");
                }
                OutputStream out = resolver.openOutputStream(itemUri, "w");
                if (out == null) {
                    throw new IOException("Unable to open MediaStore output stream.");
                }
                try {
                    out.write(bytes);
                    out.flush();
                } finally {
                    try {
                        out.close();
                    } catch (Throwable ignored) {
                    }
                }
                String actualName = queryDisplayName(resolver, itemUri, safeFileName);
                ContentValues doneValues = new ContentValues();
                doneValues.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, doneValues, null, null);
                String folderLabel = isPhoto
                    ? "Pictures/FamilyDeenChat"
                    : "Downloads/FamilyDeenChat";
                return new PublicSaveOutcome(actualName, true, folderLabel, itemUri.toString());
            } catch (Throwable err) {
                if (itemUri != null) {
                    try {
                        resolver.delete(itemUri, null, null);
                    } catch (Throwable ignored) {
                    }
                }
                throw new IOException("Could not write file to public storage.");
            }
        }

        try {
            @SuppressWarnings("deprecation")
            File publicBase = Environment.getExternalStoragePublicDirectory(baseEnvDir);
            if (publicBase != null) {
                File appDir = new File(publicBase, APP_SUBFOLDER);
                if (appDir.exists() || appDir.mkdirs()) {
                    File target = pickUniqueFile(appDir, safeFileName);
                    FileOutputStream fos = new FileOutputStream(target, false);
                    try {
                        fos.write(bytes);
                        fos.flush();
                    } finally {
                        try {
                            fos.close();
                        } catch (Throwable ignored) {
                        }
                    }
                    try {
                        MediaScannerConnection.scanFile(
                            appCtx,
                            new String[] { target.getAbsolutePath() },
                            new String[] { safeMime },
                            null
                        );
                    } catch (Throwable ignored) {
                    }
                    String folderLabel = isPhoto
                        ? "Pictures/FamilyDeenChat"
                        : "Downloads/FamilyDeenChat";
                    return new PublicSaveOutcome(
                        target.getName(),
                        true,
                        folderLabel,
                        target.toURI().toString()
                    );
                }
            }
        } catch (SecurityException | IOException ignored) {
            // Fall through to app-scoped external storage on legacy Android if permission denied.
        }

        File appBase = appCtx.getExternalFilesDir(baseEnvDir);
        if (appBase == null) {
            throw new IOException("Storage is unavailable.");
        }
        File fallbackDir = new File(appBase, APP_SUBFOLDER);
        if (!fallbackDir.exists() && !fallbackDir.mkdirs()) {
            throw new IOException("Could not initialize app storage directory.");
        }
        File fallbackTarget = pickUniqueFile(fallbackDir, safeFileName);
        FileOutputStream fos = new FileOutputStream(fallbackTarget, false);
        try {
            fos.write(bytes);
            fos.flush();
        } finally {
            try {
                fos.close();
            } catch (Throwable ignored) {
            }
        }
        return new PublicSaveOutcome(
            fallbackTarget.getName(),
            false,
            "App Storage",
            fallbackTarget.toURI().toString()
        );
    }

    @PluginMethod
    public void saveFileToPublicStorage(final PluginCall call) {
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Android context unavailable.");
            return;
        }
        final Context appCtx = ctx.getApplicationContext();
        final String rawBase64 = call.getString("base64Data");
        if (rawBase64 == null || rawBase64.trim().isEmpty()) {
            call.reject("Missing file data.");
            return;
        }
        if (rawBase64.length() > MAX_BASE64_CHARS) {
            call.reject("File exceeds the maximum allowed size.");
            return;
        }
        final ResolvedFileMeta meta = resolveGenericFileMeta(
            call.getString("fileName"),
            call.getString("mimeType"),
            call.getString("category")
        );
        if (meta == null) {
            call.reject("Unsupported file type for download.");
            return;
        }
        final boolean showToast = call.getBoolean("showToast", false);

        Thread worker = new Thread(new Runnable() {
            @Override
            public void run() {
                byte[] fileBytes;
                try {
                    String payload = stripBase64Prefix(rawBase64);
                    fileBytes = Base64.decode(payload, Base64.DEFAULT);
                } catch (IllegalArgumentException e) {
                    call.reject("Invalid base64 file payload.");
                    return;
                } catch (OutOfMemoryError e) {
                    call.reject("Not enough memory to decode this file.");
                    return;
                }

                if (fileBytes == null || fileBytes.length == 0) {
                    call.reject("Decoded file payload is empty.");
                    return;
                }
                if (fileBytes.length > MAX_FILE_BYTES) {
                    call.reject("File exceeds the 50 MB save limit.");
                    return;
                }
                if ("pdf".equals(meta.category) && !hasValidPdfHeader(fileBytes)) {
                    call.reject("Invalid PDF file format.");
                    return;
                }
                if ("photo".equals(meta.category) && !hasValidImageHeader(fileBytes)) {
                    call.reject("Invalid image file format.");
                    return;
                }

                final boolean isPhoto = "photo".equals(meta.category);
                final PublicSaveOutcome outcome;
                try {
                    outcome = writeBytesToPublicFolder(
                        appCtx,
                        meta.safeFileName,
                        meta.mimeType,
                        isPhoto,
                        fileBytes
                    );
                } catch (IOException err) {
                    call.reject("Could not save file to device storage.");
                    return;
                }

                final File cacheFile = writeShareableCacheCopy(
                    appCtx,
                    CACHE_FILES_SUBDIR,
                    meta.safeFileName,
                    fileBytes,
                    MAX_CACHED_FILES
                );
                final boolean canOpen = cacheFile != null && cacheFile.isFile() && cacheFile.length() > 0;

                if (showToast) {
                    mainHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            String msg;
                            if (outcome.savedToPublic && isPhoto) {
                                msg = "Saved to Gallery: " + outcome.displayName;
                            } else if (outcome.savedToPublic) {
                                msg = "Saved to Downloads: " + outcome.displayName;
                            } else {
                                msg = "Saved: " + outcome.displayName;
                            }
                            Toast.makeText(appCtx, msg, Toast.LENGTH_SHORT).show();
                        }
                    });
                }

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("fileName", outcome.displayName);
                result.put("cacheFileName", canOpen ? cacheFile.getName() : "");
                result.put("mimeType", meta.mimeType);
                result.put("category", meta.category);
                result.put("folderLabel", outcome.folderLabel);
                result.put("location", outcome.folderLabel + "/" + outcome.displayName);
                result.put("savedToPublic", outcome.savedToPublic);
                result.put("bytesWritten", fileBytes.length);
                result.put("canOpen", canOpen);
                result.put("contentUri", outcome.contentUri);
                call.resolve(result);
            }
        }, "fdc-file-save");
        worker.setDaemon(true);
        worker.start();
    }

    @PluginMethod
    public void openSavedFile(final PluginCall call) {
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Android context unavailable.");
            return;
        }
        final Context appCtx = ctx.getApplicationContext();
        final String rawName = call.getString("fileName");
        if (rawName == null || rawName.trim().isEmpty()) {
            call.reject("Missing saved file name.");
            return;
        }
        final ResolvedFileMeta meta = resolveGenericFileMeta(
            rawName,
            call.getString("mimeType"),
            call.getString("category")
        );
        if (meta == null) {
            call.reject("Unsupported file type.");
            return;
        }
        final String rawDisplay = call.getString("displayName");
        final String displaySegment = sanitizeRawSegment(rawDisplay);
        final String displayName = !displaySegment.isEmpty() ? displaySegment : meta.safeFileName;
        final String mode = call.getString("mode", "view");

        try {
            File target = null;
            File filesDir = new File(appCtx.getCacheDir(), CACHE_FILES_SUBDIR);
            File primary = new File(filesDir, meta.safeFileName);
            if (isInsideDirectory(filesDir, primary) && primary.isFile() && primary.length() > 0) {
                target = primary;
            } else {
                File pdfDir = new File(appCtx.getCacheDir(), CACHE_PDF_SUBDIR);
                File secondary = new File(pdfDir, meta.safeFileName);
                if (isInsideDirectory(pdfDir, secondary) && secondary.isFile() && secondary.length() > 0) {
                    target = secondary;
                }
            }
            if (target == null) {
                call.reject("Saved file copy is no longer cached. Please download again.");
                return;
            }
            final File finalTarget = target;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        String modeUsed = launchFileIntent(
                            appCtx,
                            finalTarget,
                            displayName,
                            meta.mimeType,
                            mode
                        );
                        JSObject result = new JSObject();
                        result.put("opened", true);
                        result.put("modeUsed", modeUsed);
                        call.resolve(result);
                    } catch (Throwable err) {
                        call.reject("No viewer or share app is available on this device.");
                    }
                }
            });
        } catch (IOException err) {
            call.reject("Invalid file path.");
        }
    }

    @PluginMethod
    public void savePdfToDownloads(final PluginCall call) {
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Android context unavailable.");
            return;
        }
        final Context appCtx = ctx.getApplicationContext();
        final String rawBase64 = call.getString("base64Data");
        if (rawBase64 == null || rawBase64.trim().isEmpty()) {
            call.reject("Missing PDF data.");
            return;
        }
        if (rawBase64.length() > MAX_BASE64_CHARS) {
            call.reject("PDF file exceeds the maximum allowed size.");
            return;
        }
        final String safeFileName = sanitizePdfFileName(call.getString("fileName"));
        final boolean showToast = call.getBoolean("showToast", true);
        final boolean openAfterSave = call.getBoolean("openAfterSave", false);
        final String openMode = call.getString("openMode", "view");

        Thread worker = new Thread(new Runnable() {
            @Override
            public void run() {
                byte[] pdfBytes;
                try {
                    String payload = stripBase64Prefix(rawBase64);
                    pdfBytes = Base64.decode(payload, Base64.DEFAULT);
                } catch (IllegalArgumentException e) {
                    call.reject("Invalid base64 PDF payload.");
                    return;
                } catch (OutOfMemoryError e) {
                    call.reject("Not enough memory to decode this PDF.");
                    return;
                }

                if (pdfBytes == null || pdfBytes.length == 0) {
                    call.reject("Decoded PDF payload is empty.");
                    return;
                }
                if (pdfBytes.length > MAX_FILE_BYTES) {
                    call.reject("PDF exceeds the 50 MB save limit.");
                    return;
                }
                if (!hasValidPdfHeader(pdfBytes)) {
                    call.reject("Invalid PDF file format.");
                    return;
                }

                final PublicSaveOutcome outcome;
                try {
                    outcome = writeBytesToPublicFolder(
                        appCtx,
                        safeFileName,
                        MIME_PDF,
                        false,
                        pdfBytes
                    );
                } catch (IOException err) {
                    call.reject("Could not save PDF to Downloads.");
                    return;
                }

                final File cacheFile = writeShareableCacheCopy(
                    appCtx,
                    CACHE_PDF_SUBDIR,
                    safeFileName,
                    pdfBytes,
                    MAX_CACHED_PDFS
                );
                final boolean canOpen = cacheFile != null && cacheFile.isFile() && cacheFile.length() > 0;

                if (showToast || (openAfterSave && canOpen)) {
                    mainHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            if (showToast) {
                                String msg = outcome.savedToPublic
                                    ? ("Saved to Downloads: " + outcome.displayName)
                                    : ("Saved PDF: " + outcome.displayName);
                                Toast.makeText(appCtx, msg, Toast.LENGTH_LONG).show();
                            }
                            if (openAfterSave && canOpen) {
                                try {
                                    launchFileIntent(
                                        appCtx,
                                        cacheFile,
                                        outcome.displayName,
                                        MIME_PDF,
                                        openMode
                                    );
                                } catch (Throwable ignored) {
                                }
                            }
                        }
                    });
                }

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("fileName", outcome.displayName);
                result.put("cacheFileName", canOpen ? cacheFile.getName() : "");
                result.put("folderLabel", outcome.folderLabel);
                result.put("savedToPublicDownloads", outcome.savedToPublic);
                result.put("bytesWritten", pdfBytes.length);
                result.put("canOpen", canOpen);
                result.put("contentUri", outcome.contentUri);
                call.resolve(result);
            }
        }, "fdc-pdf-save");
        worker.setDaemon(true);
        worker.start();
    }

    @PluginMethod
    public void openSavedPdf(final PluginCall call) {
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Android context unavailable.");
            return;
        }
        final Context appCtx = ctx.getApplicationContext();
        final String rawName = call.getString("fileName");
        if (rawName == null || rawName.trim().isEmpty()) {
            call.reject("Missing PDF file name.");
            return;
        }
        final String safeName = sanitizePdfFileName(rawName);
        final String rawDisplay = call.getString("displayName");
        final String displayName = (rawDisplay != null && !rawDisplay.trim().isEmpty())
            ? sanitizePdfFileName(rawDisplay)
            : safeName;
        final String mode = call.getString("mode", "view");

        try {
            File target = null;
            File pdfDir = new File(appCtx.getCacheDir(), CACHE_PDF_SUBDIR);
            File primary = new File(pdfDir, safeName);
            if (isInsideDirectory(pdfDir, primary) && primary.isFile() && primary.length() > 0) {
                target = primary;
            } else {
                File filesDir = new File(appCtx.getCacheDir(), CACHE_FILES_SUBDIR);
                File secondary = new File(filesDir, safeName);
                if (isInsideDirectory(filesDir, secondary) && secondary.isFile() && secondary.length() > 0) {
                    target = secondary;
                }
            }
            if (target == null) {
                call.reject("Saved PDF copy is no longer cached. Tap Re-Download PDF first.");
                return;
            }
            final File finalTarget = target;
            mainHandler.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        String modeUsed = launchFileIntent(
                            appCtx,
                            finalTarget,
                            displayName,
                            MIME_PDF,
                            mode
                        );
                        JSObject result = new JSObject();
                        result.put("opened", true);
                        result.put("modeUsed", modeUsed);
                        call.resolve(result);
                    } catch (Throwable err) {
                        call.reject("No PDF viewer or share target available on this device.");
                    }
                }
            });
        } catch (IOException err) {
            call.reject("Invalid PDF file path.");
        }
    }
}
`;

const PHONE_NUMBER_HINT_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.app.Activity;
import android.app.PendingIntent;
import android.accounts.AccountManager;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.GetPhoneNumberHintIntentRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.OnFailureListener;
import com.google.android.gms.tasks.OnSuccessListener;

@CapacitorPlugin(name = "PhoneNumberHint")
public class PhoneNumberHintPlugin extends Plugin {

    private static final String REGISTRY_KEY = "fdc_phone_number_hint_picker";
    private static final String EMAIL_REGISTRY_KEY = "fdc_google_email_account_picker";
    private ActivityResultLauncher<IntentSenderRequest> hintLauncher = null;
    private ActivityResultLauncher<Intent> emailLauncher = null;
    private PluginCall pendingHintCall = null;
    private PluginCall pendingEmailCall = null;

    private static String sanitizeHintPhone(String raw) {
        if (raw == null) {
            return "";
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < trimmed.length(); i++) {
            char ch = trimmed.charAt(i);
            if (ch == '+' && sb.length() == 0) {
                sb.append(ch);
            } else if (ch >= '0' && ch <= '9') {
                sb.append(ch);
            }
            if (sb.length() >= 20) {
                break;
            }
        }
        String cleaned = sb.toString();
        if (cleaned.startsWith("00") && cleaned.length() > 6) {
            cleaned = "+" + cleaned.substring(2);
        }
        int digitCount = cleaned.startsWith("+") ? cleaned.length() - 1 : cleaned.length();
        if (digitCount < 4) {
            return "";
        }
        return cleaned;
    }

    private void ensureLauncherRegistered(final AppCompatActivity activity) {
        if (hintLauncher != null || activity == null) {
            return;
        }
        hintLauncher = activity.getActivityResultRegistry().register(
            REGISTRY_KEY,
            new ActivityResultContracts.StartIntentSenderForResult(),
            new ActivityResultCallback<ActivityResult>() {
                @Override
                public void onActivityResult(ActivityResult result) {
                    handleHintActivityResult(result);
                }
            }
        );
    }

    private void resolvePending(boolean available, boolean cancelled, String phoneNumber, String reason) {
        PluginCall call = pendingHintCall;
        pendingHintCall = null;
        if (call == null) {
            return;
        }
        JSObject out = new JSObject();
        out.put("available", available);
        out.put("cancelled", cancelled);
        out.put("phoneNumber", phoneNumber != null ? phoneNumber : "");
        if (reason != null && !reason.isEmpty()) {
            out.put("reason", reason);
        }
        call.resolve(out);
    }

    private void handleHintActivityResult(ActivityResult result) {
        Activity activity = getActivity();
        if (result == null || result.getResultCode() != Activity.RESULT_OK) {
            resolvePending(true, true, "", "dismissed");
            return;
        }
        Intent data = result.getData();
        if (data == null || activity == null) {
            resolvePending(true, true, "", "empty");
            return;
        }
        try {
            String rawPhone = Identity.getSignInClient(activity).getPhoneNumberFromIntent(data);
            String cleaned = sanitizeHintPhone(rawPhone);
            if (cleaned.isEmpty()) {
                resolvePending(true, true, "", "invalid");
            } else {
                resolvePending(true, false, cleaned, "");
            }
        } catch (ApiException e) {
            resolvePending(true, true, "", "api_error");
        } catch (Throwable err) {
            resolvePending(false, true, "", "unavailable");
        }
    }

    private static String sanitizeHintEmail(String raw) {
        if (raw == null) {
            return "";
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty() || trimmed.length() > 254) {
            return "";
        }
        int atIndex = trimmed.indexOf('@');
        if (atIndex <= 0 || atIndex >= trimmed.length() - 3) {
            return "";
        }
        if (trimmed.indexOf('@', atIndex + 1) >= 0) {
            return "";
        }
        int dotAfterAt = trimmed.indexOf('.', atIndex + 1);
        if (dotAfterAt <= atIndex + 1 || dotAfterAt >= trimmed.length() - 1) {
            return "";
        }
        for (int i = 0; i < trimmed.length(); i++) {
            char ch = trimmed.charAt(i);
            if (ch <= 32 || ch >= 127) {
                return "";
            }
        }
        return trimmed;
    }

    private void ensureEmailLauncherRegistered(final AppCompatActivity activity) {
        if (emailLauncher != null || activity == null) {
            return;
        }
        emailLauncher = activity.getActivityResultRegistry().register(
            EMAIL_REGISTRY_KEY,
            new ActivityResultContracts.StartActivityForResult(),
            new ActivityResultCallback<ActivityResult>() {
                @Override
                public void onActivityResult(ActivityResult result) {
                    handleEmailActivityResult(result);
                }
            }
        );
    }

    private void resolvePendingEmail(boolean available, boolean cancelled, String email, String reason) {
        PluginCall call = pendingEmailCall;
        pendingEmailCall = null;
        if (call == null) {
            return;
        }
        JSObject out = new JSObject();
        out.put("available", available);
        out.put("cancelled", cancelled);
        out.put("email", email != null ? email : "");
        if (reason != null && !reason.isEmpty()) {
            out.put("reason", reason);
        }
        call.resolve(out);
    }

    private void handleEmailActivityResult(ActivityResult result) {
        if (result == null || result.getResultCode() != Activity.RESULT_OK) {
            resolvePendingEmail(true, true, "", "dismissed");
            return;
        }
        Intent data = result.getData();
        if (data == null) {
            resolvePendingEmail(true, true, "", "empty");
            return;
        }
        try {
            String rawEmail = data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
            String cleaned = sanitizeHintEmail(rawEmail);
            if (cleaned.isEmpty()) {
                resolvePendingEmail(true, true, "", "invalid");
            } else {
                resolvePendingEmail(true, false, cleaned, "");
            }
        } catch (Throwable err) {
            resolvePendingEmail(false, true, "", "unavailable");
        }
    }

    @Override
    protected void handleOnDestroy() {
        resolvePending(false, true, "", "destroyed");
        resolvePendingEmail(false, true, "", "destroyed");
        if (hintLauncher != null) {
            try {
                hintLauncher.unregister();
            } catch (Throwable ignored) {
            }
            hintLauncher = null;
        }
        if (emailLauncher != null) {
            try {
                emailLauncher.unregister();
            } catch (Throwable ignored) {
            }
            emailLauncher = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void requestHint(final PluginCall call) {
        final AppCompatActivity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            JSObject out = new JSObject();
            out.put("available", false);
            out.put("cancelled", false);
            out.put("phoneNumber", "");
            out.put("reason", "no_activity");
            call.resolve(out);
            return;
        }

        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (pendingHintCall != null) {
                    JSObject busy = new JSObject();
                    busy.put("available", true);
                    busy.put("cancelled", true);
                    busy.put("phoneNumber", "");
                    busy.put("reason", "busy");
                    call.resolve(busy);
                    return;
                }

                try {
                    ensureLauncherRegistered(activity);
                } catch (Throwable err) {
                    JSObject out = new JSObject();
                    out.put("available", false);
                    out.put("cancelled", false);
                    out.put("phoneNumber", "");
                    out.put("reason", "launcher_error");
                    call.resolve(out);
                    return;
                }

                if (hintLauncher == null) {
                    JSObject out = new JSObject();
                    out.put("available", false);
                    out.put("cancelled", false);
                    out.put("phoneNumber", "");
                    out.put("reason", "no_launcher");
                    call.resolve(out);
                    return;
                }

                pendingHintCall = call;
                try {
                    GetPhoneNumberHintIntentRequest request =
                        GetPhoneNumberHintIntentRequest.builder().build();
                    Identity.getSignInClient(activity)
                        .getPhoneNumberHintIntent(request)
                        .addOnSuccessListener(activity, new OnSuccessListener<PendingIntent>() {
                            @Override
                            public void onSuccess(PendingIntent pendingIntent) {
                                if (pendingIntent == null || hintLauncher == null) {
                                    resolvePending(false, false, "", "no_intent");
                                    return;
                                }
                                try {
                                    IntentSenderRequest senderRequest =
                                        new IntentSenderRequest.Builder(
                                            pendingIntent.getIntentSender()
                                        ).build();
                                    hintLauncher.launch(senderRequest);
                                } catch (Throwable launchErr) {
                                    resolvePending(false, false, "", "launch_failed");
                                }
                            }
                        })
                        .addOnFailureListener(activity, new OnFailureListener() {
                            @Override
                            public void onFailure(Exception e) {
                                resolvePending(false, false, "", "no_hint_available");
                            }
                        });
                } catch (Throwable err) {
                    resolvePending(false, false, "", "play_services_unavailable");
                }
            }
        });
    }

    @PluginMethod
    public void requestEmailHint(final PluginCall call) {
        final AppCompatActivity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            JSObject out = new JSObject();
            out.put("available", false);
            out.put("cancelled", false);
            out.put("email", "");
            out.put("reason", "no_activity");
            call.resolve(out);
            return;
        }

        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (pendingEmailCall != null) {
                    JSObject busy = new JSObject();
                    busy.put("available", true);
                    busy.put("cancelled", true);
                    busy.put("email", "");
                    busy.put("reason", "busy");
                    call.resolve(busy);
                    return;
                }

                try {
                    ensureEmailLauncherRegistered(activity);
                } catch (Throwable err) {
                    JSObject out = new JSObject();
                    out.put("available", false);
                    out.put("cancelled", false);
                    out.put("email", "");
                    out.put("reason", "launcher_error");
                    call.resolve(out);
                    return;
                }

                if (emailLauncher == null) {
                    JSObject out = new JSObject();
                    out.put("available", false);
                    out.put("cancelled", false);
                    out.put("email", "");
                    out.put("reason", "no_launcher");
                    call.resolve(out);
                    return;
                }

                pendingEmailCall = call;
                try {
                    Intent chooser = AccountManager.newChooseAccountIntent(
                        null,
                        null,
                        new String[] { "com.google" },
                        null,
                        null,
                        null,
                        null
                    );
                    if (chooser == null) {
                        resolvePendingEmail(false, false, "", "no_intent");
                        return;
                    }
                    emailLauncher.launch(chooser);
                } catch (Throwable err) {
                    resolvePendingEmail(false, false, "", "chooser_unavailable");
                }
            }
        });
    }
}
`;

const MAIN_ACTIVITY_JAVA = `package ${APP_PACKAGE};

import android.Manifest;
import android.app.DownloadManager;
import android.app.KeyguardManager;
import android.app.NotificationManager;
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
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public class MainActivity extends BridgeActivity {
    public static volatile boolean isInForeground = false;
    private volatile boolean keepWebViewAliveInBackground = false;
    private volatile boolean lockScreenShowActive = false;
    private PermissionRequest pendingWebPermissionRequest = null;
    private String[] pendingWebPermissionResources = null;
    private ActivityResultLauncher<String[]> webPermissionLauncher = null;

    private void handlePendingWebPermissionResult(java.util.Map<String, Boolean> grants) {
        PermissionRequest req = pendingWebPermissionRequest;
        String[] resources = pendingWebPermissionResources;
        pendingWebPermissionRequest = null;
        pendingWebPermissionResources = null;
        if (req == null || resources == null) {
            return;
        }
        List<String> grantedResources = new ArrayList<>();
        for (String res : resources) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                boolean camOk = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                    || Boolean.TRUE.equals(grants.get(Manifest.permission.CAMERA));
                if (camOk) {
                    grantedResources.add(res);
                }
            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                boolean micOk = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    || Boolean.TRUE.equals(grants.get(Manifest.permission.RECORD_AUDIO));
                if (micOk) {
                    grantedResources.add(res);
                }
            } else {
                grantedResources.add(res);
            }
        }
        runOnUiThread(() -> {
            try {
                if (!grantedResources.isEmpty()) {
                    req.grant(grantedResources.toArray(new String[0]));
                } else {
                    req.deny();
                }
            } catch (Throwable ignored) {
            }
        });
    }

    private void requestWebViewRuntimePermissions(
        final PermissionRequest request,
        final String[] resources,
        final String[] missingPermissions
    ) {
        runOnUiThread(() -> {
            if (pendingWebPermissionRequest != null && pendingWebPermissionRequest != request) {
                try {
                    pendingWebPermissionRequest.deny();
                } catch (Throwable ignored) {
                }
            }
            if (webPermissionLauncher == null) {
                try {
                    request.deny();
                } catch (Throwable ignored) {
                }
                return;
            }
            pendingWebPermissionRequest = request;
            pendingWebPermissionResources = resources;
            try {
                webPermissionLauncher.launch(missingPermissions);
            } catch (Throwable err) {
                pendingWebPermissionRequest = null;
                pendingWebPermissionResources = null;
                try {
                    request.deny();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private static class FamilyDeenWebChromeClient extends BridgeWebChromeClient {
        private final Bridge bridgeRef;
        private final MainActivity activityRef;

        FamilyDeenWebChromeClient(Bridge bridge, MainActivity activity) {
            super(bridge);
            this.bridgeRef = bridge;
            this.activityRef = activity;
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

            Set<String> needed = new LinkedHashSet<>();
            for (String res : resources) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                    needed.add(Manifest.permission.CAMERA);
                } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                    needed.add(Manifest.permission.RECORD_AUDIO);
                }
            }

            if (needed.isEmpty()) {
                super.onPermissionRequest(request);
                return;
            }

            List<String> missing = new ArrayList<>();
            for (String perm : needed) {
                if (ContextCompat.checkSelfPermission(bridgeRef.getContext(), perm) != PackageManager.PERMISSION_GRANTED) {
                    missing.add(perm);
                }
            }

            if (missing.isEmpty()) {
                bridgeRef.getActivity().runOnUiThread(() -> {
                    try {
                        request.grant(resources);
                    } catch (Throwable ignored) {
                    }
                });
                return;
            }

            activityRef.requestWebViewRuntimePermissions(
                request,
                resources,
                missing.toArray(new String[0])
            );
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
        registerPlugin(NativeAudioPlayerPlugin.class);
        registerPlugin(NativeTTSPlugin.class);
        registerPlugin(NativeScreenSharePlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(DeviceHardwareInfoPlugin.class);
        registerPlugin(PdfDownloadPlugin.class);
        registerPlugin(PhoneNumberHintPlugin.class);
        webPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            this::handlePendingWebPermissionResult
        );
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
                webView.setWebChromeClient(new FamilyDeenWebChromeClient(this.bridge, this));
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
        handleIncomingCallIntent(getIntent(), false);
        boolean isUrgentAlarmLaunch = getIntent() != null
            && "true".equalsIgnoreCase(getIntent().getStringExtra("urgentAlarm"));
        if (isUrgentAlarmLaunch) {
            lockScreenShowActive = true;
            applyLockScreenFlags(true);
        } else if (!lockScreenShowActive) {
            applyLockScreenFlags(false);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingCallIntent(intent, true);
    }

    private void handleIncomingCallIntent(Intent intent, boolean isWarmResume) {
        if (intent == null) return;
        if ("true".equalsIgnoreCase(intent.getStringExtra("urgentAlarm"))) {
            lockScreenShowActive = true;
            applyLockScreenFlags(true);
        }
        String eventTypeExtra = intent.getStringExtra("eventType");
        String typeExtra = intent.getStringExtra("type");
        String urlExtra = intent.getStringExtra("url");
        String tabExtra = intent.getStringExtra("tab");
        String alertIdExtra = intent.getStringExtra("alertId");
        Uri rawDataUri = intent.getData();
        boolean isSafeCheckInIntent = "safe_checkin".equalsIgnoreCase(eventTypeExtra)
            || "safe_checkin".equalsIgnoreCase(typeExtra)
            || (urlExtra != null && urlExtra.contains("openModal=safe-checkin"))
            || (rawDataUri != null && "safe-checkin".equals(rawDataUri.getQueryParameter("openModal")));
        if (isSafeCheckInIntent) {
            String resolvedTab = "family";
            if ("mine".equalsIgnoreCase(tabExtra)
                || (urlExtra != null && urlExtra.contains("tab=mine"))
                || (rawDataUri != null && "mine".equals(rawDataUri.getQueryParameter("tab")))) {
                resolvedTab = "mine";
            }
            String resolvedUrl = (urlExtra != null && !urlExtra.trim().isEmpty())
                ? urlExtra.trim()
                : ("/?openModal=safe-checkin&tab=" + resolvedTab);
            intent.removeExtra("eventType");
            intent.removeExtra("type");
            intent.removeExtra("url");
            intent.removeExtra("openModal");
            intent.removeExtra("tab");
            intent.removeExtra("alertId");
            CallSessionPrefs.setPendingSafeCheckInDeepLink(
                getApplicationContext(),
                resolvedUrl,
                resolvedTab,
                alertIdExtra
            );
            if (isWarmResume) {
                ScreenSecurityPlugin.emitSafeCheckInToJs(
                    resolvedUrl,
                    resolvedTab,
                    alertIdExtra
                );
            }
            return;
        }
        String callId = intent.getStringExtra("incomingCallId");
        if (callId == null || callId.trim().isEmpty()) {
            callId = intent.getStringExtra("callId");
        }
        String senderId = intent.getStringExtra("senderId");
        if (senderId == null || senderId.trim().isEmpty()) {
            senderId = intent.getStringExtra("callerId");
        }
        String callerName = intent.getStringExtra("callerName");
        if (callerName == null || callerName.trim().isEmpty()) {
            callerName = intent.getStringExtra("senderName");
        }
        String callerAvatar = intent.getStringExtra("callerAvatar");
        if (callerAvatar == null || callerAvatar.trim().isEmpty()) {
            callerAvatar = intent.getStringExtra("senderAvatar");
        }
        String callType = intent.getStringExtra("callType");
        String callAction = intent.getStringExtra("callAction");

        Uri dataUri = intent.getData();
        if (dataUri != null) {
            if (callId == null || callId.trim().isEmpty()) {
                callId = dataUri.getQueryParameter("incomingCallId");
            }
            if (senderId == null || senderId.trim().isEmpty()) {
                senderId = dataUri.getQueryParameter("chat");
            }
            if (callType == null || callType.trim().isEmpty()) {
                callType = dataUri.getQueryParameter("callType");
            }
            if (callAction == null || callAction.trim().isEmpty()) {
                callAction = dataUri.getQueryParameter("callAction");
            }
        }

        if (callId == null || callId.trim().isEmpty()) return;

        final String safeCallId = callId.trim();
        final String safeSenderId = senderId != null ? senderId.trim() : "";
        final String safeName = callerName != null ? callerName.trim() : "";
        final String safeAvatar = callerAvatar != null ? callerAvatar.trim() : "";
        final String safeType = "voice".equalsIgnoreCase(callType) ? "voice" : "video";
        final String safeAction = "accept".equals(callAction)
            ? "accept"
            : ("reject".equals(callAction) ? "reject" : "ring");

        // Prevent re-processing the same intent on configuration change
        intent.removeExtra("incomingCallId");
        intent.removeExtra("callId");
        intent.removeExtra("callAction");

        setKeepWebViewAliveState(true, true);

        // Close native IncomingCallActivity & notification banner now that MainActivity is taking over
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(KeepAliveForegroundService.INCOMING_CALL_NOTIFICATION_ID);
            }
            Intent closeUi = new Intent(KeepAliveForegroundService.ACTION_CLOSE_INCOMING_CALL_UI);
            closeUi.setPackage(getPackageName());
            closeUi.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, safeCallId);
            sendBroadcast(closeUi);
        } catch (Throwable ignored) {
        }

        if ("accept".equals(safeAction)) {
            try {
                Intent stopRing = new Intent(this, KeepAliveForegroundService.class);
                stopRing.setAction(KeepAliveForegroundService.ACTION_CANCEL_NATIVE_INCOMING_CALL);
                stopRing.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, "");
                startService(stopRing);
            } catch (Throwable ignored) {
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try {
                    KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                    if (km != null && km.isKeyguardLocked()) {
                        km.requestDismissKeyguard(this, null);
                    }
                } catch (Throwable ignored) {
                }
            }
        }

        CallSessionPrefs.markCallDismissed(getApplicationContext(), safeCallId);
        CallSessionPrefs.setPendingLaunchCall(
            getApplicationContext(),
            safeCallId,
            safeSenderId,
            safeName,
            safeAvatar,
            safeType,
            safeAction
        );

        if (isWarmResume) {
            ScreenSecurityPlugin.emitIncomingCallToJs(
                safeCallId,
                safeSenderId,
                safeName,
                safeAvatar,
                safeType,
                safeAction
            );
        }
    }

    public boolean isLockScreenShowActive() {
        return this.lockScreenShowActive;
    }

    public void applyLockScreenFlags(final boolean showOnLock) {
        runOnUiThread(() -> {
            try {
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
                if (showOnLock) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    public void setKeepWebViewAliveState(final boolean active, final boolean isCall) {
        this.keepWebViewAliveInBackground = active;
        boolean showOnLock = active && isCall;
        this.lockScreenShowActive = showOnLock;
        applyLockScreenFlags(showOnLock);
    }

    @Override
    public void onPause() {
        isInForeground = false;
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
        isInForeground = false;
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
        isInForeground = true;
        super.onResume();
        if (!lockScreenShowActive) {
            Intent currentIntent = getIntent();
            boolean isUrgentAlarm = currentIntent != null
                && "true".equalsIgnoreCase(currentIntent.getStringExtra("urgentAlarm"));
            if (!isUrgentAlarm) {
                applyLockScreenFlags(false);
            }
        }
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
import android.app.KeyguardManager
import android.app.NotificationManager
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
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebChromeClient

class MainActivity : BridgeActivity() {
    companion object {
        @JvmField
        @Volatile
        var isInForeground: Boolean = false
    }

    @Volatile
    private var keepWebViewAliveInBackground: Boolean = false
    @Volatile
    private var lockScreenShowActive: Boolean = false
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingWebPermissionResources: Array<String>? = null
    private var webPermissionLauncher: ActivityResultLauncher<Array<String>>? = null

    private fun handlePendingWebPermissionResult(grants: Map<String, Boolean>) {
        val req = pendingWebPermissionRequest
        val resources = pendingWebPermissionResources
        pendingWebPermissionRequest = null
        pendingWebPermissionResources = null
        if (req == null || resources == null) {
            return
        }
        val grantedResources = mutableListOf<String>()
        for (res in resources) {
            when (res) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    val camOk = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED ||
                        grants[Manifest.permission.CAMERA] == true
                    if (camOk) grantedResources.add(res)
                }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    val micOk = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED ||
                        grants[Manifest.permission.RECORD_AUDIO] == true
                    if (micOk) grantedResources.add(res)
                }
                else -> grantedResources.add(res)
            }
        }
        runOnUiThread {
            try {
                if (grantedResources.isNotEmpty()) {
                    req.grant(grantedResources.toTypedArray())
                } else {
                    req.deny()
                }
            } catch (_: Throwable) {
            }
        }
    }

    private fun requestWebViewRuntimePermissions(
        request: PermissionRequest,
        resources: Array<String>,
        missingPermissions: Array<String>
    ) {
        runOnUiThread {
            val prev = pendingWebPermissionRequest
            if (prev != null && prev != request) {
                try {
                    prev.deny()
                } catch (_: Throwable) {
                }
            }
            val launcher = webPermissionLauncher
            if (launcher == null) {
                try {
                    request.deny()
                } catch (_: Throwable) {
                }
                return@runOnUiThread
            }
            pendingWebPermissionRequest = request
            pendingWebPermissionResources = resources
            try {
                launcher.launch(missingPermissions)
            } catch (_: Throwable) {
                pendingWebPermissionRequest = null
                pendingWebPermissionResources = null
                try {
                    request.deny()
                } catch (_: Throwable) {
                }
            }
        }
    }

    private class FamilyDeenWebChromeClient(
        private val bridgeRef: Bridge,
        private val activityRef: MainActivity
    ) : BridgeWebChromeClient(bridgeRef) {
        override fun onPermissionRequest(request: PermissionRequest?) {
            val resources = request?.resources
            if (request == null || resources == null || resources.isEmpty()) {
                super.onPermissionRequest(request)
                return
            }

            val needed = linkedSetOf<String>()
            for (res in resources) {
                if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE) {
                    needed.add(Manifest.permission.CAMERA)
                } else if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE) {
                    needed.add(Manifest.permission.RECORD_AUDIO)
                }
            }

            if (needed.isEmpty()) {
                super.onPermissionRequest(request)
                return
            }

            val missing = needed.filter {
                ContextCompat.checkSelfPermission(bridgeRef.context, it) != PackageManager.PERMISSION_GRANTED
            }

            if (missing.isEmpty()) {
                bridgeRef.activity?.runOnUiThread {
                    try {
                        request.grant(resources)
                    } catch (_: Throwable) {
                    }
                }
                return
            }

            activityRef.requestWebViewRuntimePermissions(
                request,
                resources,
                missing.toTypedArray()
            )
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
        registerPlugin(NativeAudioPlayerPlugin::class.java)
        registerPlugin(NativeTTSPlugin::class.java)
        registerPlugin(NativeScreenSharePlugin::class.java)
        registerPlugin(AppUpdaterPlugin::class.java)
        registerPlugin(DeviceHardwareInfoPlugin::class.java)
        registerPlugin(PdfDownloadPlugin::class.java)
        registerPlugin(PhoneNumberHintPlugin::class.java)
        webPermissionLauncher = registerForActivityResult(
            ActivityResultContracts.RequestMultiplePermissions()
        ) { grants ->
            handlePendingWebPermissionResult(grants)
        }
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
                webView.webChromeClient = FamilyDeenWebChromeClient(currentBridge, this)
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
        handleIncomingCallIntent(intent, false)
        val isUrgentAlarmLaunch = "true".equals(intent?.getStringExtra("urgentAlarm"), ignoreCase = true)
        if (isUrgentAlarmLaunch) {
            lockScreenShowActive = true
            applyLockScreenFlags(true)
        } else if (!lockScreenShowActive) {
            applyLockScreenFlags(false)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingCallIntent(intent, true)
    }

    private fun handleIncomingCallIntent(intent: Intent?, isWarmResume: Boolean) {
        if (intent == null) return
        if ("true".equals(intent.getStringExtra("urgentAlarm"), ignoreCase = true)) {
            lockScreenShowActive = true
            applyLockScreenFlags(true)
        }
        val eventTypeExtra = intent.getStringExtra("eventType")
        val typeExtra = intent.getStringExtra("type")
        val urlExtra = intent.getStringExtra("url")
        val tabExtra = intent.getStringExtra("tab")
        val alertIdExtra = intent.getStringExtra("alertId")
        val rawDataUri = intent.data
        val isSafeCheckInIntent = "safe_checkin".equals(eventTypeExtra, ignoreCase = true) ||
            "safe_checkin".equals(typeExtra, ignoreCase = true) ||
            (urlExtra != null && urlExtra.contains("openModal=safe-checkin")) ||
            (rawDataUri != null && rawDataUri.getQueryParameter("openModal") == "safe-checkin")
        if (isSafeCheckInIntent) {
            val resolvedTab = if (
                "mine".equals(tabExtra, ignoreCase = true) ||
                (urlExtra != null && urlExtra.contains("tab=mine")) ||
                (rawDataUri != null && rawDataUri.getQueryParameter("tab") == "mine")
            ) {
                "mine"
            } else {
                "family"
            }
            val resolvedUrl = if (!urlExtra.isNullOrBlank()) {
                urlExtra.trim()
            } else {
                "/?openModal=safe-checkin&tab=$resolvedTab"
            }
            intent.removeExtra("eventType")
            intent.removeExtra("type")
            intent.removeExtra("url")
            intent.removeExtra("openModal")
            intent.removeExtra("tab")
            intent.removeExtra("alertId")
            CallSessionPrefs.setPendingSafeCheckInDeepLink(
                applicationContext,
                resolvedUrl,
                resolvedTab,
                alertIdExtra
            )
            if (isWarmResume) {
                ScreenSecurityPlugin.emitSafeCheckInToJs(
                    resolvedUrl,
                    resolvedTab,
                    alertIdExtra
                )
            }
            return
        }
        var callId = intent.getStringExtra("incomingCallId")
        if (callId.isNullOrBlank()) callId = intent.getStringExtra("callId")
        var senderId = intent.getStringExtra("senderId")
        if (senderId.isNullOrBlank()) senderId = intent.getStringExtra("callerId")
        var callerName = intent.getStringExtra("callerName")
        if (callerName.isNullOrBlank()) callerName = intent.getStringExtra("senderName")
        var callerAvatar = intent.getStringExtra("callerAvatar")
        if (callerAvatar.isNullOrBlank()) callerAvatar = intent.getStringExtra("senderAvatar")
        var callType = intent.getStringExtra("callType")
        var callAction = intent.getStringExtra("callAction")

        val dataUri = intent.data
        if (dataUri != null) {
            if (callId.isNullOrBlank()) callId = dataUri.getQueryParameter("incomingCallId")
            if (senderId.isNullOrBlank()) senderId = dataUri.getQueryParameter("chat")
            if (callType.isNullOrBlank()) callType = dataUri.getQueryParameter("callType")
            if (callAction.isNullOrBlank()) callAction = dataUri.getQueryParameter("callAction")
        }

        if (callId.isNullOrBlank()) return

        val safeCallId = callId.trim()
        val safeSenderId = senderId?.trim().orEmpty()
        val safeName = callerName?.trim().orEmpty()
        val safeAvatar = callerAvatar?.trim().orEmpty()
        val safeType = if ("voice".equals(callType, ignoreCase = true)) "voice" else "video"
        val safeAction = when (callAction) {
            "accept" -> "accept"
            "reject" -> "reject"
            else -> "ring"
        }

        intent.removeExtra("incomingCallId")
        intent.removeExtra("callId")
        intent.removeExtra("callAction")

        setKeepWebViewAliveState(true, true)

        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.cancel(KeepAliveForegroundService.INCOMING_CALL_NOTIFICATION_ID)
            val closeUi = Intent(KeepAliveForegroundService.ACTION_CLOSE_INCOMING_CALL_UI)
            closeUi.setPackage(packageName)
            closeUi.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, safeCallId)
            sendBroadcast(closeUi)
        } catch (_: Throwable) {
        }

        if (safeAction == "accept") {
            try {
                val stopRing = Intent(this, KeepAliveForegroundService::class.java)
                stopRing.action = KeepAliveForegroundService.ACTION_CANCEL_NATIVE_INCOMING_CALL
                stopRing.putExtra(KeepAliveForegroundService.EXTRA_CALL_ID, "")
                startService(stopRing)
            } catch (_: Throwable) {
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try {
                    val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
                    if (km != null && km.isKeyguardLocked) {
                        km.requestDismissKeyguard(this, null)
                    }
                } catch (_: Throwable) {
                }
            }
        }

        CallSessionPrefs.markCallDismissed(applicationContext, safeCallId)
        CallSessionPrefs.setPendingLaunchCall(
            applicationContext,
            safeCallId,
            safeSenderId,
            safeName,
            safeAvatar,
            safeType,
            safeAction
        )

        if (isWarmResume) {
            ScreenSecurityPlugin.emitIncomingCallToJs(
                safeCallId,
                safeSenderId,
                safeName,
                safeAvatar,
                safeType,
                safeAction
            )
        }
    }

    fun isLockScreenShowActive(): Boolean {
        return lockScreenShowActive
    }

    fun applyLockScreenFlags(showOnLock: Boolean) {
        runOnUiThread {
            try {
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
                if (showOnLock) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            } catch (_: Throwable) {
            }
        }
    }

    fun setKeepWebViewAliveState(active: Boolean, isCall: Boolean) {
        keepWebViewAliveInBackground = active
        val showOnLock = active && isCall
        lockScreenShowActive = showOnLock
        applyLockScreenFlags(showOnLock)
    }

    override fun onPause() {
        isInForeground = false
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
        isInForeground = false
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
        isInForeground = true
        super.onResume()
        if (!lockScreenShowActive) {
            val isUrgentAlarm = "true".equals(intent?.getStringExtra("urgentAlarm"), ignoreCase = true)
            if (!isUrgentAlarm) {
                applyLockScreenFlags(false)
            }
        }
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
    /\s*<service\b[^>]*>(?:(?!<\/service>)[\s\S])*?(?:MESSAGING_EVENT|FirebaseMessagingService)(?:(?!<\/service>)[\s\S])*?<\/service>/g,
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

  // Allow Android 10+ AudioPlaybackCapture during live call screen sharing
  xml = xml.replace(/<application\b([^>]*)>/, (match, attrs) => {
    if (attrs.includes('android:allowAudioPlaybackCapture=')) {
      return match;
    }
    return `<application${attrs}\n        android:allowAudioPlaybackCapture="true">`;
  });

  // Ensure MainActivity can show over lock screen, wake screen for incoming calls,
  // and reuse its singleTask instance for incoming password reset deep links
  xml = xml.replace(
    /<activity\b([^>]*android:name="\.MainActivity"[^>]*)>/,
    (match, attrs) => {
      let nextAttrs = attrs;
      if (!nextAttrs.includes('android:showWhenLocked=')) {
        nextAttrs += '\n            android:showWhenLocked="true"';
      }
      if (!nextAttrs.includes('android:turnScreenOn=')) {
        nextAttrs += '\n            android:turnScreenOn="true"';
      }
      if (!nextAttrs.includes('android:launchMode=')) {
        nextAttrs += '\n            android:launchMode="singleTask"';
      }
      return `<activity${nextAttrs}>`;
    }
  );

  // Idempotently register custom URI scheme deep link (familydeenchat://reset-password) on MainActivity
  xml = xml.replace(
    /\s*<!-- Family Deen Chat password reset deep link -->\s*<intent-filter>[\s\S]*?<\/intent-filter>/g,
    ''
  );
  xml = xml.replace(
    /\s*<intent-filter>(?:(?!<\/intent-filter>)[\s\S])*?android:scheme="familydeenchat"(?:(?!<\/intent-filter>)[\s\S])*?<\/intent-filter>/g,
    ''
  );
  const passwordResetDeepLinkFilter = `\n            <!-- Family Deen Chat password reset deep link -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="familydeenchat" android:host="reset-password" />
            </intent-filter>`;
  xml = xml.replace(
    /(<activity\b[^>]*android:name="\.MainActivity"[^>]*>[\s\S]*?)(\s*<\/activity>)/,
    `$1${passwordResetDeepLinkFilter}$2`
  );

  // Strip previous declarations so manifest patching stays idempotent
  xml = xml.replace(
    /\s*<!-- Keep Quran\/Hadith audio, playlist queue, TTS & calls alive while screen is locked -->/g,
    ''
  );
  xml = xml.replace(
    /\s*<!-- Dedicated Android MediaProjection foreground service for 1-on-1 call screen sharing -->/g,
    ''
  );
  xml = xml.replace(
    /\s*<!-- WhatsApp-style full-screen incoming call wake-up & auto-restart receivers -->/g,
    ''
  );
  xml = xml.replace(
    /\s*<service\b[^>]*android:name="\.KeepAliveForegroundService"[^>]*?(?:\/>|>[\s\S]*?<\/service>)/g,
    ''
  );
  xml = xml.replace(
    /\s*<activity\b[^>]*android:name="\.IncomingCallActivity"[^>]*?(?:\/>|>[\s\S]*?<\/activity>)/g,
    ''
  );
  xml = xml.replace(
    /\s*<receiver\b[^>]*android:name="\.CallServiceRestartReceiver"[^>]*?(?:\/>|>[\s\S]*?<\/receiver>)/g,
    ''
  );
  xml = xml.replace(
    /\s*<receiver\b[^>]*android:name="\.IncomingCallActionReceiver"[^>]*?(?:\/>|>[\s\S]*?<\/receiver>)/g,
    ''
  );
  xml = xml.replace(
    /\s*<service\b[^>]*android:name="\.FamilyDeenMessagingService"[^>]*?(?:\/>|>[\s\S]*?<\/service>)/g,
    ''
  );
  xml = xml.replace(
    /\s*<service\b[^>]*android:name="\.ScreenCaptureForegroundService"[^>]*?(?:\/>|>[\s\S]*?<\/service>)/g,
    ''
  );

  if (xml.includes('</application>')) {
    xml = xml.replace(
      '</application>',
      `\n        <!-- Keep Quran/Hadith audio, playlist queue, TTS & calls alive while screen is locked -->\n        ${KEEP_ALIVE_SERVICE_TAG}\n        <!-- Dedicated Android MediaProjection foreground service for 1-on-1 call screen sharing -->\n        ${SCREEN_CAPTURE_SERVICE_TAG}\n        <!-- WhatsApp-style full-screen incoming call wake-up & auto-restart receivers -->\n        ${INCOMING_CALL_ACTIVITY_TAG}\n        ${CALL_RESTART_RECEIVER_TAG}\n        ${CALL_ACTION_RECEIVER_TAG}\n    </application>`
    );
  } else {
    throw new Error(
      'Could not locate closing </application> tag in AndroidManifest.xml'
    );
  }

  xml = ensureToolsNamespace(xml);
  xml = xml.replace(
    /\s*<!-- Prevent unconfigured Firebase MessagingService crash when google-services\.json is absent -->/g,
    ''
  );
  xml = xml.replace(
    /\s*<!-- Delegate FCM events through FamilyDeenMessagingService for killed-state incoming calls -->/g,
    ''
  );
  xml = xml.replace(
    /\s*<service android:name="com\.capacitorjs\.plugins\.pushnotifications\.MessagingService" tools:node="remove" \/>/g,
    ''
  );

  if (!hasGoogleServices) {
    xml = stripUnconfiguredFirebaseManifestEntries(xml);
    xml = xml.replace(
      '</application>',
      `\n        <!-- Prevent unconfigured Firebase MessagingService crash when google-services.json is absent -->\n        ${MESSAGING_SERVICE_REMOVE_MARKER}\n    </application>`
    );
    console.log(
      '[configure-android-native] google-services.json not found — stripped Firebase metadata/services and added MessagingService tools:node="remove".'
    );
  } else {
    // Route 100% of FCM messages & token refreshes through FamilyDeenMessagingService
    // (which delegates onNewToken & non-call messages back to Capacitor PushNotificationsPlugin).
    xml = xml.replace(
      '</application>',
      `\n        <!-- Delegate FCM events through FamilyDeenMessagingService for killed-state incoming calls -->\n        ${MESSAGING_SERVICE_REMOVE_MARKER}\n        ${FAMILY_DEEN_MESSAGING_SERVICE_TAG}\n    </application>`
    );
    console.log(
      '[configure-android-native] google-services.json detected — FamilyDeenMessagingService enabled for high-priority incoming call wake-up.'
    );
  }

  // Ensure androidx.core.content.FileProvider exists for in-app APK updates (no duplicate provider)
  if (!xml.includes('androidx.core.content.FileProvider')) {
    const fileProviderTag = `<provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>`;
    xml = xml.replace(
      '</application>',
      `\n        <!-- FileProvider for secure in-app APK update installer URIs -->\n        ${fileProviderTag}\n    </application>`
    );
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log(
    `[configure-android-native] Verified ${REQUIRED_ANDROID_PERMISSIONS.length + SCOPED_LEGACY_PERMISSIONS.length} permissions + FileProvider + KeepAliveForegroundService + ScreenCaptureForegroundService + IncomingCallActivity in AndroidManifest.xml (added ${permissionLines.length}).`
  );
}

function patchFileProviderPaths(filePathsXmlPath) {
  fs.mkdirSync(path.dirname(filePathsXmlPath), { recursive: true });
  let xml = fs.existsSync(filePathsXmlPath)
    ? fs.readFileSync(filePathsXmlPath, 'utf8')
    : `<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="http://schemas.android.com/apk/res/android">\n    <external-path name="my_images" path="." />\n    <cache-path name="my_cache_images" path="." />\n</paths>\n`;

  const requiredEntries = [
    {
      check: '<cache-path',
      tag: '    <cache-path name="app_cache" path="." />',
    },
    {
      check: '<external-cache-path',
      tag: '    <external-cache-path name="app_external_cache" path="." />',
    },
    {
      check: '<files-path',
      tag: '    <files-path name="app_files" path="." />',
    },
  ];

  const missingTags = requiredEntries
    .filter((entry) => !xml.includes(entry.check))
    .map((entry) => entry.tag);

  if (missingTags.length > 0 && xml.includes('</paths>')) {
    xml = xml.replace('</paths>', `${missingTags.join('\n')}\n</paths>`);
  }

  fs.writeFileSync(filePathsXmlPath, xml, 'utf8');
  console.log(
    `[configure-android-native] Verified FileProvider paths in ${filePathsXmlPath} (added ${missingTags.length}).`
  );
}

function patchAndroidAppBuildGradle(buildGradlePath, hasGoogleServices) {
  if (!fs.existsSync(buildGradlePath)) {
    return;
  }
  let gradle = fs.readFileSync(buildGradlePath, 'utf8');
  let changed = false;

  if (!gradle.includes('com.google.android.gms:play-services-auth') && /dependencies\s*\{/.test(gradle)) {
    const authDepLine = `    implementation "com.google.android.gms:play-services-auth:21.2.0"`;
    gradle = gradle.replace(/dependencies\s*\{/, `dependencies {\n${authDepLine}`);
    changed = true;
    console.log(
      '[configure-android-native] Added com.google.android.gms:play-services-auth:21.2.0 to android/app/build.gradle dependencies.'
    );
  }

  if (hasGoogleServices && !gradle.includes('com.google.firebase:firebase-messaging') && /dependencies\s*\{/.test(gradle)) {
    const fcmDepLine = `    implementation "com.google.firebase:firebase-messaging:25.0.1"`;
    gradle = gradle.replace(/dependencies\s*\{/, `dependencies {\n${fcmDepLine}`);
    changed = true;
    console.log(
      '[configure-android-native] Added com.google.firebase:firebase-messaging:25.0.1 to android/app/build.gradle dependencies.'
    );
  }

  if (changed) {
    fs.writeFileSync(buildGradlePath, gradle, 'utf8');
  }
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

function patchAndroidNativeClasses(androidAppDir, hasGoogleServices) {
  const javaRootDir = path.join(androidAppDir, 'src', 'main', 'java');
  const targetPkgDir = path.join(javaRootDir, ...PACKAGE_DIR_PARTS);
  fs.mkdirSync(targetPkgDir, { recursive: true });

  const callPrefsPath = path.join(targetPkgDir, 'CallSessionPrefs.java');
  fs.writeFileSync(callPrefsPath, CALL_SESSION_PREFS_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${callPrefsPath}`);

  const restartReceiverPath = path.join(targetPkgDir, 'CallServiceRestartReceiver.java');
  fs.writeFileSync(restartReceiverPath, CALL_SERVICE_RESTART_RECEIVER_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${restartReceiverPath}`);

  const actionReceiverPath = path.join(targetPkgDir, 'IncomingCallActionReceiver.java');
  fs.writeFileSync(actionReceiverPath, INCOMING_CALL_ACTION_RECEIVER_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${actionReceiverPath}`);

  const incomingActivityPath = path.join(targetPkgDir, 'IncomingCallActivity.java');
  fs.writeFileSync(incomingActivityPath, INCOMING_CALL_ACTIVITY_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${incomingActivityPath}`);

  const fcmServicePath = path.join(targetPkgDir, 'FamilyDeenMessagingService.java');
  if (hasGoogleServices) {
    fs.writeFileSync(fcmServicePath, FAMILY_DEEN_MESSAGING_SERVICE_JAVA, 'utf8');
    console.log(`[configure-android-native] Wrote ${fcmServicePath}`);
  } else if (fs.existsSync(fcmServicePath)) {
    fs.unlinkSync(fcmServicePath);
  }

  const keepAlivePath = path.join(targetPkgDir, 'KeepAliveForegroundService.java');
  fs.writeFileSync(keepAlivePath, KEEP_ALIVE_FOREGROUND_SERVICE_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${keepAlivePath}`);

  const audioPluginPath = path.join(targetPkgDir, 'NativeAudioPlayerPlugin.java');
  fs.writeFileSync(audioPluginPath, NATIVE_AUDIO_PLAYER_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${audioPluginPath}`);

  const ttsPluginPath = path.join(targetPkgDir, 'NativeTTSPlugin.java');
  fs.writeFileSync(ttsPluginPath, NATIVE_TTS_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${ttsPluginPath}`);

  const screenCaptureServicePath = path.join(targetPkgDir, 'ScreenCaptureForegroundService.java');
  fs.writeFileSync(screenCaptureServicePath, SCREEN_CAPTURE_FOREGROUND_SERVICE_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${screenCaptureServicePath}`);

  const screenSharePluginPath = path.join(targetPkgDir, 'NativeScreenSharePlugin.java');
  fs.writeFileSync(screenSharePluginPath, NATIVE_SCREEN_SHARE_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${screenSharePluginPath}`);

  const appUpdaterPluginPath = path.join(targetPkgDir, 'AppUpdaterPlugin.java');
  fs.writeFileSync(appUpdaterPluginPath, APP_UPDATER_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${appUpdaterPluginPath}`);

  const deviceHardwareInfoPluginPath = path.join(targetPkgDir, 'DeviceHardwareInfoPlugin.java');
  fs.writeFileSync(deviceHardwareInfoPluginPath, DEVICE_HARDWARE_INFO_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${deviceHardwareInfoPluginPath}`);

  const pdfDownloadPluginPath = path.join(targetPkgDir, 'PdfDownloadPlugin.java');
  fs.writeFileSync(pdfDownloadPluginPath, PDF_DOWNLOAD_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${pdfDownloadPluginPath}`);

  const phoneHintPluginPath = path.join(targetPkgDir, 'PhoneNumberHintPlugin.java');
  fs.writeFileSync(phoneHintPluginPath, PHONE_NUMBER_HINT_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${phoneHintPluginPath}`);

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
    `[configure-android-native] Patched ${mainActivityPath} with ScreenSecurityPlugin, NativeAudioPlayerPlugin, NativeTTSPlugin, incoming call intent routing, and background WebView keep-alive.`
  );
}

function isValidGoogleServicesJson(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed && typeof parsed === 'object' && parsed.project_info);
  } catch {
    return false;
  }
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
  if (isValidGoogleServicesJson(rootGoogleServices)) {
    fs.copyFileSync(rootGoogleServices, androidGoogleServices);
    console.log(
      '[configure-android-native] Copied valid root google-services.json to android/app/google-services.json.'
    );
  }

  const hasGoogleServices = isValidGoogleServicesJson(androidGoogleServices);

  patchAndroidManifest(
    path.join(androidAppDir, 'src', 'main', 'AndroidManifest.xml'),
    hasGoogleServices
  );
  patchFileProviderPaths(
    path.join(androidAppDir, 'src', 'main', 'res', 'xml', 'file_paths.xml')
  );
  patchAndroidAppBuildGradle(
    path.join(androidAppDir, 'build.gradle'),
    hasGoogleServices
  );
  patchAndroidNativeClasses(androidAppDir, hasGoogleServices);
}

main();
