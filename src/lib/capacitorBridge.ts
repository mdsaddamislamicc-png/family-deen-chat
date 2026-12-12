import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Geolocation as CapacitorGeolocation } from '@capacitor/geolocation';
import { PushNotifications as CapacitorPushNotifications } from '@capacitor/push-notifications';
import { SplashScreen } from '@capacitor/splash-screen';
import {
  createNativePcmAudioTrackPlayer,
  type NativePcmAudioTrackPlayer,
} from './screenAudioMixer';

export interface NativeBackgroundSessionOptions {
  active: boolean;
  mode?: 'media' | 'call';
  title?: string;
  subtitle?: string;
  callType?: 'voice' | 'video';
  callId?: string;
  callerId?: string;
  callerAvatar?: string;
  ringing?: boolean;
  incomingRinging?: boolean;
  speaker?: boolean;
}

export interface NativeIncomingCallPayload {
  callId: string;
  senderId: string | null;
  callerName: string | null;
  callerAvatar: string | null;
  callType: 'voice' | 'video';
  action: 'ring' | 'accept' | 'reject';
}

export interface NativeSafeCheckInDeepLinkPayload {
  url: string;
  tab: 'family' | 'mine';
  alertId: string | null;
}

export interface NativeCallWakePermissions {
  sdkInt: number;
  manufacturer: string;
  ignoringBatteryOptimizations: boolean;
  canUseFullScreenIntent: boolean;
  notificationsEnabled: boolean;
}

export interface NativePlaylistTrack {
  type: 'audio' | 'pause' | 'tts';
  url?: string;
  fallbackUrl?: string;
  text?: string;
  lang?: string;
  title: string;
  subtitle: string;
  ayahIndex: number;
  ayahNumber: number;
  step: 'arabic' | 'pausing_between' | 'hindi';
  durationMs?: number;
}

export interface NativePlaylistStateEvent {
  state: 'idle' | 'playing' | 'paused' | 'completed' | 'error';
  queueIndex: number;
  ayahIndex: number;
  ayahNumber: number;
  step: 'arabic' | 'pausing_between' | 'hindi';
  surahNumber: number;
  surahName?: string;
  message?: string;
}

