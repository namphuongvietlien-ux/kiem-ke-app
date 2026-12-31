'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { downloadWorkbook } from '@/lib/browser-export';
import { STORE_LIST, canonicalStoreName, displayStoreName } from '@/lib/stores';
import type { ExportCountRow, ExportReportRow, ExportSessionInfo, ExportSummary } from '@/lib/export-report';
import {
  buildBienBanAllLocationsWorkbook,
  buildBienBanLinesForLocation,
  buildBienBanLocationWorkbook,
  buildBienBanWorkbook,
  filterCountsByLocation,
  listBienBanLocations,
  printBienBanAllLocations,
  printBienBanLocation,
} from '@/lib/bien-ban';
import {
  enrichReportRows,
  parseMetaWorkbook,
  type EnrichedReportRow,
  type ProductMeta,
} from '@/lib/report-enrich';
import {
  CATALOG_SCOPE_LABEL,
  catalogScopeCounts,
  filterByCatalogScope,
  type CatalogScope,
} from '@/lib/catalog-filter';
import {
  PRODUCT_KIND_SCOPE_LABEL,
  filterByProductKind,
  productKindScopeCounts,
  type ProductKindScope,
} from '@/lib/product-kind';
import {
  buildNghiVanMap,
  collectEnteredDvtsByMa,
  parseNxtkWorkbook,
  type NxtkAgg,
} from '@/lib/nxtk-import';
import nhomMapDefault from '@/data/nhom-map.json';
import { canViewAllName, isKetoanName, isViewerName } from '@/lib/adjust-auth';
import ReportNote from '@/components/ReportNote';
import { keepOrDefaultSessionId, sessionOptionLabel, sessionOptionsFromApi } from '@/lib/session-options';

type MetaStats = { matched: number; withPrice: number; withNhom: number };

type SessionOpt = { id: number; name: string; status: string; closedAt?: string | null };

type Props = {
  title: string;
  subtitle: string;
  /** Report pages keep calculation notes behind the note mark. */
  collapseNotes?: boolean;
  /**
   * true = tải số gốc chưa trừ bán dư (trang /ban-du chọn SL bán).
   * Mặc định false: báo cáo đã trừ SL bán đã lưu.
   */
  skipBanDu?: boolean;
  children: (ctx: {
    store: string;
    pin: string;
    userName: string;
    readOnly: boolean;
    /** Tên Ketoan: sửa kế toán, không sửa cấn trừ / số kiểm kê. */
    accountingEditor: boolean;
    /** admin (xem) và Ketoan tải số liệu không cần PIN Phuong. */
    pinOptional: boolean;
    sessionId: number | null;
    enriched: EnrichedReportRow[];
    enrichedAll: EnrichedReportRow[];
    catalogScope: CatalogScope;
    productKind: ProductKindScope;
    raw: ExportReportRow[];
    counts: ExportCountRow[];
    summary: ExportSummary | null;
    session: ExportSessionInfo | null;
    metaCount: number;
    priceCount: number;
    warnings: string[];
    /** Cột nghi vấn từ file NXTK (không áp vào biên bản mẫu K9). */
    nghiVanByMa: Record<string, string>;
    nxtkSkuCount: number;
    banDuApplied: number;
    banDuTotalQty: number;
  }) => React.ReactNode;
};

