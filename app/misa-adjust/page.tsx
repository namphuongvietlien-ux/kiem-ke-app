'use client';

import React, { useMemo, useRef, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ReportWorkbench from '@/components/ReportWorkbench';
import ToolNav from '@/components/ToolNav';
import MisaCatalogGate from '@/components/MisaCatalogGate';
import {
  AdjustRow,
  MISA_MAX_SKU_PER_FILE,
  applyCurrentStockToRows,
  buildCurrentStockMap,
  buildMisaWorkbook,
  chunkRows,
  lockInventoryVariance,
  misaFileName,
  parseDiffWorkbook,
  rowsFromAdjustLines,
  rowsFromExportData,
} from '@/lib/misa-kiem-ke';
import { applySurplusSalesToAdjustRows, type SurplusSaleWorkspacePayload } from '@/lib/surplus-sale';
import { partitionAdjustByMisaCatalog, type MisaCatalogParse } from '@/lib/misa-catalog-gate';
import { parseStockFile } from '@/lib/import-excel';
import { displayStoreName } from '@/lib/stores';
import type { ExportCountRow, ExportReportRow, ExportSessionInfo } from '@/lib/export-report';
import type { CatalogScope } from '@/lib/catalog-filter';
import { CATALOG_SCOPE_LABEL } from '@/lib/catalog-filter';
import { PRODUCT_KIND_SCOPE_LABEL, type ProductKindScope } from '@/lib/product-kind';
import ReplaceSkuHitList from '@/components/ReplaceSkuHitList';

type SearchHit = {
  maHang: string;
  maVach: string;
  ten: string;
  dvt: string;
  catalogKind?: string;
};

export default function MisaAdjustPage() {
  return (
    <ReportWorkbench
      title="Xử lý lệch kho → xuất MISA"
      subtitle={`Nạp lệch → tồn HT → danh mục MISA (chỉ xuất mã có trong file cập nhật TT hàng hóa) → ≤ ${MISA_MAX_SKU_PER_FILE} SKU/file.`}
    >
      {({ store, pin, userName, sessionId, session, enriched, raw, counts, catalogScope, productKind, readOnly, pinOptional }) => (
        <>
          <ToolNav current="/misa-adjust" />
          <MisaBody
            store={store}
            pin={pin}
            userName={userName}
            sessionId={sessionId}
            session={session}
            report={raw}
            counts={counts}
            catalogScope={catalogScope}
            productKind={productKind}
            allowedMaHang={new Set(enriched.map((r) => r.maHang))}
            hasDbData={enriched.length > 0 || counts.length > 0}
            readOnly={readOnly}
            pinOptional={pinOptional}
          />
        </>
      )}
    </ReportWorkbench>
  );
}

function MisaBody({
  store,
  pin,
  userName,
  sessionId,
  session,
  report,
  counts,
  catalogScope,
  productKind,
  allowedMaHang,
  hasDbData,
  readOnly,
  pinOptional,
}: {
  store: string;
  pin: string;
  userName: string;
  sessionId: number | null;
  session: ExportSessionInfo | null;
  report: ExportReportRow[];
  counts: ExportCountRow[];
  catalogScope: CatalogScope;
  productKind: ProductKindScope;
  allowedMaHang: Set<string>;
  hasDbData: boolean;
  readOnly: boolean;
  pinOptional: boolean;
}) {
  const [storeLabel, setStoreLabel] = useState('');
  const [rows, setRows] = useState<AdjustRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [onlyDiff, setOnlyDiff] = useState(true);

  const [stockFileName, setStockFileName] = useState('');
  const [stockMeta, setStockMeta] = useState<{ sku: number; totalQty: number; period: string } | null>(null);
  const [stockApplied, setStockApplied] = useState(false);
  const [stockError, setStockError] = useState('');

  const [misaCatalog, setMisaCatalog] = useState<MisaCatalogParse | null>(null);
  const [misaCatalogError, setMisaCatalogError] = useState('');

  const [editId, setEditId] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeq = useRef(0);
  const stockInputRef = useRef<HTMLInputElement>(null);

  const label = storeLabel || displayStoreName(store) || session?.name || 'KiemKe';

  const visible = useMemo(() => {
    const t = filter.trim().toLowerCase();
    if (!t) return rows;
    return rows.filter(
      (r) =>
        r.maHang.toLowerCase().includes(t) ||
        r.originalMaHang.toLowerCase().includes(t) ||
        r.tenHang.toLowerCase().includes(t) ||
        r.userName.toLowerCase().includes(t)
    );
  }, [rows, filter]);

  const included = useMemo(() => rows.filter((r) => !r.excluded), [rows]);
  const catalogSplit = useMemo(
    () => partitionAdjustByMisaCatalog(included, misaCatalog?.allowSet ?? null),
    [included, misaCatalog]
  );
  const exportRows = catalogSplit.unknown ? [] : catalogSplit.inCatalog;
  const missingCatalogRows = catalogSplit.unknown ? [] : catalogSplit.missing;
  const parts = useMemo(() => chunkRows(exportRows, MISA_MAX_SKU_PER_FILE), [exportRows]);

  const clearCurrentStock = () => {
    setStockFileName('');
    setStockMeta(null);
    setStockApplied(false);
    setStockError('');
    if (stockInputRef.current) stockInputRef.current.value = '';
  };

  const clearMisaCatalog = () => {
    setMisaCatalog(null);
    setMisaCatalogError('');
  };

  const applyParsed = (parsed: AdjustRow[], w: string[], sourceMsg: string) => {
    setRows(lockInventoryVariance(parsed));
    setWarnings(w);
    setMsg(sourceMsg);
    clearCurrentStock();
    clearMisaCatalog();
    if (!storeLabel && store) setStoreLabel(displayStoreName(store));
  };

  /** Trừ SL bán dư thiếu tồn (workspace hoặc dòng KT) khỏi chênh lệch trước khi xuất. */
  const fetchAndApplyBanDu = async (base: AdjustRow[], w: string[]): Promise<{ rows: AdjustRow[]; warnings: string[] }> => {
    if (!store || !sessionId) return { rows: base, warnings: w };
    try {
      const qs = new URLSearchParams({
        store,
        sessionId: String(sessionId),
        pin: pin.trim(),
        user: userName,
      });
      const res = await fetch(`/api/surplus-sale-workspace?${qs}`);
      const json = await res.json();
      if (!json.success) return { rows: base, warnings: w };
      const payload = json.payload as SurplusSaleWorkspacePayload;
      const sales = (payload?.lines || []).filter((l) => l.selected && Number(l.qtyBan) > 0);
      if (!sales.length) return { rows: base, warnings: w };
      const { rows: next, applied, totalQty } = applySurplusSalesToAdjustRows(base, sales);
      return {
        rows: next,
        warnings: [
          ...w,
          `Đã trừ bán dư thiếu tồn: ${applied} mã · tổng SL bán ${totalQty} (từ /ban-du).`,
        ],
      };
    } catch {
      return { rows: base, warnings: [...w, 'Không tải được workspace bán dư (bỏ qua).'] };
    }
  };

  const loadFromDbReport = async () => {
    if (!hasDbData) {
      alert('Hãy bấm «Tải báo cáo» phía trên (kho + PIN) trước.');
      return;
    }
    setBusy(true);
    try {
      const scopedReport = report.filter((r) => allowedMaHang.has(r.maHang));
      const scopedCounts = counts.filter((c) => allowedMaHang.has(c.maHang));
      const { rows: parsed, warnings: w } = rowsFromExportData(scopedReport, scopedCounts, {
        onlyDiff,
        catalogScope: 'all',
      });
      const withBan = await fetchAndApplyBanDu(parsed, [
        ...w,
        `Phạm vi DM: ${CATALOG_SCOPE_LABEL[catalogScope]}`,
        `Loại hàng: ${PRODUCT_KIND_SCOPE_LABEL[productKind]}`,
      ]);
      applyParsed(
        withBan.rows,
        withBan.warnings,
        `Đã nạp ${withBan.rows.length} mã từ DB đợt «${session?.name || ''}» (${CATALOG_SCOPE_LABEL[catalogScope]} · ${PRODUCT_KIND_SCOPE_LABEL[productKind]}). Tiếp theo: upload tồn hiện tại.`
      );
    } catch (e) {
      console.error(e);
      alert('Không chuyển được dữ liệu DB sang bảng MISA.');
    }
    setBusy(false);
  };

  const loadFromKeToan = async () => {
    if (!store || !sessionId || (!pinOptional && !pin.trim())) {
      alert(pinOptional ? 'Cần kho + đợt (tải báo cáo phía trên).' : 'Cần kho + PIN + đợt (tải báo cáo phía trên).');
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      const qs = new URLSearchParams({ store, pin: pin.trim(), sessionId: String(sessionId), user: userName });
      const res = await fetch(`/api/adjustments?${qs}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải adjust_lines');
      const allLines = (json.data || []) as {
        id: number;
        maHang: string;
        ten: string;
        dvt: string;
        maVach: string;
        qtyDeXuat: number;
        qtyHeThong: number;
        status: string;
        note?: string;
        createdBy?: string;
        loai?: string;
      }[];
      const banDu = allLines.filter(
        (l) =>
          l.loai === 'ban_du_thieu_ton' &&
          (l.status === 'da_xac_nhan' || l.status === 'da_upload' || l.status === 'cho_xac_nhan')
      );
      const invent = allLines.filter((l) => l.loai !== 'ban_du_thieu_ton');
      const { rows: parsed, warnings: w } = rowsFromAdjustLines(invent);
      let next = parsed;
      let warnings = [...w];
      if (banDu.length) {
        const applied = applySurplusSalesToAdjustRows(
          next,
          banDu.map((l) => ({ maHang: l.maHang, qtyBan: Number(l.qtyDeXuat) || 0, selected: true }))
        );
        next = applied.rows;
        warnings.push(
          `Đã trừ ${applied.applied} mã bán dư từ KT (loại ban_du_thieu_ton) · SL ${applied.totalQty}.`
        );
      } else {
        const withWs = await fetchAndApplyBanDu(next, warnings);
        next = withWs.rows;
        warnings = withWs.warnings;
      }
      applyParsed(next, warnings, `Đã nạp ${next.length} mã từ dòng kế toán. Tiếp theo: upload tồn hiện tại.`);
    } catch (e: any) {
      alert(e?.message || 'Lỗi tải KT');
    }
    setBusy(false);
  };

  const onPickDiffFile = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setMsg('');
    try {
      const buf = await file.arrayBuffer();
      const { rows: parsed, warnings: w } = parseDiffWorkbook(buf);
      applyParsed(parsed, w, `Đã nạp ${parsed.length} mã từ file ${file.name} (Excel lệch). Tiếp theo: upload tồn hiện tại.`);
      const base = file.name.replace(/\.xlsx?$/i, '');
      if (base) setStoreLabel(base.slice(0, 40));
    } catch (e) {
      console.error(e);
      alert('Không đọc được file Excel.');
    }
    setBusy(false);
  };

  const onPickCurrentStock = async (file: File | null) => {
    if (!file) return;
    if (!store) {
      alert('Chọn kho phía trên trước khi nạp tồn hiện tại.');
      return;
    }
    if (!rows.length) {
      alert('Hãy nạp lệch kiểm kê (DB / KT / Excel) trước, rồi mới upload tồn hiện tại.');
      return;
    }
    setBusy(true);
    setStockError('');
    setMsg('');
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseStockFile(buf, store);
      if (!parsed.rows.length) {
        throw new Error(`File không có dòng tồn của kho ${displayStoreName(store)}. Kiểm tra đúng chi nhánh.`);
      }
      const map = buildCurrentStockMap(parsed.rows);
      const { rows: next, matched, missing } = applyCurrentStockToRows(rows, map);
      setRows(next);
      setStockFileName(file.name);
      setStockMeta({
        sku: parsed.rows.length,
        totalQty: parsed.totalQty,
        period: parsed.period || '',
      });
      setStockApplied(true);
      setWarnings((prev) => [
        ...prev.filter((w) => !w.startsWith('Tồn hiện tại:')),
        `Tồn hiện tại: ${parsed.rows.length} mã kho ${displayStoreName(store)} · khớp ${matched} / thiếu trong file ${missing} (thiếu = coi tồn HT = 0).`,
      ]);
      setMsg(
        `Đã gắn tồn hiện tại từ «${file.name}». SL xuất MISA = tồn HT + chênh lệch kiểm kê. Có thể xuất ≤ ${MISA_MAX_SKU_PER_FILE} SKU/file.`
      );
    } catch (e: any) {
      console.error(e);
      clearCurrentStock();
      setStockError(e?.message || 'Không đọc được file tồn kho.');
      alert(e?.message || 'Không đọc được file tồn kho.');
    }
    setBusy(false);
  };

  const updateRow = (id: string, patch: Partial<AdjustRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const openReplace = (row: AdjustRow) => {
    setEditId(row.id);
    setSearchQ(row.maHang);
    setSearchHits([]);
  };

  const runSearch = (q: string) => {
    setSearchQ(q);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (q.trim().length < 2) {
      setSearchHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const seq = ++searchSeq.current;
    searchTimer.current = setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q: q.trim(), store });
        if (sessionId) qs.set('sessionId', String(sessionId));
        const res = await fetch(`/api/search?${qs.toString()}`);
        const json = await res.json();
        if (seq !== searchSeq.current) return;
        setSearchHits(Array.isArray(json.data) ? json.data : []);
      } catch {
        if (seq === searchSeq.current) setSearchHits([]);
      }
      if (seq === searchSeq.current) setSearching(false);
    }, 200);
  };

  const applyProduct = (hit: SearchHit) => {
    if (!editId) return;
    updateRow(editId, {
      maHang: hit.maHang,
      maVach: hit.maVach || '',
      tenHang: hit.ten || '',
      dvt: hit.dvt || '-',
    });
    setEditId(null);
    setSearchHits([]);
    setSearchQ('');
  };

  const exportMisa = async () => {
    if (!included.length) {
      alert('Không có dòng nào để xuất.');
      return;
    }
    if (!stockApplied) {
      alert(
        'Bắt buộc upload file tồn kho hiện tại (TỔNG HỢP TỒN KHO) đúng chi nhánh trước khi xuất MISA.\n\n' +
          'SL xuất = tồn hiện tại + chênh lệch kiểm kê — tránh lệch vì bán hàng trong lúc đợt còn mở.'
      );
      return;
    }
    if (!misaCatalog) {
      alert(
        'Bắt buộc upload file danh mục MISA («Nhập khẩu cập nhật thông tin hàng hóa») trước khi xuất.\n\n' +
          'Chỉ mã có trong danh mục mới được xuất. Mã thiếu: tải danh sách để tạo hàng trên MISA trước.'
      );
      return;
    }
    if (!exportRows.length) {
      alert(
        `Không có mã nào trong danh mục MISA để xuất (${missingCatalogRows.length} mã thiếu).\n` +
          'Tải danh sách mã thiếu → tạo hàng trên MISA → upload lại danh mục.'
      );
      return;
    }
    if (missingCatalogRows.length > 0) {
      const ok = confirm(
        `Xuất ${exportRows.length} mã có trong danh mục MISA.\n` +
          `Bỏ qua ${missingCatalogRows.length} mã chưa có trên MISA (tải danh sách mã thiếu để tạo hàng trước).\n\nTiếp tục xuất?`
      );
      if (!ok) return;
    }
    const invalid = exportRows.filter((r) => !r.maHang.trim() || !r.dvt.trim() || !Number.isFinite(r.slThucTe));
    if (invalid.length) {
      alert(`Có ${invalid.length} dòng thiếu Mã hàng / ĐVT / Số lượng.`);
      return;
    }

    setBusy(true);
    try {
      const chunks = chunkRows(exportRows, MISA_MAX_SKU_PER_FILE);
      for (let i = 0; i < chunks.length; i++) {
        const wb = buildMisaWorkbook(chunks[i], {
          title: `DANH MỤC HÀNG HÓA KIỂM KÊ 1 PHẦN (${i + 1}/${chunks.length})`,
        });
        XLSX.writeFile(wb, misaFileName(label, i + 1, chunks.length));
        if (i < chunks.length - 1) await new Promise((r) => setTimeout(r, 400));
      }
      setMsg(
        `Đã xuất ${chunks.length} file MISA, ${exportRows.length} mã trong DM` +
          (missingCatalogRows.length ? ` (bỏ ${missingCatalogRows.length} mã ngoài DM)` : '') +
          '.'
      );
    } catch (e) {
      console.error(e);
      alert('Lỗi khi xuất file MISA.');
    }
    setBusy(false);
  };

  const fmt = (n: number | null | undefined) =>
    n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

  return (
    <>
      <div className="card p-3 p-md-4 shadow border-0 rounded-4 mb-3">
        <div className="fw-bold mb-2">1) Nguồn lệch kiểm kê</div>
        <div className="d-flex flex-wrap gap-2 mb-3">
          <button className="btn btn-primary fw-bold" disabled={busy || !hasDbData} onClick={loadFromDbReport}>
            Tải lệch từ DB đợt
          </button>
          <button className="btn btn-warning fw-bold text-dark" disabled={busy} onClick={loadFromKeToan}>
            Tải dòng KT đã xác nhận
          </button>
          <label className="btn btn-outline-secondary fw-bold mb-0">
            Excel lệch (tuỳ chọn)
            <input
              type="file"
              accept=".xlsx,.xls"
              className="d-none"
              disabled={busy}
              onChange={(e) => onPickDiffFile(e.target.files?.[0] || null)}
            />
          </label>
          <div className="form-check align-self-center ms-1">
            <input
              className="form-check-input"
              type="checkbox"
              id="onlyDiff"
              checked={onlyDiff}
              onChange={(e) => setOnlyDiff(e.target.checked)}
            />
            <label className="form-check-label small" htmlFor="onlyDiff">
              Chỉ mã lệch (khi tải DB)
            </label>
          </div>
        </div>
        {!hasDbData && (
          <div className="small text-muted mb-2">
            Chọn kho và đợt. Báo cáo tự tải với tài khoản admin / Ketoan, rồi bấm «Tải lệch từ DB đợt».
          </div>
        )}

        <hr className="my-3" />

        <div className="fw-bold mb-2">2) Tồn kho hiện tại (bắt buộc trước khi xuất)</div>
        <p className="small text-muted mb-2">
          Upload file <strong>TỔNG HỢP TỒN KHO</strong> đúng kho đang chọn. Hệ thống tính{' '}
          <code>SL xuất MISA = tồn hiện tại + (thực tế kiểm − tồn lúc mở đợt)</code> để bù bán hàng trong lúc đợt còn mở.
        </p>
        <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
          <label className={`btn fw-bold mb-0 ${stockApplied ? 'btn-success' : 'btn-danger'}`}>
            {stockApplied ? 'Đã gắn tồn hiện tại — chọn lại' : 'Upload tồn hiện tại *'}
            <input
              ref={stockInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="d-none"
              disabled={busy || readOnly || !rows.length}
              onChange={(e) => onPickCurrentStock(e.target.files?.[0] || null)}
            />
          </label>
          {stockApplied && (
            <button type="button" className="btn btn-outline-secondary btn-sm fw-bold" disabled={busy} onClick={clearCurrentStock}>
              Bỏ tồn hiện tại
            </button>
          )}
          {!rows.length && <span className="small text-muted">Nạp lệch ở bước 1 trước.</span>}
        </div>
        {stockMeta && (
          <div className="small text-success fw-bold">
            ✅ {stockFileName} · {stockMeta.sku} mã · tổng SL {fmt(stockMeta.totalQty)}
            {stockMeta.period ? ` · ${stockMeta.period}` : ''} · kho {displayStoreName(store)}
          </div>
        )}
        {stockError && <div className="small text-danger fw-bold mt-1">❌ {stockError}</div>}
        {!stockApplied && rows.length > 0 && (
          <div className="alert alert-warning py-2 mt-2 mb-0 small fw-bold">
            Chưa gắn tồn hiện tại — nút xuất MISA sẽ bị chặn.
          </div>
        )}

        <MisaCatalogGate
          rows={rows}
          missing={missingCatalogRows}
          inCatalogCount={exportRows.length}
          catalog={misaCatalog}
          catalogError={misaCatalogError}
          busy={busy}
          readOnly={readOnly}
          storeLabel={label}
          stepLabel="3) Danh mục MISA (bắt buộc trước khi xuất)"
          onCatalog={(parsed, _fileName, error) => {
            setMisaCatalog(parsed);
            setMisaCatalogError(error);
            if (parsed) {
              setMsg(
                `Đã gắn danh mục MISA (${parsed.allowSet.size} mã). Chỉ xuất mã có trong danh mục; mã thiếu tải về để tạo trên MISA.`
              );
            }
          }}
        />

        <div className="row g-2 mt-3">
          <div className="col-md-4">
            <label className="form-label fw-bold small mb-1">Nhãn file xuất</label>
            <input className="form-control" value={label} onChange={(e) => setStoreLabel(e.target.value)} />
          </div>
          <div className="col-md-8">
            <label className="form-label fw-bold small mb-1">Lọc bảng</label>
            <input
              className="form-control"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Mã / tên / người đếm…"
            />
          </div>
        </div>
        {warnings.length > 0 && (
          <ul className="small text-muted mt-3 mb-0">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
        {msg && <div className="alert alert-success py-2 mt-3 mb-0 fw-bold">{msg}</div>}
      </div>

      <div className="card shadow border-0 rounded-4 mb-3 overflow-hidden">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 p-3 border-bottom bg-white">
          <div className="fw-bold">
            Xuất <span className="text-primary">{exportRows.length}</span>/{included.length} mã (trong DM MISA)
            {missingCatalogRows.length > 0 && (
              <span className="text-danger fw-normal"> · thiếu DM {missingCatalogRows.length}</span>
            )}
            {' · '}
            <span className="text-success">{exportRows.length ? parts.length : 0}</span> file MISA
            <span className="text-muted fw-normal small"> · {userName}</span>
            {stockApplied ? (
              <span className="badge bg-success ms-2">Đã gắn tồn HT</span>
            ) : (
              <span className="badge bg-warning text-dark ms-2">Chưa tồn HT</span>
            )}
            {misaCatalog ? (
              <span className="badge bg-success ms-1">Đã DM MISA</span>
            ) : (
              <span className="badge bg-warning text-dark ms-1">Chưa DM MISA</span>
            )}
          </div>
          <button
            className="btn btn-success fw-bold"
            disabled={busy || !exportRows.length || readOnly || !stockApplied || !misaCatalog}
            onClick={exportMisa}
          >
            {busy ? '⏳ Đang xuất…' : `📥 Xuất file MISA (${exportRows.length ? parts.length : 0} file)`}
          </button>
        </div>

        <div className="table-responsive" style={{ maxHeight: '70vh' }}>
          <table className="table table-sm table-hover align-middle mb-0">
            <thead className="table-light sticky-top">
              <tr>
                <th style={{ width: 40 }}>#</th>
                <th>Mã hàng</th>
                <th>Tên</th>
                <th>ĐVT</th>
                <th className="text-end">Chênh KK</th>
                <th className="text-end">Tồn HT</th>
                <th className="text-end">SL xuất MISA</th>
                <th>Người đếm</th>
                <th>Vị trí</th>
                <th style={{ width: 160 }}></th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={10} className="text-center text-muted py-5">
                    Chưa có dữ liệu — tải lệch từ DB đợt / KT đã xác nhận (hoặc Excel), rồi upload tồn hiện tại.
                  </td>
                </tr>
              ) : (
                visible.map((r, idx) => {
                  const chenh =
                    r.chenhLechKiemKe != null && Number.isFinite(r.chenhLechKiemKe)
                      ? Number(r.chenhLechKiemKe)
                      : r.slThucTe - r.slHeThong;
                  const replaced = r.maHang !== r.originalMaHang;
                  const notInMisa =
                    !!misaCatalog && !r.excluded && r.maHang.trim() !== '' && !misaCatalog.allowSet.has(r.maHang.trim());
                  return (
                    <tr
                      key={r.id}
                      className={
                        r.excluded ? 'table-secondary opacity-50' : notInMisa ? 'table-danger' : ''
                      }
                    >
                      <td className="text-muted small">{idx + 1}</td>
                      <td>
                        <div className="fw-bold text-primary">{r.maHang || '—'}</div>
                        {notInMisa && <div className="badge bg-danger">Ngoài DM MISA</div>}
                        {replaced && (
                          <div className="small text-muted">
                            gốc: <code>{r.originalMaHang}</code>
                          </div>
                        )}
                        <div className="small text-muted">{r.nguon}</div>
                      </td>
                      <td style={{ maxWidth: 220 }}>
                        <div className="text-truncate" title={r.tenHang}>
                          {r.tenHang || '—'}
                        </div>
                      </td>
                      <td>{r.dvt}</td>
                      <td className={`text-end fw-bold ${chenh > 0 ? 'text-success' : chenh < 0 ? 'text-danger' : ''}`}>
                        {fmt(chenh)}
                      </td>
                      <td className="text-end">{stockApplied ? fmt(r.tonHienTai) : '—'}</td>
                      <td className="text-end" style={{ minWidth: 100 }}>
                        <input
                          type="number"
                          className="form-control form-control-sm text-end fw-bold"
                          value={Number.isFinite(r.slThucTe) ? r.slThucTe : ''}
                          disabled={r.excluded || readOnly}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            updateRow(r.id, { slThucTe: Number.isFinite(v) ? v : 0 });
                          }}
                        />
                      </td>
                      <td className="small">{r.userName || '—'}</td>
                      <td className="small">{r.location || '—'}</td>
                      <td>
                        <div className="d-flex flex-column gap-1">
                          <button
                            type="button"
                            className="btn btn-outline-primary btn-sm fw-bold"
                            disabled={r.excluded || readOnly}
                            onClick={() => openReplace(r)}
                          >
                            Đổi mã
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm fw-bold ${r.excluded ? 'btn-outline-success' : 'btn-outline-secondary'}`}
                            disabled={readOnly}
                            onClick={() => updateRow(r.id, { excluded: !r.excluded })}
                          >
                            {r.excluded ? 'Khôi phục' : 'Bỏ khỏi xuất'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="small text-muted mb-4">
        Mẫu xuất theo <code>nhap_khau_phieu_kiem_ke_kho</code>. Có mã hàng thì để trống mã vạch. Tối đa{' '}
        {MISA_MAX_SKU_PER_FILE} SKU/file. Cột «Số lượng tồn thực tế» = tồn HT + chênh lệch kiểm kê. Chỉ xuất mã có trong
        file danh mục MISA đã upload.
      </div>

      {editId && (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-end align-items-md-center justify-content-center p-2"
          style={{ background: 'rgba(0,0,0,.45)', zIndex: 2000 }}
          onClick={() => setEditId(null)}
        >
          <div
            className="card shadow border-0 rounded-4 w-100 p-3 p-md-4"
            style={{ maxWidth: 560, maxHeight: '90vh', overflow: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h5 className="fw-bold text-primary mb-2">Chọn mã thay thế</h5>
            <p className="small text-muted mb-3">
              Số lượng xuất, người đếm, vị trí giữ nguyên. Chỉ đổi mã / tên / ĐVT theo danh mục.
              Gợi ý ưu tiên mã chưa kiểm / kiểm thiếu; mỗi dòng có tồn, đã kiểm và giá bán.
            </p>
            <input
              className="form-control form-control-lg mb-2"
              autoFocus
              placeholder="Gõ mã hàng, mã vạch hoặc tên…"
              value={searchQ}
              onChange={(e) => runSearch(e.target.value)}
            />
            {searching && <div className="small text-muted mb-2">Đang tìm…</div>}
            <ReplaceSkuHitList
              hits={searchHits}
              searching={searching}
              query={searchQ}
              onPick={(h) =>
                applyProduct({
                  maHang: h.maHang,
                  maVach: h.maVach || '',
                  ten: h.ten || '',
                  dvt: h.dvt || '-',
                  catalogKind: h.catalogKind,
                })
              }
            />
            <div className="d-flex gap-2">
              <button className="btn btn-outline-secondary flex-grow-1 fw-bold" onClick={() => setEditId(null)}>
                Hủy
              </button>
              <button
                className="btn btn-primary flex-grow-1 fw-bold"
                onClick={() => {
                  if (!searchQ.trim()) return;
                  updateRow(editId, { maHang: searchQ.trim() });
                  setEditId(null);
                }}
              >
                Giữ mã đã gõ
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
