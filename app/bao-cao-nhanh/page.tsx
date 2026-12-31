'use client';

import React, { useEffect, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import ReportNote from '@/components/ReportNote';
import { countedSharePercent } from '@/lib/counted-share';
import { PANORAMA_REPORT, PROCESS_STANDARD } from '@/lib/tool-cards';

type BranchRow = {
  storeShort: string;
  surplusQty: number;
  surplusAmount: number;
  shortageQty: number;
  shortageAmount: number;
  pctShortageAmountOfStock: number | null;
  avgMonthlySales: number | null;
  shortageVsAvgSalesMonths: number | null;
  noPriceSku: number;
  excludedFromMoneyLines: number;
  excludedFromMoneyAmount: number;
  salesNote: string | null;
  warehouseNoPriceSku: number;
};

type SummaryPayload = {
  success: boolean;
  reportDateLabel?: string;
  priceNote?: string;
  branchSummaries?: BranchRow[];
  causes?: { cause: string; count: number; kind: string }[];
  salesMeta?: { periodHeader: string; amountBasis: string; note: string };
  q7CountedSku?: number;
  q7UncountedSku?: number;
  excludedLineCount?: number;
  excludedAmountTotal?: number;
  error?: string;
};

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN');
const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : `${Math.round(n).toLocaleString('vi-VN')} đ`;

export default function BaoCaoNhanhPage() {
  const [data, setData] = useState<SummaryPayload | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/panorama-report?format=summary');
        const json = (await res.json()) as SummaryPayload;
        if (!json.success) throw new Error(json.error || 'Không tải được báo cáo');
        setData(json);
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Lỗi tải');
      }
    })();
  }, []);

  return (
    <main className="container py-3 py-md-4" style={{ maxWidth: 1100 }}>
      <ToolNav current="/bao-cao-nhanh" />
      <h1 className="h4 fw-bold text-primary mb-2">Báo cáo nhanh kiểm kê</h1>
      <ReportNote>
        <p className="mb-1">
          Trang chỉ đọc. Số liệu lấy trực tiếp từ database qua <code>/api/panorama-report</code> — không ghi tồn và
          không đổi số kiểm.
        </p>
        {data?.priceNote && <p className="mb-1">{data.priceNote}</p>}
        {data?.excludedLineCount != null && data.excludedLineCount > 0 && (
          <p className="mb-1">
            {data.excludedLineCount} dòng có Giá vốn &gt; Giá bán (cùng ĐVT) — bỏ khỏi tổng tiền:{' '}
            <strong>{money(data.excludedAmountTotal)}</strong>
          </p>
        )}
        {data?.salesMeta && (
          <p className="mb-0">
            <span className="fw-bold">Doanh thu trung bình theo tháng.</span> {data.salesMeta.periodHeader}.{' '}
            {data.salesMeta.amountBasis} {data.salesMeta.note}
          </p>
        )}
      </ReportNote>
      {data?.reportDateLabel && (
        <p className="small text-success fw-bold">Làm mới lúc: {data.reportDateLabel}</p>
      )}
      {err && <div className="alert alert-danger">{err}</div>}
      <div className="d-flex flex-wrap gap-2 mb-3">
        <a href={PANORAMA_REPORT.pageHref} className="btn btn-success btn-sm fw-bold">
          Báo cáo đầy đủ
        </a>
        <a href={PANORAMA_REPORT.excelHref} download className="btn btn-outline-success btn-sm fw-bold">
          Tải Excel tổng hợp
        </a>
        <a href={PROCESS_STANDARD.href} download className="btn btn-outline-primary btn-sm fw-bold">
          Quy trình chuẩn (tải)
        </a>
      </div>
      {data?.q7CountedSku != null && (
        <ul className="small">
          <li>
            Số mã trong danh mục tại Q7 đã kiểm: <strong>{fmt(data.q7CountedSku)}</strong>
          </li>
          <li>
            Số mã trong danh mục tại Q7 chưa kiểm: <strong>{fmt(data.q7UncountedSku)}</strong>
          </li>
          <li>
            % tổng số mã đã đếm:{' '}
            <strong>
              {data.q7CountedSku != null && data.q7UncountedSku != null
                ? (countedSharePercent(data.q7CountedSku, data.q7UncountedSku) ?? '—')
                : '—'}
              %
            </strong>
          </li>
        </ul>
      )}
      {data?.branchSummaries && (
        <div className="table-responsive mb-4">
          <table className="table table-sm table-bordered align-middle">
            <thead className="table-light">
              <tr>
                <th>Chi nhánh</th>
                <th className="text-end">Dư SL</th>
                <th className="text-end">Dư tiền (GV)</th>
                <th className="text-end">Thiếu SL</th>
                <th className="text-end">Thiếu tiền (GV)</th>
                <th className="text-end">% thiếu GV / tồn GV</th>
                <th className="text-end">TB doanh thu/tháng</th>
                <th className="text-end">Thiếu GV / TB tháng</th>
                <th className="text-end">Mã lệch thiếu GV</th>
                <th className="text-end">Dòng bỏ tiền</th>
              </tr>
            </thead>
            <tbody>
              {data.branchSummaries.map((b) => (
                <tr key={b.storeShort}>
                  <td>{b.storeShort}</td>
                  <td className="text-end text-success">{fmt(b.surplusQty)}</td>
                  <td className="text-end">{money(b.surplusAmount)}</td>
                  <td className="text-end text-danger">{fmt(b.shortageQty)}</td>
                  <td className="text-end">{money(b.shortageAmount)}</td>
                  <td className="text-end">
                    {b.pctShortageAmountOfStock != null
                      ? `${Math.round(b.pctShortageAmountOfStock * 10) / 10}%`
                      : '—'}
                  </td>
                  <td className="text-end">{b.avgMonthlySales != null ? money(b.avgMonthlySales) : b.salesNote || '—'}</td>
                  <td className="text-end">
                    {b.shortageVsAvgSalesMonths != null
                      ? Math.round(b.shortageVsAvgSalesMonths * 100) / 100
                      : '—'}
                  </td>
                  <td className="text-end">{b.noPriceSku}</td>
                  <td className="text-end">{b.excludedFromMoneyLines ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.causes && data.causes.length > 0 && (
        <>
          <h2 className="h6 fw-bold">Phân loại lệch (tần suất)</h2>
          <ReportNote>Mục «Suy luận» không thay biên bản đã ký.</ReportNote>
          <ol className="small">
            {data.causes.map((c) => (
              <li key={c.cause}>
                {c.cause}: <strong>{c.count}</strong> ({c.kind === 'inferred' ? 'suy luận' : 'ghi nhận'})
              </li>
            ))}
          </ol>
        </>
      )}
    </main>
  );
}