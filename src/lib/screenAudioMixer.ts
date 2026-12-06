/**
 * Utilities for internal device / tab screen-share audio decoding (Android AudioPlaybackCapture PCM16)
 * and WebRTC call audio mixing (microphone + internal media sound with independent mute controls).
 */

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

/**
 * Decodes little-endian signed 16-bit PCM base64 audio into normalized Float32 samples in [-1, 1].
 * Works cleanly in both browser WebViews and Node.js test environments.
 */
export function decodePcm16Base64ToFloat32(base64: string): Float32Array {
  if (!base64) return new Float32Array(0);
  let bytes: Uint8Array;
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const len = binary.length;
    bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } else {
    return new Float32Array(0);
  }

  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const lo = bytes[i * 2];
    const hi = bytes[i * 2 + 1];
    let val = lo | (hi << 8);
    if (val >= 0x8000) {
      val -= 0x10000;
    }
    out[i] = val < 0 ? val / 32768 : val / 32767;
  }
  return out;
}

export interface NativePcmAudioTrackPlayer {
  pushChunk: (base64Pcm: string, sampleRate?: number, channels?: number) => void;
  setMuted: (muted: boolean) => void;
  getTrack: () => MediaStreamTrack | null;
  dispose: () => void;
}

/**
 * Feeds streamed Android AudioPlaybackCapture PCM16 chunks into a Web Audio
 * MediaStreamAudioDestinationNode so they become a standard WebRTC MediaStreamTrack.
 */
export function createNativePcmAudioTrackPlayer(
  defaultSampleRate = 24000,
  initialMuted = false
): NativePcmAudioTrackPlayer | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;

  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctor({ latencyHint: 'interactive' });
  } catch {
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }

  const gainNode = ctx.createGain();
  gainNode.gain.value = initialMuted ? 0 : 1;

  const destination = ctx.createMediaStreamDestination();
  gainNode.connect(destination);

  const outputTrack = destination.stream.getAudioTracks()[0] || null;
  if (!outputTrack) {
    try {
      void ctx.close().catch(() => undefined);
    } catch {
      // ignore
    }
    return null;
  }

  let disposed = false;
  let muted = initialMuted;
  let nextPlayTime = 0;
  const activeSources = new Set<AudioBufferSourceNode>();

  const LEAD_SEC = 0.045;
  const MAX_DRIFT_AHEAD_SEC = 0.28;
  const MAX_QUEUED_SOURCES = 14;

  const ensureRunning = () => {
    if (!ctx || disposed) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  };
  ensureRunning();

  const pushChunk = (
    base64Pcm: string,
    sampleRate = defaultSampleRate,
    channels = 1
  ) => {
    if (disposed || !ctx || muted || !base64Pcm) return;
    ensureRunning();

    const safeChannels = channels === 2 ? 2 : 1;
    const safeRate =
      Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 48000
        ? Math.round(sampleRate)
        : defaultSampleRate;

    let samples: Float32Array;
    try {
      samples = decodePcm16Base64ToFloat32(base64Pcm);
    } catch {
      return;
    }

    const frameCount = Math.floor(samples.length / safeChannels);
    if (frameCount <= 0) return;

    // Prevent runaway backlog if WebView timers briefly stall in the background
    if (activeSources.size >= MAX_QUEUED_SOURCES) {
      nextPlayTime = 0;
      for (const src of activeSources) {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // ignore
        }
      }
      activeSources.clear();
    }

    try {
      const buffer = ctx.createBuffer(safeChannels, frameCount, safeRate);
      if (safeChannels === 1) {
        const ch0 = buffer.getChannelData(0);
        ch0.set(samples.subarray(0, frameCount));
      } else {
        const ch0 = buffer.getChannelData(0);
        const ch1 = buffer.getChannelData(1);
        for (let i = 0; i < frameCount; i += 1) {
          ch0[i] = samples[i * 2];
          ch1[i] = samples[i * 2 + 1];
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gainNode);
      source.onended = () => {
        activeSources.delete(source);
        try {
          source.disconnect();
        } catch {
          // ignore
        }
      };

      const now = ctx.currentTime;
      if (
        nextPlayTime < now + 0.008 ||
        nextPlayTime > now + MAX_DRIFT_AHEAD_SEC
      ) {
        nextPlayTime = now + LEAD_SEC;
      }

      activeSources.add(source);
      source.start(nextPlayTime);
      nextPlayTime += buffer.duration;
    } catch {
      // Drop malformed or interrupted chunk safely
    }
  };

  const setMuted = (nextMuted: boolean) => {
    muted = nextMuted;
    if (disposed || !ctx) return;
    try {
      gainNode.gain.setTargetAtTime(nextMuted ? 0 : 1, ctx.currentTime, 0.015);
    } catch {
      gainNode.gain.value = nextMuted ? 0 : 1;
    }
    if (nextMuted) {
      nextPlayTime = 0;
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const src of activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    activeSources.clear();
    try {
      gainNode.disconnect();
    } catch {
      // ignore
    }
    try {
      outputTrack.stop();
    } catch {
      // ignore
    }
    if (ctx) {
      const toClose = ctx;
      ctx = null;
      try {
        void toClose.close().catch(() => undefined);
      } catch {
        // ignore
      }
    }
  };

  return {
    pushChunk,
    setMuted,
    getTrack: () => (disposed ? null : outputTrack),
    dispose,
  };
}

