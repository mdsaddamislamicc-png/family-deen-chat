import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  Moon,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';

interface KidsTouchCanvasModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ShapeCategory =
  | 'combo'
  | 'animals'
  | 'circles'
  | 'rings'
  | 'stars'
  | 'crescents'
  | 'flowers'
  | 'bubbles';

type CuteAnimalKind =
  | 'bunny'
  | 'pony'
  | 'bird'
  | 'butterfly'
  | 'fish'
  | 'kitten';

type SoundPreset =
  | 'mx_prime'
  | 'mx_marimba'
  | 'santoor'
  | 'bubbles'
  | 'bell'
  | 'mute';

type CornerId = 'tl' | 'tr' | 'bl' | 'br';

interface CanvasParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  startRadius: number;
  maxRadius: number;
  createdAt: number;
  lifetimeMs: number;
  rotation: number;
  rotationSpeed: number;
  color: string;
  secondaryColor: string;
  paletteIndex: number;
  shape: Exclude<ShapeCategory, 'combo'>;
  animalKind?: CuteAnimalKind;
}

const SHAPE_OPTIONS: Array<{ id: ShapeCategory; label: string }> = [
  { id: 'combo', label: 'Combo' },
  { id: 'animals', label: 'Cute Animals' },
  { id: 'circles', label: 'Circles' },
  { id: 'rings', label: 'Rings' },
  { id: 'stars', label: 'Stars' },
  { id: 'crescents', label: 'Crescents' },
  { id: 'flowers', label: 'Flowers' },
  { id: 'bubbles', label: 'Bubbles' },
];

const SOUND_OPTIONS: Array<{ id: SoundPreset; label: string }> = [
  { id: 'mx_prime', label: 'MX Prime' },
  { id: 'mx_marimba', label: 'MX Marimba' },
  { id: 'santoor', label: 'Santoor' },
  { id: 'bubbles', label: 'Bubbles' },
  { id: 'bell', label: 'Soft Bell' },
  { id: 'mute', label: 'Mute' },
];

const GEOMETRIC_SHAPES: Array<Exclude<ShapeCategory, 'combo' | 'animals'>> = [
  'circles',
  'rings',
  'stars',
  'crescents',
  'flowers',
  'bubbles',
];

const CUTE_ANIMALS: CuteAnimalKind[] = [
  'bunny',
  'pony',
  'bird',
  'butterfly',
  'fish',
  'kitten',
];

// Ultra-bright HD neon/highlight color pairs against pure #05070A contrast
const PALETTE: Array<[string, string]> = [
  ['#00F5FF', '#B8FDFF'], // Vivid cyan
  ['#A3FF12', '#E0FF9E'], // Electric lime
  ['#FFD60A', '#FFF4A3'], // Golden yellow
  ['#FF2E93', '#FFB0D9'], // Hot magenta
  ['#FF6B4A', '#FFC0B0'], // Bright coral
  ['#38BDF8', '#BAE6FD'], // Sky blue
  ['#B47BFF', '#E6D1FF'], // Electric violet
];

// Deep, high-contrast saturated HD color pairs against pure #FFFFFF contrast
const LIGHT_PALETTE: Array<[string, string]> = [
  ['#1D4ED8', '#60A5FA'], // Vivid royal blue
  ['#DC2626', '#F87171'], // Crimson red
  ['#059669', '#34D399'], // Emerald green
  ['#7C3AED', '#A78BFA'], // Deep violet
  ['#EA580C', '#FB923C'], // Vibrant orange
  ['#DB2777', '#F472B6'], // Rich magenta
  ['#D97706', '#FBBF24'], // Warm gold
];

// Thin, delicate higher-octave bell-chime register for MX Prime (F5..A6)
const MX_PRIME_FREQS = [
  698.46, // 0: F5 (698Hz)
  783.99, // 1: G5 (784Hz)
  880.0, // 2: A5 (880Hz)
  1046.5, // 3: C6 (1046Hz)
  1174.66, // 4: D6 (1175Hz)
  1396.91, // 5: F6 (1397Hz)
  1567.98, // 6: G6 (1568Hz)
  1760.0, // 7: A6 (1760Hz)
];

// Warm natural wooden Marimba / Kalimba register (F4..A5)
const MX_MARIMBA_FREQS = [
  349.23, // 0: F4 (349Hz)
  392.0, // 1: G4 (392Hz)
  440.0, // 2: A4 (440Hz)
  523.25, // 3: C5 (523Hz)
  587.33, // 4: D5 (587Hz)
  698.46, // 5: F5 (698Hz)
  783.99, // 6: G5 (784Hz)
  880.0, // 7: A5 (880Hz)
];

// Sweet "tun-tan-tin-tun" MX-Player-style melodic contour
const MX_MELODY_SEQUENCE = [0, 2, 4, 3, 5, 4, 6, 7, 5, 4, 2, 3, 1, 2, 5, 4];

// Peaceful Raga Bhupali pentatonic scale (Sa Re Ga Pa Dha) across 2 octaves
const BHUPALI_PENTATONIC_FREQS = [
  261.63, // C4 (Sa)
  293.66, // D4 (Re)
  329.63, // E4 (Ga)
  392.0, // G4 (Pa)
  440.0, // A4 (Dha)
  523.25, // C5 (Sa')
  587.33, // D5 (Re')
  659.25, // E5 (Ga')
  783.99, // G5 (Pa')
  880.0, // A5 (Dha')
];

const HOLD_UNLOCK_MS = 2000;
const CORNER_SEQUENCE_TIMEOUT_MS = 6000;
const MAX_ACTIVE_PARTICLES = 28;
const MIN_LIFETIME_MS = 1200;
const MAX_LIFETIME_MS = 1600;

