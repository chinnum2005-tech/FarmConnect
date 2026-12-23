import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Camera, Upload, RotateCcw, Trash2, SwitchCamera, CheckCircle, AlertCircle, X } from 'lucide-react';

interface CropCameraCaptureProps {
  value?: string | null;
  onChange: (dataUrl: string | null) => void;
  label?: string;
  helperText?: string;
  compact?: boolean;
}

/**
 * Compresses an image source (File or Video frame) to a crisp JPEG data URL
 * (max 800px width, quality 0.78) so it uploads rapidly and persists cleanly.
 */
function compressCanvasToJpeg(canvas: HTMLCanvasElement, maxWidth = 800, quality = 0.78): string {
  const { width, height } = canvas;
  if (width <= maxWidth) {
    return canvas.toDataURL('image/jpeg', quality);
  }
  const scale = maxWidth / width;
  const out = document.createElement('canvas');
  out.width = maxWidth;
  out.height = Math.round(height * scale);
  const ctx = out.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/jpeg', quality);
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', quality);
}

function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0);
        resolve(compressCanvasToJpeg(canvas, 800, 0.78));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export default function CropCameraCapture({
  value,
  onChange,
  label = 'Real Crop Photo (Camera or Upload)',
  helperText = 'Click a live photo of your harvest so consumers see the exact crop quality before buying.',
  compact = false,
}: CropCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [startingCamera, setStartingCamera] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      setCameraError(null);
      setStartingCamera(true);
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Live camera is not supported in this browser. Use "Upload Photo" instead.');
        }
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        streamRef.current = stream;
        setCameraOpen(true);
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        }, 50);
      } catch (err: any) {
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access or use "Upload Photo".'
            : err?.name === 'NotFoundError'
              ? 'No camera detected on this device. Use "Upload Photo" instead.'
              : err?.message || 'Unable to start camera. Use "Upload Photo" instead.';
        setCameraError(msg);
        setCameraOpen(false);
      } finally {
        setStartingCamera(false);
      }
    },
    [facingMode]
  );

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    startCamera(next);
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera is still warming up. Please try again in a second.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = compressCanvasToJpeg(canvas, 800, 0.78);
    onChange(dataUrl);
    stopCamera();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    if (!file.type.startsWith('image/')) {
      setCameraError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      onChange(compressed);
    } catch (err: any) {
      setCameraError(err?.message || 'Could not process image.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-semibold text-gray-700 flex items-center gap-1.5">
          <Camera className="w-3.5 h-3.5 text-emerald-600" />
          {label}
        </label>
        {value && !cameraOpen && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
            <CheckCircle className="w-3 h-3" /> Photo Attached
          </span>
        )}
      </div>

      {/* Live Camera Viewfinder */}
      {cameraOpen ? (
        <div className="relative rounded-2xl overflow-hidden bg-black border-2 border-emerald-500 shadow-lg">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full ${compact ? 'h-48' : 'h-60'} object-cover`}
          />
          <div className="absolute top-2.5 right-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={handleFlipCamera}
              title="Switch Camera"
              className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-sm transition"
            >
              <SwitchCamera className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={stopCamera}
              title="Close Camera"
              className="p-2 rounded-full bg-black/60 hover:bg-red-600 text-white backdrop-blur-sm transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="absolute bottom-3 inset-x-0 flex justify-center">
            <button
              type="button"
              onClick={handleCaptureFrame}
              className="px-5 py-2.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white font-bold text-sm shadow-xl flex items-center gap-2 border-2 border-white/90 transition transform active:scale-95"
            >
              <Camera className="w-4 h-4" />
              Capture Photo
            </button>
          </div>
        </div>
      ) : value ? (
        /* Captured / Uploaded Photo Preview */
        <div className="relative rounded-2xl overflow-hidden border border-emerald-200 bg-gray-100 group">
          <img
            src={value}
            alt="Captured crop preview"
            className={`w-full ${compact ? 'h-40' : 'h-48'} object-cover`}
          />
          <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/70 via-black/30 to-transparent flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              className="px-3 py-1.5 rounded-lg bg-white/90 hover:bg-white text-gray-800 text-xs font-semibold flex items-center gap-1.5 shadow transition"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Retake
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-white/90 hover:bg-white text-gray-800 text-xs font-semibold flex items-center gap-1 shadow transition"
              >
                <Upload className="w-3.5 h-3.5" /> Replace
              </button>
              <button
                type="button"
                onClick={() => onChange(null)}
                className="p-1.5 rounded-lg bg-red-500/90 hover:bg-red-600 text-white shadow transition"
                title="Remove photo"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Empty Capture Picker */
        <div className={`rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50/40 ${compact ? 'p-3' : 'p-4'} text-center`}>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              disabled={startingCamera}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition disabled:opacity-60"
            >
              <Camera className="w-4 h-4" />
              {startingCamera ? 'Opening Camera...' : 'Open Live Camera'}
            </button>
            <button
              type="button"
              onClick={() => mobileCameraInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-gray-50 text-emerald-700 border border-emerald-200 text-xs font-semibold flex items-center gap-1.5 transition sm:hidden"
            >
              <Camera className="w-4 h-4" /> Snap Photo
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-xl bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Upload className="w-4 h-4" />
              Upload Photo
            </button>
          </div>
          {!compact && helperText && (
            <p className="text-[11px] text-gray-500 mt-2">{helperText}</p>
          )}
        </div>
      )}

      {cameraError && (
        <div className="flex items-start gap-1.5 text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>{cameraError}</span>
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={mobileCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  );
}
