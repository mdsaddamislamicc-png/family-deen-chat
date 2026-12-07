import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Eraser,
  Film,
  ImagePlus,
  Loader2,
  Moon,
  Pause,
  PenTool,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';

export interface EditedMediaSendItem {
  file: File;
  caption: string;
  isViewOnce: boolean;
  mediaKind: 'image' | 'video';
  isWatermarked?: boolean;
}

interface DeenMediaEditorModalProps {
  isOpen: boolean;
  initialFiles: File[];
  initialCaption?: string;
  allowVideo?: boolean;
  senderName?: string;
  onBlockedVideo?: () => void;
  onClose: () => void;
  onSend: (items: EditedMediaSendItem[]) => Promise<void> | void;
}

type EditorTool = 'none' | 'crop' | 'draw' | 'text' | 'sticker' | 'filter';
type BrushKind = 'pen' | 'blur';
type PhotoFilterId = 'original' | 'warm' | 'emerald' | 'bw';
type FrameStyleId = 'none' | 'gold-corners' | 'emerald-arch';
type StickerKind = 'arabic' | 'crescent' | 'lantern';
type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EditorStroke {
  id: string;
  kind: BrushKind;
  color: string;
  thicknessRatio: number;
  points: Array<{ x: number; y: number }>;
}

interface EditorTextItem {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
  scale: number;
}

interface EditorStickerItem {
  id: string;
  kind: StickerKind;
  label: string;
  x: number;
  y: number;
  color: string;
  scale: number;
}

interface EditorSnapshot {
  rotation: 0 | 90 | 180 | 270;
  crop: NormalizedRect;
  strokes: EditorStroke[];
  texts: EditorTextItem[];
  stickers: EditorStickerItem[];
  frame: FrameStyleId;
  filter: PhotoFilterId;
}

interface MediaDraftItem {
  id: string;
  originalFile: File;
  objectUrl: string;
  mediaKind: 'image' | 'video';
  naturalWidth: number;
  naturalHeight: number;
  videoDuration: number;
  trimStart: number;
  trimEnd: number;
  caption: string;
  isViewOnce: boolean;
  edits: EditorSnapshot;
  history: EditorSnapshot[];
}

const MAX_VIDEO_TRIM_SECONDS = 30;
const MIN_VIDEO_TRIM_SECONDS = 8;
const VIDEO_TRIM_DURATION_PRESETS = [8, 15, 20, 30] as const;
const DEFAULT_CROP: NormalizedRect = { x: 0, y: 0, w: 1, h: 1 };

const DEFAULT_EDITS: EditorSnapshot = {
  rotation: 0,
  crop: DEFAULT_CROP,
  strokes: [],
  texts: [],
  stickers: [],
  frame: 'none',
  filter: 'original',
};

const PHOTO_FILTERS: Array<{
  id: PhotoFilterId;
  label: string;
  cssFilter: string;
  swatchClass: string;
}> = [
  {
    id: 'original',
    label: 'Original',
    cssFilter: 'none',
    swatchClass: 'from-[#164A35] to-[#081E15]',
  },
  {
    id: 'warm',
    label: 'Warm Sunlight',
    cssFilter: 'sepia(0.22) saturate(1.24) brightness(1.06) contrast(1.05)',
    swatchClass: 'from-[#E6C675] to-[#8C5E1A]',
  },
  {
    id: 'emerald',
    label: 'Emerald Glow',
    cssFilter: 'saturate(1.16) contrast(1.08) hue-rotate(-6deg) brightness(1.03)',
    swatchClass: 'from-[#22C55E] to-[#083B28]',
  },
  {
    id: 'bw',
    label: 'Crisp B&W',
    cssFilter: 'grayscale(1) contrast(1.2) brightness(1.03)',
    swatchClass: 'from-[#E2E8F0] to-[#1E293B]',
  },
];

const FRAME_OPTIONS: Array<{ id: FrameStyleId; label: string }> = [
  { id: 'none', label: 'No Border' },
  { id: 'gold-corners', label: 'Soft Gold Corners' },
  { id: 'emerald-arch', label: 'Masjid Emerald & Gold' },
];

const ISLAMIC_STICKER_PRESETS: Array<{
  id: string;
  kind: StickerKind;
  label: string;
  previewText: string;
  defaultColor: string;
}> = [
  {
    id: 'mashallah',
    kind: 'arabic',
    label: 'ما شاء الله',
    previewText: 'ما شاء الله',
    defaultColor: '#E6C675',
  },
  {
    id: 'barakallah',
    kind: 'arabic',
    label: 'بارك الله فيك',
    previewText: 'بارك الله فيك',
    defaultColor: '#FFFFFF',
  },
  {
    id: 'salam',
    kind: 'arabic',
    label: 'السلام عليكم',
    previewText: 'السلام عليكم',
    defaultColor: '#A7F3D0',
  },
  {
    id: 'jazakallah',
    kind: 'arabic',
    label: 'جزاك الله خيراً',
    previewText: 'جزاك الله خيراً',
    defaultColor: '#FDE68A',
  },
  {
    id: 'crescent',
    kind: 'crescent',
    label: 'Crescent',
    previewText: 'Crescent',
    defaultColor: '#E6C675',
  },
  {
    id: 'lantern',
    kind: 'lantern',
    label: 'Lantern',
    previewText: 'Lantern',
    defaultColor: '#E6C675',
  },
];

const TEXT_COLORS = [
  '#FFFFFF',
  '#E6C675',
  '#34D399',
  '#F87171',
  '#60A5FA',
  '#081E15',
];

const PEN_THICKNESS_OPTIONS: Array<{
  id: 'thin' | 'medium' | 'thick';
  label: string;
  ratio: number;
  dotSize: number;
}> = [
  { id: 'thin', label: 'Fine', ratio: 0.008, dotSize: 6 },
  { id: 'medium', label: 'Medium', ratio: 0.017, dotSize: 10 },
  { id: 'thick', label: 'Bold', ratio: 0.032, dotSize: 15 },
];

function cloneSnapshot(snap: EditorSnapshot): EditorSnapshot {
  return {
    rotation: snap.rotation,
    crop: { ...snap.crop },
    strokes: snap.strokes.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
    })),
    texts: snap.texts.map((t) => ({ ...t })),
    stickers: snap.stickers.map((st) => ({ ...st })),
    frame: snap.frame,
    filter: snap.filter,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatTrimTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue
    }
  }
  return '';
}

const WATERMARK_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function formatVideoWatermarkTimestamp(date: Date): string {
  const safe = Number.isFinite(date.getTime()) ? date : new Date();
  const dd = String(safe.getDate()).padStart(2, '0');
  const mmm = WATERMARK_MONTHS[safe.getMonth()] || 'Jan';
  const yyyy = safe.getFullYear();
  const hh = String(safe.getHours()).padStart(2, '0');
  const mm = String(safe.getMinutes()).padStart(2, '0');
  return `${dd} ${mmm} ${yyyy} ${hh}:${mm}`;
}

function sanitizeWatermarkSenderName(raw?: string | null): string {
  const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Family Member';
  if (cleaned.length <= 26) return cleaned;
  return `${cleaned.slice(0, 25).trimEnd()}…`;
}

function drawWatermarkRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawWatermarkShieldIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  const cx = x + size * 0.5;
  const top = y + size * 0.06;
  const shoulderY = y + size * 0.24;
  const midY = y + size * 0.58;
  const bottom = y + size * 0.94;
  const left = x + size * 0.12;
  const right = x + size * 0.88;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(right, shoulderY);
  ctx.quadraticCurveTo(right, midY, cx, bottom);
  ctx.quadraticCurveTo(left, midY, left, shoulderY);
  ctx.closePath();
  ctx.fillStyle = 'rgba(230, 198, 117, 0.30)';
  ctx.fill();
  ctx.lineWidth = Math.max(1.1, size * 0.095);
  ctx.strokeStyle = 'rgba(230, 198, 117, 0.94)';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Inner verification check mark
  ctx.beginPath();
  ctx.moveTo(x + size * 0.33, y + size * 0.50);
  ctx.lineTo(x + size * 0.46, y + size * 0.64);
  ctx.lineTo(x + size * 0.69, y + size * 0.38);
  ctx.lineWidth = Math.max(1.05, size * 0.095);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

interface BurnedVideoWatermarkSprite {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
}

/**
 * Pre-renders a crisp, semi-transparent, tamper-evident 2-line corner pill onto an
 * offscreen canvas once per video export so every frame can be stamped cleanly with
 * zero per-frame text layout cost:
 *   Line 1: 🛡️ Family Deen Chat (crisp vector shield icon + title)
 *   Line 2: Sent by: <Sender Name> • <DD MMM YYYY HH:mm>
 */
function buildBurnedVideoWatermarkSprite(
  outW: number,
  outH: number,
  senderName?: string,
  timestampDate: Date = new Date()
): BurnedVideoWatermarkSprite | null {
  const safeSender = sanitizeWatermarkSenderName(senderName);
  const stampLabel = formatVideoWatermarkTimestamp(timestampDate);
  const line1Text = 'Family Deen Chat';
  const buildLine2 = (name: string) => `Sent by: ${name} • ${stampLabel}`;

  const minDim = Math.max(160, Math.min(outW, outH));
  const margin = Math.max(8, Math.min(20, Math.round(minDim * 0.025)));
  const isPortrait = outW < outH;
  const maxPillW = Math.max(
    130,
    Math.min(outW - margin * 2, Math.round(outW * (isPortrait ? 0.78 : 0.52)))
  );

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;

  const fontStack =
    'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  const computeLayout = (titlePx: number, displaySender: string) => {
    const tSize = Math.max(8.5, titlePx);
    const sSize = Math.max(7.2, Number((tSize * 0.78).toFixed(2)));
    const iconSize = Math.max(9.5, Math.round(tSize * 1.08));
    const iconGap = Math.max(4, Math.round(tSize * 0.36));
    const lineGap = Math.max(2, Math.round(tSize * 0.24));
    const padX = Math.max(7, Math.round(tSize * 0.72));
    const padY = Math.max(5, Math.round(tSize * 0.46));

    const line2Text = buildLine2(displaySender);
    mCtx.font = `700 ${tSize}px ${fontStack}`;
    const line1W = iconSize + iconGap + mCtx.measureText(line1Text).width;
    mCtx.font = `500 ${sSize}px ${fontStack}`;
    const line2W = mCtx.measureText(line2Text).width;

    const contentW = Math.max(line1W, line2W);
    const pillW = Math.ceil(contentW + padX * 2);
    const line1H = Math.ceil(Math.max(iconSize, tSize * 1.12));
    const line2H = Math.ceil(sSize * 1.18);
    const pillH = Math.ceil(padY * 2 + line1H + lineGap + line2H);

    return {
      tSize,
      sSize,
      iconSize,
      iconGap,
      lineGap,
      padX,
      padY,
      line1H,
      line2H,
      line2Text,
      pillW,
      pillH,
    };
  };

  let activeSender = safeSender;
  const initialTitlePx = clamp(Math.round(minDim * 0.026), 10, 16);
  let layout = computeLayout(initialTitlePx, activeSender);

  if (layout.pillW > maxPillW && layout.pillW > 0) {
    const ratio = maxPillW / layout.pillW;
    layout = computeLayout(Math.max(8.5, layout.tSize * ratio), activeSender);
  }

  // If still wider than maxPillW at minimum readable font size, gently shorten sender name
  // while keeping the full DD MMM YYYY HH:mm timestamp intact.
  let trimGuard = 0;
  while (layout.pillW > maxPillW && activeSender.length > 6 && trimGuard < 24) {
    trimGuard += 1;
    const base = activeSender.replace(/…$/, '');
    activeSender = `${base.slice(0, Math.max(4, base.length - 2)).trimEnd()}…`;
    layout = computeLayout(layout.tSize, activeSender);
  }

  const shadowPad = 4;
  const sprite = document.createElement('canvas');
  sprite.width = layout.pillW + shadowPad * 2;
  sprite.height = layout.pillH + shadowPad * 2;
  const sCtx = sprite.getContext('2d');
  if (!sCtx) return null;

  const pillX = shadowPad;
  const pillY = shadowPad;
  const radius = Math.min(12, Math.round(layout.pillH * 0.3));

  // Subtle drop shadow + dark translucent pill background
  sCtx.save();
  sCtx.shadowColor = 'rgba(0, 0, 0, 0.36)';
  sCtx.shadowBlur = 4;
  sCtx.shadowOffsetX = 0;
  sCtx.shadowOffsetY = 1;
  drawWatermarkRoundedRect(sCtx, pillX, pillY, layout.pillW, layout.pillH, radius);
  sCtx.fillStyle = 'rgba(8, 22, 16, 0.56)';
  sCtx.fill();
  sCtx.restore();

  // Crisp subtle hairline border so pill stays legible against dark footage too
  sCtx.save();
  drawWatermarkRoundedRect(
    sCtx,
    pillX + 0.5,
    pillY + 0.5,
    layout.pillW - 1,
    layout.pillH - 1,
    Math.max(1, radius - 0.5)
  );
  sCtx.lineWidth = 1;
  sCtx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  sCtx.stroke();
  sCtx.restore();

  // Line 1: Vector Shield Icon + "Family Deen Chat"
  const line1CenterY = pillY + layout.padY + layout.line1H / 2;
  const iconX = pillX + layout.padX;
  const iconY = line1CenterY - layout.iconSize / 2;
  drawWatermarkShieldIcon(sCtx, iconX, iconY, layout.iconSize);

  sCtx.save();
  sCtx.textAlign = 'left';
  sCtx.textBaseline = 'middle';
  sCtx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  sCtx.shadowBlur = 2;
  sCtx.shadowOffsetY = 0.5;
  sCtx.font = `700 ${layout.tSize}px ${fontStack}`;
  sCtx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  sCtx.fillText(
    line1Text,
    iconX + layout.iconSize + layout.iconGap,
    line1CenterY + 0.4
  );

  // Line 2: "Sent by: <Sender Name> • <DD MMM YYYY HH:mm>"
  const line2CenterY =
    pillY + layout.padY + layout.line1H + layout.lineGap + layout.line2H / 2;
  sCtx.font = `500 ${layout.sSize}px ${fontStack}`;
  sCtx.fillStyle = 'rgba(255, 255, 255, 0.80)';
  sCtx.fillText(layout.line2Text, pillX + layout.padX, line2CenterY + 0.3);
  sCtx.restore();

  // Place cleanly in the top-left corner so it avoids center faces, chat bubble
  // bottom-left duration badge (🎥 0:10), bottom-right timestamp/ticks, & seek bar.
  return {
    canvas: sprite,
    x: margin - shadowPad,
    y: margin - shadowPad,
  };
}

