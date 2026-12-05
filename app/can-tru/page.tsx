'use client';

import React, { useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ReportWorkbench from '@/components/ReportWorkbench';
import { findOffsetPairs, type OffsetPair } from '@/lib/offset-match';
import { money, qty } from '@/lib/analysis-stats';
import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ExportSessionInfo } from '@/lib/export-report';

export default function CanTruPage() {
  return (
    <ReportWorkbench
      title="Cấn trừ / nghi bán nhầm mã"
      subtitle="Ghép mã dư ↔ thiếu có tên hoặc giá trị gần nhau — gợi ý điều chỉnh trước khi chốt / nhập MISA."
    >
      {({ enriched, store, session }) => (
        <CanTruBody enriched={enriched} store={store} session={session} />
      )}
    </ReportWorkbench>
  );
}

function CanTruBody({
  enriched,
  store,
  session,
}: {
  enriched: EnrichedReportRow[];
  store: string;
  session: ExportSessionInfo | null;
}) {
  const [minScore, setMinScore] = useState(0.35);
  const [filter, setFilter] = useState('');

  const pairs = useMemo(() => findOffsetPairs(enriched, { minScore }), [enriched, minScore]);

  const visible = useMemo(() => {
    const t = filter.trim().toLowerCase();
    if (!t) return pairs;
    return pairs.filter(
      (p) =>
        p.surplus.maHang.toLowerCase().includes(t) ||
        p.shortage.maHang.toLowerCase().includes(t) ||
        p.surplus.tenHang.toLowerCase().includes(t) ||
        p.shortage.tenHang.toLowerCase().includes(t) ||
        p.surplus.nhom.toLowerCase().includes(t) ||
        p.shortage.nhom.toLowerCase().includes(t)
    );
  }, [pairs, filter]);

  const totals = useMemo(() => {
    let offsetQty = 0;
    let offsetValue = 0;
    let withValue = 0;
    for (const p of pairs) {
      offsetQty += p.offsetQty;
      if (p.offsetValue != null) {
        offsetValue += p.offsetValue;
        withValue++;
      }
    }
    return { offsetQty, offsetValue, withValue, n: pairs.length };
  }, [pairs]);

  const exportPairs = () => {
    if (!pairs.length) return alert('Chưa có cặp nào.');
    const rows = pairs.map((p) => ({
      Điểm: Math.round(p.score * 100),
      'Mã dư': p.surplus.maHang,
      'Tên dư': p.surplus.tenHang,
      'Nhóm dư': p.surplus.nhom,
      'SL dư': p.surplus.chenhLech,
      'Giá dư': p.surplus.giaVon ?? '',
      'Mã thiếu': p.shortage.maHang,
      'Tên thiếu': p.shortage.tenHang,
      'Nhóm thiếu': p.shortage.nhom,
      'SL thiếu': p.shortage.chenhLech,
      'Giá thiếu': p.shortage.giaVon ?? '',
      'SL cấn trừ': p.offsetQty,
      'Giá trị cấn trừ': p.offsetValue ?? '',
      'Lý do': p.reasons.join('; '),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CanTru');
    const name = `CanTru_${store || 'kho'}_${session?.name || 'dot'}.xlsx`.replace(/\s+/g, '_');
    XLSX.writeFile(wb, name);
  };

  if (!enriched.length) {
    return (
      <div className="alert alert-light border fw-bold text-muted">
        Chọn kho + PIN rồi bấm <strong>Tải báo cáo</strong>. Giá/nhóm lấy sẵn từ database web; chỉ nạp Excel nếu cần đè.
      </div>
    );
  }

  return (
    <>
      <div className="row g-3 mb-3">
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="small text-muted">Cặp nghi bán nhầm</div>
            <div className="fs-3 fw-bold text-primary">{totals.n}</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="small text-muted">Tổng SL có thể cấn trừ</div>
            <div className="fs-3 fw-bold">{qty(totals.offsetQty)}</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="small text-muted">Giá trị cấn trừ (ước)</div>
            <div className="fs-4 fw-bold text-success">
              {totals.withValue ? money(totals.offsetValue) : '— (chưa có giá)'}
            </div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <label className="small text-muted mb-1">Ngưỡng điểm (≥ {(minScore * 100).toFixed(0)})</label>
            <input
              type="range"
              className="form-range"
              min={20}
              max={80}
              value={Math.round(minScore * 100)}
              onChange={(e) => setMinScore(Number(e.target.value) / 100)}
            />
            <button className="btn btn-sm btn-outline-success fw-bold mt-2 w-100" onClick={exportPairs}>
              Xuất Excel các cặp
            </button>
          </div>
        </div>
      </div>

      <div className="mb-3">
        <input
          className="form-control"
          placeholder="Lọc mã / tên / nhóm…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      {visible.length === 0 ? (
        <div className="alert alert-secondary">Không có cặp đạt ngưỡng. Thử hạ điểm hoặc nạp file giá/nhóm.</div>
      ) : (
        <div className="table-responsive border rounded-4 bg-white shadow-sm">
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light sticky-top">
              <tr>
                <th>Điểm</th>
                <th>Dư hàng</th>
                <th></th>
                <th>Thiếu hàng</th>
                <th>Cấn trừ</th>
                <th>Gợi ý</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <PairRow key={p.id} pair={p} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function PairRow({ pair: p }: { pair: OffsetPair }) {
  return (
    <tr>
      <td>
        <span
          className={`badge ${p.score >= 0.55 ? 'bg-success' : p.score >= 0.4 ? 'bg-warning text-dark' : 'bg-secondary'}`}
        >
          {(p.score * 100).toFixed(0)}
        </span>
      </td>
      <td>
        <strong className="text-primary">{p.surplus.maHang}</strong>
        <div className="small">{p.surplus.tenHang}</div>
        <div className="small text-muted">
          {p.surplus.nhom} · lệch <strong className="text-primary">+{qty(p.surplus.chenhLech)}</strong>
          {p.surplus.giaVon != null ? ` · ${money(p.surplus.giaTriLech)}` : ''}
        </div>
      </td>
      <td className="text-center text-muted fw-bold">↔</td>
      <td>
        <strong className="text-danger">{p.shortage.maHang}</strong>
        <div className="small">{p.shortage.tenHang}</div>
        <div className="small text-muted">
          {p.shortage.nhom} · lệch <strong className="text-danger">{qty(p.shortage.chenhLech)}</strong>
          {p.shortage.giaVon != null ? ` · ${money(p.shortage.giaTriLech)}` : ''}
        </div>
      </td>
      <td>
        <div className="fw-bold">SL {qty(p.offsetQty)}</div>
        <div className="small text-success">{p.offsetValue != null ? money(p.offsetValue) : '—'}</div>
      </td>
      <td>
        <ul className="small mb-0 ps-3">
          {p.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </td>
    </tr>
  );
}