export default function ReportWorkbench({ title, subtitle, skipBanDu = false, collapseNotes = false, children }: Props) {
  const [userName, setUserName] = useState('');
  const [store, setStore] = useState('');
  const [sessions, setSessions] = useState<SessionOpt[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [raw, setRaw] = useState<ExportReportRow[]>([]);
  const [counts, setCounts] = useState<ExportCountRow[]>([]);
  const [summary, setSummary] = useState<ExportSummary | null>(null);
  const [session, setSession] = useState<ExportSessionInfo | null>(null);
  const [dbMeta, setDbMeta] = useState<Record<string, ProductMeta>>({});
  const [fileMeta, setFileMeta] = useState<Record<string, ProductMeta>>({});
  const [metaStats, setMetaStats] = useState<MetaStats | null>(null);
  const [metaWarnings, setMetaWarnings] = useState<string[]>([]);
  const [loadMsg, setLoadMsg] = useState('');
  const [catalogScope, setCatalogScope] = useState<CatalogScope>('all');
  const [productKind, setProductKind] = useState<ProductKindScope>('all');
  const [bienBanLocation, setBienBanLocation] = useState<string | null>(null);
  const [nxtkByMa, setNxtkByMa] = useState<Record<string, NxtkAgg>>({});
  const [nxtkMsg, setNxtkMsg] = useState('');
  const [nxtkWarnings, setNxtkWarnings] = useState<string[]>([]);
  const [banDuApplied, setBanDuApplied] = useState(0);
  const [banDuTotalQty, setBanDuTotalQty] = useState(0);
  const loadSeq = React.useRef(0);

  /** Ưu tiên file Excel (nếu nạp) đè lên meta từ DB web */
  const meta = useMemo(() => {
    const out: Record<string, ProductMeta> = { ...dbMeta };
    for (const [k, v] of Object.entries(fileMeta)) {
      const prev = out[k] || { nhom: '', giaVon: null };
      out[k] = {
        nhom: v.nhom || prev.nhom,
        giaVon: v.giaVon != null ? v.giaVon : prev.giaVon,
        categoryGroup: v.categoryGroup ?? prev.categoryGroup ?? null,
        skuIndustry: v.skuIndustry ?? prev.skuIndustry ?? null,
      };
    }
    return out;
  }, [dbMeta, fileMeta]);

  const accountingEditor = isKetoanName(userName);
  const readOnly = isViewerName(userName);
  const pinOptional = readOnly || accountingEditor;
  const isAdmin = canViewAllName(userName) || accountingEditor;

  useEffect(() => {
    setUserName(localStorage.getItem('kiemke_username') || '');
    const savedStore = localStorage.getItem('kiemke_store') || '';
    if (savedStore) setStore(canonicalStoreName(savedStore) || savedStore);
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

  const enrichedAll = useMemo(
    () =>
      enrichReportRows(raw, {
        meta,
        nhomMap: nhomMapDefault as Record<string, string>,
      }),
    [raw, meta]
  );
  const scopeCounts = useMemo(() => catalogScopeCounts(enrichedAll), [enrichedAll]);
  const afterCatalog = useMemo(
    () => filterByCatalogScope(enrichedAll, catalogScope),
    [enrichedAll, catalogScope]
  );
  const kindCounts = useMemo(() => productKindScopeCounts(afterCatalog), [afterCatalog]);
  const enriched = useMemo(
    () => filterByProductKind(afterCatalog, productKind),
    [afterCatalog, productKind]
  );

  const nghiVanByMa = useMemo(() => {
    if (!Object.keys(nxtkByMa).length || !raw.length) return {};
    const entered = collectEnteredDvtsByMa(counts);
    return buildNghiVanMap(
      raw.map((r) => ({
        maHang: r.maHang,
        dvt: r.dvt,
        slHeThong: r.slHeThong,
        slThucTe: r.slThucTe,
        trangThai: r.trangThai,
      })),
      nxtkByMa,
      entered
    );
  }, [nxtkByMa, raw, counts]);

  const enrichedWithNghi = useMemo(
    () => enriched.map((r) => ({ ...r, nghiVan: nghiVanByMa[r.maHang] || r.nghiVan || '' })),
    [enriched, nghiVanByMa]
  );

  const metaCount = enriched.filter((r) => r.nhom && r.nhom !== 'Chưa phân nhóm').length;
  const priceCount = enriched.filter((r) => r.giaVon != null).length;

  const loadReport = useCallback(async () => {
    if (!store) return alert('Chọn kho');
    if (!pinOptional && !pin.trim()) return alert('Nhập PIN quản trị');
    setBusy(true);
    setErr('');
    setLoadMsg('');
    const seq = ++loadSeq.current;
    try {
      if (!sessionId) {
        setErr('Chọn kỳ kiểm kê');
        setBusy(false);
        return;
      }
      const qs = new URLSearchParams({ store, pin: pin.trim(), user: userName, sessionId: String(sessionId) });
      if (skipBanDu) qs.set('skipBanDu', '1');
      const res = await fetch(`/api/export?${qs}`);
      const json = await res.json();
      if (seq !== loadSeq.current) return;
      if (!json.success) throw new Error(json.error || 'Không tải được báo cáo');
      setRaw(json.data || []);
      setCounts(json.counts || []);
      setSummary(json.summary || null);
      setSession(json.session || null);
      setDbMeta(json.productMeta || {});
      setMetaStats(json.metaStats || null);
      const bd = json.banDu as { applied?: number; totalQty?: number; skipped?: boolean } | undefined;
      const bdN = Number(bd?.applied) || 0;
      const bdQty = Number(bd?.totalQty) || 0;
      setBanDuApplied(bdN);
      setBanDuTotalQty(bdQty);
      const n = (json.data || []).length;
      const ms = json.metaStats as MetaStats | undefined;
      const banNote =
        skipBanDu
          ? ' · số gốc (chưa trừ bán dư)'
          : bdN > 0
            ? ` · đã trừ bán dư ${bdN} mã (SL ${bdQty})`
            : '';
      setLoadMsg(
        ms
          ? `Đã tải ${n} dòng · khớp web ${ms.matched} mã · có giá ${ms.withPrice} · có nhóm ${ms.withNhom}.${banNote}`
          : `Đã tải ${n} dòng báo cáo.${banNote}`
      );
    } catch (e: any) {
      if (seq !== loadSeq.current) return;
      setErr(e?.message || 'Lỗi tải báo cáo');
      setRaw([]);
      setCounts([]);
      setSummary(null);
      setSession(null);
      setDbMeta({});
      setMetaStats(null);
      setBanDuApplied(0);
      setBanDuTotalQty(0);
    }
    if (seq === loadSeq.current) setBusy(false);
  }, [store, pin, pinOptional, userName, sessionId, skipBanDu]);

  useEffect(() => {
    setRaw([]);
    setCounts([]);
    setSummary(null);
    setSession(null);
    setDbMeta({});
    setMetaStats(null);
    setLoadMsg('');
    setBanDuApplied(0);
    setBanDuTotalQty(0);
  }, [sessionId, store]);

  useEffect(() => {
    if (!pinOptional || !store || !sessionId || !userName) return;
    void loadReport();
  }, [pinOptional, store, sessionId, userName, loadReport]);

  const onMetaFile = async (file: File | null) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const { meta: parsed, warnings } = parseMetaWorkbook(buf);
      setFileMeta(parsed);
      setMetaWarnings(warnings.length ? warnings : ['Đã nạp file — sẽ đè nhóm/giá lên dữ liệu web khi trùng mã.']);
    } catch {
      alert('Không đọc được file giá/nhóm.');
    }
  };

  const onNxtkFile = async (file: File | null) => {
    if (!file) return;
    if (!store) return alert('Chọn kho trước khi import NXTK.');
    setBusy(true);
    setNxtkMsg('');
    setNxtkWarnings([]);
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseNxtkWorkbook(buf, store);
      setNxtkByMa(parsed.byMa);
      setNxtkWarnings(parsed.warnings);
      const flagged = Object.keys(
        buildNghiVanMap(
          raw.map((r) => ({
            maHang: r.maHang,
            dvt: r.dvt,
            slHeThong: r.slHeThong,
            slThucTe: r.slThucTe,
            trangThai: r.trangThai,
          })),
          parsed.byMa,
          collectEnteredDvtsByMa(counts)
        )
      ).length;
      setNxtkMsg(
        `NXTK: ${parsed.skuCount} mã · ${parsed.rowCount} dòng (${parsed.storeLabelInFile}${
          parsed.period ? ` · ${parsed.period}` : ''
        }) → ${flagged} mã có nghi vấn. Cột «Nghi vấn» hiện trên báo cáo Excel (không vào mẫu K9).`
      );
    } catch (e: unknown) {
      setNxtkByMa({});
      setNxtkMsg('');
      alert(e instanceof Error ? e.message : 'Không đọc được file NXTK.');
    }
    setBusy(false);
  };

  const bienBanLocations = useMemo(() => listBienBanLocations(counts), [counts]);
  const selectedBienBanLocation =
    bienBanLocation != null && bienBanLocations.some((l) => l.location === bienBanLocation)
      ? bienBanLocation
      : bienBanLocations[0]?.location ?? null;

  const exportBienBanBranch = () => {
    if (!raw.length || !summary) {
      alert('Hãy tải báo cáo trước khi xuất biên bản.');
      return;
    }
    if (
      !confirm(
        'Biên bản cả chi nhánh có thể rất dài (hàng trăm trang). Nên in biên bản theo từng vị trí (A4) để ký.\n\nVẫn xuất file cả chi nhánh?'
      )
    ) {
      return;
    }
    const { workbook, fileName } = buildBienBanWorkbook({
      storeLabel: displayStoreName(store),
      session,
      rows: raw,
      counts,
      summary,
    });
    downloadWorkbook(workbook, fileName);
  };

  const exportBienBanLocation = (mode: 'print' | 'excel') => {
    if (!counts.length) {
      alert('Hãy tải báo cáo trước khi xuất biên bản theo vị trí.');
      return;
    }
    if (selectedBienBanLocation == null) {
      alert('Chọn vị trí cần xuất biên bản.');
      return;
    }
    const atLoc = filterCountsByLocation(counts, selectedBienBanLocation);
    if (!atLoc.length) {
      alert('Vị trí này chưa có lượt đếm.');
      return;
    }
    const lines = buildBienBanLinesForLocation(atLoc);
    const locInfo = bienBanLocations.find((l) => l.location === selectedBienBanLocation);
    const meta = {
      storeLabel: displayStoreName(store),
      location: selectedBienBanLocation,
      locationLabel:
        locInfo?.locationLabel ||
        (selectedBienBanLocation.trim() ? selectedBienBanLocation : '(Không có vị trí)'),
      session,
    };
    if (mode === 'print') {
      printBienBanLocation({ meta, lines, countsAtLocation: atLoc });
    } else {
      const { workbook, fileName } = buildBienBanLocationWorkbook({ meta, lines, countsAtLocation: atLoc });
      downloadWorkbook(workbook, fileName);
    }
  };

  const exportBienBanAllLocations = () => {
    if (!counts.length) {
      alert('Hãy tải báo cáo trước khi xuất biên bản theo vị trí.');
      return;
    }
    const { workbook, fileName } = buildBienBanAllLocationsWorkbook({
      storeLabel: displayStoreName(store),
      session,
      counts,
    });
    downloadWorkbook(workbook, fileName);
  };

  const printBienBanAllZones = () => {
    if (!counts.length) {
      alert('Hãy tải báo cáo trước khi in biên bản theo vị trí.');
      return;
    }
    if (!bienBanLocations.length) {
      alert('Chưa có lượt đếm theo vị trí để in.');
      return;
    }
    if (
      !confirm(
        `In lại biên bản A4 cho ${bienBanLocations.length} vị trí?\nMỗi vị trí một trang — một lệnh in.`
      )
    ) {
      return;
    }
    const locations = bienBanLocations.map((loc) => {
      const atLoc = filterCountsByLocation(counts, loc.location);
      return {
        meta: {
          storeLabel: displayStoreName(store),
          location: loc.location,
          locationLabel: loc.locationLabel,
          session,
        },
        lines: buildBienBanLinesForLocation(atLoc),
        countsAtLocation: atLoc,
      };
    });
    printBienBanAllLocations({ locations, storeLabel: displayStoreName(store) });
  };

  if (!isAdmin) {
    return (
      <div className="container py-5">
        <div className="alert alert-warning fw-bold">
          Trang dành cho Phuong, tên <strong>admin</strong> (chỉ xem) hoặc <strong>Ketoan</strong> (sửa phần kế toán).
        </div>
        <a href="/" className="btn btn-outline-primary">
          ← Về trang chính
        </a>
      </div>
    );
  }

  return (
    <div className="container-fluid py-3 py-md-4 px-3 px-md-4" style={{ maxWidth: 1400 }}>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h3 className="fw-bold text-primary mb-1">{title}</h3>
          {collapseNotes ? (
            <ReportNote>
              {subtitle}
              {readOnly ? ' Chế độ chỉ xem (admin): không lưu, không gửi, không sửa số.' : ''}
              {accountingEditor ? ' Kế toán: xác nhận, sửa SL đề xuất và xuất MISA. Không sửa số đã kiểm.' : ''}
            </ReportNote>
          ) : (
            <p className="text-muted mb-0 small">
              {subtitle}
              {readOnly ? ' · Chế độ chỉ xem (admin): không lưu, không gửi, không sửa số.' : ''}
              {accountingEditor ? ' · Kế toán: xác nhận, sửa SL đề xuất và xuất MISA. Không sửa số đã kiểm.' : ''}
            </p>
          )}
        </div>
        <a href="/" className="btn btn-outline-secondary btn-sm fw-bold">
          ← App kiểm kê
        </a>
      </div>

      <div className="card border-0 shadow-sm rounded-4 p-3 mb-3">
        <div className="row g-2 align-items-end">
          <div className="col-md-3">
            <label className="form-label fw-bold small mb-1">Kho</label>
            <select
              className="form-select"
              value={store}
              onChange={(e) => setStore(e.target.value)}
            >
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
              {busy ? 'Đang tải…' : 'Tải báo cáo'}
            </button>
          </div>
          <div className="col-md-2">
            <label className="form-label fw-bold small mb-1">Đè Excel (tuỳ chọn)</label>
            <input
              type="file"
              className="form-control form-control-sm"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => onMetaFile(e.target.files?.[0] || null)}
            />
          </div>
        </div>
        <div className="row g-2 align-items-end mt-1">
          <div className="col-md-8">
            <label className="form-label fw-bold small mb-1">
              Import NXTK — «CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA» → cột Nghi vấn (không vào mẫu K9)
            </label>
            <input
              type="file"
              className="form-control form-control-sm"
              accept=".xlsx,.xls"
              onChange={(e) => onNxtkFile(e.target.files?.[0] || null)}
            />
          </div>
          <div className="col-md-4 small text-muted">
            Cờ: sai ĐVT vs NXTK, tồn cuối kỳ NXTK ≠ HT, ĐVT nhập đếm lệch, mã không có trong NXTK.
          </div>
        </div>
        {nxtkMsg && <div className="small text-success fw-bold mt-2">{nxtkMsg}</div>}
        {nxtkWarnings.map((w) => (
          <div key={w} className="small text-warning fw-bold mt-1">
            ⚠ {w}
          </div>
        ))}
        {raw.length > 0 && summary && (
          <div className="mt-3 pt-3 border-top">
            <div className="fw-bold small mb-2">Biên bản kiểm kê theo vị trí (in A4 để ký)</div>
            <div className="row g-2 align-items-end">
              <div className="col-md-4">
                <label className="form-label fw-bold small mb-1">Chọn vị trí</label>
                <select
                  className="form-select form-select-sm"
                  value={selectedBienBanLocation ?? ''}
                  onChange={(e) => setBienBanLocation(e.target.value)}
                  disabled={!bienBanLocations.length}
                >
                  {!bienBanLocations.length && <option value="">Chưa có lượt đếm theo vị trí</option>}
                  {bienBanLocations.map((l) => (
                    <option key={l.location || '__empty'} value={l.location}>
                      {l.locationLabel} · {l.itemCount} mã · {l.rowCount} dòng
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-8 d-flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-dark btn-sm fw-bold"
                  onClick={() => exportBienBanLocation('print')}
                  disabled={busy || !bienBanLocations.length}
                >
                  🖨️ In biên bản A4
                </button>
                <button
                  type="button"
                  className="btn btn-outline-dark btn-sm fw-bold"
                  onClick={() => exportBienBanLocation('excel')}
                  disabled={busy || !bienBanLocations.length}
                >
                  📄 Excel vị trí này
                </button>
                <button
                  type="button"
                  className="btn btn-dark btn-sm fw-bold"
                  onClick={printBienBanAllZones}
                  disabled={busy || !bienBanLocations.length}
                  title="In biên bản A4 mọi vị trí — một lệnh in"
                >
                  🖨️ In lại tất cả các khu
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm fw-bold"
                  onClick={exportBienBanAllLocations}
                  disabled={busy || !bienBanLocations.length}
                >
                  📑 Excel mọi vị trí (mỗi sheet)
                </button>
              </div>
            </div>
            <div className="mt-2 d-flex flex-wrap gap-2 align-items-center">
              <a className="btn btn-dark btn-sm fw-bold" href="/bien-ban">
                📋 Biên bản mẫu K9 (giải trình + xuất)
              </a>
              <button
                type="button"
                className="btn btn-outline-dark btn-sm"
                onClick={exportBienBanBranch}
                disabled={busy}
              >
                📄 Biên bản cả chi nhánh (Excel cũ — có thể rất dài)
              </button>
              <span className="small text-muted">Ưu tiên mẫu K9; ký A4 theo vị trí trên /bien-ban hoặc ZonePanel.</span>
            </div>
          </div>
        )}
        <div className="small text-muted mt-2">
          Nhóm + giá lấy từ <strong>database web</strong> (<code>public.products</code>: category_group / giá bán;
          giá vốn nếu &gt; 0). Excel chỉ để đè khi thiếu mã. Fallback map DanhSach: {Object.keys(nhomMapDefault).length} mã.
          {raw.length > 0 && (
            <>
              {' '}
              · Báo cáo: <strong>{raw.length}</strong>
              {metaStats && (
                <>
                  {' '}
                  · web khớp <strong>{metaStats.matched}</strong> · giá <strong>{metaStats.withPrice}</strong> · nhóm{' '}
                  <strong>{metaStats.withNhom}</strong>
                </>
              )}
              {' '}
              · sau enrich: nhóm <strong>{metaCount}</strong> · giá <strong>{priceCount}</strong>
            </>
          )}
        </div>
        {loadMsg && <div className="small text-success fw-bold mt-1">{loadMsg}</div>}
        {err && <div className="small text-danger fw-bold mt-1">{err}</div>}
        {metaWarnings.map((w) => (
          <div key={w} className="small text-warning fw-bold mt-1">
            ⚠ {w}
          </div>
        ))}

        {raw.length > 0 && (
          <div className="mt-3 pt-3 border-top">
            <div className="fw-bold small mb-2">Lọc danh mục đang xem</div>
            <div className="btn-group flex-wrap" role="group">
              {(['all', 'in', 'out'] as CatalogScope[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`btn btn-sm fw-bold ${catalogScope === s ? 'btn-primary' : 'btn-outline-primary'}`}
                  onClick={() => setCatalogScope(s)}
                >
                  {CATALOG_SCOPE_LABEL[s]}
                  <span className="badge bg-light text-dark ms-1">
                    {s === 'all' ? scopeCounts.all : s === 'in' ? scopeCounts.in : scopeCounts.out}
                  </span>
                </button>
              ))}
            </div>
            <div className="fw-bold small mb-2 mt-3">Lọc loại hàng</div>
            <div className="btn-group flex-wrap" role="group">
              {(['all', 'thuoc_vattu', 'hang_hoa'] as ProductKindScope[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`btn btn-sm fw-bold ${productKind === s ? 'btn-dark' : 'btn-outline-dark'}`}
                  onClick={() => setProductKind(s)}
                >
                  {PRODUCT_KIND_SCOPE_LABEL[s]}
                  <span className="badge bg-light text-dark ms-1">
                    {s === 'all' ? kindCounts.all : s === 'thuoc_vattu' ? kindCounts.thuoc_vattu : kindCounts.hang_hoa}
                  </span>
                </button>
              ))}
            </div>
            <div className="small text-muted mt-2">
              Đang hiện <strong>{enriched.length}</strong> / {enrichedAll.length} dòng ·{' '}
              <span className="badge bg-success">Trong DM</span> /{' '}
              <span className="badge bg-warning text-dark">Ngoài DM</span>
              {' · '}
              <span className="badge bg-info text-dark">Thuốc/VT</span> /{' '}
              <span className="badge bg-primary">Hàng hóa</span>
              {' · nhóm từ '}
              <code>category_group</code> / <code>sku_industry</code> (web) hoặc map DanhSach.
            </div>
          </div>
        )}
      </div>

      {children({
        store,
        pin,
        userName,
        readOnly,
        accountingEditor,
        pinOptional,
        sessionId,
        enriched: enrichedWithNghi,
        enrichedAll,
        catalogScope,
        productKind,
        raw,
        counts,
        summary,
        session,
        metaCount,
        priceCount,
        warnings: metaWarnings,
        nghiVanByMa,
        nxtkSkuCount: Object.keys(nxtkByMa).length,
        banDuApplied,
        banDuTotalQty,
      })}
    </div>
  );
}
