/* Family Deen Chat — Firebase Cloud Messaging Background Service Worker */
/* eslint-disable no-undef */

self.__FIREBASE_CONFIG__ = self.__FIREBASE_CONFIG__ || null;

try {
  importScripts('/firebase-config.js');
} catch {
  // Fallback when firebase-config.js is unavailable
}

try {
  importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js');
} catch {
  // Offline or blocked CDN fallback
}

const SW_CONFIG_CACHE_NAME = 'fdc-sw-config-v1';
const SW_CONFIG_CACHE_KEY = '/__sw_firebase_config.json';

async function saveSwConfigToCache(rawConfig) {
  if (!rawConfig || typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(SW_CONFIG_CACHE_NAME);
    await cache.put(
      SW_CONFIG_CACHE_KEY,
      new Response(JSON.stringify(rawConfig), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // ignore CacheStorage write error
  }
}

async function readSwConfigFromCache() {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(SW_CONFIG_CACHE_NAME);
    const match = await cache.match(SW_CONFIG_CACHE_KEY);
    if (!match) return null;
    return await match.json();
  } catch {
    return null;
  }
}

async function warmCacheSwAssetsAndConfig() {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(SW_CONFIG_CACHE_NAME);
    await Promise.allSettled([
      cache.add('/firebase-config.js'),
      cache.add('/pwa-192x192.png'),
      cache.add('/notification-badge.png'),
    ]);
  } catch {
    // ignore pre-warm errors
  }
  if (self.__FIREBASE_CONFIG__) {
    await saveSwConfigToCache(self.__FIREBASE_CONFIG__);
  }
}

if (self.__FIREBASE_CONFIG__) {
  void saveSwConfigToCache(self.__FIREBASE_CONFIG__);
}

