// Bộ quét mã vạch tự viết (chỉ chạy ở trình duyệt).
// - Android Chrome: BarcodeDetector gốc của hệ điều hành (nhanh) + ZXing-C++ (WebAssembly) bổ trợ khi mã khó đọc.
// - iOS Safari và máy không có BarcodeDetector: ZXing-C++ (WebAssembly).
// Camera do mình điều khiển trực tiếp (getUserMedia): độ phân giải cao, lấy nét liên tục, zoom, đèn pin, chạm để lấy nét lại.
// Tối ưu cho mã vạch NHỎ: xin luồng 4K, mặc định zoom 2x, giải mã ở độ phân giải gốc (không thu nhỏ), thử nhiều kiểu nhị phân hóa.

export type ScanFormat = 'ean_13' | 'ean_8' | 'upc_a' | 'upc_e' | 'code_128' | 'code_39' | 'itf' | 'qr_code';

export const SCAN_FORMATS: ScanFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];

// Tên định dạng của ZXing <-> tên chuẩn của BarcodeDetector
const ZX_FORMATS = ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'Code128', 'Code39', 'ITF', 'QRCode'] as const;
// ZXing trả tên không có dấu gạch ("EAN13", "Code128"...), nên so khớp sau khi bỏ ký tự không phải chữ/số và viết thường.
const FROM_ZX: Record<string, ScanFormat> = {
  ean13: 'ean_13',
  ean8: 'ean_8',
  upca: 'upc_a',
  upce: 'upc_e',
  code128: 'code_128',
  code39: 'code_39',
  itf: 'itf',
  qrcode: 'qr_code',
};
const fromZx = (format: string): string => FROM_ZX[format.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? format;

// Định dạng hay đọc nhầm (không có số kiểm tra mạnh): phải đọc trùng 2 lần liên tiếp mới nhận.
const WEAK_FORMATS = new Set<string>(['code_128', 'code_39', 'itf']);

type Hit = { rawValue: string; format: string };
type NativeDetector = { detect: (source: any) => Promise<Hit[]> };
type Binarizer = 'LocalAverage' | 'GlobalHistogram';
type Engine = {
  native: NativeDetector | null;
  zxing: (image: ImageData, binarizer: Binarizer) => Promise<Hit[]>;
};

let enginePromise: Promise<Engine> | null = null;

export function loadEngine(): Promise<Engine> {
  if (!enginePromise) {
    enginePromise = (async (): Promise<Engine> => {
      const zx = await import('zxing-wasm/reader');
      // File .wasm đặt sẵn trong /public/wasm để không phụ thuộc CDN bên ngoài.
      zx.prepareZXingModule({
        overrides: {
          locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? `/wasm/${path}` : prefix + path),
        },
        fireImmediately: false,
      });

      const zxing = async (image: ImageData, binarizer: Binarizer): Promise<Hit[]> => {
        const results = await zx.readBarcodes(image, {
          formats: [...ZX_FORMATS],
          tryHarder: true,
          tryRotate: true,
          tryInvert: false, // tem hàng hóa không đảo màu; tắt để nhanh gấp đôi
          tryDownscale: true,
          maxNumberOfSymbols: 1,
          binarizer,
        });
        return results
          .filter((r) => r.isValid && r.text)
          .map((r) => ({ rawValue: r.text, format: fromZx(r.format) }));
      };

      let native: NativeDetector | null = null;
      const Native = (window as any).BarcodeDetector;
      if (Native) {
        try {
          const supported: string[] = await Native.getSupportedFormats();
          const formats = SCAN_FORMATS.filter((f) => supported.includes(f));
          // Chỉ dùng bản gốc khi nó đọc được các mã vạch hàng hóa thông dụng (một số máy trả về danh sách rỗng).
          if (formats.includes('ean_13') && formats.includes('code_128')) native = new Native({ formats });
        } catch {
          native = null;
        }
      }
      return { native, zxing };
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
  const rear = { facingMode: { ideal: 'environment' } };
  const attempts: MediaStreamConstraints[] = [
    // "ideal" nên máy không có 4K vẫn trả về độ phân giải cao nhất có thể
    { video: { ...rear, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } }, audio: false },
    { video: { ...rear, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
    { video: rear, audio: false },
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

export type ZoomRange = { min: number; max: number; step: number; initial: number };

export type ScannerControls = {
  stop: () => void;
  torchSupported: boolean;
  zoom: ZoomRange | null; // null nếu máy không hỗ trợ zoom
  setTorch: (on: boolean) => Promise<boolean>;
  setZoom: (value: number) => Promise<boolean>;
  refocus: () => void; // chạm màn hình để lấy nét lại (nếu máy hỗ trợ)
};

type StartOptions = {
  video: HTMLVideoElement;
  onDetected: (code: string, format: string) => void;
  onReady?: () => void;
};

// Vùng ngắm trên màn hình (tỉ lệ so với khung hiển thị), phải khớp với khung vẽ trong giao diện.
export const GUIDE = { widthFrac: 0.88, heightFrac: 0.4 };

const DEFAULT_ZOOM = 2; // mã nhỏ: zoom 2x giúp đứng xa hơn mà vẫn nét và đủ điểm ảnh
const MAX_SIDE = 2400; // cạnh dài tối đa của ảnh đưa vào bộ giải mã (không thu nhỏ khi nhỏ hơn mức này)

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
    let zoom: ZoomRange | null = null;
    let canRefocus = false;
    try {
      const caps: any = (track as any).getCapabilities?.() || {};
      const modes: string[] = Array.isArray(caps.focusMode) ? caps.focusMode : [];
      if (modes.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] }).catch(() => {});
        canRefocus = modes.includes('single-shot') || modes.includes('manual');
      }
      torchSupported = Boolean(caps.torch);
      if (caps.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max > (caps.zoom.min ?? 1)) {
        const min = caps.zoom.min ?? 1;
        const max = caps.zoom.max;
        const initial = Math.min(max, Math.max(min, DEFAULT_ZOOM));
        zoom = { min, max, step: caps.zoom.step || 0.1, initial };
        await track.applyConstraints({ advanced: [{ zoom: initial } as any] }).catch(() => {
          zoom = null;
        });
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
    const interval = engine.native ? 80 : 110;

    // Cắt vùng ngắm (hoặc toàn bộ phần nhìn thấy) ở độ phân giải gốc của camera
    const grab = (full: boolean, up = 1) => {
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
      // up > 1: phóng to vùng cắt (mã quá nhỏ chỉ ~1 điểm ảnh/vạch thì phóng to giúp bộ giải mã tách được vạch)
      const scale = Math.min(up, MAX_SIDE / Math.max(rw, rh));
      canvas.width = Math.max(1, Math.round(rw * scale));
      canvas.height = Math.max(1, Math.round(rh * scale));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(video, sx, sy, rw, rh, 0, 0, canvas.width, canvas.height);
      return canvas;
    };

    const detect = async (n: number): Promise<Hit | null> => {
      // Vòng 4 nhịp: ngắm trong khung / ngắm + phóng 2x (mã rất nhỏ) / toàn khung hình (mã nằm ngoài khung) / ngắm + phóng 2x
      const mode = n % 4;
      const c = grab(mode === 2, mode === 1 || mode === 3 ? 2 : 1);
      if (engine.native) {
        const hits = await engine.native.detect(c);
        if (hits[0]?.rawValue) return hits[0];
        if (mode % 2 === 0) return null; // ZXing nặng hơn: trên máy có bản gốc chỉ chạy bổ trợ ở nhịp phóng to
      }
      // Luân phiên 2 kiểu nhị phân hóa: ảnh sáng đều và ảnh có bóng/chói đều có cơ hội đọc được
      const image = ctx.getImageData(0, 0, c.width, c.height);
      const hits = await engine.zxing(image, Math.floor(n / 4) % 2 === 0 ? 'LocalAverage' : 'GlobalHistogram');
      return hits[0] ?? null;
    };

    const loop = async () => {
      if (stopped) return;
      if (!busy && video.readyState >= 2 && video.videoWidth > 0 && !video.paused) {
        if (!announcedReady) {
          announcedReady = true;
          onReady?.();
        }
        busy = true;
        try {
          const hit = await detect(tick++);
          if (!stopped && hit) {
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
      zoom,
      setTorch: async (on) => {
        try {
          await track.applyConstraints({ advanced: [{ torch: on } as any] });
          return true;
        } catch {
          return false;
        }
      },
      setZoom: async (value) => {
        if (!zoom) return false;
        try {
          await track.applyConstraints({ advanced: [{ zoom: Math.min(zoom.max, Math.max(zoom.min, value)) } as any] });
          return true;
        } catch {
          return false;
        }
      },
      refocus: () => {
        if (!canRefocus || stopped) return;
        // Kích hoạt lại lấy nét: chuyển sang lấy nét 1 lần rồi trả về liên tục
        track
          .applyConstraints({ advanced: [{ focusMode: 'single-shot' } as any] })
          .catch(() => {})
          .finally(() => {
            setTimeout(() => {
              if (!stopped) track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] }).catch(() => {});
            }, 900);
          });
      },
    };
  } catch (e) {
    stop();
    throw e;
  }
}

/** Đọc mã vạch từ một ảnh chụp sẵn (dự phòng khi camera trực tiếp bị chặn, ví dụ trong WebView). */
export async function decodeImageFile(file: File): Promise<string | null> {
  const engine = await loadEngine();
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
    // Ảnh chụp có thể rất lớn: giữ tối đa 3000px (mã nhỏ cần nhiều điểm ảnh), thử nguyên khổ rồi xoay 90°.
    const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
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
      if (engine.native) {
        const hits = await engine.native.detect(canvas);
        const code = hits[0]?.rawValue?.trim();
        if (code) return code;
      }
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (const binarizer of ['LocalAverage', 'GlobalHistogram'] as const) {
        const hits = await engine.zxing(image, binarizer);
        const code = hits[0]?.rawValue?.trim();
        if (code) return code;
      }
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}