interface ScreenSecurityPluginInterface {
  enable(): Promise<void>;
  disable(): Promise<void>;
  setSecureScreen(options: { secure: boolean }): Promise<void>;
  isFirebasePushAvailable(): Promise<{ available?: boolean }>;
  setBackgroundSessionState(
    options: NativeBackgroundSessionOptions
  ): Promise<{ active?: boolean; nativeRingtoneActive?: boolean }>;
  setCallAudioRoute(options: {
    speaker: boolean;
  }): Promise<{ speaker?: boolean; applied?: boolean }>;
  saveMediaToDownloads(options: {
    base64Data: string;
    fileName: string;
    mimeType: string;
  }): Promise<{ saved?: boolean; uri?: string; location?: string }>;
  showTestNotification(options: {
    title?: string;
    body?: string;
  }): Promise<{ triggered?: boolean; channelId?: string; reason?: string }>;
  syncCallWatcherSession(options: {
    enabled: boolean;
    supabaseUrl?: string;
    supabaseAnonKey?: string;
    userId?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAtMs?: number;
  }): Promise<{ enabled?: boolean }>;
  markCallDismissed(options: { callId: string }): Promise<{ dismissed?: boolean }>;
  consumePendingIncomingCall(): Promise<Partial<NativeIncomingCallPayload>>;
  consumePendingSafeCheckInDeepLink(): Promise<
    Partial<NativeSafeCheckInDeepLinkPayload>
  >;
  getCallWakePermissions(): Promise<Partial<NativeCallWakePermissions>>;
  requestIgnoreBatteryOptimizations(): Promise<{
    opened?: boolean;
    alreadyGranted?: boolean;
  }>;
  openFullScreenIntentSettings(): Promise<{ opened?: boolean }>;
  openAppNotificationSettings(): Promise<{ opened?: boolean }>;
  openAppLocationSettings(): Promise<{ opened?: boolean }>;
  authStorageGet(options: { key: string }): Promise<{ value?: string | null }>;
  authStorageSet(options: {
    key: string;
    value: string;
  }): Promise<{ saved?: boolean }>;
  authStorageRemove(options: { key: string }): Promise<{ removed?: boolean }>;
  authStorageClear(): Promise<{ cleared?: boolean }>;
  getLatestNativeAuthTokens(): Promise<{
    userId?: string | null;
    accessToken?: string | null;
    refreshToken?: string | null;
    expiresAtMs?: number;
    updatedAtMs?: number;
  }>;
  startEmergencySiren(options: {
    title?: string;
    body?: string;
    kind?: string;
    maxDurationMs?: number;
  }): Promise<{ started?: boolean }>;
  stopEmergencySiren(): Promise<{ stopped?: boolean }>;
  showMessageNotification(options: {
    messageId?: string;
    title: string;
    body: string;
    senderId?: string;
    eventType?: string;
  }): Promise<{
    triggered?: boolean;
    deduplicated?: boolean;
    channelId?: string;
  }>;
  addListener(
    eventName: 'nativeIncomingCall',
    listenerFunc: (payload: Partial<NativeIncomingCallPayload>) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'nativeSafeCheckInDeepLink',
    listenerFunc: (payload: Partial<NativeSafeCheckInDeepLinkPayload>) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

interface NativeAudioPlayerPluginInterface {
  playPlaylist(options: {
    tracks?: NativePlaylistTrack[];
    urls?: string[];
    titles?: string[];
    startIndex?: number;
    surahNumber?: number;
    surahName?: string;
    loopMode?: 'off' | 'ayah' | 'surah';
    playbackRate?: number;
    solo?: boolean;
  }): Promise<{ started?: boolean; count?: number }>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seekToAyah(options: { ayahIndex: number }): Promise<void>;
  setPlaybackRate(options: { rate: number }): Promise<void>;
  setLoopMode(options: { loopMode: 'off' | 'ayah' | 'surah' }): Promise<void>;
  getPlaybackState(): Promise<NativePlaylistStateEvent>;
  addListener(
    eventName: 'playbackStateChanged',
    listenerFunc: (state: NativePlaylistStateEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

interface NativeTTSPluginInterface {
  speak(options: {
    text: string;
    lang?: string;
    rate?: number;
    pitch?: number;
    keepAlive?: boolean;
    title?: string;
    subtitle?: string;
  }): Promise<{ completed?: boolean; aborted?: boolean }>;
  stop(): Promise<void>;
  isAvailable(): Promise<{
    available?: boolean;
    hindiAvailable?: boolean;
    englishAvailable?: boolean;
  }>;
}

interface NativeScreenShareFrameEvent {
  data?: string;
  width?: number;
  height?: number;
  seq?: number;
}

interface NativeScreenShareAudioEvent {
  data?: string;
  sampleRate?: number;
  channels?: number;
}

interface NativeScreenSharePluginInterface {
  isSupported(): Promise<{
    supported?: boolean;
    audioSupported?: boolean;
    sdkInt?: number;
  }>;
  isActive(): Promise<{
    active?: boolean;
    audioActive?: boolean;
    shareAudioEnabled?: boolean;
    width?: number;
    height?: number;
  }>;
  start(options?: {
    maxDimension?: number;
    fps?: number;
    quality?: number;
    shareAudio?: boolean;
  }): Promise<{
    started?: boolean;
    audioActive?: boolean;
    width?: number;
    height?: number;
  }>;
  setShareAudioEnabled(options: {
    enabled: boolean;
  }): Promise<{ enabled?: boolean; audioActive?: boolean }>;
  stop(): Promise<{ stopped?: boolean }>;
  ackFrame(options: { seq: number }): Promise<void>;
  addListener(
    eventName: 'screenFrame',
    listenerFunc: (event: NativeScreenShareFrameEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'screenAudio',
    listenerFunc: (event: NativeScreenShareAudioEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'screenShareStopped',
    listenerFunc: (event: { reason?: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export type NativeAppUpdateStatus =
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'install_cancelled'
  | 'permission_required'
  | 'cancelled'
  | 'error';

export interface NativeAppUpdateProgressEvent {
  status: NativeAppUpdateStatus;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  message?: string;
}

interface AppUpdaterPluginInterface {
  isSupported(): Promise<{ supported?: boolean; sdkInt?: number }>;
  canRequestPackageInstalls(): Promise<{ allowed?: boolean }>;
  openInstallPermissionSettings(): Promise<{ opened?: boolean }>;
  openAppDetailsSettings(): Promise<{ opened?: boolean }>;
  downloadAndInstall(options: {
    url: string;
    expectedBytes?: number;
  }): Promise<{ started?: boolean; alreadyRunning?: boolean }>;
  installDownloadedApk(): Promise<{
    launched?: boolean;
    needsPermission?: boolean;
    missingFile?: boolean;
    error?: string;
  }>;
  cancelDownload(): Promise<{ cancelled?: boolean }>;
  cleanupCachedApk(): Promise<{ cleaned?: boolean }>;
  addListener(
    eventName: 'updateProgress',
    listenerFunc: (event: Partial<NativeAppUpdateProgressEvent>) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export interface NativeDeviceHardwareInfo {
  androidId: string | null;
  brand: string | null;
  manufacturer: string | null;
  model: string | null;
  deviceCode: string | null;
  androidRelease: string | null;
  androidSdkInt: number | null;
  securityPatch: string | null;
  networkOperator: string | null;
  simCarriers?: string[];
  simCount?: number;
}

interface DeviceHardwareInfoPluginInterface {
  getHardwareInfo(): Promise<{
    androidId?: string;
    brand?: string;
    manufacturer?: string;
    model?: string;
    deviceCode?: string;
    androidRelease?: string;
    androidSdkInt?: number;
    securityPatch?: string;
    networkOperator?: string;
    simCarriers?: string[];
    simCount?: number;
  }>;
}

export type NativePublicFileCategory =
  | 'photo'
  | 'pdf'
  | 'audio'
  | 'video'
  | 'document';

export interface NativePublicFileSaveResult {
  saved: boolean;
  fileName: string;
  cacheFileName: string;
  mimeType: string;
  category: NativePublicFileCategory;
  folderLabel: string;
  location: string;
  savedToPublic: boolean;
  bytesWritten: number;
  canOpen: boolean;
  contentUri?: string;
}

export interface NativePdfSaveResult {
  saved: boolean;
  fileName: string;
  cacheFileName: string;
  folderLabel?: string;
  savedToPublicDownloads: boolean;
  bytesWritten: number;
  canOpen: boolean;
  contentUri?: string;
}

interface PdfDownloadPluginInterface {
  saveFileToPublicStorage(options: {
    base64Data: string;
    fileName: string;
    mimeType?: string;
    category?: NativePublicFileCategory;
    showToast?: boolean;
  }): Promise<NativePublicFileSaveResult>;
  openSavedFile(options: {
    fileName: string;
    displayName?: string;
    mimeType?: string;
    category?: NativePublicFileCategory;
    mode?: 'view' | 'share';
  }): Promise<{ opened: boolean; modeUsed?: 'view' | 'share' }>;
  savePdfToDownloads(options: {
    base64Data: string;
    fileName: string;
    showToast?: boolean;
    openAfterSave?: boolean;
    openMode?: 'view' | 'share';
  }): Promise<NativePdfSaveResult>;
  openSavedPdf(options: {
    fileName: string;
    displayName?: string;
    mode?: 'view' | 'share';
  }): Promise<{ opened: boolean; modeUsed?: 'view' | 'share' }>;
}

interface PhoneNumberHintPluginInterface {
  requestHint(): Promise<{
    available?: boolean;
    cancelled?: boolean;
    phoneNumber?: string;
    reason?: string;
  }>;
  requestEmailHint(): Promise<{
    available?: boolean;
    cancelled?: boolean;
    email?: string;
    reason?: string;
  }>;
}

const ScreenSecurity =
  registerPlugin<ScreenSecurityPluginInterface>('ScreenSecurity');
const NativeAudioPlayer =
  registerPlugin<NativeAudioPlayerPluginInterface>('NativeAudioPlayer');
const NativeTTS = registerPlugin<NativeTTSPluginInterface>('NativeTTS');
const NativeScreenShare =
  registerPlugin<NativeScreenSharePluginInterface>('NativeScreenShare');
const AppUpdater = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');
const DeviceHardwareInfo =
  registerPlugin<DeviceHardwareInfoPluginInterface>('DeviceHardwareInfo');
const PdfDownload = registerPlugin<PdfDownloadPluginInterface>('PdfDownload');
const PhoneNumberHint =
  registerPlugin<PhoneNumberHintPluginInterface>('PhoneNumberHint');

export function isNativeCapacitorPlatform(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroidApk(): boolean {
  try {
    return (
      isNativeCapacitorPlatform() && Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

export function isCapacitorPluginAvailable(pluginName: string): boolean {
  try {
    return (
      isNativeCapacitorPlatform() &&
      typeof Capacitor.isPluginAvailable === 'function' &&
      Capacitor.isPluginAvailable(pluginName)
    );
  } catch {
    return false;
  }
}

export function getBackendApiBaseUrl(): string {
  try {
    const raw = String(import.meta.env?.VITE_API_BASE_URL ?? '')
      .trim()
      .replace(/\/+$/, '');
    if (!raw) return '';
    const lower = raw.toLowerCase();
    if (
      lower.includes('ais-pre-') ||
      lower.includes('.supabase.co') ||
      lower.includes('.supabase.in')
    ) {
      return '';
    }
    return raw;
  } catch {
    return '';
  }
}

export function buildBackendApiUrl(path: string): string | null {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getBackendApiBaseUrl();
  if (isNativeCapacitorPlatform() && !base) {
    return null;
  }
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function isNativeAndroidPushEnabled(): boolean {
  try {
    const flagEnabled =
      String(import.meta.env?.VITE_ENABLE_NATIVE_PUSH ?? '')
        .trim()
        .toLowerCase() === 'true';
    const hasGoogleServices =
      typeof __CAPACITOR_GOOGLE_SERVICES_CONFIGURED__ === 'boolean' &&
      __CAPACITOR_GOOGLE_SERVICES_CONFIGURED__;
    return flagEnabled || hasGoogleServices;
  } catch {
    return false;
  }
}

export async function isNativeAndroidFirebaseReady(): Promise<boolean> {
  if (!isNativeAndroidApk()) {
    return false;
  }
  if (!isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.isFirebasePushAvailable();
    return Boolean(res?.available);
  } catch {
    return false;
  }
}

export function isWebPwaStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const standaloneMedia = window.matchMedia?.(
      '(display-mode: standalone)'
    )?.matches;
    const iosStandalone = Boolean(
      (window.navigator as { standalone?: boolean }).standalone
    );
    return Boolean(standaloneMedia || iosStandalone);
  } catch {
    return false;
  }
}

export async function hideNativeSplashScreen(): Promise<void> {
  if (!isCapacitorPluginAvailable('SplashScreen')) return;
  try {
    await SplashScreen.hide();
  } catch {
    // Gracefully ignore when native SplashScreen plugin is already hidden/unavailable
  }
}

export async function unregisterWebViewServiceWorkers(): Promise<void> {
  if (!isNativeCapacitorPlatform() || typeof navigator === 'undefined') return;
  try {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker) return;
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      registrations.map((reg) => reg.unregister().catch(() => false))
    );
  } catch {
    // ignore
  }
}

/**
 * Enables Android WindowManager.LayoutParams.FLAG_SECURE natively via ScreenSecurityPlugin.
 * Strictly reserved for active, non-minimized 1-on-1 Live Video Calls.
 */
export async function enableNativeSecureScreen(): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.enable();
  } catch {
    // Gracefully ignore when plugin is unavailable
  }
}

/**
 * Clears Android WindowManager.LayoutParams.FLAG_SECURE natively via ScreenSecurityPlugin.
 * Active across Login, Dual-PIN Gate, User List, Chats, Voice Calls, Minimized PiP, and Screen Share.
 */
export async function disableNativeSecureScreen(): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.disable();
  } catch {
    // Gracefully ignore when plugin is unavailable
  }
}

/**
 * Toggles Android WindowManager.LayoutParams.FLAG_SECURE natively via ScreenSecurityPlugin.
 */
export async function setNativeSecureScreen(secure: boolean): Promise<void> {
  if (secure) {
    await enableNativeSecureScreen();
  } else {
    await disableNativeSecureScreen();
  }
}

/**
 * Starts/updates or stops the native Android KeepAliveForegroundService + WakeLock + AudioFocus
 * so Quran/Hadith/Qasas audio and Voice/Video call ringing/streaming stay alive when locked.
 */
export async function setNativeBackgroundSession(
  options: NativeBackgroundSessionOptions
): Promise<{ active: boolean; nativeRingtoneActive: boolean }> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return { active: false, nativeRingtoneActive: false };
  }
  try {
    const res = await ScreenSecurity.setBackgroundSessionState(options);
    return {
      active: Boolean(res?.active ?? options.active),
      nativeRingtoneActive: Boolean(res?.nativeRingtoneActive),
    };
  } catch {
    // Gracefully ignore when plugin method is unavailable on older native wrappers
    return { active: false, nativeRingtoneActive: false };
  }
}

/**
 * Routes native Android call audio between Speakerphone and Earpiece via AudioManager
 * (using Android 12+ setCommunicationDevice with legacy setSpeakerphoneOn fallback).
 */
export async function setNativeCallAudioRoute(speaker: boolean): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.setCallAudioRoute({ speaker });
    return Boolean(res?.applied ?? true);
  } catch {
    return false;
  }
}

/**
 * Syncs Supabase auth credentials & userId to native Android KeepAliveForegroundService
 * so incoming calls are detected every 2s even when the app is swiped away / killed.
 * Passing enabled: false clears credentials on logout and stops the standby watcher.
 */
export async function syncNativeCallWatcherSession(options: {
  enabled: boolean;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  userId?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAtMs?: number;
}): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.syncCallWatcherSession(options);
    return Boolean(res?.enabled);
  } catch {
    return false;
  }
}

/**
 * Marks a callId dismissed inside native Android CallSessionPrefs, stops native ringtone
 * & vibration, cancels the WhatsApp-style CallStyle notification, and closes IncomingCallActivity.
 */
export async function markNativeCallDismissed(callId: string): Promise<void> {
  if (!callId || !isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.markCallDismissed({ callId });
  } catch {
    // ignore on older native wrappers
  }
}

function normalizeNativeCallPayload(
  raw: Partial<NativeIncomingCallPayload> | null | undefined
): NativeIncomingCallPayload | null {
  const callId = typeof raw?.callId === 'string' ? raw.callId.trim() : '';
  if (!callId) return null;
  const senderId =
    typeof raw?.senderId === 'string' && raw.senderId.trim()
      ? raw.senderId.trim()
      : null;
  const callerName =
    typeof raw?.callerName === 'string' && raw.callerName.trim()
      ? raw.callerName.trim()
      : null;
  const callerAvatar =
    typeof raw?.callerAvatar === 'string' && raw.callerAvatar.trim()
      ? raw.callerAvatar.trim()
      : null;
  const callType: 'voice' | 'video' =
    raw?.callType === 'voice' ? 'voice' : 'video';
  const action: 'ring' | 'accept' | 'reject' =
    raw?.action === 'accept'
      ? 'accept'
      : raw?.action === 'reject'
        ? 'reject'
        : 'ring';
  return { callId, senderId, callerName, callerAvatar, callType, action };
}

/**
 * Reads & clears any cold-start incoming call payload queued by MainActivity / IncomingCallActivity.
 */
export async function consumePendingNativeIncomingCall(): Promise<NativeIncomingCallPayload | null> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return null;
  }
  try {
    const raw = await ScreenSecurity.consumePendingIncomingCall();
    return normalizeNativeCallPayload(raw);
  } catch {
    return null;
  }
}

/**
 * Subscribes to warm-resume / foreground incoming call events pushed by native Java code.
 */
export async function subscribeNativeIncomingCall(
  listener: (payload: NativeIncomingCallPayload) => void
): Promise<() => void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return () => undefined;
  }
  try {
    const handle = await ScreenSecurity.addListener('nativeIncomingCall', (raw) => {
      const normalized = normalizeNativeCallPayload(raw);
      if (normalized) {
        listener(normalized);
      }
    });
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

function normalizeNativeSafeCheckInPayload(
  raw: Partial<NativeSafeCheckInDeepLinkPayload> | null | undefined
): NativeSafeCheckInDeepLinkPayload | null {
  const rawUrl = typeof raw?.url === 'string' ? raw.url.trim() : '';
  const rawTab = typeof raw?.tab === 'string' ? raw.tab.trim() : '';
  if (!rawUrl && !rawTab) return null;
  const tab: 'family' | 'mine' =
    rawTab === 'mine' || rawUrl.includes('tab=mine') ? 'mine' : 'family';
  const url = rawUrl || `/?openModal=safe-checkin&tab=${tab}`;
  const alertId =
    typeof raw?.alertId === 'string' && raw.alertId.trim()
      ? raw.alertId.trim()
      : null;
  return { url, tab, alertId };
}

export async function consumePendingNativeSafeCheckInDeepLink(): Promise<NativeSafeCheckInDeepLinkPayload | null> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return null;
  }
  try {
    const raw = await ScreenSecurity.consumePendingSafeCheckInDeepLink();
    return normalizeNativeSafeCheckInPayload(raw);
  } catch {
    return null;
  }
}