self.addEventListener('install', (event) => {
  event.waitUntil(warmCacheSwAssetsAndConfig());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

let fcmInitialized = false;

async function ensureSwFirebaseConfig() {
  if (self.__FIREBASE_CONFIG__) {
    initFirebaseMessagingIfReady(self.__FIREBASE_CONFIG__);
    return self.__FIREBASE_CONFIG__;
  }

  const cached = await readSwConfigFromCache();
  if (cached) {
    self.__FIREBASE_CONFIG__ = cached;
    initFirebaseMessagingIfReady(cached);
    return cached;
  }

  try {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), 3000)
      : null;
    const resp = await fetch('/api/firebase-config', {
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (timer) clearTimeout(timer);
    if (resp && resp.ok) {
      const cfg = await resp.json();
      if (cfg && cfg.apiKey) {
        self.__FIREBASE_CONFIG__ = cfg;
        await saveSwConfigToCache(cfg);
        initFirebaseMessagingIfReady(cfg);
        return cfg;
      }
    }
  } catch {
    // ignore network timeout/offline error on cold boot
  }
  return null;
}

function cleanSwConfigValue(val) {
  if (!val) return '';
  return String(val)
    .replace(/[\r\n\t]+/g, '')
    .replace(/\\r|\\n/g, '')
    .trim()
    .replace(/^["'`]+|["'`,;]+$/g, '')
    .trim();
}

const SOS_VIBRATION_PATTERN = [
  800, 200, 800, 200, 800, 400, 1200, 200, 1200, 400, 800, 200, 800,
];

const CALL_VIBRATION_PATTERN = [
  500, 300, 500, 800, 500, 300, 500, 800, 500, 300, 500, 800, 500, 300, 500,
];

function resolveSwAssetUrl(assetPath) {
  try {
    if (self && self.location && self.location.origin) {
      return new URL(assetPath, self.location.origin).href;
    }
  } catch {
    // Fallback to root-relative path
  }
  return assetPath;
}

const APP_LOGO_ICON_URL = resolveSwAssetUrl('/pwa-192x192.png');
const APP_NOTIFICATION_BADGE_URL = resolveSwAssetUrl('/notification-badge.png');

function sanitizeAvatarIcon(rawAvatar, forceAppLogo) {
  if (forceAppLogo) return APP_LOGO_ICON_URL;
  if (typeof rawAvatar !== 'string') return APP_LOGO_ICON_URL;
  const trimmed = rawAvatar.trim();
  if (!trimmed) return APP_LOGO_ICON_URL;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return resolveSwAssetUrl(trimmed);
  }
  return APP_LOGO_ICON_URL;
}

function extractSwNotificationMeta(n) {
  const raw = (n && n.data) || {};
  const fcm = raw.FCM_MSG && raw.FCM_MSG.data ? raw.FCM_MSG.data : {};
  return Object.assign({}, fcm, raw);
}

async function dismissCallNotificationsByCallId(callId) {
  if (!self.registration || !self.registration.getNotifications) return;
  const cleanId = callId ? String(callId).trim() : '';
  try {
    const all = await self.registration.getNotifications();
    for (const n of all) {
      const meta = extractSwNotificationMeta(n);
      const nCallId = meta.callId ? String(meta.callId).trim() : '';
      const nEventType = meta.eventType || '';
      if (cleanId) {
        if (
          n.tag === `family-call-${cleanId}` ||
          nCallId === cleanId ||
          (n.tag === 'incoming-call' && (!nCallId || nCallId === cleanId))
        ) {
          n.close();
        }
      } else if (
        n.tag === 'incoming-call' ||
        (n.tag && n.tag.startsWith('family-call-')) ||
        nEventType === 'call'
      ) {
        n.close();
      }
    }
  } catch {
    // ignore SW notification lookup failure
  }
}

function buildCallAcceptUrl(senderId, callId, callType) {
  const params = new URLSearchParams();
  if (senderId) params.set('chat', senderId);
  if (callId) params.set('incomingCallId', callId);
  if (callType) params.set('callType', callType);
  params.set('callAction', 'accept');
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}

function buildNotificationDisplayFromPayload(rawPayload) {
  const data = rawPayload && rawPayload.data ? rawPayload.data : {};
  const notif =
    rawPayload && rawPayload.notification ? rawPayload.notification : {};

  const eventType = data.eventType || 'message';
  const isSosEmergency = eventType === 'sos_emergency';
  const isIncomingCall = eventType === 'call';
  const isSafeCheckIn =
    eventType === 'safe_checkin' ||
    data.type === 'safe_checkin' ||
    (typeof data.url === 'string' &&
      data.url.includes('openModal=safe-checkin'));
  const isChatMessage = eventType === 'message' && !isSafeCheckIn;
  const senderId = data.senderId || '';
  const senderName = data.senderName || '';
  const senderAvatar = data.senderAvatar || '';
  const alertId = data.alertId || '';
  const callId = data.callId || '';
  const callType = data.callType || (isIncomingCall ? 'video' : '');
  const messageId = data.messageId ? String(data.messageId).trim() : '';

  const title =
    data.title ||
    notif.title ||
    (isSosEmergency
      ? '🚨 SOS Emergency Alert'
      : isIncomingCall
        ? `${callType === 'voice' ? '📞' : '📹'} Incoming ${callType === 'voice' ? 'Voice' : 'Video'} Call`
        : isSafeCheckIn
          ? 'Fi Amanillah • Safe Check-In Alert'
          : senderName || 'Family Deen Chat');
  const body =
    data.body ||
    notif.body ||
    (isSosEmergency
      ? 'Family member triggered an emergency SOS alert! Tap to view GPS location.'
      : isIncomingCall
        ? `Tap Accept to answer ${senderName || 'family member'}.`
        : isSafeCheckIn
          ? 'Tap to open Fi Amanillah Safe Check-In & view live GPS.'
          : 'You have a new family message.');

  const targetUrl =
    data.url ||
    (isSosEmergency
      ? alertId
        ? `/?sos=${encodeURIComponent(alertId)}`
        : '/?sos=active'
      : isSafeCheckIn
        ? '/?openModal=safe-checkin&tab=family'
        : eventType === 'chat_request'
          ? '/?tab=requests'
          : isIncomingCall
            ? buildCallAcceptUrl(senderId, callId, callType)
            : senderId
              ? `/?chat=${encodeURIComponent(senderId)}`
              : '/');

  const tag = isSosEmergency
    ? `sos-emergency-${alertId || senderId || 'alert'}`
    : isSafeCheckIn
      ? `safe-checkin-${alertId || senderId || 'alert'}`
      : isIncomingCall
        ? callId
          ? `family-call-${callId}`
          : `family-call-${senderId || 'call'}`
        : isChatMessage
          ? messageId
            ? `fdc-msg-${messageId}`
            : `fdc-msg-${senderId || 'chat'}-${Date.now()}`
          : senderId
            ? `family-deen-${eventType}-${senderId}`
            : 'family-deen-chat';

  const icon = sanitizeAvatarIcon(senderAvatar, isSafeCheckIn);

  const options = {
    body,
    icon,
    badge: APP_NOTIFICATION_BADGE_URL,
    tag,
    renotify: isSosEmergency || isIncomingCall || isSafeCheckIn || isChatMessage,
    requireInteraction: isSosEmergency || isIncomingCall || isSafeCheckIn,
    silent: false,
    ...(isSosEmergency
      ? { vibrate: SOS_VIBRATION_PATTERN }
      : isIncomingCall
        ? { vibrate: CALL_VIBRATION_PATTERN }
        : isSafeCheckIn
          ? { vibrate: [300, 120, 300, 120, 350] }
          : {}),
    ...(isIncomingCall
      ? {
          actions: [
            { action: 'accept_call', title: '✅ Accept' },
            { action: 'reject_call', title: '❌ Reject' },
          ],
        }
      : isChatMessage
        ? {
            actions: [{ action: 'open_chat', title: 'Reply' }],
          }
        : {}),
    data: {
      url: targetUrl,
      type: isSafeCheckIn ? 'safe_checkin' : data.type || eventType,
      senderId,
      receiverId: data.receiverId || '',
      senderName,
      eventType,
      alertId,
      callId,
      callType,
      messageId,
      urgentAlarm: data.urgentAlarm || '',
      rejectToken: data.rejectToken || '',
      urgency:
        data.urgency ||
        (isSosEmergency || isIncomingCall || isSafeCheckIn ? 'high' : 'normal'),
    },
  };

  return { title, options };
}

const SW_MAX_SEEN_MESSAGE_IDS = 500;
const swSeenMessageIds = new Set();

function claimSwMessageId(messageId) {
  const clean = typeof messageId === 'string' ? messageId.trim() : '';
  if (!clean) return true;
  if (swSeenMessageIds.has(clean)) return false;
  swSeenMessageIds.add(clean);
  while (swSeenMessageIds.size > SW_MAX_SEEN_MESSAGE_IDS) {
    const oldest = swSeenMessageIds.values().next().value;
    if (typeof oldest === 'string') {
      swSeenMessageIds.delete(oldest);
    } else {
      break;
    }
  }
  return true;
}

async function showDeduplicatedNotification(rawPayload) {
  const data = rawPayload && rawPayload.data ? rawPayload.data : {};
  if (data.eventType === 'call_cancel') {
    return dismissCallNotificationsByCallId(data.callId);
  }
  if (data.eventType === 'message' && data.messageId) {
    if (!claimSwMessageId(String(data.messageId))) {
      return undefined;
    }
  }
  const { title, options } = buildNotificationDisplayFromPayload(rawPayload);
  if (
    data.eventType === 'call' &&
    self.registration &&
    self.registration.getNotifications
  ) {
    try {
      const all = await self.registration.getNotifications();
      const targetCallId = data.callId ? String(data.callId).trim() : '';
      const alreadyVisible = all.some((n) => {
        if (n.tag === options.tag) return true;
        if (targetCallId) {
          const meta = extractSwNotificationMeta(n);
          return String(meta.callId || '').trim() === targetCallId;
        }
        return false;
      });
      if (alreadyVisible) {
        return undefined;
      }
    } catch {
      // Proceed to show notification if lookup fails
    }
  }
  return self.registration.showNotification(title, options);
}

function initFirebaseMessagingIfReady(rawConfig) {
  if (fcmInitialized || !rawConfig || typeof firebase === 'undefined') return;

  const config = {
    apiKey: cleanSwConfigValue(rawConfig.apiKey),
    authDomain: cleanSwConfigValue(rawConfig.authDomain),
    projectId: cleanSwConfigValue(rawConfig.projectId),
    storageBucket: cleanSwConfigValue(rawConfig.storageBucket),
    messagingSenderId: cleanSwConfigValue(rawConfig.messagingSenderId),
    appId: cleanSwConfigValue(rawConfig.appId),
  };

  if (
    !config.apiKey ||
    !config.projectId ||
    !config.messagingSenderId ||
    !config.appId
  ) {
    return;
  }

  try {
    if (!firebase.apps || firebase.apps.length === 0) {
      firebase.initializeApp({
        apiKey: config.apiKey,
        authDomain: config.authDomain || undefined,
        projectId: config.projectId,
        storageBucket: config.storageBucket || undefined,
        messagingSenderId: config.messagingSenderId,
        appId: config.appId,
      });
    }
    const messaging = firebase.messaging();
    fcmInitialized = true;

    messaging.onBackgroundMessage((payload) => {
      const data = payload && payload.data ? payload.data : {};
      const notif = payload && payload.notification ? payload.notification : {};

      if (data.eventType === 'call_cancel') {
        return dismissCallNotificationsByCallId(data.callId);
      }

      // If browser already auto-displayed a notification field, skip duplicate
      if (notif.title && !data.forceShow) {
        return;
      }

      return showDeduplicatedNotification(payload);
    });
  } catch {
    // Graceful no-op when config is incomplete
  }
}

initFirebaseMessagingIfReady(self.__FIREBASE_CONFIG__);

// Fallback push listener if Firebase compat failed to initialize or SW cold-booted before config loaded
self.addEventListener('push', (event) => {
  if (fcmInitialized || !event.data) return;
  try {
    const rawPayload = event.data.json();
    event.waitUntil(
      (async () => {
        await ensureSwFirebaseConfig().catch(() => null);
        return showDeduplicatedNotification(rawPayload);
      })()
    );
  } catch {
    // Ignore malformed push payload
  }
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SET_FIREBASE_CONFIG') {
    self.__FIREBASE_CONFIG__ = event.data.config;
    void saveSwConfigToCache(event.data.config);
    initFirebaseMessagingIfReady(event.data.config);
    return;
  }
  if (event.data.type === 'DISMISS_CALL_NOTIFICATION') {
    event.waitUntil(dismissCallNotificationsByCallId(event.data.callId));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = extractSwNotificationMeta(event.notification);
  const action = event.action || '';
  const targetUrl = notifData.url || '/';
  const senderId = notifData.senderId || '';
  const receiverId = notifData.receiverId || '';
  const eventType = notifData.eventType || 'message';
  const alertId = notifData.alertId || '';
  const callId = notifData.callId || '';
  const callType = notifData.callType || '';
  const rejectToken = notifData.rejectToken || '';

  if (action === 'reject_call') {
    const notifyClients = self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          client.postMessage({
            type: 'CALL_NOTIFICATION_ACTION',
            action: 'reject_call',
            callId,
            senderId,
            callType,
          });
        }
      })
      .catch(() => undefined);

    const serverReject =
      callId && senderId && receiverId && rejectToken
        ? fetch('/api/call-signal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'reject',
              callId,
              senderId,
              receiverId,
              rejectToken,
            }),
          }).catch(() => undefined)
        : Promise.resolve();

    event.waitUntil(Promise.all([notifyClients, serverReject]));
    return;
  }

  if (action === 'accept_call' || (eventType === 'call' && !action)) {
    const acceptUrl = buildCallAcceptUrl(senderId, callId, callType);
    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(async (clientList) => {
          const targetClient =
            clientList.find((c) => c.focused && 'focus' in c) ||
            clientList.find(
              (c) => c.visibilityState === 'visible' && 'focus' in c
            ) ||
            clientList.find((c) => 'focus' in c);

          if (targetClient) {
            try {
              await targetClient.focus();
            } catch {
              // ignore focus error and still deliver message
            }
            targetClient.postMessage({
              type: 'CALL_NOTIFICATION_ACTION',
              action: 'accept_call',
              callId,
              senderId,
              callType,
              url: acceptUrl,
            });
            return targetClient;
          }
          if (self.clients.openWindow) {
            return self.clients.openWindow(acceptUrl);
          }
          return undefined;
        })
    );
    return;
  }

  const isSafeCheckInClick =
    notifData.type === 'safe_checkin' ||
    eventType === 'safe_checkin' ||
    (typeof targetUrl === 'string' &&
      targetUrl.includes('openModal=safe-checkin'));

  if (isSafeCheckInClick) {
    const safeCheckInUrl =
      typeof targetUrl === 'string' &&
      targetUrl.includes('openModal=safe-checkin')
        ? targetUrl
        : '/?openModal=safe-checkin&tab=family';

    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(async (clientList) => {
          const targetClient =
            clientList.find((c) => c.focused && 'focus' in c) ||
            clientList.find(
              (c) => c.visibilityState === 'visible' && 'focus' in c
            ) ||
            clientList.find((c) => 'focus' in c);

          if (targetClient) {
            try {
              await targetClient.focus();
            } catch {
              // ignore focus failure and still send message
            }
            targetClient.postMessage({
              type: 'OPEN_SAFE_CHECKIN_NOTIFICATION',
              eventType: 'safe_checkin',
              senderId,
              alertId,
              url: safeCheckInUrl,
            });
            return targetClient;
          }
          if (self.clients.openWindow) {
            return self.clients.openWindow(safeCheckInUrl);
          }
          return undefined;
        })
    );
    return;
  }

  const chatTargetUrl =
    action === 'open_chat' && senderId
      ? `/?chat=${encodeURIComponent(senderId)}`
      : targetUrl;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.postMessage({
              type: 'OPEN_CHAT_NOTIFICATION',
              senderId,
              eventType,
              alertId,
              callId,
              callType,
              url: chatTargetUrl,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(chatTargetUrl);
        }
        return undefined;
      })
  );
});
