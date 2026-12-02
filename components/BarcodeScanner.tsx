'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  GUIDE,
  decodeImageFile,
  describeCameraError,
  startScanner,
  type ScannerControls,
  type ZoomRange,
} from '@/lib/barcode-scanner';

type Props = {
  onDetected: (code: string, format: string) => void;
  onClose: () => void; // đóng camera, quay lại màn hình trước
  onManual: () => void; // chuyển sang nhập mã bằng tay
};

export default function BarcodeScanner({ onDetected, onClose, onManual }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [error, setError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoom, setZoom] = useState<ZoomRange | null>(null);
  const [zoomValue, setZoomValue] = useState(1);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    const video = videoRef.current;
    if (!video) return;
    setStatus('starting');
    setError('');
    setTorchOn(false);
    setZoom(null);

    startScanner({
      video,
      onDetected: (code, format) => onDetectedRef.current(code, format),
      onReady: () => {
        if (!cancelled) setStatus('scanning');
      },
    })
      .then((controls) => {
        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setTorchSupported(controls.torchSupported);
        setZoom(controls.zoom);
        if (controls.zoom) setZoomValue(controls.zoom.initial);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(describeCameraError(e));
        setStatus('error');
      });

    // Rời trang / ẩn ứng dụng thì nhả camera ngay (iOS Safari giữ camera nếu không nhả).
    const release = () => controlsRef.current?.stop();
    window.addEventListener('pagehide', release);

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', release);
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [attempt]);

  const toggleTorch = async () => {
    const next = !torchOn;
    if (await controlsRef.current?.setTorch(next)) setTorchOn(next);
  };

  const changeZoom = (value: number) => {
    setZoomValue(value);
    controlsRef.current?.setZoom(value);
  };

  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setPhotoMsg('');
    try {
      const code = await decodeImageFile(file);
      if (code) {
        controlsRef.current?.stop();
        onDetectedRef.current(code, 'photo');
      } else {
        setPhotoMsg('Không đọc được mã trong ảnh. Hãy chụp gần hơn, đủ sáng và giữ mã vạch nằm ngang.');
      }
    } catch {
      setPhotoMsg('Không xử lý được ảnh này. Hãy thử chụp lại.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const corner = (pos: React.CSSProperties): React.CSSProperties => ({
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: '#22c55e',
    borderStyle: 'solid',
    borderWidth: 0,
    ...pos,
  });

  return (
    <div
      className="position-fixed top-0 start-0 w-100 d-flex flex-column"
      style={{ zIndex: 2000, backgroundColor: '#000', height: '100dvh' }}
    >
      <style>{`@keyframes kk-scan { 0% { top: 6%; } 50% { top: 92%; } 100% { top: 6%; } }`}</style>

      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        onClick={(e) => {
          // Lưới an toàn cho iOS: nếu video đứng hình thì chạm để chạy tiếp; chạm cũng để lấy nét lại
          const v = e.currentTarget;
          if (v.paused) v.play().catch(() => {});
          controlsRef.current?.refocus();
        }}
      />

      {/* Khung ngắm */}
      {status !== 'error' && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: `${GUIDE.widthFrac * 100}%`,
            height: `${GUIDE.heightFrac * 100}%`,
            transform: 'translate(-50%, -50%)',
            boxShadow: '0 0 0 100vmax rgba(0,0,0,0.45)',
            borderRadius: 12,
            pointerEvents: 'none',
          }}
        >
          <span style={corner({ top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 })} />
          <span style={corner({ top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 })} />
          <span style={corner({ bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 12 })} />
          <span style={corner({ bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 12 })} />
          {status === 'scanning' && (
            <span
              style={{
                position: 'absolute',
                left: '4%',
                width: '92%',
                height: 2,
                background: 'rgba(239,68,68,0.9)',
                animation: 'kk-scan 2.2s ease-in-out infinite',
              }}
            />
          )}
        </div>
      )}

      {/* Thanh trên */}
      <div
        className="position-absolute top-0 start-0 w-100 d-flex justify-content-between align-items-center p-3"
        style={{ zIndex: 2002, background: 'linear-gradient(180deg, rgba(0,0,0,0.75), transparent)' }}
      >
        <span className="text-white fw-bold small">
          {status === 'starting' ? '⏳ Đang mở camera...' : '📷 Đưa mã vạch vào khung · chạm để lấy nét'}
        </span>
        <button className="btn btn-danger fw-bold shadow-sm px-3" onClick={onClose}>
          ✕ Đóng
        </button>
      </div>

      {/* Lỗi camera */}
      {status === 'error' && (
        <div
          className="position-absolute top-50 start-50 translate-middle text-center text-white px-3"
          style={{ zIndex: 2002, width: 'min(94vw, 460px)' }}
        >
          <div className="alert alert-warning fw-bold mb-3 text-start">{error}</div>
          <div className="d-grid gap-2">
            <button className="btn btn-primary btn-lg fw-bold" onClick={() => setAttempt((n) => n + 1)}>
              🔄 Thử lại
            </button>
            <label className={`btn btn-success btn-lg fw-bold mb-0 ${photoBusy ? 'disabled' : ''}`}>
              {photoBusy ? 'Đang đọc ảnh...' : '📸 Chụp ảnh mã vạch'}
              <input type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} />
            </label>
            <button className="btn btn-light btn-lg fw-bold" onClick={onManual}>
              ⌨️ Nhập mã bằng tay
            </button>
          </div>
          {photoMsg && <div className="alert alert-danger fw-bold mt-3 mb-0 text-start">{photoMsg}</div>}
        </div>
      )}

      {/* Thanh dưới */}
      {status !== 'error' && (
        <div
          className="position-absolute bottom-0 start-0 w-100 p-3"
          style={{
            zIndex: 2002,
            background: 'linear-gradient(0deg, rgba(0,0,0,0.8), transparent)',
            paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
          }}
        >
          {photoMsg && <div className="alert alert-danger fw-bold py-2 small">{photoMsg}</div>}
          {zoom && (
            <div className="d-flex align-items-center gap-2 mb-2 px-1">
              <span className="text-white fw-bold small" style={{ minWidth: 64 }}>
                🔍 {zoomValue.toFixed(1)}x
              </span>
              <input
                type="range"
                className="form-range flex-grow-1"
                min={zoom.min}
                max={zoom.max}
                step={zoom.step}
                value={zoomValue}
                onChange={(e) => changeZoom(Number(e.target.value))}
                aria-label="Zoom"
              />
            </div>
          )}
          <div className="d-flex gap-2 justify-content-center flex-wrap">
            {torchSupported && (
              <button className={`btn fw-bold ${torchOn ? 'btn-warning' : 'btn-outline-light'}`} onClick={toggleTorch}>
                🔦 {torchOn ? 'Tắt đèn' : 'Bật đèn'}
              </button>
            )}
            <label className={`btn btn-outline-light fw-bold mb-0 ${photoBusy ? 'disabled' : ''}`}>
              {photoBusy ? 'Đang đọc...' : '📸 Chụp ảnh'}
              <input type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} />
            </label>
            <button className="btn btn-light fw-bold" onClick={onManual}>
              ⌨️ Nhập tay
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