export async function subscribeNativeSafeCheckInDeepLink(
  listener: (payload: NativeSafeCheckInDeepLinkPayload) => void
): Promise<() => void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return () => undefined;
  }
  try {
    const handle = await ScreenSecurity.addListener(
      'nativeSafeCheckInDeepLink',
      (raw) => {
        const normalized = normalizeNativeSafeCheckInPayload(raw);
        if (normalized) {
          listener(normalized);
        }
      }
    );
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

export async function getNativeCallWakePermissions(): Promise<NativeCallWakePermissions | null> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return null;
  }
  try {
    const res = await ScreenSecurity.getCallWakePermissions();
    return {
      sdkInt: typeof res?.sdkInt === 'number' ? res.sdkInt : 30,
      manufacturer: typeof res?.manufacturer === 'string' ? res.manufacturer : '',
      ignoringBatteryOptimizations:
        res?.ignoringBatteryOptimizations !== false,
      canUseFullScreenIntent: res?.canUseFullScreenIntent !== false,
      notificationsEnabled: res?.notificationsEnabled !== false,
    };
  } catch {
    return null;
  }
}

export async function requestNativeIgnoreBatteryOptimizations(): Promise<{
  opened: boolean;
  alreadyGranted: boolean;
}> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return { opened: false, alreadyGranted: true };
  }
  try {
    const res = await ScreenSecurity.requestIgnoreBatteryOptimizations();
    return {
      opened: Boolean(res?.opened),
      alreadyGranted: Boolean(res?.alreadyGranted),
    };
  } catch {
    return { opened: false, alreadyGranted: false };
  }
}

export async function openNativeFullScreenIntentSettings(): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.openFullScreenIntentSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function openNativeAppNotificationSettings(): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.openAppNotificationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function openNativeAppLocationSettings(): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.openAppLocationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

/**
 * Native Android Background Playlist Engine (MediaPlayer + MediaSession + TextToSpeech)
 */
export function isNativeAudioPlayerAvailable(): boolean {
  return (
    isNativeAndroidApk() && isCapacitorPluginAvailable('NativeAudioPlayer')
  );
}

export async function playNativeAudioPlaylist(options: {
  tracks?: NativePlaylistTrack[];
  urls?: string[];
  titles?: string[];
  startIndex?: number;
  surahNumber?: number;
  surahName?: string;
  loopMode?: 'off' | 'ayah' | 'surah';
  playbackRate?: number;
  solo?: boolean;
}): Promise<boolean> {
  if (!isNativeAudioPlayerAvailable()) return false;
  try {
    const res = await NativeAudioPlayer.playPlaylist(options);
    return Boolean(res?.started);
  } catch {
    return false;
  }
}

export async function pauseNativeAudioPlaylist(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.pause();
  } catch {
    // ignore
  }
}

export async function resumeNativeAudioPlaylist(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.resume();
  } catch {
    // ignore
  }
}

export async function stopNativeAudioPlaylist(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.stop();
  } catch {
    // ignore
  }
}

export async function nextNativeAudioTrack(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.next();
  } catch {
    // ignore
  }
}

export async function prevNativeAudioTrack(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.previous();
  } catch {
    // ignore
  }
}

export async function setNativeAudioSpeed(rate: number): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.setPlaybackRate({ rate });
  } catch {
    // ignore
  }
}

export async function setNativeAudioLoopMode(
  loopMode: 'off' | 'ayah' | 'surah'
): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.setLoopMode({ loopMode });
  } catch {
    // ignore
  }
}

export async function getNativeAudioPlaybackState(): Promise<NativePlaylistStateEvent | null> {
  if (!isNativeAudioPlayerAvailable()) return null;
  try {
    return await NativeAudioPlayer.getPlaybackState();
  } catch {
    return null;
  }
}

