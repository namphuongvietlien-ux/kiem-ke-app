'use client';

import React, { useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ToolNav from '@/components/ToolNav';
import ReportNote from '@/components/ReportNote';
import Q7OutsideMedicineSection from '@/components/Q7OutsideMedicineSection';
import { downloadWorkbook } from '@/lib/browser-export';
import { PANORAMA_REPORT, PROCESS_DECK } from '@/lib/tool-cards';
import {
  MATCH_RULE,
  Q7_ADJUST_RULE,
  buildQ7AdjustWorkbookRows,
  buildQ7DiscrepancyWorkbookRows,
  type BranchDiscrepancySummary,
  type Q7AdjustLine,
  type Q7DiscrepancyPlan,
  type TransferPlanLine,
} from '@/lib/q7-discrepancy';
import type { Q7Followup } from '@/lib/q7-followup';

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Math.round(n).toLocaleString('vi-VN') + ' đ';

const ACTION_LABEL: Record<string, string> = {
  hoa_don_nhap: 'Cần hóa đơn nhập',
  hoa_don_xuat: 'Đối chiếu hóa đơn / đơn xuất',
  giam_ton: 'Giảm tồn hệ thống',
  misa_vat_tu: 'Điều chỉnh MISA vật tư',
  kiem_tiep: 'Kiểm tiếp',
  khop: 'Khớp',
};

const Q7_ADJUST_LABEL: Record<string, string> = {
  tang_so: 'Tăng tồn phần mềm Q7',
  giam_so: 'Giảm tồn phần mềm Q7',
  chua_kiem: 'Q7 chưa kiểm',
  khop: 'Khớp',
};

type ApiPlan = Q7DiscrepancyPlan & {
  generatedAt: string;
  q7: {
    short: string;
    sessionId: number;
    status: string;
    countedIn: number;
    uncountedIn: number;
    liveUpdatedAt: string | null;
  };
  missingStores: string[];
  liveUpdatedAt: Record<string, string | null>;
  followup: Q7Followup;
};

export default function ChenhLechQ7Page() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [plan, setPlan] = useState<ApiPlan | null>(null);
  const [storeFilter, setStoreFilter] = useState('all');
  const [dirFilter, setDirFilter] = useState<'all' | 'q7_to_cn' | 'cn_to_q7' | 'remain'>('all');

  const load = async () => {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/q7-discrepancy');
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải được tổng hợp');
      setPlan(json as ApiPlan);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải');
    } finally {
      setBusy(false);
    }
  };

  React.useEffect(() => {
    void load();
  }, []);

  const lines = useMemo(() => {
    if (!plan) return [] as TransferPlanLine[];
    return plan.lines.filter((l) => {
      if (storeFilter !== 'all' && l.storeShort !== storeFilter) return false;
      if (dirFilter === 'q7_to_cn') return l.qtyQ7ToCn > 0;
      if (dirFilter === 'cn_to_q7') return l.qtyCnToQ7 > 0;
      if (dirFilter === 'remain') return Math.abs(l.conLai) > 0.001;
      return true;
    });
  }, [plan, storeFilter, dirFilter]);

  const exportExcel = () => {
    if (!plan) return;
    const wb = XLSX.utils.book_new();
    const sum = [
      ['Quy tắc', plan.rule],
      ['Đợt Q7', plan.q7.sessionId],
      ['Q7 đã kiểm / chưa kiểm', `${plan.q7.countedIn} / ${plan.q7.uncountedIn}`],
      ['Nguồn giá trị thực tế', plan.followup?.priceRule || ''],
      [],
      ['Chi nhánh', 'Đợt', 'Dư SL', 'Thiếu SL', 'Q7→CN', 'CN→Q7', 'Còn lại'],
      ...plan.branches.map((b: BranchDiscrepancySummary) => [
        b.storeShort,
        b.sessionId,
        b.surplusQty,
        b.shortageQty,
        b.q7ToCnQty,
        b.cnToQ7Qty,
        b.unresolvedQty,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), 'TongHop');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildQ7DiscrepancyWorkbookRows(plan)), 'ChiTiet');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildQ7AdjustWorkbookRows(plan)), 'DieuChinhQ7');
    const follow = plan.followup;
    if (follow) {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          follow.inventory.map((r) => ({
            Kho: r.storeShort,
            'SL trong DM': r.inQty,
            'Giá trị trong DM': Math.round(r.inValue),
            'Mã chưa giá': r.inNoPriceSku,
            'SL ngoài DM': r.outQty,
            'Giá trị ngoài DM': Math.round(r.outValue),
            'Dòng ngoài chưa giá': r.outNoPriceLines,
            'Tổng giá trị thực tế': Math.round(r.totalValue),
            'Nguồn giá': r.priceSource,
          }))
        ),
        'GiaTriThucTe'
      );
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(follow.medical.lines), 'VatTuMisa');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(follow.outside.byStore), 'NgoaiDanhMuc');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(follow.priceTen), 'Gia10');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(follow.noStockIssues), 'KhongTon');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(follow.stoppedStock), 'MaNgung');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(follow.previous.rows), 'KiemTruoc');
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(follow.remaining.lines.filter((l) => l.action !== 'khop')),
        'ViecConLaiQ7'
      );
    }
    downloadWorkbook(wb, `chenh_lech_q7_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const follow = plan?.followup;

  return (
    <main className="container-fluid py-3">
      <ToolNav current="/chenh-lech-q7" />
      <h1 className="h4 fw-bold">Chênh lệch chi nhánh và kho Q7</h1>
      <ReportNote>Thẻ tổng hợp chỉ đọc. Không ghi số kiểm kê và không đổi tồn.</ReportNote>
      <div className="alert alert-success d-flex flex-wrap justify-content-between align-items-center gap-2" id="slide-quy-trinh">
        <div className="small">
          <span className="fw-bold">Tài liệu trình bày.</span> 9 slide quy trình từ kiểm kê, đối chiếu chênh lệch đến sửa số
          trên phần mềm (PowerPoint, 49 KB).
        </div>
        <a href={PROCESS_DECK.href} download={PROCESS_DECK.fileName} className="btn btn-success fw-bold">
          {PROCESS_DECK.label}
        </a>
      </div>
      <div
        className="alert alert-success d-flex flex-wrap justify-content-between align-items-center gap-2"
        id="bao-cao-tong-hop"
      >
        <div className="small">
          <span className="fw-bold">Báo cáo phân tích tổng hợp.</span> Làm mới theo ngày hiển thị trên{' '}
          <a href="/bao-cao-tong-hop">báo cáo đầy đủ</a> (30/12/2026).
        </div>
        <div className="d-flex flex-wrap gap-2">
          <a href={PANORAMA_REPORT.pageHref} className="btn btn-success fw-bold">
            {PANORAMA_REPORT.reportLabel}
          </a>
          <a href={PANORAMA_REPORT.excelHref} download={PANORAMA_REPORT.excelFileName} className="btn btn-outline-success fw-bold">
            {PANORAMA_REPORT.excelLabel}
          </a>
        </div>
      </div>
      <Q7OutsideMedicineSection />

      <div className="card mb-3" id="the-tong-hop-q7">
        <div className="card-body">
          <div className="fw-bold mb-2">Tổng hợp chênh lệch với K9 Quận 7</div>
          <button className="btn btn-primary fw-bold" disabled={busy} onClick={load}>
            {busy ? 'Đang tải…' : 'Tải lại tổng hợp'}
          </button>
          {err && <div className="alert alert-danger mt-3 mb-0">{err}</div>}
          <ReportNote>{plan?.rule || MATCH_RULE}</ReportNote>
        </div>
      </div>

      {plan && (
        <>
          <div className="row g-2 mb-3">
            <div className="col-6 col-lg-3">
              <div className="card h-100 border-primary">
                <div className="card-body">
                  <div className="small text-muted">Q7 → chi nhánh</div>
                  <div className="fs-4 fw-bold text-primary">{fmt(plan.totals.q7ToCnQty)}</div>
                  <div className="small">{money(plan.totals.q7ToCnValue)}</div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card h-100 border-danger">
                <div className="card-body">
                  <div className="small text-muted">Chi nhánh → Q7</div>
                  <div className="fs-4 fw-bold text-danger">{fmt(plan.totals.cnToQ7Qty)}</div>
                  <div className="small">{money(plan.totals.cnToQ7Value)}</div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card h-100">
                <div className="card-body">
                  <div className="small text-muted">Dư chi nhánh (A&gt;B)</div>
                  <div className="fs-4 fw-bold">{fmt(plan.totals.surplusQty)}</div>
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="card h-100">
                <div className="card-body">
                  <div className="small text-muted">Thiếu chi nhánh (A&lt;B)</div>
                  <div className="fs-4 fw-bold">{fmt(plan.totals.shortageQty)}</div>
                  <div className="small">Còn lại {fmt(plan.totals.unresolvedQty)}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="alert alert-warning">
            Q7 đợt {plan.q7.sessionId} ({plan.q7.status}): đã kiểm {plan.q7.countedIn} mã, chưa kiểm {plan.q7.uncountedIn} mã.
            Tồn phần mềm Q7 cập nhật {plan.q7.liveUpdatedAt ? new Date(plan.q7.liveUpdatedAt).toLocaleString('vi-VN') : '—'}.
            {plan.missingStores.length > 0 && <> Chưa có đợt: {plan.missingStores.join(', ')}.</>}
            <ReportNote>
              Tiền dùng giá bán vì giá vốn trên danh mục đang trống. Phương án chưa được duyệt và chưa ghi vào database.
              Vật tư y tế không nằm trong bảng điều chuyển.
            </ReportNote>
          </div>

          <div className="table-responsive mb-3">
            <table className="table table-sm table-bordered align-middle">
              <thead className="table-light">
                <tr>
                  <th>Chi nhánh</th>
                  <th>Đợt</th>
                  <th className="text-end">Đã kiểm</th>
                  <th className="text-end">Chưa kiểm</th>
                  <th className="text-end">Dư SL</th>
                  <th className="text-end">Thiếu SL</th>
                  <th className="text-end">Q7 → CN</th>
                  <th className="text-end">CN → Q7</th>
                  <th className="text-end">Còn lại</th>
                </tr>
              </thead>
              <tbody>
                {plan.branches.map((b) => (
                  <tr key={b.sessionId}>
                    <td>{b.storeShort}</td>
                    <td>
                      {b.sessionId} · {b.sessionStatus === 'open' ? 'đang mở' : 'đã chốt'}
                    </td>
                    <td className="text-end">{b.countedIn}</td>
                    <td className="text-end">{b.uncountedIn}</td>
                    <td className="text-end">{fmt(b.surplusQty)}</td>
                    <td className="text-end">{fmt(b.shortageQty)}</td>
                    <td className="text-end text-primary fw-bold">{fmt(b.q7ToCnQty)}</td>
                    <td className="text-end text-danger fw-bold">{fmt(b.cnToQ7Qty)}</td>
                    <td className="text-end">{fmt(b.unresolvedQty)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="d-flex flex-wrap gap-2 mb-2">
            <select className="form-select form-select-sm" style={{ width: 220 }} value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)}>
              <option value="all">Mọi chi nhánh</option>
              {plan.branches.map((b) => (
                <option key={b.storeShort} value={b.storeShort}>
                  {b.storeShort}
                </option>
              ))}
            </select>
            <select className="form-select form-select-sm" style={{ width: 220 }} value={dirFilter} onChange={(e) => setDirFilter(e.target.value as typeof dirFilter)}>
              <option value="all">Mọi dòng lệch</option>
              <option value="q7_to_cn">Q7 → chi nhánh</option>
              <option value="cn_to_q7">Chi nhánh → Q7</option>
              <option value="remain">Còn lại</option>
            </select>
            <button className="btn btn-sm btn-outline-success fw-bold" onClick={exportExcel}>
              Xuất Excel
            </button>
          </div>

          <div className="table-responsive mb-4" style={{ maxHeight: '50vh' }}>
            <table className="table table-sm table-hover align-middle">
              <thead className="table-light sticky-top">
                <tr>
                  <th>CN</th>
                  <th>Mã</th>
                  <th>Tên</th>
                  <th className="text-end">A</th>
                  <th className="text-end">B</th>
                  <th className="text-end">A−B</th>
                  <th className="text-end">Q7 → CN</th>
                  <th className="text-end">CN → Q7</th>
                  <th className="text-end">Còn lại</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {lines.slice(0, 500).map((l) => (
                  <tr key={`${l.sessionId}-${l.maHang}`}>
                    <td>{l.storeShort}</td>
                    <td className="fw-bold">{l.maHang}</td>
                    <td style={{ maxWidth: 240 }} className="text-truncate" title={l.tenHang}>
                      {l.tenHang}
                    </td>
                    <td className="text-end">{fmt(l.counted)}</td>
                    <td className="text-end">{fmt(l.book)}</td>
                    <td className="text-end">{fmt(l.chenh)}</td>
                    <td className="text-end">{l.qtyQ7ToCn ? fmt(l.qtyQ7ToCn) : '—'}</td>
                    <td className="text-end">{l.qtyCnToQ7 ? fmt(l.qtyCnToQ7) : '—'}</td>
                    <td className="text-end">{Math.abs(l.conLai) > 0.001 ? fmt(l.conLai) : '—'}</td>
                    <td className="small" style={{ maxWidth: 280 }} title={l.note}>
                      {l.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {lines.length > 500 && <div className="small text-muted">Hiện 500 / {lines.length} dòng. Xuất Excel để xem đủ.</div>}
          </div>

          {plan.q7Adjust && (
            <section className="card mb-3" id="dieu-chinh-q7">
              <div className="card-body">
                <h2 className="h5 fw-bold">Tồn phần mềm Q7 sau điều chuyển và phương án điều chỉnh</h2>
                <ReportNote>{plan.q7Adjust.rule || Q7_ADJUST_RULE}</ReportNote>
                <p className="small mb-2">
                  Tăng tồn phần mềm Q7: {plan.q7Adjust.totals.increaseSku} mã / {fmt(plan.q7Adjust.totals.increaseQty)}.
                  Giảm tồn phần mềm Q7: {plan.q7Adjust.totals.decreaseSku} mã / {fmt(plan.q7Adjust.totals.decreaseQty)}.
                  Q7 chưa kiểm: {plan.q7Adjust.totals.uncountedSku} mã.
                </p>
                <div className="table-responsive" style={{ maxHeight: 360 }}>
                  <table className="table table-sm table-bordered align-middle">
                    <thead className="table-light sticky-top">
                      <tr>
                        <th>Mã</th>
                        <th>Tên</th>
                        <th className="text-end">Tồn phần mềm trước</th>
                        <th className="text-end">Q7 → CN</th>
                        <th className="text-end">CN → Q7</th>
                        <th className="text-end">Tồn phần mềm sau chuyển</th>
                        <th className="text-end">Q7 đã kiểm</th>
                        <th>Việc</th>
                        <th className="text-end">SL điều chỉnh</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.q7Adjust.lines
                        .filter((l: Q7AdjustLine) => l.action !== 'khop')
                        .slice(0, 80)
                        .map((l) => (
                          <tr key={l.maHang}>
                            <td className="fw-bold">{l.maHang}</td>
                            <td style={{ maxWidth: 220 }} className="text-truncate" title={l.tenHang}>
                              {l.tenHang}
                            </td>
                            <td className="text-end">{fmt(l.softwareBefore)}</td>
                            <td className="text-end">{l.qtyOut ? fmt(l.qtyOut) : '—'}</td>
                            <td className="text-end">{l.qtyIn ? fmt(l.qtyIn) : '—'}</td>
                            <td className="text-end">{fmt(l.softwareAfter)}</td>
                            <td className="text-end">{l.countDone ? fmt(l.counted) : '—'}</td>
                            <td>{Q7_ADJUST_LABEL[l.action] || l.action}</td>
                            <td className="text-end">{l.adjustQty ? fmt(l.adjustQty) : '—'}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {plan.q7Adjust.lines.filter((l) => l.action !== 'khop').length > 80 && (
                  <div className="small text-muted">Hiện 80 dòng lệch. Xuất Excel để xem đủ phương án điều chỉnh Q7.</div>
                )}
              </div>
            </section>
          )}

          {follow && (
            <>
              <section className="card mb-3" id="gia-tri-ton-thuc-te">
                <div className="card-body">
                  <h2 className="h5 fw-bold">Giá trị tồn kho thực tế</h2>
                  <p className="small">{follow.priceRule}</p>
                  <p className="small mb-2">
                    Nguồn giá đang dùng: <strong>{follow.priceCatalog.usedSource}</strong>. Danh mục {follow.priceCatalog.products} mã:
                    giá vốn {follow.priceCatalog.withCost}, giá vốn TB {follow.priceCatalog.withAverage}, giá mua {follow.priceCatalog.withPurchase}, giá bán {follow.priceCatalog.withSale}.
                    Mã trong danh mục đã kiểm nhưng chưa có giá: {follow.inventoryTotals.inNoPriceSku}. Dòng ngoài danh mục chưa có giá: {follow.inventoryTotals.outNoPriceLines}.
                  </p>
                  <div className="table-responsive">
                    <table className="table table-sm table-bordered align-middle">
                      <thead className="table-light">
                        <tr>
                          <th>Kho</th>
                          <th className="text-end">SL trong DM</th>
                          <th className="text-end">Giá trị trong DM</th>
                          <th className="text-end">Mã chưa giá</th>
                          <th className="text-end">SL ngoài DM</th>
                          <th className="text-end">Giá trị ngoài DM</th>
                          <th className="text-end">Dòng ngoài chưa giá</th>
                          <th className="text-end">Tổng thực tế</th>
                        </tr>
                      </thead>
                      <tbody>
                        {follow.inventory.map((r) => (
                          <tr key={r.sessionId}>
                            <td>{r.storeShort}</td>
                            <td className="text-end">{fmt(r.inQty)}</td>
                            <td className="text-end">{money(r.inValue)}</td>
                            <td className="text-end">{r.inNoPriceSku}</td>
                            <td className="text-end">{fmt(r.outQty)}</td>
                            <td className="text-end">{money(r.outValue)}</td>
                            <td className="text-end">{r.outNoPriceLines}</td>
                            <td className="text-end fw-bold">{money(r.totalValue)}</td>
                          </tr>
                        ))}
                        <tr className="table-light fw-bold">
                          <td>Tổng</td>
                          <td></td>
                          <td className="text-end">{money(follow.inventoryTotals.inValue)}</td>
                          <td className="text-end">{follow.inventoryTotals.inNoPriceSku}</td>
                          <td></td>
                          <td className="text-end">{money(follow.inventoryTotals.outValue)}</td>
                          <td className="text-end">{follow.inventoryTotals.outNoPriceLines}</td>
                          <td className="text-end">{money(follow.inventoryTotals.totalValue)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              <section className="card mb-3" id="vat-tu-misa">
                <div className="card-body">
                  <h2 className="h5 fw-bold">Vật tư y tế — điều chỉnh MISA</h2>
                  <p className="small">{follow.medicalRule}</p>
                  <div className="table-responsive">
                    <table className="table table-sm table-bordered">
                      <thead className="table-light">
                        <tr>
                          <th>Kho</th>
                          <th className="text-end">Mã lệch</th>
                          <th className="text-end">Dư</th>
                          <th className="text-end">Thiếu</th>
                          <th className="text-end">Giá trị chênh</th>
                        </tr>
                      </thead>
                      <tbody>
                        {follow.medical.byStore.map((r) => (
                          <tr key={r.sessionId}>
                            <td>{r.storeShort}</td>
                            <td className="text-end">{r.sku}</td>
                            <td className="text-end">{fmt(r.surplusQty)}</td>
                            <td className="text-end">{fmt(r.shortageQty)}</td>
                            <td className="text-end">{money(r.netValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              <section className="card mb-3" id="ngoai-danh-muc">
                <div className="card-body">
                  <h2 className="h5 fw-bold">Hàng ngoài danh mục</h2>
                  <p className="small">
                    Số lượng và tiền theo đơn giá đã lưu. Tổng {fmt(follow.outside.totals.qty)} đơn vị, {money(follow.outside.totals.storedValue)}, {follow.outside.totals.noPriceLines} dòng chưa có giá.
                  </p>
                  <div className="table-responsive mb-2">
                    <table className="table table-sm table-bordered">
                      <thead className="table-light">
                        <tr>
                          <th>Kho</th>
                          <th className="text-end">Dòng</th>
                          <th className="text-end">SL</th>
                          <th className="text-end">Tiền đã lưu</th>
                          <th className="text-end">Chưa giá</th>
                          <th className="text-end">Giá dưới 1.000</th>
                        </tr>
                      </thead>
                      <tbody>
                        {follow.outside.byStore.map((r) => (
                          <tr key={r.storeShort}>
                            <td>{r.storeShort}</td>
                            <td className="text-end">{r.lines}</td>
                            <td className="text-end">{fmt(r.qty)}</td>
                            <td className="text-end">{money(r.storedValue)}</td>
                            <td className="text-end">{r.noPriceLines}</td>
                            <td className="text-end">{r.priceUnder1000Lines}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {follow.priceTen.length > 0 && (
                    <div className="small">
                      Giá lưu đúng 10: {follow.priceTen.map((r) => `${r.ten} (${r.storeShort}, SL ${fmt(r.qty)}, giá lưu ${r.storedPrice}, khả năng ${r.likelyPrice})`).join('; ')}. Không sửa giá.
                    </div>
                  )}
                </div>
              </section>

              <section className="card mb-3" id="phat-sinh-sau-kiem">
                <div className="card-body">
                  <h2 className="h5 fw-bold">Phát sinh sau kiểm và mã cần xem</h2>
                  <p className="small">{follow.movementNote}</p>
                  <p className="small">{follow.stoppedNote}</p>
                  <div className="fw-bold small mb-1">Xuất khi tồn phần mềm hiện tại không còn hàng: {follow.noStockIssues.length} dòng</div>
                  <div className="table-responsive mb-2" style={{ maxHeight: 240 }}>
                    <table className="table table-sm">
                      <thead>
                        <tr>
                          <th>Kho</th>
                          <th>Đơn</th>
                          <th>Mã</th>
                          <th className="text-end">SL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {follow.noStockIssues.slice(0, 40).map((r, i) => (
                          <tr key={`${r.orderCode}-${r.maHang}-${i}`}>
                            <td>{r.storeShort}</td>
                            <td>{r.orderCode}</td>
                            <td>{r.maHang}</td>
                            <td className="text-end">{fmt(r.qty)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="fw-bold small mb-1">Tồn còn trên mã ngừng theo dõi: {follow.stoppedStock.length} dòng</div>
                  <div className="table-responsive" style={{ maxHeight: 240 }}>
                    <table className="table table-sm">
                      <thead>
                        <tr>
                          <th>Kho</th>
                          <th>Mã</th>
                          <th>Tên</th>
                          <th className="text-end">SL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {follow.stoppedStock.slice(0, 40).map((r) => (
                          <tr key={`${r.warehouseCode}-${r.maHang}`}>
                            <td>{r.warehouseCode}</td>
                            <td>{r.maHang}</td>
                            <td>{r.tenHang}</td>
                            <td className="text-end">{fmt(r.qty)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              <section className="card mb-3" id="kiem-truoc-q7">
                <div className="card-body">
                  <h2 className="h5 fw-bold">Đối chiếu lần kiểm Q7 trước</h2>
                  <p className="small">{follow.previous.source}. Ngày kiểm {follow.previous.countedAt}.</p>
                  <p className="small">{follow.previous.appsheet}</p>
                  <p className="small">{follow.previous.zeroRule}</p>
                  <ul className="small">
                    <li>Lần trước: {follow.previous.previousSku} mã, SL kiểm {fmt(follow.previous.previousQty)}, tồn phần mềm {fmt(follow.previous.previousBook)}.</li>
                    <li>Trùng mã: {follow.previous.overlapSku}. Chỉ lần trước: {follow.previous.onlyPrevious}. Chỉ lần này: {follow.previous.onlyCurrent}. Lần trước có mã mà nay chưa kiểm: {follow.previous.previousUncountedNow}.</li>
                    <li>Cả hai lần đều có số kiểm: {follow.previous.bothCountedSku} mã. SL trước {fmt(follow.previous.bothPreviousQty)}, SL nay {fmt(follow.previous.bothCurrentQty)}, lệch {fmt(follow.previous.bothDelta)}.</li>
                    <li>Giữ nguyên {follow.previous.sameSku} mã. Nay cao hơn {follow.previous.currentHigherSku} mã / {fmt(follow.previous.currentHigherQty)}. Nay thấp hơn {follow.previous.currentLowerSku} mã / {fmt(follow.previous.currentLowerQty)}.</li>
                  </ul>
                </div>
              </section>

              <section className="card mb-3" id="viec-con-lai-q7">
                <div className="card-body">
                  <h2 className="h5 fw-bold">Việc còn lại tại Q7 sau phương án điều chuyển</h2>
                  <p className="small">{follow.remainingRule}</p>
                  <div className="table-responsive mb-2">
                    <table className="table table-sm table-bordered">
                      <thead className="table-light">
                        <tr>
                          <th>Việc</th>
                          <th className="text-end">Số mã</th>
                          <th className="text-end">Chênh SL</th>
                          <th className="text-end">Giá trị</th>
                        </tr>
                      </thead>
                      <tbody>
                        {follow.remaining.byAction.map((r) => (
                          <tr key={r.action}>
                            <td>{ACTION_LABEL[r.action] || r.action}</td>
                            <td className="text-end">{r.sku}</td>
                            <td className="text-end">{fmt(r.gapQty)}</td>
                            <td className="text-end">{money(r.value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="table-responsive" style={{ maxHeight: 320 }}>
                    <table className="table table-sm">
                      <thead>
                        <tr>
                          <th>Mã</th>
                          <th>Tên</th>
                          <th>Việc</th>
                          <th className="text-end">Chênh</th>
                        </tr>
                      </thead>
                      <tbody>
                        {follow.remaining.lines
                          .filter((l) => l.action !== 'khop' && l.action !== 'kiem_tiep')
                          .slice()
                          .sort((a, b) => Math.abs(b.gap || 0) - Math.abs(a.gap || 0))
                          .slice(0, 40)
                          .map((l) => (
                            <tr key={l.maHang}>
                              <td>{l.maHang}</td>
                              <td>{l.tenHang}</td>
                              <td>{ACTION_LABEL[l.action]}</td>
                              <td className="text-end">{fmt(l.gap)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
}
