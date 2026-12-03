export type CallRingtoneCategory = 'classic' | 'peaceful' | 'modern';

export type CallRingtoneId =
  // Classic & Loud (7)
  | 'classic_family_bell'
  | 'retro_rotary_ring'
  | 'crystal_digital_ring'
  | 'dual_line_phone'
  | 'bright_brass_bell'
  | 'classic_nokia_chime'
  | 'high_clarity_alert'
  // Peaceful & Deen Melodies (7)
  | 'deen_peaceful_chime'
  | 'royal_masjid_harp'
  | 'madinah_dawn_bell'
  | 'sufi_santoor_pluck'
  | 'fajr_gentle_chime'
  | 'serene_oud_harp'
  | 'noor_sky_melody'
  // Modern & Marimba (6)
  | 'whatsapp_marimba'
  | 'gentle_breeze_tone'
  | 'kalimba_water_drops'
  | 'sunny_xylophone'
  | 'soft_piano_arpeggio'
  | 'starlight_music_box';

export type CallRingVolumeLevel = 'normal' | 'loud' | 'max';
export type CallVibrationPattern = 'standard' | 'heartbeat' | 'rapid' | 'off';
export type CallRingbackStyle = 'classic_tring' | 'soft_marimba' | 'peaceful_chime';

export interface CallRingtonePreset {
  id: CallRingtoneId;
  category: CallRingtoneCategory;
  name: string;
  shortName: string;
  description: string;
}

export const CALL_RINGTONE_STORAGE_KEY = 'fdc_call_ringtone_v1';
export const CALL_RING_VOLUME_STORAGE_KEY = 'fdc_call_ring_volume_v1';
export const CALL_VIBRATE_STORAGE_KEY = 'fdc_call_vibrate_v1';
export const CALL_RINGBACK_STORAGE_KEY = 'fdc_call_ringback_v1';

export const DEFAULT_CALL_RINGTONE_ID: CallRingtoneId = 'whatsapp_marimba';
export const DEFAULT_CALL_RING_VOLUME: CallRingVolumeLevel = 'loud';
export const DEFAULT_CALL_VIBRATION: CallVibrationPattern = 'standard';
export const DEFAULT_CALL_RINGBACK: CallRingbackStyle = 'classic_tring';

export const CALL_RINGTONE_CHANGED_EVENT = 'fdc:call-ringtone-changed';

export const CALL_RINGTONE_PRESETS: CallRingtonePreset[] = [
  // Modern & Marimba (default WhatsApp Style Marimba first)
  {
    id: 'whatsapp_marimba',
    category: 'modern',
    name: 'WhatsApp Style Marimba',
    shortName: 'Marimba',
    description: 'Crisp, upbeat marimba motif repeating in clear rhythmic bursts.',
  },
  // Classic & Loud (7)
  {
    id: 'classic_family_bell',
    category: 'classic',
    name: 'Classic Family Bell',
    shortName: 'Family Bell',
    description: 'Loud, bright alternating dual-bell telephone ring for noisy rooms.',
  },
  {
    id: 'retro_rotary_ring',
    category: 'classic',
    name: 'Retro Rotary Ring',
    shortName: 'Rotary Ring',
    description: 'Authentic metallic twin-gong rotary trill with nostalgic punch.',
  },
  {
    id: 'crystal_digital_ring',
    category: 'classic',
    name: 'Crystal Digital Ring',
    shortName: 'Crystal Ring',
    description: 'High-clarity modern dual-tone digital arpeggio.',
  },
  {
    id: 'dual_line_phone',
    category: 'classic',
    name: 'Dual-Line Crisp Phone',
    shortName: 'Dual-Line',
    description: 'Clean twin-pulse office & home telephone cadence.',
  },
  {
    id: 'bright_brass_bell',
    category: 'classic',
    name: 'Bright Brass Bell',
    shortName: 'Brass Bell',
    description: 'Sharp, resonant brass chime triple-strike audible across rooms.',
  },
  {
    id: 'classic_nokia_chime',
    category: 'classic',
    name: 'Classic Nostalgic Chime',
    shortName: 'Nostalgic',
    description: 'Iconic upbeat classic mobile melody in crisp square-soft waves.',
  },
  {
    id: 'high_clarity_alert',
    category: 'classic',
    name: 'High-Clarity Daytime Ring',
    shortName: 'Daytime Alert',
    description: 'High-register piercing crisp chimes built for busy daytime markets.',
  },
  // Peaceful & Deen Melodies (7)
  {
    id: 'deen_peaceful_chime',
    category: 'peaceful',
    name: 'Deen Peaceful Chime',
    shortName: 'Peaceful Chime',
    description: 'Clear, resonant ascending pentatonic bell chords.',
  },
  {
    id: 'royal_masjid_harp',
    category: 'peaceful',
    name: 'Royal Masjid Harp',
    shortName: 'Masjid Harp',
    description: 'Melodic, resonant ascending harp pluck cascade.',
  },
  {
    id: 'madinah_dawn_bell',
    category: 'peaceful',
    name: 'Madinah Dawn Bell',
    shortName: 'Madinah Dawn',
    description: 'Warm, serene dawn temple-bell harmony with gentle octave bloom.',
  },
  {
    id: 'sufi_santoor_pluck',
    category: 'peaceful',
    name: 'Sufi Santoor Pluck',
    shortName: 'Santoor Pluck',
    description: 'Shimmering acoustic hammered-string cascade in Hijaz spirit.',
  },
  {
    id: 'fajr_gentle_chime',
    category: 'peaceful',
    name: 'Fajr Gentle Chime',
    shortName: 'Fajr Chime',
    description: 'Soft, respectful early-morning wind-chime triad.',
  },
  {
    id: 'serene_oud_harp',
    category: 'peaceful',
    name: 'Serene Oud & Harp',
    shortName: 'Oud & Harp',
    description: 'Rich plucked classical eastern cadence with warm resonance.',
  },
  {
    id: 'noor_sky_melody',
    category: 'peaceful',
    name: 'Noor Sky Melody',
    shortName: 'Noor Sky',
    description: 'Uplifting celestial bell progression with airy clarity.',
  },
  // Remaining Modern & Marimba (5)
  {
    id: 'gentle_breeze_tone',
    category: 'modern',
    name: 'Gentle Breeze Tone',
    shortName: 'Gentle Breeze',
    description: 'Clear, pleasant daytime triadic chime with warm clarity.',
  },
  {
    id: 'kalimba_water_drops',
    category: 'modern',
    name: 'Kalimba Water Drops',
    shortName: 'Kalimba Drops',
    description: 'Playful thumb-piano droplets stepping smoothly upward.',
  },
  {
    id: 'sunny_xylophone',
    category: 'modern',
    name: 'Sunny Morning Xylophone',
    shortName: 'Xylophone',
    description: 'Cheerful wooden mallet bounce with bright sparkling highs.',
  },
  {
    id: 'soft_piano_arpeggio',
    category: 'modern',
    name: 'Soft Piano Arpeggio',
    shortName: 'Soft Piano',
    description: 'Warm, expressive chord roll like a modern smartphone chime.',
  },
  {
    id: 'starlight_music_box',
    category: 'modern',
    name: 'Starlight Music Box',
    shortName: 'Music Box',
    description: 'Delicate crystalline music-box tines with high-speaker clarity.',
  },
];

