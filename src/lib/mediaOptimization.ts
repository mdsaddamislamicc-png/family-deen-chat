import { saveAndNotifyDownload } from './unifiedDownload';

export interface CompressedImageResult {
  blob: Blob;
  dataUrl: string;
  mimeType: 'image/webp' | 'image/jpeg';
  extension: 'webp' | 'jpg';
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
  moderationThumbnailDataUrl?: string;
}

export interface CompressImageOptions {
  maxDimension?: number;
  targetMaxBytes?: number;
  minQuality?: number;
  squareCrop?: boolean;
  includeModerationThumbnail?: boolean;
  strictMaxBytes?: boolean;
}

let cachedWebpSupport: boolean | null = null;

function supportsWebpEncoding(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    cachedWebpSupport = canvas
      .toDataURL('image/webp')
      .startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if ((img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
        resolve(img);
      } else {
        reject(new Error('Image has empty dimensions.'));
      }
    };
    img.onerror = () => {
      reject(new Error('Invalid or unsupported image file.'));
    };
    img.src = src;
  });
}

async function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await loadImageFromSrc(objectUrl);
  } catch {
    // Fallback for mobile WebViews/cameras where blob object URL decoding fails
    const dataUrl = await blobToDataUrl(file);
    return loadImageFromSrc(dataUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function computeModerationThumbnailDimension(
  width: number,
  height: number,
  baseDimension = 640
): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const aspect = Math.max(safeW / safeH, safeH / safeW);
  // Mobile browser screenshots are typically tall (~9:19.5 = 2.16x); give them extra
  // long-edge pixels so URL bars, site headers, and video titles stay sharp for OCR/Vision.
  return aspect >= 1.55 ? Math.max(baseDimension, 896) : baseDimension;
}

export async function createLocalModerationThumbnail(
  fileOrBlob: Blob,
  maxDimension = 640,
  quality = 0.76
): Promise<string | undefined> {
  if (typeof document === 'undefined' || !(fileOrBlob instanceof Blob)) {
    return undefined;
  }
  try {
    const img = await loadImageElement(fileOrBlob);
    const adaptiveDim = computeModerationThumbnailDimension(
      img.naturalWidth || img.width || 1,
      img.naturalHeight || img.height || 1,
      maxDimension
    );
    const canvas = renderToCanvas(img, adaptiveDim, false);
    const jpegDataUrl = canvas.toDataURL('image/jpeg', quality);
    return jpegDataUrl.startsWith('data:image/jpeg;base64,')
      ? jpegDataUrl
      : undefined;
  } catch {
    return undefined;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not convert image preview.'));
    reader.readAsDataURL(blob);
  });
}

function renderToCanvas(
  img: HTMLImageElement,
  maxDimension: number,
  squareCrop: boolean
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const srcWidth = Math.max(1, img.naturalWidth || img.width || 1);
  const srcHeight = Math.max(1, img.naturalHeight || img.height || 1);

  if (squareCrop) {
    const minSide = Math.min(srcWidth, srcHeight);
    const sx = Math.max(0, (srcWidth - minSide) / 2);
    const sy = Math.max(0, (srcHeight - minSide) / 2);
    const targetSide = Math.min(maxDimension, minSide);
    canvas.width = Math.max(1, Math.round(targetSide));
    canvas.height = Math.max(1, Math.round(targetSide));
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        img,
        sx,
        sy,
        minSide,
        minSide,
        0,
        0,
        canvas.width,
        canvas.height
      );
    }
    return canvas;
  }

  const longestSide = Math.max(srcWidth, srcHeight);
  const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;
  canvas.width = Math.max(1, Math.round(srcWidth * scale));
  canvas.height = Math.max(1, Math.round(srcHeight * scale));
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/**
 * Resizes image to <= maxDimension (default 1080px) and compresses to WebP (with JPEG fallback),
 * targeting <= targetMaxBytes (default ~165KB inside the 120KB-180KB band) while staying crisp on mobile.
 */