async function exportVideoSegment720p(
  item: MediaDraftItem,
  onProgress?: (pct: number) => void,
  options?: { senderName?: string; timestampDate?: Date }
): Promise<File> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video trimming & watermarking is not supported on this browser.');
  }

  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.src = item.objectUrl;

  let audioCtx: AudioContext | null = null;
  let combinedStream: MediaStream | null = null;
  let canvasStream: MediaStream | null = null;
  let rafId = 0;
  let safetyTimer = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Could not read the selected video for trimming.'));
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
      };
      if (video.readyState >= 1 && Number.isFinite(video.duration)) {
        resolve();
        return;
      }
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onErr);
    });

    const totalDuration =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : item.videoDuration;
    const minClip =
      totalDuration > 0
        ? Math.min(MIN_VIDEO_TRIM_SECONDS, totalDuration)
        : 1;
    const start = clamp(
      item.trimStart,
      0,
      Math.max(0, totalDuration - minClip)
    );
    const end =
      totalDuration > 0
        ? clamp(
            item.trimEnd,
            Math.min(totalDuration, start + minClip),
            Math.min(totalDuration, start + MAX_VIDEO_TRIM_SECONDS)
          )
        : MAX_VIDEO_TRIM_SECONDS;
    const clipDuration = Math.min(
      MAX_VIDEO_TRIM_SECONDS,
      Math.max(0.5, end - start)
    );

    // Wait for first decoded frame at trimStart before recording
    if (Math.abs(video.currentTime - start) > 0.04) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('seeked', finish);
          resolve();
        };
        video.addEventListener('seeked', finish);
        video.currentTime = start;
        window.setTimeout(finish, 900);
      });
    } else if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('loadeddata', finish);
          resolve();
        };
        video.addEventListener('loadeddata', finish);
        window.setTimeout(finish, 700);
      });
    }

    const srcW = Math.max(2, video.videoWidth || item.naturalWidth || 1280);
    const srcH = Math.max(2, video.videoHeight || item.naturalHeight || 720);
    const scale = Math.min(
      1,
      1280 / Math.max(srcW, srcH),
      720 / Math.min(srcW, srcH)
    );
    const outW = Math.max(2, Math.round(srcW * scale) & ~1);
    const outH = Math.max(2, Math.round(srcH * scale) & ~1);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable for video trimming.');
    }

    const watermarkSprite = buildBurnedVideoWatermarkSprite(
      outW,
      outH,
      options?.senderName,
      options?.timestampDate || new Date()
    );
    const stampWatermark = () => {
      if (!watermarkSprite) return;
      ctx.drawImage(
        watermarkSprite.canvas,
        watermarkSprite.x,
        watermarkSprite.y
      );
    };

    ctx.drawImage(video, 0, 0, outW, outH);
    stampWatermark();

    combinedStream = new MediaStream();
    canvasStream = canvas.captureStream(24);
    for (const track of canvasStream.getVideoTracks()) {
      combinedStream.addTrack(track);
    }

    // Route video audio into MediaStreamDestination without playing aloud
    try {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtxClass) {
        audioCtx = new AudioCtxClass();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
        video.muted = false;
        video.volume = 1;
        const source = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        for (const audioTrack of dest.stream.getAudioTracks()) {
          combinedStream.addTrack(audioTrack);
        }
      }
    } catch {
      // Fallback: silent/video-only stream if WebAudio media capture is blocked
      video.muted = true;
    }

    const chosenMime = pickSupportedVideoMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        ...(chosenMime ? { mimeType: chosenMime } : {}),
        videoBitsPerSecond: 1_200_000,
        audioBitsPerSecond: 64_000,
      });
    } catch {
      recorder = chosenMime
        ? new MediaRecorder(combinedStream, { mimeType: chosenMime })
        : new MediaRecorder(combinedStream);
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const stoppedPromise = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () =>
        reject(new Error('Failed while compressing trimmed video clip.'));
    });

    let finalized = false;
    const stopRecording = () => {
      if (finalized) return;
      finalized = true;
      window.clearTimeout(safetyTimer);
      window.cancelAnimationFrame(rafId);
      try {
        video.pause();
      } catch {
        // ignore
      }
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
    };

    video.onended = stopRecording;
    onProgress?.(0);
    recorder.start(250);
    await video.play();

    const drawTick = () => {
      if (finalized) return;
      if (video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, outW, outH);
        stampWatermark();
      }
      const elapsed = clamp(video.currentTime - start, 0, clipDuration);
      onProgress?.(Math.min(99, Math.round((elapsed / clipDuration) * 100)));
      if (video.currentTime >= end - 0.03 || video.ended) {
        stopRecording();
        return;
      }
      rafId = window.requestAnimationFrame(drawTick);
    };
    rafId = window.requestAnimationFrame(drawTick);

    safetyTimer = window.setTimeout(
      stopRecording,
      Math.ceil((clipDuration + 1.5) * 1000)
    );

    await stoppedPromise;
    onProgress?.(100);

    const outMime =
      recorder.mimeType || chosenMime || chunks[0]?.type || 'video/webm';
    const blob = new Blob(chunks, { type: outMime });
    if (blob.size <= 0) {
      throw new Error('Trimmed video produced an empty file. Please try again.');
    }

    const baseName = (item.originalFile.name || 'deen-video').replace(
      /\.[^.]+$/,
      ''
    );
    const ext = outMime.includes('mp4') ? 'mp4' : 'webm';
    return new File([blob], `${baseName}-trimmed.${ext}`, { type: outMime });
  } finally {
    window.clearTimeout(safetyTimer);
    window.cancelAnimationFrame(rafId);
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore
    }
    if (combinedStream) {
      for (const t of combinedStream.getTracks()) {
        try {
          t.stop();
        } catch {
          // ignore
        }
      }
    }
    if (canvasStream) {
      for (const t of canvasStream.getTracks()) {
        try {
          t.stop();
        } catch {
          // ignore
        }
      }
    }
    if (audioCtx) {
      try {
        await audioCtx.close();
      } catch {
        // ignore
      }
    }
  }
}

function getRotatedDimensions(
  w: number,
  h: number,
  rotation: 0 | 90 | 180 | 270
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: Math.max(1, h), height: Math.max(1, w) };
  }
  return { width: Math.max(1, w), height: Math.max(1, h) };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if ((img.naturalWidth || img.width) > 0) {
        resolve(img);
      } else {
        reject(new Error('Image has zero dimensions'));
      }
    };
    img.onerror = () => reject(new Error('Unable to decode image'));
    img.src = src;
  });
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCrescentSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  const off = document.createElement('canvas');
  const px = Math.max(32, Math.round(size * 2));
  off.width = px;
  off.height = px;
  const octx = off.getContext('2d');
  if (!octx) return;

  const r = px * 0.34;
  const mid = px / 2;

  octx.fillStyle = color;
  octx.beginPath();
  octx.arc(mid - px * 0.04, mid, r, 0, Math.PI * 2);
  octx.fill();

  octx.globalCompositeOperation = 'destination-out';
  octx.beginPath();
  octx.arc(mid + r * 0.42, mid - r * 0.14, r * 0.84, 0, Math.PI * 2);
  octx.fill();

  octx.globalCompositeOperation = 'source-over';
  octx.fillStyle = color;
  const starX = mid + r * 0.56;
  const starY = mid - r * 0.42;
  const sr = px * 0.085;
  octx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? sr : sr * 0.42;
    const sx = starX + Math.cos(angle) * rad;
    const sy = starY + Math.sin(angle) * rad;
    if (i === 0) octx.moveTo(sx, sy);
    else octx.lineTo(sx, sy);
  }
  octx.closePath();
  octx.fill();

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = Math.max(4, size * 0.14);
  ctx.drawImage(off, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
}

function drawLanternSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
  ctx.shadowBlur = Math.max(4, size * 0.14);
  ctx.strokeStyle = color;
  ctx.fillStyle = 'rgba(8, 30, 21, 0.72)';
  ctx.lineWidth = Math.max(2, size * 0.045);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Top ring
  ctx.beginPath();
  ctx.arc(0, -size * 0.38, size * 0.07, 0, Math.PI * 2);
  ctx.stroke();

  // Dome cap
  ctx.beginPath();
  ctx.moveTo(-size * 0.18, -size * 0.22);
  ctx.quadraticCurveTo(0, -size * 0.36, size * 0.18, -size * 0.22);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  // Lantern body
  ctx.beginPath();
  ctx.moveTo(-size * 0.2, -size * 0.22);
  ctx.lineTo(size * 0.2, -size * 0.22);
  ctx.lineTo(size * 0.15, size * 0.24);
  ctx.lineTo(-size * 0.15, size * 0.24);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8, 30, 21, 0.78)';
  ctx.fill();
  ctx.stroke();

  // Warm inner flame glow
  ctx.beginPath();
  ctx.arc(0, size * 0.01, size * 0.085, 0, Math.PI * 2);
  ctx.fillStyle = '#FDE68A';
  ctx.fill();

  // Vertical mullions
  ctx.beginPath();
  ctx.moveTo(-size * 0.06, -size * 0.22);
  ctx.lineTo(-size * 0.05, size * 0.24);
  ctx.moveTo(size * 0.06, -size * 0.22);
  ctx.lineTo(size * 0.05, size * 0.24);
  ctx.stroke();

  // Base finial
  ctx.beginPath();
  ctx.moveTo(-size * 0.19, size * 0.24);
  ctx.lineTo(size * 0.19, size * 0.24);
  ctx.lineTo(size * 0.11, size * 0.34);
  ctx.lineTo(-size * 0.11, size * 0.34);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawDecorativeFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: FrameStyleId
) {
  if (frame === 'none') return;
  const minSide = Math.min(width, height);
  const pad = Math.max(10, minSide * 0.032);
  const arm = Math.max(22, minSide * 0.095);
  const strokeW = Math.max(2.5, minSide * 0.0085);

  ctx.save();
  if (frame === 'emerald-arch') {
    ctx.strokeStyle = 'rgba(8, 30, 21, 0.88)';
    ctx.lineWidth = strokeW * 2.4;
    ctx.strokeRect(pad * 0.75, pad * 0.75, width - pad * 1.5, height - pad * 1.5);
  }

  ctx.strokeStyle = '#E6C675';
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Inner subtle border
  ctx.save();
  ctx.globalAlpha = frame === 'emerald-arch' ? 0.78 : 0.45;
  ctx.lineWidth = Math.max(1, strokeW * 0.45);
  ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
  ctx.restore();

  // Four ornate Soft Gold corner L-brackets
  const corners: Array<[number, number, number, number]> = [
    [pad, pad, 1, 1],
    [width - pad, pad, -1, 1],
    [pad, height - pad, 1, -1],
    [width - pad, height - pad, -1, -1],
  ];

  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * arm);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * arm, cy);
    ctx.stroke();

    // Small corner diamond accent
    const inset = pad + strokeW * 2.1;
    const dcx = dx > 0 ? inset : width - inset;
    const dcy = dy > 0 ? inset : height - inset;
    const dr = Math.max(3, strokeW * 1.15);
    ctx.fillStyle = '#E6C675';
    ctx.beginPath();
    ctx.moveTo(dcx, dcy - dr);
    ctx.lineTo(dcx + dr, dcy);
    ctx.lineTo(dcx, dcy + dr);
    ctx.lineTo(dcx - dr, dcy);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function applyPixelFilterFallback(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  filterId: PhotoFilterId
) {
  if (filterId === 'original') return;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    if (filterId === 'bw') {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const c = clamp((lum - 128) * 1.16 + 132, 0, 255);
      r = c;
      g = c;
      b = c;
    } else if (filterId === 'warm') {
      r = clamp(r * 1.1 + 10, 0, 255);
      g = clamp(g * 1.03 + 4, 0, 255);
      b = clamp(b * 0.88, 0, 255);
    } else if (filterId === 'emerald') {
      r = clamp(r * 0.94, 0, 255);
      g = clamp(g * 1.08 + 6, 0, 255);
      b = clamp(b * 0.98 + 2, 0, 255);
    }
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  ctx.putImageData(imgData, 0, 0);
}