export const CALL_RING_VOLUME_OPTIONS: Array<{
  id: CallRingVolumeLevel;
  label: string;
}> = [
  { id: 'normal', label: 'Normal' },
  { id: 'loud', label: 'Loud' },
  { id: 'max', label: 'Extra Loud' },
];

export const CALL_VIBRATION_OPTIONS: Array<{
  id: CallVibrationPattern;
  label: string;
}> = [
  { id: 'standard', label: 'Standard' },
  { id: 'heartbeat', label: 'Heartbeat' },
  { id: 'rapid', label: 'Rapid' },
  { id: 'off', label: 'Off' },
];

export const CALL_RINGBACK_OPTIONS: Array<{
  id: CallRingbackStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'classic_tring',
    label: 'Classic Tring-Tring',
    description: 'Clear dual-pulse waiting tone',
  },
  {
    id: 'soft_marimba',
    label: 'Soft Marimba',
    description: 'Warm gentle wooden motif',
  },
  {
    id: 'peaceful_chime',
    label: 'Peaceful Chime',
    description: 'Calm 2-note bell waiting tone',
  },
];

const VALID_RINGTONE_IDS = new Set<string>(
  CALL_RINGTONE_PRESETS.map((preset) => preset.id)
);
const VALID_VOLUME_LEVELS = new Set<string>(['normal', 'loud', 'max']);
const VALID_VIBRATION_PATTERNS = new Set<string>([
  'standard',
  'heartbeat',
  'rapid',
  'off',
]);
const VALID_RINGBACK_STYLES = new Set<string>([
  'classic_tring',
  'soft_marimba',
  'peaceful_chime',
]);

export function getCallRingtonePreset(
  id?: string | null
): CallRingtonePreset {
  const found = CALL_RINGTONE_PRESETS.find((preset) => preset.id === id);
  return (
    found ||
    CALL_RINGTONE_PRESETS.find(
      (preset) => preset.id === DEFAULT_CALL_RINGTONE_ID
    ) ||
    CALL_RINGTONE_PRESETS[0]
  );
}

export function getSavedCallRingtoneId(): CallRingtoneId {
  if (typeof window === 'undefined') {
    return DEFAULT_CALL_RINGTONE_ID;
  }
  try {
    const raw = window.localStorage.getItem(CALL_RINGTONE_STORAGE_KEY);
    if (raw && VALID_RINGTONE_IDS.has(raw)) {
      return raw as CallRingtoneId;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CALL_RINGTONE_ID;
}

export function setSavedCallRingtoneId(id: CallRingtoneId): void {
  const safeId = VALID_RINGTONE_IDS.has(id) ? id : DEFAULT_CALL_RINGTONE_ID;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CALL_RINGTONE_STORAGE_KEY, safeId);
  } catch {
    // ignore storage errors
  }
  try {
    window.dispatchEvent(
      new CustomEvent(CALL_RINGTONE_CHANGED_EVENT, { detail: { id: safeId } })
    );
  } catch {
    // ignore event errors
  }
}

export function getSavedCallRingVolume(): CallRingVolumeLevel {
  if (typeof window === 'undefined') return DEFAULT_CALL_RING_VOLUME;
  try {
    const raw = window.localStorage.getItem(CALL_RING_VOLUME_STORAGE_KEY);
    if (raw && VALID_VOLUME_LEVELS.has(raw)) {
      return raw as CallRingVolumeLevel;
    }
  } catch {
    // ignore
  }
  return DEFAULT_CALL_RING_VOLUME;
}

export function setSavedCallRingVolume(level: CallRingVolumeLevel): void {
  const safeLevel = VALID_VOLUME_LEVELS.has(level)
    ? level
    : DEFAULT_CALL_RING_VOLUME;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CALL_RING_VOLUME_STORAGE_KEY, safeLevel);
  } catch {
    // ignore
  }
  applyEngineVolume(safeLevel);
}

