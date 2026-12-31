'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import ReportNote from '@/components/ReportNote';
import { STORE_LIST, canonicalStoreName, displayStoreName, findStore } from '@/lib/stores';
import type { ExportCountRow, ExportReportRow, ExportSessionInfo, ExportSummary } from '@/lib/export-report';
import { canViewAllName, isFullAdminName, isViewerName } from '@/lib/adjust-auth';
import {
  BIEN_BAN_NHOM_NGUYEN_NHAN,
  BIEN_BAN_PHUONG_AN,
  THUOC_VATTU_DEFAULT_GIAI_TRINH,
  THUOC_VATTU_DEFAULT_NHOM,
  buildBienBanDetailRows,
  defaultMetaForScope,
  emptyBienBanMeta,
  exportBienBanPdfFromTemplate,
  fillBienBanTemplateWorkbook,
  loadBienBanTemplateBuffer,
  printBienBanFromTemplate,
  khopKhoFromBienBanDetails,
  type BienBanDetailRow,
  type BienBanLineNote,
  type BienBanMetaForm,
} from '@/lib/bien-ban-template';
import { money, qty } from '@/lib/analysis-stats';
import { downloadWorkbook } from '@/lib/browser-export';
import { listBienBanLocations } from '@/lib/bien-ban';
import { bienBanRowStatusLabel, filterBienBanDetails } from '@/lib/bien-ban-filter';
import { keepOrDefaultSessionId, sessionOptionLabel, sessionOptionsFromApi } from '@/lib/session-options';
import { classifyProductKind, type ProductKindBucket } from '@/lib/product-kind';
import nhomMapDefault from '@/data/nhom-map.json';

type SessionOpt = { id: number; name: string; status: string };

const ALL = '__ALL__';
const noteKey = (maHang: string, isOutside: boolean) => `${isOutside ? '1' : '0'}|${maHang}`;

