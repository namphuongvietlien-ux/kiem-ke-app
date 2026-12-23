'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildBienBanLinesForLocation,
  buildBienBanLocationWorkbook,
  printBienBanAllLocations,
  printBienBanLocation,
  type BienBanLine,
  type BienBanLocationPrintPayload,
} from '@/lib/bien-ban';
import { downloadWorkbook } from '@/lib/browser-export';
import type { ExportCountRow, ExportSessionInfo } from '@/lib/export-report';
import { downloadZoneSlipExcel, printZoneSlip } from '@/lib/zone-slip';

type Zone = {
  location: string;
  locationLabel: string;
  locked: boolean;
  lockedAt: string | null;
  lockedBy: string | null;
  countRows: number;
  itemCount: number;
  totalQty: number;
  lastCountedAt: string | null;
};

type RecountZone = {
  location: string;
  location_label?: string;
  locationLabel?: string;
  status: 'planned' | 'open' | 'completed' | string;
  in_sample?: boolean;
  inSample?: boolean;
  started_at?: string | null;
  completed_at?: string | null;
  zone_pct_diff?: number | null;
  zonePctDiff?: number | null;
  sku_mismatch_count?: number | null;
  skuMismatchCount?: number | null;
  original_total_qty?: number | null;
  recount_total_qty?: number | null;
  recount_rows?: number;
};

type RecountEstimate = {
  sampleCompleted: number;
  sampleMismatched: number;
  mismatchProbabilityPct: number | null;
  avgZonePctDiff: number | null;
  zoneMismatchThresholdPct: number;
  note: string;
};

type SessionChoice = { id: number; name: string; status: string };

type Props = {
  store: string;
  storeLabel: string;
  sessionId: number | null;
  /** Mọi kỳ của kho — hiện ô chọn kỳ khi in biên bản / xem khu. */
  sessions?: SessionChoice[];
  onSessionChange?: (sessionId: number | null) => void;
  /** Hiển thị nút in/xuất phiếu (mọi tài khoản được xem). */
  canExportSlip?: boolean;
  /** Khóa/mở khóa khu + kế hoạch mẫu — chỉ Phuong; vẫn cần PIN. */
  canEdit?: boolean;
  /** Đợt đang mở: cho phép bắt đầu/hoàn thành kiểm lại (nhân viên + Phuong). */
  canRecount?: boolean;
  userName: string;
  /** gợi ý vị trí từ localStorage / đang chọn */
  suggestedLocations?: string[];
  /** Khu đang kiểm lại trên màn quét */
  activeRecountLocation?: string | null;
  onStartRecount?: (location: string, locationLabel: string) => void;
  onStopRecount?: () => void;
};

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';

function normLoc(s: string) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '');
}

function zoneLabel(z: { location: string; locationLabel?: string; location_label?: string }) {
  return z.locationLabel || z.location_label || (z.location ? z.location : '(Không có vị trí)');
}

