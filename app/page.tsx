'use client';

import React, { useState, useEffect, useRef } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import { STORE_LIST, canonicalStoreName, displayStoreName } from '@/lib/stores';
import BarcodeScanner from '@/components/BarcodeScanner';
import SessionImportForm, { type ImportMode, type ImportPayload } from '@/components/SessionImportForm';
import ZonePanel from '@/components/ZonePanel';
import { buildReportWorkbook } from '@/lib/export-report';
import { buildBienBanWorkbook } from '@/lib/bien-ban';
import { downloadWorkbook } from '@/lib/browser-export';
import {
  buildNghiVanMap,
  collectEnteredDvtsByMa,
  parseNxtkWorkbook,
  type NxtkAgg,
} from '@/lib/nxtk-import';
import { canViewAllName, isFullAdminName, isKetoanName, isViewerName } from '@/lib/adjust-auth';
import ReplaceSkuHitList from '@/components/ReplaceSkuHitList';
import ToolNav from '@/components/ToolNav';
import {
  keepOrDefaultSessionId,
  sessionOptionLabel,
  sessionOptionsFromApi,
  type SessionOpt,
} from '@/lib/session-options';
import { formatOutsidePrice, parseOutsidePrice } from '@/lib/outside-remember';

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
  const [historyUserFilter, setHistoryUserFilter] = useState<string>("");
  const [historyCatalogScope, setHistoryCatalogScope] = useState<'all' | 'in' | 'out'>('all');
  const [historyTotal, setHistoryTotal] = useState<number>(0);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [historyEdit, setHistoryEdit] = useState<null | { id: number; mode: 'maHang' | 'location'; seed: string }>(null);
  const [historyEditQ, setHistoryEditQ] = useState("");
  const [historyEditHits, setHistoryEditHits] = useState<any[]>([]);
  const [historyEditSearching, setHistoryEditSearching] = useState(false);
  const historyEditTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyEditSeq = useRef(0);

  // === State thống kê số lượng đã kiểm & người kiểm ===
  const [alreadyCounted, setAlreadyCounted] = useState<number>(0);
  const [countedBy, setCountedBy] = useState<string>("");
  const [countRows, setCountRows] = useState<number>(0);
  const [loadingCounted, setLoadingCounted] = useState<boolean>(false);
  // 'base' = ĐVT tồn kho; khác = ĐVT phụ (hộp/thùng) theo ratio
  const [qtyUnitMode, setQtyUnitMode] = useState<'base' | string>('base');
  const [qtyUnitRatio, setQtyUnitRatio] = useState<number | null>(null);

  const [progress, setProgress] = useState<any>(null);
  const [loadingProgress, setLoadingProgress] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [nxtkByMa, setNxtkByMa] = useState<Record<string, NxtkAgg>>({});
  const [nxtkHint, setNxtkHint] = useState('');
  const [loadError, setLoadError] = useState<string>("");
  const [scanStopMessage, setScanStopMessage] = useState<string>("");

  const [isScanningLive, setIsScanningLive] = useState<boolean>(false);
  const [scanSession, setScanSession] = useState<boolean>(false);
  const [pendingConfirm, setPendingConfirm] = useState<null | {
    code: string;
    kind: 'missing' | 'no-stock' | 'catalog-out';
    product?: any;
    counted?: any;
    fromScan?: boolean;
  }>(null);
  const [scanQtyMode, setScanQtyMode] = useState<'one' | 'many'>('many');
  const scanQtyModeRef = useRef<'one' | 'many'>('many');
  const gunLookupRef = useRef(false);
  const gunScanActiveRef = useRef(false);
  const gunStopMessageRef = useRef('');
  const gunQueueRef = useRef<string[]>([]);
  const gunPauseRef = useRef(false);
  const drainGunQueueRef = useRef<() => Promise<void>>(async () => {});
  const autoSaveOneRef = useRef<(product: any) => Promise<boolean>>(async () => false);
  const [zoneAsk, setZoneAsk] = useState<null | { from: string; to: string }>(null);
  const zoneAskRef = useRef<null | { from: string; to: string }>(null);
  const locationRef = useRef<string>("");
  const confirmedLocationRef = useRef<string>("");
  const recountActiveRef = useRef(false);
  const [barcodeCandidates, setBarcodeCandidates] = useState<any[]>([]);
  const [locationOptions, setLocationOptions] = useState<string[]>([]);
  const [isNewLocation, setIsNewLocation] = useState<boolean>(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scanLockRef = useRef<boolean>(false);
  const scanSessionRef = useRef<boolean>(false);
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
  const [reportSessionId, setReportSessionId] = useState<number | null>(null);

  /** Chế độ kiểm lại khu: lưu vào recount_counts, không đụng counts lần 1. */
  const [recountActive, setRecountActive] = useState<{ location: string; locationLabel: string } | null>(null);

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

  // Chỉ tên Phuong thấy chức năng quản trị (mở đợt, báo cáo, khóa khu…). PIN vẫn bắt buộc khi thao tác.
  const isAdmin = isFullAdminName(userName);
  const isViewer = isViewerName(userName);
  const isKetoan = isKetoanName(userName);
  const canViewAll = canViewAllName(userName);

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
      locationRef.current = opts[0] || "";
      confirmedLocationRef.current = (opts[0] || "").trim();
      zoneAskRef.current = null;
      setZoneAsk(null);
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

  useEffect(() => {
    if (step === 2 && !pendingConfirm && barcodeCandidates.length === 0) {
      gunPauseRef.current = false;
      void drainGunQueueRef.current();
    }
  }, [step, pendingConfirm, barcodeCandidates.length]);

  useEffect(() => {
    if (step !== 2 || !store || !userName) return;
    void fetchHistory(viewSessionId);
  }, [step, store, userName, viewSessionId]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('kiemke_scan_qty_mode');
      if (saved === 'one' || saved === 'many') {
        scanQtyModeRef.current = saved;
        setScanQtyMode(saved);
      }
    } catch (e) {}
  }, []);

  const chooseScanQtyMode = (mode: 'one' | 'many') => {
    scanQtyModeRef.current = mode;
    setScanQtyMode(mode);
    try {
      localStorage.setItem('kiemke_scan_qty_mode', mode);
    } catch (e) {}
    if (mode === 'one') {
      confirmedLocationRef.current = locationRef.current.trim();
      zoneAskRef.current = null;
      setZoneAsk(null);
    } else {
      zoneAskRef.current = null;
      setZoneAsk(null);
    }
  };

  const zoneLabel = (loc: string) => loc.trim() || '(không có vị trí)';

  const clearZoneAsk = () => {
    zoneAskRef.current = null;
    setZoneAsk(null);
  };

  const adoptConfirmedZone = (loc: string) => {
    const trimmed = loc.trim();
    confirmedLocationRef.current = trimmed;
    locationRef.current = trimmed;
    clearZoneAsk();
  };

  // 1 pcs: đổi khu / vị trí thì hỏi xác nhận. Chưa xác nhận thì lần quét sau không lưu vào khu mới.
  const askZoneIfChanged = (nextLoc: string) => {
    if (scanQtyModeRef.current !== 'one' || recountActiveRef.current) {
      clearZoneAsk();
      return false;
    }
    const to = nextLoc.trim();
    const from = confirmedLocationRef.current;
    if (to === from) {
      clearZoneAsk();
      return false;
    }
    const ask = { from, to };
    zoneAskRef.current = ask;
    setZoneAsk(ask);
    setIsScanningLive(false);
    return true;
  };

  const onePcsZoneBlocked = () => {
    if (scanQtyModeRef.current !== 'one' || recountActiveRef.current) return false;
    if (zoneAskRef.current) return true;
    return locationRef.current.trim() !== confirmedLocationRef.current;
  };

  const finishZoneAnswer = () => {
    if (scanSessionRef.current) {
      scanLockRef.current = false;
      setStep(2);
      setIsScanningLive(true);
    } else {
      setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  };

  const confirmNewZone = () => {
    const next = (zoneAskRef.current?.to ?? locationRef.current).trim();
    setLocation(next);
    setIsNewLocation(locationOptions.length === 0 || (next !== '' && !locationOptions.includes(next)));
    adoptConfirmedZone(next);
    finishZoneAnswer();
  };

  const keepOldZone = () => {
    const prev = zoneAskRef.current?.from ?? confirmedLocationRef.current;
    setLocation(prev);
    setIsNewLocation(locationOptions.length === 0 || (prev !== '' && !locationOptions.includes(prev)));
    adoptConfirmedZone(prev);
    finishZoneAnswer();
  };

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
        const list = sessionOptionsFromApi(result);
        setReportSessionId((prev) => keepOrDefaultSessionId(list, prev));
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
      if (result.success) {
        setHistoryList(result.data || []);
        setHistoryTotal(Number(result.total ?? (result.data || []).length));
      }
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
  // Truyền maHang (chọn từ danh sách) hoặc code (kết quả quét).
  type OpenProductResult = 'found' | 'choose' | 'confirm' | 'stopped' | 'missing' | 'error' | 'zone';
  const ZONE_GUN_STOP =
    'Chưa xác nhận đổi khu / vị trí. Hãy xác nhận khu mới hoặc giữ khu cũ trước khi quét tiếp.';
  const openProduct = async (
    ref: { maHang?: string; code?: string },
    opts?: { fromScan?: boolean; fromGun?: boolean }
  ): Promise<OpenProductResult> => {
    const fromScan = Boolean(opts?.fromScan);
    const fromGun = Boolean(opts?.fromGun);
    const reportScanProblem = (message: string) => {
      if (fromGun) {
        gunStopMessageRef.current = message;
        return;
      }
      alert(message);
    };
    const qs = new URLSearchParams({ store });
    if (ref.maHang) qs.set('maHang', ref.maHang);
    else if (ref.code) qs.set('code', ref.code);
    try {
      const res = await fetch(`/api/product?${qs.toString()}`);
      const result = await res.json();
      if (!result.success) {
        reportScanProblem("❌ Lỗi tải sản phẩm: " + (result.error || "không rõ"));
        return 'error'; // đã báo lỗi, không chuyển sang form hàng ngoài danh mục
      }
      if (result.rememberedOutside && result.product) {
        const rememberedProduct = {
          ...result.product,
          isOutside: true,
          remembered: true,
          outsideConfirmed: true,
        };
        setBarcodeCandidates([]);
        setPendingConfirm(null);
        setSelectedProduct(rememberedProduct);
        setSearchQuery("");
        setSearchResults([]);
        setCountQty("");
        setQtyUnitMode('base');
        setQtyUnitRatio(null);
        if (result.counted) {
          setAlreadyCounted(Number(result.counted.totalCounted || 0));
          setCountedBy(result.counted.countedBy || "");
          setCountRows(Number(result.counted.countRows || 0));
          setLoadingCounted(false);
        } else {
          checkCounted(result.product.maHang);
        }
        if (fromScan && scanQtyModeRef.current === 'one') {
          if (onePcsZoneBlocked() || askZoneIfChanged(locationRef.current)) {
            setSelectedProduct(null);
            setSearchQuery("");
            setSearchResults([]);
            setStep(2);
            if (fromGun) gunStopMessageRef.current = ZONE_GUN_STOP;
            return 'zone';
          }
          const saved = await autoSaveOneRef.current(rememberedProduct);
          if (saved) return 'found';
        }
        gunPauseRef.current = true;
        setStep(3);
        return 'found';
      }

      if (!result.found) {
        setBarcodeCandidates([]);
        if (result.stopped) {
          reportScanProblem(result.message || "Mã ngừng theo dõi — không kiểm kê.");
          return 'stopped'; // không mở form ngoài danh mục
        }
        return 'missing';
      }

      // Nhiều mã hàng cùng mã vạch + tên khác nhau → cho user chọn, không đẩy ra ngoài DM
      const cands = Array.isArray(result.candidates) ? result.candidates : [];
      if (result.ambiguous && cands.length > 1) {
        const fold = (s: string) =>
          String(s || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/đ/g, 'd')
            .replace(/[^a-z0-9]+/g, '');
        const names = new Set(cands.map((c: any) => fold(c.name)));
        if (names.size > 1) {
          setBarcodeCandidates(cands);
          setSearchQuery("");
          setSearchResults([]);
          setSelectedProduct(null);
          gunPauseRef.current = true;
          setStep(2);
          return 'choose';
        }
      }

      setBarcodeCandidates([]);
      const stockQty = Number(result.product.sysQty);
      const stocked = Number.isFinite(stockQty) && stockQty > 0;
      const inCatalog = result.product.catalogKind !== 'out';
      // Trong danh mục và có tồn đợt: vào thẳng nhập số lượng. Còn lại phải xác nhận.
      if (!inCatalog || !stocked) {
        setSelectedProduct(null);
        setSearchQuery("");
        setSearchResults([]);
        setPendingConfirm({
          code: String(result.product.maHang || result.product.barcode || ''),
          kind: inCatalog ? 'no-stock' : 'catalog-out',
          product: result.product,
          counted: result.counted || null,
          fromScan,
        });
        gunPauseRef.current = true;
        setStep(2);
        return 'confirm';
      }
      setPendingConfirm(null);
      setSelectedProduct(result.product);
      setSearchQuery("");
      setSearchResults([]);
      setCountQty("");
      const su = result.product.scannedUnit;
      const alts = Array.isArray(result.product.altUnits) ? result.product.altUnits : [];
      if (su?.ratio && su.dvt && su.dvt !== result.product.unit) {
        setQtyUnitMode(String(su.dvt));
        setQtyUnitRatio(Number(su.ratio));
      } else if (alts.length === 1 && alts[0].ratio && alts[0].dvt) {
        // Chỉ 1 ĐVT phụ: vẫn mặc định đơn vị cơ sở, nhưng sẵn ratio để chọn
        setQtyUnitMode('base');
        setQtyUnitRatio(null);
      } else {
        setQtyUnitMode('base');
        setQtyUnitRatio(null);
      }
      // Đã kiểm đi kèm scan_lookup — không gọi thêm /api/counted (tiết kiệm 1 vòng mạng)
      if (result.counted) {
        setAlreadyCounted(Number(result.counted.totalCounted || 0));
        setCountedBy(result.counted.countedBy || "");
        setCountRows(Number(result.counted.countRows || 0));
        setLoadingCounted(false);
      } else {
        checkCounted(result.product.maHang);
      }
      if (fromScan && scanQtyModeRef.current === 'one') {
        if (onePcsZoneBlocked() || askZoneIfChanged(locationRef.current)) {
          setSelectedProduct(null);
          setSearchQuery("");
          setSearchResults([]);
          setStep(2);
          if (fromGun) gunStopMessageRef.current = ZONE_GUN_STOP;
          return 'zone';
        }
        const saved = await autoSaveOneRef.current(result.product);
        if (saved) return 'found';
      }
      gunPauseRef.current = true;
      setStep(3);
      return 'found';
    } catch (err) {
      console.error("Lỗi tải sản phẩm:", err);
      reportScanProblem("❌ Lỗi mạng, không thể tải sản phẩm!");
      return 'error';
    }
  };

  const selectProduct = (item: { maHang: string }) => {
    openProduct({ maHang: item.maHang }).then((result) => {
      if ((result === 'stopped' || result === 'error') && scanSessionRef.current) {
        resumeCameraScan();
      }
    });
  };

  const askMissingCode = (code: string, fromScan = false) => {
    const c = String(code || '').trim();
    if (!c) return;
    setSelectedProduct(null);
    setBarcodeCandidates([]);
    setPendingConfirm({ code: c, kind: 'missing', fromScan });
    gunPauseRef.current = true;
    setStep(2);
  };

  const speakableScanError = (text: string) =>
    String(text || '')
      .replace(/[❌⚠️]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const announceScanStop = (message: string) => {
    const spoken = speakableScanError(message) || 'Không quét tiếp được.';
    setScanStopMessage(spoken);
    unlockAudio();
    playErrorBeep();
    try {
      window.speechSynthesis?.cancel();
      const utter = new SpeechSynthesisUtterance(`Dừng scan. ${spoken}`);
      utter.lang = 'vi-VN';
      utter.rate = 1;
      window.speechSynthesis?.speak(utter);
    } catch (e) {}
  };

  const clearScanStop = () => {
    gunStopMessageRef.current = '';
    setScanStopMessage('');
    try {
      window.speechSynthesis?.cancel();
    } catch (e) {}
  };

  const submitGunScan = async (raw: string) => {
    const typed = String(raw || '').trim();
    if (!typed) return;
    unlockAudio();
    gunStopMessageRef.current = '';
    setScanStopMessage('');
    if (loadingSession) {
      gunQueueRef.current = [];
      announceScanStop('Đang tải đợt kiểm kê. Hãy đợi rồi quét lại.');
      return;
    }
    if (!sessionCurrent) {
      gunQueueRef.current = [];
      announceScanStop(
        'Kho chưa có đợt kiểm kê đang mở. Hãy nhờ Admin mở đợt kiểm kê (lấy tồn kho) trước.'
      );
      return;
    }
    gunLookupRef.current = true;
    gunScanActiveRef.current = true;
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchSeqRef.current += 1;
    setIsSearching(false);
    try {
      const result = await openProduct({ code: typed }, { fromScan: true, fromGun: true });
      if (result === 'missing') {
        gunQueueRef.current = [];
        askMissingCode(typed, true);
        return;
      }
      if (result === 'choose' || result === 'confirm') {
        gunQueueRef.current = [];
        return;
      }
      const stopMessage =
        gunStopMessageRef.current ||
        (result === 'zone'
          ? ZONE_GUN_STOP
          : result === 'stopped'
            ? 'Mã ngừng theo dõi — không kiểm kê.'
            : result === 'error'
              ? 'Lỗi tải sản phẩm.'
              : '');
      if (stopMessage) {
        gunQueueRef.current = [];
        announceScanStop(stopMessage);
        if (result === 'stopped' || result === 'error' || result === 'zone' || result === 'found') {
          setTimeout(() => searchInputRef.current?.focus(), 0);
        }
        return;
      }
      clearScanStop();
      // 1 pcs đã lưu xong thì beep xác nhận trong handleSave. nhiều pcs chỉ beep sau khi lưu số lượng.
    } finally {
      gunScanActiveRef.current = false;
      gunLookupRef.current = false;
    }
  };

  const enqueueGunScan = (raw: string) => {
    const typed = String(raw || '').trim();
    if (!typed) return;
    unlockAudio();
    gunQueueRef.current.push(typed);
    setSearchQuery('');
    setSearchResults([]);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchSeqRef.current += 1;
    setIsSearching(false);
    void drainGunQueueRef.current();
  };

  const drainGunQueue = async () => {
    if (gunLookupRef.current) return;
    if (!gunQueueRef.current.length) return;
    if (step !== 2 || gunPauseRef.current || pendingConfirm || barcodeCandidates.length > 0) return;
    const next = gunQueueRef.current.shift();
    if (!next) return;
    await submitGunScan(next);
    if (
      gunQueueRef.current.length &&
      !gunLookupRef.current &&
      !gunPauseRef.current &&
      !gunStopMessageRef.current
    ) {
      void drainGunQueue();
    }
  };
  drainGunQueueRef.current = drainGunQueue;

  // AudioContext phải được tạo/resume ngay trong thao tác chạm của người dùng (iOS chặn nếu không), nên mở khóa khi bấm nút quét.
  const unlockAudio = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      audioCtxRef.current?.resume?.();
    } catch (e) {}
  };

  // Beep ngắn: camera đọc được mã, hoặc súng máy tính đã xong và được quét mã tiếp
  const playBeep = () => {
    try {
      unlockAudio();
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

  // Beep dài khi súng trên máy tính gặp lỗi và không quét liên tục được
  const playErrorBeep = () => {
    try {
      unlockAudio();
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'square';
      oscillator.frequency.value = 420;
      gain.gain.value = 0.22;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + 0.85);
    } catch (e) {}
  };

  const beginScanSession = () => {
    scanSessionRef.current = true;
    setScanSession(true);
  };

  const resumeCameraScan = () => {
    setSelectedProduct(null);
    setPendingConfirm(null);
    setBarcodeCandidates([]);
    setCountQty("");
    setStep(2);
    if (zoneAskRef.current) {
      scanLockRef.current = true;
      setIsScanningLive(false);
      return;
    }
    scanLockRef.current = false;
    setIsScanningLive(true);
  };

  // Hủy scan: kết thúc phiên camera, về nhập tay. Không lưu mã đang mở.
  const stopScanSession = () => {
    scanSessionRef.current = false;
    setScanSession(false);
    setIsScanningLive(false);
    setSelectedProduct(null);
    setPendingConfirm(null);
    setBarcodeCandidates([]);
    setCountQty("");
    setStep(2);
    setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  const stopScanner = () => {
    if (scanSessionRef.current) stopScanSession();
    else setIsScanningLive(false);
  };

  const toggleLiveCamera = () => {
    if (isScanningLive) {
      stopScanner();
      return;
    }
    unlockAudio();
    scanLockRef.current = false;
    beginScanSession();
    setIsScanningLive(true);
  };

  // Bộ quét (components/BarcodeScanner) gọi hàm này khi đọc được mã
  const handleScanDetected = (code: string) => {
    if (scanLockRef.current) return;
    scanLockRef.current = true;
    beginScanSession();

    if (navigator.vibrate) navigator.vibrate(120);
    playBeep();
    setIsScanningLive(false);

    // Tra mã trong database. Không thấy, hoặc không phải hàng trong DM có tồn: hỏi xác nhận.
    // Mã ngừng theo dõi: báo rồi mở lại camera, không nhận mã đó.
    openProduct({ code }, { fromScan: true }).then((result) => {
      if (result === 'missing') {
        askMissingCode(code, true);
        return;
      }
      if (result === 'zone') {
        setIsScanningLive(false);
        return;
      }
      if ((result === 'stopped' || result === 'error') && scanSessionRef.current) {
        resumeCameraScan();
      }
    });
  };

  const handleScanManual = () => {
    stopScanSession();
  };

  const acceptPendingConfirm = () => {
    const pending = pendingConfirm;
    if (!pending) return;
    setPendingConfirm(null);
    if (pending.kind === 'missing') {
      openOutsideDraft(pending.code);
      return;
    }
    const product = pending.product;
    if (!product) return;
    setSelectedProduct(product);
    if (pending.fromScan && scanQtyModeRef.current === 'one' && pending.kind === 'no-stock') {
      if (onePcsZoneBlocked() || askZoneIfChanged(locationRef.current)) {
        setSelectedProduct(null);
        setSearchQuery("");
        setSearchResults([]);
        setStep(2);
        return;
      }
      void autoSaveOneRef.current(product).then((saved) => {
        if (!saved) setStep(3);
      });
      return;
    }
    setSearchQuery("");
    setSearchResults([]);
    setCountQty("");
    const su = product.scannedUnit;
    const alts = Array.isArray(product.altUnits) ? product.altUnits : [];
    if (su?.ratio && su.dvt && su.dvt !== product.unit) {
      setQtyUnitMode(String(su.dvt));
      setQtyUnitRatio(Number(su.ratio));
    } else if (alts.length === 1 && alts[0].ratio && alts[0].dvt) {
      setQtyUnitMode('base');
      setQtyUnitRatio(null);
    } else {
      setQtyUnitMode('base');
      setQtyUnitRatio(null);
    }
    if (pending.counted) {
      setAlreadyCounted(Number(pending.counted.totalCounted || 0));
      setCountedBy(pending.counted.countedBy || "");
      setCountRows(Number(pending.counted.countRows || 0));
      setLoadingCounted(false);
    } else {
      checkCounted(product.maHang);
    }
    setStep(3);
  };

  const rescanPendingCode = () => {
    setPendingConfirm(null);
    unlockAudio();
    beginScanSession();
    scanLockRef.current = false;
    setIsScanningLive(true);
  };

  const typePendingCodeByHand = () => {
    const code = pendingConfirm?.code || '';
    setPendingConfirm(null);
    if (scanSessionRef.current) {
      scanSessionRef.current = false;
      setScanSession(false);
      setIsScanningLive(false);
    }
    setSearchQuery(code);
    setSearchResults([]);
    setStep(2);
    if (code.trim().length >= 2) {
      setIsSearching(true);
      const seq = ++searchSeqRef.current;
      fetch(`/api/search?q=${encodeURIComponent(code.trim())}`)
        .then((res) => res.json())
        .then((result) => {
          if (seq !== searchSeqRef.current) return;
          if (result.success) setSearchResults(result.data || []);
          else setLoadError(result.error || "Không tìm kiếm được.");
        })
        .catch(() => {
          if (seq === searchSeqRef.current) setLoadError("Không kết nối được máy chủ.");
        })
        .finally(() => {
          if (seq === searchSeqRef.current) setIsSearching(false);
        });
    }
    setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  /** Chỉ gọi sau khi người dùng xác nhận mã không thấy hoặc hàng ngoài danh mục. */
  const openOutsideDraft = (code: string) => {
    const c = String(code || '').trim();
    if (!c) return;
    setBarcodeCandidates([]);
    setSelectedProduct({
      maHang: c,
      barcode: c,
      name: '',
      unit: 'Cái',
      size: '',
      price: '',
      sysQty: 0,
      catalogKind: 'out',
      isOutside: true,
      remembered: false,
      outsideConfirmed: true,
      scannedUnit: null,
      altUnits: [],
    });
    setSearchQuery('');
    setSearchResults([]);
    setCountQty('');
    setQtyUnitMode('base');
    setQtyUnitRatio(null);
    checkCounted(c);
    setStep(3);
  };

  const handleSave = async (auto?: {
    product: any;
    countQty: string;
    qtyUnitMode: 'base' | string;
    qtyUnitRatio: number | null;
    countRows: number;
    alreadyCounted: number;
    countedBy: string;
  }): Promise<boolean> => {
    const product = auto?.product ?? selectedProduct;
    const qtyText = auto?.countQty ?? countQty;
    const unitMode = auto?.qtyUnitMode ?? qtyUnitMode;
    const unitRatio = auto ? auto.qtyUnitRatio : qtyUnitRatio;
    const rowsAlready = auto?.countRows ?? countRows;
    const countedAlready = auto?.alreadyCounted ?? alreadyCounted;
    const countedByName = auto?.countedBy ?? countedBy;
    const silent = Boolean(auto);
    const reportSaveProblem = (message: string) => {
      if (gunScanActiveRef.current) {
        gunStopMessageRef.current = message;
        return;
      }
      if (!silent) alert(message);
    };
    if (isViewer) {
      reportSaveProblem('Tài khoản admin chỉ được xem, không ghi số kiểm kê.');
      return false;
    }
    if (!product) return false;
    if (product.isOutside) {
      if (!product.outsideConfirmed) {
        if (!silent) alert('Mã ngoài danh mục cần xác nhận, quét lại hoặc nhập tay trước khi lưu.');
        return false;
      }
      if (!String(product.name || '').trim()) {
        if (!silent) alert('Vui lòng nhập tên sản phẩm!');
        return false;
      }
      if (!String(product.unit || '').trim()) {
        if (!silent) alert('Vui lòng nhập đơn vị tính!');
        return false;
      }
      if (!product.remembered) {
        if (!String(product.size || '').trim()) {
          if (!silent) alert('Vui lòng nhập size / phân loại!');
          return false;
        }
        if (parseOutsidePrice(product.price) === null) {
          if (!silent) alert('Vui lòng nhập giá hợp lệ!');
          return false;
        }
      }
    }
    if (qtyText === '') {
      if (!silent) alert('Vui lòng nhập số lượng kiểm kê thực tế!');
      return false;
    }
    if (isSaving) return false;
    const enteredVal = parseFloat(qtyText);
    if (!Number.isFinite(enteredVal)) {
      if (!silent) alert('Số lượng không hợp lệ!');
      return false;
    }

    const alts: { dvt: string; ratio: number | null; barcode?: string }[] = Array.isArray(product.altUnits)
      ? product.altUnits
      : [];
    const su = product.scannedUnit;
    const chosenAlt =
      unitMode !== 'base'
        ? alts.find((a) => a.dvt === unitMode && a.ratio)
          || (su?.dvt === unitMode && su?.ratio ? { dvt: su.dvt, ratio: Number(su.ratio) } : null)
          || (unitRatio ? { dvt: String(unitMode), ratio: unitRatio } : null)
        : null;
    const useAlt = !!(chosenAlt && chosenAlt.ratio && chosenAlt.dvt && chosenAlt.dvt !== product.unit);
    const baseQty = useAlt ? enteredVal * Number(chosenAlt!.ratio) : enteredVal;
    if (!Number.isFinite(baseQty)) {
      if (!silent) alert('Số lượng quy đổi không hợp lệ!');
      return false;
    }

    const inRecount = Boolean(recountActive);
    if (!silent && !inRecount && rowsAlready > 0) {
      const ok = confirm(
        `Mã này đã có ${rowsAlready} lượt đếm (tổng ${countedAlready} ${product.unit}` +
          `${countedByName ? `, bởi ${countedByName}` : ''}).\n\n` +
          `Chọn OK = CỘNG THÊM số vừa nhập.\nChọn Cancel = KHÔNG LƯU.\n\nMuốn thay số cũ thì nhờ Admin sửa ở Lịch sử.`
      );
      if (!ok) return false;
    }
    if (!silent && inRecount && rowsAlready > 0) {
      // Cảnh báo nhẹ: lần 1 đã có số — đây là lần kiểm lại (lưu riêng)
      const ok = confirm(
        `Kiểm lại khu «${recountActive!.locationLabel}».\n` +
          `Lần 1 đã có ${countedAlready} ${product.unit}` +
          `${countedByName ? ` (${countedByName})` : ''}.\n\n` +
          `OK = lưu vào lần kiểm lại (không sửa số lần 1).`
      );
      if (!ok) return false;
    }

    if (!silent && useAlt) {
      const ok = confirm(
        `Bạn đang nhập ${enteredVal} ${chosenAlt!.dvt} = ${baseQty} ${product.unit}.\nLưu theo đơn vị cơ sở ${product.unit}?`
      );
      if (!ok) return false;
    }

    setIsSaving(true);
    const locationTrimmed = inRecount ? recountActive!.location.trim() : location.trim();
    const isOutside = Boolean(product.isOutside);
    const name = String(product.name || '').trim();
    const unit = String(product.unit || 'Cái').trim() || 'Cái';
    const size = String(product.size || '').trim();
    const price = parseOutsidePrice(product.price);
    const code = String(product.barcode || product.maHang || '').trim();
    let saved = false;

    try {
      let result: { success?: boolean; error?: string };
      if (inRecount) {
        const payload: Record<string, unknown> = {
          action: isOutside ? 'saveOutside' : 'save',
          clientId: getClientId(
            `recount|${store}|${isOutside ? code : product.maHang}|${baseQty}|${locationTrimmed}|${userName}|${useAlt ? enteredVal : ''}`
          ),
          store,
          location: locationTrimmed,
          barcode: isOutside ? code : product.maHang,
          name: isOutside ? name : product.name,
          countQty: baseQty,
          maVach: isOutside ? code : product.barcode,
          unit: isOutside ? unit : product.unit,
          userName,
          size: isOutside ? size : '',
          price: isOutside ? price : null,
        };
        if (useAlt) {
          payload.enteredQty = enteredVal;
          payload.enteredDvt = chosenAlt!.dvt;
          payload.ratio = Number(chosenAlt!.ratio);
        }
        const res = await fetch('/api/recount', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        result = await res.json();
      } else if (isOutside) {
        const res = await fetch('/api/save-outside', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: getClientId(`outside|${store}|${code}|${name}|${baseQty}|${locationTrimmed}|${userName}`),
            store,
            location: locationTrimmed,
            barcode: code,
            name,
            countQty: baseQty,
            unit,
            userName,
            size,
            price,
          }),
        });
        result = await res.json();
      } else {
        const payload: Record<string, unknown> = {
          clientId: getClientId(`save|${store}|${product.maHang}|${baseQty}|${locationTrimmed}|${userName}|${useAlt ? enteredVal : ''}`),
          store,
          location: locationTrimmed,
          barcode: product.maHang,
          name: product.name,
          countQty: baseQty,
          maVach: product.barcode,
          unit: product.unit,
          userName,
        };
        if (useAlt) {
          payload.enteredQty = enteredVal;
          payload.enteredDvt = chosenAlt!.dvt;
          payload.ratio = Number(chosenAlt!.ratio);
        }
        const res = await fetch('/api/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        result = await res.json();
      }

      if (result.success) {
        saved = true;
        saveIdRef.current = null;
        saveLocationOption(store, locationTrimmed);
        const unitLabel = useAlt
          ? `${enteredVal} ${chosenAlt!.dvt} (= ${baseQty} ${unit})`
          : `${baseQty} ${unit}`;
        const prefix = inRecount
          ? isOutside
            ? 'Đã lưu kiểm lại (ngoài DM)'
            : 'Đã lưu kiểm lại'
          : isOutside
            ? 'Đã lưu ngoài DM'
            : 'Đã lưu';
        setLastSaved(`${prefix}: ${name} - SL: ${unitLabel}${locationTrimmed ? ` (Vị trí: ${locationTrimmed})` : ''}`);
        setRecentSavedList((prev) => [{ name, qty: baseQty, unit, time: new Date().toLocaleTimeString() }, ...prev.slice(0, 9)]);
        setSelectedProduct(null);
        setCountQty('');
        if (scanSessionRef.current) resumeCameraScan();
        else {
          gunPauseRef.current = false;
          setStep(2);
          playBeep();
          setTimeout(() => {
            searchInputRef.current?.focus();
            void drainGunQueueRef.current();
          }, 0);
        }
        if (!inRecount) loadProgress(store);
        void fetchHistory(viewSessionId);
      } else {
        const saveError = '❌ Lỗi từ server: ' + (result.error || 'không rõ');
        if (gunScanActiveRef.current) gunStopMessageRef.current = saveError;
        else alert(saveError);
      }
    } catch (err) {
      const netError = '❌ Lỗi mạng, không thể kết nối đến máy chủ!';
      if (gunScanActiveRef.current) gunStopMessageRef.current = netError;
      else alert(netError);
    }

    setIsSaving(false);
    return saved;
  };

  locationRef.current = location;
  recountActiveRef.current = Boolean(recountActive);

  autoSaveOneRef.current = async (product: any) => {
    if (onePcsZoneBlocked() || askZoneIfChanged(locationRef.current)) return false;
    const su = product?.scannedUnit;
    const useScannedAlt = Boolean(su?.ratio && su.dvt && su.dvt !== product.unit);
    return handleSave({
      product,
      countQty: '1',
      qtyUnitMode: useScannedAlt ? String(su.dvt) : 'base',
      qtyUnitRatio: useScannedAlt ? Number(su.ratio) : null,
      countRows: 0,
      alreadyCounted: 0,
      countedBy: '',
    });
  };

  // Chọn nhanh vị trí đã lưu trước đó cho kho hiện tại, hoặc gõ vị trí mới nếu chưa có / cần đổi
  const renderLocationField = (onEnterSave: () => void) => (
    <div className="mb-4">
      <label className="form-label fw-bold text-dark">
        📍 Vị trí lưu kho (kệ/dãy/tầng){recountActive ? ' — cố định khi kiểm lại' : ' - không bắt buộc'}:
      </label>
      {recountActive ? (
        <div className="form-control form-control-lg bg-warning-subtle border-warning fw-bold">
          {recountActive.locationLabel}
        </div>
      ) : !isNewLocation && locationOptions.length > 0 ? (
        <div className="d-flex gap-2">
          <select 
            className="form-select form-select-lg bg-light border-primary"
            value={location}
            onChange={(e) => {
              const next = e.target.value;
              setLocation(next);
              locationRef.current = next;
              if (scanQtyMode === 'one' && step === 2) askZoneIfChanged(next);
            }}
          >
            {locationOptions.map(loc => <option key={loc} value={loc}>{loc}</option>)}
          </select>
          <button 
            type="button" 
            className="btn btn-outline-primary fw-bold" 
            onClick={() => {
              setIsNewLocation(true);
              setLocation("");
              locationRef.current = "";
            }}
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
            onChange={(e) => {
              setLocation(e.target.value);
              locationRef.current = e.target.value;
            }} 
            onBlur={() => {
              if (scanQtyMode === 'one' && step === 2) askZoneIfChanged(locationRef.current);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              if (scanQtyMode === 'one' && step === 2) askZoneIfChanged(locationRef.current);
              onEnterSave();
            }}
            autoFocus={locationOptions.length > 0}
          />
          {locationOptions.length > 0 && (
            <button 
              type="button" 
              className="btn btn-outline-secondary fw-bold" 
              onClick={() => {
                const back = locationOptions[0];
                setIsNewLocation(false);
                setLocation(back);
                locationRef.current = back;
                if (scanQtyMode === 'one' && step === 2) askZoneIfChanged(back);
              }}
            >
              Hủy
            </button>
          )}
        </div>
      )}
    </div>
  );

  const patchHistory = async (id: number, body: Record<string, unknown>) => {
    const res = await fetch('/api/history', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, currentUser: userName, ...body }),
    });
    const result = await res.json();
    if (!result.success) throw new Error(result.error || 'Không cập nhật được');
    await fetchHistory();
    loadProgress(store);
  };

  const handleUpdateHistoryQty = async (id: number, currentQty: number) => {
    if (!isAdmin) return;
    const newQtyStr = prompt("Nhập số lượng thực tế MỚI để lưu lại:", currentQty.toString());
    if (newQtyStr === null || newQtyStr.trim() === "") return;

    const newQty = parseFloat(newQtyStr);
    if (isNaN(newQty)) return alert("Số lượng không hợp lệ!");

    try {
      await patchHistory(id, { newQty });
      alert("✅ Đã cập nhật số lượng thành công!");
    } catch (e: any) {
      alert("Lỗi: " + (e?.message || "kết nối máy chủ"));
    }
  };

  const openHistoryEdit = (id: number, mode: 'maHang' | 'location', seed: string) => {
    if (!isAdmin) return;
    setHistoryEdit({ id, mode, seed });
    setHistoryEditQ(seed || "");
    setHistoryEditHits([]);
  };

  const runHistoryProductSearch = (q: string) => {
    setHistoryEditQ(q);
    if (historyEditTimer.current) clearTimeout(historyEditTimer.current);
    if (q.trim().length < 2) {
      setHistoryEditHits([]);
      setHistoryEditSearching(false);
      return;
    }
    setHistoryEditSearching(true);
    const seq = ++historyEditSeq.current;
    historyEditTimer.current = setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q: q.trim(), store });
        if (viewSessionId) qs.set('sessionId', String(viewSessionId));
        const res = await fetch(`/api/search?${qs.toString()}`);
        const json = await res.json();
        if (seq !== historyEditSeq.current) return;
        setHistoryEditHits(Array.isArray(json.data) ? json.data : []);
      } catch {
        if (seq === historyEditSeq.current) setHistoryEditHits([]);
      }
      if (seq === historyEditSeq.current) setHistoryEditSearching(false);
    }, 200);
  };

  const applyHistoryMaHang = async (hit: { maHang: string; ten?: string; maVach?: string; dvt?: string }) => {
    if (!historyEdit) return;
    try {
      await patchHistory(historyEdit.id, {
        maHang: hit.maHang,
        ten: hit.ten || '',
        maVach: hit.maVach || '',
        dvt: hit.dvt || '-',
      });
      setHistoryEdit(null);
      alert("✅ Đã đổi mã hàng.");
    } catch (e: any) {
      alert("Lỗi: " + (e?.message || "không đổi được mã"));
    }
  };

  const applyHistoryLocation = async () => {
    if (!historyEdit || historyEdit.mode !== 'location') return;
    try {
      await patchHistory(historyEdit.id, { location: historyEditQ.trim() });
      if (historyEditQ.trim()) saveLocationOption(store, historyEditQ.trim());
      setHistoryEdit(null);
      alert("✅ Đã đổi vị trí.");
    } catch (e: any) {
      alert("Lỗi: " + (e?.message || "không đổi được vị trí"));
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

  const fetchExportPayload = async (sessionId: number | null, pinPrompt: string) => {
    const pinFree = isViewer || isKetoan;
    const pin = pinFree ? '' : prompt(pinPrompt) || '';
    if (!pinFree && !pin) return null;
    const sessionQs = sessionId ? `&sessionId=${sessionId}` : '';
    const res = await fetch(
      `/api/export?store=${encodeURIComponent(store)}${sessionQs}&pin=${encodeURIComponent(pin)}&user=${encodeURIComponent(userName)}`
    );
    const result = await res.json().catch(() => ({ success: false, error: `Máy chủ trả lỗi ${res.status}` }));
    if (!result.success) {
      alert('Lỗi xuất dữ liệu: ' + (result.error || res.statusText));
      return null;
    }
    return result;
  };

  const onHomeNxtkFile = async (file: File | null) => {
    if (!file) return;
    if (!store) return alert('Chọn kho trước khi import NXTK.');
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseNxtkWorkbook(buf, store);
      setNxtkByMa(parsed.byMa);
      setNxtkHint(
        `NXTK: ${parsed.skuCount} mã · ${parsed.rowCount} dòng (${parsed.storeLabelInFile}). Cột Nghi vấn sẽ có khi xuất Báo cáo Excel.`
      );
    } catch (e) {
      setNxtkByMa({});
      setNxtkHint('');
      alert(e instanceof Error ? e.message : 'Không đọc được file NXTK.');
    }
  };

  const handleExportReport = async (sessionId: number | null = null) => {
    setIsExporting(true);
    try {
      const result = await fetchExportPayload(sessionId, 'Nhập mã PIN quản trị để xuất báo cáo:');
      if (!result) {
        setIsExporting(false);
        return;
      }

      const rows = result.data || [];
      const counts = result.counts || [];
      const nghiVanByMa =
        Object.keys(nxtkByMa).length > 0
          ? buildNghiVanMap(
              rows.map((r: { maHang: string; dvt: string; slHeThong: number; slThucTe: number | null; trangThai: string }) => ({
                maHang: r.maHang,
                dvt: r.dvt,
                slHeThong: r.slHeThong,
                slThucTe: r.slThucTe,
                trangThai: r.trangThai,
              })),
              nxtkByMa,
              collectEnteredDvtsByMa(counts)
            )
          : {};

      const { workbook, fileName } = buildReportWorkbook({
        storeLabel: displayStoreName(store),
        session: result.session,
        rows,
        counts,
        summary: result.summary,
        nghiVanByMa,
      });
      downloadWorkbook(workbook, fileName);
    } catch (e) {
      alert('Lỗi mạng khi xuất báo cáo!');
      console.error(e);
    }
    setIsExporting(false);
  };

  /** Biên bản kiểm kê theo chi nhánh — file tổng (có thể rất dài). Ưu tiên in theo vị trí trên ZonePanel. */
  const handleExportBienBan = async (sessionId: number | null = null) => {
    if (
      !confirm(
        'Đây là biên bản CẢ CHI NHÁNH — có thể dài hàng trăm trang.\n\nĐể ký A4 theo từng vị trí: dùng nút «In biên bản A4» trong panel Khu / vị trí.\n\nVẫn xuất Excel cả chi nhánh?'
      )
    ) {
      return;
    }
    setIsExporting(true);
    try {
      const result = await fetchExportPayload(sessionId, 'Nhập mã PIN quản trị để xuất biên bản kiểm kê:');
      if (!result) {
        setIsExporting(false);
        return;
      }

      const { workbook, fileName } = buildBienBanWorkbook({
        storeLabel: displayStoreName(store),
        session: result.session,
        rows: result.data || [],
        counts: result.counts || [],
        summary: result.summary,
      });
      downloadWorkbook(workbook, fileName);
    } catch (e) {
      alert('Lỗi mạng khi xuất biên bản!');
      console.error(e);
    }
    setIsExporting(false);
  };

  // Đợt đã chốt chỉ để xem (database cũng chặn ghi); chỉ đợt đang mở mới sửa/xóa được
  const viewingClosed = viewSessionId !== null && sessionPast.some((s: any) => s.id === viewSessionId);
  const canEditHistory = isAdmin && !viewingClosed;
  const reportSessions: SessionOpt[] = sessionOptionsFromApi({
    current: sessionCurrent,
    past: sessionPast,
  });
  const reportSessionIsOpen = Boolean(sessionCurrent && reportSessionId === sessionCurrent.id);
  const exportSessionId = reportSessionId || viewSessionId || sessionCurrent?.id || sessionPast[0]?.id || null;

  const displayedHistory = historyList.filter((item) => {
    if (historyCatalogScope === 'in' && item.ngoaiDanhMuc) return false;
    if (historyCatalogScope === 'out' && !item.ngoaiDanhMuc) return false;
    const term = historySearchTerm.toLowerCase().trim();
    const userTerm = historyUserFilter.toLowerCase().trim();
    const user = String(item.userName || "").toLowerCase();
    if (userTerm && !user.includes(userTerm)) return false;
    if (!term) return true;

    const termCode = term.replace(/[^a-z0-9]/g, '');
    let maVach = String(item.maVach || "").toLowerCase().trim();
    if (maVach.endsWith('.0')) maVach = maVach.slice(0, -2);
    const maVachClean = maVach.replace(/[^a-z0-9]/g, '');
    const maHang = String(item.maHang || "").toLowerCase();
    const tenHang = String(item.tenHang || "").toLowerCase();
    const loc = String(item.location || "").toLowerCase();

    return (
      maHang.includes(term) ||
      maHang.includes(termCode) ||
      maVachClean.includes(termCode) ||
      (termCode.length >= 4 && maVachClean.endsWith(termCode)) ||
      tenHang.includes(term) ||
      loc.includes(term)
    );
  });

  return (
    <div className="container-fluid bg-light min-vh-100 py-2 py-md-4 px-2 px-md-3">
      {/* LỚP PHỦ TOÀN MÀN HÌNH KHI QUÉT MÃ - luôn có nút thoát / nhập tay / chụp ảnh dự phòng */}
      {isScanningLive && (
        <BarcodeScanner
          onDetected={handleScanDetected}
          onClose={stopScanner}
          onManual={handleScanManual}
        />
      )}

      <div className="container px-0 px-sm-2" style={{ maxWidth: '1200px' }}>
        {loadError && (
          <div className="alert alert-danger fw-bold shadow-sm">
            Lỗi: {loadError}
          </div>
        )}
        
        {step > 0 && (
          <div className="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom bg-white p-2 p-md-3 rounded-3 shadow-sm sticky-top" style={{ zIndex: 1020, top: 0 }}>
            <div className="min-w-0">
              <div className="text-primary fw-bold m-0 text-truncate" style={{ fontSize: '1rem' }}>Kiểm kê kho</div>
              <span className="text-muted small text-truncate d-block">
                {store ? <strong className="text-success">{displayStoreName(store)}</strong> : 'Chọn kho'}
                {userName ? <> · {userName}</> : null}
              </span>
            </div>
            <div className="d-flex align-items-center gap-2 flex-shrink-0">
              {isAdmin && <span className="badge bg-danger d-none d-sm-inline">Admin</span>}
              {isViewer && <span className="badge bg-secondary d-none d-sm-inline">Chỉ xem</span>}
              {isKetoan && <span className="badge bg-info text-dark d-none d-sm-inline">Kế toán</span>}
              <button className="btn btn-outline-danger btn-sm fw-bold" onClick={handleLogout}>Thoát</button>
            </div>
          </div>
        )}

        {step > 0 && (canViewAll || isKetoan) && <ToolNav current="/" />}
        {step > 0 && !canViewAll && !isKetoan && (
          <div className="mb-3">
            <a href="/huong-dan#kiem-ke" className="btn btn-outline-secondary btn-sm fw-bold">
              Hướng dẫn đếm hàng
            </a>
          </div>
        )}
        {(canViewAll || isKetoan) && step > 0 && (
          <div className="d-flex flex-wrap gap-2 mb-3">
            {canViewAll && (
              <button
                type="button"
                className="btn btn-outline-primary fw-bold"
                disabled={isExporting || !store}
                onClick={() => {
                  if (exportSessionId) handleExportReport(exportSessionId);
                  else alert('Chưa có đợt kiểm kê để xuất báo cáo.');
                }}
              >
                {isExporting ? 'Đang xuất…' : 'Excel chênh lệch'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline-dark fw-bold"
              disabled={isExporting || !store}
              onClick={() => {
                if (exportSessionId) handleExportBienBan(exportSessionId);
                else alert('Chưa có đợt kiểm kê để xuất biên bản.');
              }}
            >
              {isExporting ? 'Đang xuất…' : 'Biên bản cả CN'}
            </button>
          </div>
        )}

        {fromOrderApp && (
          <div className="alert alert-info border-0 shadow-sm mb-3 fw-bold py-2 small">
            Từ app đơn hàng · {userName || '...'} · {store ? displayStoreName(store) : '...'}
          </div>
        )}

        {/* BƯỚC 0: ĐĂNG NHẬP */}
        {step === 0 && (
          <div className="row justify-content-center mt-3 mt-md-5">
            <div className="col-12 col-md-6">
              <div className="card p-3 p-md-5 shadow border-0 rounded-4 bg-white">
                <h3 className="text-center text-primary mb-4 fw-bold">Đăng nhập kiểm kê</h3>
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
          <div className="row justify-content-center mt-3 mt-md-5">
            <div className="col-12 col-md-6">
              <div className="card p-3 p-md-5 shadow border-0 rounded-4 bg-white">
                <h4 className="text-center text-secondary mb-4 fw-bold">Chọn kho kiểm kê</h4>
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
                      setReportSessionId(null);
                      setViewSessionId(null);
                      setProgress(null);
                      setLastSaved("");
                      setRecentSavedList([]);
                      loadProgress(store); 
                      loadSessions(store);
                      const opts = loadLocationOptions(store);
                      setLocationOptions(opts);
                      setLocation(opts[0] || "");
                      locationRef.current = opts[0] || "";
                      confirmedLocationRef.current = (opts[0] || "").trim();
                      zoneAskRef.current = null;
                      setZoneAsk(null);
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
          <div className="d-flex flex-column gap-3 gap-md-4">
            <div className="card p-3 p-md-4 shadow border-0 rounded-4 bg-white">
              <div className="d-flex justify-content-between align-items-center mb-3 gap-2 flex-wrap">
                <h5 className="text-primary fw-bold m-0">📋 Lịch sử đã scan</h5>
                <div className="d-flex gap-2">
                  <button
                    className="btn btn-sm btn-outline-secondary fw-bold"
                    onClick={() => void fetchHistory(viewSessionId)}
                    disabled={loadingHistory}
                  >
                    {loadingHistory ? '⏳' : '↻ Làm mới'}
                  </button>
                  <button className="btn btn-sm btn-outline-info fw-bold" onClick={() => {
                    const sid = sessionCurrent ? null : exportSessionId;
                    setViewSessionId(sid);
                    setStep(5);
                    fetchHistory(sid);
                    setHistorySearchTerm("");
                    setHistoryUserFilter("");
                  }}>Xem đầy đủ</button>
                </div>
              </div>
              <div className="small text-muted mb-2">
                {loadingHistory
                  ? 'Đang tải lịch sử đã đếm…'
                  : historyTotal > 0
                    ? `Đã đếm ${historyTotal} dòng${historyList.length !== historyTotal ? ` · đang hiện ${historyList.length}` : ''}.`
                    : 'Chưa có dòng đã scan. Quét mã ở khung chức năng bên dưới.'}
              </div>
              {historyList.length === 0 && !loadingHistory ? (
                <div className="text-muted small text-center py-3 bg-light rounded-3 border">Chưa có lịch sử đã scan.</div>
              ) : (
                <div className="table-responsive border rounded-3" style={{ maxHeight: 280, overflowY: 'auto' }}>
                  <table className="table table-sm table-hover align-middle mb-0">
                    <thead className="table-light sticky-top">
                      <tr>
                        <th>Thời gian</th>
                        <th>Vị trí</th>
                        <th>Mã</th>
                        <th>Tên</th>
                        <th className="text-end">SL</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyList.map((item) => (
                        <tr key={item.id}>
                          <td><small className="text-muted">{item.time}</small></td>
                          <td><small>{item.location || '—'}</small></td>
                          <td><strong className="text-primary">{item.maHang}</strong></td>
                          <td className="small">{item.tenHang}</td>
                          <td className="text-end fw-bold">{item.slThucTe}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

          <div className="row g-3 g-md-4">
            <div className="col-lg-7">
              <div className="card p-3 p-md-4 shadow border-0 rounded-4 bg-white h-100">
                <div className="d-flex justify-content-between align-items-center mb-3 gap-2 flex-wrap">
                  <h5 className="text-primary fw-bold m-0">🔍 Quét / tìm hàng</h5>
                  <div className="d-flex gap-2">
                    <button className="btn btn-sm btn-outline-secondary" onClick={() => setStep(1)}>Đổi kho</button>
                  </div>
                </div>

                {lastSaved && <div className="alert alert-success py-2 small fw-bold shadow-sm mb-3">🔔 {lastSaved}</div>}

                {recountActive && (
                  <div className="alert alert-warning py-2 small mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div>
                      <strong>🔍 Đang kiểm lại:</strong> {recountActive.locationLabel}
                      <span className="text-muted"> — quét mã trong khu này; số lưu riêng, không sửa lần 1.</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-dark fw-bold"
                      onClick={() => setRecountActive(null)}
                    >
                      Thoát chế độ kiểm lại
                    </button>
                  </div>
                )}

                {!loadingSession && !sessionCurrent && (
                  <div className="alert alert-warning fw-bold mb-3">
                    ⚠️ Kho này chưa có đợt kiểm kê đang mở (hoặc đã chốt số), nên chưa thể nhập số liệu.
                    {isAdmin ? " Bấm “Mở đợt kiểm kê” ở khung bên phải." : isViewer ? " Bạn đang ở chế độ chỉ xem." : " Hãy nhờ Admin mở đợt kiểm kê (lấy tồn kho) trước."}
                  </div>
                )}

                <div className="mb-3">
                  <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
                    <span className="fw-bold text-dark">Chế độ quét:</span>
                    <button
                      type="button"
                      className={`btn btn-sm fw-bold ${scanQtyMode === 'one' ? 'btn-primary' : 'btn-outline-primary'}`}
                      onClick={() => chooseScanQtyMode('one')}
                    >
                      1 pcs
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm fw-bold ${scanQtyMode === 'many' ? 'btn-primary' : 'btn-outline-primary'}`}
                      onClick={() => chooseScanQtyMode('many')}
                    >
                      nhiều pcs
                    </button>
                  </div>
                  <div className="small text-muted mb-2">
                    {scanQtyMode === 'one'
                      ? `1 pcs: quét xong lưu SL 1 vào khu «${zoneLabel(confirmedLocationRef.current)}» và quét tiếp. Không hỏi số lượng. Chỉ hỏi khi đổi khu / vị trí.`
                      : 'nhiều pcs: quét xong thì nhập số lượng như hiện tại.'}
                  </div>
                  {zoneAsk && scanQtyMode === 'one' && (
                    <div className="alert alert-warning mb-3" role="alertdialog" aria-labelledby="zone-ask-title">
                      <div id="zone-ask-title" className="fw-bold">Đổi khu / vị trí?</div>
                      <div>
                        Bạn đổi từ «{zoneLabel(zoneAsk.from)}» sang «{zoneLabel(zoneAsk.to)}».
                        Xác nhận khu mới trước khi các lần quét 1 pcs lưu vào đây.
                      </div>
                      <div className="d-flex flex-wrap gap-2 mt-2">
                        <button type="button" className="btn btn-warning fw-bold" onClick={confirmNewZone}>
                          Xác nhận khu mới
                        </button>
                        <button type="button" className="btn btn-outline-dark fw-bold" onClick={keepOldZone}>
                          Giữ khu cũ
                        </button>
                      </div>
                    </div>
                  )}
                  {renderLocationField(() => searchInputRef.current?.focus())}
                  {scanStopMessage && (
                    <div className="alert alert-danger fw-bold mb-3" role="alert" data-scan-stop="1">
                      Dừng scan: {scanStopMessage}
                    </div>
                  )}
                  <label className="form-label fw-bold text-dark">Nhập mã hàng, mã vạch hoặc tên sản phẩm:</label>
                  <input 
                    ref={searchInputRef}
                    type="text" 
                    className="form-control form-control-lg bg-light border-primary" 
                    placeholder="Súng mã vạch: quét rồi Enter. Hoặc gõ mã / 6 số cuối..." 
                    value={searchQuery} 
                    onChange={handleSearch}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      enqueueGunScan(e.currentTarget.value);
                    }}
                    autoComplete="off"
                    disabled={loadingSession}
                  />
                </div>

                {isSearching && searchResults.length === 0 && (
                  <div className="text-muted small mb-2">⏳ Đang tìm...</div>
                )}
                {!isSearching && searchQuery.trim().length >= 2 && searchResults.length === 0 && !loadError && (
                  <div className="mb-2">
                    <div className="text-muted small mb-2">Không tìm thấy trong danh mục.</div>
                    <button
                      type="button"
                      className="btn btn-outline-warning btn-sm fw-bold"
                      disabled={!sessionCurrent}
                      onClick={() => {
                        const typed = searchQuery.trim();
                        openProduct({ code: typed }).then((result) => {
                          if (result === 'missing') askMissingCode(typed);
                        });
                      }}
                    >
                      Nhập ngoài danh mục với mã này
                    </button>
                  </div>
                )}

                {pendingConfirm && (
                  <div className="alert alert-warning border-warning mb-3">
                    <div className="fw-bold mb-2">
                      {pendingConfirm.kind === 'missing'
                        ? `Không thấy mã ${pendingConfirm.code} trong danh mục.`
                        : pendingConfirm.kind === 'catalog-out'
                          ? `Mã ${pendingConfirm.code} là hàng ngoài danh mục.`
                          : `Mã ${pendingConfirm.code} có trong danh mục nhưng tồn kho đợt này là 0 hoặc không có dòng tồn.`}
                    </div>
                    <div className="small mb-2">
                      Xác nhận để nhập tiếp, hoặc quét lại, hoặc nhập tay. Chưa lưu mã này.
                    </div>
                    <div className="d-flex flex-wrap gap-2">
                      <button type="button" className="btn btn-warning fw-bold" onClick={acceptPendingConfirm}>Xác nhận</button>
                      <button type="button" className="btn btn-outline-primary fw-bold" onClick={rescanPendingCode}>Quét lại</button>
                      <button type="button" className="btn btn-outline-secondary fw-bold" onClick={typePendingCodeByHand}>Nhập tay</button>
                    </div>
                  </div>
                )}

                {scanSession && barcodeCandidates.length > 0 && (
                  <div className="d-flex gap-2 mb-2">
                    <button type="button" className="btn btn-outline-secondary fw-bold" onClick={stopScanSession}>Hủy scan</button>
                    <button type="button" className="btn btn-outline-primary fw-bold" onClick={resumeCameraScan}>Bỏ qua</button>
                  </div>
                )}

                {barcodeCandidates.length > 0 && (
                  <div className="alert alert-warning border-warning mb-3">
                    <div className="fw-bold mb-2">Mã vạch trùng {barcodeCandidates.length} sản phẩm — chọn đúng mã:</div>
                    <ul className="list-group">
                      {barcodeCandidates.map((item: any) => (
                        <li
                          key={item.maHang}
                          className="list-group-item list-group-item-action py-3 px-3"
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            setBarcodeCandidates([]);
                            selectProduct({ maHang: item.maHang });
                          }}
                        >
                          <strong className="text-primary">{item.name}</strong>
                          {item.inStock && <span className="badge bg-success ms-2">Có trong tồn đợt</span>}
                          <br />
                          <small className="text-muted">
                            Mã hàng: <strong>{item.maHang}</strong> · ĐVT: {item.unit || '-'}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </div>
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
                            <strong className="text-primary fs-6">{item.ten}</strong>
                            {item.catalogKind === 'out' && (
                              <span className="badge bg-warning text-dark ms-2">Ngoài danh mục</span>
                            )}
                            <br/>
                            <small className="text-muted">
                              Mã hàng: <strong>{item.maHang}</strong> | Mã vạch: <strong>{item.maVach || "—"}</strong>
                            </small>
                          </div>
                          <span className="badge bg-info text-dark fs-6">ĐVT: {item.dvt || "-"}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="d-grid gap-2 mt-3">
                  <button 
                    className={`btn ${isScanningLive ? 'btn-danger' : 'btn-success'} py-3 fw-bold shadow-sm`} 
                    onClick={toggleLiveCamera}
                    disabled={!sessionCurrent && !isScanningLive}
                  >
                    {isScanningLive ? "Tắt camera" : "📷 Quét mã vạch"}
                  </button>
                  <div className="small text-muted text-center">
                    Camera và súng mã vạch dùng chung chế độ 1 pcs / nhiều pcs. Bỏ qua để không lưu mã vừa quét. Hủy scan để nhập tay.
                  </div>
                </div>
              </div>
            </div>

            <div className="col-lg-5">
              {/* ĐỢT KIỂM KÊ: chỉ Phuong thấy khối quản trị đợt */}
              <div className={`card p-3 p-md-4 shadow border-0 rounded-4 bg-white mb-3 mb-md-4 ${canViewAll ? '' : 'd-none'}`}>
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
                        <a className="btn btn-outline-success btn-sm fw-bold" href="/cap-nhat-ban">
                          Cập nhật tồn sổ từ sổ bán hàng
                        </a>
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
                      <div className="text-muted small fw-bold">Chế độ chỉ xem: không mở đợt.</div>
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
                              {canViewAll && (
                                <button className="btn btn-outline-primary btn-sm fw-bold" onClick={() => handleExportReport(s.id)} disabled={isExporting}>📥 Báo cáo</button>
                              )}
                              {(canViewAll || isKetoan) && (
                                <button className="btn btn-outline-dark btn-sm fw-bold" onClick={() => handleExportBienBan(s.id)} disabled={isExporting}>📄 Biên bản CN</button>
                              )}
                              <button className="btn btn-outline-info btn-sm fw-bold" onClick={() => { setViewSessionId(s.id); setHistorySearchTerm(""); setHistoryUserFilter(""); setStep(5); fetchHistory(s.id); }}>📋 Xem</button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="card p-3 p-md-4 shadow border-0 rounded-4 bg-white mb-3 mb-md-4">
                <h5 className="text-success fw-bold mb-3">📊 Tiến độ đợt đang kiểm</h5>
                {(canViewAll || isKetoan) && reportSessions.length > 0 && (
                  <div className="mb-3">
                    <label className="form-label fw-bold small mb-1">Kỳ kiểm kê cho báo cáo / biên bản</label>
                    <select
                      className="form-select"
                      value={exportSessionId ?? ''}
                      onChange={(e) => {
                        const id = e.target.value ? Number(e.target.value) : null;
                        setReportSessionId(id);
                        if (id && sessionCurrent && id === sessionCurrent.id) setViewSessionId(null);
                        else if (id && sessionPast.some((s: { id: number }) => s.id === id)) setViewSessionId(id);
                      }}
                    >
                      {reportSessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {sessionOptionLabel(s)}
                        </option>
                      ))}
                    </select>
                    <div className="form-text">Chọn kỳ đang mở hoặc kỳ đã chốt — mọi báo cáo / biên bản dùng kỳ này.</div>
                  </div>
                )}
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
                    
                    {(canViewAll || isKetoan) && (
                      <>
                        {canViewAll && (
                          <>
                            <div className="mb-2">
                              <label className="form-label small fw-bold mb-1">
                                Import NXTK (tuỳ chọn) → cột Nghi vấn trên báo cáo Excel
                              </label>
                              <input
                                type="file"
                                className="form-control form-control-sm"
                                accept=".xlsx,.xls"
                                onChange={(e) => onHomeNxtkFile(e.target.files?.[0] || null)}
                              />
                              {nxtkHint && <div className="small text-success fw-bold mt-1">{nxtkHint}</div>}
                            </div>
                            <button
                              className="btn btn-outline-primary w-100 fw-bold py-2 mb-2"
                              onClick={() => handleExportReport(exportSessionId)}
                              disabled={isExporting}
                            >
                              {isExporting ? '⏳ ĐANG XUẤT FILE EXCEL...' : '📥 TẢI BÁO CÁO CHÊNH LỆCH (EXCEL)'}
                            </button>
                          </>
                        )}
                        <a className="btn btn-dark w-100 fw-bold py-2 mb-2" href="/bien-ban">
                          📋 BIÊN BẢN MẪU K9 (GIẢI TRÌNH + XUẤT Excel/PDF)
                        </a>
                        <button
                          className="btn btn-outline-dark w-100 fw-bold py-2 mb-2"
                          onClick={() => handleExportBienBan(exportSessionId)}
                          disabled={isExporting}
                        >
                          {isExporting ? '⏳ ĐANG XUẤT BIÊN BẢN...' : '📄 BIÊN BẢN CẢ CHI NHÁNH (EXCEL CŨ)'}
                        </button>
                        <div className="small text-muted mb-2">
                          Ưu tiên <strong>mẫu K9</strong> (nhập giải trình rồi xuất/in). Ký nhanh theo vị trí: panel Khu /
                          vị trí → In biên bản A4. Các thẻ khác nằm ở thanh nhóm phía trên.
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div className="text-center text-muted small mb-3">
                      {sessionCurrent ? 'Chưa có dữ liệu tiến độ.' : 'Chưa có đợt kiểm kê đang mở.'}
                    </div>
                    {(canViewAll || isKetoan) && exportSessionId && (
                      <>
                        {canViewAll && (
                          <button
                            className="btn btn-outline-primary w-100 fw-bold py-2 mb-2"
                            onClick={() => handleExportReport(exportSessionId)}
                            disabled={isExporting}
                          >
                            {isExporting ? '⏳ ĐANG XUẤT FILE EXCEL...' : '📥 TẢI BÁO CÁO CHÊNH LỆCH (EXCEL)'}
                          </button>
                        )}
                        <a className="btn btn-dark w-100 fw-bold py-2 mb-2" href="/bien-ban">
                          📋 BIÊN BẢN MẪU K9 (GIẢI TRÌNH + XUẤT Excel/PDF)
                        </a>
                        <button
                          className="btn btn-outline-dark w-100 fw-bold py-2 mb-2"
                          onClick={() => handleExportBienBan(exportSessionId)}
                          disabled={isExporting}
                        >
                          {isExporting ? '⏳ ĐANG XUẤT BIÊN BẢN...' : '📄 BIÊN BẢN CẢ CHI NHÁNH (EXCEL CŨ)'}
                        </button>
                        <div className="small text-muted mb-2">Các thẻ phân tích, cấn trừ, MISA nằm ở thanh nhóm phía trên.</div>
                      </>
                    )}
                  </>
                )}
              </div>

              <div className="card p-3 p-md-4 shadow border-0 rounded-4 bg-white">
                <h6 className="text-secondary fw-bold mb-3">🕒 Vừa lưu gần đây</h6>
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

            {(sessionCurrent || viewSessionId || sessionPast[0] || reportSessionId) && (
              <ZonePanel
                store={store}
                storeLabel={displayStoreName(store)}
                sessionId={exportSessionId}
                sessions={reportSessions}
                onSessionChange={(id) => {
                  setReportSessionId(id);
                  if (id && sessionCurrent && id === sessionCurrent.id) setViewSessionId(null);
                  else if (id) setViewSessionId(id);
                }}
                canExportSlip
                canEdit={Boolean(isAdmin && reportSessionIsOpen)}
                canRecount={Boolean(!isViewer && reportSessionIsOpen)}
                userName={userName}
                suggestedLocations={locationOptions}
                activeRecountLocation={recountActive?.location ?? null}
                onStartRecount={(loc, label) => {
                  setRecountActive({ location: loc, locationLabel: label });
                  recountActiveRef.current = true;
                  setLocation(loc);
                  adoptConfirmedZone(loc);
                  setIsNewLocation(false);
                  setStep(2);
                }}
                onStopRecount={() => {
                  setRecountActive(null);
                  recountActiveRef.current = false;
                  adoptConfirmedZone(locationRef.current);
                }}
              />
            )}
          </div>
        )}

        {/* BƯỚC 3: NHẬP SỐ LƯỢNG (cả trong DM + ngoài DM) */}
        {step === 3 && selectedProduct && (
          <div className="row justify-content-center">
            <div className="col-12 col-md-8">
              <div className="card p-3 p-md-4 shadow border-0 rounded-4 bg-white">
                <h4 className={`fw-bold mb-3 border-bottom pb-2 ${selectedProduct.isOutside ? 'text-warning' : 'text-primary'}`}>
                  {selectedProduct.isOutside
                    ? selectedProduct.remembered
                      ? 'Ngoài danh mục — nhập số lượng'
                      : 'Ngoài danh mục — nhập tên, size, giá & số lượng'
                    : 'Xác nhận số lượng thực tế'}
                </h4>
                {scanStopMessage && (
                  <div className="alert alert-danger fw-bold mb-3" role="alert" data-scan-stop="1">
                    Dừng scan: {scanStopMessage}
                  </div>
                )}

                {selectedProduct.scannedUnit?.ratio && selectedProduct.scannedUnit.dvt !== selectedProduct.unit && (
                  <div className="alert alert-warning fw-bold py-2">
                    ⚠️ Mã vừa quét là mã của đơn vị <u>{selectedProduct.scannedUnit.dvt}</u>
                    {' '}(1 {selectedProduct.scannedUnit.dvt} = {selectedProduct.scannedUnit.ratio} {selectedProduct.unit}).
                    Chọn đơn vị nhập bên dưới; hệ thống sẽ quy đổi về <u>{selectedProduct.unit}</u> trước khi lưu.
                  </div>
                )}
                {!selectedProduct.scannedUnit && Array.isArray(selectedProduct.altUnits) && selectedProduct.altUnits.length > 0 && (
                  <div className="alert alert-info fw-bold py-2">
                    Mã này có đơn vị hộp/thùng. Có thể nhập theo ĐVT phụ bên dưới (sẽ quy đổi về <u>{selectedProduct.unit}</u>).
                  </div>
                )}
                {countRows > 0 && (
                  <div className="alert alert-info fw-bold py-2">
                    Mã này đã có <u>{countRows}</u> lượt đếm (tổng {alreadyCounted} {selectedProduct.unit}
                    {countedBy ? <> · {countedBy}</> : null}). Bấm Lưu sẽ <u>cộng thêm</u>; muốn thay số thì nhờ Admin sửa ở Lịch sử.
                  </div>
                )}
                
                <div className="row mb-3 g-2">
                  <div className="col-12 col-sm-7">
                    <p className="mb-1"><strong>Mã:</strong> <span className="text-success fw-bold">{selectedProduct.barcode || selectedProduct.maHang}</span></p>
                    {!selectedProduct.isOutside && (
                      <>
                        <p className="mb-1"><strong>Mã hàng:</strong> {selectedProduct.maHang}</p>
                        <p className="mb-1"><strong>Danh mục:</strong> {selectedProduct.catalogKind === 'out' ? 'Ngoài danh mục' : 'Trong danh mục'}</p>
                        <p className="mb-1"><strong>ĐVT:</strong> <span className="text-info fw-bold">{selectedProduct.unit}</span></p>
                      </>
                    )}
                  </div>
                  
                  <div className="col-12 col-sm-5">
                    <div className="p-3 bg-light border border-info rounded-3 h-100 d-flex flex-column justify-content-center shadow-sm">
                      {!selectedProduct.isOutside && (
                        <div className="d-flex justify-content-between align-items-center mb-2">
                          <span className="text-muted fw-bold small">
                            TỒN {selectedProduct.catalogKind === 'out' ? '(ngoài DM)' : 'HỆ THỐNG'}:
                          </span>
                          <span className="text-danger fw-bold fs-5">{selectedProduct.sysQty}</span>
                        </div>
                      )}
                      <div className={`d-flex justify-content-between align-items-center ${selectedProduct.isOutside ? '' : 'border-top pt-2 mt-1'}`}>
                        <span className="text-secondary fw-bold small">ĐÃ KIỂM:</span>
                        {loadingCounted ? (
                          <span className="spinner-border spinner-border-sm text-primary" role="status"></span>
                        ) : (
                          <span className="text-primary fw-bold fs-4">{alreadyCounted}</span>
                        )}
                      </div>
                      {alreadyCounted > 0 && countedBy && (
                        <div className="text-end mt-1">
                          <span className="badge bg-warning text-dark small shadow-sm">Bởi: {countedBy}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {selectedProduct.isOutside && !selectedProduct.remembered ? (
                  <div className="mb-3">
                    <label className="form-label fw-bold">Tên sản phẩm</label>
                    <input
                      type="text"
                      className="form-control form-control-lg bg-light"
                      value={selectedProduct.name}
                      onChange={(e) => setSelectedProduct({ ...selectedProduct, name: e.target.value })}
                      placeholder="Nhập tên hàng ngoài danh mục"
                      autoFocus
                    />
                    <label className="form-label fw-bold mt-3">Size / phân loại</label>
                    <input
                      type="text"
                      className="form-control form-control-lg bg-light"
                      value={selectedProduct.size || ''}
                      onChange={(e) => setSelectedProduct({ ...selectedProduct, size: e.target.value })}
                      placeholder="Ví dụ: size 6, 2.200, loại 1 lớp"
                    />
                    <label className="form-label fw-bold mt-3">Giá</label>
                    <input
                      type="number"
                      className="form-control form-control-lg bg-light"
                      value={selectedProduct.price ?? ''}
                      onChange={(e) => setSelectedProduct({ ...selectedProduct, price: e.target.value })}
                      placeholder="Nhập giá"
                      inputMode="decimal"
                      min="0"
                      step="any"
                    />
                    <label className="form-label fw-bold mt-3">Đơn vị tính</label>
                    <input
                      type="text"
                      className="form-control form-control-lg bg-light"
                      value={selectedProduct.unit}
                      onChange={(e) => setSelectedProduct({ ...selectedProduct, unit: e.target.value })}
                    />
                  </div>
                ) : selectedProduct.isOutside && selectedProduct.remembered ? (
                  <div className="mb-3 bg-light p-3 rounded-3 border">
                    <h5 className="text-dark fw-bold mb-1">
                      {selectedProduct.name}
                      <span className="badge bg-warning text-dark ms-2 fs-6">Ngoài danh mục</span>
                    </h5>
                    <div className="small text-muted">
                      Size: <strong>{selectedProduct.size || '—'}</strong>
                      {' · '}
                      Giá: <strong>{formatOutsidePrice(parseOutsidePrice(selectedProduct.price)) || '—'}</strong>
                      {' · '}
                      ĐVT: <strong>{selectedProduct.unit}</strong>
                    </div>
                    <div className="small text-muted mt-1">Mã này đã nhập lần trước. Chỉ cần nhập số lượng.</div>
                  </div>
                ) : (
                  <div className="mb-3 bg-light p-3 rounded-3 border">
                    <h5 className="text-dark fw-bold mb-0">
                      {selectedProduct.name}
                      {selectedProduct.catalogKind === 'out' && (
                        <span className="badge bg-warning text-dark ms-2 fs-6">Ngoài danh mục</span>
                      )}
                    </h5>
                  </div>
                )}

                <div className="mb-4">
                  <label className="form-label fw-bold fs-5 text-success">📦 Số lượng thực tế:</label>
                  {(() => {
                    const alts: { dvt: string; ratio: number | null }[] = [];
                    const seen = new Set<string>();
                    const pushAlt = (dvt?: string, ratio?: number | null) => {
                      const d = String(dvt || '').trim();
                      const r = ratio == null ? NaN : Number(ratio);
                      if (!d || d === selectedProduct.unit || !Number.isFinite(r) || r <= 0 || seen.has(d)) return;
                      seen.add(d);
                      alts.push({ dvt: d, ratio: r });
                    };
                    (selectedProduct.altUnits || []).forEach((u: any) => pushAlt(u.dvt, u.ratio));
                    if (selectedProduct.scannedUnit) pushAlt(selectedProduct.scannedUnit.dvt, selectedProduct.scannedUnit.ratio);
                    if (!alts.length) return null;
                    return (
                      <div className="d-flex flex-wrap gap-2 mb-2">
                        <button
                          type="button"
                          className={`btn ${qtyUnitMode === 'base' ? 'btn-success' : 'btn-outline-secondary'} fw-bold`}
                          onClick={() => { setQtyUnitMode('base'); setQtyUnitRatio(null); }}
                        >
                          {selectedProduct.unit}
                        </button>
                        {alts.map((a) => (
                          <button
                            key={a.dvt}
                            type="button"
                            className={`btn ${qtyUnitMode === a.dvt ? 'btn-warning' : 'btn-outline-secondary'} fw-bold`}
                            onClick={() => { setQtyUnitMode(a.dvt); setQtyUnitRatio(a.ratio); }}
                          >
                            {a.dvt} <small className="opacity-75">(×{a.ratio})</small>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                  <input
                    type="number"
                    className="form-control form-control-lg bg-light border-success fs-4 text-center fw-bold"
                    placeholder="0"
                    value={countQty}
                    onChange={(e) => setCountQty(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                    autoFocus={!selectedProduct.isOutside || Boolean(selectedProduct.remembered)}
                    inputMode="decimal"
                  />
                  {qtyUnitMode !== 'base' && qtyUnitRatio && countQty !== '' && Number.isFinite(parseFloat(countQty)) && (
                    <div className="small text-muted mt-2 text-center fw-bold">
                      = {parseFloat(countQty) * Number(qtyUnitRatio)} {selectedProduct.unit}
                    </div>
                  )}
                </div>

                {renderLocationField(() => { void handleSave(); })}
                
                {scanSession ? (
                  <div className="d-flex flex-column gap-2">
                    <div className="small text-muted">
                      Quét xong thì nhập SL rồi OK để quét mã tiếp. Bỏ qua thì không lưu mã này. Hủy scan để quay lại nhập tay.
                    </div>
                    <div className="d-flex gap-2 gap-md-3">
                      <button className="btn btn-outline-secondary btn-lg flex-grow-1 fw-bold" onClick={stopScanSession} disabled={isSaving}>Hủy scan</button>
                      <button className="btn btn-outline-primary btn-lg flex-grow-1 fw-bold" onClick={resumeCameraScan} disabled={isSaving}>Bỏ qua</button>
                      <button
                        className={`btn btn-lg flex-grow-1 fw-bold shadow-sm ${selectedProduct.isOutside ? 'btn-warning text-dark' : 'btn-success'}`}
                        onClick={() => { void handleSave(); }}
                        disabled={isSaving || isViewer}
                      >
                        {isSaving ? '⏳ ĐANG LƯU...' : 'OK'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="d-flex gap-2 gap-md-3">
                    <button className="btn btn-outline-secondary btn-lg flex-grow-1 fw-bold" onClick={() => setStep(2)} disabled={isSaving}>Hủy</button>
                    <button
                      className={`btn btn-lg flex-grow-1 fw-bold shadow-sm ${selectedProduct.isOutside ? 'btn-warning text-dark' : 'btn-success'}`}
                      onClick={() => { void handleSave(); }}
                      disabled={isSaving || isViewer}
                    >
                      {isSaving ? '⏳ ĐANG LƯU...' : selectedProduct.isOutside && !selectedProduct.remembered ? '💾 Lưu ngoài DM' : '💾 Lưu (Enter)'}
                    </button>
                  </div>
                )}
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

              <div className="row mb-3 g-3">
                <div className="col-md-7">
                  <label className="form-label fw-bold text-dark">
                    🔍 Mã / tên sản phẩm / vị trí / mã vạch
                  </label>
                  <input
                    type="text"
                    className="form-control form-control-lg border-primary shadow-sm"
                    placeholder="Lọc theo mã hàng, tên SP, vị trí, mã vạch…"
                    value={historySearchTerm}
                    onChange={(e) => setHistorySearchTerm(e.target.value)}
                    autoFocus
                  />
                </div>
                <div className="col-md-5">
                  <label className="form-label fw-bold text-dark">👤 Người nhập</label>
                  <input
                    type="text"
                    className="form-control form-control-lg border-secondary shadow-sm"
                    placeholder="Lọc riêng theo tên người nhập…"
                    value={historyUserFilter}
                    onChange={(e) => setHistoryUserFilter(e.target.value)}
                    disabled={!canViewAll}
                  />
                </div>
                <div className="col-12">
                  <label className="form-label fw-bold text-dark mb-1">Danh mục</label>
                  <div className="btn-group">
                    {(
                      [
                        ['all', 'Tất cả'],
                        ['in', 'Trong DM'],
                        ['out', 'Ngoài DM'],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        className={`btn btn-sm fw-bold ${historyCatalogScope === k ? 'btn-primary' : 'btn-outline-primary'}`}
                        onClick={() => setHistoryCatalogScope(k)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="mb-3 small">
                {!loadingHistory && (
                  <span className="text-muted fw-bold">
                    Đã tải {historyTotal} dòng cả đợt
                    {(historySearchTerm || historyUserFilter || historyCatalogScope !== 'all') &&
                    displayedHistory.length !== historyTotal
                      ? ` · đang hiện ${displayedHistory.length} sau lọc`
                      : ''}
                    .
                  </span>
                )}
                {!canViewAll && (
                  <div className="form-text text-info fw-bold mt-1">
                    📌 Nhân viên: chỉ thấy dòng do bạn ({userName}) nhập tại kho {displayStoreName(store)}.
                  </div>
                )}
                {isAdmin && (
                  <div className="form-text text-danger fw-bold mt-1">
                    👑 Admin: toàn bộ dòng đợt này tại kho {displayStoreName(store)} (không cắt theo thời gian).
                  </div>
                )}
                {isViewer && (
                  <div className="form-text text-secondary fw-bold mt-1">
                    👁 Chỉ xem: toàn bộ dòng đợt này, không sửa / xóa / ghi số mới.
                  </div>
                )}
              </div>

              {loadingHistory ? (
                <div className="text-center py-5">
                  <div className="spinner-border text-primary" role="status"></div>
                  <div className="mt-2 text-muted fw-bold">Đang tải toàn bộ lịch sử đợt…</div>
                </div>
              ) : displayedHistory.length === 0 ? (
                <div className="text-center py-5 text-muted fw-bold bg-light rounded-3 border">
                  {historySearchTerm || historyUserFilter || historyCatalogScope !== 'all'
                    ? "Không tìm thấy dòng khớp bộ lọc."
                    : "Chưa có dữ liệu lịch sử nào."}
                </div>
              ) : (
                <div className="table-responsive border rounded-3" style={{ maxHeight: '600px', overflowY: 'auto' }}>
                  <table className="table table-hover table-bordered align-middle m-0">
                    <thead className="table-dark sticky-top">
                      <tr>
                        <th style={{ width: '10%' }}>Thời gian</th>
                        <th style={{ width: '7%' }}>Kho</th>
                        <th style={{ width: '10%' }}>Vị trí</th>
                        <th style={{ width: '9%' }}>Người nhập</th>
                        <th style={{ width: '11%' }}>Mã hàng</th>
                        <th style={{ width: '8%' }}>DM</th>
                        <th>Tên sản phẩm</th>
                        <th className="text-center" style={{ width: '7%' }}>Hệ thống</th>
                        <th className="text-center" style={{ width: '7%' }}>Thực tế</th>
                        <th className="text-center" style={{ width: '8%' }}>Chênh lệch</th>
                        {canEditHistory && <th className="text-center" style={{ width: '18%' }}>Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {displayedHistory.map((item) => (
                        <tr key={item.id}>
                          <td><small className="text-muted">{item.time}</small></td>
                          <td><small className="text-secondary fw-bold">{displayStoreName(item.store)}</small></td>
                          <td>
                            <small className="text-dark">{item.location || "-"}</small>
                            {canEditHistory && (
                              <button
                                type="button"
                                className="btn btn-link btn-sm p-0 ms-1 align-baseline"
                                title="Đổi vị trí"
                                onClick={() => openHistoryEdit(item.id, 'location', item.location || '')}
                              >
                                ✎
                              </button>
                            )}
                          </td>
                          <td>
                            <span className="badge bg-secondary px-2 py-1">{item.userName || "N/A"}</span>
                          </td>
                          <td>
                            <strong className="text-primary">{item.maHang}</strong>
                            {canEditHistory && (
                              <button
                                type="button"
                                className="btn btn-link btn-sm p-0 ms-1 align-baseline"
                                title="Đổi mã hàng"
                                onClick={() => openHistoryEdit(item.id, 'maHang', item.maHang || '')}
                              >
                                ✎
                              </button>
                            )}
                            <br/>
                            <small className="text-muted">{item.maVach}</small>
                          </td>
                          <td>
                            <span className={`badge ${item.ngoaiDanhMuc ? 'bg-warning text-dark' : 'bg-success'}`}>
                              {item.ngoaiDanhMuc ? 'Ngoài DM' : 'Trong DM'}
                            </span>
                          </td>
                          <td><span className="fw-medium">{item.tenHang}</span></td>
                          <td className="text-center bg-light">{item.slHeThong}</td>
                          <td className="text-center fw-bold text-success fs-5">{item.slThucTe}</td>
                          <td className={`text-center fw-bold fs-6 ${item.chenhLech < 0 ? 'text-danger' : item.chenhLech > 0 ? 'text-primary' : 'text-muted'}`}>
                            {item.chenhLech}
                          </td>
                          {canEditHistory && (
                            <td className="text-center">
                              <div className="d-flex justify-content-center gap-1 flex-wrap">
                                <button
                                  className="btn btn-sm btn-warning fw-bold text-dark shadow-sm"
                                  onClick={() => handleUpdateHistoryQty(item.id, item.slThucTe)}
                                  title="Sửa số lượng"
                                >
                                  SL
                                </button>
                                <button
                                  className="btn btn-sm btn-outline-primary fw-bold"
                                  onClick={() => openHistoryEdit(item.id, 'maHang', item.maHang || '')}
                                  title="Đổi mã hàng"
                                >
                                  Mã
                                </button>
                                <button
                                  className="btn btn-sm btn-outline-secondary fw-bold"
                                  onClick={() => openHistoryEdit(item.id, 'location', item.location || '')}
                                  title="Đổi vị trí"
                                >
                                  VT
                                </button>
                                <button
                                  className="btn btn-sm btn-danger fw-bold shadow-sm"
                                  onClick={() => handleDeleteHistoryRow(item.id)}
                                  title="Xóa dòng"
                                >
                                  Xóa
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

        {historyEdit && (
          <div
            className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-end align-items-md-center justify-content-center p-2"
            style={{ background: 'rgba(0,0,0,.45)', zIndex: 2000 }}
            onClick={() => setHistoryEdit(null)}
          >
            <div
              className="card shadow border-0 rounded-4 w-100 p-3 p-md-4"
              style={{ maxWidth: 640, maxHeight: '90vh', overflow: 'auto' }}
              onClick={(e) => e.stopPropagation()}
            >
              {historyEdit.mode === 'maHang' ? (
                <>
                  <h5 className="fw-bold text-primary mb-2">Chọn mã thay thế</h5>
                  <p className="small text-muted mb-3">
                    Số lượng thực tế, người đếm, vị trí giữ nguyên. Đổi mã / tên / ĐVT / tồn hệ thống theo danh mục đợt.
                    Gợi ý ưu tiên mã <strong>chưa kiểm</strong> / <strong>kiểm thiếu</strong>; mỗi dòng có tồn, đã kiểm và giá bán.
                  </p>
                  <input
                    className="form-control form-control-lg mb-2"
                    autoFocus
                    placeholder="Gõ mã hàng, mã vạch hoặc tên…"
                    value={historyEditQ}
                    onChange={(e) => runHistoryProductSearch(e.target.value)}
                  />
                  {historyEditSearching && <div className="small text-muted mb-2">Đang tìm…</div>}
                  <ReplaceSkuHitList
                    hits={historyEditHits}
                    searching={historyEditSearching}
                    query={historyEditQ}
                    onPick={(h) => applyHistoryMaHang(h)}
                  />
                  <div className="d-flex gap-2">
                    <button className="btn btn-outline-secondary flex-grow-1 fw-bold" onClick={() => setHistoryEdit(null)}>
                      Hủy
                    </button>
                    <button
                      className="btn btn-primary flex-grow-1 fw-bold"
                      onClick={() => {
                        if (!historyEditQ.trim()) return;
                        applyHistoryMaHang({ maHang: historyEditQ.trim() });
                      }}
                    >
                      Giữ mã đã gõ
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h5 className="fw-bold text-primary mb-2">Đổi vị trí</h5>
                  <p className="small text-muted mb-3">
                    Mã hàng và số lượng giữ nguyên. Nếu khu đã khóa, hệ thống có thể từ chối lưu.
                  </p>
                  {locationOptions.length > 0 && (
                    <select
                      className="form-select form-select-lg mb-2"
                      value={locationOptions.includes(historyEditQ) ? historyEditQ : ''}
                      onChange={(e) => setHistoryEditQ(e.target.value)}
                    >
                      <option value="">— Chọn vị trí đã dùng —</option>
                      {locationOptions.map((loc) => (
                        <option key={loc} value={loc}>{loc}</option>
                      ))}
                    </select>
                  )}
                  <input
                    className="form-control form-control-lg mb-3"
                    autoFocus
                    placeholder="Hoặc gõ vị trí mới…"
                    value={historyEditQ}
                    onChange={(e) => setHistoryEditQ(e.target.value)}
                    list="history-location-options"
                  />
                  <datalist id="history-location-options">
                    {locationOptions.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                  <div className="d-flex gap-2">
                    <button className="btn btn-outline-secondary flex-grow-1 fw-bold" onClick={() => setHistoryEdit(null)}>
                      Hủy
                    </button>
                    <button className="btn btn-primary flex-grow-1 fw-bold" onClick={() => applyHistoryLocation()}>
                      Lưu vị trí
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}