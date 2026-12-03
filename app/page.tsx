'use client';

import React, { useState, useEffect, useRef } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import { STORE_LIST, canonicalStoreName, displayStoreName } from '@/lib/stores';
import BarcodeScanner from '@/components/BarcodeScanner';
import SessionImportForm, { type ImportMode, type ImportPayload } from '@/components/SessionImportForm';
import ZonePanel from '@/components/ZonePanel';
import { buildReportWorkbook } from '@/lib/export-report';

// Giá trị `store` trong app luôn là TÊN GỐC (khóa trong DB/Sheets); chỉ khi hiển thị mới đổi sang tên ngắn.
const STORES: string[] = STORE_LIST.map((s) => s.name);

// Mã duy nhất cho mỗi lần lưu: nếu mạng chập chờn và app gửi lại, server nhận ra và không tạo dòng trùng.
// crypto.randomUUID chỉ có trên HTTPS/localhost nên cần phương án dự phòng.
const newClientId = (): string => {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export default function Home() {
  const [step, setStep] = useState<number>(0); 
  const [userName, setUserName] = useState<string>("");
  const [store, setStore] = useState<string>("");
  
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [countQty, setCountQty] = useState<string>("");
  const [location, setLocation] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [fromOrderApp, setFromOrderApp] = useState<boolean>(false);
  const [lastSaved, setLastSaved] = useState<string>("");

  const [recentSavedList, setRecentSavedList] = useState<any[]>([]);

  // State quản lý lịch sử
  const [historyList, setHistoryList] = useState<any[]>([]);
  const [historySearchTerm, setHistorySearchTerm] = useState<string>(""); 
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);

  // === State thống kê số lượng đã kiểm & người kiểm ===
  const [alreadyCounted, setAlreadyCounted] = useState<number>(0);
  const [countedBy, setCountedBy] = useState<string>("");
  const [countRows, setCountRows] = useState<number>(0);
  const [loadingCounted, setLoadingCounted] = useState<boolean>(false);
  // 'base' = nhập theo ĐVT tồn kho; 'alt' = nhập theo đơn vị vừa quét (thùng/hộp) rồi quy đổi
  const [qtyUnitMode, setQtyUnitMode] = useState<'base' | 'alt'>('base');

  // State ngoài danh mục
  const [outsideBarcode, setOutsideBarcode] = useState<string>("");
  const [outsideName, setOutsideName] = useState<string>("");
  const [outsideUnit, setOutsideUnit] = useState<string>("Cái");
  const [outsideQty, setOutsideQty] = useState<string>("");
  
  const [progress, setProgress] = useState<any>(null);
  const [loadingProgress, setLoadingProgress] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>("");

  const [isScanningLive, setIsScanningLive] = useState<boolean>(false);
  const [locationOptions, setLocationOptions] = useState<string[]>([]);
  const [isNewLocation, setIsNewLocation] = useState<boolean>(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scanLockRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef<number>(0);
  const saveIdRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const [isSearching, setIsSearching] = useState<boolean>(false);

  // Đợt kiểm kê (mỗi kho 1 đợt đang mở với ảnh chụp tồn riêng; đợt đã chốt bị khóa)
  const [sessionCurrent, setSessionCurrent] = useState<any>(null);
  const [sessionPast, setSessionPast] = useState<any[]>([]);
  const [loadingSession, setLoadingSession] = useState<boolean>(false);
  const [sessionBusy, setSessionBusy] = useState<boolean>(false);
  const [importMode, setImportMode] = useState<ImportMode | null>(null);
  const [viewSessionId, setViewSessionId] = useState<number | null>(null);

  // Cùng nội dung => dùng lại cùng mã (an toàn khi gửi lại); nội dung khác => mã mới
  const getClientId = (fingerprint: string): string => {
    if (!saveIdRef.current || saveIdRef.current.fingerprint !== fingerprint) {
      saveIdRef.current = { fingerprint, id: newClientId() };
    }
    return saveIdRef.current.id;
  };

  // Chỉ vài kho lớn cần theo dõi vị trí cụ thể -> lưu danh sách vị trí đã dùng theo từng kho để chọn nhanh lại
  const loadLocationOptions = (storeName: string): string[] => {
    try {
      const raw = localStorage.getItem(`kiemke_locations_${storeName}`);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  };

  const saveLocationOption = (storeName: string, loc: string) => {
    const trimmed = loc.trim();
    if (!trimmed) return;
    const updated = [trimmed, ...loadLocationOptions(storeName).filter(l => l !== trimmed)].slice(0, 8);
    localStorage.setItem(`kiemke_locations_${storeName}`, JSON.stringify(updated));
    setLocationOptions(updated);
  };

  const isAdmin = userName.toLowerCase() === 'phuong' || userName.toLowerCase() === 'admin';

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramUser = params.get('user')?.trim() || "";
    // App đơn hàng có thể gửi tên gốc, mã kho hoặc tên ngắn: đều quy về tên gốc.
    const paramStore = canonicalStoreName(params.get('store')?.trim() || "");
    const fromOrder = params.get('from') === 'donhang';
    if (fromOrder || paramUser || paramStore) setFromOrderApp(true);

    const savedName = localStorage.getItem("kiemke_username");
    const initialUser = paramUser || savedName || "";
    if (initialUser) {
      setUserName(initialUser);
      localStorage.setItem("kiemke_username", initialUser);
      setStep(1);
    }
    if (paramStore) {
      setStore(paramStore);
    }

    // Mở từ app đơn hàng với đủ người dùng + kho => vào thẳng màn hình kiểm kê
    if (paramStore && paramUser) {
      const opts = loadLocationOptions(paramStore);
      setLocationOptions(opts);
      setLocation(opts[0] || "");
      setIsNewLocation(opts.length === 0);
      setStep(2);
      loadProgress(paramStore);
      loadSessions(paramStore);
    }
  }, []);

  useEffect(() => {
    if (step === 2 && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [step]);

  const loadProgress = async (storeName: string) => {
    setLoadingProgress(true);
    try {
      const res = await fetch(`/api/progress?store=${encodeURIComponent(storeName)}`);
      if (!res.ok) { setLoadingProgress(false); return; }
      const result = await res.json();
      if (result.success) setProgress(result.data);
    } catch (e) {
      console.error("Lỗi API Progress:", e);
    }
    setLoadingProgress(false);
  };

  // Các đợt kiểm kê của kho: 1 đợt đang mở (tồn kho chụp tại thời điểm đi kiểm) + các đợt đã chốt
  const loadSessions = async (storeName: string) => {
    setLoadingSession(true);
    try {
      const res = await fetch(`/api/session?store=${encodeURIComponent(storeName)}`);
      const result = await res.json();
      if (result.success) {
        setSessionCurrent(result.current);
        setSessionPast(result.past || []);
      } else {
        setLoadError(result.error || "Không tải được đợt kiểm kê.");
      }
    } catch (e) {
      console.error("Lỗi tải đợt kiểm kê:", e);
      setLoadError("Không kết nối được máy chủ.");
    }
    setLoadingSession(false);
  };

  // Chốt số / hủy đợt (cần PIN). Đợt test nên HỦY, không chốt (chốt khóa vĩnh viễn).
  const runSessionAction = async (action: 'close' | 'cancel') => {
    if (sessionBusy) return;
    const pin = prompt("Nhập mã PIN quản trị:");
    if (!pin) return;

    setSessionBusy(true);
    try {
      if (action === 'close') {
        const preRes = await fetch('/api/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'preflight', store, pin, user: userName }),
        });
        const pre = await preRes.json();
        if (!pre.success) {
          alert("❌ " + (pre.error || "Không lấy được tóm tắt đợt"));
          setSessionBusy(false);
          return;
        }
        const p = pre.preflight || {};
        const msg =
          `CHỐT SỐ kho: ${displayStoreName(store)}\n\n` +
          `Đã kiểm: ${p.countedItems ?? 0} mã\n` +
          `Chưa kiểm (tồn > 0): ${p.uncounted ?? 0} mã\n` +
          `Khớp: ${p.matchCount ?? 0} · Dư: ${p.surplusCount ?? 0} · Thiếu: ${p.shortageCount ?? 0}\n` +
          `Ngoài danh mục: ${p.outsideCount ?? 0} · Cần đếm lại: ${p.recountCount ?? 0}\n` +
          `Tồn lúc chốt: ${p.hasCloseStock ? 'đã nạp' : 'CHƯA nạp (tùy chọn)'}\n\n` +
          `Sau khi chốt, số liệu bị KHÓA vĩnh viễn. Tiếp tục?`;
        if (!confirm(msg)) {
          setSessionBusy(false);
          return;
        }
      } else {
        const typed = prompt(
          `HỦY đợt đang mở của ${displayStoreName(store)}.\nXóa toàn bộ tồn kho và số đã đếm của đợt này.\n\nGõ đúng tên đầy đủ của kho để xác nhận:\n${store}`
        );
        if (!typed) {
          setSessionBusy(false);
          return;
        }
        const res = await fetch('/api/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'cancel', store, pin, user: userName, confirmStore: typed }),
        });
        const result = await res.json();
        if (!result.success) alert("❌ " + (result.error || "Không hủy được"));
        else {
          alert(`🗑️ Đã hủy đợt. Xóa ${result.cancelled?.deletedCounts ?? 0} dòng đếm, ${result.cancelled?.deletedStock ?? 0} mã tồn.`);
          setLastSaved("");
          setRecentSavedList([]);
        }
        setSessionBusy(false);
        loadSessions(store);
        loadProgress(store);
        return;
      }

      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'close', store, pin, user: userName }),
      });
      const result = await res.json();
      if (!result.success) {
        alert("❌ " + (result.error || "Không thực hiện được"));
      } else {
        alert("🔒 Đã chốt số. Đợt kiểm kê này đã bị khóa.");
        setLastSaved("");
        setRecentSavedList([]);
      }
    } catch (e) {
      console.error(e);
      alert("❌ Lỗi mạng, không thực hiện được!");
    }
    setSessionBusy(false);
    loadSessions(store);
    loadProgress(store);
  };

  // Gửi dữ liệu đã đọc từ file Excel (tồn kho của kho này + danh mục) lên server để lưu vào database
  const submitImport = async (mode: ImportMode, payload: ImportPayload) => {
    if (sessionBusy) return;
    setSessionBusy(true);
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: mode,
          store,
          user: userName,
          pin: payload.pin,
          name: payload.name || undefined,
          stock: payload.stock,
          stockFileName: payload.stockFileName,
          catalog: payload.catalog,
          catalogFileName: payload.catalogFileName,
        }),
      });
      const result = await res.json().catch(() => ({ success: false, error: `Máy chủ trả lỗi ${res.status}` }));
      if (!result.success) {
        alert("❌ " + (result.error || "Không thực hiện được"));
      } else {
        const parts: string[] = [];
        if (mode === 'open') parts.push(`✅ Đã mở đợt kiểm kê, lưu tồn ${result.snapshot?.stockItems ?? 0} mã vào database.`);
        if (mode === 'refresh') parts.push(`✅ Đã nạp lại tồn kho (${result.snapshot?.stockItems ?? 0} mã).`);
        if (mode === 'closeStock') parts.push(`✅ Đã nạp tồn lúc chốt (${result.snapshot?.closeStockItems ?? 0} mã). Tồn lúc mở đợt không đổi.`);
        if (result.catalog) parts.push(`📦 Danh mục: ${result.catalog.products} sản phẩm, ${result.catalog.altBarcodes} mã vạch đơn vị khác.`);
        alert(parts.join('\n'));
        setImportMode(null);
        setLastSaved("");
        setRecentSavedList([]);
      }
    } catch (e) {
      console.error(e);
      alert("❌ Lỗi mạng, không thực hiện được!");
    }
    setSessionBusy(false);
    loadSessions(store);
    loadProgress(store);
  };

  const fmtTime = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : "—";

  const fetchHistory = async (sessionId: number | null = viewSessionId) => {
    setLoadingHistory(true);
    try {
      const sessionQs = sessionId ? `&sessionId=${sessionId}` : "";
      const res = await fetch(`/api/history?store=${encodeURIComponent(store)}&currentUser=${encodeURIComponent(userName)}${sessionQs}`);
      const result = await res.json();
      if (result.success) setHistoryList(result.data);
    } catch (e) {
      console.error("Lỗi tải lịch sử:", e);
    }
    setLoadingHistory(false);
  };

  const checkCounted = async (code: string) => {
    if (!code) return;
    setLoadingCounted(true);
    setAlreadyCounted(0);
    setCountedBy("");
    setCountRows(0);
    try {
      const res = await fetch(`/api/counted?store=${encodeURIComponent(store)}&code=${encodeURIComponent(code)}`);
      const result = await res.json();
      if (result.success) {
        setAlreadyCounted(result.totalCounted);
        setCountedBy(result.countedBy || "");
        setCountRows(Number(result.countRows || 0));
      }
    } catch (e) {
      console.error("Lỗi đếm số lượng đã kiểm:", e);
    }
    setLoadingCounted(false);
  };

  const handleLogin = () => {
    if (!userName.trim()) return alert("Vui lòng nhập tên của bạn để tiếp tục!");
    localStorage.setItem("kiemke_username", userName.trim());
    setStep(1);
  };

  const handleLogout = () => {
    localStorage.removeItem("kiemke_username");
    setUserName(""); 
    setStore(""); 
    setStep(0);
  };

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    const query = e.target.value;
    setSearchQuery(query);
    
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (query.trim().length < 2) {
      searchSeqRef.current += 1;
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    // Chờ người dùng ngừng gõ ~200ms rồi mới hỏi database; bỏ qua kết quả của lần gõ cũ trả về muộn
    setIsSearching(true);
    const seq = ++searchSeqRef.current;
    searchTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`);
        const result = await res.json();
        if (seq !== searchSeqRef.current) return;
        if (result.success) {
          setSearchResults(result.data || []);
          setLoadError("");
        } else {
          setLoadError(result.error || "Không tìm kiếm được.");
        }
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        console.error("Lỗi tìm kiếm:", err);
        setLoadError("Không kết nối được máy chủ.");
      }
      if (seq === searchSeqRef.current) setIsSearching(false);
    }, 200);
  };

  // Lấy thông tin sản phẩm + tồn hệ thống từ database rồi sang bước nhập số lượng.
  // Truyền maHang (chọn từ danh sách) hoặc code (kết quả quét). Trả về true nếu tìm thấy.
  const openProduct = async (ref: { maHang?: string; code?: string }): Promise<boolean> => {
    const qs = new URLSearchParams({ store });
    if (ref.maHang) qs.set('maHang', ref.maHang);
    else if (ref.code) qs.set('code', ref.code);
    try {
      const res = await fetch(`/api/product?${qs.toString()}`);
      const result = await res.json();
      if (!result.success) {
        alert("❌ Lỗi tải sản phẩm: " + (result.error || "không rõ"));
        return true; // đã báo lỗi, không chuyển sang form hàng ngoài danh mục
      }
      if (!result.found) return false;

      setSelectedProduct(result.product);
      setSearchQuery("");
      setSearchResults([]);
      setCountQty("");
      const su = result.product.scannedUnit;
      setQtyUnitMode(su?.ratio && su.dvt && su.dvt !== result.product.unit ? 'alt' : 'base');
      // Đã kiểm đi kèm scan_lookup — không gọi thêm /api/counted (tiết kiệm 1 vòng mạng)
      if (result.counted) {
        setAlreadyCounted(Number(result.counted.totalCounted || 0));
        setCountedBy(result.counted.countedBy || "");
        setCountRows(Number(result.counted.countRows || 0));
        setLoadingCounted(false);
      } else {
        checkCounted(result.product.maHang);
      }
      setStep(3);
      return true;
    } catch (err) {
      console.error("Lỗi tải sản phẩm:", err);
      alert("❌ Lỗi mạng, không thể tải sản phẩm!");
      return true;
    }
  };

  const selectProduct = (item: { maHang: string }) => {
    openProduct({ maHang: item.maHang });
  };

  // AudioContext phải được tạo/resume ngay trong thao tác chạm của người dùng (iOS chặn nếu không), nên mở khóa khi bấm nút quét.
  const unlockAudio = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      audioCtxRef.current?.resume?.();
    } catch (e) {}
  };

  // Phát tiếng "bíp" ngắn giống máy quét mã vạch siêu thị
  const playBeep = () => {
    try {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 1800;
      gain.gain.value = 0.25;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + 0.1);
    } catch (e) {}
  };

  const stopScanner = () => setIsScanningLive(false);

  const toggleLiveCamera = () => {
    if (isScanningLive) {
      stopScanner();
      return;
    }
    unlockAudio();
    scanLockRef.current = false;
    setIsScanningLive(true);
  };

  // Bộ quét (components/BarcodeScanner) gọi hàm này khi đọc được mã
  const handleScanDetected = (code: string) => {
    if (scanLockRef.current) return;
    scanLockRef.current = true;

    if (navigator.vibrate) navigator.vibrate(120);
    playBeep();
    setIsScanningLive(false);

    // Tra mã trong database; không thấy thì chuyển sang form hàng ngoài danh mục
    openProduct({ code }).then((found) => {
      if (found) return;
      setOutsideBarcode(code);
      setOutsideName("");
      setOutsideUnit("Cái");
      setOutsideQty("");
      setStep(4);
      checkCounted(code);
    });
  };

  const handleScanManual = () => {
    setIsScanningLive(false);
    setStep(2);
    setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  const handleSave = async () => {
    if (countQty === "") return alert("Vui lòng nhập số lượng kiểm kê thực tế!");
    if (isSaving) return;
    const enteredVal = parseFloat(countQty);
    if (!Number.isFinite(enteredVal)) return alert("Số lượng không hợp lệ!");

    const alt = selectedProduct.scannedUnit;
    const useAlt = qtyUnitMode === 'alt' && alt?.ratio && alt.dvt && alt.dvt !== selectedProduct.unit;
    const baseQty = useAlt ? enteredVal * Number(alt.ratio) : enteredVal;
    if (!Number.isFinite(baseQty)) return alert("Số lượng quy đổi không hợp lệ!");

    if (countRows > 0) {
      const ok = confirm(
        `Mã này đã có ${countRows} lượt đếm (tổng ${alreadyCounted} ${selectedProduct.unit}` +
          `${countedBy ? `, bởi ${countedBy}` : ''}).\n\n` +
          `Chọn OK = CỘNG THÊM số vừa nhập.\nChọn Cancel = KHÔNG LƯU.\n\nMuốn thay số cũ thì nhờ Admin sửa ở Lịch sử.`
      );
      if (!ok) return;
    }

    if (useAlt) {
      const ok = confirm(
        `Bạn đang nhập ${enteredVal} ${alt.dvt} = ${baseQty} ${selectedProduct.unit}.\nLưu theo đơn vị cơ sở ${selectedProduct.unit}?`
      );
      if (!ok) return;
    }

    setIsSaving(true);
    const locationTrimmed = location.trim();

    const payload: Record<string, unknown> = {
      clientId: getClientId(`save|${store}|${selectedProduct.maHang}|${baseQty}|${locationTrimmed}|${userName}|${useAlt ? enteredVal : ''}`),
      store,
      location: locationTrimmed,
      barcode: selectedProduct.maHang,
      name: selectedProduct.name,
      countQty: baseQty,
      maVach: selectedProduct.barcode,
      unit: selectedProduct.unit,
      userName,
    };
    if (useAlt) {
      payload.enteredQty = enteredVal;
      payload.enteredDvt = alt.dvt;
      payload.ratio = Number(alt.ratio);
    }

    try {
      const res = await fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();

      if (result.success) {
        saveIdRef.current = null;
        saveLocationOption(store, locationTrimmed);
        const unitLabel = useAlt ? `${enteredVal} ${alt.dvt} (= ${baseQty} ${selectedProduct.unit})` : `${baseQty} ${selectedProduct.unit}`;
        const savedMsg = `Đã lưu: ${selectedProduct.name} - SL: ${unitLabel}${locationTrimmed ? ` (Vị trí: ${locationTrimmed})` : ''}`;
        setLastSaved(savedMsg);
        setRecentSavedList((prev) => [{ name: selectedProduct.name, qty: baseQty, unit: selectedProduct.unit, time: new Date().toLocaleTimeString() }, ...prev.slice(0, 9)]);
        setStep(2);
        loadProgress(store);
      } else {
        alert("❌ Lỗi từ server: " + result.error);
      }
    } catch (err) {
      alert("❌ Lỗi mạng, không thể kết nối đến máy chủ!");
    }

    setIsSaving(false);
  };

  const handleSaveOutside = async () => {
    if (!outsideBarcode.trim()) return alert("Vui lòng nhập mã vạch / mã hàng!");
    if (!outsideName.trim()) return alert("Vui lòng nhập tên sản phẩm!");
    if (outsideQty === "") return alert("Vui lòng nhập số lượng thực tế!");

    if (isSaving) return;
    const outsideQtyVal = parseFloat(outsideQty);
    if (!Number.isFinite(outsideQtyVal)) return alert("Số lượng không hợp lệ!");
    if (countRows > 0) {
      const ok = confirm(
        `Mã này đã có ${countRows} lượt đếm (tổng ${alreadyCounted}` +
          `${countedBy ? `, bởi ${countedBy}` : ''}).\n\nOK = CỘNG THÊM · Cancel = KHÔNG LƯU.`
      );
      if (!ok) return;
    }
    setIsSaving(true);
    const locationTrimmed = location.trim();
    const payload = {
      clientId: getClientId(`outside|${store}|${outsideBarcode.trim()}|${outsideName.trim()}|${outsideQtyVal}|${locationTrimmed}|${userName}`),
      store,
      location: locationTrimmed,
      barcode: outsideBarcode.trim(),
      name: outsideName.trim(),
      countQty: outsideQtyVal,
      unit: outsideUnit.trim(),
      userName
    };

    try {
      const res = await fetch('/api/save-outside', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await res.json();
      if (result.success) {
        saveIdRef.current = null;
        saveLocationOption(store, locationTrimmed);
        const savedMsg = `Đã lưu ngoài DM: ${outsideName} - SL: ${outsideQty}${locationTrimmed ? ` (Vị trí: ${locationTrimmed})` : ''}`;
        setLastSaved(savedMsg);
        setRecentSavedList(prev => [{ name: outsideName, qty: outsideQty, unit: outsideUnit, time: new Date().toLocaleTimeString() }, ...prev.slice(0, 9)]);
        setStep(2);
        loadProgress(store);
      } else {
        alert("Lỗi: " + result.error);
      }
    } catch (e) {
      alert("Lỗi kết nối mạng khi lưu ngoài danh mục!");
    }
    setIsSaving(false);
  };

  // Chọn nhanh vị trí đã lưu trước đó cho kho hiện tại, hoặc gõ vị trí mới nếu chưa có / cần đổi
  const renderLocationField = (onEnterSave: () => void) => (
    <div className="mb-4">
      <label className="form-label fw-bold text-dark">📍 Vị trí lưu kho (kệ/dãy/tầng) - không bắt buộc:</label>
      {!isNewLocation && locationOptions.length > 0 ? (
        <div className="d-flex gap-2">
          <select 
            className="form-select form-select-lg bg-light border-primary"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          >
            {locationOptions.map(loc => <option key={loc} value={loc}>{loc}</option>)}
          </select>
          <button 
            type="button" 
            className="btn btn-outline-primary fw-bold" 
            onClick={() => { setIsNewLocation(true); setLocation(""); }}
          >
            Đổi vị trí
          </button>
        </div>
      ) : (
        <div className="d-flex gap-2">
          <input 
            type="text" 
            className="form-control form-control-lg bg-light border-primary" 
            placeholder="VD: Kệ A1 - Tầng 2" 
            value={location} 
            onChange={(e) => setLocation(e.target.value)} 
            onKeyDown={(e) => e.key === 'Enter' && onEnterSave()}
            autoFocus={locationOptions.length > 0}
          />
          {locationOptions.length > 0 && (
            <button 
              type="button" 
              className="btn btn-outline-secondary fw-bold" 
              onClick={() => { setIsNewLocation(false); setLocation(locationOptions[0]); }}
            >
              Hủy
            </button>
          )}
        </div>
      )}
    </div>
  );

  const handleUpdateHistoryQty = async (id: number, currentQty: number) => {
    if (!isAdmin) return; 
    const newQtyStr = prompt("Nhập số lượng thực tế MỚI để lưu lại:", currentQty.toString());
    if (newQtyStr === null || newQtyStr.trim() === "") return;

    const newQty = parseFloat(newQtyStr);
    if (isNaN(newQty)) return alert("Số lượng không hợp lệ!");

    try {
      const res = await fetch('/api/history', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, newQty, currentUser: userName })
      });
      const result = await res.json();
      if (result.success) {
        alert("✅ Đã cập nhật số lượng thành công!");
        fetchHistory(); 
        loadProgress(store);
      } else {
        alert("Lỗi: " + result.error);
      }
    } catch (e) {
      alert("Lỗi kết nối máy chủ!");
    }
  };

  const handleDeleteHistoryRow = async (id: number) => {
    if (!isAdmin) return; 
    if (!confirm("⚠️ Chú ý: Bạn đang thực hiện quyền XÓA với tư cách Admin.\nBạn có chắc chắn muốn xóa vĩnh viễn dòng này không?")) return;

    try {
      const res = await fetch(`/api/history?id=${id}&currentUser=${encodeURIComponent(userName)}`, {
        method: 'DELETE',
      });
      const result = await res.json();
      if (result.success) {
        alert("🗑️ Đã xóa dòng thành công!");
        fetchHistory();
        loadProgress(store);
      } else {
        alert("Lỗi: " + result.error);
      }
    } catch (e) {
      alert("Lỗi kết nối máy chủ!");
    }
  };

  const handleExportReport = async (sessionId: number | null = null) => {
    const pin = prompt("Nhập mã PIN quản trị để xuất báo cáo:");
    if (!pin) return;
    setIsExporting(true);
    try {
      const sessionQs = sessionId ? `&sessionId=${sessionId}` : "";
      const res = await fetch(`/api/export?store=${encodeURIComponent(store)}${sessionQs}&pin=${encodeURIComponent(pin)}`);
      const result = await res.json().catch(() => ({ success: false, error: `Máy chủ trả lỗi ${res.status}` }));
      if (!result.success) {
        alert("Lỗi xuất dữ liệu: " + (result.error || res.statusText));
        setIsExporting(false);
        return;
      }

      const { workbook, fileName } = buildReportWorkbook({
        storeLabel: displayStoreName(store),
        session: result.session,
        rows: result.data || [],
        counts: result.counts || [],
        summary: result.summary,
      });
      XLSX.writeFile(workbook, fileName);
    } catch (e) {
      alert("Lỗi mạng khi xuất báo cáo!");
      console.error(e);
    }
    setIsExporting(false);
  };

  // Đợt đã chốt chỉ để xem (database cũng chặn ghi); chỉ đợt đang mở mới sửa/xóa được
  const viewingClosed = viewSessionId !== null && sessionPast.some((s: any) => s.id === viewSessionId);
  const canEditHistory = isAdmin && !viewingClosed;

  const displayedHistory = historyList.filter(item => {
    const term = historySearchTerm.toLowerCase().trim();
    const termCode = term.replace(/[^a-z0-9]/g, '');
    
    let maVach = String(item.maVach || "").toLowerCase().trim();
    if (maVach.endsWith('.0')) maVach = maVach.slice(0, -2);
    const maVachClean = maVach.replace(/[^a-z0-9]/g, '');
    const maHang = String(item.maHang || "").toLowerCase();
    const tenHang = String(item.tenHang || "").toLowerCase();
    const user = String(item.userName || "").toLowerCase();
    
    return (
      maHang.includes(termCode) ||
      maVachClean.includes(termCode) ||
      maVachClean.endsWith(termCode) ||
      tenHang.includes(term) ||
      user.includes(term)
    );
  });

  return (
    <div className="container-fluid bg-light min-vh-100 py-4">
      {/* LỚP PHỦ TOÀN MÀN HÌNH KHI QUÉT MÃ - luôn có nút thoát / nhập tay / chụp ảnh dự phòng */}
      {isScanningLive && (
        <BarcodeScanner
          onDetected={handleScanDetected}
          onClose={stopScanner}
          onManual={handleScanManual}
        />
      )}

      <div className="container" style={{ maxWidth: '1200px' }}>
        {loadError && (
          <div className="alert alert-danger fw-bold shadow-sm">
            Lỗi: {loadError}
          </div>
        )}
        
        {step > 0 && (
          <div className="d-none d-md-flex justify-content-between align-items-center mb-4 pb-3 border-bottom bg-white p-3 rounded-4 shadow-sm">
            <div>
              <h3 className="text-primary fw-bold m-0">🖥️ HỆ THỐNG KIỂM KÊ KHO (PC VERSION)</h3>
              <span className="text-muted small">Kho đang làm việc: <strong className="text-success">{displayStoreName(store)}</strong></span>
            </div>
            <div className="d-flex align-items-center gap-3">
              <span className={`badge fs-6 py-2 px-3 ${isAdmin ? 'bg-danger' : 'bg-secondary'}`}>
                {isAdmin ? '👑 Admin' : '👤 Nhân viên'}: {userName}
              </span>
              <button className="btn btn-outline-danger btn-sm fw-bold px-3" onClick={handleLogout}>Thoát tài khoản</button>
            </div>
          </div>
        )}

        {fromOrderApp && (
          <div className="d-none d-md-block alert alert-info border-0 shadow-sm mb-4 fw-bold">
            🔗 Đã mở từ app đơn hàng · Người dùng: <span className="text-primary">{userName || '...'}</span> · Kho: <span className="text-success">{store ? displayStoreName(store) : '...'}</span>
          </div>
        )}

        {/* BƯỚC 0: ĐĂNG NHẬP */}
        {step === 0 && (
          <div className="row justify-content-center mt-5">
            <div className="col-md-6">
              <div className="card p-5 shadow border-0 rounded-4 bg-white">
                <h3 className="text-center text-primary mb-4 fw-bold">ĐĂNG NHẬP HỆ THỐNG</h3>
                <label className="form-label fw-bold">Tên nhân viên kiểm kê:</label>
                <input 
                  type="text" 
                  className="form-control form-control-lg mb-4" 
                  placeholder="Nhập tên đăng nhập..." 
                  value={userName} 
                  onChange={(e) => setUserName(e.target.value)} 
                  onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                  autoFocus
                />
                <button className="btn btn-primary btn-lg w-100 fw-bold shadow-sm" onClick={handleLogin}>
                  Bắt đầu làm việc
                </button>
              </div>
            </div>
          </div>
        )}

        {/* BƯỚC 1: CHỌN CỬA HÀNG */}
        {step === 1 && (
          <div className="row justify-content-center mt-5">
            <div className="col-md-6">
              <div className="card p-5 shadow border-0 rounded-4 bg-white">
                <h4 className="text-center text-secondary mb-4 fw-bold">CHỌN KHO / CỬA HÀNG KIỂM KÊ</h4>
                <label className="form-label fw-bold">Danh sách cửa hàng:</label>
                <select 
                  className="form-select mb-4 form-select-lg" 
                  value={store} 
                  onChange={(e) => setStore(e.target.value)}
                >
                  <option value="">-- Chọn cửa hàng --</option>
                  {STORES.map((s: string) => <option key={s} value={s}>{displayStoreName(s)}</option>)}
                </select>
                <button 
                  className="btn btn-primary btn-lg w-100 fw-bold shadow-sm" 
                  onClick={() => { 
                    if(!store) alert("Vui lòng chọn cửa hàng!"); 
                    else { 
                      setStep(2); 
                      setSessionCurrent(null);
                      setSessionPast([]);
                      setProgress(null);
                      setLastSaved("");
                      setRecentSavedList([]);
                      loadProgress(store); 
                      loadSessions(store);
                      const opts = loadLocationOptions(store);
                      setLocationOptions(opts);
                      setLocation(opts[0] || "");
                      setIsNewLocation(opts.length === 0);
                    } 
                  }}
                >
                  Xác nhận vào kho
                </button>
              </div>
            </div>
          </div>
        )}

        {/* BƯỚC 2: MÀN HÌNH CHÍNH PC */}
        {step === 2 && (
          <div className="row g-4">
            <div className="col-lg-7">
              <div className="card p-4 shadow border-0 rounded-4 bg-white h-100">
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <h5 className="text-primary fw-bold m-0">🔍 Tìm kiếm & Quét sản phẩm</h5>
                  <div>
                    <button className="btn btn-sm btn-outline-info me-2 fw-bold" onClick={() => { setViewSessionId(null); setStep(5); fetchHistory(null); setHistorySearchTerm(""); }}>📋 Lịch sử nhập</button>
                    <button className="btn btn-sm btn-outline-secondary" onClick={() => setStep(1)}>Đổi kho</button>
                  </div>
                </div>

                {lastSaved && <div className="alert alert-success py-2 small fw-bold shadow-sm mb-3">🔔 {lastSaved}</div>}

                {!loadingSession && !sessionCurrent && (
                  <div className="alert alert-warning fw-bold mb-3">
                    ⚠️ Kho này chưa có đợt kiểm kê đang mở (hoặc đã chốt số), nên chưa thể nhập số liệu.
                    {isAdmin ? " Bấm “Mở đợt kiểm kê” ở khung bên phải." : " Hãy nhờ Admin mở đợt kiểm kê (lấy tồn kho) trước."}
                  </div>
                )}

                <div className="mb-3">
                  <label className="form-label fw-bold text-dark">Nhập mã hàng, mã vạch hoặc tên sản phẩm:</label>
                  <input 
                    ref={searchInputRef}
                    type="text" 
                    className="form-control form-control-lg bg-light border-primary" 
                    placeholder="Gõ mã hoặc 6 số cuối mã vạch..." 
                    value={searchQuery} 
                    onChange={handleSearch} 
                    autoComplete="off"
                    disabled={!sessionCurrent}
                  />
                </div>

                {isSearching && searchResults.length === 0 && (
                  <div className="text-muted small mb-2">⏳ Đang tìm...</div>
                )}
                {!isSearching && searchQuery.trim().length >= 2 && searchResults.length === 0 && !loadError && (
                  <div className="text-muted small mb-2">Không tìm thấy sản phẩm nào khớp.</div>
                )}

                {searchResults.length > 0 && (
                  <div className="mb-3 position-relative">
                    <ul className="list-group shadow border rounded-3" style={{ maxHeight: '350px', overflowY: 'auto' }}>
                      {searchResults.map((item: any) => (
                        <li 
                          key={item.maHang} 
                          className="list-group-item list-group-item-action py-3 px-3 d-flex justify-content-between align-items-center" 
                          style={{ cursor: 'pointer' }} 
                          onClick={() => selectProduct(item)}
                        >
                          <div>
                            <strong className="text-primary fs-6">{item.ten}</strong><br/>
                            <small className="text-muted">
                              Mã hàng: <strong>{item.maHang}</strong> | Mã vạch: <strong>{item.maVach || "N/A"}</strong>
                            </small>
                          </div>
                          <span className="badge bg-info text-dark fs-6">ĐVT: {item.dvt || "-"}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="d-flex gap-2 mt-3">
                  <button 
                    className={`btn ${isScanningLive ? 'btn-danger' : 'btn-success'} flex-grow-1 py-3 fw-bold shadow-sm`} 
                    onClick={toggleLiveCamera}
                    disabled={!sessionCurrent && !isScanningLive}
                  >
                    {isScanningLive ? "🛑 Tắt Camera Web" : "📷 Bật Camera Quét Mã"}
                  </button>

                  <button 
                    className="btn btn-warning flex-grow-1 py-3 fw-bold shadow-sm text-dark" 
                    disabled={!sessionCurrent}
                    onClick={() => {
                      setOutsideBarcode("");
                      setOutsideName("");
                      setOutsideUnit("Cái");
                      setOutsideQty("");
                      setStep(4);
                    }}
                  >
                    ➕ Thêm Ngoài Danh Mục
                  </button>
                </div>
              </div>
            </div>

            <div className="col-lg-5">
              {/* ĐỢT KIỂM KÊ: tồn kho được chụp tại thời điểm đi kiểm của từng chi nhánh, chốt xong là khóa */}
              <div className="card p-4 shadow border-0 rounded-4 bg-white mb-4">
                <h5 className="text-primary fw-bold mb-3">📅 Đợt kiểm kê của kho này</h5>
                {isAdmin && importMode && (
                  <SessionImportForm
                    key={importMode}
                    mode={importMode}
                    storeName={store}
                    storeLabel={displayStoreName(store)}
                    busy={sessionBusy}
                    onSubmit={(payload) => submitImport(importMode, payload)}
                    onCancel={() => setImportMode(null)}
                  />
                )}
                {loadingSession ? (
                  <div className="text-center text-muted py-2">⏳ Đang tải...</div>
                ) : sessionCurrent ? (
                  <>
                    <div className="p-3 bg-light border border-success rounded-3 mb-3">
                      <div className="fw-bold text-success">🟢 {sessionCurrent.name} <span className="badge bg-success ms-1">Đang kiểm</span></div>
                      <div className="small text-muted mt-1">Tồn kho lấy lúc: <strong>{fmtTime(sessionCurrent.stockTakenAt)}</strong></div>
                      <div className="small text-muted">Số mã có tồn: <strong>{sessionCurrent.stockItems}</strong> · Đã nhập: <strong>{sessionCurrent.countRows}</strong> dòng</div>
                    </div>
                    {isAdmin && (
                      <div className="d-flex flex-column gap-2">
                        <div className="d-flex gap-2">
                          <button className="btn btn-outline-secondary btn-sm fw-bold flex-grow-1" onClick={() => setImportMode(importMode === 'refresh' ? null : 'refresh')} disabled={sessionBusy}>
                            🔄 Nạp lại tồn kho (file)
                          </button>
                          <button className="btn btn-outline-primary btn-sm fw-bold flex-grow-1" onClick={() => setImportMode(importMode === 'closeStock' ? null : 'closeStock')} disabled={sessionBusy}>
                            📥 Tồn lúc chốt
                          </button>
                        </div>
                        <div className="d-flex gap-2">
                          <button className="btn btn-outline-danger btn-sm fw-bold flex-grow-1" onClick={() => runSessionAction('cancel')} disabled={sessionBusy}>
                            🗑️ Hủy đợt (test)
                          </button>
                          <button className="btn btn-danger btn-sm fw-bold flex-grow-1" onClick={() => runSessionAction('close')} disabled={sessionBusy}>
                            {sessionBusy ? "⏳ Đang xử lý..." : "🔒 Chốt số kho"}
                          </button>
                        </div>
                        {sessionCurrent.closeStockTakenAt && (
                          <div className="small text-success">Đã nạp tồn lúc chốt: {fmtTime(sessionCurrent.closeStockTakenAt)}</div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="small text-muted mb-3">
                      Chưa có đợt đang mở. Khi mở đợt, bạn chọn file Excel tồn kho; tồn của <strong>chỉ kho này</strong> được lưu vào database và giữ cố định; các kho khác hoặc đợt đã chốt không bị ảnh hưởng.
                    </div>
                    {isAdmin ? (
                      <button className="btn btn-primary w-100 fw-bold" onClick={() => setImportMode(importMode === 'open' ? null : 'open')} disabled={sessionBusy}>
                        ➕ Mở đợt kiểm kê (nhập file tồn kho)
                      </button>
                    ) : (
                      <div className="text-muted small fw-bold">Chỉ Admin mới mở được đợt kiểm kê.</div>
                    )}
                  </>
                )}

                {isAdmin && !loadingSession && (
                  <button
                    className="btn btn-outline-primary btn-sm fw-bold w-100 mt-3"
                    onClick={() => setImportMode(importMode === 'catalog' ? null : 'catalog')}
                    disabled={sessionBusy}
                  >
                    📦 Cập nhật danh mục hàng hóa (file Excel)
                  </button>
                )}

                {sessionPast.length > 0 && (
                  <div className="mt-3 pt-3 border-top">
                    <div className="fw-bold text-secondary small mb-2">🔒 Các đợt đã chốt ({sessionPast.length})</div>
                    <div className="list-group list-group-flush" style={{ maxHeight: '220px', overflowY: 'auto' }}>
                      {sessionPast.map((s: any) => (
                        <div key={s.id} className="list-group-item px-0 py-2 small">
                          <div className="d-flex justify-content-between align-items-start gap-2">
                            <div>
                              <strong className="text-dark">{s.name}</strong>
                              <div className="text-muted">
                                {s.isLegacy ? "Dữ liệu cũ" : <>Tồn lúc {fmtTime(s.stockTakenAt)}</>} · Chốt {fmtTime(s.closedAt)}
                              </div>
                              <div className="text-muted">Đã kiểm {s.countedItems} mã · {s.countRows} dòng</div>
                            </div>
                            <div className="d-flex flex-column gap-1">
                              <button className="btn btn-outline-primary btn-sm fw-bold" onClick={() => handleExportReport(s.id)} disabled={isExporting}>📥 Báo cáo</button>
                              <button className="btn btn-outline-info btn-sm fw-bold" onClick={() => { setViewSessionId(s.id); setHistorySearchTerm(""); setStep(5); fetchHistory(s.id); }}>📋 Xem</button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {sessionCurrent && (
                <ZonePanel
                  store={store}
                  storeLabel={displayStoreName(store)}
                  sessionId={sessionCurrent.id}
                  isAdmin={isAdmin}
                  userName={userName}
                  suggestedLocations={locationOptions}
                />
              )}

              <div className="card p-4 shadow border-0 rounded-4 bg-white mb-4">
                <h5 className="text-success fw-bold mb-3">📊 Tiến độ đợt đang kiểm</h5>
                {loadingProgress ? (
                  <div className="text-center text-muted py-3">⏳ Đang tải dữ liệu tiến độ...</div>
                ) : progress ? (
                  <>
                    <div className="d-flex justify-content-between mb-1">
                      <span className="fw-bold text-secondary">Hoàn thành</span>
                      <span className="fw-bold text-primary fs-5">{progress.percent}%</span>
                    </div>
                    
                    <div className="progress mb-3" style={{ height: '22px' }}>
                      <div 
                        className="progress-bar bg-success progress-bar-striped progress-bar-animated" 
                        role="progressbar" 
                        style={{ width: `${progress.percent}%` }}
                      ></div>
                    </div>
                    
                    <div className="d-flex justify-content-between small text-muted mb-3">
                      <span>Đã kiểm: <strong>{progress.checkedItems} / {progress.totalItems}</strong> mã</span>
                      <span>Khớp: <strong className="text-success">{progress.matchCount}</strong> | Lệch: <strong className="text-danger">{progress.diffCount}</strong></span>
                    </div>
                    
                    <button 
                      className="btn btn-outline-primary w-100 fw-bold py-2 mb-2" 
                      onClick={() => handleExportReport(null)}
                      disabled={isExporting}
                    >
                      {isExporting ? "⏳ ĐANG XUẤT FILE EXCEL..." : "📥 TẢI BÁO CÁO CHÊNH LỆCH (EXCEL)"}
                    </button>
                  </>
                ) : (
                  <div className="text-center text-muted small">{sessionCurrent ? "Chưa có dữ liệu tiến độ." : "Chưa có đợt kiểm kê đang mở."}</div>
                )}
              </div>

              <div className="card p-4 shadow border-0 rounded-4 bg-white">
                <h6 className="text-secondary fw-bold mb-3">🕒 Sản phẩm vừa lưu gần đây</h6>
                {recentSavedList.length === 0 ? (
                  <p className="text-muted small text-center mb-0">Chưa có sản phẩm nào được lưu trong phiên này.</p>
                ) : (
                  <div className="list-group list-group-flush" style={{ maxHeight: '200px', overflowY: 'auto' }}>
                    {recentSavedList.map((item, idx) => (
                      <div key={idx} className="list-group-item px-0 py-2 d-flex justify-content-between align-items-center small">
                        <div>
                          <strong className="text-dark">{item.name}</strong><br/>
                          <span className="text-muted">{item.time}</span>
                        </div>
                        <span className="badge bg-success fs-6">SL: {item.qty} {item.unit}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* BƯỚC 3: NHẬP SỐ LƯỢNG VÀ LƯU */}
        {step === 3 && selectedProduct && (
          <div className="row justify-content-center">
            <div className="col-md-8">
              <div className="card p-5 shadow border-0 rounded-4 bg-white">
                <h4 className="text-primary fw-bold mb-3 border-bottom pb-2">Xác nhận số lượng thực tế</h4>

                {selectedProduct.scannedUnit?.ratio && selectedProduct.scannedUnit.dvt !== selectedProduct.unit && (
                  <div className="alert alert-warning fw-bold py-2">
                    ⚠️ Mã vừa quét là mã của đơn vị <u>{selectedProduct.scannedUnit.dvt}</u>
                    {' '}(1 {selectedProduct.scannedUnit.dvt} = {selectedProduct.scannedUnit.ratio} {selectedProduct.unit}).
                    Chọn đơn vị nhập bên dưới; hệ thống sẽ quy đổi về <u>{selectedProduct.unit}</u> trước khi lưu.
                  </div>
                )}
                {countRows > 0 && (
                  <div className="alert alert-info fw-bold py-2">
                    Mã này đã có <u>{countRows}</u> lượt đếm (tổng {alreadyCounted} {selectedProduct.unit}
                    {countedBy ? <> · {countedBy}</> : null}). Bấm Lưu sẽ <u>cộng thêm</u>; muốn thay số thì nhờ Admin sửa ở Lịch sử.
                  </div>
                )}
                
                <div className="row mb-3">
                  <div className="col-sm-7">
                    <p className="mb-1"><strong>Mã hàng:</strong> {selectedProduct.maHang}</p>
                    <p className="mb-1"><strong>Mã vạch:</strong> <span className="text-success fw-bold">{selectedProduct.barcode || "N/A"}</span></p>
                    <p className="mb-1"><strong>Đơn vị tính:</strong> <span className="text-info fw-bold">{selectedProduct.unit}</span></p>
                  </div>
                  
                  {/* CỘT THỐNG KÊ KÈM TÊN NGƯỜI ĐÃ KIỂM */}
                  <div className="col-sm-5">
                    <div className="p-3 bg-light border border-info rounded-3 h-100 d-flex flex-column justify-content-center shadow-sm">
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <span className="text-muted fw-bold small">TỒN HỆ THỐNG:</span>
                        <span className="text-danger fw-bold fs-5">{selectedProduct.sysQty}</span>
                      </div>
                      <div className="d-flex justify-content-between align-items-center border-top pt-2 mt-1">
                        <span className="text-secondary fw-bold small">MÃ NÀY ĐÃ KIỂM:</span>
                        {loadingCounted ? (
                          <span className="spinner-border spinner-border-sm text-primary" role="status"></span>
                        ) : (
                          <span className="text-primary fw-bold fs-4">{alreadyCounted}</span>
                        )}
                      </div>
                      {/* Bổ sung hiển thị tên người đã đếm */}
                      {alreadyCounted > 0 && countedBy && (
                        <div className="text-end mt-1">
                          <span className="badge bg-warning text-dark small shadow-sm">Bởi: {countedBy}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mb-4 bg-light p-3 rounded-3 border">
                  <h5 className="text-dark fw-bold mb-0">{selectedProduct.name}</h5>
                </div>

                <div className="mb-4">
                  <label className="form-label fw-bold fs-5 text-success">📦 Nhập số lượng kiểm kê thực tế:</label>
                  {selectedProduct.scannedUnit?.ratio && selectedProduct.scannedUnit.dvt !== selectedProduct.unit && (
                    <div className="btn-group w-100 mb-2" role="group">
                      <button
                        type="button"
                        className={`btn ${qtyUnitMode === 'alt' ? 'btn-warning' : 'btn-outline-secondary'} fw-bold`}
                        onClick={() => setQtyUnitMode('alt')}
                      >
                        Theo {selectedProduct.scannedUnit.dvt}
                      </button>
                      <button
                        type="button"
                        className={`btn ${qtyUnitMode === 'base' ? 'btn-success' : 'btn-outline-secondary'} fw-bold`}
                        onClick={() => setQtyUnitMode('base')}
                      >
                        Theo {selectedProduct.unit}
                      </button>
                    </div>
                  )}
                  <input
                    type="number"
                    className="form-control form-control-lg bg-light border-success fs-4 text-center fw-bold"
                    placeholder="0"
                    value={countQty}
                    onChange={(e) => setCountQty(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                    autoFocus
                  />
                  {qtyUnitMode === 'alt' && selectedProduct.scannedUnit?.ratio && countQty !== '' && Number.isFinite(parseFloat(countQty)) && (
                    <div className="small text-muted mt-2 text-center fw-bold">
                      = {parseFloat(countQty) * Number(selectedProduct.scannedUnit.ratio)} {selectedProduct.unit}
                    </div>
                  )}
                </div>

                {renderLocationField(handleSave)}
                
                <div className="d-flex gap-3">
                  <button className="btn btn-outline-secondary btn-lg flex-grow-1 fw-bold" onClick={() => setStep(2)} disabled={isSaving}>Hủy</button>
                  <button className="btn btn-success btn-lg flex-grow-2 fw-bold shadow-sm" onClick={handleSave} disabled={isSaving}>
                    {isSaving ? "⏳ ĐANG LƯU..." : "💾 LƯU VÀO KHO (Enter)"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* BƯỚC 4: FORM NGOÀI DANH MỤC */}
        {step === 4 && (
          <div className="row justify-content-center">
            <div className="col-md-7">
              <div className="card p-5 shadow border-0 rounded-4 bg-white">
                <h4 className="text-warning fw-bold mb-3 border-bottom pb-2 text-dark">⚠️ Thêm Sản Phẩm Ngoài Danh Mục</h4>

                <div className="mb-3">
                  <label className="form-label fw-bold">Mã vạch / Mã hàng:</label>
                  <input 
                    type="text" 
                    className="form-control form-control-lg bg-light" 
                    value={outsideBarcode} 
                    onChange={(e) => setOutsideBarcode(e.target.value)} 
                    onBlur={(e) => checkCounted(e.target.value)}
                    autoFocus 
                  />
                </div>
                
                {outsideBarcode && (
                  <div className="mb-3 p-3 bg-light border border-info rounded-3 shadow-sm">
                    <div className="d-flex justify-content-between align-items-center">
                      <span className="text-secondary fw-bold small">SỐ LƯỢNG MÃ NÀY ĐÃ KIỂM:</span>
                      {loadingCounted ? (
                        <span className="spinner-border spinner-border-sm text-primary" role="status"></span>
                      ) : (
                        <span className="text-primary fw-bold fs-4">{alreadyCounted}</span>
                      )}
                    </div>
                    {/* Bổ sung hiển thị tên người đã đếm */}
                    {alreadyCounted > 0 && countedBy && (
                      <div className="d-flex justify-content-end mt-1">
                        <span className="badge bg-warning text-dark small shadow-sm">Bởi: {countedBy}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="mb-3">
                  <label className="form-label fw-bold">Tên sản phẩm:</label>
                  <input type="text" className="form-control form-control-lg bg-light" value={outsideName} onChange={(e) => setOutsideName(e.target.value)} />
                </div>
                <div className="row mb-3">
                  <div className="col-md-6">
                    <label className="form-label fw-bold">Đơn vị tính:</label>
                    <input type="text" className="form-control form-control-lg bg-light" value={outsideUnit} onChange={(e) => setOutsideUnit(e.target.value)} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label fw-bold">📦 Số lượng thực tế:</label>
                    <input type="number" className="form-control form-control-lg bg-light border-primary" value={outsideQty} onChange={(e) => setOutsideQty(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSaveOutside()} />
                  </div>
                </div>

                {renderLocationField(handleSaveOutside)}
                
                <div className="d-flex gap-3 mt-4">
                  <button className="btn btn-outline-secondary btn-lg flex-grow-1 fw-bold" onClick={() => setStep(2)} disabled={isSaving}>Hủy</button>
                  <button className="btn btn-warning btn-lg flex-grow-2 fw-bold text-dark shadow-sm" onClick={handleSaveOutside} disabled={isSaving}>
                    {isSaving ? "⏳ ĐANG LƯU..." : "💾 LƯU VÀO SHEET NGOÀI (Enter)"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* BƯỚC 5: QUẢN LÝ LỊCH SỬ NHẬP */}
        {step === 5 && (
          <div className="card p-0 shadow border-0 rounded-4 bg-white overflow-hidden">
            <div className="d-flex justify-content-between align-items-center p-4 border-bottom bg-light">
              <h4 className="text-primary fw-bold m-0">📋 Quản Lý Lịch Sử Kiểm Kê</h4>
              <button className="btn btn-secondary fw-bold shadow-sm" onClick={() => setStep(2)}>⬅ Quay lại trang chủ</button>
            </div>

            <div className="p-4">
              <div className="row mb-3">
                <div className="col-12">
                  <label className="form-label fw-bold text-dark">📅 Đợt kiểm kê đang xem:</label>
                  <select
                    className="form-select form-select-lg border-primary"
                    value={viewSessionId ?? ""}
                    onChange={(e) => {
                      const next = e.target.value ? Number(e.target.value) : null;
                      setViewSessionId(next);
                      fetchHistory(next);
                    }}
                  >
                    {sessionCurrent ? (
                      <option value="">🟢 {sessionCurrent.name} (đang kiểm)</option>
                    ) : (
                      <option value="">— Chưa có đợt đang mở —</option>
                    )}
                    {sessionPast.map((s: any) => (
                      <option key={s.id} value={s.id}>🔒 {s.name} (đã chốt {fmtTime(s.closedAt)})</option>
                    ))}
                  </select>
                  {viewingClosed && (
                    <div className="form-text text-danger fw-bold mt-2">
                      🔒 Đợt đã chốt số: chỉ xem, không sửa hoặc xóa được.
                    </div>
                  )}
                </div>
              </div>

              <div className="row mb-4">
                <div className="col-12">
                  <label className="form-label fw-bold text-dark">
                    🔍 Tìm kiếm nhanh (Mã hàng, 6 số cuối Mã vạch, Tên SP, hoặc Người nhập):
                  </label>
                  <input 
                    type="text" 
                    className="form-control form-control-lg border-primary shadow-sm" 
                    placeholder="Gõ từ khóa để lọc bảng ngay lập tức..." 
                    value={historySearchTerm} 
                    onChange={(e) => setHistorySearchTerm(e.target.value)}
                    autoFocus
                  />
                  {!isAdmin && (
                    <div className="form-text text-info fw-bold mt-2">
                      📌 Chế độ nhân viên: Bạn chỉ xem và tìm kiếm được các mã hàng do bạn ({userName}) nhập tại kho {displayStoreName(store)}.
                    </div>
                  )}
                  {isAdmin && (
                    <div className="form-text text-danger fw-bold mt-2">
                      👑 Chế độ Admin: Đang hiển thị toàn bộ dòng của đợt này tại kho {displayStoreName(store)}.
                    </div>
                  )}
                </div>
              </div>

              {loadingHistory ? (
                <div className="text-center py-5">
                  <div className="spinner-border text-primary" role="status"></div>
                  <div className="mt-2 text-muted fw-bold">Đang tải dữ liệu lịch sử...</div>
                </div>
              ) : displayedHistory.length === 0 ? (
                <div className="text-center py-5 text-muted fw-bold bg-light rounded-3 border">
                  {historySearchTerm ? "Không tìm thấy dữ liệu nào khớp với từ khóa của bạn." : "Chưa có dữ liệu lịch sử nào."}
                </div>
              ) : (
                <div className="table-responsive border rounded-3" style={{ maxHeight: '600px', overflowY: 'auto' }}>
                  <table className="table table-hover table-bordered align-middle m-0">
                    <thead className="table-dark sticky-top">
                      <tr>
                        <th style={{ width: '10%' }}>Thời gian</th>
                        <th style={{ width: '8%' }}>Kho</th>
                        <th style={{ width: '10%' }}>Vị trí</th>
                        <th style={{ width: '10%' }}>Người nhập</th>
                        <th style={{ width: '12%' }}>Mã hàng</th>
                        <th>Tên sản phẩm</th>
                        <th className="text-center" style={{ width: '8%' }}>Hệ thống</th>
                        <th className="text-center" style={{ width: '8%' }}>Thực tế</th>
                        <th className="text-center" style={{ width: '9%' }}>Chênh lệch</th>
                        {canEditHistory && <th className="text-center" style={{ width: '14%' }}>Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {displayedHistory.map((item, idx) => (
                        <tr key={idx}>
                          <td><small className="text-muted">{item.time}</small></td>
                          <td><small className="text-secondary fw-bold">{displayStoreName(item.store)}</small></td>
                          <td><small className="text-dark">{item.location || "-"}</small></td>
                          <td>
                            <span className="badge bg-secondary px-2 py-1">{item.userName || "N/A"}</span>
                          </td>
                          <td>
                            <strong className="text-primary">{item.maHang}</strong><br/>
                            <small className="text-muted">{item.maVach}</small>
                          </td>
                          <td><span className="fw-medium">{item.tenHang}</span></td>
                          <td className="text-center bg-light">{item.slHeThong}</td>
                          <td className="text-center fw-bold text-success fs-5">{item.slThucTe}</td>
                          <td className={`text-center fw-bold fs-6 ${item.chenhLech < 0 ? 'text-danger' : item.chenhLech > 0 ? 'text-primary' : 'text-muted'}`}>
                            {item.chenhLech}
                          </td>
                          {canEditHistory && (
                            <td className="text-center">
                              <div className="d-flex justify-content-center gap-2">
                                <button 
                                  className="btn btn-sm btn-warning fw-bold text-dark shadow-sm px-3" 
                                  onClick={() => handleUpdateHistoryQty(item.id, item.slThucTe)}
                                  title="Chỉnh sửa số lượng"
                                >
                                  ✏️ Sửa
                                </button>
                                <button 
                                  className="btn btn-sm btn-danger fw-bold shadow-sm px-3" 
                                  onClick={() => handleDeleteHistoryRow(item.id)}
                                  title="Xóa dòng kiểm kê này"
                                >
                                  🗑️ Xóa
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}