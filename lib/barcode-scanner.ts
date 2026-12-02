// Bộ quét mã vạch tự viết (chỉ chạy ở trình duyệt).
// - Android Chrome: dùng BarcodeDetector gốc của hệ điều hành (nhanh, chính xác).
// - iOS Safari và máy không có BarcodeDetector: dùng ZXing-C++ (WebAssembly) qua `barcode-detector`.
// Camera do mình điều khiển trực tiếp (getUserMedia) nên xử lý được lấy nét liên tục, zoom, đèn pin.

export type ScanFormat = 'ean_13' | 'ean_8' | 'upc_a' | 'upc_e' | 'code_128' | 'code_39' | 'itf' | 'qr_code';

export const SCAN_FORMATS: ScanFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];

// Định dạng hay đọc nhầm (không có số kiểm tra mạnh): phải đọc trùng 2 lần liên tiếp mới nhận.
const WEAK_FORMATS = new Set<string>(['code_128', 'code_39', 'itf']);

type Hit = { rawValue: string; format: string };
type Detector = { detect: (source: any) => Promise<Hit[]> };
type Engine = { detector: Detector; native: boolean };

let enginePromise: Promise<Engine> | null = null;

export function loadEngine(): Promise<Engine> {
  if (!enginePromise) {
    enginePromise = (async (): Promise<Engine> => {
      const Native = (window as any).BarcodeDetector;
      if (Native) {
        try {
          const supported: string[] = await Native.getSupportedFormats();
          const formats = SCAN_FORMATS.filter((f) => supported.includes(f));
          // Chỉ dùng bản gốc khi nó đọc được các mã vạch hàng hóa thông dụng (một số máy trả về danh sách rỗng).
          if (formats.includes('ean_13') && formats.includes('code_128')) {
            return { detector: new Native({ formats }), native: true };
          }
        } catch {
          // rơi xuống ZXing
        }
      }
      const mod = await import('barcode-detector/ponyfill');
      // File .wasm đặt sẵn trong /public/wasm để không phụ thuộc CDN bên ngoài.
      mod.prepareZXingModule({
        overrides: {
          locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? `/wasm/${path}` : prefix + path),
        },
        fireImmediately: false,
      });
      return { detector: new mod.BarcodeDetector({ formats: SCAN_FORMATS }), native: false };
    })().catch((e) => {
      enginePromise = null; // cho phép thử lại lần sau
      throw e;
    });
  }
  return enginePromise;
}

/** Thông báo lỗi camera bằng tiếng Việt, kèm hướng dẫn cụ thể. */
export function describeCameraError(e: unknown): string {
  const name = (e as { name?: string })?.name || '';
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Trang đang mở bằng địa chỉ không an toàn (http). Camera chỉ hoạt động trên https.';
  }
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'Trình duyệt đang chặn camera. Hãy cho phép camera cho trang này (iPhone: Cài đặt > Safari > Camera; Android: biểu tượng ổ khóa cạnh địa chỉ > Quyền > Camera), rồi bấm Thử lại.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'Không tìm thấy camera sau trên thiết bị này.';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'Camera đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng/tab khác đang mở camera rồi bấm Thử lại.';
    case 'NoMediaDevices':
      return isInAppBrowser()
        ? 'Trình duyệt trong ứng dụng này không cho dùng camera. Hãy mở trang bằng Safari (iPhone) hoặc Chrome (Android).'
        : 'Trình duyệt này không hỗ trợ camera.';
    default:
      return 'Không mở được camera trên thiết bị này.';
  }
}

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Zalo|Line\/|MicroMessenger|; wv\)|WebView/i.test(ua);
}

async function openStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('no mediaDevices'), { name: 'NoMediaDevices' });
  }
  const attempts: MediaStreamConstraints[] = [
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    { video: true, audio: false },
  ];
  let lastError: unknown;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e) {
      lastError = e;
      const name = (e as { name?: string })?.name;
      // Bị từ chối quyền hoặc camera bận thì thử lại bằng ràng buộc khác cũng vô ích.
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotReadableError') break;
    }
  }
  throw lastError;
}

export type ScannerControls = {
  stop: () => void;
  torchSupported: boolean;
  zoomLevels: number[]; // ví dụ [1, 2, 3]; rỗng nếu máy không hỗ trợ zoom
  setTorch: (on: boolean) => Promise<boolean>;
  setZoom: (value: number) => Promise<boolean>;
};

type StartOptions = {
  video: HTMLVideoElement;
  onDetected: (code: string, format: string) => void;
  onReady?: () => void;
};

// Vùng ngắm trên màn hình (tỉ lệ so với khung hiển thị), phải khớp với khung vẽ trong giao diện.
export const GUIDE = { widthFrac: 0.88, heightFrac: 0.4 };

