import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw, VideoOff } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface VerificationVideoPlayerProps {
  src: string;
  className?: string;
}

function parseSupabaseStorageUrl(
  rawUrl: string
): { bucket: string; path: string } | null {
  try {
    const parsed = new URL(rawUrl);
    const match =
      /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/.exec(
        parsed.pathname
      );
    if (!match) return null;
    return {
      bucket: decodeURIComponent(match[1]),
      path: decodeURIComponent(match[2]),
    };
  } catch {
    return null;
  }
}

export const VerificationVideoPlayer: React.FC<VerificationVideoPlayerProps> = ({
  src,
  className = 'w-full max-h-60 rounded-xl bg-black object-cover',
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);
  const [resolving, setResolving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    let createdBlobUrl: string | null = null;

    setLoadFailed(false);

    const resolvePlayableSource = async () => {
      if (!src) {
        setResolvedSrc('');
        return;
      }

      // If this is a non-signed /object/public/verification-videos/ URL, proactively resolve a signed URL or blob
      const storageInfo = parseSupabaseStorageUrl(src);
      const needsSignedResolution =
        storageInfo !== null &&
        storageInfo.bucket === 'verification-videos' &&
        !src.includes('/object/sign/');

      if (!needsSignedResolution) {
        setResolvedSrc(src);
        return;
      }

      setResolving(true);
      try {
        const { data: signedData } = await supabase.storage
          .from(storageInfo.bucket)
          .createSignedUrl(storageInfo.path, 3600);

        if (active && signedData?.signedUrl) {
          setResolvedSrc(signedData.signedUrl);
          setResolving(false);
          return;
        }

        const { data: downloaded } = await supabase.storage
          .from(storageInfo.bucket)
          .download(storageInfo.path);

        if (active && downloaded) {
          createdBlobUrl = URL.createObjectURL(downloaded);
          setResolvedSrc(createdBlobUrl);
          setResolving(false);
          return;
        }
      } catch {
        // Fallback to raw src if resolution throws
      }

      if (active) {
        setResolvedSrc(src);
        setResolving(false);
      }
    };

    void resolvePlayableSource();

    return () => {
      active = false;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [src, retryCount]);

  const handleVideoError = async () => {
    const storageInfo = parseSupabaseStorageUrl(src);
    if (storageInfo && !resolvedSrc.startsWith('blob:')) {
      setResolving(true);
      try {
        const { data: downloaded } = await supabase.storage
          .from(storageInfo.bucket)
          .download(storageInfo.path);
        if (downloaded) {
          const blobUrl = URL.createObjectURL(downloaded);
          setResolvedSrc(blobUrl);
          setLoadFailed(false);
          setResolving(false);
          return;
        }
      } catch {
        // fall through
      }
      setResolving(false);
    }
    setLoadFailed(true);
  };

  if (resolving) {
    return (
      <div className="w-full h-44 rounded-xl bg-[#0F2419] text-white/85 flex flex-col items-center justify-center gap-2 text-xs">
        <Loader2 className="w-5 h-5 animate-spin text-[#86EFAC]" />
        <span>Loading 5s verification clip...</span>
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="w-full py-6 px-4 rounded-xl bg-[#0F2419] text-white/85 flex flex-col items-center justify-center gap-2.5 text-center">
        <VideoOff className="w-5 h-5 text-amber-300" />
        <p className="text-xs leading-relaxed max-w-xs">
          Unable to load 5s verification clip. It may have expired or is still syncing.
        </p>
        <button
          type="button"
          onClick={() => setRetryCount((c) => c + 1)}
          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry Video
        </button>
      </div>
    );
  }

  return (
    <video
      src={resolvedSrc}
      controls
      controlsList="nodownload noplaybackrate"
      disablePictureInPicture
      onContextMenu={(e) => e.preventDefault()}
      playsInline
      preload="metadata"
      onError={() => void handleVideoError()}
      className={`${className} select-none`}
    />
  );
};