export default function ZonePanel({
  store,
  storeLabel,
  sessionId,
  sessions = [],
  onSessionChange,
  canExportSlip = true,
  canEdit = false,
  canRecount = false,
  userName,
  suggestedLocations = [],
  activeRecountLocation = null,
  onStartRecount,
  onStopRecount,
}: Props) {
  const [zones, setZones] = useState<Zone[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lockLocation, setLockLocation] = useState('');
  const [zoneSearch, setZoneSearch] = useState('');
  const [openedLocation, setOpenedLocation] = useState<string | null>(null);
  const [reviewSlip, setReviewSlip] = useState<null | {
    location: string;
    locationLabel: string;
    itemCount: number;
    totalQty: number;
    rows: Array<{
      maHang: string;
      tenHang: string;
      dvt: string;
      slThucTe: number;
      soLanDem: number;
      nguoiDem: string;
      isOutside: boolean;
    }>;
  }>(null);
  const [recountZones, setRecountZones] = useState<RecountZone[]>([]);
  const [estimate, setEstimate] = useState<RecountEstimate | null>(null);
  const [formulaNote, setFormulaNote] = useState('');
  const [proposedN, setProposedN] = useState(0);
  const [populationN, setPopulationN] = useState(0);
  const [targetN, setTargetN] = useState(0);
  const [planTargetN, setPlanTargetN] = useState<number | null>(null);
  const [skuPreview, setSkuPreview] = useState<
    Array<{
      maHang: string;
      tenHang: string;
      originalQty: number;
      recountQty: number;
      pctDiff: number;
      mismatched: boolean;
      actualStockQty?: number | null;
      hasAdminOverride?: boolean;
    }>
  | null>(null);
  const [skuPreviewLoc, setSkuPreviewLoc] = useState('');

  const loadRecount = useCallback(async () => {
    if (!store) return;
    try {
      const qs = sessionId ? `&sessionId=${sessionId}` : '';
      const res = await fetch(`/api/recount?store=${encodeURIComponent(store)}${qs}`);
      const result = await res.json();
      if (!result.success) return;
      const st = result.status || {};
      setPopulationN(Number(result.suggestion?.populationN ?? st.populationN ?? 0));
      setProposedN(Number(result.suggestion?.proposedN ?? st.proposedN ?? 0));
      setFormulaNote(String(result.suggestion?.formulaNote || st.formulaNote || ''));
      const plan = st.plan;
      setPlanTargetN(plan ? Number(plan.targetN) : null);
      setTargetN(plan ? Number(plan.targetN) : Number(result.suggestion?.proposedN ?? 0));
      setEstimate(st.estimate || null);
      const rawZones = Array.isArray(st.zones) ? st.zones : [];
      setRecountZones(
        rawZones.map((z: RecountZone) => ({
          ...z,
          locationLabel: zoneLabel(z),
          inSample: Boolean(z.inSample ?? z.in_sample),
          zonePctDiff: z.zonePctDiff ?? z.zone_pct_diff ?? null,
          skuMismatchCount: z.skuMismatchCount ?? z.sku_mismatch_count ?? null,
        }))
      );
    } catch (e) {
      console.error(e);
    }
  }, [store, sessionId]);

  const load = useCallback(async () => {
    if (!store) return;
    setLoading(true);
    try {
      const qs = sessionId ? `&sessionId=${sessionId}` : '';
      const res = await fetch(`/api/zones?store=${encodeURIComponent(store)}${qs}`);
      const result = await res.json();
      if (result.success) setZones(result.zones || []);
      await loadRecount();
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, [store, sessionId, loadRecount]);

  useEffect(() => {
    load();
  }, [load]);

  const askPin = () => {
    const pin = prompt('Nhập mã PIN quản trị:');
    return pin || null;
  };

  const recountByLoc = (location: string) =>
    recountZones.find((r) => normLoc(r.location) === normLoc(location));

  const runLock = async (location: string, action: 'lock' | 'unlock') => {
    if (!canEdit || busy) return;
    const pin = askPin();
    if (!pin) return;
    const label = location.trim() ? location : '(Không có vị trí)';
    if (action === 'lock') {
      if (!confirm(`Khóa khu "${label}"?\nSau khi khóa sẽ không thêm/sửa/xóa số đếm trong khu này cho đến khi mở khóa.`)) return;
    } else if (!confirm(`Mở khóa khu "${label}"?`)) return;

    setBusy(true);
    try {
      const res = await fetch('/api/zones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, store, location, pin, user: userName }),
      });
      const result = await res.json();
      if (!result.success) alert('❌ ' + (result.error || 'Không thực hiện được'));
      else await load();
    } catch {
      alert('❌ Lỗi mạng');
    }
    setBusy(false);
  };

  const fetchSlip = async (location: string) => {
    const qs = new URLSearchParams({
      store,
      location,
      user: userName,
      ...(sessionId ? { sessionId: String(sessionId) } : {}),
    });
    const res = await fetch(`/api/zones/slip?${qs.toString()}`);
    return res.json();
  };

  /** Xem / in / Excel phiếu recheck theo vị trí — không cần PIN. */
  const exportSlip = async (location: string, mode: 'print' | 'excel') => {
    if (!canExportSlip || busy) return;
    setBusy(true);
    try {
      const result = await fetchSlip(location);
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không tải được phiếu'));
        setBusy(false);
        return;
      }
      const meta = {
        storeLabel: result.meta.storeLabel || storeLabel,
        session: result.meta.session,
        locationLabel: result.meta.locationLabel,
        locked: result.meta.locked,
        lockedAt: result.meta.lockedAt,
        lockedBy: result.meta.lockedBy,
        itemCount: result.meta.itemCount,
        totalQty: result.meta.totalQty,
        printedAt: result.meta.printedAt,
      };
      if (mode === 'print') printZoneSlip(meta, result.rows || []);
      else downloadZoneSlipExcel(meta, result.rows || []);
    } catch {
      alert('❌ Lỗi mạng khi lấy phiếu');
    }
    setBusy(false);
  };

  /** Gom payload biên bản A4 từ kết quả /api/zones/slip. */
  const buildBienBanPayloadFromSlip = (
    location: string,
    result: {
      meta: {
        storeLabel?: string;
        location?: string;
        locationLabel: string;
        session?: ExportSessionInfo | null;
        locked?: boolean;
        lockedAt?: string | null;
        lockedBy?: string | null;
        printedAt?: string;
      };
      rows?: Array<{
        maHang: string;
        tenHang: string;
        dvt: string;
        slThucTe: number;
        slHeThong?: number;
        soLanDem: number;
        nguoiDem: string;
        thoiGianKiem?: string;
        isOutside: boolean;
      }>;
      counts?: ExportCountRow[];
    }
  ): BienBanLocationPrintPayload => {
    const rows = result.rows || [];
    const countsAtLocation: ExportCountRow[] = ((result.counts || []) as ExportCountRow[]).map((c) => ({
      ...c,
      tenHang: c.tenHang || rows.find((r) => r.maHang === c.maHang)?.tenHang || '',
      dvt: c.dvt || rows.find((r) => r.maHang === c.maHang)?.dvt || '',
    }));

    let lines: BienBanLine[];
    if (countsAtLocation.length) {
      lines = buildBienBanLinesForLocation(countsAtLocation);
    } else {
      lines = rows.map((r, i) => ({
        stt: i + 1,
        maHang: r.maHang,
        tenHang: r.tenHang,
        dvt: r.dvt,
        tonSo: Number(r.slHeThong) || 0,
        thucTe: r.slThucTe,
        chenhLech: r.slThucTe - (Number(r.slHeThong) || 0),
        trangThai: '',
        nguoiKiem: r.nguoiDem || '',
        viTriKiem: result.meta.locationLabel,
        thoiGianKiem: r.thoiGianKiem || '',
        soLanDem: r.soLanDem,
        ghiChu: '',
        ngoaiDanhMuc: Boolean(r.isOutside),
      }));
    }

    const meta = {
      storeLabel: result.meta.storeLabel || storeLabel,
      location: result.meta.location ?? location,
      locationLabel: result.meta.locationLabel,
      session: (result.meta.session || null) as ExportSessionInfo | null,
      locked: Boolean(result.meta.locked),
      lockedAt: result.meta.lockedAt ?? null,
      lockedBy: result.meta.lockedBy ?? null,
      printedAt: result.meta.printedAt
        ? new Date(result.meta.printedAt).toLocaleString('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            hour12: false,
          })
        : undefined,
    };

    return { meta, lines, countsAtLocation };
  };

  /** Biên bản kiểm kê theo vị trí — in A4 hoặc Excel, chữ ký 2 bên. */
  const exportBienBan = async (location: string, mode: 'print' | 'excel') => {
    if (!canExportSlip || busy) return;
    setBusy(true);
    try {
      const result = await fetchSlip(location);
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không tải được biên bản'));
        setBusy(false);
        return;
      }

      const payload = buildBienBanPayloadFromSlip(location, result);
      if (mode === 'print') {
        printBienBanLocation(payload);
      } else {
        const { workbook, fileName } = buildBienBanLocationWorkbook(payload);
        downloadWorkbook(workbook, fileName);
      }
    } catch {
      alert('❌ Lỗi mạng khi lấy biên bản');
    }
    setBusy(false);
  };

  /** In lại biên bản A4 tất cả các khu (đợt hiện tại) — 1 cửa sổ in, mỗi khu sang trang mới. */
  const printAllZonesBienBan = async () => {
    if (!canExportSlip || busy) return;
    const printable = zones.filter((z) => z.countRows > 0);
    if (!printable.length) {
      alert('Chưa có khu nào có lượt đếm để in biên bản.');
      return;
    }
    if (
      !confirm(
        `In lại biên bản A4 cho ${printable.length} khu trong đợt hiện tại?\nMỗi vị trí một trang — một lệnh in.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const results = await Promise.all(
        printable.map(async (z) => {
          const result = await fetchSlip(z.location);
          return { location: z.location, locationLabel: z.locationLabel, result };
        })
      );
      const failed = results.filter((r) => !r.result?.success);
      if (failed.length) {
        alert(
          '❌ Không tải được biên bản cho: ' +
            failed.map((f) => f.locationLabel || f.location || '(Không có vị trí)').join(', ')
        );
        setBusy(false);
        return;
      }
      const locations = results.map((r) => buildBienBanPayloadFromSlip(r.location, r.result));
      printBienBanAllLocations({ locations, storeLabel });
    } catch {
      alert('❌ Lỗi mạng khi lấy biên bản các khu');
    }
    setBusy(false);
  };

  const startRecount = async (location: string, locationLabel: string) => {
    if (!canRecount || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/recount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', store, location, user: userName }),
      });
      const result = await res.json();
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không mở được kiểm lại'));
      } else {
        onStartRecount?.(location, locationLabel);
        await loadRecount();
      }
    } catch {
      alert('❌ Lỗi mạng');
    }
    setBusy(false);
  };

  const completeRecount = async (location: string) => {
    if (!canRecount || busy) return;
    const label = location.trim() ? location : '(Không có vị trí)';
    if (!confirm(`Hoàn thành kiểm lại khu "${label}"?\nApp sẽ tính % chênh lệch so với lần kiểm đầu (không sửa số lần 1).`)) return;
    setBusy(true);
    try {
      const res = await fetch('/api/recount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete', store, location, user: userName }),
      });
      const result = await res.json();
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không hoàn thành được'));
      } else {
        const r = result.result || {};
        alert(
          `✅ Đã hoàn thành kiểm lại «${r.locationLabel || label}»\n` +
            `Lệch tổng SL khu: ${r.zonePctDiff ?? '—'}%\n` +
            `Số mã lệch: ${r.skuMismatchCount ?? 0}`
        );
        if (activeRecountLocation != null && normLoc(activeRecountLocation) === normLoc(location)) {
          onStopRecount?.();
        }
        await loadRecount();
      }
    } catch {
      alert('❌ Lỗi mạng');
    }
    setBusy(false);
  };

  const resetRecount = async (location: string) => {
    if (!canEdit || busy) return;
    const pin = askPin();
    if (!pin) return;
    if (!confirm('Xóa toàn bộ số kiểm lại (lần 2) của khu này và mở lại? Số lần 1 không bị đụng.')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/recount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset', store, location, user: userName, pin }),
      });
      const result = await res.json();
      if (!result.success) alert('❌ ' + (result.error || 'Không reset được'));
      else {
        const label = location.trim() ? location : '(Không có vị trí)';
        onStartRecount?.(location, label);
        await loadRecount();
      }
    } catch {
      alert('❌ Lỗi mạng');
    }
    setBusy(false);
  };

  const savePlan = async () => {
    if (!canEdit || busy) return;
    const pin = askPin();
    if (!pin) return;
    const n = Math.max(0, Math.floor(Number(targetN) || 0));
    if (
      !confirm(
        `Tạo kế hoạch kiểm lại ${n} khu (đề xuất ${proposedN}/${populationN})?\n` +
          `App sẽ chọn ngẫu nhiên ${n} khu đã kiểm. Nhân viên bấm «Kiểm lại khu vực» rồi quét mã.`
      )
    )
      return;
    setBusy(true);
    try {
      const res = await fetch('/api/recount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'savePlan', store, targetN: n, user: userName, pin }),
      });
      const result = await res.json();
      if (!result.success) alert('❌ ' + (result.error || 'Không lưu kế hoạch'));
      else {
        const picked = (result.plan?.pickedLocations || []) as string[];
        alert(`✅ Đã chọn ${picked.length} khu mẫu:\n${picked.map((p) => (p ? p : '(Không có vị trí)')).join('\n') || '(trống)'}`);
        await loadRecount();
      }
    } catch {
      alert('❌ Lỗi mạng');
    }
    setBusy(false);
  };

  const showSkuDiff = async (location: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const qs = new URLSearchParams({
        store,
        location,
        ...(sessionId ? { sessionId: String(sessionId) } : {}),
      });
      const res = await fetch(`/api/recount?${qs.toString()}`);
      const result = await res.json();
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không tải được so sánh'));
      } else {
        setSkuPreviewLoc(location.trim() ? location : '(Không có vị trí)');
        setSkuPreview(Array.isArray(result.compare) ? result.compare : []);
      }
    } catch {
      alert('❌ Lỗi mạng');
    }
    setBusy(false);
  };

  const known = new Set(zones.map((z) => z.location));
  const extraSuggestions = suggestedLocations.filter((s) => s.trim() && !known.has(s.trim()));

  const zoneDomId = (location: string) => `zone-row-${normLoc(location) || 'empty'}`;

  const matchesQuery = (z: { location: string; locationLabel?: string; location_label?: string }, q: string) => {
    const nq = normLoc(q);
    if (!nq) return true;
    return normLoc(z.location).includes(nq) || normLoc(zoneLabel(z)).includes(nq);
  };

  const filteredZones = useMemo(
    () => zones.filter((z) => matchesQuery(z, zoneSearch)),
    [zones, zoneSearch]
  );

  const findZoneByQuery = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return { kind: 'empty' as const };
    const nq = normLoc(trimmed);
    const exact = zones.find((z) => normLoc(z.location) === nq || normLoc(z.locationLabel) === nq);
    if (exact) return { kind: 'one' as const, zone: exact };
    const hits = zones.filter((z) => matchesQuery(z, trimmed));
    if (hits.length === 1) return { kind: 'one' as const, zone: hits[0] };
    if (hits.length > 1) return { kind: 'many' as const, hits };
    return { kind: 'none' as const };
  };

  const reviewLocation = async (location: string, locationLabel: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await fetchSlip(location);
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không tải được vị trí'));
        setBusy(false);
        return;
      }
      setOpenedLocation(location);
      setReviewSlip({
        location,
        locationLabel: result.meta?.locationLabel || locationLabel,
        itemCount: Number(result.meta?.itemCount || 0),
        totalQty: Number(result.meta?.totalQty || 0),
        rows: Array.isArray(result.rows) ? result.rows : [],
      });
      requestAnimationFrame(() => {
        document.getElementById(zoneDomId(location))?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    } catch {
      alert('❌ Lỗi mạng khi xem vị trí');
    }
    setBusy(false);
  };

  const openQuickLocation = async () => {
    const found = findZoneByQuery(zoneSearch);
    if (found.kind === 'empty') {
      alert('Gõ tên vị trí cần xem lại hoặc kiểm lại.');
      return;
    }
    if (found.kind === 'none') {
      alert(`Không thấy vị trí «${zoneSearch.trim()}».`);
      return;
    }
    if (found.kind === 'many') {
      setOpenedLocation(null);
      return;
    }
    setZoneSearch(zoneLabel(found.zone));
    await reviewLocation(found.zone.location, found.zone.locationLabel);
  };

  const openedZone = openedLocation != null ? zones.find((z) => normLoc(z.location) === normLoc(openedLocation)) : null;
  const openedRecount = openedZone ? recountByLoc(openedZone.location) : undefined;

  return (
    <div className="card p-4 shadow border-0 rounded-4 bg-white mb-4">
      <div className="d-flex justify-content-between align-items-center mb-3 gap-2 flex-wrap">
        <h5 className="text-primary fw-bold mb-0">📍 Khu / vị trí kiểm kê</h5>
        {sessions.length > 0 && onSessionChange && (
          <div className="d-flex align-items-center gap-2">
            <label className="small fw-bold mb-0 text-nowrap">Kỳ kiểm kê</label>
            <select
              className="form-select form-select-sm"
              style={{ minWidth: 180 }}
              value={sessionId ?? ''}
              onChange={(e) => onSessionChange(e.target.value ? Number(e.target.value) : null)}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.status === 'open' ? '🟢' : '🔒'} {s.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="d-flex gap-2 flex-wrap">
          {canExportSlip && (
            <button
              className="btn btn-dark btn-sm fw-bold"
              onClick={printAllZonesBienBan}
              disabled={loading || busy || !zones.some((z) => z.countRows > 0)}
              title="In biên bản A4 mọi khu trong đợt hiện tại — một lệnh in"
            >
              🖨️ In lại tất cả các khu
            </button>
          )}
          <button className="btn btn-outline-secondary btn-sm fw-bold" onClick={load} disabled={loading || busy}>
            {loading ? '⏳' : '↻ Làm mới'}
          </button>
        </div>
      </div>
      <div className="small text-muted mb-3">
        Mọi tài khoản đều xem được từng vị trí (không cần PIN). In biên bản A4 nhanh theo vị trí để ký; hoặc{' '}
        <strong>In lại tất cả các khu</strong> một lần. Biên bản chính thức theo mẫu K9 (có giải trình) tại{' '}
        <a href="/bien-ban" className="fw-bold">
          /bien-ban
        </a>
        .
        {canEdit ? (
          <>
            {' '}
            Kiểm xong một khu thì <strong>khóa khu</strong> (cần PIN). Phiếu recheck để đối chiếu tay; lệch thì mở khóa rồi sửa.
          </>
        ) : (
          <> Phiếu recheck để đối chiếu; khóa/mở khóa khu chỉ dành cho Phuong.</>
        )}
      </div>

      <div className="border rounded-3 p-3 mb-3 bg-light">
        <label className="form-label fw-bold mb-1" htmlFor="zone-quick-search-input">
          Tìm vị trí nhanh
        </label>
        <div className="d-flex gap-2 flex-wrap">
          <input
            id="zone-quick-search-input"
            className="form-control"
            list="zone-quick-search-options"
            placeholder="Gõ vị trí rồi Enter — xem lại hoặc kiểm lại"
            value={zoneSearch}
            onChange={(e) => setZoneSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              void openQuickLocation();
            }}
            disabled={busy}
            autoComplete="off"
          />
          <datalist id="zone-quick-search-options">
            {zones.map((z) => (
              <option key={`qs-${z.location || '__empty'}`} value={z.locationLabel} />
            ))}
            {extraSuggestions.map((s) => (
              <option key={`qss-${s}`} value={s} />
            ))}
          </datalist>
          <button
            type="button"
            className="btn btn-primary fw-bold text-nowrap"
            disabled={busy || loading}
            onClick={() => void openQuickLocation()}
          >
            Mở vị trí
          </button>
          {zoneSearch && (
            <button
              type="button"
              className="btn btn-outline-secondary fw-bold"
              disabled={busy}
              onClick={() => {
                setZoneSearch('');
                setOpenedLocation(null);
                setReviewSlip(null);
              }}
            >
              Xóa tìm
            </button>
          )}
        </div>
        <div className="form-text">Gõ tên vị trí để mở nhanh, xem lại số đã kiểm, hoặc kiểm lại khu đó.</div>
        {zoneSearch.trim() && filteredZones.length > 1 && !openedZone && (
          <div className="small text-primary fw-bold mt-2">
            {filteredZones.length} vị trí khớp — chọn một khu bên dưới, hoặc gõ đủ tên rồi Mở vị trí.
          </div>
        )}
        {openedZone && (
          <div className="mt-3 p-3 bg-white border rounded-3">
            <div className="fw-bold mb-1">📍 {openedZone.locationLabel}</div>
            <div className="small text-muted mb-2">
              {openedZone.itemCount} mã · {openedZone.countRows} dòng · tổng SL {openedZone.totalQty}
              {openedZone.locked ? ' · đã khóa' : ' · đang mở'}
            </div>
            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-outline-primary btn-sm fw-bold"
                disabled={busy}
                onClick={() => void reviewLocation(openedZone.location, openedZone.locationLabel)}
              >
                Xem lại vị trí
              </button>
              {canRecount && openedZone.countRows > 0 && openedRecount?.status !== 'completed' && (
                <button
                  type="button"
                  className="btn btn-outline-warning btn-sm fw-bold"
                  disabled={busy}
                  onClick={() => {
                    if (openedRecount?.status === 'open') {
                      onStartRecount?.(openedZone.location, openedZone.locationLabel);
                    } else {
                      void startRecount(openedZone.location, openedZone.locationLabel);
                    }
                  }}
                >
                  {openedRecount?.status === 'open' ? '📷 Tiếp tục quét kiểm lại' : '🔍 Kiểm lại khu vực'}
                </button>
              )}
            </div>
          </div>
        )}
        {reviewSlip && (
          <div className="mt-3">
            <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
              <div className="fw-bold small">
                Đã kiểm tại {reviewSlip.locationLabel}: {reviewSlip.itemCount} mã · tổng SL {reviewSlip.totalQty}
              </div>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setReviewSlip(null)}>
                Đóng xem lại
              </button>
            </div>
            {reviewSlip.rows.length === 0 ? (
              <div className="small text-muted">Chưa có lượt đếm tại vị trí này.</div>
            ) : (
              <div className="table-responsive" style={{ maxHeight: 240, overflowY: 'auto' }}>
                <table className="table table-sm mb-0 bg-white">
                  <thead>
                    <tr>
                      <th>Mã</th>
                      <th>Tên</th>
                      <th className="text-end">SL</th>
                      <th>Người đếm</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviewSlip.rows.map((r) => (
                      <tr key={`${reviewSlip.location}-${r.maHang}`}>
                        <td className="small">
                          {r.maHang}
                          {r.isOutside ? <span className="badge bg-warning text-dark ms-1">Ngoài DM</span> : null}
                        </td>
                        <td className="small">{r.tenHang}</td>
                        <td className="text-end fw-bold">{r.slThucTe}</td>
                        <td className="small">{r.nguoiDem || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Kế hoạch mẫu kiểm lại */}
      <div className="border rounded-3 p-3 mb-3 bg-light">
        <div className="fw-bold mb-1">🎲 Kiểm lại ngẫu nhiên (ước lượng sai số)</div>
        <div className="small text-muted mb-2">
          {formulaNote ||
            'Đề xuất số khu bằng Cochran + FPC (~90% tin cậy, sai số biên 15%), kẹp 2–15 khu.'}
        </div>
        <div className="d-flex flex-wrap gap-3 align-items-end mb-2">
          <div>
            <div className="small text-muted">Khu đã kiểm (N)</div>
            <div className="fw-bold fs-5">{populationN}</div>
          </div>
          <div>
            <div className="small text-muted">Đề xuất kiểm lại</div>
            <div className="fw-bold fs-5 text-primary">{proposedN}</div>
          </div>
          {planTargetN != null && (
            <div>
              <div className="small text-muted">Kế hoạch hiện tại</div>
              <div className="fw-bold">{planTargetN} khu mẫu</div>
            </div>
          )}
          {estimate && estimate.sampleCompleted > 0 && (
            <>
              <div>
                <div className="small text-muted">Ước xác suất khu lệch</div>
                <div className="fw-bold text-danger">{estimate.mismatchProbabilityPct ?? '—'}%</div>
              </div>
              <div>
                <div className="small text-muted">TB % lệch tổng SL</div>
                <div className="fw-bold">{estimate.avgZonePctDiff ?? '—'}%</div>
              </div>
            </>
          )}
        </div>
        {estimate?.note && <div className="small text-muted mb-2">{estimate.note}</div>}
        {canEdit && canRecount ? (
          <div className="d-flex gap-2 flex-wrap align-items-center">
            <label className="small fw-bold mb-0">Số khu cần kiểm lại</label>
            <input
              type="number"
              className="form-control form-control-sm"
              style={{ width: 88 }}
              min={0}
              max={Math.max(populationN, 0)}
              value={targetN}
              onChange={(e) => setTargetN(Number(e.target.value))}
              disabled={busy}
            />
            <button className="btn btn-primary btn-sm fw-bold" disabled={busy || populationN === 0} onClick={savePlan}>
              Tạo / cập nhật kế hoạch (PIN)
            </button>
            <button
              className="btn btn-outline-secondary btn-sm"
              disabled={busy}
              onClick={() => setTargetN(proposedN)}
              title="Đặt lại theo công thức"
            >
              Dùng đề xuất
            </button>
          </div>
        ) : (
          <div className="small text-muted">Phuong tạo kế hoạch mẫu (PIN). Nhân viên bấm «Kiểm lại khu vực» trên khu được giao / trong mẫu.</div>
        )}
        {recountZones.some((r) => r.inSample) && (
          <div className="small mt-2">
            <span className="fw-bold">Khu trong mẫu: </span>
            {recountZones
              .filter((r) => r.inSample)
              .map((r) => `${zoneLabel(r)} (${r.status === 'completed' ? 'xong' : r.status === 'open' ? 'đang kiểm' : 'chờ'})`)
              .join(' · ')}
          </div>
        )}
      </div>

      {loading && zones.length === 0 ? (
        <div className="text-muted text-center py-2">⏳ Đang tải khu...</div>
      ) : zones.length === 0 ? (
        <div className="text-muted small">Chưa có lượt đếm theo vị trí. Khi lưu hàng, hãy chọn/ghi vị trí (vd: Kho thuốc, Sảnh).</div>
      ) : filteredZones.length === 0 ? (
        <div className="text-muted small">Không có vị trí khớp «{zoneSearch.trim()}».</div>
      ) : (
        <div className="list-group list-group-flush" style={{ maxHeight: 420, overflowY: 'auto' }}>
          {filteredZones.map((z) => {
            const rc = recountByLoc(z.location);
            const isActive =
              activeRecountLocation != null && normLoc(activeRecountLocation) === normLoc(z.location);
            const isOpened = openedLocation != null && normLoc(openedLocation) === normLoc(z.location);
            return (
              <div
                key={z.location || '__empty'}
                id={zoneDomId(z.location)}
                className={`list-group-item px-0 py-3 ${isOpened ? 'bg-primary-subtle' : ''}`}
              >
                <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                  <div>
                    <div className="fw-bold">
                      {z.locationLabel}{' '}
                      {z.locked ? (
                        <span className="badge bg-danger">Đã khóa</span>
                      ) : (
                        <span className="badge bg-secondary">Đang mở</span>
                      )}
                      {rc?.inSample && <span className="badge bg-info text-dark ms-1">Trong mẫu</span>}
                      {rc?.status === 'open' && <span className="badge bg-warning text-dark ms-1">Đang kiểm lại</span>}
                      {rc?.status === 'completed' && <span className="badge bg-success ms-1">Đã kiểm lại</span>}
                      {isActive && <span className="badge bg-primary ms-1">Đang quét</span>}
                    </div>
                    <div className="small text-muted">
                      {z.itemCount} mã · {z.countRows} dòng · tổng SL {z.totalQty}
                      {z.lastCountedAt ? ` · cuối ${fmt(z.lastCountedAt)}` : ''}
                    </div>
                    {z.locked && (
                      <div className="small text-danger">
                        Khóa lúc {fmt(z.lockedAt)}
                        {z.lockedBy ? ` · ${z.lockedBy}` : ''}
                      </div>
                    )}
                    {rc?.status === 'completed' && (
                      <div className="small mt-1">
                        Lệch lần kiểm lại vs lần 1:{' '}
                        <strong className={Number(rc.zonePctDiff) > 5 ? 'text-danger' : 'text-success'}>
                          {rc.zonePctDiff ?? '—'}%
                        </strong>
                        {rc.skuMismatchCount != null ? ` · ${rc.skuMismatchCount} mã lệch` : ''}
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 ms-2 align-baseline"
                          onClick={() => showSkuDiff(z.location)}
                          disabled={busy}
                        >
                          Chi tiết SKU
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="d-flex flex-column gap-1">
                    {canRecount && z.countRows > 0 && (
                      <div className="d-flex gap-1 flex-wrap">
                        {rc?.status === 'open' ? (
                          <>
                            <button
                              className="btn btn-warning btn-sm fw-bold"
                              disabled={busy}
                              onClick={() => onStartRecount?.(z.location, z.locationLabel)}
                            >
                              📷 Tiếp tục quét kiểm lại
                            </button>
                            <button
                              className="btn btn-success btn-sm fw-bold"
                              disabled={busy}
                              onClick={() => completeRecount(z.location)}
                            >
                              ✅ Hoàn thành khu vực
                            </button>
                          </>
                        ) : rc?.status === 'completed' ? (
                          canEdit ? (
                            <button
                              className="btn btn-outline-warning btn-sm fw-bold"
                              disabled={busy}
                              onClick={() => resetRecount(z.location)}
                            >
                              🔁 Kiểm lại từ đầu (PIN)
                            </button>
                          ) : null
                        ) : (
                          <button
                            className="btn btn-outline-warning btn-sm fw-bold"
                            disabled={busy}
                            onClick={() => startRecount(z.location, z.locationLabel)}
                          >
                            🔍 Kiểm lại khu vực
                          </button>
                        )}
                      </div>
                    )}
                    {canExportSlip && (
                      <>
                        <div className="d-flex gap-1 flex-wrap">
                          <button
                            className="btn btn-dark btn-sm fw-bold"
                            disabled={busy || z.countRows === 0}
                            onClick={() => exportBienBan(z.location, 'print')}
                            title="Biên bản kiểm kê khổ A4 — chữ ký 2 bên"
                          >
                            🖨️ In biên bản A4
                          </button>
                          <button
                            className="btn btn-outline-dark btn-sm fw-bold"
                            disabled={busy || z.countRows === 0}
                            onClick={() => exportBienBan(z.location, 'excel')}
                          >
                            📄 Excel biên bản
                          </button>
                        </div>
                        <div className="d-flex gap-1 flex-wrap">
                          <button
                            className="btn btn-outline-primary btn-sm fw-bold"
                            disabled={busy}
                            onClick={() => exportSlip(z.location, 'print')}
                          >
                            🖨️ Phiếu recheck
                          </button>
                          <button
                            className="btn btn-outline-success btn-sm fw-bold"
                            disabled={busy}
                            onClick={() => exportSlip(z.location, 'excel')}
                          >
                            📥 Excel recheck
                          </button>
                        </div>
                        {canEdit &&
                          (z.locked ? (
                            <button
                              className="btn btn-warning btn-sm fw-bold"
                              disabled={busy}
                              onClick={() => runLock(z.location, 'unlock')}
                            >
                              🔓 Mở khóa khu
                            </button>
                          ) : (
                            <button
                              className="btn btn-danger btn-sm fw-bold"
                              disabled={busy || z.countRows === 0}
                              onClick={() => runLock(z.location, 'lock')}
                            >
                              🔒 Khóa khu
                            </button>
                          ))}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {skuPreview && (
        <div className="mt-3 border rounded-3 p-3">
          <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
            <div className="fw-bold">% chênh lệch theo SKU — {skuPreviewLoc}</div>
            <div className="d-flex gap-2">
              {canEdit && (
                <a className="btn btn-sm btn-outline-warning fw-bold" href="/sua-kiem-lai">
                  Admin sửa kiểm lại
                </a>
              )}
              <button className="btn btn-sm btn-outline-secondary" onClick={() => setSkuPreview(null)}>
                Đóng
              </button>
            </div>
          </div>
          {skuPreview.length === 0 ? (
            <div className="small text-muted">Chưa có dữ liệu so sánh.</div>
          ) : (
            <div className="table-responsive" style={{ maxHeight: 240, overflowY: 'auto' }}>
              <table className="table table-sm mb-0">
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Tên</th>
                    <th className="text-end">Lần 1</th>
                    <th className="text-end">Kiểm lại</th>
                    <th className="text-end">Tồn TT</th>
                    <th className="text-end">% lệch</th>
                  </tr>
                </thead>
                <tbody>
                  {skuPreview.map((r) => (
                    <tr
                      key={r.maHang}
                      className={
                        r.hasAdminOverride ? 'table-info' : r.mismatched ? 'table-warning' : undefined
                      }
                    >
                      <td className="small">
                        {r.maHang}
                        {r.hasAdminOverride ? <div className="badge text-bg-info">admin</div> : null}
                      </td>
                      <td className="small">{r.tenHang}</td>
                      <td className="text-end">{r.originalQty}</td>
                      <td className="text-end">{r.recountQty}</td>
                      <td className="text-end">
                        {r.actualStockQty == null || !Number.isFinite(r.actualStockQty) ? '—' : r.actualStockQty}
                      </td>
                      <td className={`text-end fw-bold ${r.mismatched ? 'text-danger' : ''}`}>{r.pctDiff}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {canEdit && (
        <div className="mt-3 pt-3 border-top">
          <div className="fw-bold small mb-2">Khóa thêm khu (theo tên vị trí đang dùng) — cần PIN</div>
          <div className="d-flex gap-2">
            <input
              className="form-control form-control-sm"
              list="zone-lock-suggestions"
              placeholder="VD: Kho thuốc"
              value={lockLocation}
              onChange={(e) => setLockLocation(e.target.value)}
              disabled={busy}
            />
            <datalist id="zone-lock-suggestions">
              {zones.map((z) => (
                <option key={`z-${z.location}`} value={z.location} />
              ))}
              {extraSuggestions.map((s) => (
                <option key={`s-${s}`} value={s} />
              ))}
            </datalist>
            <button
              className="btn btn-danger btn-sm fw-bold text-nowrap"
              disabled={busy || !lockLocation.trim()}
              onClick={() => runLock(lockLocation.trim(), 'lock')}
            >
              🔒 Khóa
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