export function getSavedCallVibrationPattern(): CallVibrationPattern {
  if (typeof window === 'undefined') return DEFAULT_CALL_VIBRATION;
  try {
    const raw = window.localStorage.getItem(CALL_VIBRATE_STORAGE_KEY);
    if (raw && VALID_VIBRATION_PATTERNS.has(raw)) {
      return raw as CallVibrationPattern;
    }
  } catch {
    // ignore
  }
  return DEFAULT_CALL_VIBRATION;
}

export function setSavedCallVibrationPattern(
  pattern: CallVibrationPattern
): void {
  const safePattern = VALID_VIBRATION_PATTERNS.has(pattern)
    ? pattern
    : DEFAULT_CALL_VIBRATION;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CALL_VIBRATE_STORAGE_KEY, safePattern);
  } catch {
    // ignore
  }
}

export function getSavedCallRingbackStyle(): CallRingbackStyle {
  if (typeof window === 'undefined') return DEFAULT_CALL_RINGBACK;
  try {
    const raw = window.localStorage.getItem(CALL_RINGBACK_STORAGE_KEY);
    if (raw && VALID_RINGBACK_STYLES.has(raw)) {
      return raw as CallRingbackStyle;
    }
  } catch {
    // ignore
  }
  return DEFAULT_CALL_RINGBACK;
}

export function setSavedCallRingbackStyle(style: CallRingbackStyle): void {
  const safeStyle = VALID_RINGBACK_STYLES.has(style)
    ? style
    : DEFAULT_CALL_RINGBACK;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CALL_RINGBACK_STORAGE_KEY, safeStyle);
  } catch {
    // ignore
  }
}

function getVibrationSequence(
  pattern: CallVibrationPattern
): number[] | null {
  switch (pattern) {
    case 'heartbeat':
      return [140, 110, 240, 420, 140, 110, 240];
    case 'rapid':
      return [150, 90, 150, 90, 150, 90, 150];
    case 'off':
      return null;
    case 'standard':
    default:
      return [300, 180, 300];
  }
}

function triggerIncomingVibration(): void {
  if (typeof navigator === 'undefined') return;
  const seq = getVibrationSequence(getSavedCallVibrationPattern());
  if (!seq) return;
  try {
    navigator.vibrate?.(seq);
  } catch {
    // ignore vibration unsupported errors
  }
}

interface AudioEngineNodes {
  ctx: AudioContext;
  inputNode: AudioNode;
  preGainNode: GainNode;
  masterGainNode: GainNode;
}

let sharedAudioCtx: AudioContext | null = null;
let sharedAudioEngine: AudioEngineNodes | null = null;
let activePreviewStopper: (() => void) | null = null;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function getVolumeGains(level: CallRingVolumeLevel): {
  preGain: number;
  masterGain: number;
} {
  switch (level) {
    case 'normal':
      return { preGain: 0.68, masterGain: 0.65 };
    case 'max':
      return { preGain: 1.55, masterGain: 0.98 };
    case 'loud':
    default:
      return { preGain: 1.0, masterGain: 0.85 };
  }
}

function applyEngineVolume(level: CallRingVolumeLevel): void {
  if (!sharedAudioEngine) return;
  const { preGain, masterGain } = getVolumeGains(level);
  try {
    const now = sharedAudioEngine.ctx.currentTime;
    sharedAudioEngine.preGainNode.gain.setTargetAtTime(preGain, now, 0.015);
    sharedAudioEngine.masterGainNode.gain.setTargetAtTime(
      masterGain,
      now,
      0.015
    );
  } catch {
    sharedAudioEngine.preGainNode.gain.value = preGain;
    sharedAudioEngine.masterGainNode.gain.value = masterGain;
  }
}

function ensureAudioEngine(): AudioEngineNodes | null {
  const Ctx = getAudioContextConstructor();
  if (!Ctx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
    sharedAudioEngine = null;
  }

  if (!sharedAudioEngine) {
    const highpass = sharedAudioCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 180;
    highpass.Q.value = 0.7;

    const preGainNode = sharedAudioCtx.createGain();
    const compressor = sharedAudioCtx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.12;

    const masterGainNode = sharedAudioCtx.createGain();
    const { preGain, masterGain } = getVolumeGains(getSavedCallRingVolume());
    preGainNode.gain.value = preGain;
    masterGainNode.gain.value = masterGain;

    highpass.connect(preGainNode);
    preGainNode.connect(compressor);
    compressor.connect(masterGainNode);
    masterGainNode.connect(sharedAudioCtx.destination);

    sharedAudioEngine = {
      ctx: sharedAudioCtx,
      inputNode: highpass,
      preGainNode,
      masterGainNode,
    };
  }

  applyEngineVolume(getSavedCallRingVolume());
  return sharedAudioEngine;
}

/**
 * Call synchronously inside user tap handlers (e.g. Call button) so mobile
 * browsers allow subsequent ringback/ringtone playback cleanly.
 */
export function unlockCallRingtoneAudio(): void {
  try {
    const engine = ensureAudioEngine();
    if (!engine) return;
    if (engine.ctx.state === 'suspended') {
      void engine.ctx.resume().catch(() => undefined);
    }
    const silentBuffer = engine.ctx.createBuffer(1, 1, engine.ctx.sampleRate);
    const source = engine.ctx.createBufferSource();
    source.buffer = silentBuffer;
    source.connect(engine.ctx.destination);
    source.start(0);
  } catch {
    // ignore Web Audio unlock errors
  }
}

interface HarmonicNoteOptions {
  freq: number;
  startOffsetSec: number;
  durationSec: number;
  gain?: number;
  wave?: OscillatorType;
  harmonic2Gain?: number;
  harmonic3Gain?: number;
  harmonicRatio2?: number;
  harmonicRatio3?: number;
  attackSec?: number;
}