export default function BienBanPage() {
  const [userName, setUserName] = useState('');
  const [store, setStore] = useState('');
  const [sessions, setSessions] = useState<SessionOpt[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [raw, setRaw] = useState<ExportReportRow[]>([]);
  const [counts, setCounts] = useState<ExportCountRow[]>([]);
  const [summary, setSummary] = useState<ExportSummary | null>(null);
  const [session, setSession] = useState<ExportSessionInfo | null>(null);
  const [giaVonByMa, setGiaVonByMa] = useState<Record<string, number | null>>({});
  const [kindMetaByMa, setKindMetaByMa] = useState<
    Record<string, { categoryGroup?: string | null; skuIndustry?: string | null; nhom?: string | null }>
  >({});
  /** Prefetch mẫu K9 để Xuất Excel không await (tránh trình duyệt chặn download mất user-gesture). */
  const [templateBuf, setTemplateBuf] = useState<ArrayBuffer | null>(null);

  const [scope, setScope] = useState<string>(ALL);
  const [meta, setMeta] = useState<BienBanMetaForm>(emptyBienBanMeta());
  const [notes, setNotes] = useState<Record<string, BienBanLineNote>>({});
  const [onlyLech, setOnlyLech] = useState(true);
  const [filterQ, setFilterQ] = useState('');

  const canOpen = canViewAllName(userName);
  const canEdit = isFullAdminName(userName) || isViewerName(userName);
  const pinOptional = isViewerName(userName);

  useEffect(() => {
    setUserName(localStorage.getItem('kiemke_username') || '');
    const savedStore = localStorage.getItem('kiemke_store') || '';
    if (savedStore) setStore(canonicalStoreName(savedStore) || savedStore);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const buf = await loadBienBanTemplateBuffer();
        if (!cancelled) setTemplateBuf(buf);
      } catch {
        /* sẽ thử lại khi xuất */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!store) {
      setSessions([]);
      setSessionId(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/session?store=${encodeURIComponent(store)}`);
        const json = await res.json();
        if (cancelled || !json.success) return;
        const list = sessionOptionsFromApi(json);
        setSessions(list);
        setSessionId((prev) => keepOrDefaultSessionId(list, prev));
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store]);

  const locations = useMemo(() => listBienBanLocations(counts), [counts]);

  const locationParam = scope === ALL ? '' : scope;

  const productKindByMa = useMemo(() => {
    const out: Record<string, ProductKindBucket> = {};
    const seen = new Set<string>();
    for (const r of raw) seen.add(r.maHang);
    for (const c of counts) seen.add(c.maHang);
    for (const ma of seen) {
      const m = kindMetaByMa[ma];
      out[ma] = classifyProductKind({
        categoryGroup: m?.categoryGroup,
        skuIndustry: m?.skuIndustry,
        nhom: m?.nhom || (nhomMapDefault as Record<string, string>)[ma],
      });
    }
    return out;
  }, [raw, counts, kindMetaByMa]);

  const detailsAll = useMemo(
    () =>
      buildBienBanDetailRows({
        mode: scope === ALL ? 'branch' : 'location',
        location: scope === ALL ? undefined : scope,
        rows: raw,
        counts,
        giaVonByMa,
        notesByKey: notes,
        productKindByMa,
      }),
    [scope, raw, counts, giaVonByMa, notes, productKindByMa]
  );

  const khopKho = useMemo(() => khopKhoFromBienBanDetails(detailsAll), [detailsAll]);

  const detailsView = useMemo(
    () => filterBienBanDetails(detailsAll, { onlyLech, query: filterQ }),
    [detailsAll, onlyLech, filterQ]
  );

  useEffect(() => {
    setRaw([]);
    setCounts([]);
    setSummary(null);
    setSession(null);
    setNotes({});
    setFilterQ('');
  }, [sessionId]);

  const applyDefaults = useCallback(
    (nextScope: string, nextCounts: ExportCountRow[], nextSession: ExportSessionInfo | null) => {
      const loc = nextScope === ALL ? '' : nextScope;
      const locInfo = locations.find((l) => l.location === loc);
      setMeta(
        defaultMetaForScope({
          store,
          storeLabel: displayStoreName(store),
          session: nextSession,
          location: nextScope === ALL ? ALL : loc,
          locationLabel: nextScope === ALL ? undefined : locInfo?.locationLabel,
          counts: nextCounts,
        })
      );
    },
    [store, locations]
  );

  const loadGiaiTrinh = useCallback(
    async (sid: number, loc: string, nextCounts: ExportCountRow[], nextSession: ExportSessionInfo | null) => {
      const qs = new URLSearchParams({
        store,
        sessionId: String(sid),
        location: loc,
        user: userName,
        pin: pin.trim(),
      });
      const res = await fetch(`/api/bien-ban/giai-trinh?${qs}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải giải trình');

      const defaults = defaultMetaForScope({
        store,
        storeLabel: displayStoreName(store),
        session: nextSession,
        location: loc === '' ? ALL : loc,
        locationLabel: locations.find((l) => l.location === loc)?.locationLabel,
        counts: nextCounts,
      });
      if (json.meta) {
        const m = json.meta;
        setMeta({
          soBb: m.soBb ?? '',
          diaChi: m.diaChi ?? '',
          ngayKiem: m.ngayKiem ?? '',
          gioKiem: m.gioKiem ?? '',
          phamVi: m.phamVi ?? '',
          cutOff: m.cutOff ?? '',
          chungTuCuoi: m.chungTuCuoi ?? '',
          tenGiamSat: m.tenGiamSat ?? '',
          tenQlCh: m.tenQlCh ?? '',
          tenNvKiem: m.tenNvKiem ?? '',
          tenKetoan: m.tenKetoan ?? '',
          nguoiGiaiTrinh: m.nguoiGiaiTrinh ?? '',
          ngayGui: m.ngayGui ?? '',
          nguyenNhanChinh: m.nguyenNhanChinh ?? '',
          bienPhap1: m.bienPhap1 ?? '',
          bienPhap2: m.bienPhap2 ?? '',
          bienPhap3: m.bienPhap3 ?? '',
          deXuatTrachNhiem: m.deXuatTrachNhiem ?? '',
        });
      } else {
        setMeta(defaults);
      }

      const map: Record<string, BienBanLineNote> = {};
      for (const l of json.lines || []) {
        map[noteKey(l.maHang, l.isOutside)] = {
          maHang: l.maHang,
          isOutside: l.isOutside,
          nhomNguyenNhan: l.nhomNguyenNhan || '',
          giaiTrinhCh: l.giaiTrinhCh || '',
          phuongAn: l.phuongAn || '',
          soChungTu: l.soChungTu || '',
          ghiChuKho: l.ghiChuKho || '',
        };
      }
      setNotes(map);
    },
    [store, userName, pin, locations]
  );

  const loadReport = async () => {
    if (!store) return alert('Chọn kho');
    if (!pinOptional && !pin.trim()) return alert('Nhập PIN quản trị');
    if (!sessionId) return alert('Chưa có đợt kiểm kê');
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const qs = new URLSearchParams({ store, pin: pin.trim(), user: userName, sessionId: String(sessionId) });
      const res = await fetch(`/api/export?${qs}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải được báo cáo');
      const bd = json.banDu as { applied?: number; totalQty?: number } | undefined;
      const banNote =
        bd && Number(bd.applied) > 0
          ? ` · đã trừ bán dư ${bd.applied} mã (SL ${bd.totalQty})`
          : '';

      const nextRaw: ExportReportRow[] = json.data || [];
      const nextCounts: ExportCountRow[] = json.counts || [];
      const nextSession: ExportSessionInfo | null = json.session || null;
      const metaMap: Record<string, number | null> = {};
      const kindMap: Record<
        string,
        { categoryGroup?: string | null; skuIndustry?: string | null; nhom?: string | null }
      > = {};
      const pm = json.productMeta || {};
      for (const [ma, v] of Object.entries(pm) as [
        string,
        {
          giaVon?: number | null;
          nhom?: string | null;
          categoryGroup?: string | null;
          skuIndustry?: string | null;
        },
      ][]) {
        metaMap[ma] = v?.giaVon ?? null;
        kindMap[ma] = {
          nhom: v?.nhom || (nhomMapDefault as Record<string, string>)[ma] || null,
          categoryGroup: v?.categoryGroup ?? null,
          skuIndustry: v?.skuIndustry ?? null,
        };
      }

      setRaw(nextRaw);
      setCounts(nextCounts);
      setSummary(json.summary || null);
      setSession(nextSession);
      setGiaVonByMa(metaMap);
      setKindMetaByMa(kindMap);

      await loadGiaiTrinh(sessionId, locationParam, nextCounts, nextSession);
      setMsg(
        `Đã tải ${nextRaw.length} dòng · ${nextCounts.length} lượt đếm${banNote}. Thuốc/vật tư tự điền lý do «${THUOC_VATTU_DEFAULT_GIAI_TRINH}». Lưu / Xuất Excel hoặc PDF.`
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải');
      setRaw([]);
      setCounts([]);
      setSummary(null);
      setSession(null);
    }
    setBusy(false);
  };

  const onChangeScope = async (next: string) => {
    setScope(next);
    if (!sessionId || !raw.length) {
      applyDefaults(next, counts, session);
      return;
    }
    setBusy(true);
    try {
      await loadGiaiTrinh(sessionId, next === ALL ? '' : next, counts, session);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải giải trình');
      applyDefaults(next, counts, session);
    }
    setBusy(false);
  };

  const patchNote = (row: BienBanDetailRow, patch: Partial<BienBanLineNote>) => {
    const key = noteKey(row.maHang, row.isOutside);
    setNotes((prev) => ({
      ...prev,
      [key]: {
        maHang: row.maHang,
        isOutside: row.isOutside,
        nhomNguyenNhan: prev[key]?.nhomNguyenNhan || '',
        giaiTrinhCh: prev[key]?.giaiTrinhCh || '',
        phuongAn: prev[key]?.phuongAn || '',
        soChungTu: prev[key]?.soChungTu || '',
        ghiChuKho: prev[key]?.ghiChuKho || '',
        ...patch,
      },
    }));
  };

  const saveGiaiTrinh = async () => {
    if (!canEdit) return alert('Chỉ Phuong hoặc admin được lưu giải trình.');
    if (!sessionId) return;
    if (!pinOptional && !pin.trim()) return alert('Nhập PIN để lưu');
    setBusy(true);
    setErr('');
    try {
      const lines = notesForSave();
      const res = await fetch('/api/bien-ban/giai-trinh', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store,
          sessionId,
          location: locationParam,
          user: userName,
          pin: pin.trim(),
          meta,
          lines,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không lưu được');
      const nextNotes: Record<string, BienBanLineNote> = {};
      for (const l of lines) nextNotes[noteKey(l.maHang, l.isOutside)] = l;
      setNotes(nextNotes);
      setMsg('Đã lưu giải trình (kèm mặc định thuốc/vật tư). Xuất Excel mẫu K9 hoặc PDF để in ký.');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Lỗi lưu');
    }
    setBusy(false);
  };

  const exportMau = async () => {
    if (!detailsAll.length) return alert('Hãy tải báo cáo trước.');
    setBusy(true);
    try {
      let buf = templateBuf;
      if (!buf) {
        buf = await loadBienBanTemplateBuffer();
        setTemplateBuf(buf);
      }
      const { workbook, fileName } = fillBienBanTemplateWorkbook({
        template: buf,
        storeLabel: displayStoreName(store),
        storeCode: findStore(store)?.code,
        meta,
        details: detailsAll,
      });
      // blob download — tránh writeFile sau await bị Chrome/Safari chặn
      downloadWorkbook(workbook, fileName);
      setMsg(`Đã xuất ${fileName} (đúng cấu trúc mẫu K9).`);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Không xuất được file mẫu');
    }
    setBusy(false);
  };

  const printMau = () => {
    if (!detailsAll.length) return alert('Hãy tải báo cáo trước.');
    printBienBanFromTemplate({
      storeLabel: displayStoreName(store),
      meta,
      details: detailsAll,
      locationLabel: scope === ALL ? 'Toàn chi nhánh' : locations.find((l) => l.location === scope)?.locationLabel,
    });
  };

  const exportPdf = () => {
    if (!detailsAll.length) return alert('Hãy tải báo cáo trước.');
    exportBienBanPdfFromTemplate({
      storeLabel: displayStoreName(store),
      meta,
      details: detailsAll,
      locationLabel: scope === ALL ? 'Toàn chi nhánh' : locations.find((l) => l.location === scope)?.locationLabel,
    });
    setMsg('Đã mở bản PDF mẫu K9 — chọn «Lưu thành PDF» trong hộp thoại in. Lý do thuốc/VT đã điền sẵn.');
  };

  /** Khi Lưu: ghi cả default thuốc/VT đang hiển thị (chưa sửa tay) vào DB. */
  const notesForSave = (): BienBanLineNote[] => {
    const map = new Map<string, BienBanLineNote>();
    for (const r of detailsAll) {
      map.set(noteKey(r.maHang, r.isOutside), { ...r.note });
    }
    return [...map.values()];
  };

  if (!canOpen) {
    return (
      <div className="container py-5">
        <div className="alert alert-warning fw-bold">Trang biên bản mẫu K9 dành cho Phuong hoặc admin.</div>
        <a href="/" className="btn btn-outline-primary">
          ← Về trang chính
        </a>
      </div>
    );
  }

  const setMetaField = (key: keyof BienBanMetaForm, value: string) => setMeta((m) => ({ ...m, [key]: value }));

  return (
    <div className="container-fluid py-3 py-md-4 px-3 px-md-4" style={{ maxWidth: 1500 }}>
      <ToolNav current="/bien-ban" />
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h3 className="fw-bold text-primary mb-1">Biên bản kiểm kê (mẫu K9)</h3>
          <ReportNote>
            Điền đúng file mẫu «Biên bản kiểm kê và Giải trình chênh lệch». Phuong/admin nhập giải trình → Lưu → Xuất
            Excel theo mẫu hoặc In A4 để ký.
          </ReportNote>
        </div>
        <a href="/" className="btn btn-outline-secondary btn-sm fw-bold">
          ← App kiểm kê
        </a>
      </div>

      <div className="card border-0 shadow-sm rounded-4 p-3 mb-3">
        <div className="row g-2 align-items-end">
          <div className="col-md-3">
            <label className="form-label fw-bold small mb-1">Kho</label>
            <select className="form-select" value={store} onChange={(e) => setStore(e.target.value)}>
              <option value="">— Chọn kho —</option>
              {STORE_LIST.map((s) => (
                <option key={s.name} value={s.name}>
                  {displayStoreName(s.name)}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label fw-bold small mb-1">Kỳ kiểm kê</label>
            <select
              className="form-select"
              value={sessionId ?? ''}
              onChange={(e) => setSessionId(e.target.value ? Number(e.target.value) : null)}
              disabled={!sessions.length}
            >
              {!sessions.length && <option value="">Chưa có đợt</option>}
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {sessionOptionLabel(s)}
                </option>
              ))}
            </select>
          </div>
          {!pinOptional && (
            <div className="col-md-2">
              <label className="form-label fw-bold small mb-1">PIN</label>
              <input
                type="password"
                className="form-control"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="PIN admin"
              />
            </div>
          )}
          <div className="col-md-2">
            <button className="btn btn-primary w-100 fw-bold" disabled={busy} onClick={loadReport}>
              {busy ? 'Đang tải…' : 'Tải số liệu'}
            </button>
          </div>
          <div className="col-md-2">
            <label className="form-label fw-bold small mb-1">Phạm vi</label>
            <select
              className="form-select"
              value={scope}
              onChange={(e) => void onChangeScope(e.target.value)}
              disabled={!raw.length}
            >
              <option value={ALL}>Toàn chi nhánh</option>
              {locations.map((l) => (
                <option key={l.location || '__empty'} value={l.location}>
                  Vị trí: {l.locationLabel} ({l.itemCount} mã)
                </option>
              ))}
            </select>
          </div>
        </div>
        {summary && (
          <div className="small text-muted mt-2">
            Báo cáo vận hành: {summary.totalRows} dòng · khớp {summary.match} · dư {summary.surplus} · thiếu{' '}
            {summary.shortage} · chưa kiểm {summary.uncounted} (K9 / khớp kho tính chưa kiểm = thiếu, A=0)
          </div>
        )}
        {msg && <div className="small text-success fw-bold mt-1">{msg}</div>}
        {err && <div className="small text-danger fw-bold mt-1">{err}</div>}
      </div>

      {raw.length > 0 && (
        <>
          <div className="card border-0 shadow-sm rounded-4 p-3 mb-3">
            <div className="fw-bold mb-1">Khớp kho (K9)</div>
            <div className="small text-muted mb-2">
              Mã chưa kiểm trong danh mục tính thiếu hàng, tồn thực tế A = 0. Tiền theo giá vốn.
              {scope !== ALL ? ' Phạm vi vị trí chỉ gồm mã đã đếm tại vị trí đó.' : ''}
            </div>
            <div className="table-responsive">
              <table className="table table-sm mb-0">
                <thead>
                  <tr>
                    <th>Chỉ tiêu</th>
                    <th className="text-end">Số SKU</th>
                    <th className="text-end">Số lượng</th>
                    <th className="text-end">Tiền</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Khớp kho</td>
                    <td className="text-end">{khopKho.match.skus}</td>
                    <td className="text-end">{qty(khopKho.match.qty)}</td>
                    <td className="text-end">{money(khopKho.match.value)}</td>
                  </tr>
                  <tr>
                    <td>Dư hàng</td>
                    <td className="text-end">{khopKho.surplus.skus}</td>
                    <td className="text-end">{qty(khopKho.surplus.qty)}</td>
                    <td className="text-end">{money(khopKho.surplus.value)}</td>
                  </tr>
                  <tr>
                    <td>Thiếu hàng (gồm chưa kiểm)</td>
                    <td className="text-end">{khopKho.shortage.skus}</td>
                    <td className="text-end">{qty(khopKho.shortage.qty)}</td>
                    <td className="text-end">{money(khopKho.shortage.value)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="small text-muted mt-2">
              Trong thiếu: {khopKho.uncountedAsShortage} mã chưa kiểm · SL {qty(khopKho.uncountedAsShortageQty)} ·{' '}
              {money(khopKho.uncountedAsShortageValue)}. Ngoài DM: {khopKho.outside} mã.
            </div>
          </div>

          <div className="card border-0 shadow-sm rounded-4 p-3 mb-3">
            <div className="fw-bold mb-2">I. Thông tin chung &amp; thành phần (sheet Biên bản)</div>
            <div className="row g-2">
              {(
                [
                  ['soBb', 'Số biên bản'],
                  ['diaChi', 'Địa chỉ'],
                  ['ngayKiem', 'Ngày kiểm kê'],
                  ['gioKiem', 'Giờ bắt đầu - kết thúc'],
                  ['phamVi', 'Phạm vi kiểm kê'],
                  ['cutOff', 'Cut-off tồn hệ thống'],
                  ['chungTuCuoi', 'Chứng từ bán/xuất cuối trước cut-off'],
                  ['tenGiamSat', 'Họ tên Giám sát kho vận'],
                  ['tenQlCh', 'Họ tên Quản lý cửa hàng'],
                  ['tenNvKiem', 'Họ tên Nhân viên kiểm đếm'],
                  ['tenKetoan', 'Họ tên Kế toán (nếu có)'],
                ] as [keyof BienBanMetaForm, string][]
              ).map(([key, label]) => (
                <div className="col-md-6" key={key}>
                  <label className="form-label small fw-bold mb-0">{label}</label>
                  <input
                    className="form-control form-control-sm"
                    value={meta[key]}
                    disabled={!canEdit}
                    onChange={(e) => setMetaField(key, e.target.value)}
                  />
                </div>
              ))}
            </div>

            <div className="fw-bold mt-3 mb-2">III. Giải trình cửa hàng (sheet Giải trình)</div>
            <div className="row g-2">
              {(
                [
                  ['nguoiGiaiTrinh', 'Người giải trình (QL CH)'],
                  ['ngayGui', 'Ngày gửi giải trình'],
                  ['nguyenNhanChinh', 'Nguyên nhân chính dẫn đến chênh lệch'],
                  ['bienPhap1', 'Biện pháp khắc phục 1'],
                  ['bienPhap2', 'Biện pháp khắc phục 2'],
                  ['bienPhap3', 'Biện pháp khắc phục 3'],
                  ['deXuatTrachNhiem', 'Đề xuất xác định trách nhiệm'],
                ] as [keyof BienBanMetaForm, string][]
              ).map(([key, label]) => (
                <div className={key.startsWith('bien') || key === 'nguyenNhanChinh' || key === 'deXuatTrachNhiem' ? 'col-12' : 'col-md-6'} key={key}>
                  <label className="form-label small fw-bold mb-0">{label}</label>
                  {key === 'nguyenNhanChinh' || key.startsWith('bien') || key === 'deXuatTrachNhiem' ? (
                    <textarea
                      className="form-control form-control-sm"
                      rows={2}
                      value={meta[key]}
                      disabled={!canEdit}
                      onChange={(e) => setMetaField(key, e.target.value)}
                    />
                  ) : (
                    <input
                      className="form-control form-control-sm"
                      value={meta[key]}
                      disabled={!canEdit}
                      onChange={(e) => setMetaField(key, e.target.value)}
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="d-flex flex-wrap gap-2 mt-3">
              <button type="button" className="btn btn-success fw-bold" disabled={busy || !canEdit} onClick={saveGiaiTrinh}>
                💾 Lưu giải trình
              </button>
              <button type="button" className="btn btn-dark fw-bold" disabled={busy} onClick={exportMau}>
                📄 Xuất Excel theo mẫu K9
              </button>
              <button type="button" className="btn btn-danger fw-bold" disabled={busy} onClick={exportPdf}>
                📑 Xuất PDF (ký)
              </button>
              <button type="button" className="btn btn-outline-dark fw-bold" disabled={busy} onClick={printMau}>
                🖨️ In A4
              </button>
            </div>
            <div className="small text-muted mt-2">
              Excel/PDF đúng nguyên mẫu K9 (sheet Biên bản / Chi tiết / Giải trình…). Thuốc·vật tư tự điền nhóm «
              {THUOC_VATTU_DEFAULT_NHOM}» + giải trình «{THUOC_VATTU_DEFAULT_GIAI_TRINH}» nếu còn trống. PDF: hộp thoại
              in → Lưu thành PDF. Phạm vi vị trí → lọc Chi tiết + ô Phạm vi kiểm kê.
            </div>
          </div>

          <div className="card border-0 shadow-sm rounded-4 p-3 mb-3">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
              <div className="fw-bold">Sheet Chi tiết — cột K–O (giải trình từng mã lệch)</div>
              <div className="d-flex flex-wrap gap-2 align-items-center">
                <div className="form-check m-0">
                  <input
                    id="onlyLech"
                    className="form-check-input"
                    type="checkbox"
                    checked={onlyLech}
                    onChange={(e) => setOnlyLech(e.target.checked)}
                  />
                  <label className="form-check-label small" htmlFor="onlyLech">
                    Chỉ mã lệch
                  </label>
                </div>
                <input
                  className="form-control form-control-sm"
                  style={{ width: 220 }}
                  placeholder="Tìm mã / tên / giải trình (kể cả khớp kho)"
                  value={filterQ}
                  onChange={(e) => setFilterQ(e.target.value)}
                />
                <span className="small text-muted">
                  Hiện {detailsView.length} / {detailsAll.length} (xuất đủ {detailsAll.length} dòng)
                </span>
                <span className="small text-muted">
                  Tìm luôn thấy mã khớp kho để sửa giải trình
                  {isFullAdminName(userName) ? ' hoặc số kiểm' : ''}.
                </span>
              </div>
            </div>
            <div className="table-responsive" style={{ maxHeight: 480 }}>
              <table className="table table-sm table-bordered align-middle mb-0" style={{ fontSize: 12 }}>
                <thead className="table-light sticky-top">
                  <tr>
                    <th>STT</th>
                    <th>Mã</th>
                    <th>Tên</th>
                    <th>ĐVT</th>
                    <th>HT (B)</th>
                    <th>TT (A)</th>
                    <th>CL</th>
                    <th>TT</th>
                    <th>Nhóm nguyên nhân</th>
                    <th>Giải trình CH</th>
                    <th>Phương án</th>
                    <th>Số CT</th>
                    <th>Ghi chú kho</th>
                  </tr>
                </thead>
                <tbody>
                  {detailsView.map((r, idx) => {
                    const cl = r.tonThucTe == null ? null : r.tonThucTe - r.tonHeThong;
                    return (
                      <tr key={noteKey(r.maHang, r.isOutside)}>
                        <td>{idx + 1}</td>
                        <td className="text-nowrap">{r.maHang}</td>
                        <td style={{ minWidth: 160 }}>{r.tenHang}</td>
                        <td>{r.dvt}</td>
                        <td className="text-end">{r.tonHeThong}</td>
                        <td className="text-end">
                          {r.tonThucTe ?? '—'}
                          {r.chuaKiem ? <span className="badge bg-secondary ms-1">chưa kiểm</span> : null}
                        </td>
                        <td className="text-end">{cl == null ? '—' : cl}</td>
                        <td className="text-nowrap">
                          {bienBanRowStatusLabel(r)}
                          {isFullAdminName(userName) && sessionId ? (
                            <div>
                              <a
                                className="small"
                                href={`/sua-kiem-lai?store=${encodeURIComponent(store)}&sessionId=${sessionId}&ma=${encodeURIComponent(r.maHang)}`}
                              >
                                Sửa số
                              </a>
                            </div>
                          ) : null}
                        </td>
                        <td style={{ minWidth: 160 }}>
                          <select
                            className="form-select form-select-sm"
                            disabled={!canEdit}
                            value={r.note.nhomNguyenNhan}
                            onChange={(e) => patchNote(r, { nhomNguyenNhan: e.target.value })}
                          >
                            <option value="">—</option>
                            {BIEN_BAN_NHOM_NGUYEN_NHAN.map((x) => (
                              <option key={x} value={x}>
                                {x}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td style={{ minWidth: 180 }}>
                          <input
                            className="form-control form-control-sm"
                            disabled={!canEdit}
                            value={r.note.giaiTrinhCh}
                            onChange={(e) => patchNote(r, { giaiTrinhCh: e.target.value })}
                          />
                        </td>
                        <td style={{ minWidth: 160 }}>
                          <select
                            className="form-select form-select-sm"
                            disabled={!canEdit}
                            value={r.note.phuongAn}
                            onChange={(e) => patchNote(r, { phuongAn: e.target.value })}
                          >
                            <option value="">—</option>
                            {BIEN_BAN_PHUONG_AN.map((x) => (
                              <option key={x} value={x}>
                                {x}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td style={{ minWidth: 100 }}>
                          <input
                            className="form-control form-control-sm"
                            disabled={!canEdit}
                            value={r.note.soChungTu}
                            onChange={(e) => patchNote(r, { soChungTu: e.target.value })}
                          />
                        </td>
                        <td style={{ minWidth: 120 }}>
                          <input
                            className="form-control form-control-sm"
                            disabled={!canEdit}
                            value={r.note.ghiChuKho}
                            onChange={(e) => patchNote(r, { ghiChuKho: e.target.value })}
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {!detailsView.length && (
                    <tr>
                      <td colSpan={14} className="text-center text-muted">
                        Không có dòng phù hợp bộ lọc
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
