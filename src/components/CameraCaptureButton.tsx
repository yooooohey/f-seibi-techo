import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Check, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';

export interface CameraCaptureButtonProps {
  onCapture: (file: File) => void | Promise<void>;
  label?: string;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  iconClassName?: string;
  iconOnly?: boolean;
  fileNamePrefix?: string;
}

function isMobileOrTabletDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return true;
  if (
    navigator.maxTouchPoints > 1 &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  ) {
    return true;
  }
  return false;
}

function buildCapturedFileName(prefix: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${prefix}_${stamp}.jpg`;
}

interface CameraCaptureModalProps {
  isOpen: boolean;
  fileNamePrefix: string;
  onClose: () => void;
  onConfirm: (file: File) => void | Promise<void>;
  onFallbackFilePick: () => void;
}

const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  isOpen,
  fileNamePrefix,
  onClose,
  onConfirm,
  onFallbackFilePick,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [loading, setLoading] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [confirming, setConfirming] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearCaptured = useCallback(() => {
    setCapturedPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCapturedFile(null);
  }, []);

  const startCamera = useCallback(
    async (desiredFacing: 'environment' | 'user') => {
      stopStream();
      setLoading(true);
      setCameraError(null);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setCameraError('このブラウザではカメラを直接起動できません。');
        setLoading(false);
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: desiredFacing },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoInputs = devices.filter((d) => d.kind === 'videoinput');
            setHasMultipleCameras(videoInputs.length > 1);
          } catch {
            setHasMultipleCameras(false);
          }
        }
      } catch (err) {
        const message =
          err instanceof DOMException &&
          (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
            ? 'カメラの使用が許可されていません。ブラウザの設定でカメラを許可するか、ファイルから写真を選択してください。'
            : 'カメラを起動できませんでした。カメラが接続されているか確認するか、ファイルから写真を選択してください。';
        setCameraError(message);
      } finally {
        setLoading(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      clearCaptured();
      setCameraError(null);
      setConfirming(false);
      return;
    }
    if (!capturedFile) {
      void startCamera(facingMode);
    }
    return () => {
      stopStream();
    };
  }, [isOpen, facingMode, capturedFile, startCamera, stopStream, clearCaptured]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleShoot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const fileName = buildCapturedFileName(fileNamePrefix);
        const file = new File([blob], fileName, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });
        stopStream();
        const previewUrl = URL.createObjectURL(blob);
        setCapturedPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return previewUrl;
        });
        setCapturedFile(file);
      },
      'image/jpeg',
      0.92
    );
  };

  const handleRetake = () => {
    clearCaptured();
  };

  const handleConfirm = async () => {
    if (!capturedFile || confirming) return;
    setConfirming(true);
    try {
      await onConfirm(capturedFile);
      clearCaptured();
      onClose();
    } finally {
      setConfirming(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="写真を撮影"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="w-full max-w-lg bg-[#141517] text-[#ECEEF0] rounded-xl border border-[#2D3138] shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-[#262A31] bg-[#181A1E]">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-4 h-4 text-[#70A6CE] shrink-0" />
            <h2 className="text-sm font-bold truncate">写真を撮影</h2>
          </div>
          <div className="flex items-center gap-1.5">
            {hasMultipleCameras && !capturedFile && !cameraError && (
              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                title="カメラを切り替え"
                className="h-8 px-2.5 rounded-lg border border-[#323740] bg-[#24272C] hover:bg-[#2F343D] text-xs font-medium text-[#ECEEF0] inline-flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>切替</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="w-8 h-8 rounded-lg text-[#A6ACB5] hover:bg-[#24272C] hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewfinder / Preview */}
        <div className="relative bg-black flex items-center justify-center aspect-[4/3] w-full overflow-hidden">
          {capturedPreviewUrl ? (
            <img
              src={capturedPreviewUrl}
              alt="撮影した写真"
              className="w-full h-full object-contain"
            />
          ) : cameraError ? (
            <div className="p-6 text-center space-y-3 max-w-sm">
              <Camera className="w-9 h-9 text-[#7C818A] mx-auto" />
              <p className="text-xs leading-relaxed text-[#D0D4DC]">{cameraError}</p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFallbackFilePick();
                }}
                className="h-9 px-3.5 rounded-lg bg-[#2D5A7B] hover:bg-[#3A6D92] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>ファイルから選択</span>
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-contain"
              />
              {loading && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-[#D0D4DC]">
                  カメラを起動中...
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Controls */}
        <div className="shrink-0 px-4 py-3 border-t border-[#262A31] bg-[#181A1E] flex items-center justify-between gap-2">
          {capturedFile ? (
            <>
              <button
                type="button"
                disabled={confirming}
                onClick={handleRetake}
                className="h-9 px-3.5 rounded-lg border border-[#323740] bg-[#24272C] hover:bg-[#2F343D] text-xs font-medium text-[#ECEEF0] inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>撮り直す</span>
              </button>
              <button
                type="button"
                disabled={confirming}
                onClick={handleConfirm}
                className="h-9 px-4 rounded-lg bg-[#5B96C2] hover:bg-[#70A6CE] text-[#141517] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                <Check className="w-4 h-4" />
                <span>{confirming ? '保存中...' : 'この写真を使う'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-3.5 rounded-lg border border-[#323740] bg-[#24272C] hover:bg-[#2F343D] text-xs font-medium text-[#ECEEF0] transition-colors"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={loading || Boolean(cameraError)}
                onClick={handleShoot}
                className="h-9 px-5 rounded-lg bg-[#5B96C2] hover:bg-[#70A6CE] text-[#141517] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>撮影する</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export const CameraCaptureButton: React.FC<CameraCaptureButtonProps> = ({
  onCapture,
  label = '写真を撮影',
  title,
  ariaLabel,
  disabled = false,
  className = 'h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50',
  iconClassName = 'w-3.5 h-3.5',
  iconOnly = false,
  fileNamePrefix = 'photo',
}) => {
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (disabled) return;
    if (
      isMobileOrTabletDevice() ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      nativeCameraInputRef.current?.click();
    } else {
      setIsModalOpen(true);
    }
  };

  const handleNativeChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onCapture(file);
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={handleClick}
        title={title || label}
        aria-label={ariaLabel || label}
        className={className}
      >
        <Camera className={iconClassName} />
        {!iconOnly && <span>{label}</span>}
      </button>
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleNativeChange}
        className="hidden"
      />
      <CameraCaptureModal
        isOpen={isModalOpen}
        fileNamePrefix={fileNamePrefix}
        onClose={() => setIsModalOpen(false)}
        onConfirm={onCapture}
        onFallbackFilePick={() => nativeCameraInputRef.current?.click()}
      />
    </>
  );
};