function scheduleHarmonicNote(
  engine: AudioEngineNodes,
  baseTime: number,
  opts: HarmonicNoteOptions
): void {
  const { ctx, inputNode } = engine;
  const startAt = baseTime + opts.startOffsetSec;
  const endAt = startAt + opts.durationSec;
  const peakGain = opts.gain ?? 0.34;
  const attackSec = opts.attackSec ?? 0.008;
  const wave = opts.wave ?? 'triangle';

  const noteGain = ctx.createGain();
  noteGain.gain.setValueAtTime(0.0001, startAt);
  noteGain.gain.exponentialRampToValueAtTime(
    Math.max(0.001, peakGain),
    startAt + attackSec
  );
  noteGain.gain.exponentialRampToValueAtTime(0.0001, endAt);
  noteGain.connect(inputNode);

  // Fundamental oscillator
  const osc1 = ctx.createOscillator();
  osc1.type = wave;
  osc1.frequency.setValueAtTime(opts.freq, startAt);
  osc1.connect(noteGain);
  osc1.start(startAt);
  osc1.stop(endAt + 0.02);

  // 2x / metallic clarity overtone
  const h2 = opts.harmonic2Gain ?? 0.42;
  if (h2 > 0) {
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(
      opts.freq * (opts.harmonicRatio2 ?? 2),
      startAt
    );
    g2.gain.value = h2;
    osc2.connect(g2);
    g2.connect(noteGain);
    osc2.start(startAt);
    osc2.stop(endAt + 0.02);
  }

  // 3x sparkle overtone
  const h3 = opts.harmonic3Gain ?? 0.16;
  if (h3 > 0) {
    const osc3 = ctx.createOscillator();
    const g3 = ctx.createGain();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(
      opts.freq * (opts.harmonicRatio3 ?? 3),
      startAt
    );
    g3.gain.value = h3;
    osc3.connect(g3);
    g3.connect(noteGain);
    osc3.start(startAt);
    osc3.stop(endAt + 0.02);
  }
}