export async function subscribeNativeAudioPlaylistState(
  listener: (state: NativePlaylistStateEvent) => void
): Promise<() => void> {
  if (!isNativeAudioPlayerAvailable()) return () => undefined;
  try {
    const handle = await NativeAudioPlayer.addListener(
      'playbackStateChanged',
      listener
    );
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

/**
 * Native Android Text-To-Speech Plugin (Hindi hi-IN + English fallback + Foreground KeepAlive)
 */
export function isNativeTtsAvailable(): boolean {
  return isNativeCapacitorPlatform() && isCapacitorPluginAvailable('NativeTTS');
}

export async function speakNativeTts(options: {
  text: string;
  lang?: string;
  rate?: number;
  pitch?: number;
  keepAlive?: boolean;
  title?: string;
  subtitle?: string;
}): Promise<{ completed: boolean; aborted: boolean }> {
  if (!isNativeTtsAvailable()) {
    return { completed: false, aborted: false };
  }
  try {
    const res = await NativeTTS.speak(options);
    return {
      completed: Boolean(res?.completed),
      aborted: Boolean(res?.aborted),
    };
  } catch {
    return { completed: false, aborted: false };
  }
}

export async function stopNativeTts(): Promise<void> {
  if (!isNativeTtsAvailable()) return;
  try {
    await NativeTTS.stop();
  } catch {
    // ignore
  }
}

export async function checkNativeTtsAvailability(): Promise<{
  available: boolean;
  hindiAvailable: boolean;
  englishAvailable: boolean;
}> {
  if (!isNativeTtsAvailable()) {
    return { available: false, hindiAvailable: false, englishAvailable: false };
  }
  try {
    const res = await NativeTTS.isAvailable();
    return {
      available: Boolean(res?.available),
      hindiAvailable: Boolean(res?.hindiAvailable),
      englishAvailable: Boolean(res?.englishAvailable),
    };
  } catch {
    return { available: false, hindiAvailable: false, englishAvailable: false };
  }
}

function blobToBase64String(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode file data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read media blob.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves downloaded photos, videos, voice notes, PDFs, or documents directly to Android MediaStore
 * (Pictures/FamilyDeenChat for photos, Downloads/FamilyDeenChat for PDFs/docs/audio/video)
 * because Android WebView does not support <a download="blob:..."> natively.
 */
export async function saveNativeMediaToDevice(
  blob: Blob,
  fileName: string,
  mimeType?: string,
  category?: NativePublicFileCategory
): Promise<{
  saved: boolean;
  fileName?: string;
  cacheFileName?: string;
  mimeType?: string;
  category?: NativePublicFileCategory;
  folderLabel?: string;
  location?: string;
  savedToPublic?: boolean;
  bytesWritten?: number;
  canOpen?: boolean;
  contentUri?: string;
  error?: string;
}> {
  if (!isNativeAndroidApk()) {
    return { saved: false };
  }
  const resolvedMime = mimeType || blob.type || 'application/octet-stream';

  if (isCapacitorPluginAvailable('PdfDownload')) {
    try {
      const base64Data = await blobToBase64String(blob);
      const res = await saveFileToPublicStorage(base64Data, fileName, {
        mimeType: resolvedMime,
        category,
        showToast: false,
      });
      if (res.ok) {
        return {
          saved: true,
          fileName: res.fileName,
          cacheFileName: res.cacheFileName,
          mimeType: res.mimeType,
          category: res.category,
          folderLabel: res.folderLabel,
          location: res.location,
          savedToPublic: res.savedToPublic,
          bytesWritten: res.bytesWritten,
          canOpen: res.canOpen,
          contentUri: res.contentUri,
        };
      }
      return { saved: false, error: res.error };
    } catch {
      return { saved: false, error: 'Could not save file to device storage.' };
    }
  }

  if (!isCapacitorPluginAvailable('ScreenSecurity')) {
    return { saved: false };
  }
  try {
    const base64Data = await blobToBase64String(blob);
    const res = await ScreenSecurity.saveMediaToDownloads({
      base64Data,
      fileName,
      mimeType: resolvedMime,
    });
    return {
      saved: Boolean(res?.saved),
      fileName,
      mimeType: resolvedMime,
      location: res?.location,
      savedToPublic: Boolean(res?.saved),
      canOpen: false,
    };
  } catch {
    return { saved: false };
  }
}

export async function registerCapacitorBackButton(
  onBackPressed: () => void
): Promise<() => void> {
  if (!isCapacitorPluginAvailable('App')) {
    return () => undefined;
  }
  try {
    const handle = await CapacitorApp.addListener('backButton', () => {
      try {
        onBackPressed();
      } catch {
        // Ignore handler runtime error inside native listener
      }
    });
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

export async function registerCapacitorAppStateChange(
  onStateChange: (isActive: boolean) => void
): Promise<() => void> {
  if (!isCapacitorPluginAvailable('App')) {
    return () => undefined;
  }
  try {
    const handle = await CapacitorApp.addListener(
      'appStateChange',
      ({ isActive }) => {
        try {
          onStateChange(Boolean(isActive));
        } catch {
          // Ignore handler runtime error inside native listener
        }
      }
    );
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

export const PASSWORD_RESET_DEEP_LINK = 'familydeenchat://reset-password';

export function getPasswordResetRedirectUrl(): string {
  if (isNativeAndroidApk()) {
    return PASSWORD_RESET_DEEP_LINK;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return PASSWORD_RESET_DEEP_LINK;
}

export async function registerNativeAppUrlOpenListener(
  onUrl: (url: string) => void
): Promise<() => void> {
  if (!isCapacitorPluginAvailable('App')) {
    return () => undefined;
  }
  let active = true;
  let lastUrl = '';
  let lastDispatchedAt = 0;

  const dispatchOnce = (rawUrl?: string | null) => {
    if (!active || !rawUrl || typeof rawUrl !== 'string') return;
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const now = Date.now();
    if (trimmed === lastUrl && now - lastDispatchedAt < 15_000) {
      return;
    }
    lastUrl = trimmed;
    lastDispatchedAt = now;
    try {
      onUrl(trimmed);
    } catch {
      // Ignore handler errors inside native URL listener
    }
  };

  try {
    const handle = await CapacitorApp.addListener('appUrlOpen', (event) => {
      dispatchOnce(event?.url);
    });

    // Also inspect cold-start launch URL when user taps a reset link while the app was closed
    void CapacitorApp.getLaunchUrl()
      .then((launch) => {
        dispatchOnce(launch?.url);
      })
      .catch(() => undefined);

    return () => {
      active = false;
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

export function exitCapacitorApp(): void {
  if (!isCapacitorPluginAvailable('App')) return;
  try {
    void CapacitorApp.exitApp().catch(() => undefined);
  } catch {
    // ignore
  }
}

export function openExternalUrlSafely(rawUrl: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const parsed = new URL(rawUrl, window.location.href);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:' && parsed.protocol !== 'tel:' && parsed.protocol !== 'mailto:') {
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = parsed.href;
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } catch {
    // Ignore malformed external URLs
  }
}

export async function getCapacitorCurrentPosition(options?: {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
}): Promise<{
  latitude: number;
  longitude: number;
  accuracy: number;
} | null> {
  if (!isCapacitorPluginAvailable('Geolocation')) return null;
  try {
    const perm = await CapacitorGeolocation.checkPermissions();
    if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
      const requested = await CapacitorGeolocation.requestPermissions();
      if (
        requested.location !== 'granted' &&
        requested.coarseLocation !== 'granted'
      ) {
        return null;
      }
    }

    const extractCoords = (
      pos: { coords?: { latitude?: number; longitude?: number; accuracy?: number } } | null | undefined
    ) => {
      if (
        typeof pos?.coords?.latitude === 'number' &&
        typeof pos?.coords?.longitude === 'number'
      ) {
        return {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy)
            ? Number(pos.coords.accuracy)
            : 0,
        };
      }
      return null;
    };

    try {
      const pos = await CapacitorGeolocation.getCurrentPosition({
        enableHighAccuracy: options?.enableHighAccuracy ?? true,
        timeout: options?.timeout ?? 9000,
        maximumAge: options?.maximumAge ?? 15000,
      });
      const extracted = extractCoords(pos);
      if (extracted) return extracted;
    } catch {
      // Fall through to cached/network coarse fix indoors
    }

    if (options?.enableHighAccuracy !== false) {
      try {
        const fallbackPos = await CapacitorGeolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 6500,
          maximumAge: Math.max(options?.maximumAge ?? 15000, 60_000),
        });
        const extracted = extractCoords(fallbackPos);
        if (extracted) return extracted;
      } catch {
        // Ignore fallback failure
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface CapacitorPrecisePositionResult {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  approximateOnly: boolean;
  permissionDenied: boolean;
  error: string | null;
}

export async function getCapacitorPrecisePosition(options?: {
  targetAccuracyMeters?: number;
  maxWaitMs?: number;
  coarseRejectMeters?: number;
  onProgress?: (fix: {
    latitude: number;
    longitude: number;
    accuracy: number;
  }) => void;
}): Promise<CapacitorPrecisePositionResult> {
  if (!isCapacitorPluginAvailable('Geolocation')) {
    return {
      latitude: null,
      longitude: null,
      accuracy: null,
      approximateOnly: false,
      permissionDenied: false,
      error: 'Native geolocation plugin is unavailable.',
    };
  }

  try {
    let perm = await CapacitorGeolocation.checkPermissions();
    if (perm.location !== 'granted') {
      try {
        perm = await CapacitorGeolocation.requestPermissions({
          permissions: ['location'],
        });
      } catch {
        // Keep current permission status if re-request throws
      }
    }

    if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
      return {
        latitude: null,
        longitude: null,
        accuracy: null,
        approximateOnly: false,
        permissionDenied: true,
        error:
          'Location permission was denied. Allow Precise Location in App Settings.',
      };
    }

    // Android 12+ Approximate-only mode: warn caller instead of silently returning coarse coordinates
    if (perm.location !== 'granted' && perm.coarseLocation === 'granted') {
      let approxCoords: {
        latitude: number;
        longitude: number;
        accuracy: number;
      } | null = null;
      try {
        const pos = await CapacitorGeolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 5000,
          maximumAge: 0,
        });
        if (
          typeof pos?.coords?.latitude === 'number' &&
          typeof pos?.coords?.longitude === 'number'
        ) {
          approxCoords = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy)
              ? Math.max(1, Math.round(pos.coords.accuracy))
              : 500,
          };
        }
      } catch {
        // ignore approximate fetch failure
      }
      return {
        latitude: approxCoords?.latitude ?? null,
        longitude: approxCoords?.longitude ?? null,
        accuracy: approxCoords?.accuracy ?? null,
        approximateOnly: true,
        permissionDenied: false,
        error:
          'Only Approximate location is granted. Enable Precise Location in App Settings for an exact GPS pinpoint.',
      };
    }

    const targetAccuracy = options?.targetAccuracyMeters ?? 30;
    const maxWaitMs = options?.maxWaitMs ?? 9500;
    const coarseRejectMeters = options?.coarseRejectMeters ?? 150;

    return await new Promise<CapacitorPrecisePositionResult>((resolve) => {
      let settled = false;
      let watchId: string | null = null;
      let bestFix: {
        latitude: number;
        longitude: number;
        accuracy: number;
      } | null = null;
      let bestNonCoarseFix: {
        latitude: number;
        longitude: number;
        accuracy: number;
      } | null = null;

      const finish = (result: CapacitorPrecisePositionResult) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (watchId !== null) {
          const idToClear = watchId;
          watchId = null;
          void CapacitorGeolocation.clearWatch({ id: idToClear }).catch(
            () => undefined
          );
        }
        resolve(result);
      };

      const timer = window.setTimeout(() => {
        const chosen = bestNonCoarseFix || bestFix;
        if (chosen) {
          finish({
            latitude: chosen.latitude,
            longitude: chosen.longitude,
            accuracy: chosen.accuracy,
            approximateOnly: false,
            permissionDenied: false,
            error: null,
          });
        } else {
          finish({
            latitude: null,
            longitude: null,
            accuracy: null,
            approximateOnly: false,
            permissionDenied: false,
            error:
              'Could not lock GPS signal yet. Ensure Device Location is ON and retry.',
          });
        }
      }, maxWaitMs);

      void CapacitorGeolocation.watchPosition(
        {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0,
          minimumUpdateInterval: 500,
          interval: 1000,
          enableLocationFallback: true,
        },
        (pos, err) => {
          if (settled) return;
          if (err && !pos) {
            return;
          }
          if (
            pos &&
            typeof pos.coords?.latitude === 'number' &&
            typeof pos.coords?.longitude === 'number' &&
            Number.isFinite(pos.coords.latitude) &&
            Number.isFinite(pos.coords.longitude)
          ) {
            const acc = Number.isFinite(pos.coords.accuracy)
              ? Math.max(1, Math.round(pos.coords.accuracy))
              : 999;
            const fix = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: acc,
            };
            if (!bestFix || acc < bestFix.accuracy) {
              bestFix = fix;
            }
            if (acc <= coarseRejectMeters && (!bestNonCoarseFix || acc < bestNonCoarseFix.accuracy)) {
              bestNonCoarseFix = fix;
            }
            options?.onProgress?.(fix);
            if (acc <= targetAccuracy) {
              finish({
                latitude: fix.latitude,
                longitude: fix.longitude,
                accuracy: fix.accuracy,
                approximateOnly: false,
                permissionDenied: false,
                error: null,
              });
            }
          }
        }
      )
        .then((id) => {
          if (settled) {
            void CapacitorGeolocation.clearWatch({ id }).catch(() => undefined);
          } else {
            watchId = id;
          }
        })
        .catch(() => {
          finish({
            latitude: null,
            longitude: null,
            accuracy: null,
            approximateOnly: false,
            permissionDenied: false,
            error:
              'Unable to start GPS tracking. Enable Precise Location in App Settings.',
          });
        });
    });
  } catch {
    return {
      latitude: null,
      longitude: null,
      accuracy: null,
      approximateOnly: false,
      permissionDenied: false,
      error: 'Unable to access native GPS location.',
    };
  }
}

async function ensureNativeAndroidNotificationChannels(): Promise<void> {
  if (!isCapacitorPluginAvailable('PushNotifications')) return;
  try {
    try {
      await CapacitorPushNotifications.createChannel({
        id: 'family_deen_calls',
        name: 'Incoming Family Calls',
        description: 'High-priority ringing alerts for voice and video calls',
        importance: 5,
        visibility: 1,
        vibration: true,
        lights: true,
      });
    } catch {
      await CapacitorPushNotifications.createChannel({
        id: 'family_deen_calls',
        name: 'Incoming Family Calls',
        description: 'High-priority ringing alerts for voice and video calls',
        importance: 4,
        visibility: 1,
        vibration: true,
        lights: true,
      });
    }
    await CapacitorPushNotifications.createChannel({
      id: 'family_deen_messages',
      name: 'Family Messages & Alerts',
      description: 'Real-time family messages, safe check-ins, and requests',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
    });
    await CapacitorPushNotifications.createChannel({
      id: 'family_deen_safe_checkin_v1',
      name: 'Safe Check-In & Check-Out Alerts',
      description:
        'Audible alerts when family members start Safe Check-In, Check-Out Journey, or confirm safety',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
    });
    await CapacitorPushNotifications.createChannel({
      id: 'fdc_sos_alarm_v2',
      name: 'SOS & Safety Alarms',
      description: 'Full-volume emergency SOS and overdue check-in siren alerts',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
    });
  } catch {
    // Ignore channel creation error on unsupported Android APIs
  }
}

export async function showNativeAndroidTestNotification(options: {
  title: string;
  body: string;
}): Promise<{ triggered: boolean; channelId?: string; reason?: string }> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return {
      triggered: false,
      reason: 'Native Android notification plugin unavailable.',
    };
  }
  try {
    const res = await ScreenSecurity.showTestNotification({
      title: options.title,
      body: options.body,
    });
    return {
      triggered: Boolean(res?.triggered),
      channelId: res?.channelId,
      reason: res?.reason,
    };
  } catch (err) {
    return {
      triggered: false,
      reason:
        err instanceof Error
          ? err.message
          : 'Failed to trigger native Android test notification.',
    };
  }
}

export async function getNativeAndroidPushPermissionStatus(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('PushNotifications')) {
    return 'unsupported';
  }
  try {
    const status = await CapacitorPushNotifications.checkPermissions();
    if (status.receive === 'granted') return 'granted';
    if (status.receive === 'denied') return 'denied';
    return 'default';
  } catch {
    return 'unsupported';
  }
}

