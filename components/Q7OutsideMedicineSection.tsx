'use client';

import React, { useState } from 'react';
import type { MedicineCompareRow, ZoneCompare } from '@/lib/q7-outside-medicine';
import ReportNote from '@/components/ReportNote';

type Payload = {
  rule: string;
  sessionId: number;
  sessionStatus: string;
  generatedAt: string;
  bookSource: string;
  rows: MedicineCompareRow[];
};

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

function ZoneCells({ zone }: { zone: ZoneCompare }) {
  return (
    <>
      <td className="text-end">{zone.counted ? fmt(zone.outsideQty) : '—'}</td>
      <td className="text-end">{zone.counted ? fmt(zone.inCatalogQty) : '—'}</td>
      <td className="text-end">{fmt(zone.countedQty)}</td>
      <td className="text-end">{fmt(zone.bookQty)}</td>
      <td className="text-end">{fmt(zone.diff)}</td>
      <td>{zone.actionLabel}</td>
    </>
  );
}

export default function Q7OutsideMedicineSection() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [data, setData] = useState<Payload | null>(null);

  const load = async () => {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/q7-outside-medicine');
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải được thuốc ngoài danh mục');
      setData(json as Payload);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi tải');
    } finally {
      setBusy(false);
    }
  };

  React.useEffect(() => {
    void load();
  }, []);

  return (
    <section className="card mb-3" id="thuoc-ngoai-danh-muc">
      <div className="card-body">
        <h2 className="h5 fw-bold">Thuốc ngoài danh mục Q7</h2>
        <ReportNote>
          Chỉ số kiểm tại Kho Địa điểm kinh doanh Q7. Tầng trệt so với tồn phần mềm Kho 269A. Tầng 2 và mọi khu còn lại so với tồn phần mềm Kho Công Ty.
          Chênh = số đã kiểm − tồn phần mềm. Dương thì tăng kho đó, âm thì giảm kho đó. Số đã kiểm đã cộng hàng trong danh mục cùng mã và cùng đơn vị.
          Mã gần đúng và thuốc chưa có mã chỉ đánh dấu. Trang không ghi điều chỉnh tồn.
        </ReportNote>
        <button className="btn btn-outline-primary btn-sm fw-bold" disabled={busy} onClick={load}>
          {busy ? 'Đang tải…' : 'Tải lại thuốc ngoài danh mục'}
        </button>
        {err && <div className="alert alert-danger mt-3 mb-0">{err}</div>}
        {data && (
          <>
            <p className="small text-muted mt-3 mb-2">
              Đợt {data.sessionId}, {data.sessionStatus === 'open' ? 'đang mở' : data.sessionStatus}.
            </p>
            <ReportNote>
              {data.bookSource} {data.rule}
            </ReportNote>
            <div className="table-responsive">
              <table className="table table-sm table-bordered align-middle">
                <thead className="table-light">
                  <tr>
                    <th>Tên đã kiểm</th>
                    <th>Mã sheet</th>
                    <th>Trạng thái</th>
                    <th>ĐVT kiểm</th>
                    <th>ĐVT phần mềm</th>
                    <th className="text-end">Ngoài DM trệt</th>
                    <th className="text-end">Trong DM trệt</th>
                    <th className="text-end">Tổng trệt</th>
                    <th className="text-end">Tồn 269A</th>
                    <th className="text-end">Chênh 269A</th>
                    <th>Hướng 269A</th>
                    <th className="text-end">Ngoài DM khác</th>
                    <th className="text-end">Trong DM khác</th>
                    <th className="text-end">Tổng khác</th>
                    <th className="text-end">Tồn kho tổng</th>
                    <th className="text-end">Chênh kho tổng</th>
                    <th>Hướng kho tổng</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.countedName}</td>
                      <td>{row.catalogCode || 'Chưa có mã'}</td>
                      <td>{row.matchLabel}</td>
                      <td>{row.countedUnit || '—'}</td>
                      <td>{row.bookUnit || '—'}</td>
                      <ZoneCells zone={row.ground} />
                      <ZoneCells zone={row.other} />
                      <td className="small">{row.note}</td>
                    </tr>
                  ))}
                  {data.rows.length === 0 && (
                    <tr>
                      <td colSpan={18}>Chưa thấy thuốc ngoài danh mục trong đợt Q7.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