function playRingtoneBurst(
  engine: AudioEngineNodes,
  presetId: CallRingtoneId
): number {
  const now = engine.ctx.currentTime + 0.015;

  switch (presetId) {
    // ------------------------------------------------------------------
    // MODERN & MARIMBA (6)
    // ------------------------------------------------------------------
    case 'whatsapp_marimba': {
      const notes: Array<[number, number, number]> = [
        [659.25, 0.0, 0.17],
        [783.99, 0.13, 0.17],
        [987.77, 0.26, 0.19],
        [1318.51, 0.39, 0.24],
        [987.77, 0.56, 0.17],
        [1174.66, 0.7, 0.22],
        [1318.51, 0.85, 0.32],
      ];
      notes.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.36,
          wave: 'triangle',
          harmonic2Gain: 0.48,
          harmonic3Gain: 0.18,
          attackSec: 0.006,
        });
      });
      return 2150;
    }

    case 'gentle_breeze_tone': {
      const breeze: Array<[number, number, number]> = [
        [587.33, 0.0, 0.38],
        [739.99, 0.15, 0.38],
        [880.0, 0.3, 0.44],
        [1174.66, 0.46, 0.58],
        [880.0, 0.72, 0.4],
        [1174.66, 0.88, 0.58],
      ];
      breeze.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.31,
          wave: 'sine',
          harmonic2Gain: 0.44,
          harmonic3Gain: 0.18,
          attackSec: 0.01,
        });
      });
      return 2350;
    }

    case 'kalimba_water_drops': {
      const drops: Array<[number, number, number]> = [
        [523.25, 0.0, 0.18], // C5
        [659.25, 0.11, 0.18], // E5
        [783.99, 0.22, 0.2], // G5
        [1046.5, 0.34, 0.24], // C6
        [1318.51, 0.48, 0.28], // E6
        [1046.5, 0.66, 0.22], // C6
        [1567.98, 0.82, 0.35], // G6
      ];
      drops.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.34,
          wave: 'sine',
          harmonic2Gain: 0.32,
          harmonic3Gain: 0.08,
          attackSec: 0.005,
        });
      });
      return 2100;
    }

    case 'sunny_xylophone': {
      const bounce: Array<[number, number, number]> = [
        [698.46, 0.0, 0.14], // F5
        [880.0, 0.1, 0.14], // A5
        [1046.5, 0.2, 0.16], // C6
        [1396.91, 0.3, 0.22], // F6
        [1046.5, 0.46, 0.14], // C6
        [1396.91, 0.58, 0.24], // F6
        [1760.0, 0.72, 0.28], // A6
      ];
      bounce.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.33,
          wave: 'triangle',
          harmonic2Gain: 0.5,
          harmonic3Gain: 0.24,
          attackSec: 0.004,
        });
      });
      return 2050;
    }

    case 'soft_piano_arpeggio': {
      const chords: Array<[number, number, number]> = [
        [440.0, 0.0, 0.55], // A4
        [523.25, 0.09, 0.52], // C5
        [659.25, 0.18, 0.52], // E5
        [880.0, 0.27, 0.62], // A5
        [783.99, 0.52, 0.5], // G5
        [987.77, 0.63, 0.52], // B5
        [1174.66, 0.74, 0.68], // D6
      ];
      chords.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.28,
          wave: 'triangle',
          harmonic2Gain: 0.36,
          harmonic3Gain: 0.14,
          attackSec: 0.012,
        });
      });
      return 2400;
    }

    case 'starlight_music_box': {
      const box: Array<[number, number, number]> = [
        [1046.5, 0.0, 0.28], // C6
        [1318.51, 0.14, 0.28], // E6
        [1567.98, 0.28, 0.3], // G6
        [1975.53, 0.42, 0.36], // B6
        [1567.98, 0.6, 0.28], // G6
        [2093.0, 0.74, 0.44], // C7
      ];
      box.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.29,
          wave: 'sine',
          harmonic2Gain: 0.4,
          harmonic3Gain: 0.12,
          attackSec: 0.004,
        });
      });
      return 2250;
    }

    // ------------------------------------------------------------------
    // CLASSIC & LOUD (7)
    // ------------------------------------------------------------------
    case 'classic_family_bell': {
      const pulses = 10;
      for (let i = 0; i < pulses; i++) {
        const freq = i % 2 === 0 ? 1180 : 1480;
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: i * 0.055,
          durationSec: 0.065,
          gain: 0.38,
          wave: 'triangle',
          harmonic2Gain: 0.52,
          harmonic3Gain: 0.26,
          attackSec: 0.004,
        });
      }
      for (let i = 0; i < pulses; i++) {
        const freq = i % 2 === 0 ? 1180 : 1480;
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: 0.72 + i * 0.055,
          durationSec: 0.065,
          gain: 0.38,
          wave: 'triangle',
          harmonic2Gain: 0.52,
          harmonic3Gain: 0.26,
          attackSec: 0.004,
        });
      }
      return 2400;
    }

    case 'retro_rotary_ring': {
      // Rapid metallic twin-gong rotary bursts (22 strikes in 1.15s)
      for (let i = 0; i < 16; i++) {
        const freq = i % 2 === 0 ? 960 : 1240;
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: i * 0.042,
          durationSec: 0.048,
          gain: 0.37,
          wave: 'triangle',
          harmonic2Gain: 0.55,
          harmonic3Gain: 0.3,
          harmonicRatio2: 2.41,
          harmonicRatio3: 3.18,
          attackSec: 0.003,
        });
      }
      return 2200;
    }

    case 'crystal_digital_ring': {
      const pairs: Array<[number, number, number]> = [
        [880.0, 1318.51, 0.0],
        [987.77, 1479.98, 0.14],
        [1174.66, 1760.0, 0.28],
        [1318.51, 1975.53, 0.42],
        [1174.66, 1760.0, 0.66],
        [1318.51, 1975.53, 0.8],
      ];
      pairs.forEach(([f1, f2, offset]) => {
        scheduleHarmonicNote(engine, now, {
          freq: f1,
          startOffsetSec: offset,
          durationSec: 0.22,
          gain: 0.26,
          wave: 'triangle',
          harmonic2Gain: 0.38,
          harmonic3Gain: 0.14,
          attackSec: 0.005,
        });
        scheduleHarmonicNote(engine, now, {
          freq: f2,
          startOffsetSec: offset,
          durationSec: 0.22,
          gain: 0.22,
          wave: 'sine',
          harmonic2Gain: 0.32,
          harmonic3Gain: 0.1,
          attackSec: 0.005,
        });
      });
      return 2150;
    }

    case 'dual_line_phone': {
      // Classic twin-pulse phone warble: pulse 1 -> short gap -> pulse 2
      [0.0, 0.55].forEach((burstStart) => {
        [784, 1046.5].forEach((freq) => {
          scheduleHarmonicNote(engine, now, {
            freq,
            startOffsetSec: burstStart,
            durationSec: 0.38,
            gain: 0.28,
            wave: 'triangle',
            harmonic2Gain: 0.45,
            harmonic3Gain: 0.2,
            attackSec: 0.008,
          });
        });
      });
      return 2350;
    }

    case 'bright_brass_bell': {
      const strikes: Array<[number, number, number]> = [
        [783.99, 0.0, 0.32], // G5
        [987.77, 0.18, 0.32], // B5
        [1174.66, 0.36, 0.42], // D6
        [1567.98, 0.54, 0.55], // G6
      ];
      strikes.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.36,
          wave: 'triangle',
          harmonic2Gain: 0.6,
          harmonic3Gain: 0.28,
          harmonicRatio2: 2.0,
          harmonicRatio3: 2.756,
          attackSec: 0.004,
        });
      });
      return 2250;
    }

    case 'classic_nokia_chime': {
      // Iconic upbeat classic mobile waltz motif
      const motif: Array<[number, number, number]> = [
        [1318.51, 0.0, 0.12], // E6
        [1174.66, 0.12, 0.12], // D6
        [739.99, 0.24, 0.22], // F#5
        [830.61, 0.46, 0.22], // G#5
        [1108.73, 0.68, 0.12], // C#6
        [987.77, 0.8, 0.12], // B5
        [587.33, 0.92, 0.22], // D5
        [659.25, 1.14, 0.24], // E5
        [987.77, 1.38, 0.12], // B5
        [880.0, 1.5, 0.12], // A5
        [554.37, 1.62, 0.22], // C#5
        [659.25, 1.84, 0.22], // E5
        [880.0, 2.06, 0.42], // A5
      ];
      motif.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.32,
          wave: 'triangle',
          harmonic2Gain: 0.42,
          harmonic3Gain: 0.16,
          attackSec: 0.005,
        });
      });
      return 3100;
    }

    case 'high_clarity_alert': {
      // Piercing high-clarity chime bursts for crowded / outdoor settings
      const pips: Array<[number, number, number]> = [
        [1396.91, 0.0, 0.13],
        [1760.0, 0.12, 0.13],
        [2093.0, 0.24, 0.18],
        [1760.0, 0.46, 0.13],
        [2093.0, 0.58, 0.24],
      ];
      pips.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.36,
          wave: 'triangle',
          harmonic2Gain: 0.48,
          harmonic3Gain: 0.2,
          attackSec: 0.004,
        });
      });
      return 1900;
    }

    // ------------------------------------------------------------------
    // PEACEFUL & DEEN MELODIES (7)
    // ------------------------------------------------------------------
    case 'deen_peaceful_chime': {
      const notes: Array<[number, number, number]> = [
        [523.25, 0.0, 0.45],
        [587.33, 0.16, 0.45],
        [659.25, 0.32, 0.48],
        [783.99, 0.48, 0.55],
        [1046.5, 0.64, 0.75],
        [783.99, 0.88, 0.55],
      ];
      notes.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.33,
          wave: 'sine',
          harmonic2Gain: 0.46,
          harmonic3Gain: 0.2,
          attackSec: 0.01,
        });
      });
      return 2450;
    }

    case 'royal_masjid_harp': {
      const harpScale: Array<[number, number, number]> = [
        [440.0, 0.0, 0.52],
        [554.37, 0.11, 0.52],
        [659.25, 0.22, 0.54],
        [880.0, 0.33, 0.58],
        [1108.73, 0.44, 0.64],
        [1318.51, 0.55, 0.78],
        [880.0, 0.78, 0.58],
        [1318.51, 0.9, 0.72],
      ];
      harpScale.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.32,
          wave: 'triangle',
          harmonic2Gain: 0.5,
          harmonic3Gain: 0.24,
          attackSec: 0.006,
        });
      });
      return 2500;
    }

    case 'madinah_dawn_bell': {
      // Warm dawn harmonic bells: E4 -> B4 -> E5 -> G#5 -> B5
      const dawn: Array<[number, number, number]> = [
        [493.88, 0.0, 0.62], // B4
        [659.25, 0.2, 0.62], // E5
        [830.61, 0.4, 0.65], // G#5
        [987.77, 0.6, 0.8], // B5
        [659.25, 0.92, 0.65], // E5
      ];
      dawn.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.33,
          wave: 'sine',
          harmonic2Gain: 0.5,
          harmonic3Gain: 0.22,
          attackSec: 0.014,
        });
      });
      return 2600;
    }

    case 'sufi_santoor_pluck': {
      // Crisp hammered santoor in warm D Hijaz motif: D5 - Eb5 - F#5 - G5 - A5 - D6
      const santoor: Array<[number, number, number]> = [
        [587.33, 0.0, 0.36], // D5
        [622.25, 0.13, 0.36], // Eb5
        [739.99, 0.26, 0.38], // F#5
        [783.99, 0.39, 0.4], // G5
        [880.0, 0.52, 0.48], // A5
        [1174.66, 0.68, 0.62], // D6
        [880.0, 0.92, 0.48], // A5
      ];
      santoor.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.34,
          wave: 'triangle',
          harmonic2Gain: 0.54,
          harmonic3Gain: 0.28,
          attackSec: 0.004,
        });
      });
      return 2500;
    }

    case 'fajr_gentle_chime': {
      // Soft dawn triad: F5 -> A5 -> C6 -> A5
      const fajr: Array<[number, number, number]> = [
        [698.46, 0.0, 0.55], // F5
        [880.0, 0.22, 0.55], // A5
        [1046.5, 0.44, 0.72], // C6
        [880.0, 0.78, 0.58], // A5
      ];
      fajr.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.3,
          wave: 'sine',
          harmonic2Gain: 0.38,
          harmonic3Gain: 0.12,
          attackSec: 0.018,
        });
      });
      return 2600;
    }

    case 'serene_oud_harp': {
      // Plucked eastern G-minor / Nahawand cadence: G4 - A4 - Bb4 - D5 - G5
      const oud: Array<[number, number, number]> = [
        [392.0, 0.0, 0.44], // G4
        [440.0, 0.14, 0.42], // A4
        [466.16, 0.28, 0.45], // Bb4
        [587.33, 0.42, 0.52], // D5
        [783.99, 0.58, 0.66], // G5
        [587.33, 0.84, 0.52], // D5
        [783.99, 1.0, 0.64], // G5
      ];
      oud.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.34,
          wave: 'triangle',
          harmonic2Gain: 0.46,
          harmonic3Gain: 0.22,
          attackSec: 0.007,
        });
      });
      return 2650;
    }

    case 'noor_sky_melody':
    default: {
      // Uplifting bright sky bell progression: C5 -> G5 -> D6 -> C6
      const noor: Array<[number, number, number]> = [
        [523.25, 0.0, 0.46], // C5
        [783.99, 0.16, 0.46], // G5
        [1174.66, 0.32, 0.52], // D6
        [1046.5, 0.52, 0.68], // C6
        [1318.51, 0.74, 0.72], // E6
      ];
      noor.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.32,
          wave: 'sine',
          harmonic2Gain: 0.45,
          harmonic3Gain: 0.18,
          attackSec: 0.01,
        });
      });
      return 2500;
    }
  }
}