export async function registerNativeAndroidPushToken(): Promise<{
  permission: 'granted' | 'denied' | 'default';
  token: string | null;
  error: string | null;
  skipped?: boolean;
}> {
  if (!isNativeAndroidApk()) {
    return {
      permission: 'default',
      token: null,
      error: null,
      skipped: true,
    };
  }

  if (!isCapacitorPluginAvailable('PushNotifications')) {
    return {
      permission: 'default',
      token: null,
      error: null,
      skipped: true,
    };
  }

  try {
    // Strictly block any call to @capacitor/push-notifications unless FirebaseApp is
    // actually initialized from google-services.json at runtime.
    const firebaseReady = await isNativeAndroidFirebaseReady();
    if (!firebaseReady) {
      return {
        permission: 'default',
        token: null,
        error: null,
        skipped: true,
      };
    }

    await ensureNativeAndroidNotificationChannels();

    let status = await CapacitorPushNotifications.checkPermissions();
    if (
      status.receive === 'prompt' ||
      status.receive === 'prompt-with-rationale'
    ) {
      status = await CapacitorPushNotifications.requestPermissions();
    }
    if (status.receive !== 'granted') {
      return {
        permission: status.receive === 'denied' ? 'denied' : 'default',
        token: null,
        error: 'Android notification permission was not granted.',
      };
    }

    return await new Promise((resolve) => {
      let settled = false;
      let timer: number | null = null;
      const cleanupHandles: Array<{ remove: () => Promise<void> }> = [];

      const finish = (result: {
        permission: 'granted' | 'denied' | 'default';
        token: string | null;
        error: string | null;
        skipped?: boolean;
      }) => {
        if (settled) return;
        settled = true;
        if (timer !== null && typeof window !== 'undefined') {
          window.clearTimeout(timer);
        }
        for (const h of cleanupHandles) {
          try {
            void h.remove().catch(() => undefined);
          } catch {
            // ignore
          }
        }
        resolve(result);
      };

      if (typeof window !== 'undefined') {
        timer = window.setTimeout(() => {
          finish({
            permission: 'granted',
            token: null,
            error:
              'Native FCM registration timed out (ensure google-services.json is configured in the Android project).',
          });
        }, 7000);
      }

      void Promise.all([
        CapacitorPushNotifications.addListener('registration', (tok) => {
          finish({
            permission: 'granted',
            token: tok?.value || null,
            error: tok?.value ? null : 'Empty native FCM token.',
          });
        }),
        CapacitorPushNotifications.addListener('registrationError', (err) => {
          finish({
            permission: 'granted',
            token: null,
            error:
              typeof err?.error === 'string'
                ? err.error
                : 'Native FCM registration failed.',
          });
        }),
      ])
        .then((handles) => {
          cleanupHandles.push(...handles);
          return CapacitorPushNotifications.register();
        })
        .catch((err) => {
          finish({
            permission: 'granted',
            token: null,
            error:
              err instanceof Error
                ? err.message
                : 'Native PushNotifications.register() failed.',
          });
        });
    });
  } catch (err) {
    return {
      permission: 'default',
      token: null,
      error:
        err instanceof Error
          ? err.message
          : 'Native push notification setup failed.',
    };
  }
}

export interface NativePushPayload {
  title?: string;
  body?: string;
  data?: Record<string, string>;
}

export async function subscribeNativeAndroidPushEvents(callbacks: {
  onNotificationReceived?: (payload: NativePushPayload) => void;
  onNotificationTapped?: (payload: NativePushPayload) => void;
}): Promise<() => void> {
  if (!(await isNativeAndroidFirebaseReady())) {
    return () => undefined;
  }
  if (!isCapacitorPluginAvailable('PushNotifications')) {
    return () => undefined;
  }

  const handles: Array<{ remove: () => Promise<void> }> = [];
  const normalizeData = (raw: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (v !== undefined && v !== null) {
          out[k] = String(v);
        }
      }
    }
    return out;
  };

  try {
    if (callbacks.onNotificationReceived) {
      const h = await CapacitorPushNotifications.addListener(
        'pushNotificationReceived',
        (notif) => {
          callbacks.onNotificationReceived?.({
            title: notif?.title,
            body: notif?.body,
            data: normalizeData(notif?.data),
          });
        }
      );
      handles.push(h);
    }

    if (callbacks.onNotificationTapped) {
      const h = await CapacitorPushNotifications.addListener(
        'pushNotificationActionPerformed',
        (action) => {
          const notif = action?.notification;
          callbacks.onNotificationTapped?.({
            title: notif?.title,
            body: notif?.body,
            data: normalizeData(notif?.data),
          });
        }
      );
      handles.push(h);
    }
  } catch {
    // Non-fatal listener attachment guard
  }

  return () => {
    for (const h of handles) {
      try {
        void h.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    }
  };
}

export interface NativeScreenShareSession {
  stream: MediaStream;
  track: MediaStreamTrack;
  audioTrack: MediaStreamTrack | null;
  audioActive: boolean;
  setShareAudioEnabled: (enabled: boolean) => Promise<boolean>;
  stop: () => Promise<void>;
}

interface CanvasCaptureTrackLike extends MediaStreamTrack {
  requestFrame?: () => void;
}

function base64ToJpegBlob(base64: string): Blob {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/jpeg' });
}

function toEvenDimension(value: number, fallback: number): number {
  const n = Number.isFinite(value) && value >= 64 ? Math.round(value) : fallback;
  return Math.max(2, n & ~1);
}

/**
 * True when running inside the native Android APK with NativeScreenShare (MediaProjection) compiled in.
 */
export function isNativeScreenShareAvailable(): boolean {
  return (
    isNativeAndroidApk() && isCapacitorPluginAvailable('NativeScreenShare')
  );
}

/**
 * Safely releases any active Android MediaProjection foreground service session.
 */
export async function stopNativeScreenShare(): Promise<void> {
  if (!isNativeScreenShareAvailable()) return;
  try {
    await NativeScreenShare.stop();
  } catch {
    // ignore if already stopped or older native wrapper
  }
}

