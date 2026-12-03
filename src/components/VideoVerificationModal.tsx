import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  Video,
  X,
  AlertCircle,
} from 'lucide-react';
import { AppHeader } from './AppHeader';
import { supabase } from '../lib/supabase';

interface VideoVerificationModalProps {
  isOpen: boolean;
  userId: string;
  requestId?: string | null;
  targetName?: string;
  customTitle?: string;
  customSubtitle?: string;
  onClose: () => void;
  onOpenSafetyShield: () => void;
  onSubmitted: (videoUrl: string, expiresAt: string) => Promise<void> | void;
}

const RECORD_DURATION_SECONDS = 5;

export const VideoVerificationModal: React.FC<VideoVerificationModalProps> = ({
  isOpen,
  userId,
  requestId = null,
  targetName,
  customTitle,
  customSubtitle,
  onClose,
  onOpenSafetyShield,
  onSubmitted,
}) => {
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const playbackRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const cameraAttemptRef = useRef<number>(0);
  const isOpenRef = useRef<boolean>(isOpen);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  const [phase, setPhase] = useState<
    'initializing' | 'ready' | 'recording' | 'preview' | 'uploading' | 'error'
  >('initializing');
  const [secondsLeft, setSecondsLeft] = useState<number>(RECORD_DURATION_SECONDS);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopCameraStream = () => {
    cameraAttemptRef.current += 1;
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors during cleanup
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const initFrontCamera = async () => {
    stopCameraStream();
    const attemptId = cameraAttemptRef.current;
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }
    setRecordedBlob(null);
    setSecondsLeft(RECORD_DURATION_SECONDS);
    setErrorMessage(null);
    setPhase('initializing');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMessage(
        'Live front-camera access is not supported in this browser. Gallery uploads are disabled for family safety.'
      );
      setPhase('error');
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } },
          audio: true,
        });
      } catch {
        // Fallback to video-only if microphone permission is declined
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        });
      }

      if (!isOpenRef.current || attemptId !== cameraAttemptRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        await videoPreviewRef.current.play().catch(() => {});
      }
      setPhase('ready');
    } catch (err) {
      if (!isOpenRef.current || attemptId !== cameraAttemptRef.current) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Camera permission was denied.';
      setErrorMessage(
        `Front camera access is required for live 5-second verification (${message}). Please allow camera access and try again.`
      );
      setPhase('error');
    }
  };

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      initFrontCamera();
    } else {
      stopCameraStream();
    }
    return () => {
      isOpenRef.current = false;
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (phase === 'ready' && videoPreviewRef.current && streamRef.current) {
      videoPreviewRef.current.srcObject = streamRef.current;
      videoPreviewRef.current.play().catch(() => {});
    }
  }, [phase]);

  const startRecording = () => {
    if (!streamRef.current) return;
    chunksRef.current = [];
    setSecondsLeft(RECORD_DURATION_SECONDS);

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    const supportedMime = mimeCandidates.find((m) =>
      MediaRecorder.isTypeSupported(m)
    );

    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: 320_000,
      audioBitsPerSecond: 32_000,
      ...(supportedMime ? { mimeType: supportedMime } : {}),
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(streamRef.current, recorderOptions);
    } catch {
      recorder = supportedMime
        ? new MediaRecorder(streamRef.current, { mimeType: supportedMime })
        : new MediaRecorder(streamRef.current);
    }

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunksRef.current.push(e.data);
      }
    };

    recorder.onstop = () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const finalBlob = new Blob(chunksRef.current, {
        type: recorder.mimeType || 'video/webm',
      });
      const url = URL.createObjectURL(finalBlob);
      setRecordedBlob(finalBlob);
      setRecordedUrl(url);
      setPhase('preview');
    };

    recorderRef.current = recorder;
    recorder.start(200);
    setPhase('recording');

    const startedAt = Date.now();
    timerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const remaining = Math.max(0, RECORD_DURATION_SECONDS - elapsed);
      setSecondsLeft(remaining);

      if (Date.now() - startedAt >= RECORD_DURATION_SECONDS * 1000) {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }
    }, 150);
  };

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  const handleUploadAndSubmit = async () => {
    if (!recordedBlob) return;
    setPhase('uploading');
    setErrorMessage(null);

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm';
    const fileName = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_verify.${ext}`;
    const filePath = `${userId}/${fileName}`;

    let finalVideoUrl = '';

    try {
      // 1. Primary bucket: verification-videos (prefer 24h signed URL so playback works regardless of bucket SELECT policy)
      const { error: uploadError } = await supabase.storage
        .from('verification-videos')
        .upload(filePath, recordedBlob, {
          contentType: recordedBlob.type || 'video/webm',
          upsert: true,
        });

      if (!uploadError) {
        const { data: signed } = await supabase.storage
          .from('verification-videos')
          .createSignedUrl(filePath, 24 * 60 * 60);
        if (signed?.signedUrl) {
          finalVideoUrl = signed.signedUrl;
        } else {
          const { data: pub } = supabase.storage
            .from('verification-videos')
            .getPublicUrl(filePath);
          finalVideoUrl = pub.publicUrl;
        }
      } else {
        // 2. Fallback bucket: chat-media (publicly readable by default)
        const chatMediaPath = `${userId}/verification-24h-${fileName}`;
        const { error: fallbackUploadErr } = await supabase.storage
          .from('chat-media')
          .upload(chatMediaPath, recordedBlob, {
            contentType: recordedBlob.type || 'video/webm',
            upsert: true,
          });

        if (!fallbackUploadErr) {
          const { data: pub } = supabase.storage
            .from('chat-media')
            .getPublicUrl(chatMediaPath);
          finalVideoUrl = pub.publicUrl;
        } else {
          // 3. Last-resort inline fallback when storage buckets aren't provisioned yet
          finalVideoUrl = await blobToDataUrl(recordedBlob);
        }
      }

      // Insert record into verification_videos table if provisioned (non-fatal if table hasn't been migrated yet)
      const { error: tableInsertErr } = await supabase
        .from('verification_videos')
        .insert({
          user_id: userId,
          request_id: requestId,
          video_url: finalVideoUrl,
          expires_at: expiresAt,
          status: 'pending_review',
        });

      if (tableInsertErr) {
        console.warn(
          'verification_videos table insert note:',
          tableInsertErr.message
        );
      }

      await onSubmitted(finalVideoUrl, expiresAt);
      stopCameraStream();
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to send verification video.';
      setErrorMessage(msg);
      setPhase('preview');
    }
  };

  if (!isOpen) return null;

  const progressPct =
    ((RECORD_DURATION_SECONDS - secondsLeft) / RECORD_DURATION_SECONDS) * 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="5-Second Live Video Verification"
      className="fixed inset-0 z-50 bg-[#FAFBF9] flex flex-col overflow-y-auto"
    >
      {/* Persistent Top Bar on Verification Screen */}
      <AppHeader
        showBack
        onBack={() => {
          stopCameraStream();
          onClose();
        }}
        onOpenSafetyShield={onOpenSafetyShield}
      />

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-serif text-xl sm:text-2xl font-semibold text-[#0F2419]">
              {customTitle || 'Live 5-Second Identity Check'}
            </h1>
            <p className="text-sm text-[#4A6355] mt-1">
              {customSubtitle ||
                (targetName
                  ? `Record a quick live selfie video so ${targetName} can verify it is really you.`
                  : 'Record a quick live front-camera video to verify your identity with the Saddam Family.')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            aria-label="Close verification"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E2EBE4] bg-white text-[#4A6355] hover:text-[#0F2419]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Strict Live-Only & 24-Hour Auto-Delete Privacy Notice */}
        <div className="rounded-2xl border border-[#15803D]/20 bg-[#F2F6F3] p-3.5 flex items-start gap-3">
          <Clock className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm text-[#14532D] leading-relaxed">
            <span className="font-semibold">
              Live Front Camera Only · 24-Hour Auto-Delete:
            </span>{' '}
            Gallery uploads are disabled. Once reviewed, this 5-second clip
            automatically self-destructs and deletes after 24 hours so family
            storage stays private.
          </div>
        </div>

        {/* Camera / Playback Viewport */}
        <div className="relative w-full aspect-[3/4] max-h-[460px] mx-auto rounded-3xl overflow-hidden bg-[#0F2419] border border-[#E2EBE4] shadow-sm flex items-center justify-center">
          {phase === 'initializing' && (
            <div className="text-center text-white/85 px-6 flex flex-col items-center gap-3">
              <Camera className="w-9 h-9 text-[#86EFAC]" />
              <p className="text-sm font-medium">
                Opening front camera for live verification...
              </p>
            </div>
          )}

          {phase === 'error' && (
            <div className="text-center text-white px-6 flex flex-col items-center gap-3 max-w-sm">
              <AlertCircle className="w-10 h-10 text-red-300" />
              <p className="text-sm leading-relaxed text-white/90">
                {errorMessage}
              </p>
              <button
                type="button"
                onClick={initFrontCamera}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#15803D] text-white text-sm font-medium hover:bg-[#166534] transition-colors flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                Retry Front Camera
              </button>
            </div>
          )}

          {(phase === 'ready' || phase === 'recording') && (
            <>
              <video
                ref={videoPreviewRef}
                autoPlay
                playsInline
                muted
                disablePictureInPicture
                onContextMenu={(e) => e.preventDefault()}
                className="w-full h-full object-cover scale-x-[-1] select-none"
              />
              {/* Scrim & Countdown HUD */}
              <div className="absolute inset-x-0 top-0 p-4 bg-gradient-to-b from-black/60 to-transparent flex items-center justify-between text-white">
                <div className="flex items-center gap-2 text-xs font-mono font-semibold">
                  {phase === 'recording' ? (
                    <>
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                      <span>REC LIVE</span>
                    </>
                  ) : (
                    <>
                      <Video className="w-4 h-4 text-[#86EFAC]" />
                      <span>FRONT CAMERA READY</span>
                    </>
                  )}
                </div>

                <div className="font-mono tabular-nums text-lg font-bold px-3 py-1 rounded-lg bg-black/55 border border-white/20">
                  0:0{secondsLeft}
                </div>
              </div>

              {phase === 'recording' && (
                <div className="absolute inset-x-4 bottom-4">
                  <div className="h-2 w-full rounded-full bg-white/25 overflow-hidden">
                    <div
                      className="h-full bg-[#22C55E] transition-all duration-150"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="text-center text-white text-xs font-medium mt-2 drop-shadow">
                    Say &ldquo;Assalamu Alaikum&rdquo; clearly into the camera...
                  </p>
                </div>
              )}
            </>
          )}

          {(phase === 'preview' || phase === 'uploading') && recordedUrl && (
            <>
              <video
                ref={playbackRef}
                src={recordedUrl}
                controls
                controlsList="nodownload noplaybackrate"
                disablePictureInPicture
                onContextMenu={(e) => e.preventDefault()}
                playsInline
                autoPlay
                loop
                className="w-full h-full object-cover scale-x-[-1] select-none"
              />
              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/65 text-white text-xs font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#86EFAC]" />
                5s Live Clip Recorded
              </div>
            </>
          )}
        </div>

        {errorMessage && phase !== 'error' && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
            {errorMessage}
          </p>
        )}

        {/* Thumb-zone Action Controls */}
        <div className="pt-1 pb-4 flex flex-col sm:flex-row gap-3">
          {phase === 'ready' && (
            <button
              type="button"
              onClick={startRecording}
              className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-all"
            >
              <Video className="w-5 h-5" />
              Start 5-Second Live Recording
            </button>
          )}

          {phase === 'recording' && (
            <div className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#14532D] text-white font-semibold text-sm flex items-center justify-center gap-2 tabular-nums">
              <ShieldCheck className="w-5 h-5 text-[#86EFAC]" />
              Recording Live Verification... ({secondsLeft}s remaining)
            </div>
          )}

          {(phase === 'preview' || phase === 'uploading') && (
            <>
              <button
                type="button"
                disabled={phase === 'uploading'}
                onClick={initFrontCamera}
                className="sm:w-1/3 min-h-[48px] px-5 py-3 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] font-medium text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <RefreshCw className="w-4 h-4" />
                Retake
              </button>
              <button
                type="button"
                disabled={phase === 'uploading'}
                onClick={handleUploadAndSubmit}
                className="sm:w-2/3 min-h-[48px] px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
              >
                <ShieldCheck className="w-5 h-5" />
                {phase === 'uploading'
                  ? 'Sending Securely...'
                  : 'Send 5s Verification Video'}
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