let cachedRingtoneFallbackDataUrl: string | null = null;

function getIncomingRingtoneFallbackWavDataUrl(): string | null {
  if (cachedRingtoneFallbackDataUrl) return cachedRingtoneFallbackDataUrl;
  if (typeof window === 'undefined' || typeof btoa !== 'function') {
    return null;
  }

  try {
    const sampleRate = 16000;
    const durationSec = 2.2;
    const numSamples = Math.round(sampleRate * durationSec);
    const dataByteLength = numSamples * 2;
    const bytes = new Uint8Array(44 + dataByteLength);
    const view = new DataView(bytes.buffer);

    const writeAscii = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i += 1) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    };

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataByteLength, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataByteLength, true);

    // Clear 4-note ascending bell/marimba motif with tail silence (E5 -> G5 -> B5 -> E6)
    const notes: Array<[number, number, number]> = [
      [659.25, 0.0, 0.24],
      [783.99, 0.14, 0.24],
      [987.77, 0.28, 0.26],
      [1318.51, 0.44, 0.42],
    ];

    for (let i = 0; i < numSamples; i += 1) {
      const t = i / sampleRate;
      let sample = 0;
      for (const [freq, startSec, durSec] of notes) {
        if (t >= startSec && t < startSec + durSec) {
          const localT = t - startSec;
          const attack = Math.min(1, localT / 0.008);
          const decay = Math.exp((-4.8 * localT) / durSec);
          const fundamental = Math.sin(2 * Math.PI * freq * localT);
          const harmonic = 0.32 * Math.sin(2 * Math.PI * freq * 2 * localT);
          sample += (fundamental + harmonic) * attack * decay * 0.42;
        }
      }
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
    }

    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const slice = bytes.subarray(offset, offset + chunkSize);
      binary += String.fromCharCode(...slice);
    }

    cachedRingtoneFallbackDataUrl = `data:audio/wav;base64,${btoa(binary)}`;
    return cachedRingtoneFallbackDataUrl;
  } catch {
    return null;
  }
}