/**
 * Requests Android MediaProjection consent via NativeScreenSharePlugin and pumps live
 * captured frames into an offscreen HTMLCanvasElement MediaStreamTrack ready for WebRTC
 * RTCRtpSender.replaceTrack() or RTCPeerConnection.addTrack().
 */
export async function startNativeScreenShareStream(options?: {
  maxDimension?: number;
  fps?: number;
  quality?: number;
  shareAudio?: boolean;
  onSystemStopped?: (reason: string) => void;
}): Promise<NativeScreenShareSession> {
  if (!isNativeScreenShareAvailable()) {
    throw new Error('Native Android screen sharing is unavailable on this build.');
  }
  if (typeof document === 'undefined') {
    throw new Error('Document unavailable for screen capture canvas.');
  }

  const maxDimension = options?.maxDimension ?? 960;
  const fps = options?.fps ?? 12;
  const quality = options?.quality ?? 70;
  const shareAudio = options?.shareAudio !== false;

  let disposed = false;
  let decoding = false;
  let queuedFrame: NativeScreenShareFrameEvent | null = null;
  let frameHandle: { remove: () => Promise<void> } | null = null;
  let audioHandle: { remove: () => Promise<void> } | null = null;
  let stopHandle: { remove: () => Promise<void> } | null = null;
  let audioPlayer: NativePcmAudioTrackPlayer | null = null;
  let heartbeatTimer: number | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let captureTrack: CanvasCaptureTrackLike | null = null;
  let stopTriggeredByUser = false;

  const cleanupLocalOnly = () => {
    if (disposed) return;
    disposed = true;
    queuedFrame = null;
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (frameHandle) {
      const h = frameHandle;
      frameHandle = null;
      try {
        void h.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    }
    if (audioHandle) {
      const h = audioHandle;
      audioHandle = null;
      try {
        void h.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    }
    if (audioPlayer) {
      const p = audioPlayer;
      audioPlayer = null;
      try {
        p.dispose();
      } catch {
        // ignore
      }
    }
    if (stopHandle) {
      const h = stopHandle;
      stopHandle = null;
      try {
        void h.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    }
    if (captureTrack) {
      const t = captureTrack;
      captureTrack = null;
      try {
        t.stop();
      } catch {
        // ignore
      }
    }
    if (canvas) {
      try {
        canvas.width = 2;
        canvas.height = 2;
      } catch {
        // ignore
      }
      canvas = null;
      ctx = null;
    }
  };

  const drawFrame = async (frame: NativeScreenShareFrameEvent) => {
    if (disposed || !canvas || !ctx || !frame.data) return;
    const seq = typeof frame.seq === 'number' ? frame.seq : 0;

    try {
      const blob = base64ToJpegBlob(frame.data);
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(blob);
        try {
          if (disposed || !canvas || !ctx) return;
          const nextW = toEvenDimension(frame.width || bitmap.width, canvas.width);
          const nextH = toEvenDimension(frame.height || bitmap.height, canvas.height);
          if (canvas.width !== nextW || canvas.height !== nextH) {
            canvas.width = nextW;
            canvas.height = nextH;
          }
          ctx.drawImage(bitmap, 0, 0, nextW, nextH);
          captureTrack?.requestFrame?.();
        } finally {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        }
      } else {
        const url = URL.createObjectURL(blob);
        try {
          await new Promise<void>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              if (!disposed && canvas && ctx) {
                const nextW = toEvenDimension(
                  frame.width || img.naturalWidth,
                  canvas.width
                );
                const nextH = toEvenDimension(
                  frame.height || img.naturalHeight,
                  canvas.height
                );
                if (canvas.width !== nextW || canvas.height !== nextH) {
                  canvas.width = nextW;
                  canvas.height = nextH;
                }
                ctx.drawImage(img, 0, 0, nextW, nextH);
                captureTrack?.requestFrame?.();
              }
              resolve();
            };
            img.onerror = () => reject(new Error('Frame decode error'));
            img.src = url;
          });
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    } catch {
      // Skip occasional corrupt/interrupted frame cleanly
    } finally {
      if (!disposed && seq > 0) {
        void NativeScreenShare.ackFrame({ seq }).catch(() => undefined);
      }
    }
  };

  const pumpQueue = () => {
    if (disposed || decoding || !queuedFrame) return;
    const next = queuedFrame;
    queuedFrame = null;
    decoding = true;
    void drawFrame(next).finally(() => {
      decoding = false;
      if (!disposed && queuedFrame) {
        pumpQueue();
      }
    });
  };

  // Attach listeners before start() so the initial MediaProjection frame & early revoke are never missed
  frameHandle = await NativeScreenShare.addListener('screenFrame', (ev) => {
    if (disposed || !ev?.data) return;
    queuedFrame = ev;
    if (canvas && ctx) {
      pumpQueue();
    }
  });

  audioHandle = await NativeScreenShare.addListener('screenAudio', (ev) => {
    if (disposed || !ev?.data || !audioPlayer) return;
    audioPlayer.pushChunk(
      ev.data,
      typeof ev.sampleRate === 'number' ? ev.sampleRate : 24000,
      typeof ev.channels === 'number' ? ev.channels : 1
    );
  });

  stopHandle = await NativeScreenShare.addListener('screenShareStopped', (ev) => {
    if (disposed) return;
    const reason = typeof ev?.reason === 'string' ? ev.reason : 'stopped';
    cleanupLocalOnly();
    if (!stopTriggeredByUser) {
      options?.onSystemStopped?.(reason);
    }
  });

  let startRes: {
    started?: boolean;
    audioActive?: boolean;
    width?: number;
    height?: number;
  };
  try {
    startRes = await NativeScreenShare.start({
      maxDimension,
      fps,
      quality,
      shareAudio,
    });
  } catch (err) {
    cleanupLocalOnly();
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const msg =
      err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : String(err || '');
    if (
      code.toUpperCase() === 'CANCELLED' ||
      /cancel|denied|not granted/i.test(msg)
    ) {
      const cancelErr = new Error(msg || 'Screen share cancelled');
      cancelErr.name = 'NotAllowedError';
      throw cancelErr;
    }
    throw err;
  }

  if (disposed || !startRes?.started) {
    cleanupLocalOnly();
    await stopNativeScreenShare();
    throw new Error('Android screen share did not start.');
  }

  const initW = toEvenDimension(startRes.width || 540, 540);
  const initH = toEvenDimension(startRes.height || 960, 960);

  canvas = document.createElement('canvas');
  canvas.width = initW;
  canvas.height = initH;
  ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!ctx) {
    cleanupLocalOnly();
    await stopNativeScreenShare();
    throw new Error('Could not initialize 2D canvas for screen sharing.');
  }

  // Paint initial dark frame so WebRTC encoder starts cleanly before first screen redraw
  ctx.fillStyle = '#0B141A';
  ctx.fillRect(0, 0, initW, initH);

  const captureStreamFn = (
    canvas as HTMLCanvasElement & {
      captureStream?: (frameRate?: number) => MediaStream;
    }
  ).captureStream;
  if (typeof captureStreamFn !== 'function') {
    cleanupLocalOnly();
    await stopNativeScreenShare();
    throw new Error('Canvas captureStream is not supported in this WebView.');
  }

  const stream = captureStreamFn.call(canvas, fps);
  const track = stream.getVideoTracks()[0] as CanvasCaptureTrackLike | undefined;
  if (!track) {
    cleanupLocalOnly();
    await stopNativeScreenShare();
    throw new Error('Could not create video track from screen capture canvas.');
  }
  captureTrack = track;

  // Render any frame that arrived right before canvas initialized
  if (queuedFrame) {
    pumpQueue();
  } else {
    captureTrack.requestFrame?.();
  }

  // Gentle 1fps heartbeat keeps WebRTC encoder alive on static screens & backgrounded apps
  heartbeatTimer = window.setInterval(() => {
    if (disposed || !captureTrack) return;
    try {
      captureTrack.requestFrame?.();
    } catch {
      // ignore
    }
  }, 1000);

  let nativeAudioActive = startRes.audioActive === true;
  if (nativeAudioActive) {
    audioPlayer = createNativePcmAudioTrackPlayer(24000, !shareAudio);
  }
  const initialAudioTrack = audioPlayer?.getTrack() ?? null;
  if (!initialAudioTrack) {
    nativeAudioActive = false;
  }

  const sessionObj: NativeScreenShareSession = {
    stream,
    track,
    audioTrack: initialAudioTrack,
    audioActive: nativeAudioActive,
    setShareAudioEnabled: async (enabled: boolean): Promise<boolean> => {
      if (disposed) return false;
      if (enabled && !audioPlayer) {
        audioPlayer = createNativePcmAudioTrackPlayer(24000, false);
        sessionObj.audioTrack = audioPlayer?.getTrack() ?? null;
      }
      audioPlayer?.setMuted(!enabled);
      try {
        const res = await NativeScreenShare.setShareAudioEnabled({ enabled });
        let isAudioLive = res?.audioActive === true;
        if (enabled && !isAudioLive && !disposed) {
          await new Promise((r) => window.setTimeout(r, 140));
          if (!disposed) {
            const activeCheck = await NativeScreenShare.isActive().catch(
              () => null
            );
            if (activeCheck?.audioActive === true) {
              isAudioLive = true;
            }
          }
        }
        nativeAudioActive = isAudioLive && Boolean(sessionObj.audioTrack);
        sessionObj.audioActive = nativeAudioActive;
      } catch {
        // Older native wrapper without setShareAudioEnabled — local mute already applied
      }
      return sessionObj.audioActive;
    },
    stop: async () => {
      stopTriggeredByUser = true;
      cleanupLocalOnly();
      await stopNativeScreenShare();
    },
  };

  return sessionObj;
}