export async function startScanner({ video, onDetected, onReady }: StartOptions): Promise<ScannerControls> {
  // Tải bộ giải mã và mở camera song song, nhưng không để rò luồng camera nếu một trong hai lỗi.
  const enginePromise = loadEngine();
  const streamPromise = openStream();
  let stream: MediaStream;
  try {
    stream = await streamPromise;
  } catch (e) {
    enginePromise.catch(() => {});
    throw e;
  }
  let engine: Engine;
  try {
    engine = await enginePromise;
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const track = stream.getVideoTracks()[0];

  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };

  try {
    video.muted = true;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.srcObject = stream;
    await video.play().catch(() => {}); // iOS có thể cần chạm; giao diện có lớp chạm để play lại

    // Lấy nét liên tục + đọc khả năng zoom / đèn pin (không phải máy nào cũng có).
    let torchSupported = false;
    let zoomLevels: number[] = [];
    let zoomMin = 1;
    let zoomMax = 1;
    try {
      const caps: any = (track as any).getCapabilities?.() || {};
      if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] }).catch(() => {});
      }
      torchSupported = Boolean(caps.torch);
      if (caps.zoom && typeof caps.zoom.max === 'number') {
        zoomMin = caps.zoom.min ?? 1;
        zoomMax = caps.zoom.max;
        zoomLevels = [1, 2, 3].filter((z) => z >= zoomMin && z <= zoomMax);
        if (zoomLevels.length < 2) zoomLevels = [];
      }
    } catch {
      // bỏ qua: vẫn quét được ở chế độ mặc định
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('canvas');

    let busy = false;
    let tick = 0;
    let lastWeak = '';
    let lastWeakAt = 0;
    let announcedReady = false;
    const interval = engine.native ? 90 : 140;

    const grab = (full: boolean) => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const W = video.clientWidth || vw;
      const H = video.clientHeight || vh;
      // object-fit: cover => phần video đang nhìn thấy
      const s = Math.max(W / vw, H / vh);
      const visW = W / s;
      const visH = H / s;
      const rw = Math.min(vw, full ? visW : visW * GUIDE.widthFrac);
      const rh = Math.min(vh, full ? visH : visH * GUIDE.heightFrac);
      const sx = Math.max(0, (vw - rw) / 2);
      const sy = Math.max(0, (vh - rh) / 2);
      const scale = Math.min(1, 1600 / Math.max(rw, rh));
      canvas.width = Math.max(1, Math.round(rw * scale));
      canvas.height = Math.max(1, Math.round(rh * scale));
      ctx.drawImage(video, sx, sy, rw, rh, 0, 0, canvas.width, canvas.height);
      return canvas;
    };

    const loop = async () => {
      if (stopped) return;
      if (!busy && !document.hidden && video.readyState >= 2 && video.videoWidth > 0 && !video.paused) {
        if (!announcedReady) {
          announcedReady = true;
          onReady?.();
        }
        busy = true;
        try {
          // 2 lần ngắm trong khung, 1 lần quét toàn khung hình (phòng khi người dùng đưa mã ra ngoài khung)
          const hits = await engine.detector.detect(grab(tick++ % 3 === 2));
          if (!stopped && hits.length) {
            const hit = hits[0];
            const code = (hit.rawValue || '').trim();
            if (code) {
              if (WEAK_FORMATS.has(hit.format)) {
                const now = Date.now();
                if (lastWeak === code && now - lastWeakAt < 1500) {
                  stop();
                  onDetected(code, hit.format);
                  return;
                }
                lastWeak = code;
                lastWeakAt = now;
              } else {
                stop();
                onDetected(code, hit.format);
                return;
              }
            }
          }
        } catch {
          // khung hình lỗi: bỏ qua, quét khung kế tiếp
        }
        busy = false;
      }
      if (!stopped) timer = setTimeout(loop, interval);
    };
    timer = setTimeout(loop, interval);

    return {
      stop,
      torchSupported,
      zoomLevels,
      setTorch: async (on) => {
        try {
          await track.applyConstraints({ advanced: [{ torch: on } as any] });
          return true;
        } catch {
          return false;
        }
      },
      setZoom: async (value) => {
        try {
          await track.applyConstraints({ advanced: [{ zoom: Math.min(zoomMax, Math.max(zoomMin, value)) } as any] });
          return true;
        } catch {
          return false;
        }
      },
    };
  } catch (e) {
    stop();
    throw e;
  }
}

/** Đọc mã vạch từ một ảnh chụp sẵn (dự phòng khi camera trực tiếp bị chặn, ví dụ trong WebView). */
export async function decodeImageFile(file: File): Promise<string | null> {
  const { detector } = await loadEngine();
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  } catch {
    bitmap = await createImageBitmap(file);
  }
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    // Thử ảnh nguyên khổ (thu nhỏ còn tối đa 2000px) rồi xoay 90° (mã vạch chụp ngang/dọc đều đọc được).
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    for (const rotate of [false, true]) {
      canvas.width = rotate ? h : w;
      canvas.height = rotate ? w : h;
      ctx.save();
      if (rotate) {
        ctx.translate(canvas.width, 0);
        ctx.rotate(Math.PI / 2);
      }
      ctx.drawImage(bitmap, 0, 0, w, h);
      ctx.restore();
      const hits = await detector.detect(canvas);
      const code = hits[0]?.rawValue?.trim();
      if (code) return code;
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}