export interface CallAudioMixer {
  mixedTrack: MediaStreamTrack;
  setMicMuted: (muted: boolean) => void;
  setSystemMuted: (muted: boolean) => void;
  dispose: () => void;
}

/**
 * Combines the caller's live microphone track and captured device/tab audio track
 * into a single WebRTC-ready MediaStreamTrack with independent mic & system mute gains.
 * NOTE: `dispose()` never stops the caller's original `micTrack`.
 */
export function createCallAudioMixer(options: {
  micTrack: MediaStreamTrack | null;
  systemAudioTrack: MediaStreamTrack;
  initialMicMuted: boolean;
  initialSystemMuted: boolean;
}): CallAudioMixer | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor || !options.systemAudioTrack) return null;

  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctor({ latencyHint: 'interactive' });
  } catch {
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    const destination = ctx.createMediaStreamDestination();
    compressor.connect(destination);

    let micSource: MediaStreamAudioSourceNode | null = null;
    const micGain = ctx.createGain();
    micGain.gain.value = options.initialMicMuted ? 0 : 1;
    if (options.micTrack && options.micTrack.readyState === 'live') {
      micSource = ctx.createMediaStreamSource(
        new MediaStream([options.micTrack])
      );
      micSource.connect(micGain);
      micGain.connect(compressor);
    }

    const systemGain = ctx.createGain();
    // Slight headroom on media sound so family voice remains clear while talking over YouTube
    systemGain.gain.value = options.initialSystemMuted ? 0 : 0.88;
    const systemSource = ctx.createMediaStreamSource(
      new MediaStream([options.systemAudioTrack])
    );
    systemSource.connect(systemGain);
    systemGain.connect(compressor);

    const mixedTrack = destination.stream.getAudioTracks()[0];
    if (!mixedTrack) {
      throw new Error('Could not create mixed WebRTC audio track.');
    }

    let disposed = false;

    const setMicMuted = (muted: boolean) => {
      if (disposed || !ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      try {
        micGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.015);
      } catch {
        micGain.gain.value = muted ? 0 : 1;
      }
    };

    const setSystemMuted = (muted: boolean) => {
      if (disposed || !ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      try {
        systemGain.gain.setTargetAtTime(muted ? 0 : 0.88, ctx.currentTime, 0.015);
      } catch {
        systemGain.gain.value = muted ? 0 : 0.88;
      }
    };

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      try {
        micSource?.disconnect();
      } catch {
        // ignore
      }
      try {
        micGain.disconnect();
      } catch {
        // ignore
      }
      try {
        systemSource.disconnect();
      } catch {
        // ignore
      }
      try {
        systemGain.disconnect();
      } catch {
        // ignore
      }
      try {
        compressor.disconnect();
      } catch {
        // ignore
      }
      try {
        mixedTrack.stop();
      } catch {
        // ignore
      }
      if (ctx) {
        const toClose = ctx;
        ctx = null;
        try {
          void toClose.close().catch(() => undefined);
        } catch {
          // ignore
        }
      }
    };

    return {
      mixedTrack,
      setMicMuted,
      setSystemMuted,
      dispose,
    };
  } catch {
    if (ctx) {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        // ignore
      }
    }
    return null;
  }
}