/**
 * True when running inside the native Android APK with AppUpdater compiled in.
 */
export function isNativeAppUpdaterAvailable(): boolean {
  return isNativeAndroidApk() && isCapacitorPluginAvailable('AppUpdater');
}

export async function subscribeNativeAppUpdateProgress(
  listener: (event: NativeAppUpdateProgressEvent) => void
): Promise<() => void> {
  if (!isNativeAppUpdaterAvailable()) {
    return () => undefined;
  }
  try {
    const handle = await AppUpdater.addListener('updateProgress', (raw) => {
      const status: NativeAppUpdateStatus =
        raw?.status === 'verifying' ||
        raw?.status === 'installing' ||
        raw?.status === 'install_cancelled' ||
        raw?.status === 'permission_required' ||
        raw?.status === 'cancelled' ||
        raw?.status === 'error'
          ? raw.status
          : 'downloading';
      const progress =
        typeof raw?.progress === 'number' && Number.isFinite(raw.progress)
          ? Math.max(0, Math.min(100, Math.round(raw.progress)))
          : 0;
      const downloadedBytes =
        typeof raw?.downloadedBytes === 'number' &&
        Number.isFinite(raw.downloadedBytes)
          ? Math.max(0, raw.downloadedBytes)
          : 0;
      const totalBytes =
        typeof raw?.totalBytes === 'number' && Number.isFinite(raw.totalBytes)
          ? Math.max(0, raw.totalBytes)
          : 0;
      listener({
        status,
        progress,
        downloadedBytes,
        totalBytes,
        message: typeof raw?.message === 'string' ? raw.message : undefined,
      });
    });
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

export async function startNativeApkDownloadAndInstall(options: {
  url: string;
  expectedBytes?: number;
}): Promise<{ started: boolean; alreadyRunning?: boolean }> {
  if (!isNativeAppUpdaterAvailable()) {
    return { started: false };
  }
  const res = await AppUpdater.downloadAndInstall(options);
  return {
    started: Boolean(res?.started),
    alreadyRunning: Boolean(res?.alreadyRunning),
  };
}

export async function cancelNativeApkDownload(): Promise<void> {
  if (!isNativeAppUpdaterAvailable()) return;
  try {
    await AppUpdater.cancelDownload();
  } catch {
    // ignore
  }
}

export async function canRequestNativePackageInstalls(): Promise<boolean> {
  if (!isNativeAppUpdaterAvailable()) return false;
  try {
    const res = await AppUpdater.canRequestPackageInstalls();
    return Boolean(res?.allowed);
  } catch {
    return false;
  }
}

export async function openNativeInstallPermissionSettings(): Promise<boolean> {
  if (!isNativeAppUpdaterAvailable()) return false;
  try {
    const res = await AppUpdater.openInstallPermissionSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function openNativeAppDetailsSettings(): Promise<boolean> {
  if (!isNativeAppUpdaterAvailable()) return false;
  try {
    const res = await AppUpdater.openAppDetailsSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function getNativeAppUpdaterSdkInt(): Promise<number | null> {
  if (!isNativeAppUpdaterAvailable()) return null;
  try {
    const res = await AppUpdater.isSupported();
    return typeof res?.sdkInt === 'number' && Number.isFinite(res.sdkInt)
      ? res.sdkInt
      : null;
  } catch {
    return null;
  }
}

export async function installDownloadedNativeApk(): Promise<{
  launched: boolean;
  needsPermission: boolean;
  missingFile?: boolean;
  error?: string;
}> {
  if (!isNativeAppUpdaterAvailable()) {
    return { launched: false, needsPermission: false };
  }
  try {
    const res = await AppUpdater.installDownloadedApk();
    return {
      launched: Boolean(res?.launched),
      needsPermission: Boolean(res?.needsPermission),
      missingFile: Boolean(res?.missingFile),
      error: typeof res?.error === 'string' ? res.error : undefined,
    };
  } catch {
    return {
      launched: false,
      needsPermission: false,
      error: 'Could not open Android package installer.',
    };
  }
}

let cachedNativeHardwareInfo: NativeDeviceHardwareInfo | null = null;
let cachedNativeHardwareFetchedAtMs = 0;
const NATIVE_HARDWARE_CACHE_TTL_MS = 60_000;

function cleanHardwareString(value: unknown, maxLen = 96): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.toLowerCase() === 'unknown') return null;
  return trimmed.slice(0, maxLen);
}

/**
 * True when running inside the native Android APK with DeviceHardwareInfo compiled in.
 */
export function isNativeDeviceHardwareInfoAvailable(): boolean {
  return (
    isNativeAndroidApk() && isCapacitorPluginAvailable('DeviceHardwareInfo')
  );
}

/**
 * Reads Android 10-15 privacy-safe hardware details (ANDROID_ID, Brand, Model,
 * OS release/API level, and SIM/Network operator display name).
 * Returns null on Web/PWA or older APKs without this plugin.
 */
export async function getNativeDeviceHardwareInfo(options?: {
  forceRefresh?: boolean;
}): Promise<NativeDeviceHardwareInfo | null> {
  if (!isNativeDeviceHardwareInfoAvailable()) {
    return null;
  }
  const now = Date.now();
  if (
    !options?.forceRefresh &&
    cachedNativeHardwareInfo &&
    now - cachedNativeHardwareFetchedAtMs < NATIVE_HARDWARE_CACHE_TTL_MS
  ) {
    return cachedNativeHardwareInfo;
  }
  try {
    const raw = await Promise.race([
      DeviceHardwareInfo.getHardwareInfo(),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1800)),
    ]);
    if (!raw) return cachedNativeHardwareInfo;
    const rawAndroidId = cleanHardwareString(raw.androidId, 64);
    const androidId =
      rawAndroidId && /^[a-zA-Z0-9_-]{8,64}$/.test(rawAndroidId)
        ? rawAndroidId.toLowerCase()
        : null;
    const sdkNum =
      typeof raw.androidSdkInt === 'number' &&
      Number.isInteger(raw.androidSdkInt) &&
      raw.androidSdkInt >= 19 &&
      raw.androidSdkInt <= 100
        ? raw.androidSdkInt
        : null;
    const normalized: NativeDeviceHardwareInfo = {
      androidId,
      brand: cleanHardwareString(raw.brand, 48),
      manufacturer: cleanHardwareString(raw.manufacturer, 48),
      model: cleanHardwareString(raw.model, 80),
      deviceCode: cleanHardwareString(raw.deviceCode, 48),
      androidRelease: cleanHardwareString(raw.androidRelease, 24),
      androidSdkInt: sdkNum,
      securityPatch: cleanHardwareString(raw.securityPatch, 24),
      networkOperator: cleanHardwareString(raw.networkOperator, 96),
      simCarriers: Array.isArray(raw.simCarriers)
        ? raw.simCarriers
            .map((item) => cleanHardwareString(item, 40))
            .filter((item): item is string => Boolean(item))
        : undefined,
      simCount:
        typeof raw.simCount === 'number' && Number.isFinite(raw.simCount)
          ? Math.max(0, Math.min(4, Math.round(raw.simCount)))
          : undefined,
    };
    cachedNativeHardwareInfo = normalized;
    cachedNativeHardwareFetchedAtMs = now;
    return normalized;
  } catch {
    return cachedNativeHardwareInfo;
  }
}

export function isNativePdfDownloadAvailable(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('PdfDownload')
    );
  } catch {
    return false;
  }
}

export async function savePdfToDownloads(
  base64Data: string,
  fileName: string,
  options?: {
    showToast?: boolean;
    openAfterSave?: boolean;
    openMode?: 'view' | 'share';
  }
): Promise<
  | ({ ok: true } & NativePdfSaveResult)
  | { ok: false; error: string }
> {
  if (!isNativePdfDownloadAvailable()) {
    return { ok: false, error: 'Native PDF downloader is unavailable on this device.' };
  }
  try {
    const res = await PdfDownload.savePdfToDownloads({
      base64Data,
      fileName,
      showToast: options?.showToast ?? true,
      openAfterSave: options?.openAfterSave ?? false,
      openMode: options?.openMode ?? 'view',
    });
    if (!res || !res.saved) {
      return { ok: false, error: 'Could not save PDF to Downloads.' };
    }
    return {
      ok: true,
      saved: true,
      fileName: res.fileName || fileName,
      cacheFileName: res.cacheFileName || '',
      folderLabel:
        res.folderLabel ||
        (res.savedToPublicDownloads ? 'Downloads/FamilyDeenChat' : 'App Storage'),
      savedToPublicDownloads: Boolean(res.savedToPublicDownloads),
      bytesWritten: Number(res.bytesWritten) || 0,
      canOpen: Boolean(res.canOpen && res.cacheFileName),
      contentUri: res.contentUri,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Could not save PDF to Downloads.',
    };
  }
}

export async function saveFileToPublicStorage(
  base64Data: string,
  fileName: string,
  options?: {
    mimeType?: string;
    category?: NativePublicFileCategory;
    showToast?: boolean;
  }
): Promise<
  | ({ ok: true } & NativePublicFileSaveResult)
  | { ok: false; error: string }
