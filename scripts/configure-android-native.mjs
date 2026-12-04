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
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.RingtoneManager;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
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
    public static final String EXTRA_RINGING = "ringing";
    public static final String EXTRA_INCOMING_RINGING = "incomingRinging";
    public static final String EXTRA_SPEAKER = "speaker";
    public static final String EXTRA_AYAH_INDEX = "ayahIndex";
    public static final String EXTRA_RATE = "rate";
    public static final String EXTRA_LOOP_MODE = "loopMode";

    private static final String CHANNEL_ID = "family_deen_background_session";
    private static final String INCOMING_CALL_CHANNEL_ID = "family_deen_incoming_call_v2";
    private static final int NOTIFICATION_ID = 41088;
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
    private PowerManager.WakeLock partialWakeLock;
    private PowerManager.WakeLock screenWakeLock;
    private WifiManager.WifiLock wifiLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;

    // Dedicated incoming call ringtone + vibrator (strictly isolated from Quran mediaPlayer)
    private MediaPlayer callRingtonePlayer;
    private boolean callRingtonePlaying = false;
    private Vibrator callVibrator;
    private boolean callVibrating = false;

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
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        setupMediaSession();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null
            ? intent.getAction()
            : ACTION_START_OR_UPDATE;

        if (ACTION_STOP.equals(action)) {
            manualSessionActive = false;
            stopIncomingCallRingtoneAndVibration();
            releaseScreenWakeLock();
            clearCallAudioRoute();
            if (!playlistActive && !ttsKeepAliveActive) {
                releaseLocksAndAudioFocus();
                stopForegroundCompat();
                stopSelf();
                return START_NOT_STICKY;
            }
            return START_STICKY;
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
            if (!playlistActive && !manualSessionActive) {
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
        boolean incomingRinging = intent != null && intent.getBooleanExtra(EXTRA_INCOMING_RINGING, false);
        boolean defaultSpeaker = "video".equals(callType);
        boolean speaker = intent != null ? intent.getBooleanExtra(EXTRA_SPEAKER, defaultSpeaker) : defaultSpeaker;

        acquireLocks();
        configureAudioFocus(mode, ringing);

        if ("call".equals(mode) && incomingRinging) {
            acquireScreenWakeLock();
            startIncomingCallRingtoneAndVibration();
            Notification callNotif = buildIncomingCallNotification(title, subtitle, callType);
            startForegroundCompat(callNotif, mode, callType);
        } else {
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
    public void onDestroy() {
        stopIncomingCallRingtoneAndVibration();
        releaseScreenWakeLock();
        clearCallAudioRoute();
        stopActiveTrackEngines();
        releaseMediaSession();
        shutdownTtsEngine();
        releaseLocksAndAudioFocus();
        stopForegroundCompat();
        super.onDestroy();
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

        if (!manualSessionActive && !ttsKeepAliveActive) {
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
            if (nm != null && nm.getNotificationChannel(INCOMING_CALL_CHANNEL_ID) == null) {
                NotificationChannel callChannel = new NotificationChannel(
                    INCOMING_CALL_CHANNEL_ID,
                    "Incoming Voice & Video Calls",
                    NotificationManager.IMPORTANCE_HIGH
                );
                callChannel.setDescription("Full-screen high-priority alerts for incoming family calls on lock screen.");
                callChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                callChannel.enableLights(true);
                callChannel.enableVibration(false);
                callChannel.setSound(null, null);
                callChannel.setShowBadge(true);
                nm.createNotificationChannel(callChannel);
            }
        }
    }

    private Notification buildIncomingCallNotification(String title, String subtitle, String callType) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 41089, launchIntent, piFlags);

        int iconRes = getApplicationInfo().icon;
        if (iconRes == 0) {
            iconRes = android.R.drawable.sym_call_incoming;
        }

        String displaySub = subtitle != null && !subtitle.trim().isEmpty()
            ? subtitle
            : ("video".equals(callType) ? "Incoming Video Call - Tap to answer" : "Incoming Voice Call - Tap to answer");

        return new NotificationCompat.Builder(this, INCOMING_CALL_CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(title)
            .setContentText(displaySub)
            .setContentIntent(pendingIntent)
            .setFullScreenIntent(pendingIntent, true)
            .setOngoing(true)
            .setAutoCancel(false)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .addAction(android.R.drawable.ic_menu_call, "Open Call", pendingIntent)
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
        callVibrating = false;
        if (callVibrator != null) {
            try {
                callVibrator.cancel();
            } catch (Throwable ignored) {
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
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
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
    private volatile boolean keepWebViewAliveInBackground = false;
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
                if (showOnLock) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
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
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebChromeClient

class MainActivity : BridgeActivity() {
    @Volatile
    private var keepWebViewAliveInBackground: Boolean = false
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
                if (showOnLock) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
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
      `\n        <!-- Keep Quran/Hadith audio, playlist queue, TTS & calls alive while screen is locked -->\n        ${KEEP_ALIVE_SERVICE_TAG}\n    </application>`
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

  const audioPluginPath = path.join(targetPkgDir, 'NativeAudioPlayerPlugin.java');
  fs.writeFileSync(audioPluginPath, NATIVE_AUDIO_PLAYER_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${audioPluginPath}`);

  const ttsPluginPath = path.join(targetPkgDir, 'NativeTTSPlugin.java');
  fs.writeFileSync(ttsPluginPath, NATIVE_TTS_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${ttsPluginPath}`);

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
    `[configure-android-native] Patched ${mainActivityPath} with ScreenSecurityPlugin, NativeAudioPlayerPlugin, NativeTTSPlugin, FamilyDeenWebChromeClient, DownloadListener, and background WebView keep-alive.`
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
  patchAndroidNativeClasses(androidAppDir);
}

main();