function getFallbackHtmlAudioVolume(level: CallRingVolumeLevel): number {
  switch (level) {
    case 'normal':
      return 0.55;
    case 'max':
      return 1.0;
    case 'loud':
    default:
      return 0.85;
  }
}

export function startIncomingRingtone(overrideId?: CallRingtoneId): () => void {
  let stopped = false;
  let timerId: number | null = null;
  let cleanupUnlockListeners: (() => void) | null = null;
  let fallbackAudio: HTMLAudioElement | null = null;
  const presetId = overrideId || getSavedCallRingtoneId();

  const stopFallbackAudio = () => {
    if (!fallbackAudio) return;
    try {
      fallbackAudio.loop = false;
      fallbackAudio.pause();
      fallbackAudio.currentTime = 0;
    } catch {
      // ignore HTMLAudioElement cleanup errors
    }
  };

  const startFallbackAudio = () => {
    if (stopped || typeof Audio === 'undefined') return;
    const dataUrl = getIncomingRingtoneFallbackWavDataUrl();
    if (!dataUrl) return;
    try {
      if (!fallbackAudio) {
        fallbackAudio = new Audio(dataUrl);
        fallbackAudio.preload = 'auto';
        fallbackAudio.setAttribute('playsinline', 'true');
      }
      fallbackAudio.loop = true;
      fallbackAudio.volume = getFallbackHtmlAudioVolume(
        getSavedCallRingVolume()
      );
      if (fallbackAudio.paused) {
        void fallbackAudio.play().catch(() => undefined);
      }
    } catch {
      // Autoplay policies may still block un-gestured media; ignore gracefully
    }
  };

  const triggerCycle = () => {
    if (stopped || typeof window === 'undefined') return;

    let cadenceMs = 2300;
    try {
      const engine = ensureAudioEngine();
      if (engine && engine.ctx.state === 'running') {
        stopFallbackAudio();
        cadenceMs = playRingtoneBurst(engine, presetId);
      } else {
        if (engine && engine.ctx.state === 'suspended') {
          void engine.ctx
            .resume()
            .then(() => {
              if (!stopped && engine.ctx.state === 'running') {
                stopFallbackAudio();
              }
            })
            .catch(() => undefined);
        }
        startFallbackAudio();

        if (!cleanupUnlockListeners) {
          const resumeOnGesture = () => {
            if (stopped) return;
            if (engine) {
              void engine.ctx
                .resume()
                .then(() => {
                  if (!stopped && engine.ctx.state === 'running') {
                    stopFallbackAudio();
                    playRingtoneBurst(engine, presetId);
                  } else if (!stopped) {
                    startFallbackAudio();
                  }
                })
                .catch(() => {
                  if (!stopped) startFallbackAudio();
                });
            } else {
              startFallbackAudio();
            }
            cleanupUnlockListeners?.();
            cleanupUnlockListeners = null;
          };
          window.addEventListener('touchend', resumeOnGesture, {
            capture: true,
            passive: true,
          });
          window.addEventListener('click', resumeOnGesture, {
            capture: true,
            passive: true,
          });
          cleanupUnlockListeners = () => {
            window.removeEventListener('touchend', resumeOnGesture, {
              capture: true,
            });
            window.removeEventListener('click', resumeOnGesture, {
              capture: true,
            });
          };
        }
      }
    } catch {
      startFallbackAudio();
    }

    triggerIncomingVibration();
    timerId = window.setTimeout(triggerCycle, cadenceMs);
  };

  triggerCycle();

  return () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    cleanupUnlockListeners?.();
    cleanupUnlockListeners = null;
    stopFallbackAudio();
    fallbackAudio = null;
    if (typeof navigator !== 'undefined') {
      try {
        navigator.vibrate?.(0);
      } catch {
        // ignore
      }
    }
  };
}

function playRingbackBurst(
  engine: AudioEngineNodes,
  style: CallRingbackStyle
): number {
  const now = engine.ctx.currentTime + 0.015;

  switch (style) {
    case 'soft_marimba': {
      const notes: Array<[number, number, number]> = [
        [659.25, 0.0, 0.22], // E5
        [783.99, 0.16, 0.22], // G5
        [987.77, 0.32, 0.3], // B5
      ];
      notes.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.22,
          wave: 'triangle',
          harmonic2Gain: 0.34,
          harmonic3Gain: 0.08,
          attackSec: 0.01,
        });
      });
      return 2400;
    }

    case 'peaceful_chime': {
      const notes: Array<[number, number, number]> = [
        [523.25, 0.0, 0.42], // C5
        [783.99, 0.22, 0.56], // G5
      ];
      notes.forEach(([freq, offset, dur]) => {
        scheduleHarmonicNote(engine, now, {
          freq,
          startOffsetSec: offset,
          durationSec: dur,
          gain: 0.21,
          wave: 'sine',
          harmonic2Gain: 0.32,
          harmonic3Gain: 0.08,
          attackSec: 0.015,
        });
      });
      return 2600;
    }

    case 'classic_tring':
    default: {
      // Dual-pulse "tring-tring": 400ms on, 200ms gap, 400ms on, 2000ms pause (3000ms total)
      const freqs = [440, 480];
      [0.0, 0.6].forEach((offset) => {
        freqs.forEach((freq) => {
          scheduleHarmonicNote(engine, now, {
            freq,
            startOffsetSec: offset,
            durationSec: 0.4,
            gain: 0.2,
            wave: 'sine',
            harmonic2Gain: 0.35,
            harmonic3Gain: 0.08,
            attackSec: 0.015,
          });
        });
      });
      return 3000;
    }
  }
}