> {
  if (!isNativePdfDownloadAvailable()) {
    return {
      ok: false,
      error: 'Native file saver is unavailable on this device.',
    };
  }
  try {
    const res = await PdfDownload.saveFileToPublicStorage({
      base64Data,
      fileName,
      mimeType: options?.mimeType,
      category: options?.category,
      showToast: options?.showToast ?? false,
    });
    if (!res || !res.saved) {
      return { ok: false, error: 'Could not save file to device storage.' };
    }
    const category: NativePublicFileCategory =
      res.category === 'photo' ||
      res.category === 'pdf' ||
      res.category === 'audio' ||
      res.category === 'video' ||
      res.category === 'document'
        ? res.category
        : options?.category || 'document';
    const folderLabel =
      res.folderLabel ||
      (res.savedToPublic
        ? category === 'photo'
          ? 'Pictures/FamilyDeenChat'
          : 'Downloads/FamilyDeenChat'
        : 'App Storage');
    const finalName = res.fileName || fileName;
    return {
      ok: true,
      saved: true,
      fileName: finalName,
      cacheFileName: res.cacheFileName || '',
      mimeType: res.mimeType || options?.mimeType || 'application/octet-stream',
      category,
      folderLabel,
      location: res.location || `${folderLabel}/${finalName}`,
      savedToPublic: Boolean(res.savedToPublic),
      bytesWritten: Number(res.bytesWritten) || 0,
      canOpen: Boolean(res.canOpen && res.cacheFileName),
      contentUri: res.contentUri,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Could not save file to device storage.',
    };
  }
}

export async function openSavedNativeFile(
  fileName: string,
  mode: 'view' | 'share' = 'view',
  options?: {
    displayName?: string;
    mimeType?: string;
    category?: NativePublicFileCategory;
  }
): Promise<{ ok: boolean; modeUsed?: 'view' | 'share'; error?: string }> {
  if (!isNativePdfDownloadAvailable()) {
    return {
      ok: false,
      error: 'Native viewer is only available in the Android app.',
    };
  }
  try {
    const res = await PdfDownload.openSavedFile({
      fileName,
      displayName: options?.displayName || fileName,
      mimeType: options?.mimeType,
      category: options?.category,
      mode,
    });
    return {
      ok: Boolean(res?.opened),
      modeUsed: res?.modeUsed || mode,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Could not open this file on your device.',
    };
  }
}

export async function openSavedNativePdf(
  fileName: string,
  mode: 'view' | 'share' = 'view',
  displayName?: string
): Promise<{ ok: boolean; modeUsed?: 'view' | 'share'; error?: string }> {
  if (!isNativePdfDownloadAvailable()) {
    return { ok: false, error: 'Native PDF viewer is only available in the Android app.' };
  }
  try {
    const res = await PdfDownload.openSavedPdf({
      fileName,
      displayName: displayName || fileName,
      mode,
    });
    return {
      ok: Boolean(res?.opened),
      modeUsed: res?.modeUsed || mode,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Could not open PDF viewer on this device.',
    };
  }
}

export interface NativePhoneHintResult {
  available: boolean;
  cancelled: boolean;
  phoneNumber: string | null;
  reason?: string;
}

export function isNativePhoneHintAvailable(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('PhoneNumberHint')
    );
  } catch {
    return false;
  }
}

export async function requestNativePhoneNumberHint(): Promise<NativePhoneHintResult> {
  if (!isNativePhoneHintAvailable()) {
    return {
      available: false,
      cancelled: false,
      phoneNumber: null,
      reason: 'not_android_apk',
    };
  }
  try {
    const res = await PhoneNumberHint.requestHint();
    const raw = typeof res?.phoneNumber === 'string' ? res.phoneNumber.trim() : '';
    const cleaned = raw.replace(/[^\d+]/g, '');
    const normalized =
      cleaned.length >= 4 && cleaned.length <= 20 && /^\+?\d+$/.test(cleaned)
        ? cleaned
        : null;
    return {
      available: Boolean(res?.available),
      cancelled: Boolean(res?.cancelled),
      phoneNumber: normalized,
      reason: typeof res?.reason === 'string' ? res.reason : undefined,
    };
  } catch {
    return {
      available: false,
      cancelled: false,
      phoneNumber: null,
      reason: 'plugin_error',
    };
  }
}

export interface NativeEmailHintResult {
  available: boolean;
  cancelled: boolean;
  email: string | null;
  reason?: string;
}

export function isNativeEmailHintAvailable(): boolean {
  return isNativePhoneHintAvailable();
}

export async function requestNativeEmailHint(): Promise<NativeEmailHintResult> {
  if (!isNativeEmailHintAvailable()) {
    return {
      available: false,
      cancelled: false,
      email: null,
      reason: 'not_android_apk',
    };
  }
  try {
    const res = await PhoneNumberHint.requestEmailHint();
    const raw = typeof res?.email === 'string' ? res.email.trim() : '';
    const isValid =
      raw.length >= 5 &&
      raw.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw);
    return {
      available: Boolean(res?.available),
      cancelled: Boolean(res?.cancelled),
      email: isValid ? raw : null,
      reason: typeof res?.reason === 'string' ? res.reason : undefined,
    };
  } catch {
    return {
      available: false,
      cancelled: false,
      email: null,
      reason: 'plugin_error',
    };
  }
}

export async function nativeAuthStorageGet(key: string): Promise<string | null> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return null;
  }
  try {
    const res = await ScreenSecurity.authStorageGet({ key });
    return typeof res?.value === 'string' ? res.value : null;
  } catch {
    return null;
  }
}

export async function nativeAuthStorageSet(
  key: string,
  value: string
): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.authStorageSet({ key, value });
  } catch {
    // non-fatal
  }
}

export async function nativeAuthStorageRemove(key: string): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.authStorageRemove({ key });
  } catch {
    // non-fatal
  }
}

export async function nativeAuthStorageClear(): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.authStorageClear();
  } catch {
    // non-fatal
  }
}

export async function persistNativeAuthTokensToPrefs(options: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  userId?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresAtSec?: number | null;
}): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  const accessToken = (options.accessToken || '').trim();
  const refreshToken = (options.refreshToken || '').trim();
  const userId = (options.userId || '').trim();
  if (!accessToken || !refreshToken) return;

  const expiresAtMs =
    typeof options.expiresAtSec === 'number' &&
    Number.isFinite(options.expiresAtSec)
      ? options.expiresAtSec * 1000
      : 0;

  let latestPayload = '';
  try {
    latestPayload = JSON.stringify({
      userId,
      accessToken,
      refreshToken,
      expiresAtMs,
      updatedAtMs: Date.now(),
    });
  } catch {
    latestPayload = '';
  }

  await Promise.allSettled([
    nativeAuthStorageSet('access_token', accessToken),
    nativeAuthStorageSet('refresh_token', refreshToken),
    ...(userId ? [nativeAuthStorageSet('user_id', userId)] : []),
    ...(latestPayload
      ? [nativeAuthStorageSet('fdc_latest_native_auth_tokens_v1', latestPayload)]
      : []),
  ]);

  if (options.supabaseUrl && options.supabaseAnonKey && userId) {
    await syncNativeCallWatcherSession({
      enabled: true,
      supabaseUrl: options.supabaseUrl,
      supabaseAnonKey: options.supabaseAnonKey,
      userId,
      accessToken,
      refreshToken,
      expiresAtMs,
    });
  }
}

export interface NativeLatestAuthTokens {
  userId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  expiresAtMs: number;
  updatedAtMs: number;
}

export async function getLatestNativeAuthTokens(): Promise<NativeLatestAuthTokens | null> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return null;
  }
  try {
    const res = await ScreenSecurity.getLatestNativeAuthTokens();
    const accessToken =
      typeof res?.accessToken === 'string' && res.accessToken.trim()
        ? res.accessToken.trim()
        : null;
    const refreshToken =
      typeof res?.refreshToken === 'string' && res.refreshToken.trim()
        ? res.refreshToken.trim()
        : null;
    if (!accessToken || !refreshToken) {
      return null;
    }
    return {
      userId:
        typeof res?.userId === 'string' && res.userId.trim()
          ? res.userId.trim()
          : null,
      accessToken,
      refreshToken,
      expiresAtMs:
        typeof res?.expiresAtMs === 'number' && Number.isFinite(res.expiresAtMs)
          ? res.expiresAtMs
          : 0,
      updatedAtMs:
        typeof res?.updatedAtMs === 'number' && Number.isFinite(res.updatedAtMs)
          ? res.updatedAtMs
          : 0,
    };
  } catch {
    return null;
  }
}

export async function startNativeEmergencySiren(options?: {
  title?: string;
  body?: string;
  kind?: 'sos' | 'overdue' | 'moved';
  maxDurationMs?: number;
}): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.startEmergencySiren({
      title: options?.title || 'SOS Emergency Alert',
      body:
        options?.body ||
        'Emergency siren active. Tap to open app or stop siren.',
      kind: options?.kind || 'sos',
      maxDurationMs: Math.min(
        Math.max(Number(options?.maxDurationMs) || 120_000, 10_000),
        300_000
      ),
    });
    return Boolean(res?.started);
  } catch {
    return false;
  }
}

export async function stopNativeEmergencySiren(): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.stopEmergencySiren();
    return Boolean(res?.stopped);
  } catch {
    return false;
  }
}

export async function showNativeMessageNotification(options: {
  messageId?: string;
  title: string;
  body: string;
  senderId?: string;
  eventType?: string;
}): Promise<{ triggered: boolean; deduplicated?: boolean }> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return { triggered: false };
  }
  try {
    const res = await ScreenSecurity.showMessageNotification({
      messageId: options.messageId || '',
      title: options.title,
      body: options.body,
      senderId: options.senderId || '',
      eventType: options.eventType || 'message',
    });
    return {
      triggered: Boolean(res?.triggered),
      deduplicated: Boolean(res?.deduplicated),
    };
  } catch {
    return { triggered: false };
  }
}
