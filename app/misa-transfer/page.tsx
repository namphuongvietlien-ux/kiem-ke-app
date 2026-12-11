'use client';

import React, { useMemo, useRef, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ReportWorkbench from '@/components/ReportWorkbench';
import ToolNav from '@/components/ToolNav';
import MisaCatalogGate from '@/components/MisaCatalogGate';
import {
  AdjustRow,
  buildCurrentStockMap,
  lockInventoryVariance,
  parseDiffWorkbook,
  rowsFromAdjustLines,
  rowsFromExportData,
  type CurrentStockMap,
} from '@/lib/misa-kiem-ke';
import {
  DIEU_CHUYEN_MAX_SKU_PER_FILE,
  Q7_HUB,
  buildDieuChuyenWorkbook,
  buildOutOfCatalogDieuChuyenWorkbook,
  chunkTransferRows,
  computeTransferRows,
  dieuChuyenFileName,
  isQ7HubStore,
  outOfCatalogDieuChuyenFileName,
  rowsForDirection,
  transferSummary,
  type TransferDirection,
  type TransferRow,
} from '@/lib/misa-dieu-chuyen';
import {
  buildTransferReviewWorkbook,
  enrichTransferReviewRows,
  sumTransferMoney,
  transferReviewFileName,
} from '@/lib/misa-transfer-review';
import { money as fmtMoney } from '@/lib/analysis-stats';
import { partitionAdjustByMisaCatalog, type MisaCatalogParse } from '@/lib/misa-catalog-gate';
import { parseStockFile } from '@/lib/import-excel';
import { displayStoreName, findStore } from '@/lib/stores';
import type { ExportCountRow, ExportReportRow, ExportSessionInfo } from '@/lib/export-report';
import type { EnrichedReportRow } from '@/lib/report-enrich';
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

export default function MisaTransferPage() {
  return (
    <ReportWorkbench
      title="Điều chuyển Q7 ↔ CN (xử lý lệch)"
      subtitle={`Lệnh điều chuyển Q7↔CN · tách trong DM (lệnh MISA) / ngoài DM (tạo hàng trước) · ≤ ${DIEU_CHUYEN_MAX_SKU_PER_FILE} SKU/file · 2 chiều xuất riêng.`}
    >
      {({ store, pin, userName, sessionId, session, enriched, raw, counts, catalogScope, productKind, readOnly, pinOptional }) => (
        <>
          <ToolNav current="/misa-transfer" />
          <TransferBody
            store={store}
            pin={pin}
            userName={userName}
            sessionId={sessionId}
            session={session}
            enriched={enriched}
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

function TransferBody({
  store,
  pin,
  userName,
  sessionId,
  session,
  enriched,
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
  enriched: EnrichedReportRow[];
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
  const [baseRows, setBaseRows] = useState<AdjustRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [onlyDiff, setOnlyDiff] = useState(true);

  const [stockFileName, setStockFileName] = useState('');
  const [stockMeta, setStockMeta] = useState<{
    branchSku: number;
    branchQty: number;
    q7Sku: number;
    q7Qty: number;
    period: string;
  } | null>(null);
  const [branchStock, setBranchStock] = useState<CurrentStockMap | null>(null);
  const [q7Stock, setQ7Stock] = useState<CurrentStockMap | null>(null);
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
  const storeIsQ7 = store ? isQ7HubStore(store) : false;
  const branchInfo = findStore(store);
  const stockApplied = !!branchStock && !!q7Stock;

  const rows: TransferRow[] = useMemo(
    () => computeTransferRows(baseRows, branchStock, q7Stock),
    [baseRows, branchStock, q7Stock]
  );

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
  const catalogReadyRows = catalogSplit.unknown ? [] : (catalogSplit.inCatalog as TransferRow[]);
  const missingCatalogRows = catalogSplit.unknown ? [] : (catalogSplit.missing as TransferRow[]);
  const summary = useMemo(() => transferSummary(rows), [rows]);
  const priceByMa = useMemo(() => {
    const m: Record<string, number | null> = {};
    for (const r of enriched) {
      if (r.maHang) m[r.maHang] = r.giaVon;
    }
    return m;
  }, [enriched]);
  const reviewRows = useMemo(
    () =>
      enrichTransferReviewRows(rows, {
        prices: priceByMa,
        stockApplied,
        misaAllowSet: misaCatalog?.allowSet ?? null,
      }),
    [rows, priceByMa, stockApplied, misaCatalog]
  );
  const moneyTot = useMemo(() => sumTransferMoney(reviewRows), [reviewRows]);
  const q7ToCnInRows = useMemo(() => rowsForDirection(catalogReadyRows, 'q7_to_cn'), [catalogReadyRows]);
  const cnToQ7InRows = useMemo(() => rowsForDirection(catalogReadyRows, 'cn_to_q7'), [catalogReadyRows]);
  const q7ToCnOutRows = useMemo(
    () => rowsForDirection(missingCatalogRows, 'q7_to_cn'),
    [missingCatalogRows]
  );
  const cnToQ7OutRows = useMemo(
    () => rowsForDirection(missingCatalogRows, 'cn_to_q7'),
    [missingCatalogRows]
  );
  const q7InParts = useMemo(
    () => chunkTransferRows(q7ToCnInRows, DIEU_CHUYEN_MAX_SKU_PER_FILE),
    [q7ToCnInRows]
  );
  const cnInParts = useMemo(
    () => chunkTransferRows(cnToQ7InRows, DIEU_CHUYEN_MAX_SKU_PER_FILE),
    [cnToQ7InRows]
  );
  const q7OutParts = useMemo(
    () => chunkTransferRows(q7ToCnOutRows, DIEU_CHUYEN_MAX_SKU_PER_FILE),
    [q7ToCnOutRows]
  );
  const cnOutParts = useMemo(
    () => chunkTransferRows(cnToQ7OutRows, DIEU_CHUYEN_MAX_SKU_PER_FILE),
    [cnToQ7OutRows]
  );

  const clearStock = () => {
    setStockFileName('');
    setStockMeta(null);
    setBranchStock(null);
    setQ7Stock(null);
    setStockError('');
    if (stockInputRef.current) stockInputRef.current.value = '';
  };

  const applyParsed = (parsed: AdjustRow[], w: string[], sourceMsg: string) => {
    setBaseRows(lockInventoryVariance(parsed));
    setWarnings(w);
    setMsg(sourceMsg);
    clearStock();
    setMisaCatalog(null);
    setMisaCatalogError('');
    if (!storeLabel && store) setStoreLabel(displayStoreName(store));
  };

  const loadFromDbReport = () => {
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
      applyParsed(
        parsed,
        [
          ...w,
          `Phạm vi DM: ${CATALOG_SCOPE_LABEL[catalogScope]}`,
          `Loại hàng: ${PRODUCT_KIND_SCOPE_LABEL[productKind]}`,
        ],
        `Đã nạp ${parsed.length} mã từ DB đợt «${session?.name || ''}» (${CATALOG_SCOPE_LABEL[catalogScope]} · ${PRODUCT_KIND_SCOPE_LABEL[productKind]}). Tiếp theo: upload TỔNG HỢP TỒN KHO (lấy tồn CN + Q7).`
      );
    } catch (e) {
      console.error(e);
      alert('Không chuyển được dữ liệu DB sang bảng điều chuyển.');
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
      const { rows: parsed, warnings: w } = rowsFromAdjustLines(json.data || []);
      applyParsed(parsed, w, `Đã nạp ${parsed.length} mã từ KT đã xác nhận. Tiếp theo: upload tồn hiện tại.`);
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
      applyParsed(parsed, w, `Đã nạp ${parsed.length} mã từ file ${file.name}. Tiếp theo: upload tồn hiện tại.`);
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
      alert('Chọn kho chi nhánh phía trên trước khi nạp tồn hiện tại.');
      return;
    }
    if (storeIsQ7) {
      alert('Đợt đang chọn là kho Q7 (hub). Chọn chi nhánh cần điều chuyển, không xuất điều chuyển Q7 ↔ Q7.');
      return;
    }
    if (!baseRows.length) {
      alert('Hãy nạp lệch kiểm kê (DB / KT / Excel) trước, rồi mới upload tồn hiện tại.');
      return;
    }
    setBusy(true);
    setStockError('');
    setMsg('');
    try {
      const buf = await file.arrayBuffer();
      const branchParsed = await parseStockFile(buf, store);
      if (!branchParsed.rows.length) {
        throw new Error(`File không có dòng tồn của kho ${displayStoreName(store)}. Kiểm tra đúng chi nhánh.`);
      }
      const q7Parsed = await parseStockFile(buf, Q7_HUB.name);
      if (!q7Parsed.rows.length) {
        throw new Error(
          `File không có dòng tồn của ${Q7_HUB.short} (${Q7_HUB.code}). Cần file TỔNG HỢP TỒN KHO gồm cả Q7.`
        );
      }
      const bMap = buildCurrentStockMap(branchParsed.rows);
      const qMap = buildCurrentStockMap(q7Parsed.rows);
      let matched = 0;
      let missing = 0;
      const nextBase = baseRows.map((r) => {
        const ma = r.maHang.trim();
        const has = !!ma && bMap.has(ma);
        if (has) matched++;
        else missing++;
        const ton = has ? Number(bMap.get(ma)) || 0 : 0;
        return { ...r, tonHienTai: ton };
      });
      setBaseRows(nextBase);
      setBranchStock(bMap);
      setQ7Stock(qMap);
      setStockFileName(file.name);
      setStockMeta({
        branchSku: branchParsed.rows.length,
        branchQty: branchParsed.totalQty,
        q7Sku: q7Parsed.rows.length,
        q7Qty: q7Parsed.totalQty,
        period: branchParsed.period || q7Parsed.period || '',
      });
      setWarnings((prev) => [
        ...prev.filter((w) => !w.startsWith('Tồn hiện tại:')),
        `Tồn hiện tại: CN ${branchParsed.rows.length} mã (khớp ${matched} / thiếu ${missing}) · Q7 ${q7Parsed.rows.length} mã.`,
      ]);
      setMsg(
        `Đã gắn tồn CN + Q7 từ «${file.name}». Chênh dương → Q7→CN (cap tồn Q7); chênh âm → CN→Q7 (cap tồn CN). Phần còn lại hiện ở cột Kết quả.`
      );
    } catch (e: any) {
      console.error(e);
      clearStock();
      setStockError(e?.message || 'Không đọc được file tồn kho.');
      alert(e?.message || 'Không đọc được file tồn kho.');
    }
    setBusy(false);
  };

  const updateRow = (id: string, patch: Partial<AdjustRow>) => {
    setBaseRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const openReplace = (row: TransferRow) => {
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

  const exportReviewWorkbook = () => {
    if (!rows.length) {
      alert('Chưa có dữ liệu bảng điều chuyển để xuất.');
      return;
    }
    try {
      const wb = buildTransferReviewWorkbook({
        storeLabel: label,
        sessionName: session?.name,
        stockApplied,
        misaCatalogReady: !!misaCatalog,
        rows: reviewRows,
      });
      XLSX.writeFile(wb, transferReviewFileName(label));
      setMsg(
        `Đã xuất Excel rà soát bảng điều chuyển (${summary.total} mã · Q7→CN ${summary.q7ToCnSku} · CN→Q7 ${summary.cnToQ7Sku} · còn lại ${summary.unresolvedSku}). File lệnh MISA vẫn xuất riêng bằng nút từng chiều.`
      );
    } catch (e) {
      console.error(e);
      alert('Không xuất được Excel rà soát.');
    }
  };

  const exportDirection = async (direction: TransferDirection) => {
    if (storeIsQ7) {
      alert('Không xuất điều chuyển khi đợt đang chọn là kho Q7.');
      return;
    }
    if (!stockApplied) {
      alert(
        'Bắt buộc upload file TỔNG HỢP TỒN KHO hiện tại (có cả chi nhánh và Q7) trước khi xuất lệnh điều chuyển.'
      );
      return;
    }
    if (!misaCatalog) {
      alert(
        'Bắt buộc upload danh mục MISA («Nhập khẩu cập nhật thông tin hàng hóa») trước khi xuất.\n' +
          'Xuất tách: trong DM → lệnh import; ngoài DM → file tạo hàng trước.'
      );
      return;
    }
    if (!branchInfo) {
      alert('Không nhận ra mã kho chi nhánh — chọn lại kho trên form.');
      return;
    }

    const inDir = rowsForDirection(catalogReadyRows, direction);
    const outDir = rowsForDirection(missingCatalogRows, direction);
    const dirLabel = direction === 'q7_to_cn' ? 'Q7→CN' : 'CN→Q7';

    if (!inDir.length && !outDir.length) {
      alert(
        direction === 'q7_to_cn'
          ? 'Không có mã cần Q7→CN (tồn Q7 = 0 hoặc không có chênh dương).'
          : 'Không có mã cần CN→Q7 (tồn CN = 0 hoặc không có chênh âm).'
      );
      return;
    }

    const confirmParts: string[] = [];
    if (inDir.length) {
      confirmParts.push(
        `${inDir.length} mã trong DM → file lệnh điều chuyển MISA (≤ ${DIEU_CHUYEN_MAX_SKU_PER_FILE} SKU/file)`
      );
    }
    if (outDir.length) {
      confirmParts.push(
        `${outDir.length} mã ngoài DM → file riêng (tạo hàng trước, không import lệnh)`
      );
    }
    const ok = confirm(`Xuất ${dirLabel}:\n\n• ${confirmParts.join('\n• ')}\n\nTiếp tục?`);
    if (!ok) return;

    const invalid = [...inDir, ...outDir].filter((r) => !r.maHang.trim() || !r.dvt.trim());
    if (invalid.length) {
      alert(`Có ${invalid.length} dòng thiếu Mã hàng / ĐVT.`);
      return;
    }

    const sourceStore = direction === 'q7_to_cn' ? Q7_HUB : branchInfo;
    const inChunks = chunkTransferRows(inDir, DIEU_CHUYEN_MAX_SKU_PER_FILE);
    const outChunks = chunkTransferRows(outDir, DIEU_CHUYEN_MAX_SKU_PER_FILE);

    setBusy(true);
    try {
      for (let i = 0; i < inChunks.length; i++) {
        const wb = buildDieuChuyenWorkbook(inChunks[i], {
          sourceStore,
          direction,
          part: i + 1,
          totalParts: inChunks.length,
        });
        XLSX.writeFile(wb, dieuChuyenFileName(label, direction, i + 1, inChunks.length));
        if (i < inChunks.length - 1 || outChunks.length) await new Promise((r) => setTimeout(r, 400));
      }
      for (let i = 0; i < outChunks.length; i++) {
        const wb = buildOutOfCatalogDieuChuyenWorkbook(outChunks[i], {
          direction,
          part: i + 1,
          totalParts: outChunks.length,
        });
        XLSX.writeFile(wb, outOfCatalogDieuChuyenFileName(label, direction, i + 1, outChunks.length));
        if (i < outChunks.length - 1) await new Promise((r) => setTimeout(r, 400));
      }
      const bits: string[] = [];
      if (inChunks.length) bits.push(`${inChunks.length} file lệnh · ${inDir.length} mã trong DM`);
      if (outChunks.length) bits.push(`${outChunks.length} file ngoài DM · ${outDir.length} mã`);
      setMsg(`Đã xuất ${dirLabel}: ${bits.join(' + ')}.`);
    } catch (e) {
      console.error(e);
      alert('Lỗi khi xuất file điều chuyển / ngoài DM.');
    }
    setBusy(false);
  };

  const fmt = (n: number | null | undefined) =>
    n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

  return (
    <>
      <div className="card p-3 p-md-4 shadow border-0 rounded-4 mb-3">
        <div className="alert alert-info py-2 small mb-3">
          <strong>Khác trang MISA:</strong> trang này xuất <em>lệnh điều chuyển</em> Q7 ↔ chi nhánh (mẫu{' '}
          <code>nhap_khau_phieu_lenh_dieu_chuyen</code>), không xuất phiếu kiểm kê 1 phần. Giữ trang{' '}
          <a href="/misa-adjust">/misa-adjust</a> nếu cần đường MISA cũ.
        </div>

        {storeIsQ7 && (
          <div className="alert alert-warning py-2 small fw-bold">
            Kho đang chọn là Q7 (hub). Hãy chọn chi nhánh vừa kiểm kê — không điều chuyển Q7 ↔ Q7.
          </div>
        )}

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
              id="onlyDiffTransfer"
              checked={onlyDiff}
              onChange={(e) => setOnlyDiff(e.target.checked)}
            />
            <label className="form-check-label small" htmlFor="onlyDiffTransfer">
              Chỉ mã lệch (khi tải DB)
            </label>
          </div>
        </div>

        <hr className="my-3" />

        <div className="fw-bold mb-2">2) Tồn hiện tại CN + Q7 (bắt buộc trước khi xuất)</div>
        <p className="small text-muted mb-2">
          Upload một file <strong>TỔNG HỢP TỒN KHO</strong> (có cả chi nhánh và {Q7_HUB.short}). Hệ thống lấy tồn CN
          và tồn Q7 từ cùng file. Chênh KK khóa lúc nạp; SL chuyển = |chênh|, có cap theo tồn chiều xuất.
        </p>
        <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
          <label className={`btn fw-bold mb-0 ${stockApplied ? 'btn-success' : 'btn-danger'}`}>
            {stockApplied ? 'Đã gắn tồn CN+Q7 — chọn lại' : 'Upload TỔNG HỢP TỒN KHO *'}
            <input
              ref={stockInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="d-none"
              disabled={busy || readOnly || !baseRows.length || storeIsQ7}
              onChange={(e) => onPickCurrentStock(e.target.files?.[0] || null)}
            />
          </label>
          {stockApplied && (
            <button type="button" className="btn btn-outline-secondary btn-sm fw-bold" disabled={busy} onClick={clearStock}>
              Bỏ tồn hiện tại
            </button>
          )}
          {!baseRows.length && <span className="small text-muted">Nạp lệch ở bước 1 trước.</span>}
        </div>
        {stockMeta && (
          <div className="small text-success fw-bold">
            ✅ {stockFileName} · CN {stockMeta.branchSku} mã / SL {fmt(stockMeta.branchQty)} · Q7 {stockMeta.q7Sku} mã / SL{' '}
            {fmt(stockMeta.q7Qty)}
            {stockMeta.period ? ` · ${stockMeta.period}` : ''}
          </div>
        )}
        {stockError && <div className="small text-danger fw-bold mt-1">❌ {stockError}</div>}
        {!stockApplied && baseRows.length > 0 && (
          <div className="alert alert-warning py-2 mt-2 mb-0 small fw-bold">
            Chưa gắn tồn CN + Q7 — nút xuất điều chuyển sẽ bị chặn.
          </div>
        )}

        <MisaCatalogGate
          rows={baseRows}
          missing={missingCatalogRows}
          inCatalogCount={catalogReadyRows.length}
          catalog={misaCatalog}
          catalogError={misaCatalogError}
          busy={busy}
          readOnly={readOnly}
          storeLabel={label}
          stepLabel="3) Danh mục MISA (bắt buộc trước khi xuất)"
          missingPolicy="separate"
          onCatalog={(parsed, _fileName, error) => {
            setMisaCatalog(parsed);
            setMisaCatalogError(error);
            if (parsed) {
              setMsg(
                `Đã gắn danh mục MISA (${parsed.allowSet.size} mã). Xuất từng chiều tách trong DM (lệnh) / ngoài DM (tạo hàng trước).`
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
            {summary.total} mã · Q7→CN <span className="text-primary">{summary.q7ToCnSku}</span> · CN→Q7{' '}
            <span className="text-danger">{summary.cnToQ7Sku}</span>
            {summary.unresolvedSku > 0 && (
              <span className="text-warning-emphasis"> · còn lại {summary.unresolvedSku} mã</span>
            )}
            <span className="text-muted fw-normal small"> · {userName}</span>
            {stockApplied ? (
              <span className="badge bg-success ms-2">Đã gắn tồn</span>
            ) : (
              <span className="badge bg-warning text-dark ms-2">Chưa tồn HT</span>
            )}
            {misaCatalog ? (
              <span className="badge bg-success ms-1">Đã DM MISA</span>
            ) : (
              <span className="badge bg-warning text-dark ms-1">Chưa DM MISA</span>
            )}
            {missingCatalogRows.length > 0 && (
              <span className="badge bg-danger ms-1">Thiếu DM {missingCatalogRows.length}</span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline-success fw-bold"
            disabled={!rows.length || busy}
            onClick={exportReviewWorkbook}
            title="Xuất đủ bảng (kèm Kết quả/còn lại + tiền) — không thay file lệnh MISA"
          >
            📊 Xuất Excel bảng ĐC
          </button>
        </div>
        <div className="px-3 py-2 border-bottom bg-light small">
          <div className="d-flex flex-wrap gap-3 align-items-baseline">
            <span>
              <strong className="text-primary">Q7→CN</strong> SL {summary.q7ToCnQty.toLocaleString('vi-VN')} · tiền{' '}
              <strong className="text-primary">{fmtMoney(moneyTot.q7ToCn.tien)}</strong>
              {moneyTot.q7ToCn.thieuGia > 0 && (
                <span className="text-muted"> ({moneyTot.q7ToCn.thieuGia} thiếu giá)</span>
              )}
            </span>
            <span>
              <strong className="text-danger">CN→Q7</strong> SL {summary.cnToQ7Qty.toLocaleString('vi-VN')} · tiền{' '}
              <strong className="text-danger">{fmtMoney(moneyTot.cnToQ7.tien)}</strong>
              {moneyTot.cnToQ7.thieuGia > 0 && (
                <span className="text-muted"> ({moneyTot.cnToQ7.thieuGia} thiếu giá)</span>
              )}
            </span>
            <span>
              <strong className="text-warning-emphasis">Còn lại</strong> {moneyTot.conLai.sku} mã · tiền ±{' '}
              <strong>{fmtMoney(moneyTot.conLai.tien)}</strong>
              {moneyTot.conLai.thieuGia > 0 && (
                <span className="text-muted"> ({moneyTot.conLai.thieuGia} thiếu giá)</span>
              )}
            </span>
            <span className="text-muted">
              Σ |tiền| {fmtMoney(moneyTot.tongTuyetDoi)} · có giá {moneyTot.coGia}/{moneyTot.activeSku}
            </span>
          </div>
        </div>

        <div className="table-responsive" style={{ maxHeight: '70vh' }}>
          <table className="table table-sm table-hover align-middle mb-0">
            <thead className="table-light sticky-top">
              <tr>
                <th style={{ width: 36 }}>#</th>
                <th>Mã hàng</th>
                <th>Tên</th>
                <th>ĐVT</th>
                <th className="text-end">Chênh lệch</th>
                <th className="text-end">Tồn cập nhật mới nhất chi nhánh</th>
                <th className="text-end">Tồn Q7</th>
                <th className="text-end" style={{ minWidth: 160 }}>
                  <div>Q7 chuyển đi CN</div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary fw-bold mt-1"
                    disabled={
                      busy ||
                      readOnly ||
                      !stockApplied ||
                      !misaCatalog ||
                      storeIsQ7 ||
                      (!q7ToCnInRows.length && !q7ToCnOutRows.length)
                    }
                    onClick={() => exportDirection('q7_to_cn')}
                    title="Trong DM → lệnh MISA; ngoài DM → file tạo hàng trước (≤200 SKU/file)"
                  >
                    📥 Xuất
                    {q7InParts.length || q7OutParts.length
                      ? ` (${q7InParts.length ? `${q7InParts.length} lệnh` : ''}${
                          q7InParts.length && q7OutParts.length ? ' + ' : ''
                        }${q7OutParts.length ? `${q7OutParts.length} ngoài DM` : ''})`
                      : ' (0)'}
                  </button>
                </th>
                <th className="text-end" style={{ minWidth: 160 }}>
                  <div>CN chuyển về Q7</div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger fw-bold mt-1"
                    disabled={
                      busy ||
                      readOnly ||
                      !stockApplied ||
                      !misaCatalog ||
                      storeIsQ7 ||
                      (!cnToQ7InRows.length && !cnToQ7OutRows.length)
                    }
                    onClick={() => exportDirection('cn_to_q7')}
                    title="Trong DM → lệnh MISA; ngoài DM → file tạo hàng trước (≤200 SKU/file)"
                  >
                    📥 Xuất
                    {cnInParts.length || cnOutParts.length
                      ? ` (${cnInParts.length ? `${cnInParts.length} lệnh` : ''}${
                          cnInParts.length && cnOutParts.length ? ' + ' : ''
                        }${cnOutParts.length ? `${cnOutParts.length} ngoài DM` : ''})`
                      : ' (0)'}
                  </button>
                </th>
                <th className="text-end">Kết quả / còn lại</th>
                <th style={{ width: 140 }}></th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={11} className="text-center text-muted py-5">
                    Chưa có dữ liệu — tải lệch từ DB / KT (hoặc Excel), rồi upload TỔNG HỢP TỒN KHO.
                  </td>
                </tr>
              ) : (
                visible.map((r, idx) => {
                  const chenh =
                    r.chenhLechKiemKe != null && Number.isFinite(r.chenhLechKiemKe)
                      ? Number(r.chenhLechKiemKe)
                      : 0;
                  const replaced = r.maHang !== r.originalMaHang;
                  const unresolved = Math.abs(r.conLai) > 0.0001;
                  const notInMisa =
                    !!misaCatalog && !r.excluded && r.maHang.trim() !== '' && !misaCatalog.allowSet.has(r.maHang.trim());
                  return (
                    <tr
                      key={r.id}
                      className={
                        r.excluded
                          ? 'table-secondary opacity-50'
                          : notInMisa
                            ? 'table-danger'
                            : unresolved && stockApplied
                              ? 'table-warning'
                              : ''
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
                      <td style={{ maxWidth: 200 }}>
                        <div className="text-truncate" title={r.tenHang}>
                          {r.tenHang || '—'}
                        </div>
                      </td>
                      <td>{r.dvt}</td>
                      <td className={`text-end fw-bold ${chenh > 0 ? 'text-success' : chenh < 0 ? 'text-danger' : ''}`}>
                        {fmt(chenh)}
                      </td>
                      <td className="text-end">{stockApplied ? fmt(r.tonChiNhanh) : '—'}</td>
                      <td className="text-end">{stockApplied ? fmt(r.tonQ7) : '—'}</td>
                      <td className="text-end fw-bold text-primary">{r.qtyQ7ToCn > 0 ? fmt(r.qtyQ7ToCn) : '—'}</td>
                      <td className="text-end fw-bold text-danger">{r.qtyCnToQ7 > 0 ? fmt(r.qtyCnToQ7) : '—'}</td>
                      <td
                        className={`text-end fw-bold ${unresolved ? 'text-warning-emphasis' : 'text-muted'}`}
                        title={
                          unresolved
                            ? r.conLai > 0
                              ? 'Q7 không đủ tồn để bù hết chênh dương'
                              : 'CN không đủ tồn để chuyển hết chênh âm về Q7'
                            : 'Đã phủ hết |chênh| bằng điều chuyển'
                        }
                      >
                        {!stockApplied ? '—' : unresolved ? fmt(r.conLai) : '0'}
                      </td>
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
        Mã <strong>trong DM</strong>: mẫu <code>nhap_khau_phieu_lenh_dieu_chuyen</code> (import MISA). Mã{' '}
        <strong>ngoài DM</strong>: file riêng mẫu tạo hàng (xử lý trước). Cột <strong>Kho (*)</strong> = kho xuất (
        {Q7_HUB.code} khi Q7→CN; mã CN khi CN→Q7). Tối đa {DIEU_CHUYEN_MAX_SKU_PER_FILE} SKU/file mỗi nhóm. Chênh lệch =
        thực tế − sổ lúc mở đợt.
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
              Chỉ đổi mã / tên / ĐVT. Chênh lệch và tồn giữ theo mã mới khi gắn lại tồn.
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