function renderEditedImageToCanvas(params: {
  targetCanvas: HTMLCanvasElement;
  img: HTMLImageElement;
  edits: EditorSnapshot;
  outputWidth: number;
  outputHeight: number;
  applyCrop: boolean;
}) {
  const { targetCanvas, img, edits, outputWidth, outputHeight, applyCrop } = params;
  const outW = Math.max(1, Math.round(outputWidth));
  const outH = Math.max(1, Math.round(outputHeight));
  if (targetCanvas.width !== outW) targetCanvas.width = outW;
  if (targetCanvas.height !== outH) targetCanvas.height = outH;

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  const srcW = Math.max(1, img.naturalWidth || img.width || 1);
  const srcH = Math.max(1, img.naturalHeight || img.height || 1);
  const rotDims = getRotatedDimensions(srcW, srcH, edits.rotation);

  // Build rotated intermediate canvas
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotDims.width;
  rotCanvas.height = rotDims.height;
  const rctx = rotCanvas.getContext('2d');
  if (!rctx) return;

  const filterPreset =
    PHOTO_FILTERS.find((f) => f.id === edits.filter) || PHOTO_FILTERS[0];
  const supportsCanvasFilter = 'filter' in rctx;
  if (supportsCanvasFilter && filterPreset.cssFilter !== 'none') {
    rctx.filter = filterPreset.cssFilter;
  }

  rctx.save();
  rctx.translate(rotDims.width / 2, rotDims.height / 2);
  rctx.rotate((edits.rotation * Math.PI) / 180);
  rctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  rctx.restore();

  if (!supportsCanvasFilter && edits.filter !== 'original') {
    applyPixelFilterFallback(rctx, rotDims.width, rotDims.height, edits.filter);
  }

  // Draw cropped (or full rotated) base onto output canvas
  ctx.clearRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sx = applyCrop ? edits.crop.x * rotDims.width : 0;
  const sy = applyCrop ? edits.crop.y * rotDims.height : 0;
  const sw = applyCrop ? Math.max(1, edits.crop.w * rotDims.width) : rotDims.width;
  const sh = applyCrop ? Math.max(1, edits.crop.h * rotDims.height) : rotDims.height;

  ctx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

  // Subtle emerald vignette tint for Emerald Glow filter
  if (edits.filter === 'emerald') {
    ctx.save();
    const grad = ctx.createRadialGradient(
      outW / 2,
      outH / 2,
      Math.min(outW, outH) * 0.25,
      outW / 2,
      outH / 2,
      Math.max(outW, outH) * 0.72
    );
    grad.addColorStop(0, 'rgba(16, 185, 129, 0.04)');
    grad.addColorStop(1, 'rgba(8, 30, 21, 0.24)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  if (!applyCrop) {
    // In Crop mode, skip post-crop overlays so crop coordinates stay uncluttered
    return;
  }

  // Prepare pixelated mosaic canvas only if at least 1 privacy blur stroke exists
  const hasBlurStrokes = edits.strokes.some((s) => s.kind === 'blur');
  let pixelatedCanvas: HTMLCanvasElement | null = null;
  if (hasBlurStrokes) {
    const pixelBlocks = Math.max(14, Math.min(34, Math.round(Math.min(outW, outH) / 18)));
    const smallW = Math.max(6, Math.round((outW / Math.min(outW, outH)) * pixelBlocks));
    const smallH = Math.max(6, Math.round((outH / Math.min(outW, outH)) * pixelBlocks));
    const tiny = document.createElement('canvas');
    tiny.width = smallW;
    tiny.height = smallH;
    const tctx = tiny.getContext('2d');
    if (tctx) {
      tctx.drawImage(targetCanvas, 0, 0, smallW, smallH);
      pixelatedCanvas = document.createElement('canvas');
      pixelatedCanvas.width = outW;
      pixelatedCanvas.height = outH;
      const pctx = pixelatedCanvas.getContext('2d');
      if (pctx) {
        pctx.imageSmoothingEnabled = false;
        pctx.drawImage(tiny, 0, 0, outW, outH);
      }
    }
  }

  const minSide = Math.min(outW, outH);

  // Render Pen & Privacy Blur Brush strokes
  for (const stroke of edits.strokes) {
    if (stroke.points.length === 0) continue;
    const lineW = Math.max(3, stroke.thicknessRatio * minSide);

    if (stroke.kind === 'blur' && pixelatedCanvas) {
      // Paint mosaic pixels along stroke path using an offscreen mask canvas
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = outW;
      maskCanvas.height = outH;
      const mctx = maskCanvas.getContext('2d');
      if (!mctx) continue;

      mctx.lineCap = 'round';
      mctx.lineJoin = 'round';
      mctx.lineWidth = lineW * 1.45;
      mctx.strokeStyle = '#000';
      mctx.fillStyle = '#000';
      mctx.beginPath();
      if (stroke.points.length === 1) {
        mctx.arc(
          stroke.points[0].x * outW,
          stroke.points[0].y * outH,
          (lineW * 1.45) / 2,
          0,
          Math.PI * 2
        );
        mctx.fill();
      } else {
        mctx.moveTo(stroke.points[0].x * outW, stroke.points[0].y * outH);
        for (let i = 1; i < stroke.points.length; i++) {
          mctx.lineTo(stroke.points[i].x * outW, stroke.points[i].y * outH);
        }
        mctx.stroke();
      }
      mctx.globalCompositeOperation = 'source-in';
      mctx.drawImage(pixelatedCanvas, 0, 0, outW, outH);
      ctx.drawImage(maskCanvas, 0, 0);
    } else if (stroke.kind === 'pen') {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = lineW;
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.beginPath();
      if (stroke.points.length === 1) {
        ctx.arc(
          stroke.points[0].x * outW,
          stroke.points[0].y * outH,
          lineW / 2,
          0,
          Math.PI * 2
        );
        ctx.fill();
      } else {
        ctx.moveTo(stroke.points[0].x * outW, stroke.points[0].y * outH);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x * outW, stroke.points[i].y * outH);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Decorative Corner Borders
  drawDecorativeFrame(ctx, outW, outH, edits.frame);

  // Islamic Stickers
  for (const st of edits.stickers) {
    const sxPos = st.x * outW;
    const syPos = st.y * outH;
    const baseUnit = minSide * 0.17 * st.scale;
    if (st.kind === 'crescent') {
      drawCrescentSticker(ctx, sxPos, syPos, baseUnit, st.color);
    } else if (st.kind === 'lantern') {
      drawLanternSticker(ctx, sxPos, syPos, baseUnit, st.color);
    } else {
      ctx.save();
      const fontSize = Math.max(15, Math.round(minSide * 0.056 * st.scale));
      ctx.font = `700 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      const metrics = ctx.measureText(st.label);
      const padX = fontSize * 0.68;
      const padY = fontSize * 0.36;
      const pillW = metrics.width + padX * 2;
      const pillH = fontSize + padY * 2;

      ctx.shadowColor = 'rgba(0,0,0,0.4)';
      ctx.shadowBlur = Math.max(6, fontSize * 0.35);
      drawRoundedPill(
        ctx,
        sxPos - pillW / 2,
        syPos - pillH / 2,
        pillW,
        pillH,
        pillH / 2
      );
      ctx.fillStyle = 'rgba(8, 30, 21, 0.84)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1.5, fontSize * 0.06);
      ctx.strokeStyle = 'rgba(230, 198, 117, 0.78)';
      ctx.stroke();

      ctx.fillStyle = st.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.label, sxPos, syPos + 1);
      ctx.restore();
    }
  }

  // Movable Colored Text Overlays
  for (const t of edits.texts) {
    if (!t.text.trim()) continue;
    ctx.save();
    const fontSize = Math.max(16, Math.round(minSide * 0.062 * t.scale));
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tx = t.x * outW;
    const ty = t.y * outH;
    const lines = t.text.split('\n');
    const lineHeight = fontSize * 1.2;
    const startY = ty - ((lines.length - 1) * lineHeight) / 2;

    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, fontSize * 0.14);
    ctx.strokeStyle =
      t.color.toUpperCase() === '#081E15'
        ? 'rgba(255,255,255,0.92)'
        : 'rgba(8, 30, 21, 0.85)';
    ctx.fillStyle = t.color;
    lines.forEach((line, idx) => {
      const ly = startY + idx * lineHeight;
      ctx.strokeText(line, tx, ly);
      ctx.fillText(line, tx, ly);
    });
    ctx.restore();
  }
}

export const DeenMediaEditorModal: React.FC<DeenMediaEditorModalProps> = ({
  isOpen,
  initialFiles,
  initialCaption = '',
  allowVideo = false,
  senderName,
  onBlockedVideo,
  onClose,
  onSend,
}) => {
  const [items, setItems] = useState<MediaDraftItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [activeTool, setActiveTool] = useState<EditorTool>('none');
  const [brushKind, setBrushKind] = useState<BrushKind>('pen');
  const [penColor, setPenColor] = useState('#E6C675');
  const [penThicknessIdx, setPenThicknessIdx] = useState(1);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(
    null
  );
  const [textDraftInput, setTextDraftInput] = useState('');
  const [textDraftColor, setTextDraftColor] = useState('#FFFFFF');
  const [sending, setSending] = useState(false);
  const [trimStatusText, setTrimStatusText] = useState<string | null>(null);
  const [trimErrorText, setTrimErrorText] = useState<string | null>(null);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);

  // Stage container & canvas refs
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const trimTrackRef = useRef<HTMLDivElement | null>(null);
  const addMoreInputRef = useRef<HTMLInputElement | null>(null);
  const colorSliderRef = useRef<HTMLDivElement | null>(null);
  const loadedImagesRef = useRef<Record<string, HTMLImageElement>>({});
  const objectUrlsRef = useRef<string[]>([]);

  // Live drawing / drag refs
  const activeStrokeRef = useRef<EditorStroke | null>(null);
  const dragTargetRef = useRef<
    | {
        kind: 'text' | 'sticker';
        id: string;
        startClientX: number;
        startClientY: number;
        origX: number;
        origY: number;
      }
    | {
        kind: 'crop';
        handle: CropHandle;
        startClientX: number;
        startClientY: number;
        origCrop: NormalizedRect;
      }
    | null
  >(null);
  const trimDragRef = useRef<{
    mode: 'start' | 'end' | 'window';
    itemId: string;
    startClientX: number;
    origStart: number;
    origEnd: number;
    duration: number;
  } | null>(null);

  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({
    w: 360,
    h: 360,
  });
  const [imageLoadTick, setImageLoadTick] = useState(0);
  const [liveStrokeTick, setLiveStrokeTick] = useState(0);

  useBackHandler(isOpen && !sending, onClose, 45);

  const createDraftItemsFromFiles = useCallback(
    (files: File[], seedCaption = ''): MediaDraftItem[] => {
      return files
        .filter((f) => {
          const isImg = (f.type || '').toLowerCase().startsWith('image/');
          const isVid =
            (f.type || '').toLowerCase().startsWith('video/') ||
            /\.(mp4|mov|webm|m4v|3gp)$/i.test(f.name || '');
          return isImg || (allowVideo && isVid);
        })
        .map((file, idx) => {
          const objectUrl = URL.createObjectURL(file);
          objectUrlsRef.current.push(objectUrl);
          const mediaKind: 'image' | 'video' =
            (file.type || '').toLowerCase().startsWith('video/') ||
            /\.(mp4|mov|webm|m4v|3gp)$/i.test(file.name || '')
              ? 'video'
              : 'image';
          const id = `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
          const item: MediaDraftItem = {
            id,
            originalFile: file,
            objectUrl,
            mediaKind,
            naturalWidth: 1080,
            naturalHeight: 1080,
            videoDuration: 0,
            trimStart: 0,
            trimEnd: MAX_VIDEO_TRIM_SECONDS,
            caption: idx === 0 ? seedCaption : '',
            isViewOnce: false,
            edits: cloneSnapshot(DEFAULT_EDITS),
            history: [],
          };

          if (mediaKind === 'image') {
            void loadImageElement(objectUrl)
              .then((img) => {
                loadedImagesRef.current[id] = img;
                setItems((prev) =>
                  prev.map((curr) =>
                    curr.id === id
                      ? {
                          ...curr,
                          naturalWidth: Math.max(1, img.naturalWidth || img.width),
                          naturalHeight: Math.max(1, img.naturalHeight || img.height),
                        }
                      : curr
                  )
                );
                setImageLoadTick((t) => t + 1);
              })
              .catch(() => undefined);
          }

          return item;
        });
    },
    [allowVideo]
  );

  // Initialize items whenever modal opens with initialFiles
  useEffect(() => {
    if (!isOpen) {
      for (const u of objectUrlsRef.current) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
      objectUrlsRef.current = [];
      loadedImagesRef.current = {};
      setItems([]);
      setActiveIndex(0);
      setActiveTool('none');
      setSelectedOverlayId(null);
      setTextDraftInput('');
      setSending(false);
      setTrimStatusText(null);
      setTrimErrorText(null);
      setVideoCurrentTime(0);
      setIsVideoPlaying(false);
      return;
    }

    const created = createDraftItemsFromFiles(initialFiles, initialCaption);
    setItems(created);
    setActiveIndex(0);
    setActiveTool('none');
    setSelectedOverlayId(null);
    setTextDraftInput('');
    setTrimStatusText(null);
    setTrimErrorText(null);
    setVideoCurrentTime(0);
    setIsVideoPlaying(false);
  }, [isOpen, initialFiles, initialCaption, createDraftItemsFromFiles]);

  // Measure available stage wrapper bounds cleanly
  useEffect(() => {
    if (!isOpen) return;
    const el = stageWrapperRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 20) {
        setStageBox({
          w: Math.floor(rect.width),
          h: Math.floor(rect.height),
        });
      }
    };
    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [isOpen, activeTool, items.length]);

  const activeItem = items[activeIndex] || null;

  // Escape key closes cleanly when idle
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, sending, onClose]);

  const commitActiveEdits = useCallback(
    (updater: (curr: EditorSnapshot) => EditorSnapshot, pushHistory = true) => {
      if (!activeItem) return;
      const targetId = activeItem.id;
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== targetId) return item;
          const nextEdits = updater(cloneSnapshot(item.edits));
          const nextHistory = pushHistory
            ? [...item.history.slice(-24), cloneSnapshot(item.edits)]
            : item.history;
          return {
            ...item,
            edits: nextEdits,
            history: nextHistory,
          };
        })
      );
    },
    [activeItem]
  );

  const handleUndo = () => {
    if (!activeItem || activeItem.history.length === 0) return;
    const targetId = activeItem.id;
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== targetId || item.history.length === 0) return item;
        const previousSnapshot = item.history[item.history.length - 1];
        return {
          ...item,
          edits: cloneSnapshot(previousSnapshot),
          history: item.history.slice(0, -1),
        };
      })
    );
    setSelectedOverlayId(null);
  };

  const handleResetEdits = () => {
    if (!activeItem) return;
    commitActiveEdits(() => cloneSnapshot(DEFAULT_EDITS), true);
    setSelectedOverlayId(null);
  };

  // Compute exact display canvas dimensions fitted inside stageBox
  const canvasDisplaySize = useMemo(() => {
    if (!activeItem || activeItem.mediaKind !== 'image') {
      return { width: 320, height: 320 };
    }
    const rotDims = getRotatedDimensions(
      activeItem.naturalWidth,
      activeItem.naturalHeight,
      activeItem.edits.rotation
    );
    const inCropMode = activeTool === 'crop';
    const logicalW = inCropMode
      ? rotDims.width
      : Math.max(1, rotDims.width * activeItem.edits.crop.w);
    const logicalH = inCropMode
      ? rotDims.height
      : Math.max(1, rotDims.height * activeItem.edits.crop.h);

    const maxW = Math.max(160, stageBox.w - 16);
    const maxH = Math.max(160, stageBox.h - 16);
    const scale = Math.min(maxW / logicalW, maxH / logicalH);
    return {
      width: Math.max(80, Math.round(logicalW * scale)),
      height: Math.max(80, Math.round(logicalH * scale)),
    };
  }, [activeItem, activeTool, stageBox]);

  // Render preview HTML5 Canvas whenever active item, edits, strokes, or size changes
  useEffect(() => {
    if (!isOpen || !activeItem || activeItem.mediaKind !== 'image') return;
    const canvas = canvasRef.current;
    const img = loadedImagesRef.current[activeItem.id];
    if (!canvas || !img) return;

    const effectiveEdits = activeStrokeRef.current
      ? {
          ...activeItem.edits,
          strokes: [...activeItem.edits.strokes, activeStrokeRef.current],
        }
      : activeItem.edits;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = `${canvasDisplaySize.width}px`;
    canvas.style.height = `${canvasDisplaySize.height}px`;

    renderEditedImageToCanvas({
      targetCanvas: canvas,
      img,
      edits: effectiveEdits,
      outputWidth: canvasDisplaySize.width * dpr,
      outputHeight: canvasDisplaySize.height * dpr,
      applyCrop: activeTool !== 'crop',
    });
  }, [
    isOpen,
    activeItem,
    activeTool,
    canvasDisplaySize,
    imageLoadTick,
    liveStrokeTick,
  ]);

  const getNormalizedCanvasPoint = (
    clientX: number,
    clientY: number
  ): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0.5, y: 0.5 };
    const rect = canvas.getBoundingClientRect();
    const x = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const y = clamp((clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    return { x, y };
  };

  // Vertical hue slider handler
  const updateColorFromVerticalSlider = (clientY: number) => {
    const slider = colorSliderRef.current;
    if (!slider) return;
    const rect = slider.getBoundingClientRect();
    const ratio = clamp((clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    if (ratio < 0.08) {
      setPenColor('#FFFFFF');
    } else if (ratio > 0.92) {
      setPenColor('#081E15');
    } else if (ratio < 0.18) {
      setPenColor('#E6C675');
    } else {
      const hue = Math.round(((ratio - 0.18) / 0.74) * 340);
      setPenColor(`hsl(${hue}, 88%, 58%)`);
    }
  };

  // Canvas drawing pointer handlers
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeItem || activeItem.mediaKind !== 'image') return;
    if (activeTool !== 'draw') {
      setSelectedOverlayId(null);
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedCanvasPoint(e.clientX, e.clientY);
    const thickness =
      PEN_THICKNESS_OPTIONS[penThicknessIdx]?.ratio ??
      PEN_THICKNESS_OPTIONS[1].ratio;
    activeStrokeRef.current = {
      id: `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: brushKind,
      color: penColor,
      thicknessRatio: thickness,
      points: [pt],
    };
    setLiveStrokeTick((t) => t + 1);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getNormalizedCanvasPoint(e.clientX, e.clientY);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.004) {
      pts.push(pt);
      setLiveStrokeTick((t) => t + 1);
    }
  };

  const handleCanvasPointerUp = () => {
    const completed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!completed || completed.points.length === 0) return;
    commitActiveEdits(
      (curr) => ({
        ...curr,
        strokes: [...curr.strokes, completed],
      }),
      true
    );
  };

  // Global pointer move/up for dragging text, stickers, and crop box smoothly
  useEffect(() => {
    if (!isOpen) return;

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragTargetRef.current;
      const canvas = canvasRef.current;
      if (!drag || !canvas || !activeItem) return;

      const rect = canvas.getBoundingClientRect();
      const dx = (e.clientX - drag.startClientX) / Math.max(1, rect.width);
      const dy = (e.clientY - drag.startClientY) / Math.max(1, rect.height);

      if (drag.kind === 'text') {
        const nx = clamp(drag.origX + dx, 0.08, 0.92);
        const ny = clamp(drag.origY + dy, 0.08, 0.92);
        setItems((prev) =>
          prev.map((it) =>
            it.id === activeItem.id
              ? {
                  ...it,
                  edits: {
                    ...it.edits,
                    texts: it.edits.texts.map((t) =>
                      t.id === drag.id ? { ...t, x: nx, y: ny } : t
                    ),
                  },
                }
              : it
          )
        );
      } else if (drag.kind === 'sticker') {
        const nx = clamp(drag.origX + dx, 0.08, 0.92);
        const ny = clamp(drag.origY + dy, 0.08, 0.92);
        setItems((prev) =>
          prev.map((it) =>
            it.id === activeItem.id
              ? {
                  ...it,
                  edits: {
                    ...it.edits,
                    stickers: it.edits.stickers.map((st) =>
                      st.id === drag.id ? { ...st, x: nx, y: ny } : st
                    ),
                  },
                }
              : it
          )
        );
      } else if (drag.kind === 'crop') {
        const minSpan = 0.14;
        const o = drag.origCrop;
        let next = { ...o };

        if (drag.handle === 'move') {
          next.x = clamp(o.x + dx, 0, 1 - o.w);
          next.y = clamp(o.y + dy, 0, 1 - o.h);
        } else {
          let left = o.x;
          let top = o.y;
          let right = o.x + o.w;
          let bottom = o.y + o.h;

          if (drag.handle === 'nw' || drag.handle === 'sw') {
            left = clamp(o.x + dx, 0, right - minSpan);
          }
          if (drag.handle === 'ne' || drag.handle === 'se') {
            right = clamp(o.x + o.w + dx, left + minSpan, 1);
          }
          if (drag.handle === 'nw' || drag.handle === 'ne') {
            top = clamp(o.y + dy, 0, bottom - minSpan);
          }
          if (drag.handle === 'sw' || drag.handle === 'se') {
            bottom = clamp(o.y + o.h + dy, top + minSpan, 1);
          }
          next = {
            x: left,
            y: top,
            w: right - left,
            h: bottom - top,
          };
        }

        setItems((prev) =>
          prev.map((it) =>
            it.id === activeItem.id
              ? { ...it, edits: { ...it.edits, crop: next } }
              : it
          )
        );
      }
    };

    const onPointerUp = () => {
      dragTargetRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [isOpen, activeItem]);

  // Global pointer move/up for video trim handles & sliding window
  useEffect(() => {
    if (!isOpen) return;

    const onPointerMove = (e: PointerEvent) => {
      const drag = trimDragRef.current;
      const track = trimTrackRef.current;
      if (!drag || !track || drag.duration <= 0) return;

      const rect = track.getBoundingClientRect();
      const deltaSec =
        ((e.clientX - drag.startClientX) / Math.max(1, rect.width)) *
        drag.duration;
      const minSpan = Math.min(MIN_VIDEO_TRIM_SECONDS, drag.duration);
      const maxSpan = Math.min(MAX_VIDEO_TRIM_SECONDS, drag.duration);

      let nextStart = drag.origStart;
      let nextEnd = drag.origEnd;

      if (drag.mode === 'start') {
        const minAllowedStart = Math.max(0, drag.origEnd - maxSpan);
        const maxAllowedStart = Math.max(0, drag.origEnd - minSpan);
        nextStart = clamp(
          drag.origStart + deltaSec,
          minAllowedStart,
          maxAllowedStart
        );
      } else if (drag.mode === 'end') {
        const minAllowedEnd = Math.min(drag.duration, drag.origStart + minSpan);
        const maxAllowedEnd = Math.min(drag.duration, drag.origStart + maxSpan);
        nextEnd = clamp(
          drag.origEnd + deltaSec,
          minAllowedEnd,
          maxAllowedEnd
        );
      } else {
        const span = clamp(drag.origEnd - drag.origStart, minSpan, maxSpan);
        nextStart = clamp(
          drag.origStart + deltaSec,
          0,
          Math.max(0, drag.duration - span)
        );
        nextEnd = nextStart + span;
      }

      setItems((prev) =>
        prev.map((it) =>
          it.id === drag.itemId
            ? { ...it, trimStart: nextStart, trimEnd: nextEnd }
            : it
        )
      );

      const previewEl = previewVideoRef.current;
      if (previewEl && Number.isFinite(previewEl.duration)) {
        const targetPreviewTime =
          drag.mode === 'end' ? Math.max(nextStart, nextEnd - 0.15) : nextStart;
        previewEl.currentTime = targetPreviewTime;
        setVideoCurrentTime(targetPreviewTime);
      }
    };

    const onPointerUp = () => {
      const drag = trimDragRef.current;
      trimDragRef.current = null;
      if (drag && previewVideoRef.current) {
        const matched = items.find((it) => it.id === drag.itemId);
        if (matched) {
          previewVideoRef.current.currentTime = matched.trimStart;
          setVideoCurrentTime(matched.trimStart);
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [isOpen, items]);

  const handleRotate90 = () => {
    if (!activeItem || activeItem.mediaKind !== 'image') return;
    commitActiveEdits(
      (curr) => ({
        ...curr,
        rotation: ((curr.rotation + 90) % 360) as 0 | 90 | 180 | 270,
        crop: { ...DEFAULT_CROP },
      }),
      true
    );
  };

  const handleAddTextOverlay = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = textDraftInput.trim();
    if (!clean || !activeItem || activeItem.mediaKind !== 'image') return;
    const newId = `txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    commitActiveEdits(
      (curr) => ({
        ...curr,
        texts: [
          ...curr.texts,
          {
            id: newId,
            text: clean,
            x: 0.5,
            y: 0.48,
            color: textDraftColor,
            scale: 1,
          },
        ],
      }),
      true
    );
    setTextDraftInput('');
    setSelectedOverlayId(newId);
    setActiveTool('none');
  };

  const handleAddSticker = (
    preset: (typeof ISLAMIC_STICKER_PRESETS)[number]
  ) => {
    if (!activeItem || activeItem.mediaKind !== 'image') return;
    const newId = `stk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    commitActiveEdits(
      (curr) => ({
        ...curr,
        stickers: [
          ...curr.stickers,
          {
            id: newId,
            kind: preset.kind,
            label: preset.label,
            x: 0.5,
            y: preset.kind === 'arabic' ? 0.22 : 0.26,
            color: preset.defaultColor,
            scale: 1,
          },
        ],
      }),
      true
    );
    setSelectedOverlayId(newId);
    setActiveTool('none');
  };

  const handleAdjustSelectedOverlayScale = (delta: number) => {
    if (!activeItem || !selectedOverlayId) return;
    commitActiveEdits((curr) => ({
      ...curr,
      texts: curr.texts.map((t) =>
        t.id === selectedOverlayId
          ? { ...t, scale: clamp(Number((t.scale + delta).toFixed(2)), 0.6, 2.2) }
          : t
      ),
      stickers: curr.stickers.map((st) =>
        st.id === selectedOverlayId
          ? { ...st, scale: clamp(Number((st.scale + delta).toFixed(2)), 0.6, 2.2) }
          : st
      ),
    }));
  };

  const handleDeleteSelectedOverlay = () => {
    if (!activeItem || !selectedOverlayId) return;
    commitActiveEdits((curr) => ({
      ...curr,
      texts: curr.texts.filter((t) => t.id !== selectedOverlayId),
      stickers: curr.stickers.filter((st) => st.id !== selectedOverlayId),
    }));
    setSelectedOverlayId(null);
  };

  const handleAddMoreMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (selected.length === 0) return;
    const hasBlockedVideo =
      !allowVideo &&
      selected.some(
        (f) =>
          (f.type || '').toLowerCase().startsWith('video/') ||
          /\.(mp4|mov|webm|m4v|3gp)$/i.test(f.name || '')
      );
    if (hasBlockedVideo) {
      onBlockedVideo?.();
      return;
    }
    const extraItems = createDraftItemsFromFiles(selected, '');
    if (extraItems.length === 0) return;
    setItems((prev) => {
      const next = [...prev, ...extraItems];
      setActiveIndex(prev.length);
      return next;
    });
    setActiveTool('none');
    setSelectedOverlayId(null);
  };

  const handleRemoveItemAt = (index: number) => {
    if (items.length <= 1) {
      onClose();
      return;
    }
    setItems((prev) => prev.filter((_, i) => i !== index));
    setActiveIndex((curr) => {
      if (index < curr) return curr - 1;
      if (index === curr) return Math.max(0, curr - 1);
      return curr;
    });
    setSelectedOverlayId(null);
    setActiveTool('none');
  };

  const hasCustomImageEdits = (edits: EditorSnapshot): boolean => {
    return (
      edits.rotation !== 0 ||
      Math.abs(edits.crop.x) > 0.002 ||
      Math.abs(edits.crop.y) > 0.002 ||
      Math.abs(edits.crop.w - 1) > 0.002 ||
      Math.abs(edits.crop.h - 1) > 0.002 ||
      edits.strokes.length > 0 ||
      edits.texts.length > 0 ||
      edits.stickers.length > 0 ||
      edits.frame !== 'none' ||
      edits.filter !== 'original'
    );
  };

  const exportItemToFile = async (
    item: MediaDraftItem,
    videoLabelPrefix?: string
  ): Promise<File> => {
    if (item.mediaKind === 'video') {
      // Always encode through canvas so the permanent corner watermark is burned into
      // every frame — even when a short 8s–30s clip is sent directly without trimming.
      return exportVideoSegment720p(
        item,
        (pct) => {
          setTrimStatusText(
            `${videoLabelPrefix || 'Watermarking video'} · ${pct}%`
          );
        },
        {
          senderName,
          timestampDate: new Date(),
        }
      );
    }
    // Preserve exact original photo file when no editor changes were made
    if (!hasCustomImageEdits(item.edits)) {
      return item.originalFile;
    }
    const img =
      loadedImagesRef.current[item.id] ||
      (await loadImageElement(item.objectUrl));
    const rotDims = getRotatedDimensions(
      img.naturalWidth || img.width || item.naturalWidth,
      img.naturalHeight || img.height || item.naturalHeight,
      item.edits.rotation
    );
    const cropW = Math.max(1, Math.round(rotDims.width * item.edits.crop.w));
    const cropH = Math.max(1, Math.round(rotDims.height * item.edits.crop.h));
    const maxDim = 1080;
    const longest = Math.max(cropW, cropH);
    const scale = longest > maxDim ? maxDim / longest : 1;
    const outW = Math.max(1, Math.round(cropW * scale));
    const outH = Math.max(1, Math.round(cropH * scale));

    const exportCanvas = document.createElement('canvas');
    renderEditedImageToCanvas({
      targetCanvas: exportCanvas,
      img,
      edits: item.edits,
      outputWidth: outW,
      outputHeight: outH,
      applyCrop: true,
    });

    const blob = await new Promise<Blob | null>((resolve) =>
      exportCanvas.toBlob(resolve, 'image/jpeg', 0.88)
    );
    if (!blob) {
      return item.originalFile;
    }
    const baseName = (item.originalFile.name || 'deen-photo').replace(
      /\.[^.]+$/,
      ''
    );
    return new File([blob], `${baseName}-edited.jpg`, { type: 'image/jpeg' });
  };

  const handleSendAll = async () => {
    if (sending || items.length === 0) return;
    if (previewVideoRef.current && !previewVideoRef.current.paused) {
      previewVideoRef.current.pause();
    }
    setSending(true);
    setTrimErrorText(null);
    setTrimStatusText(null);
    try {
      const exported: EditedMediaSendItem[] = [];
      const totalVideos = items.filter((it) => it.mediaKind === 'video').length;
      let videoIdx = 0;

      for (const item of items) {
        let labelPrefix: string | undefined;
        if (item.mediaKind === 'video') {
          videoIdx += 1;
          const isUntrimmedShortClip =
            item.videoDuration > 0 &&
            item.videoDuration <= MAX_VIDEO_TRIM_SECONDS + 0.15 &&
            item.trimStart <= 0.15 &&
            item.trimEnd >= item.videoDuration - 0.15;
          labelPrefix =
            totalVideos > 1
              ? isUntrimmedShortClip
                ? `Watermarking clip ${videoIdx}/${totalVideos} (720p)`
                : `Trimming & watermarking ${videoIdx}/${totalVideos} (720p)`
              : isUntrimmedShortClip
                ? 'Applying permanent watermark (720p)'
                : 'Trimming & watermarking clip (720p)';
          setTrimStatusText(labelPrefix);
        }
        const finalFile = await exportItemToFile(item, labelPrefix);
        exported.push({
          file: finalFile,
          caption: item.caption.trim(),
          isViewOnce: item.isViewOnce,
          mediaKind: item.mediaKind,
          isWatermarked: item.mediaKind === 'video' ? true : undefined,
        });
      }
      setTrimStatusText('Sending...');
      await onSend(exported);
    } catch (err) {
      setTrimErrorText(
        err instanceof Error
          ? err.message
          : 'Unable to trim or send selected media.'
      );
    } finally {
      setTrimStatusText(null);
      setSending(false);
    }
  };

  if (!isOpen || !activeItem) return null;

  const isPhoto = activeItem.mediaKind === 'image';
  const canUndo = activeItem.history.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Deen Media Preview and Editor"
      className="fixed inset-0 z-50 bg-[#081E15] text-white flex flex-col overflow-hidden select-none"
    >
      {/* Top Toolbar */}
      <header className="px-3 sm:px-5 pb-2.5 pt-safe-header border-b border-[#E6C675]/15 bg-[#081E15]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="Close media editor"
            className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center active:scale-95 transition-all disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
          {items.length > 1 && (
            <span className="text-xs font-mono tabular-nums text-[#E6C675] whitespace-nowrap">
              {activeIndex + 1} / {items.length}
            </span>
          )}
        </div>

        {isPhoto && (
          <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setSelectedOverlayId(null);
                setActiveTool((curr) => (curr === 'crop' ? 'none' : 'crop'));
              }}
              aria-label="Crop and Rotate"
              title="Crop & Rotate"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                activeTool === 'crop'
                  ? 'bg-[#E6C675] text-[#081E15]'
                  : 'hover:bg-white/10 text-white'
              }`}
            >
              <Crop className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedOverlayId(null);
                setActiveTool((curr) => (curr === 'draw' ? 'none' : 'draw'));
              }}
              aria-label="Pen and Privacy Blur Brush"
              title="Draw & Privacy Blur"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                activeTool === 'draw'
                  ? 'bg-[#E6C675] text-[#081E15]'
                  : 'hover:bg-white/10 text-white'
              }`}
            >
              <PenTool className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedOverlayId(null);
                setActiveTool((curr) => (curr === 'text' ? 'none' : 'text'));
              }}
              aria-label="Add Text"
              title="Add Text"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                activeTool === 'text'
                  ? 'bg-[#E6C675] text-[#081E15]'
                  : 'hover:bg-white/10 text-white'
              }`}
            >
              <Type className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedOverlayId(null);
                setActiveTool((curr) =>
                  curr === 'sticker' ? 'none' : 'sticker'
                );
              }}
              aria-label="Islamic Stickers and Frames"
              title="Stickers & Frames"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                activeTool === 'sticker'
                  ? 'bg-[#E6C675] text-[#081E15]'
                  : 'hover:bg-white/10 text-white'
              }`}
            >
              <Sparkles className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedOverlayId(null);
                setActiveTool((curr) => (curr === 'filter' ? 'none' : 'filter'));
              }}
              aria-label="Photo Filters"
              title="Photo Filters"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                activeTool === 'filter'
                  ? 'bg-[#E6C675] text-[#081E15]'
                  : 'hover:bg-white/10 text-white'
              }`}
            >
              <SlidersHorizontal className="w-5 h-5" />
            </button>

            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              aria-label="Undo last edit"
              title="Undo"
              className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center transition-colors disabled:opacity-35"
            >
              <Undo2 className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleResetEdits}
              aria-label="Reset photo edits"
              title="Reset"
              className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/10 text-[#B7D7C8] flex items-center justify-center transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        )}
      </header>

      {/* Center Stage */}
      <div
        ref={stageWrapperRef}
        className="relative flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 bg-gradient-to-b from-[#061811] via-[#081E15] to-[#061811] overflow-hidden"
      >
        {isPhoto ? (
          <div
            className="relative flex items-center justify-center rounded-xl overflow-hidden shadow-2xl border border-[#E6C675]/15"
            style={{
              width: `${canvasDisplaySize.width}px`,
              height: `${canvasDisplaySize.height}px`,
            }}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              className={`block touch-none ${
                activeTool === 'draw' ? 'cursor-crosshair' : 'cursor-default'
              }`}
            />

            {/* Interactive Drag Handles for Text & Stickers (outside draw/crop modes) */}
            {activeTool !== 'crop' && activeTool !== 'draw' && (
              <div className="pointer-events-none absolute inset-0">
                {[...activeItem.edits.texts, ...activeItem.edits.stickers].map(
                  (ov) => {
                    const isFocused = selectedOverlayId === ov.id;
                    const isTextOv = 'text' in ov;
                    return (
                      <div
                        key={ov.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Move ${isTextOv ? ov.text : ov.label}`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedOverlayId(ov.id);
                          dragTargetRef.current = {
                            kind: isTextOv ? 'text' : 'sticker',
                            id: ov.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            origX: ov.x,
                            origY: ov.y,
                          };
                        }}
                        style={{
                          left: `${ov.x * 100}%`,
                          top: `${ov.y * 100}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                        className={`pointer-events-auto absolute min-w-[48px] min-h-[40px] cursor-grab active:cursor-grabbing rounded-xl ${
                          isFocused
                            ? 'ring-2 ring-[#E6C675] bg-[#081E15]/30'
                            : ''
                        }`}
                      />
                    );
                  }
                )}
              </div>
            )}

            {/* Drag-to-Crop Overlay Box */}
            {activeTool === 'crop' && (
              <div className="absolute inset-0">
                {/* Dimmed outer mask */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragTargetRef.current = {
                      kind: 'crop',
                      handle: 'move',
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origCrop: { ...activeItem.edits.crop },
                    };
                  }}
                  style={{
                    left: `${activeItem.edits.crop.x * 100}%`,
                    top: `${activeItem.edits.crop.y * 100}%`,
                    width: `${activeItem.edits.crop.w * 100}%`,
                    height: `${activeItem.edits.crop.h * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(4, 15, 10, 0.65)',
                  }}
                  className="absolute border-2 border-[#E6C675] cursor-move touch-none"
                >
                  {/* Grid thirds */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    <div className="border-r border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-r border-b border-white/20" />
                    <div className="border-b border-white/20" />
                    <div className="border-r border-white/20" />
                    <div className="border-r border-white/20" />
                    <div />
                  </div>

                  {/* 4 Corner Drag Handles */}
                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                    <button
                      key={corner}
                      type="button"
                      aria-label={`Resize crop ${corner}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragTargetRef.current = {
                          kind: 'crop',
                          handle: corner,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origCrop: { ...activeItem.edits.crop },
                        };
                      }}
                      className={`absolute w-7 h-7 -m-3.5 flex items-center justify-center touch-none ${
                        corner.includes('n') ? 'top-0' : 'bottom-0'
                      } ${corner.includes('w') ? 'left-0' : 'right-0'}`}
                    >
                      <span className="w-4 h-4 rounded-full bg-[#E6C675] border-2 border-[#081E15] shadow-md" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="relative w-full max-w-lg max-h-full overflow-y-auto flex flex-col items-center rounded-2xl bg-black/45 border border-[#E6C675]/25 p-2.5 gap-2">
            {activeItem.videoDuration > MAX_VIDEO_TRIM_SECONDS && (
              <div className="w-full rounded-xl bg-[#E6C675]/15 border border-[#E6C675]/40 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-[#F7E7B7]">
                <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
                  <Scissors className="w-3.5 h-3.5 text-[#E6C675] shrink-0" />
                  <span className="truncate">
                    Video is {formatTrimTime(activeItem.videoDuration)} · Trim to 8s–30s clip
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-[#E6C675]">
                  MAX 30s
                </span>
              </div>
            )}

            <div className="relative w-full flex items-center justify-center bg-black rounded-xl overflow-hidden shrink-0">
              <video
                ref={previewVideoRef}
                key={activeItem.objectUrl}
                src={activeItem.objectUrl}
                controls
                playsInline
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  const dur =
                    Number.isFinite(v.duration) && v.duration > 0
                      ? v.duration
                      : 0;
                  const minSpan =
                    dur > 0 ? Math.min(MIN_VIDEO_TRIM_SECONDS, dur) : 0;
                  const maxSpan =
                    dur > 0
                      ? Math.min(MAX_VIDEO_TRIM_SECONDS, dur)
                      : MAX_VIDEO_TRIM_SECONDS;
                  const defaultEnd = maxSpan;
                  const alreadyInitialized = activeItem.videoDuration > 0;
                  const preservedStart = alreadyInitialized
                    ? clamp(activeItem.trimStart, 0, Math.max(0, dur - minSpan))
                    : 0;
                  const preservedEnd = alreadyInitialized
                    ? clamp(
                        activeItem.trimEnd,
                        Math.min(dur, preservedStart + minSpan),
                        Math.min(dur, preservedStart + MAX_VIDEO_TRIM_SECONDS)
                      )
                    : defaultEnd;
                  setItems((prev) =>
                    prev.map((it) =>
                      it.id === activeItem.id
                        ? {
                            ...it,
                            naturalWidth: v.videoWidth || it.naturalWidth,
                            naturalHeight: v.videoHeight || it.naturalHeight,
                            videoDuration: dur,
                            trimStart: it.videoDuration > 0 ? preservedStart : 0,
                            trimEnd: it.videoDuration > 0 ? preservedEnd : defaultEnd,
                          }
                        : it
                    )
                  );
                  v.currentTime = preservedStart;
                  setVideoCurrentTime(preservedStart);
                }}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  const dur =
                    activeItem.videoDuration > 0
                      ? activeItem.videoDuration
                      : Number.isFinite(v.duration)
                        ? v.duration
                        : 0;
                  if (dur <= 0) return;
                  const minSpan = Math.min(MIN_VIDEO_TRIM_SECONDS, dur);
                  const start = clamp(
                    activeItem.trimStart,
                    0,
                    Math.max(0, dur - minSpan)
                  );
                  const end = clamp(
                    activeItem.trimEnd,
                    Math.min(dur, start + minSpan),
                    Math.min(dur, start + MAX_VIDEO_TRIM_SECONDS)
                  );
                  if (v.currentTime >= end - 0.04 || v.currentTime < start - 0.15) {
                    v.currentTime = start;
                    setVideoCurrentTime(start);
                    if (!v.paused) {
                      void v.play().catch(() => undefined);
                    }
                    return;
                  }
                  setVideoCurrentTime(clamp(v.currentTime, start, end));
                }}
                onPlay={() => setIsVideoPlaying(true)}
                onPause={() => setIsVideoPlaying(false)}
                onEnded={(e) => {
                  const v = e.currentTarget;
                  v.currentTime = activeItem.trimStart;
                  setVideoCurrentTime(activeItem.trimStart);
                  void v.play().catch(() => undefined);
                }}
                className="max-h-[34vh] w-full rounded-xl bg-black object-contain"
              />
              {/* Live preview of the permanent burned-in top-left corner watermark */}
              <div
                aria-hidden="true"
                className="pointer-events-none select-none absolute top-2 left-2 max-w-[78%] rounded-lg bg-[#081610]/60 border border-white/22 px-2 py-1 shadow-sm backdrop-blur-[1px]"
              >
                <p className="text-[10px] font-bold text-white/92 leading-tight truncate">
                  🛡️ Family Deen Chat
                </p>
                <p className="text-[8.5px] font-medium text-white/80 leading-tight truncate">
                  Sent by: {sanitizeWatermarkSenderName(senderName)} •{' '}
                  {formatVideoWatermarkTimestamp(new Date())}
                </p>
              </div>
            </div>

            {/* Strict 30-Second Max Video Trimmer (8s–30s Range Selector) */}
            <div className="w-full rounded-xl bg-[#081E15]/95 border border-[#E6C675]/25 px-3 py-2.5 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    disabled={sending || activeItem.videoDuration <= 0}
                    onClick={() => {
                      const v = previewVideoRef.current;
                      if (!v) return;
                      if (v.paused) {
                        if (
                          v.currentTime < activeItem.trimStart ||
                          v.currentTime >= activeItem.trimEnd - 0.05
                        ) {
                          v.currentTime = activeItem.trimStart;
                        }
                        void v.play().catch(() => undefined);
                      } else {
                        v.pause();
                      }
                    }}
                    aria-label={isVideoPlaying ? 'Pause trimmed preview' : 'Play trimmed preview'}
                    className="w-7 h-7 rounded-lg bg-[#E6C675]/15 border border-[#E6C675]/35 text-[#E6C675] flex items-center justify-center shrink-0 hover:bg-[#E6C675]/25 disabled:opacity-50"
                  >
                    {isVideoPlaying ? (
                      <Pause className="w-3.5 h-3.5" />
                    ) : (
                      <Play className="w-3.5 h-3.5 ml-0.5" />
                    )}
                  </button>

                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E6C675] text-[#081E15] text-[11px] font-bold font-mono tabular-nums whitespace-nowrap">
                    <Scissors className="w-3 h-3" />
                    {activeItem.videoDuration > 0
                      ? `${formatTrimTime(
                          Math.round(
                            Math.min(
                              MAX_VIDEO_TRIM_SECONDS,
                              Math.max(0, activeItem.trimEnd - activeItem.trimStart)
                            )
                          )
                        )} / 0:30 max`
                      : 'Loading...'}
                  </span>

                  {activeItem.videoDuration > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-[#B7D7C8] whitespace-nowrap">
                      {formatTrimTime(activeItem.trimStart)} –{' '}
                      {formatTrimTime(activeItem.trimEnd)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[11px] text-[#8FB5A3]">
                  {activeItem.videoDuration > 0 && (
                    <span className="font-mono tabular-nums">
                      Total {formatTrimTime(activeItem.videoDuration)}
                    </span>
                  )}
                  {activeItem.videoDuration > MIN_VIDEO_TRIM_SECONDS &&
                    (activeItem.trimStart > 0.25 ||
                      Math.abs(
                        activeItem.trimEnd -
                          Math.min(activeItem.videoDuration, MAX_VIDEO_TRIM_SECONDS)
                      ) > 0.25) && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => {
                          const nextEnd = Math.min(
                            activeItem.videoDuration,
                            MAX_VIDEO_TRIM_SECONDS
                          );
                          setItems((prev) =>
                            prev.map((it) =>
                              it.id === activeItem.id
                                ? { ...it, trimStart: 0, trimEnd: nextEnd }
                                : it
                            )
                          );
                          if (previewVideoRef.current) {
                            previewVideoRef.current.currentTime = 0;
                            setVideoCurrentTime(0);
                          }
                        }}
                        className="text-[#E6C675] font-semibold hover:underline disabled:opacity-50"
                      >
                        Reset
                      </button>
                    )}
                </div>
              </div>

              {activeItem.videoDuration > 0 && (() => {
                const dur = activeItem.videoDuration;
                const minSpan = Math.min(MIN_VIDEO_TRIM_SECONDS, dur);
                const maxSpan = Math.min(MAX_VIDEO_TRIM_SECONDS, dur);
                const currentClipSec = clamp(
                  activeItem.trimEnd - activeItem.trimStart,
                  minSpan,
                  maxSpan
                );
                const leftPct = clamp((activeItem.trimStart / dur) * 100, 0, 100);
                const rightPct = clamp((activeItem.trimEnd / dur) * 100, leftPct, 100);
                const widthPct = Math.max(2, rightPct - leftPct);
                const playheadPct = clamp((videoCurrentTime / dur) * 100, leftPct, rightPct);

                const applyTrimBounds = (
                  nextStart: number,
                  nextEnd: number,
                  previewSeekTo?: number
                ) => {
                  const clampedStart = clamp(
                    nextStart,
                    0,
                    Math.max(0, dur - minSpan)
                  );
                  const clampedEnd = clamp(
                    nextEnd,
                    Math.min(dur, clampedStart + minSpan),
                    Math.min(dur, clampedStart + maxSpan)
                  );
                  setItems((prev) =>
                    prev.map((it) =>
                      it.id === activeItem.id
                        ? { ...it, trimStart: clampedStart, trimEnd: clampedEnd }
                        : it
                    )
                  );
                  const seekTarget = previewSeekTo ?? clampedStart;
                  if (previewVideoRef.current) {
                    previewVideoRef.current.currentTime = seekTarget;
                  }
                  setVideoCurrentTime(seekTarget);
                };

                const applyClipLength = (targetSec: number) => {
                  const len = clamp(targetSec, minSpan, maxSpan);
                  let nextStart = activeItem.trimStart;
                  let nextEnd = nextStart + len;
                  if (nextEnd > dur) {
                    nextEnd = dur;
                    nextStart = Math.max(0, dur - len);
                  }
                  applyTrimBounds(nextStart, nextEnd, nextStart);
                };

                return (
                  <div className="space-y-2.5">
                    <div
                      ref={trimTrackRef}
                      className="relative h-12 w-full rounded-xl bg-[#061811] border border-[#E6C675]/25 overflow-hidden select-none touch-none"
                    >
                      {/* Subtle filmstrip tick marks */}
                      <div className="pointer-events-none absolute inset-0 flex items-stretch justify-between px-1.5 opacity-30">
                        {Array.from({ length: 24 }).map((_, i) => (
                          <span
                            key={i}
                            className="w-px h-full bg-gradient-to-b from-transparent via-[#E6C675]/45 to-transparent"
                          />
                        ))}
                      </div>

                      {/* Dimmed Unselected Left & Right Regions */}
                      <div
                        style={{ width: `${leftPct}%` }}
                        className="pointer-events-none absolute inset-y-0 left-0 bg-black/65"
                      />
                      <div
                        style={{ width: `${Math.max(0, 100 - rightPct)}%` }}
                        className="pointer-events-none absolute inset-y-0 right-0 bg-black/65"
                      />

                      {/* Selected 8s–30s Draggable Window */}
                      <div
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                        }}
                        onPointerDown={(e) => {
                          if (sending) return;
                          e.preventDefault();
                          trimDragRef.current = {
                            mode: 'window',
                            itemId: activeItem.id,
                            startClientX: e.clientX,
                            origStart: activeItem.trimStart,
                            origEnd: activeItem.trimEnd,
                            duration: dur,
                          };
                        }}
                        title="Drag to slide clip window"
                        className="absolute inset-y-0 border-y-[3px] border-[#E6C675] bg-[#E6C675]/12 cursor-grab active:cursor-grabbing touch-none"
                      >
                        {/* Left Trim Handle */}
                        <button
                          type="button"
                          disabled={sending}
                          aria-label="Adjust trim start"
                          onPointerDown={(e) => {
                            if (sending) return;
                            e.stopPropagation();
                            e.preventDefault();
                            trimDragRef.current = {
                              mode: 'start',
                              itemId: activeItem.id,
                              startClientX: e.clientX,
                              origStart: activeItem.trimStart,
                              origEnd: activeItem.trimEnd,
                              duration: dur,
                            };
                          }}
                          className="absolute inset-y-0 -left-1.5 w-5 rounded-l-lg bg-[#E6C675] text-[#081E15] flex items-center justify-center shadow-md cursor-ew-resize touch-none"
                        >
                          <span className="w-0.5 h-5 rounded-full bg-[#081E15]/80" />
                        </button>

                        {/* Right Trim Handle */}
                        <button
                          type="button"
                          disabled={sending}
                          aria-label="Adjust trim end"
                          onPointerDown={(e) => {
                            if (sending) return;
                            e.stopPropagation();
                            e.preventDefault();
                            trimDragRef.current = {
                              mode: 'end',
                              itemId: activeItem.id,
                              startClientX: e.clientX,
                              origStart: activeItem.trimStart,
                              origEnd: activeItem.trimEnd,
                              duration: dur,
                            };
                          }}
                          className="absolute inset-y-0 -right-1.5 w-5 rounded-r-lg bg-[#E6C675] text-[#081E15] flex items-center justify-center shadow-md cursor-ew-resize touch-none"
                        >
                          <span className="w-0.5 h-5 rounded-full bg-[#081E15]/80" />
                        </button>
                      </div>

                      {/* Live Playhead */}
                      <div
                        style={{ left: `${playheadPct}%` }}
                        className="pointer-events-none absolute inset-y-0.5 w-0.5 -ml-[1px] bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                      />
                    </div>

                    {/* Precision Start / End Sliders + 8s–30s Clip Duration Selector */}
                    {dur > MIN_VIDEO_TRIM_SECONDS + 0.25 && (
                      <div className="space-y-2 rounded-lg bg-[#061811]/90 border border-[#E6C675]/15 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#B7D7C8]">
                            Clip Length ({Math.round(minSpan)}s–{Math.round(maxSpan)}s):{' '}
                            <span className="text-[#E6C675] font-mono">
                              {Math.round(currentClipSec)}s
                            </span>
                          </span>
                          <div className="flex items-center gap-1">
                            {VIDEO_TRIM_DURATION_PRESETS.filter(
                              (preset) => preset <= maxSpan + 0.2
                            ).map((preset) => {
                              const isActivePreset =
                                Math.abs(currentClipSec - preset) <= 0.5;
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  disabled={sending}
                                  onClick={() => applyClipLength(preset)}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono transition-colors ${
                                    isActivePreset
                                      ? 'bg-[#E6C675] text-[#081E15]'
                                      : 'bg-[#0E3224] text-[#B7D7C8] border border-[#E6C675]/25 hover:border-[#E6C675]/60'
                                  }`}
                                >
                                  {preset}s
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {maxSpan > minSpan + 0.2 && (
                          <input
                            type="range"
                            aria-label="Clip duration in seconds (8s to 30s)"
                            min={minSpan}
                            max={maxSpan}
                            step={1}
                            disabled={sending}
                            value={clamp(Math.round(currentClipSec), minSpan, maxSpan)}
                            onChange={(e) =>
                              applyClipLength(Number(e.target.value))
                            }
                            className="w-full h-1.5 accent-[#E6C675] cursor-pointer"
                          />
                        )}

                        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                          <label className="space-y-0.5">
                            <span className="flex items-center justify-between text-[10px] text-[#8FB5A3]">
                              <span>Start</span>
                              <span className="font-mono text-[#E6C675] tabular-nums">
                                {formatTrimTime(activeItem.trimStart)}
                              </span>
                            </span>
                            <input
                              type="range"
                              aria-label="Trim start time"
                              min={0}
                              max={Math.max(0, dur - minSpan)}
                              step={0.5}
                              disabled={sending}
                              value={clamp(
                                activeItem.trimStart,
                                0,
                                Math.max(0, dur - minSpan)
                              )}
                              onChange={(e) => {
                                const nextStart = Number(e.target.value);
                                // Keep clip length strictly within [minSpan, maxSpan]
                                let nextEnd = activeItem.trimEnd;
                                if (nextEnd - nextStart > maxSpan) {
                                  nextEnd = nextStart + maxSpan;
                                } else if (nextEnd - nextStart < minSpan) {
                                  nextEnd = Math.min(dur, nextStart + minSpan);
                                }
                                applyTrimBounds(nextStart, nextEnd, nextStart);
                              }}
                              className="w-full h-1.5 accent-[#E6C675] cursor-pointer"
                            />
                          </label>

                          <label className="space-y-0.5">
                            <span className="flex items-center justify-between text-[10px] text-[#8FB5A3]">
                              <span>End</span>
                              <span className="font-mono text-[#E6C675] tabular-nums">
                                {formatTrimTime(activeItem.trimEnd)}
                              </span>
                            </span>
                            <input
                              type="range"
                              aria-label="Trim end time"
                              min={minSpan}
                              max={dur}
                              step={0.5}
                              disabled={sending}
                              value={clamp(activeItem.trimEnd, minSpan, dur)}
                              onChange={(e) => {
                                const nextEnd = Number(e.target.value);
                                // Keep clip length strictly within [minSpan, maxSpan]
                                let nextStart = activeItem.trimStart;
                                if (nextEnd - nextStart > maxSpan) {
                                  nextStart = Math.max(0, nextEnd - maxSpan);
                                } else if (nextEnd - nextStart < minSpan) {
                                  nextStart = Math.max(0, nextEnd - minSpan);
                                }
                                applyTrimBounds(
                                  nextStart,
                                  nextEnd,
                                  Math.max(nextStart, nextEnd - 0.25)
                                );
                              }}
                              className="w-full h-1.5 accent-[#E6C675] cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex items-center justify-between gap-2 text-[11px] text-[#8FB5A3]">
                <span className="truncate">
                  {activeItem.originalFile.name} · 720p · 24h cloud auto-cleanup
                </span>
                <span className="shrink-0 text-[#B7D7C8]">
                  {activeItem.videoDuration > 0 &&
                  activeItem.videoDuration < MIN_VIDEO_TRIM_SECONDS
                    ? `${Math.ceil(activeItem.videoDuration)}s clip (max 30s)`
                    : '8s–30s range (max 30s)'}
                </span>
              </div>

              {trimErrorText && (
                <p className="text-xs text-red-300 bg-red-950/50 border border-red-400/30 rounded-lg px-2.5 py-1.5">
                  {trimErrorText}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Selected Text/Sticker Floating Size & Remove Controls */}
        {isPhoto && selectedOverlayId && activeTool === 'none' && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-full bg-[#0E3224]/95 border border-[#E6C675]/35 px-2.5 py-1 shadow-xl">
            <button
              type="button"
              onClick={() => handleAdjustSelectedOverlayScale(-0.15)}
              aria-label="Shrink selected item"
              className="w-8 h-8 rounded-full hover:bg-white/10 text-sm font-bold flex items-center justify-center"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => handleAdjustSelectedOverlayScale(0.15)}
              aria-label="Enlarge selected item"
              className="w-8 h-8 rounded-full hover:bg-white/10 text-sm font-bold flex items-center justify-center"
            >
              +
            </button>
            <button
              type="button"
              onClick={handleDeleteSelectedOverlay}
              aria-label="Remove selected text or sticker"
              className="w-8 h-8 rounded-full hover:bg-red-500/25 text-red-300 flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Vertical Color Slider on Right Edge when Draw/Pen is Active */}
        {isPhoto && activeTool === 'draw' && brushKind === 'pen' && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-2">
            <span
              className="w-6 h-6 rounded-full border-2 border-white shadow-md"
              style={{ backgroundColor: penColor }}
            />
            <div
              ref={colorSliderRef}
              role="slider"
              aria-label="Pen color slider"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={50}
              tabIndex={0}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                updateColorFromVerticalSlider(e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.buttons > 0 || e.pressure > 0) {
                  updateColorFromVerticalSlider(e.clientY);
                }
              }}
              className="w-4 h-44 rounded-full border border-white/40 shadow-lg cursor-ns-resize touch-none"
              style={{
                background:
                  'linear-gradient(to bottom, #FFFFFF 0%, #E6C675 14%, #EF4444 26%, #F59E0B 40%, #22C55E 56%, #3B82F6 72%, #A855F7 86%, #081E15 100%)',
              }}
            />
          </div>
        )}
      </div>

      {/* Contextual Active Tool Sub-Tray */}
      {isPhoto && activeTool !== 'none' && (
        <div className="px-3 sm:px-5 py-2.5 border-t border-[#E6C675]/15 bg-[#0E3224]/95 shrink-0">
          {activeTool === 'crop' && (
            <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleRotate90}
                className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCw className="w-4 h-4 text-[#E6C675]" />
                Rotate 90°
              </button>
              <button
                type="button"
                onClick={() =>
                  commitActiveEdits(
                    (curr) => ({ ...curr, crop: { ...DEFAULT_CROP } }),
                    true
                  )
                }
                className="min-h-[42px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#B7D7C8] whitespace-nowrap"
              >
                Reset Crop
              </button>
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="min-h-[42px] px-4 rounded-xl bg-[#E6C675] text-[#081E15] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                Done
              </button>
            </div>
          )}

          {activeTool === 'draw' && (
            <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 bg-[#081E15] p-1 rounded-xl border border-[#E6C675]/20">
                <button
                  type="button"
                  onClick={() => setBrushKind('pen')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    brushKind === 'pen'
                      ? 'bg-[#E6C675] text-[#081E15]'
                      : 'text-[#B7D7C8] hover:text-white'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5" />
                  Pen
                </button>
                <button
                  type="button"
                  onClick={() => setBrushKind('blur')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    brushKind === 'blur'
                      ? 'bg-[#E6C675] text-[#081E15]'
                      : 'text-[#B7D7C8] hover:text-white'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Privacy Blur
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {PEN_THICKNESS_OPTIONS.map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPenThicknessIdx(idx)}
                    aria-label={`${opt.label} brush size`}
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors ${
                      penThicknessIdx === idx
                        ? 'border-[#E6C675] bg-[#E6C675]/20'
                        : 'border-white/15 bg-white/5'
                    }`}
                  >
                    <span
                      className="rounded-full"
                      style={{
                        width: `${opt.dotSize}px`,
                        height: `${opt.dotSize}px`,
                        backgroundColor:
                          brushKind === 'blur' ? '#E6C675' : penColor,
                      }}
                    />
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#E6C675] text-[#081E15] text-xs font-bold whitespace-nowrap"
              >
                Done
              </button>
            </div>
          )}

          {activeTool === 'text' && (
            <form
              onSubmit={handleAddTextOverlay}
              className="max-w-2xl mx-auto space-y-2"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={textDraftInput}
                  onChange={(e) => setTextDraftInput(e.target.value)}
                  placeholder="Type text to place on photo..."
                  autoFocus
                  className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#081E15] border border-[#E6C675]/30 text-sm text-white placeholder-[#8FB5A3] focus:outline-none focus:border-[#E6C675]"
                />
                <button
                  type="submit"
                  disabled={!textDraftInput.trim()}
                  className="h-11 px-4 rounded-xl bg-[#E6C675] text-[#081E15] text-xs font-bold disabled:opacity-40 whitespace-nowrap"
                >
                  Add
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {TEXT_COLORS.map((clr) => (
                    <button
                      key={clr}
                      type="button"
                      onClick={() => setTextDraftColor(clr)}
                      aria-label={`Select text color ${clr}`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        textDraftColor === clr
                          ? 'border-[#E6C675] scale-110'
                          : 'border-white/30'
                      }`}
                      style={{ backgroundColor: clr }}
                    />
                  ))}
                </div>
                <span className="text-[11px] text-[#9EC2B0]">
                  Drag text after adding
                </span>
              </div>
            </form>
          )}

          {activeTool === 'sticker' && (
            <div className="max-w-2xl mx-auto space-y-2">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {ISLAMIC_STICKER_PRESETS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleAddSticker(st)}
                    className="shrink-0 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#081E15] border border-[#E6C675]/30 hover:border-[#E6C675] text-xs font-semibold text-[#E6C675] flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
                  >
                    {st.kind === 'crescent' && <Moon className="w-3.5 h-3.5" />}
                    {st.kind === 'lantern' && (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{st.previewText}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                <span className="text-[11px] text-[#9EC2B0] shrink-0">
                  Border:
                </span>
                {FRAME_OPTIONS.map((fr) => (
                  <button
                    key={fr.id}
                    type="button"
                    onClick={() =>
                      commitActiveEdits(
                        (curr) => ({ ...curr, frame: fr.id }),
                        true
                      )
                    }
                    className={`shrink-0 min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      activeItem.edits.frame === fr.id
                        ? 'bg-[#E6C675] text-[#081E15] border-[#E6C675] font-bold'
                        : 'bg-[#081E15] text-[#B7D7C8] border-white/15 hover:border-[#E6C675]/40'
                    }`}
                  >
                    {fr.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTool === 'filter' && (
            <div className="max-w-2xl mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
              {PHOTO_FILTERS.map((fl) => {
                const selected = activeItem.edits.filter === fl.id;
                return (
                  <button
                    key={fl.id}
                    type="button"
                    onClick={() =>
                      commitActiveEdits(
                        (curr) => ({ ...curr, filter: fl.id }),
                        true
                      )
                    }
                    className={`shrink-0 min-h-[42px] px-3 py-1.5 rounded-xl border flex items-center gap-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-[#E6C675] text-[#081E15] border-[#E6C675]'
                        : 'bg-[#081E15] text-white border-white/15 hover:border-[#E6C675]/40'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full bg-gradient-to-br ${fl.swatchClass} border border-white/30`}
                    />
                    <span>{fl.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bottom Dock: Multi-Select Thumbnails + HD/View-Once Toggles + Caption & Send */}
      <footer className="px-3 sm:px-5 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[#E6C675]/15 bg-[#081E15] shrink-0 space-y-2.5">
        {/* Thumbnail Strip */}
        <div className="max-w-3xl mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
          {items.map((item, idx) => {
            const isActive = idx === activeIndex;
            return (
              <div
                key={item.id}
                className={`relative shrink-0 w-12 h-12 rounded-xl overflow-hidden border-2 transition-all ${
                  isActive
                    ? 'border-[#E6C675] scale-105 shadow-md'
                    : 'border-white/20 opacity-75 hover:opacity-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setActiveTool('none');
                    setSelectedOverlayId(null);
                    setIsVideoPlaying(false);
                    setTrimErrorText(null);
                    setVideoCurrentTime(items[idx]?.trimStart ?? 0);
                  }}
                  aria-label={`Select attachment ${idx + 1}`}
                  className="w-full h-full block"
                >
                  {item.mediaKind === 'image' ? (
                    <img
                      src={item.objectUrl}
                      alt={item.originalFile.name || 'Selected photo'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-[#0E3224] flex items-center justify-center text-[#E6C675]">
                      <Film className="w-5 h-5" />
                    </div>
                  )}
                </button>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveItemAt(idx)}
                    aria-label={`Remove item ${idx + 1}`}
                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/75 text-white flex items-center justify-center text-[10px]"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            );
          })}

          <input
            ref={addMoreInputRef}
            type="file"
            accept={allowVideo ? 'image/*,video/*' : 'image/*'}
            multiple
            onChange={handleAddMoreMedia}
            className="hidden"
          />
          <button
            type="button"
            disabled={sending}
            onClick={() => addMoreInputRef.current?.click()}
            aria-label={allowVideo ? 'Add more photos or videos' : 'Add more photos'}
            title="Add more"
            className="shrink-0 w-12 h-12 rounded-xl border border-dashed border-[#E6C675]/45 bg-[#0E3224]/70 hover:bg-[#0E3224] text-[#E6C675] flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            <ImagePlus className="w-3 h-3 opacity-80" />
          </button>
        </div>

        {/* View-Once (1) Control & Optional 24h Video Expiry Notice */}
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setItems((prev) =>
                  prev.map((it, idx) =>
                    idx === activeIndex
                      ? { ...it, isViewOnce: !it.isViewOnce }
                      : it
                  )
                )
              }
              aria-pressed={activeItem.isViewOnce}
              className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeItem.isViewOnce
                  ? 'bg-[#E6C675] text-[#081E15] border-[#E6C675]'
                  : 'bg-[#0E3224] text-[#B7D7C8] border-[#E6C675]/25 hover:border-[#E6C675]/50'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full border border-dashed flex items-center justify-center text-[10px] font-mono font-bold ${
                  activeItem.isViewOnce
                    ? 'border-[#081E15] text-[#081E15]'
                    : 'border-[#E6C675] text-[#E6C675]'
                }`}
              >
                1
              </span>
              <span>View-Once</span>
            </button>
          </div>

          {trimStatusText ? (
            <span className="text-[11px] font-semibold text-[#E6C675] truncate flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
              {trimStatusText}
            </span>
          ) : !isPhoto ? (
            <span className="text-[11px] text-[#8FB5A3] truncate">
              Video · Max 30s · Auto-deletes after 24h
              {activeItem.isViewOnce ? ' · View-Once (1)' : ''}
            </span>
          ) : activeItem.isViewOnce ? (
            <span className="text-[11px] text-[#8FB5A3] truncate">
              View-Once (1)
            </span>
          ) : null}
        </div>

        {/* Caption Bar + Send CTA */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendAll();
          }}
          className="max-w-3xl mx-auto flex items-center gap-2"
        >
          <input
            type="text"
            value={activeItem.caption}
            onChange={(e) => {
              const val = e.target.value;
              setItems((prev) =>
                prev.map((it, idx) =>
                  idx === activeIndex ? { ...it, caption: val } : it
                )
              );
            }}
            placeholder="Add a caption..."
            disabled={sending}
            className="flex-1 min-w-0 h-12 px-4 rounded-2xl bg-[#0E3224] border border-[#E6C675]/30 text-sm text-white placeholder-[#8FB5A3] focus:outline-none focus:border-[#E6C675] disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={sending}
            aria-label={
              items.length > 1
                ? `Send ${items.length} media items`
                : 'Send media'
            }
            className="h-12 px-5 rounded-2xl bg-gradient-to-br from-[#F0D488] via-[#E6C675] to-[#15803D] text-[#081E15] font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.97] transition-all disabled:opacity-60 shrink-0"
          >
            {sending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                <Send className="w-4 h-4" />
                {items.length > 1 && (
                  <span className="font-mono tabular-nums text-xs">
                    {items.length}
                  </span>
                )}
              </>
            )}
          </button>
        </form>
      </footer>
    </div>
  );
};