export function startOutgoingRingbackTone(
  overrideStyle?: CallRingbackStyle
): () => void {
  let stopped = false;
  let timerId: number | null = null;
  const style = overrideStyle || getSavedCallRingbackStyle();

  const triggerRingbackCycle = () => {
    if (stopped || typeof window === 'undefined') return;
    let cadenceMs = 3000;
    try {
      const engine = ensureAudioEngine();
      if (engine) {
        if (engine.ctx.state === 'suspended') {
          void engine.ctx.resume().catch(() => undefined);
        }
        cadenceMs = playRingbackBurst(engine, style);
      }
    } catch {
      // ignore audio errors
    }

    timerId = window.setTimeout(triggerRingbackCycle, cadenceMs);
  };

  triggerRingbackCycle();

  return () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };
}

/**
 * Plays a gentle 2-beep Web Audio chime every 5,000 ms for an active call user
 * receiving a 2nd incoming call. Uses output-only Web Audio nodes so active
 * mic/Bluetooth tracks are never touched.
 */
export function startCallWaitingBeepLoop(): () => void {
  let stopped = false;
  let timerId: number | null = null;

  const triggerChime = () => {
    if (stopped || typeof window === 'undefined') return;
    try {
      const engine = ensureAudioEngine();
      if (engine) {
        if (engine.ctx.state === 'suspended') {
          void engine.ctx.resume().catch(() => undefined);
        }
        const now = engine.ctx.currentTime + 0.015;
        [0.0, 0.24].forEach((offsetSec) => {
          scheduleHarmonicNote(engine, now, {
            freq: 880,
            startOffsetSec: offsetSec,
            durationSec: 0.11,
            gain: 0.14,
            wave: 'sine',
            harmonic2Gain: 0.14,
            harmonic3Gain: 0,
            attackSec: 0.008,
          });
        });
      }
    } catch {
      // ignore Web Audio errors
    }

    timerId = window.setTimeout(triggerChime, 5000);
  };

  triggerChime();

  return () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };
}

/**
 * Plays a gentle telecom-style waiting ringback cadence for the 2nd caller
 * while the peer is currently on another 1-to-1 call.
 */
export function startCallWaitingRingbackTone(): () => void {
  let stopped = false;
  let timerId: number | null = null;

  const triggerCycle = () => {
    if (stopped || typeof window === 'undefined') return;
    try {
      const engine = ensureAudioEngine();
      if (engine) {
        if (engine.ctx.state === 'suspended') {
          void engine.ctx.resume().catch(() => undefined);
        }
        const now = engine.ctx.currentTime + 0.015;
        [440, 480].forEach((freq) => {
          scheduleHarmonicNote(engine, now, {
            freq,
            startOffsetSec: 0.0,
            durationSec: 0.26,
            gain: 0.15,
            wave: 'sine',
            harmonic2Gain: 0.18,
            harmonic3Gain: 0,
            attackSec: 0.015,
          });
        });
      }
    } catch {
      // ignore Web Audio errors
    }

    timerId = window.setTimeout(triggerCycle, 3200);
  };

  triggerCycle();

  return () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };
}

export function stopCallRingtonePreview(): void {
  if (activePreviewStopper) {
    activePreviewStopper();
    activePreviewStopper = null;
  }
}

export interface PreviewRingtoneOptions {
  maxDurationMs?: number;
  onAutoStop?: () => void;
}

export function previewCallRingtone(
  id: CallRingtoneId,
  options?: PreviewRingtoneOptions
): () => void {
  stopCallRingtonePreview();
  unlockCallRingtoneAudio();

  const maxDurationMs = options?.maxDurationMs ?? 5200;
  let cleanedUp = false;
  let autoStopTimer: number | null = null;

  const stopRing = startIncomingRingtone(id);

  const stop = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (autoStopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    stopRing();
    if (activePreviewStopper === stop) {
      activePreviewStopper = null;
    }
  };

  activePreviewStopper = stop;

  if (typeof window !== 'undefined' && maxDurationMs > 0) {
    autoStopTimer = window.setTimeout(() => {
      stop();
      options?.onAutoStop?.();
    }, maxDurationMs);
  }

  return stop;
}

export function previewCallRingbackTone(
  style?: CallRingbackStyle,
  options?: PreviewRingtoneOptions
): () => void {
  stopCallRingtonePreview();
  unlockCallRingtoneAudio();

  const maxDurationMs = options?.maxDurationMs ?? 4500;
  let cleanedUp = false;
  let autoStopTimer: number | null = null;

  const stopRingback = startOutgoingRingbackTone(
    style || getSavedCallRingbackStyle()
  );

  const stop = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (autoStopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    stopRingback();
    if (activePreviewStopper === stop) {
      activePreviewStopper = null;
    }
  };

  activePreviewStopper = stop;

  if (typeof window !== 'undefined' && maxDurationMs > 0) {
    autoStopTimer = window.setTimeout(() => {
      stop();
      options?.onAutoStop?.();
    }, maxDurationMs);
  }

  return stop;
}
