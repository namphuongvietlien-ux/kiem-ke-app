'use client';

import React, { useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ToolNav from '@/components/ToolNav';
import { downloadWorkbook } from '@/lib/browser-export';
import { canViewAllName, isKetoanName, isViewerName } from '@/lib/adjust-auth';
import {
  MATCH_RULE,
  buildQ7DiscrepancyWorkbookRows,
  type BranchDiscrepancySummary,
  type Q7DiscrepancyPlan,
  type TransferPlanLine,
} from '@/lib/q7-discrepancy';

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Math.round(n).toLocaleString('vi-VN') + ' đ';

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
};

export default function ChenhLechQ7Page() {
  const [userName, setUserName] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [plan, setPlan] = useState<ApiPlan | null>(null);
  const [storeFilter, setStoreFilter] = useState('all');
  const [dirFilter, setDirFilter] = useState<'all' | 'q7_to_cn' | 'cn_to_q7' | 'remain'>('all');

  React.useEffect(() => {
    setUserName(localStorage.getItem('kiemke_username') || '');
  }, []);

  const pinOptional = isViewerName(userName) || isKetoanName(userName);
  const canLoad = canViewAllName(userName) || isKetoanName(userName);

  const load = async () => {
    if (!canLoad) {
      setErr('Trang này dành cho Phuong, admin hoặc Ketoan.');
      return;
    }
    if (!pinOptional && !pin.trim()) {
      setErr('Nhập PIN quản trị');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const qs = new URLSearchParams({ user: userName, pin: pin.trim() });
      const res = await fetch(`/api/q7-discrepancy?${qs}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải được tổng hợp');
      setPlan(json as ApiPlan);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải');
    } finally {
      setBusy(false);
    }
  };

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
    downloadWorkbook(wb, `chenh_lech_q7_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <main className="container-fluid py-3">
      <ToolNav current="/chenh-lech-q7" />
      <h1 className="h4 fw-bold">Chênh lệch chi nhánh và kho Q7</h1>
      <p className="text-muted">Thẻ tổng hợp chỉ đọc. Không ghi số kiểm kê và không đổi tồn.</p>

      <div className="card mb-3" id="the-tong-hop-q7">
        <div className="card-body">
          <div className="fw-bold mb-2">Tổng hợp chênh lệch với K9 Quận 7</div>
          <div className="row g-2 align-items-end">
            <div className="col-md-3">
              <label className="form-label small mb-1">Tên</label>
              <input className="form-control" value={userName} onChange={(e) => setUserName(e.target.value)} />
            </div>
            <div className="col-md-3">
              <label className="form-label small mb-1">PIN {pinOptional ? '(không bắt buộc)' : ''}</label>
              <input className="form-control" type="password" value={pin} onChange={(e) => setPin(e.target.value)} />
            </div>
            <div className="col-md-3">
              <button className="btn btn-primary fw-bold" disabled={busy} onClick={load}>
                {busy ? 'Đang tải…' : 'Tải tổng hợp'}
              </button>
            </div>
          </div>
          {err && <div className="alert alert-danger mt-3 mb-0">{err}</div>}
          <p className="small mt-3 mb-0">{plan?.rule || MATCH_RULE}</p>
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
            Tồn sổ Q7 cập nhật {plan.q7.liveUpdatedAt ? new Date(plan.q7.liveUpdatedAt).toLocaleString('vi-VN') : '—'}.
            {plan.missingStores.length > 0 && <> Chưa có đợt: {plan.missingStores.join(', ')}.</>}
            {' '}Tiền dùng giá bán vì giá vốn trên danh mục đang trống. Phương án chưa được duyệt và chưa ghi vào database.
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

          <div className="table-responsive" style={{ maxHeight: '70vh' }}>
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
                  </tr>
                ))}
              </tbody>
            </table>
            {lines.length > 500 && <div className="small text-muted">Hiện 500 / {lines.length} dòng. Xuất Excel để xem đủ.</div>}
          </div>
        </>
      )}
    </main>
  );
}