export const KidsTouchCanvasModal: React.FC<KidsTouchCanvasModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [shapeCategory, setShapeCategory] = useState<ShapeCategory>('combo');
  const [soundPreset, setSoundPreset] = useState<SoundPreset>('mx_prime');
  const [canvasTheme, setCanvasTheme] = useState<'dark' | 'white'>('dark');
  const [kidsLock, setKidsLock] = useState(false);
  const [tappedCorners, setTappedCorners] = useState<CornerId[]>([]);
  const [holdProgress, setHoldProgress] = useState(0);
  const [lockGuideHighlighted, setLockGuideHighlighted] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<CanvasParticle[]>([]);
  const activePointersRef = useRef<
    Map<number, { lastX: number; lastY: number; lastSpawnAt: number }>
  >(new Map());
  const comboIndexRef = useRef(0);
  const animalIndexRef = useRef(0);
  const noteStepRef = useRef(0);
  const marimbaStepRef = useRef(0);
  const shapeCategoryRef = useRef<ShapeCategory>(shapeCategory);
  const soundPresetRef = useRef<SoundPreset>(soundPreset);
  const canvasThemeRef = useRef<'dark' | 'white'>(canvasTheme);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const warmBusRef = useRef<AudioNode | null>(null);
  const marimbaTailSendRef = useRef<AudioNode | null>(null);
  const primeTailSendRef = useRef<AudioNode | null>(null);
  const activeMarimbaVoicesRef = useRef<
    Array<{
      stopAt: number;
      gain: GainNode;
      osc1: OscillatorNode;
      osc2: OscillatorNode;
      osc3?: OscillatorNode;
    }>
  >([]);
  const lastSoundAtRef = useRef(0);
  const lastDragSoundAtRef = useRef(0);

  const cornerResetTimerRef = useRef<number | null>(null);
  const guideHighlightTimerRef = useRef<number | null>(null);
  const holdFrameRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);

  useEffect(() => {
    shapeCategoryRef.current = shapeCategory;
  }, [shapeCategory]);

  useEffect(() => {
    soundPresetRef.current = soundPreset;
  }, [soundPreset]);

  useEffect(() => {
    canvasThemeRef.current = canvasTheme;
  }, [canvasTheme]);

  const stopCornerHold = useCallback(() => {
    if (holdFrameRef.current !== null) {
      cancelAnimationFrame(holdFrameRef.current);
      holdFrameRef.current = null;
    }
    holdStartRef.current = null;
    setHoldProgress(0);
  }, []);

  const closeAudioContext = useCallback(() => {
    warmBusRef.current = null;
    marimbaTailSendRef.current = null;
    primeTailSendRef.current = null;
    activeMarimbaVoicesRef.current = [];
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      try {
        void ctx.close();
      } catch {
        // ignore audio context close errors
      }
    }
  }, []);

  const triggerLockGuideHighlight = useCallback(() => {
    setLockGuideHighlighted(true);
    if (guideHighlightTimerRef.current !== null) {
      window.clearTimeout(guideHighlightTimerRef.current);
    }
    guideHighlightTimerRef.current = window.setTimeout(() => {
      setLockGuideHighlighted(false);
      guideHighlightTimerRef.current = null;
    }, 2200);
  }, []);

  const handleBackPress = useCallback(() => {
    if (kidsLock) {
      triggerLockGuideHighlight();
      return;
    }
    onClose();
  }, [kidsLock, onClose, triggerLockGuideHighlight]);

  useBackHandler(isOpen, handleBackPress, 28);

  // Reset transient state & cleanup when modal closes
  useEffect(() => {
    if (!isOpen) {
      particlesRef.current = [];
      activePointersRef.current.clear();
      setKidsLock(false);
      setTappedCorners([]);
      setLockGuideHighlighted(false);
      stopCornerHold();
      if (cornerResetTimerRef.current !== null) {
        window.clearTimeout(cornerResetTimerRef.current);
        cornerResetTimerRef.current = null;
      }
      if (guideHighlightTimerRef.current !== null) {
        window.clearTimeout(guideHighlightTimerRef.current);
        guideHighlightTimerRef.current = null;
      }
      closeAudioContext();
    }
  }, [isOpen, stopCornerHold, closeAudioContext]);

  useEffect(() => {
    return () => {
      stopCornerHold();
      closeAudioContext();
      if (cornerResetTimerRef.current !== null) {
        window.clearTimeout(cornerResetTimerRef.current);
      }
      if (guideHighlightTimerRef.current !== null) {
        window.clearTimeout(guideHighlightTimerRef.current);
      }
    };
  }, [stopCornerHold, closeAudioContext]);

  const ensureWarmAudioDestination = useCallback((): {
    ctx: AudioContext;
    destination: AudioNode;
    marimbaTailSend: AudioNode | null;
    primeTailSend: AudioNode | null;
  } | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtor) return null;

    if (!audioCtxRef.current) {
      try {
        const ctx = new AudioCtor();
        // Smooth high-cutoff low-pass + soft compressor so rapid multi-taps never clip
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.setValueAtTime(4800, ctx.currentTime);
        lowpass.Q.setValueAtTime(0.55, ctx.currentTime);

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-15, ctx.currentTime);
        compressor.knee.setValueAtTime(16, ctx.currentTime);
        compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
        compressor.attack.setValueAtTime(0.004, ctx.currentTime);
        compressor.release.setValueAtTime(0.14, ctx.currentTime);

        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0.78, ctx.currentTime);

        lowpass.connect(compressor);
        compressor.connect(masterGain);
        masterGain.connect(ctx.destination);

        // Subtle 90ms delay echo (0.18 feedback) for genuine acoustic Kalimba/Marimba space
        const tailDelay = ctx.createDelay(0.5);
        tailDelay.delayTime.setValueAtTime(0.09, ctx.currentTime);
        const tailFilter = ctx.createBiquadFilter();
        tailFilter.type = 'lowpass';
        tailFilter.frequency.setValueAtTime(1200, ctx.currentTime);
        tailFilter.Q.setValueAtTime(0.7, ctx.currentTime);
        const tailFeedback = ctx.createGain();
        tailFeedback.gain.setValueAtTime(0.18, ctx.currentTime);
        const tailOutGain = ctx.createGain();
        tailOutGain.gain.setValueAtTime(0.24, ctx.currentTime);

        tailDelay.connect(tailFilter);
        tailFilter.connect(tailFeedback);
        tailFeedback.connect(tailDelay);
        tailFilter.connect(tailOutGain);
        tailOutGain.connect(compressor);

        // Subtle 85ms airy echo tail for MX Prime thin bell-chime
        const primeDelay = ctx.createDelay(0.5);
        primeDelay.delayTime.setValueAtTime(0.085, ctx.currentTime);
        const primeDelayFilter = ctx.createBiquadFilter();
        primeDelayFilter.type = 'highpass';
        primeDelayFilter.frequency.setValueAtTime(520, ctx.currentTime);
        primeDelayFilter.Q.setValueAtTime(0.6, ctx.currentTime);
        const primeDelayFeedback = ctx.createGain();
        primeDelayFeedback.gain.setValueAtTime(0.14, ctx.currentTime);
        const primeDelayOut = ctx.createGain();
        primeDelayOut.gain.setValueAtTime(0.18, ctx.currentTime);

        primeDelay.connect(primeDelayFilter);
        primeDelayFilter.connect(primeDelayFeedback);
        primeDelayFeedback.connect(primeDelay);
        primeDelayFilter.connect(primeDelayOut);
        primeDelayOut.connect(compressor);

        audioCtxRef.current = ctx;
        warmBusRef.current = lowpass;
        marimbaTailSendRef.current = tailDelay;
        primeTailSendRef.current = primeDelay;
      } catch {
        return null;
      }
    }

    const ctx = audioCtxRef.current;
    if (!ctx || !warmBusRef.current) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // ignore resume restrictions
      });
    }
    return {
      ctx,
      destination: warmBusRef.current,
      marimbaTailSend: marimbaTailSendRef.current,
      primeTailSend: primeTailSendRef.current,
    };
  }, []);

  const playHarmonicNote = useCallback(
    (normX: number, normY: number, isTrail: boolean) => {
      const preset = soundPresetRef.current;
      if (preset === 'mute') return;

      const nowMs = performance.now();
      if (isTrail) {
        if (nowMs - lastDragSoundAtRef.current < 110) return;
        lastDragSoundAtRef.current = nowMs;
      } else {
        lastSoundAtRef.current = nowMs;
        lastDragSoundAtRef.current = nowMs;
      }

      const audio = ensureWarmAudioDestination();
      if (!audio) return;
      const { ctx, destination, marimbaTailSend, primeTailSend } = audio;

      const clampedY = Math.max(0, Math.min(1, 1 - normY));
      const clampedX = Math.max(0, Math.min(1, normX));
      const posIndex = Math.floor(
        (clampedY * 0.65 + clampedX * 0.35) * BHUPALI_PENTATONIC_FREQS.length
      );
      const gentleStep = (noteStepRef.current++ % 3) - 1;
      const scaleIdx = Math.min(
        BHUPALI_PENTATONIC_FREQS.length - 1,
        Math.max(0, posIndex + (isTrail ? gentleStep : 0))
      );
      const freq = BHUPALI_PENTATONIC_FREQS[scaleIdx];
      const t = ctx.currentTime;
      const peakGain = isTrail ? 0.085 : 0.17;

      try {
        if (preset === 'mx_prime') {
          // Light, thin, crisp higher-octave MX Player bell-chime (F5..A6)
          const voices = activeMarimbaVoicesRef.current;
          for (let i = voices.length - 1; i >= 0; i -= 1) {
            if (voices[i].stopAt <= t) {
              voices.splice(i, 1);
            }
          }
          while (voices.length >= 6) {
            const oldest = voices.shift();
            if (oldest) {
              try {
                oldest.gain.gain.cancelScheduledValues(t);
                oldest.gain.gain.setValueAtTime(
                  Math.max(0.0001, oldest.gain.gain.value),
                  t
                );
                oldest.gain.gain.linearRampToValueAtTime(0.0001, t + 0.015);
                oldest.osc1.stop(t + 0.02);
                oldest.osc2.stop(t + 0.02);
                oldest.osc3?.stop(t + 0.02);
              } catch {
                // ignore already-stopped voice
              }
            }
          }

          const stepPos =
            MX_MELODY_SEQUENCE[
              marimbaStepRef.current++ % MX_MELODY_SEQUENCE.length
            ];
          const heightOffset = clampedY > 0.68 ? 1 : clampedY < 0.25 ? -1 : 0;
          const primeIdx = Math.min(
            MX_PRIME_FREQS.length - 1,
            Math.max(0, stepPos + (isTrail ? 0 : heightOffset))
          );
          const pFreq = MX_PRIME_FREQS[primeIdx];
          const attackDur = 0.006;
          const decayDur = 0.17;
          const levelScale = isTrail ? 0.72 : 1.0;
          const stopAt = t + attackDur + decayDur + 0.02;

          // Pure delicate sine fundamental (0.13 gain)
          const oscFundamental = ctx.createOscillator();
          const fundamentalGain = ctx.createGain();
          oscFundamental.type = 'sine';
          oscFundamental.frequency.setValueAtTime(pFreq, t);
          fundamentalGain.gain.setValueAtTime(0.13, t);

          // Airy 2x crystalline shimmer (0.04 gain)
          const oscShimmer = ctx.createOscillator();
          const shimmerGain = ctx.createGain();
          oscShimmer.type = 'sine';
          oscShimmer.frequency.setValueAtTime(pFreq * 2, t);
          shimmerGain.gain.setValueAtTime(0.04, t);

          // Trim low-end thickness with 520Hz high-pass filter
          const voiceHighpass = ctx.createBiquadFilter();
          voiceHighpass.type = 'highpass';
          voiceHighpass.frequency.setValueAtTime(520, t);
          voiceHighpass.Q.setValueAtTime(0.6, t);

          const voiceGain = ctx.createGain();
          voiceGain.gain.setValueAtTime(0.0001, t);
          voiceGain.gain.linearRampToValueAtTime(levelScale, t + attackDur);
          voiceGain.gain.exponentialRampToValueAtTime(
            0.0001,
            t + attackDur + decayDur
          );

          oscFundamental.connect(fundamentalGain);
          fundamentalGain.connect(voiceHighpass);

          oscShimmer.connect(shimmerGain);
          shimmerGain.connect(voiceHighpass);

          voiceHighpass.connect(voiceGain);

          if (typeof ctx.createStereoPanner === 'function') {
            const panner = ctx.createStereoPanner();
            panner.pan.setValueAtTime((clampedX - 0.5) * 0.65, t);
            voiceGain.connect(panner);
            panner.connect(destination);
          } else {
            voiceGain.connect(destination);
          }

          if (primeTailSend) {
            voiceGain.connect(primeTailSend);
          }

          oscFundamental.start(t);
          oscShimmer.start(t);
          oscFundamental.stop(stopAt);
          oscShimmer.stop(stopAt);

          voices.push({
            stopAt,
            gain: voiceGain,
            osc1: oscFundamental,
            osc2: oscShimmer,
          });
        } else if (preset === 'mx_marimba') {
          // Warm acoustic wooden Marimba / Kalimba with max 6 overlapping voices
          const voices = activeMarimbaVoicesRef.current;
          for (let i = voices.length - 1; i >= 0; i -= 1) {
            if (voices[i].stopAt <= t) {
              voices.splice(i, 1);
            }
          }
          while (voices.length >= 6) {
            const oldest = voices.shift();
            if (oldest) {
              try {
                oldest.gain.gain.cancelScheduledValues(t);
                oldest.gain.gain.setValueAtTime(
                  Math.max(0.0001, oldest.gain.gain.value),
                  t
                );
                oldest.gain.gain.linearRampToValueAtTime(0.0001, t + 0.015);
                oldest.osc1.stop(t + 0.02);
                oldest.osc2.stop(t + 0.02);
                oldest.osc3?.stop(t + 0.02);
              } catch {
                // ignore already-stopped voice
              }
            }
          }

          const stepPos =
            MX_MELODY_SEQUENCE[
              marimbaStepRef.current++ % MX_MELODY_SEQUENCE.length
            ];
          const heightOffset = clampedY > 0.68 ? 1 : clampedY < 0.25 ? -1 : 0;
          const marimbaIdx = Math.min(
            MX_MARIMBA_FREQS.length - 1,
            Math.max(0, stepPos + (isTrail ? 0 : heightOffset))
          );
          const mFreq = MX_MARIMBA_FREQS[marimbaIdx];
          const decayDur = 0.24;
          const attackDur = 0.008;
          const levelScale = isTrail ? 0.72 : 1.0;
          const stopAt = t + attackDur + decayDur + 0.02;

          // 1) Warm sine fundamental (0.22 gain)
          const oscFundamental = ctx.createOscillator();
          const fundamentalGain = ctx.createGain();
          oscFundamental.type = 'sine';
          oscFundamental.frequency.setValueAtTime(mFreq, t);
          fundamentalGain.gain.setValueAtTime(0.22, t);

          // 2) Soft 3x woody harmonic (0.05 gain)
          const oscWoody = ctx.createOscillator();
          const woodyGain = ctx.createGain();
          oscWoody.type = 'sine';
          oscWoody.frequency.setValueAtTime(mFreq * 3, t);
          woodyGain.gain.setValueAtTime(0.05, t);

          // 3) Realistic 18ms wooden bar transient knock (1.5x -> 1.0x fundamental)
          const oscKnock = ctx.createOscillator();
          const knockGain = ctx.createGain();
          oscKnock.type = 'sine';
          oscKnock.frequency.setValueAtTime(mFreq * 1.5, t);
          oscKnock.frequency.exponentialRampToValueAtTime(mFreq, t + 0.018);
          knockGain.gain.setValueAtTime(0.0001, t);
          knockGain.gain.linearRampToValueAtTime(0.11, t + 0.002);
          knockGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);

          // Warm 1200Hz low-pass filter + 240ms clean exponential decay
          const voiceFilter = ctx.createBiquadFilter();
          voiceFilter.type = 'lowpass';
          voiceFilter.frequency.setValueAtTime(1200, t);
          voiceFilter.Q.setValueAtTime(0.7, t);

          const voiceGain = ctx.createGain();
          voiceGain.gain.setValueAtTime(0.0001, t);
          voiceGain.gain.linearRampToValueAtTime(levelScale, t + attackDur);
          voiceGain.gain.exponentialRampToValueAtTime(
            0.0001,
            t + attackDur + decayDur
          );

          oscFundamental.connect(fundamentalGain);
          fundamentalGain.connect(voiceFilter);

          oscWoody.connect(woodyGain);
          woodyGain.connect(voiceFilter);

          oscKnock.connect(knockGain);
          knockGain.connect(voiceFilter);

          voiceFilter.connect(voiceGain);

          if (typeof ctx.createStereoPanner === 'function') {
            const panner = ctx.createStereoPanner();
            panner.pan.setValueAtTime((clampedX - 0.5) * 0.65, t);
            voiceGain.connect(panner);
            panner.connect(destination);
          } else {
            voiceGain.connect(destination);
          }

          if (marimbaTailSend) {
            voiceGain.connect(marimbaTailSend);
          }

          oscFundamental.start(t);
          oscWoody.start(t);
          oscKnock.start(t);
          oscFundamental.stop(stopAt);
          oscWoody.stop(stopAt);
          oscKnock.stop(t + 0.03);

          voices.push({
            stopAt,
            gain: voiceGain,
            osc1: oscFundamental,
            osc2: oscWoody,
            osc3: oscKnock,
          });
        } else if (preset === 'santoor') {
          // Warm twin-string Santoor / Sarangi melodic pluck ("tun-tan-tun")
          const oscPrimary = ctx.createOscillator();
          const oscShimmer = ctx.createOscillator();
          const noteFilter = ctx.createBiquadFilter();
          const gain = ctx.createGain();

          oscPrimary.type = 'triangle';
          oscPrimary.frequency.setValueAtTime(freq, t);

          oscShimmer.type = 'sine';
          oscShimmer.frequency.setValueAtTime(freq * 2, t);
          oscShimmer.detune.setValueAtTime(4, t);

          noteFilter.type = 'lowpass';
          noteFilter.frequency.setValueAtTime(freq * 3.8, t);
          noteFilter.frequency.exponentialRampToValueAtTime(
            Math.max(420, freq * 1.4),
            t + 0.58
          );

          const shimmerGain = ctx.createGain();
          shimmerGain.gain.setValueAtTime(0.28, t);

          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(peakGain, t + 0.016);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.68);

          oscPrimary.connect(noteFilter);
          oscShimmer.connect(shimmerGain);
          shimmerGain.connect(noteFilter);
          noteFilter.connect(gain);
          gain.connect(destination);

          oscPrimary.start(t);
          oscShimmer.start(t);
          oscPrimary.stop(t + 0.72);
          oscShimmer.stop(t + 0.72);
        } else if (preset === 'bubbles') {
          // Soft water-drop upward pitch glide
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq * 0.78, t);
          osc.frequency.exponentialRampToValueAtTime(freq * 1.48, t + 0.14);

          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(peakGain * 0.92, t + 0.014);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

          osc.connect(gain);
          gain.connect(destination);
          osc.start(t);
          osc.stop(t + 0.24);
        } else if (preset === 'bell') {
          // Soft soothing lullaby bell
          const partials: Array<[number, number, number]> = [
            [1, 1.0, 0.92],
            [2, 0.22, 0.48],
          ];
          partials.forEach(([ratio, weight, dur]) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq * ratio, t);

            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.linearRampToValueAtTime(peakGain * weight, t + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

            osc.connect(gain);
            gain.connect(destination);
            osc.start(t);
            osc.stop(t + dur + 0.02);
          });
        }
      } catch {
        // ignore transient Web Audio scheduling errors
      }
    },
    [ensureWarmAudioDestination]
  );

  const spawnBurst = useCallback((x: number, y: number, isTrail: boolean) => {
    const now = performance.now();
    const cat = shapeCategoryRef.current;

    let chosenShape: Exclude<ShapeCategory, 'combo'>;
    if (cat === 'combo') {
      const step = comboIndexRef.current++;
      // Mix shapes primarily with periodic cute animals (every 4th tap)
      if (!isTrail && step % 4 === 3) {
        chosenShape = 'animals';
      } else {
        chosenShape = GEOMETRIC_SHAPES[step % GEOMETRIC_SHAPES.length];
      }
    } else {
      chosenShape = cat;
    }

    const isAnimal = chosenShape === 'animals';
    const animalKind = isAnimal
      ? CUTE_ANIMALS[animalIndexRef.current++ % CUTE_ANIMALS.length]
      : undefined;

    const paletteIndex = Math.floor(Math.random() * PALETTE.length);
    const [primary, secondary] = PALETTE[paletteIndex];

    const nextParticles: CanvasParticle[] = [
      {
        x,
        y,
        vx: (Math.random() - 0.5) * (isAnimal ? 0.32 : 0.48),
        vy:
          chosenShape === 'bubbles'
            ? -0.75 - Math.random() * 0.48
            : isAnimal
              ? -0.34 - Math.random() * 0.25
              : (Math.random() - 0.5) * 0.36 - 0.28,
        startRadius: isTrail ? (isAnimal ? 16 : 13) : isAnimal ? 22 : 18,
        maxRadius: isTrail
          ? isAnimal
            ? 48 + Math.random() * 14
            : 44 + Math.random() * 18
          : isAnimal
            ? 74 + Math.random() * 24
            : 76 + Math.random() * 34,
        createdAt: now,
        lifetimeMs: isTrail
          ? MIN_LIFETIME_MS
          : MIN_LIFETIME_MS +
            Math.random() * (MAX_LIFETIME_MS - MIN_LIFETIME_MS),
        // Keep animals upright with gentle happy tilt instead of spinning upside-down
        rotation: isAnimal
          ? (Math.random() - 0.5) * 0.22
          : Math.random() * Math.PI * 2,
        rotationSpeed: isAnimal
          ? (Math.random() - 0.5) * 0.008
          : (Math.random() - 0.5) * 0.032,
        color: primary,
        secondaryColor: secondary,
        paletteIndex,
        shape: chosenShape,
        animalKind,
      },
    ];

    if (!isTrail) {
      const microCount = 2;
      for (let i = 0; i < microCount; i += 1) {
        const angle = (Math.PI * 2 * i) / microCount + Math.random() * 0.9;
        const speed = 1.2 + Math.random() * 1.4;
        const sparkPaletteIndex = Math.floor(Math.random() * PALETTE.length);
        const [sparkPrimary, sparkSecondary] = PALETTE[sparkPaletteIndex];
        // Keep micro-sparks as crisp geometric shapes so cute animals stay clean & legible
        const sparkShape: Exclude<ShapeCategory, 'combo'> =
          isAnimal
            ? i % 2 === 0
              ? 'stars'
              : 'circles'
            : cat === 'combo'
              ? GEOMETRIC_SHAPES[
                  (comboIndexRef.current + i) % GEOMETRIC_SHAPES.length
                ]
              : chosenShape;

        nextParticles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.25,
          startRadius: 6,
          maxRadius: 20 + Math.random() * 11,
          createdAt: now,
          lifetimeMs: MIN_LIFETIME_MS + Math.random() * 250,
          rotation: Math.random() * Math.PI * 2,
          rotationSpeed: (Math.random() - 0.5) * 0.045,
          color: sparkPrimary,
          secondaryColor: sparkSecondary,
          paletteIndex: sparkPaletteIndex,
          shape: sparkShape,
        });
      }
    }

    const pool = particlesRef.current;
    pool.push(...nextParticles);

    // Anti-clutter cap: keep latest 28 items and accelerate fade on older items past 16
    if (pool.length > MAX_ACTIVE_PARTICLES) {
      pool.splice(0, pool.length - MAX_ACTIVE_PARTICLES);
    }
    if (pool.length > 16) {
      const olderCount = pool.length - 14;
      for (let i = 0; i < olderCount; i += 1) {
        const p = pool[i];
        const age = now - p.createdAt;
        if (p.lifetimeMs - age > 480) {
          p.lifetimeMs = age + 480;
        }
      }
    }
  }, []);

  // Canvas animation & high-DPI sizing loop with crisp 1.2-1.6s MX pop-and-vanish
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let rafId = 0;

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeCanvas();
    const ro = new ResizeObserver(() => resizeCanvas());
    ro.observe(canvas);
    window.addEventListener('resize', resizeCanvas);

    const drawStar = (cx: number, cy: number, outerR: number, points: number) => {
      const innerR = outerR * 0.46;
      ctx.beginPath();
      for (let i = 0; i < points * 2; i += 1) {
        const r = i % 2 === 0 ? outerR : innerR;
        const a = (Math.PI * i) / points - Math.PI / 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    const drawFlower = (r: number) => {
      const petals = 6;
      for (let i = 0; i < petals; i += 1) {
        const a = (Math.PI * 2 * i) / petals;
        ctx.beginPath();
        ctx.ellipse(
          Math.cos(a) * (r * 0.44),
          Math.sin(a) * (r * 0.44),
          r * 0.42,
          r * 0.22,
          a,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawEyesAndSmile = (
      eyeX: number,
      eyeY: number,
      eyeR: number,
      smileY: number,
      smileR: number,
      color: string
    ) => {
      // Sparkling eyes
      ctx.fillStyle = '#05070A';
      ctx.beginPath();
      ctx.arc(-eyeX, eyeY, eyeR, 0, Math.PI * 2);
      ctx.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-eyeX - eyeR * 0.25, eyeY - eyeR * 0.25, eyeR * 0.42, 0, Math.PI * 2);
      ctx.arc(eyeX - eyeR * 0.25, eyeY - eyeR * 0.25, eyeR * 0.42, 0, Math.PI * 2);
      ctx.fill();

      // Happy smile
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.6, eyeR * 0.6);
      ctx.lineCap = 'round';
      ctx.arc(0, smileY, smileR, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();
    };

    const drawCuteAnimal = (
      kind: CuteAnimalKind,
      r: number,
      primary: string,
      secondary: string,
      alpha: number,
      isWhite: boolean
    ) => {
      const lw = Math.max(isWhite ? 2.4 : 2, r * (isWhite ? 0.072 : 0.065));
      const fillBoost = isWhite ? 1.55 : 1;
      const accentPink = isWhite ? '#EC4899' : '#FF7EB6';
      const innerEarPink = isWhite ? '#F43F5E' : '#FF9ECD';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = lw;
      ctx.strokeStyle = primary;

      if (kind === 'bunny') {
        // Long upright bunny ears
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.ellipse(
            side * r * 0.26,
            -r * 0.56,
            r * 0.14,
            r * 0.36,
            side * 0.14,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = secondary;
          ctx.globalAlpha = Math.min(1, alpha * 0.28 * fillBoost);
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.stroke();

          ctx.beginPath();
          ctx.ellipse(
            side * r * 0.26,
            -r * 0.54,
            r * 0.065,
            r * 0.22,
            side * 0.14,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = innerEarPink;
          ctx.globalAlpha = alpha * 0.72;
          ctx.fill();
        });

        // Round cheeks & face
        ctx.beginPath();
        ctx.ellipse(0, r * 0.08, r * 0.54, r * 0.46, 0, 0, Math.PI * 2);
        ctx.fillStyle = secondary;
        ctx.globalAlpha = Math.min(1, alpha * 0.28 * fillBoost);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Rosy cheeks + nose + smile + whiskers
        ctx.fillStyle = accentPink;
        ctx.globalAlpha = alpha * 0.5;
        ctx.beginPath();
        ctx.arc(-r * 0.28, r * 0.16, r * 0.085, 0, Math.PI * 2);
        ctx.arc(r * 0.28, r * 0.16, r * 0.085, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha;
        drawEyesAndSmile(r * 0.19, -r * 0.02, r * 0.075, r * 0.15, r * 0.12, primary);

        ctx.fillStyle = accentPink;
        ctx.beginPath();
        ctx.arc(0, r * 0.11, r * 0.055, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = primary;
        ctx.lineWidth = Math.max(1.4, r * 0.038);
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.moveTo(side * r * 0.24, r * 0.12);
          ctx.lineTo(side * r * 0.46, r * 0.08);
          ctx.moveTo(side * r * 0.24, r * 0.19);
          ctx.lineTo(side * r * 0.45, r * 0.22);
          ctx.stroke();
        });
      } else if (kind === 'pony') {
        // Cute Pony / Ghoda: perked ears + playful mane tuft + smiling rounded snout
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.moveTo(side * r * 0.2, -r * 0.34);
          ctx.lineTo(side * r * 0.38, -r * 0.64);
          ctx.lineTo(side * r * 0.44, -r * 0.24);
          ctx.closePath();
          ctx.fillStyle = secondary;
          ctx.globalAlpha = Math.min(1, alpha * 0.32 * fillBoost);
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.stroke();
        });

        // Cute mane tufts on top
        ctx.fillStyle = primary;
        ctx.globalAlpha = alpha * 0.85;
        ctx.beginPath();
        ctx.arc(-r * 0.08, -r * 0.48, r * 0.12, 0, Math.PI * 2);
        ctx.arc(r * 0.08, -r * 0.44, r * 0.11, 0, Math.PI * 2);
        ctx.arc(0, -r * 0.56, r * 0.1, 0, Math.PI * 2);
        ctx.fill();

        // Rounded horse head
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.04, r * 0.46, r * 0.44, 0, 0, Math.PI * 2);
        ctx.fillStyle = secondary;
        ctx.globalAlpha = Math.min(1, alpha * 0.28 * fillBoost);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Soft rounded snout oval
        ctx.beginPath();
        ctx.ellipse(0, r * 0.22, r * 0.36, r * 0.24, 0, 0, Math.PI * 2);
        ctx.fillStyle = secondary;
        ctx.globalAlpha = Math.min(1, alpha * 0.42 * fillBoost);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Eyes & nostrils + happy smile
        drawEyesAndSmile(r * 0.2, -r * 0.12, r * 0.072, r * 0.22, r * 0.14, primary);
        ctx.fillStyle = primary;
        ctx.beginPath();
        ctx.arc(-r * 0.11, r * 0.16, r * 0.036, 0, Math.PI * 2);
        ctx.arc(r * 0.11, r * 0.16, r * 0.036, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'bird') {
        // Cute Chidiya: plump round body, scalloped wing, happy crest, tiny golden beak
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.48);
        ctx.quadraticCurveTo(-r * 0.12, -r * 0.7, r * 0.04, -r * 0.64);
        ctx.quadraticCurveTo(r * 0.14, -r * 0.72, r * 0.1, -r * 0.46);
        ctx.stroke();

        // Tail feathers
        ctx.beginPath();
        ctx.moveTo(-r * 0.44, 0);
        ctx.lineTo(-r * 0.72, -r * 0.14);
        ctx.lineTo(-r * 0.66, r * 0.08);
        ctx.closePath();
        ctx.fillStyle = primary;
        ctx.globalAlpha = alpha * 0.45;
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Plump bird body
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.48, r * 0.44, 0, 0, Math.PI * 2);
        ctx.fillStyle = secondary;
        ctx.globalAlpha = Math.min(1, alpha * 0.3 * fillBoost);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Cute wing
        ctx.beginPath();
        ctx.ellipse(-r * 0.08, r * 0.1, r * 0.26, r * 0.18, -0.25, 0, Math.PI * 2);
        ctx.fillStyle = primary;
        ctx.globalAlpha = alpha * 0.36;
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Golden beak
        ctx.beginPath();
        ctx.moveTo(r * 0.44, -r * 0.06);
        ctx.lineTo(r * 0.66, r * 0.02);
        ctx.lineTo(r * 0.44, r * 0.1);
        ctx.closePath();
        ctx.fillStyle = isWhite ? '#F59E0B' : '#FFD60A';
        ctx.fill();
        ctx.stroke();

        // Happy eye & rosy cheek
        ctx.fillStyle = '#05070A';
        ctx.beginPath();
        ctx.arc(r * 0.22, -r * 0.12, r * 0.075, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(r * 0.2, -r * 0.14, r * 0.032, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'butterfly') {
        // Glowing symmetrical Titli wings + spots + curved antennae
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.ellipse(
            side * r * 0.38,
            -r * 0.18,
            r * 0.38,
            r * 0.28,
            side * -0.42,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = secondary;
          ctx.globalAlpha = Math.min(1, alpha * 0.34 * fillBoost);
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.stroke();

          ctx.beginPath();
          ctx.ellipse(
            side * r * 0.3,
            r * 0.26,
            r * 0.28,
            r * 0.22,
            side * 0.42,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = primary;
          ctx.globalAlpha = alpha * 0.28;
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.stroke();

          // Bright wing highlight dot
          ctx.beginPath();
          ctx.arc(side * r * 0.42, -r * 0.2, r * 0.09, 0, Math.PI * 2);
          ctx.fillStyle = isWhite ? '#FEF08A' : '#FFFFFF';
          ctx.globalAlpha = alpha * (isWhite ? 0.9 : 0.65);
          ctx.fill();
          ctx.globalAlpha = alpha;

          // Curved antenna
          ctx.beginPath();
          ctx.moveTo(side * r * 0.04, -r * 0.26);
          ctx.quadraticCurveTo(
            side * r * 0.16,
            -r * 0.56,
            side * r * 0.28,
            -r * 0.54
          );
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(side * r * 0.28, -r * 0.54, r * 0.045, 0, Math.PI * 2);
          ctx.fillStyle = primary;
          ctx.fill();
        });

        // Slender butterfly body
        ctx.beginPath();
        ctx.ellipse(0, r * 0.04, r * 0.09, r * 0.34, 0, 0, Math.PI * 2);
        ctx.fillStyle = primary;
        ctx.fill();
      } else if (kind === 'fish') {
        // Cute Machhli (Goldfish): plump oval body, V-tail, top fin, smile & bubble
        ctx.beginPath();
        ctx.moveTo(-r * 0.36, 0);
        ctx.lineTo(-r * 0.72, -r * 0.3);
        ctx.quadraticCurveTo(-r * 0.58, 0, -r * 0.72, r * 0.3);
        ctx.closePath();
        ctx.fillStyle = primary;
        ctx.globalAlpha = alpha * 0.42;
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Top dorsal fin
        ctx.beginPath();
        ctx.moveTo(-r * 0.12, -r * 0.32);
        ctx.quadraticCurveTo(0, -r * 0.54, r * 0.18, -r * 0.3);
        ctx.closePath();
        ctx.fillStyle = primary;
        ctx.globalAlpha = alpha * 0.38;
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Plump body
        ctx.beginPath();
        ctx.ellipse(r * 0.06, 0, r * 0.46, r * 0.34, 0, 0, Math.PI * 2);
        ctx.fillStyle = secondary;
        ctx.globalAlpha = Math.min(1, alpha * 0.32 * fillBoost);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        // Eye & happy smile
        ctx.fillStyle = '#05070A';
        ctx.beginPath();
        ctx.arc(r * 0.28, -r * 0.08, r * 0.072, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(r * 0.26, -r * 0.1, r * 0.03, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.strokeStyle = primary;
        ctx.arc(r * 0.32, r * 0.06, r * 0.11, 0.2 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();

        // Cute floating bubbles
        ctx.beginPath();
        ctx.arc(r * 0.64, -r * 0.18, r * 0.065, 0, Math.PI * 2);
        ctx.arc(r * 0.72, -r * 0.34, r * 0.045, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Cute Billi (Kitten): triangular rounded ears, cute nose, happy smile, whiskers
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.moveTo(side * r * 0.16, -r * 0.36);
          ctx.lineTo(side * r * 0.44, -r * 0.66);
          ctx.lineTo(side * r * 0.48, -r * 0.2);
          ctx.closePath();
          ctx.fillStyle = secondary;
          ctx.globalAlpha = Math.min(1, alpha * 0.32 * fillBoost);
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.stroke();
        });

        // Round kitten head
        ctx.beginPath();
        ctx.ellipse(0, r * 0.04, r * 0.52, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fillStyle = secondary;
        ctx.globalAlpha = Math.min(1, alpha * 0.3 * fillBoost);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.stroke();

        drawEyesAndSmile(r * 0.2, -r * 0.04, r * 0.075, r * 0.12, r * 0.12, primary);

        // Pink kitten nose
        ctx.fillStyle = accentPink;
        ctx.beginPath();
        ctx.moveTo(-r * 0.06, r * 0.06);
        ctx.lineTo(r * 0.06, r * 0.06);
        ctx.lineTo(0, r * 0.13);
        ctx.closePath();
        ctx.fill();

        // Whiskers
        ctx.strokeStyle = primary;
        ctx.lineWidth = Math.max(1.4, r * 0.038);
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.moveTo(side * r * 0.26, r * 0.08);
          ctx.lineTo(side * r * 0.56, r * 0.02);
          ctx.moveTo(side * r * 0.26, r * 0.15);
          ctx.lineTo(side * r * 0.56, r * 0.16);
          ctx.moveTo(side * r * 0.26, r * 0.22);
          ctx.lineTo(side * r * 0.52, r * 0.28);
          ctx.stroke();
        });
      }
    };

    const renderFrame = (now: number) => {
      if (width > 0 && height > 0) {
        const isWhite = canvasThemeRef.current === 'white';
        // Pure deep-velvet #05070A or crisp milk-white #FFFFFF backdrop
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = isWhite ? '#FFFFFF' : '#05070A';
        ctx.fillRect(0, 0, width, height);

        const particles = particlesRef.current;
        for (let i = particles.length - 1; i >= 0; i -= 1) {
          const p = particles[i];
          const elapsed = now - p.createdAt;
          if (elapsed >= p.lifetimeMs) {
            particles.splice(i, 1);
            continue;
          }

          const progress = Math.max(0, Math.min(1, elapsed / p.lifetimeMs));
          const easeOut = 1 - Math.pow(1 - progress, 3);
          const radius =
            p.startRadius + (p.maxRadius - p.startRadius) * easeOut;

          // Snappy MX pop-in (first 7%) and smooth fade-out over the remaining window
          const fadeIn = Math.min(1, progress / 0.07);
          const fadeOut =
            progress < 0.36 ? 1 : Math.max(0, 1 - (progress - 0.36) / 0.64);
          const alpha = fadeIn * (fadeOut * fadeOut);

          if (alpha <= 0.01) continue;

          p.x += p.vx;
          p.y += p.vy;
          p.rotation += p.rotationSpeed;

          const activePalette = isWhite ? LIGHT_PALETTE : PALETTE;
          const [primaryColor, secondaryColor] =
            activePalette[p.paletteIndex % activePalette.length] || [
              p.color,
              p.secondaryColor,
            ];

          if (!isWhite) {
            // Subtle HD outer luminous halo using additive blending in Dark Mode
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const haloR = radius * 1.25;
            const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloR);
            halo.addColorStop(0, primaryColor);
            halo.addColorStop(1, 'rgba(5, 7, 10, 0)');
            ctx.globalAlpha = alpha * 0.26;
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = primaryColor;
          ctx.fillStyle = secondaryColor;
          ctx.lineWidth = Math.max(isWhite ? 2.4 : 2, radius * (isWhite ? 0.086 : 0.078));
          if (isWhite) {
            ctx.shadowBlur = 10;
            ctx.shadowOffsetY = 3;
            ctx.shadowColor = 'rgba(15, 23, 42, 0.18)';
          } else {
            ctx.shadowBlur = 20;
            ctx.shadowOffsetY = 0;
            ctx.shadowColor = primaryColor;
          }

          if (p.shape === 'animals' && p.animalKind) {
            drawCuteAnimal(
              p.animalKind,
              radius * 0.85,
              primaryColor,
              secondaryColor,
              alpha,
              isWhite
            );
          } else if (p.shape === 'circles') {
            ctx.beginPath();
            ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
            ctx.globalAlpha = alpha * (isWhite ? 0.56 : 0.42);
            ctx.fill();
            ctx.globalAlpha = alpha;
            ctx.stroke();
          } else if (p.shape === 'rings') {
            ctx.beginPath();
            ctx.arc(0, 0, radius * 0.9, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, 0, radius * 0.54, 0, Math.PI * 2);
            ctx.globalAlpha = alpha * (isWhite ? 0.82 : 0.72);
            ctx.stroke();
          } else if (p.shape === 'stars') {
            drawStar(0, 0, radius * 0.84, 5);
            ctx.globalAlpha = alpha * (isWhite ? 0.54 : 0.38);
            ctx.fill();
            ctx.globalAlpha = alpha;
            ctx.stroke();
          } else if (p.shape === 'crescents') {
            const r = radius * 0.76;
            ctx.beginPath();
            ctx.arc(0, 0, r, 0.35 * Math.PI, 1.65 * Math.PI, false);
            ctx.arc(
              r * 0.38,
              0,
              r * 0.72,
              1.58 * Math.PI,
              0.42 * Math.PI,
              true
            );
            ctx.closePath();
            ctx.globalAlpha = alpha * (isWhite ? 0.62 : 0.46);
            ctx.fill();
            ctx.globalAlpha = alpha;
            ctx.stroke();
          } else if (p.shape === 'flowers') {
            ctx.globalAlpha = alpha * (isWhite ? 0.52 : 0.38);
            drawFlower(radius * 0.82);
            ctx.globalAlpha = alpha;
            ctx.stroke();
          } else if (p.shape === 'bubbles') {
            const br = radius * 0.72;
            ctx.beginPath();
            ctx.arc(0, 0, br, 0, Math.PI * 2);
            ctx.globalAlpha = alpha * (isWhite ? 0.34 : 0.2);
            ctx.fill();
            ctx.globalAlpha = alpha * 0.95;
            ctx.stroke();
            // Glossy curved bubble highlight
            ctx.beginPath();
            ctx.arc(-br * 0.1, -br * 0.1, br * 0.64, Math.PI * 1.15, Math.PI * 1.55);
            ctx.strokeStyle = isWhite ? '#E0F2FE' : '#FFFFFF';
            ctx.lineWidth = Math.max(1.6, br * 0.08);
            ctx.globalAlpha = alpha * 0.85;
            ctx.stroke();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', resizeCanvas);
    };
  }, [isOpen]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    activePointersRef.current.set(e.pointerId, {
      lastX: x,
      lastY: y,
      lastSpawnAt: performance.now(),
    });

    spawnBurst(x, y, false);
    playHarmonicNote(
      rect.width > 0 ? x / rect.width : 0.5,
      rect.height > 0 ? y / rect.height : 0.5,
      false
    );
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pointerState = activePointersRef.current.get(e.pointerId);
    if (!pointerState) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dx = x - pointerState.lastX;
    const dy = y - pointerState.lastY;
    const dist = Math.hypot(dx, dy);
    const now = performance.now();

    if (dist >= 28 && now - pointerState.lastSpawnAt >= 56) {
      pointerState.lastX = x;
      pointerState.lastY = y;
      pointerState.lastSpawnAt = now;
      spawnBurst(x, y, true);
      if (now - lastDragSoundAtRef.current >= 110) {
        playHarmonicNote(
          rect.width > 0 ? x / rect.width : 0.5,
          rect.height > 0 ? y / rect.height : 0.5,
          true
        );
      }
    }
  };

  const handleCanvasPointerUpOrCancel = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    activePointersRef.current.delete(e.pointerId);
  };

  const handleClearCanvas = () => {
    particlesRef.current = [];
  };

  const handleCornerTap = (corner: CornerId) => {
    if (!kidsLock) return;
    setTappedCorners((prev) => {
      const next = prev.includes(corner) ? prev : [...prev, corner];
      if (next.length >= 4) {
        if (cornerResetTimerRef.current !== null) {
          window.clearTimeout(cornerResetTimerRef.current);
          cornerResetTimerRef.current = null;
        }
        setKidsLock(false);
        return [];
      }
      if (cornerResetTimerRef.current !== null) {
        window.clearTimeout(cornerResetTimerRef.current);
      }
      cornerResetTimerRef.current = window.setTimeout(() => {
        setTappedCorners([]);
        cornerResetTimerRef.current = null;
      }, CORNER_SEQUENCE_TIMEOUT_MS);
      return next;
    });
  };

  const startTopRightHold = () => {
    if (!kidsLock) return;
    stopCornerHold();
    holdStartRef.current = performance.now();

    const tick = () => {
      if (holdStartRef.current === null) return;
      const elapsed = performance.now() - holdStartRef.current;
      const progress = Math.min(1, elapsed / HOLD_UNLOCK_MS);
      setHoldProgress(progress);

      if (progress >= 1) {
        stopCornerHold();
        setTappedCorners([]);
        setKidsLock(false);
        onClose();
        return;
      }
      holdFrameRef.current = requestAnimationFrame(tick);
    };

    holdFrameRef.current = requestAnimationFrame(tick);
  };

  if (!isOpen) return null;

  const cornerRingCircumference = 2 * Math.PI * 18;
  const cornerRingOffset = cornerRingCircumference * (1 - holdProgress);

  const isWhiteCanvas = canvasTheme === 'white';

  return (
    <div
      className={`fixed inset-0 z-50 ${
        isWhiteCanvas ? 'bg-white' : 'bg-[#05070A]'
      } flex flex-col overflow-hidden select-none`}
      role="dialog"
      aria-modal="true"
      aria-label="Kids Touch and Relax Canvas"
    >
      {/* Top Bar — Visible in Normal Play Mode; Hidden in Kids Lock Mode */}
      {!kidsLock && (
        <header
          className={`relative z-20 backdrop-blur-md border-b px-3 pb-2.5 pt-safe-header flex flex-col gap-2 shrink-0 ${
            isWhiteCanvas
              ? 'bg-slate-50/95 border-slate-200'
              : 'bg-[#090D14]/92 border-white/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                isWhiteCanvas
                  ? 'bg-slate-200/80 hover:bg-slate-300/80 text-slate-900'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Exit / Bahar Niklein</span>
            </button>

            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles
                className={`w-4 h-4 shrink-0 hidden sm:block ${
                  isWhiteCanvas ? 'text-blue-600' : 'text-cyan-300'
                }`}
              />
              <span
                className={`text-xs sm:text-sm font-semibold truncate ${
                  isWhiteCanvas ? 'text-slate-900' : 'text-white'
                }`}
              >
                Kids Touch &amp; Relax
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setCanvasTheme((prev) => (prev === 'dark' ? 'white' : 'dark'))
                }
                aria-label={
                  isWhiteCanvas
                    ? 'Switch to Dark canvas background'
                    : 'Switch to White canvas background'
                }
                title={
                  isWhiteCanvas ? 'Switch to Dark canvas' : 'Switch to White canvas'
                }
                className={`min-h-[44px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                  isWhiteCanvas
                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                    : 'bg-white/10 hover:bg-white/20 text-slate-100 border border-white/15'
                }`}
              >
                {isWhiteCanvas ? (
                  <>
                    <Sun className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>White</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4 text-cyan-300 shrink-0" />
                    <span>Dark</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleClearCanvas}
                aria-label="Clear canvas"
                title="Clear canvas"
                className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                  isWhiteCanvas
                    ? 'bg-slate-200/70 hover:bg-slate-300/80 text-slate-800'
                    : 'bg-white/8 hover:bg-white/15 text-slate-100'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">Clear</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTappedCorners([]);
                  setKidsLock(true);
                }}
                aria-label="Enable Kids Lock"
                title="Hide controls for toddlers"
                className="min-h-[44px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Lock className="w-4 h-4 shrink-0" />
                <span>Kids Lock</span>
              </button>
            </div>
          </div>

          {/* Visual Shape & Sound Preset Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {SHAPE_OPTIONS.map((opt) => {
                const active = shapeCategory === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setShapeCategory(opt.id)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? isWhiteCanvas
                          ? 'bg-blue-600 text-white'
                          : 'bg-cyan-400 text-[#05070A]'
                        : isWhiteCanvas
                          ? 'bg-slate-200/75 text-slate-800 hover:bg-slate-300/80'
                          : 'bg-white/8 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div
              className={`hidden sm:block w-px h-5 shrink-0 ${
                isWhiteCanvas ? 'bg-slate-300' : 'bg-white/15'
              }`}
            />

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              <span
                className={`px-1 shrink-0 ${
                  isWhiteCanvas ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                {soundPreset === 'mute' ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </span>
              {SOUND_OPTIONS.map((opt) => {
                const active = soundPreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSoundPreset(opt.id)}
                    className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-amber-300 text-[#1F1502]'
                        : isWhiteCanvas
                          ? 'bg-slate-200/75 text-slate-800 hover:bg-slate-300/80'
                          : 'bg-white/8 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </header>
      )}

      {/* Fullscreen Multi-Touch Interactive Canvas */}
      <div className="relative flex-1 w-full h-full overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUpOrCancel}
          onPointerCancel={handleCanvasPointerUpOrCancel}
          className="block w-full h-full touch-none cursor-pointer"
        />

        {/* Subtle Play Prompt when not locked */}
        {!kidsLock && (
          <div className="pointer-events-none absolute bottom-4 inset-x-4 flex justify-center">
            <span
              className={`px-3.5 py-1.5 rounded-xl backdrop-blur-xs border text-[11px] sm:text-xs text-center ${
                isWhiteCanvas
                  ? 'bg-slate-900/80 border-slate-300 text-white'
                  : 'bg-black/45 border-white/10 text-slate-200/85'
              }`}
            >
              Tap or drag anywhere with one or multiple fingers · Auto-fades cleanly
            </span>
          </div>
        )}

        {/* Kids Lock Overlay Controls (4 Corner Targets + 2s Exit Hold) */}
        {kidsLock && (
          <>
            {/* Top-Center Gentle Unlock Guide */}
            <div className="pointer-events-none absolute top-3 inset-x-20 flex justify-center z-20">
              <div
                className={`px-3.5 py-2 rounded-xl border text-[11px] sm:text-xs font-medium text-center transition-colors backdrop-blur-xs ${
                  lockGuideHighlighted
                    ? isWhiteCanvas
                      ? 'bg-blue-600 border-blue-700 text-white shadow-lg'
                      : 'bg-cyan-950/90 border-cyan-400 text-cyan-100 shadow-lg'
                    : isWhiteCanvas
                      ? 'bg-slate-900/75 border-slate-300 text-white'
                      : 'bg-black/45 border-white/15 text-slate-200/85'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Unlock
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isWhiteCanvas ? 'text-amber-300' : 'text-cyan-300'
                    }`}
                  />
                  <span>
                    Kids Lock ON · Tap all 4 corners ({tappedCorners.length}/4) or
                    Hold top-right Exit 2s
                  </span>
                </span>
              </div>
            </div>

            {/* Corner 1: Top-Left */}
            <button
              type="button"
              onClick={() => handleCornerTap('tl')}
              aria-label="Unlock corner 1"
              className={`absolute top-3 left-3 z-20 w-14 h-14 rounded-2xl border-2 flex items-center justify-center text-xs font-bold transition-all ${
                tappedCorners.includes('tl')
                  ? isWhiteCanvas
                    ? 'bg-blue-600 border-blue-300 text-white scale-95'
                    : 'bg-cyan-500/85 border-cyan-200 text-white scale-95'
                  : lockGuideHighlighted
                    ? isWhiteCanvas
                      ? 'bg-slate-900/80 border-blue-500 text-white'
                      : 'bg-white/20 border-cyan-300 text-white'
                    : isWhiteCanvas
                      ? 'bg-slate-900/12 border-slate-400/70 text-slate-700 hover:bg-slate-900/20'
                      : 'bg-white/8 border-white/25 text-white/75 hover:bg-white/15'
              }`}
            >
              1
            </button>

            {/* Corner 2: Top-Right (Tap for 4-corner unlock OR Hold 2s to Exit) */}
            <button
              type="button"
              onClick={() => handleCornerTap('tr')}
              onPointerDown={startTopRightHold}
              onPointerUp={stopCornerHold}
              onPointerLeave={stopCornerHold}
              onPointerCancel={stopCornerHold}
              aria-label="Unlock corner 2 or hold 2 seconds to exit"
              className={`absolute top-3 right-3 z-20 w-16 h-16 rounded-2xl border-2 flex flex-col items-center justify-center transition-all ${
                tappedCorners.includes('tr')
                  ? isWhiteCanvas
                    ? 'bg-blue-600 border-blue-300 text-white'
                    : 'bg-cyan-500/85 border-cyan-200 text-white'
                  : lockGuideHighlighted
                    ? isWhiteCanvas
                      ? 'bg-slate-900/80 border-blue-500 text-white'
                      : 'bg-white/20 border-cyan-300 text-white'
                    : isWhiteCanvas
                      ? 'bg-slate-900/12 border-slate-400/70 text-slate-800 hover:bg-slate-900/20'
                      : 'bg-white/10 border-white/30 text-white/85 hover:bg-white/15'
              }`}
            >
              <svg
                className="w-11 h-11 -rotate-90"
                viewBox="0 0 44 44"
                aria-hidden="true"
              >
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="none"
                  stroke={
                    isWhiteCanvas && !tappedCorners.includes('tr') && !lockGuideHighlighted
                      ? 'rgba(15,23,42,0.22)'
                      : 'rgba(255,255,255,0.22)'
                  }
                  strokeWidth="3"
                />
                {holdProgress > 0 && (
                  <circle
                    cx="22"
                    cy="22"
                    r="18"
                    fill="none"
                    stroke={isWhiteCanvas ? '#2563EB' : '#00F5FF'}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray={cornerRingCircumference}
                    strokeDashoffset={cornerRingOffset}
                  />
                )}
              </svg>
              <span className="absolute text-[10px] font-bold leading-tight text-center">
                Exit
                <br />
                2s
              </span>
            </button>

            {/* Corner 3: Bottom-Left */}
            <button
              type="button"
              onClick={() => handleCornerTap('bl')}
              aria-label="Unlock corner 3"
              className={`absolute bottom-3 left-3 z-20 w-14 h-14 rounded-2xl border-2 flex items-center justify-center text-xs font-bold transition-all ${
                tappedCorners.includes('bl')
                  ? isWhiteCanvas
                    ? 'bg-blue-600 border-blue-300 text-white scale-95'
                    : 'bg-cyan-500/85 border-cyan-200 text-white scale-95'
                  : lockGuideHighlighted
                    ? isWhiteCanvas
                      ? 'bg-slate-900/80 border-blue-500 text-white'
                      : 'bg-white/20 border-cyan-300 text-white'
                    : isWhiteCanvas
                      ? 'bg-slate-900/12 border-slate-400/70 text-slate-700 hover:bg-slate-900/20'
                      : 'bg-white/8 border-white/25 text-white/75 hover:bg-white/15'
              }`}
            >
              3
            </button>

            {/* Corner 4: Bottom-Right */}
            <button
              type="button"
              onClick={() => handleCornerTap('br')}
              aria-label="Unlock corner 4"
              className={`absolute bottom-3 right-3 z-20 w-14 h-14 rounded-2xl border-2 flex items-center justify-center text-xs font-bold transition-all ${
                tappedCorners.includes('br')
                  ? isWhiteCanvas
                    ? 'bg-blue-600 border-blue-300 text-white scale-95'
                    : 'bg-cyan-500/85 border-cyan-200 text-white scale-95'
                  : lockGuideHighlighted
                    ? isWhiteCanvas
                      ? 'bg-slate-900/80 border-blue-500 text-white'
                      : 'bg-white/20 border-cyan-300 text-white'
                    : isWhiteCanvas
                      ? 'bg-slate-900/12 border-slate-400/70 text-slate-700 hover:bg-slate-900/20'
                      : 'bg-white/8 border-white/25 text-white/75 hover:bg-white/15'
              }`}
            >
              4
            </button>
          </>
        )}
      </div>
    </div>
  );
};