export async function compressImageForUpload(
  file: File,
  options: CompressImageOptions = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1080;
  const targetMaxBytes = options.targetMaxBytes ?? 165 * 1024;
  const minQuality = options.minQuality ?? 0.5;
  const squareCrop = options.squareCrop ?? false;

  const img = await loadImageElement(file);
  const moderationThumbnailDataUrl = options.includeModerationThumbnail
    ? (() => {
        try {
          const adaptiveDim = computeModerationThumbnailDimension(
            img.naturalWidth || img.width || 1,
            img.naturalHeight || img.height || 1,
            640
          );
          const thumbCanvas = renderToCanvas(img, adaptiveDim, false);
          const thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.76);
          return thumbUrl.startsWith('data:image/jpeg;base64,')
            ? thumbUrl
            : undefined;
        } catch {
          return undefined;
        }
      })()
    : undefined;

  const preferWebp = supportsWebpEncoding();
  const mimeType: 'image/webp' | 'image/jpeg' = preferWebp
    ? 'image/webp'
    : 'image/jpeg';
  const extension: 'webp' | 'jpg' = preferWebp ? 'webp' : 'jpg';

  const strictMaxBytes = options.strictMaxBytes ?? false;
  const rawDimensionSteps =
    maxDimension <= 320
      ? [
          maxDimension,
          Math.max(96, Math.round(maxDimension * 0.85)),
          Math.max(96, Math.round(maxDimension * 0.7)),
          Math.max(96, Math.round(maxDimension * 0.55)),
          96,
        ]
      : [
          maxDimension,
          Math.min(maxDimension, 900),
          Math.min(maxDimension, 720),
        ];
  const dimensionSteps = Array.from(
    new Set(rawDimensionSteps.map((d) => Math.max(64, Math.min(maxDimension, d))))
  ).sort((a, b) => b - a);

  const baseQualities =
    minQuality < 0.5
      ? [0.84, 0.76, 0.68, 0.6, 0.52, 0.44, minQuality]
      : [0.84, 0.76, 0.68, 0.6, minQuality];
  const qualitySteps = Array.from(
    new Set(baseQualities.map((q) => Math.max(minQuality, Math.min(0.92, q))))
  ).sort((a, b) => b - a);

  let bestBlob: Blob | null = null;
  let bestCanvas = renderToCanvas(img, maxDimension, squareCrop);

  for (const dim of dimensionSteps) {
    const canvas =
      dim === maxDimension
        ? bestCanvas
        : renderToCanvas(img, dim, squareCrop);

    for (const q of qualitySteps) {
      const candidate = await canvasToBlob(canvas, mimeType, q);
      if (!candidate) continue;

      if (!bestBlob || candidate.size < bestBlob.size) {
        bestBlob = candidate;
        bestCanvas = canvas;
      }

      if (candidate.size <= targetMaxBytes) {
        const dataUrl = await blobToDataUrl(candidate);
        return {
          blob: candidate,
          dataUrl,
          mimeType,
          extension,
          width: canvas.width,
          height: canvas.height,
          originalBytes: file.size,
          compressedBytes: candidate.size,
          moderationThumbnailDataUrl,
        };
      }
    }
  }

  // When strictMaxBytes is enforced (e.g. <= 80 KB profile avatars), run aggressive
  // WebP + JPEG quality and dimension step-downs so raw oversized blobs never slip through.
  if (strictMaxBytes) {
    const strictMimes: Array<'image/webp' | 'image/jpeg'> = preferWebp
      ? ['image/webp', 'image/jpeg']
      : ['image/jpeg'];
    const strictDims = Array.from(
      new Set(
        [maxDimension, 192, 160, 128, 96, 64]
          .filter((d) => d <= maxDimension)
          .map((d) => Math.max(64, d))
      )
    ).sort((a, b) => b - a);
    const strictQualities = [0.42, 0.34, 0.26, 0.2, 0.14];

    for (const dim of strictDims) {
      const canvas = renderToCanvas(img, dim, squareCrop);
      for (const candidateMime of strictMimes) {
        for (const q of strictQualities) {
          const candidate = await canvasToBlob(canvas, candidateMime, q);
          if (!candidate) continue;
          if (!bestBlob || candidate.size < bestBlob.size) {
            bestBlob = candidate;
            bestCanvas = canvas;
          }
          if (candidate.size <= targetMaxBytes) {
            const actualMime: 'image/webp' | 'image/jpeg' =
              candidate.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
            const actualExt: 'webp' | 'jpg' =
              actualMime === 'image/webp' ? 'webp' : 'jpg';
            const dataUrl = await blobToDataUrl(candidate);
            return {
              blob: candidate,
              dataUrl,
              mimeType: actualMime,
              extension: actualExt,
              width: canvas.width,
              height: canvas.height,
              originalBytes: file.size,
              compressedBytes: candidate.size,
              moderationThumbnailDataUrl,
            };
          }
        }
      }
    }

    if (!bestBlob || bestBlob.size > targetMaxBytes) {
      throw new Error(
        `Could not compress image under ${Math.round(targetMaxBytes / 1024)} KB. Please choose a different photo.`
      );
    }
  }

  // Final fallback for non-strict uploads if encoding remained slightly above target
  const finalBlob =
    bestBlob ||
    (await canvasToBlob(bestCanvas, 'image/jpeg', 0.72)) ||
    file;
  const finalMime: 'image/webp' | 'image/jpeg' =
    finalBlob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const finalExt: 'webp' | 'jpg' = finalMime === 'image/webp' ? 'webp' : 'jpg';
  const dataUrl = await blobToDataUrl(finalBlob);

  return {
    blob: finalBlob,
    dataUrl,
    mimeType: finalMime,
    extension: finalExt,
    width: bestCanvas.width,
    height: bestCanvas.height,
    originalBytes: file.size,
    compressedBytes: finalBlob.size,
    moderationThumbnailDataUrl,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function triggerBrowserFileDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCrescentMoonIcon(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  size: number,
  color: string
): void {
  const offscreenSize = Math.max(24, Math.ceil(size * 2));
  const iconCanvas = document.createElement('canvas');
  iconCanvas.width = offscreenSize;
  iconCanvas.height = offscreenSize;
  const ictx = iconCanvas.getContext('2d');
  if (!ictx) return;

  const r = offscreenSize * 0.42;
  const cx = offscreenSize / 2;
  const cy = offscreenSize / 2;

  ictx.fillStyle = color;
  ictx.beginPath();
  ictx.arc(cx, cy, r, 0, Math.PI * 2);
  ictx.fill();

  ictx.globalCompositeOperation = 'destination-out';
  ictx.beginPath();
  ictx.arc(cx + r * 0.42, cy - r * 0.16, r * 0.84, 0, Math.PI * 2);
  ictx.fill();

  ctx.drawImage(iconCanvas, centerX - size / 2, centerY - size / 2, size, size);
}

async function loadCorsSafeImage(imageUrl: string): Promise<HTMLImageElement> {
  // Fetch as a Blob first so the resulting object URL never taints the offscreen canvas
  try {
    const resp = await fetch(imageUrl, { mode: 'cors' });
    if (resp.ok) {
      const blob = await resp.blob();
      return await loadImageElement(blob);
    }
  } catch {
    // Fall through to anonymous crossOrigin <img> load
  }

  return await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    if (!imageUrl.startsWith('data:') && !imageUrl.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if ((img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
        resolve(img);
      } else {
        reject(new Error('Image has empty dimensions.'));
      }
    };
    img.onerror = () => reject(new Error('Failed to load image for watermarking.'));
    img.src = imageUrl;
  });
}

/**
 * Renders a photo with a subtle bottom-right "Family Deen Chat" corner watermark
 * onto an offscreen HTML5 <canvas> and returns a watermarked JPEG Blob (0.92 quality).
 * Throws if the image cannot be safely loaded or canvas export is blocked (e.g. CORS taint),
 * ensuring raw unwatermarked bytes are never returned or saved locally.
 */
export async function renderWatermarkedImageBlob(
  imageUrl: string
): Promise<Blob> {
  const img = await loadCorsSafeImage(imageUrl);
  const width = Math.max(1, img.naturalWidth || img.width || 1);
  const height = Math.max(1, img.naturalHeight || img.height || 1);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const labelText = 'Family Deen Chat';
  const margin = Math.max(10, Math.min(22, Math.round(width * 0.013)));
  const maxPillWidth = Math.max(88, Math.min(width - margin * 2, width * 0.2));
  const minPillWidth = Math.min(maxPillWidth, width * 0.16);

  const computePillMetrics = (fontSize: number) => {
    const safeFontSize = Math.max(8, fontSize);
    ctx.font = `600 ${safeFontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    const textWidth = ctx.measureText(labelText).width;
    const iconSize = Math.max(8, Math.round(safeFontSize * 1.05));
    const gap = Math.max(4, Math.round(safeFontSize * 0.42));
    const padX = Math.max(6, Math.round(safeFontSize * 0.72));
    const padY = Math.max(4, Math.round(safeFontSize * 0.42));
    const pillWidth = Math.round(padX * 2 + iconSize + gap + textWidth);
    const pillHeight = Math.round(safeFontSize + padY * 2);
    return {
      fontSize: safeFontSize,
      iconSize,
      gap,
      padX,
      pillWidth,
      pillHeight,
    };
  };

  let metrics = computePillMetrics(Math.max(10, Math.round(width * 0.0155)));
  if (metrics.pillWidth > maxPillWidth && metrics.pillWidth > 0) {
    const ratio = maxPillWidth / metrics.pillWidth;
    metrics = computePillMetrics(Math.max(8, Math.floor(metrics.fontSize * ratio)));
  } else if (
    metrics.pillWidth < minPillWidth &&
    width >= 480 &&
    metrics.pillWidth > 0
  ) {
    const ratio = minPillWidth / metrics.pillWidth;
    metrics = computePillMetrics(Math.round(metrics.fontSize * ratio));
    if (metrics.pillWidth > maxPillWidth) {
      metrics = computePillMetrics(Math.max(8, metrics.fontSize - 1));
    }
  }

  const pillX = Math.max(margin, width - margin - metrics.pillWidth);
  const pillY = Math.max(margin, height - margin - metrics.pillHeight);
  const pillRadius = Math.round(metrics.pillHeight / 2);

  ctx.save();
  drawRoundedRectPath(
    ctx,
    pillX,
    pillY,
    metrics.pillWidth,
    metrics.pillHeight,
    pillRadius
  );
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.fill();

  const textColor = 'rgba(255, 255, 255, 0.78)';
  const iconCenterX = pillX + metrics.padX + metrics.iconSize / 2;
  const centerY = pillY + metrics.pillHeight / 2;
  drawCrescentMoonIcon(ctx, iconCenterX, centerY, metrics.iconSize, textColor);

  ctx.font = `600 ${metrics.fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const textX = pillX + metrics.padX + metrics.iconSize + metrics.gap;
  ctx.fillText(labelText, textX, centerY + 0.5);
  ctx.restore();

  const exportedBlob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
  if (exportedBlob && exportedBlob.size > 0) {
    return exportedBlob;
  }

  const fallbackDataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const commaIdx = fallbackDataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Failed to export watermarked JPEG.');
  }
  const binary = atob(fallbackDataUrl.slice(commaIdx + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/jpeg' });
}

/**
 * Downloads a photo with a subtle bottom-right "Family Deen Chat" corner watermark
 * using an offscreen HTML5 <canvas> exported to JPEG (0.92 quality).
 * Falls back cleanly to a direct browser download if CORS blocks canvas export.
 */
export async function downloadImageWithBrandWatermark(
  imageUrl: string,
  filename: string
): Promise<boolean> {
  const safeBaseName = (filename || 'family-deen-photo.jpg')
    .replace(/\.(png|webp|jpeg|jpg|gif)$/i, '');
  const jpegFileName = `${safeBaseName}.jpg`;

  try {
    const exportedBlob = await renderWatermarkedImageBlob(imageUrl);
    const saved = await saveAndNotifyDownload({
      blob: exportedBlob,
      fileName: jpegFileName,
      mimeType: 'image/jpeg',
      category: 'photo',
    });
    if (!saved.ok) {
      throw new Error(saved.error || 'Could not save photo.');
    }
    return true;
  } catch {
    // Fallback to direct download if CORS blocks canvas export on external URLs
    try {
      const resp = await fetch(imageUrl);
      if (resp.ok) {
        const rawBlob = await resp.blob();
        const saved = await saveAndNotifyDownload({
          blob: rawBlob,
          fileName: filename || jpegFileName,
          mimeType: rawBlob.type || 'image/jpeg',
          category: 'photo',
        });
        if (saved.ok) return true;
        throw new Error(saved.error || 'Could not save photo.');
      }
    } catch (fallbackErr) {
      if (fallbackErr instanceof Error && fallbackErr.message) {
        // Re-try browser anchor fallback below only when not blocked
      }
    }
    triggerBrowserFileDownload(imageUrl, filename || jpegFileName);
    return false;
  }
}

export interface CompressedVideo10sResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
  durationSeconds: number;
  originalBytes: number;
  compressedBytes: number;
}

function pickBroadcastVideoMimeType(): string {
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

/**
 * Strictly caps any picked or recorded video to <= 10 seconds and compresses to 720p (~900 kbps)
 * for fast broadcast delivery and minimal storage usage.
 */
export async function trimAndCompressVideoTo10s(
  fileOrBlob: File | Blob,
  onProgress?: (pct: number) => void
): Promise<CompressedVideo10sResult> {
  if (!fileOrBlob || fileOrBlob.size <= 0) {
    throw new Error('Selected video is empty.');
  }

  const MAX_SECONDS = 10;
  const objectUrl = URL.createObjectURL(fileOrBlob);
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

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
        reject(new Error('Could not read the selected video file.'));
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

    const rawDuration =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : MAX_SECONDS;
    const targetDuration = Math.max(0.5, Math.min(MAX_SECONDS, rawDuration));

    const lowerType = (fileOrBlob.type || '').toLowerCase();
    const isAlreadyCompact10s =
      rawDuration <= 10.1 &&
      fileOrBlob.size <= 3.5 * 1024 * 1024 &&
      (lowerType.includes('mp4') || lowerType.includes('webm'));

    if (isAlreadyCompact10s) {
      onProgress?.(100);
      return {
        blob: fileOrBlob,
        mimeType: lowerType.includes('webm') ? 'video/webm' : 'video/mp4',
        extension: lowerType.includes('webm') ? 'webm' : 'mp4',
        durationSeconds: Math.round(rawDuration * 10) / 10,
        originalBytes: fileOrBlob.size,
        compressedBytes: fileOrBlob.size,
      };
    }

    const tempCanvas = document.createElement('canvas');
    const canCapture =
      typeof MediaRecorder !== 'undefined' &&
      typeof tempCanvas.captureStream === 'function';

    if (!canCapture) {
      if (rawDuration <= 10.2 && fileOrBlob.size <= 20 * 1024 * 1024) {
        onProgress?.(100);
        return {
          blob: fileOrBlob,
          mimeType: lowerType.includes('webm') ? 'video/webm' : 'video/mp4',
          extension: lowerType.includes('webm') ? 'webm' : 'mp4',
          durationSeconds: Math.round(rawDuration * 10) / 10,
          originalBytes: fileOrBlob.size,
          compressedBytes: fileOrBlob.size,
        };
      }
      throw new Error(
        'This browser cannot auto-trim videos over 10s. Please pick a <=10s video or use Live 10s Camera.'
      );
    }

    if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('loadeddata', finish);
          resolve();
        };
        video.addEventListener('loadeddata', finish);
        window.setTimeout(finish, 900);
      });
    }

    const srcW = Math.max(2, video.videoWidth || 720);
    const srcH = Math.max(2, video.videoHeight || 720);
    const scale = Math.min(1, 720 / Math.max(srcW, srcH));
    const outW = Math.max(2, Math.round(srcW * scale) & ~1);
    const outH = Math.max(2, Math.round(srcH * scale) & ~1);

    tempCanvas.width = outW;
    tempCanvas.height = outH;
    const ctx = tempCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Video processor canvas unavailable.');
    }
    ctx.drawImage(video, 0, 0, outW, outH);

    combinedStream = new MediaStream();
    canvasStream = tempCanvas.captureStream(24);
    for (const track of canvasStream.getVideoTracks()) {
      combinedStream.addTrack(track);
    }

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
      video.muted = true;
    }

    const chosenMime = pickBroadcastVideoMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        ...(chosenMime ? { mimeType: chosenMime } : {}),
        videoBitsPerSecond: 900_000,
        audioBitsPerSecond: 48_000,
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
        reject(new Error('Failed while trimming video to 10 seconds.'));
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

    video.currentTime = 0;
    video.onended = stopRecording;
    onProgress?.(0);
    recorder.start(250);
    await video.play();

    const drawTick = () => {
      if (finalized) return;
      ctx.drawImage(video, 0, 0, outW, outH);
      const elapsed = Math.max(0, Math.min(targetDuration, video.currentTime));
      onProgress?.(Math.min(99, Math.round((elapsed / targetDuration) * 100)));
      if (video.currentTime >= targetDuration - 0.03 || video.ended) {
        stopRecording();
        return;
      }
      rafId = window.requestAnimationFrame(drawTick);
    };

    rafId = window.requestAnimationFrame(drawTick);
    safetyTimer = window.setTimeout(
      stopRecording,
      Math.ceil((targetDuration + 1.5) * 1000)
    );

    await stoppedPromise;
    onProgress?.(100);

    const resolvedMime = (
      recorder.mimeType ||
      chosenMime ||
      'video/webm'
    ).toLowerCase();
    const isMp4 = resolvedMime.includes('mp4');
    const outBlob = new Blob(chunks, {
      type: isMp4 ? 'video/mp4' : 'video/webm',
    });

    if (outBlob.size <= 0) {
      throw new Error('Could not encode trimmed 10-second video.');
    }

    return {
      blob: outBlob,
      mimeType: isMp4 ? 'video/mp4' : 'video/webm',
      extension: isMp4 ? 'mp4' : 'webm',
      durationSeconds: Math.round(targetDuration * 10) / 10,
      originalBytes: fileOrBlob.size,
      compressedBytes: outBlob.size,
    };
  } finally {
    window.clearTimeout(safetyTimer);
    window.cancelAnimationFrame(rafId);
    try {
      video.pause();
      video.src = '';
    } catch {
      // ignore
    }
    if (canvasStream) {
      canvasStream.getTracks().forEach((t) => t.stop());
    }
    if (combinedStream) {
      combinedStream.getTracks().forEach((t) => t.stop());
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => undefined);
    }
    URL.revokeObjectURL(objectUrl);
  }
}

