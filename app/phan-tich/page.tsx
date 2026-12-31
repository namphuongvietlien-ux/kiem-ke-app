'use client';

import React, { useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import ReportWorkbench from '@/components/ReportWorkbench';
import ReportNote from '@/components/ReportNote';
import ToolNav from '@/components/ToolNav';
import { buildAnalysis, listNhoms, money, qty, type AnalysisSnapshot } from '@/lib/analysis-stats';
import { buildMoneyVarRows, sumMoneyVariance } from '@/lib/money-variance';
import { catalogBadge } from '@/lib/catalog-filter';
import { productKindBadge } from '@/lib/product-kind';
import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ExportSessionInfo } from '@/lib/export-report';

const STATUS_COLORS: Record<string, string> = {
  Khớp: '#198754',
  'Dư hàng': '#0d6efd',
  'Thiếu hàng': '#dc3545',
  'Chưa kiểm': '#6c757d',
  'Ngoài DM': '#fd7e14',
};

export default function PhanTichPage() {
  return (
    <ReportWorkbench
      title="Phân tích báo cáo kiểm kê"
      subtitle="Hiệu suất kiểm, mã lệch, nhóm hàng — bỏ nhóm để xem ảnh hưởng tới tổng lệch."
      collapseNotes
    >
      {({ enriched, store, session, nghiVanByMa, nxtkSkuCount }) => (
        <>
          <ToolNav current="/phan-tich" />
          <PhanTichBody
            enriched={enriched}
            store={store}
            session={session}
            nghiVanByMa={nghiVanByMa}
            nxtkSkuCount={nxtkSkuCount}
          />
        </>
      )}
    </ReportWorkbench>
  );
}

function PhanTichBody({
  enriched,
  store,
  session,
  nghiVanByMa,
  nxtkSkuCount,
}: {
  enriched: EnrichedReportRow[];
  store: string;
  session: ExportSessionInfo | null;
  nghiVanByMa: Record<string, string>;
  nxtkSkuCount: number;
}) {
  const nhoms = useMemo(() => listNhoms(enriched), [enriched]);
  const [excluded, setExcluded] = useState<string[]>([]);

  const snap = useMemo(() => buildAnalysis(enriched, excluded), [enriched, excluded]);
  const full = useMemo(() => buildAnalysis(enriched, []), [enriched]);
  const moneyTot = useMemo(
    () => sumMoneyVariance(buildMoneyVarRows(snap.rows, { includeUncountedAsShortage: true })),
    [snap.rows]
  );

  const toggleNhom = (n: string) => {
    setExcluded((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]));
  };

  const exportSheet = () => {
    if (!enriched.length) return;
    const wb = XLSX.utils.book_new();
    const kpi = [
      ['Kho', store],
      ['Đợt', session?.name || ''],
      ['Nhóm đã bỏ', excluded.join(', ') || '(không)'],
      ['NXTK đã nạp (SKU)', nxtkSkuCount || 0],
      ['Mã có nghi vấn', Object.keys(nghiVanByMa).length],
      [],
      ['Chỉ số', 'Giá trị'],
      ['% đã kiểm', `${snap.kpis.pctChecked}%`],
      ['Đã kiểm', snap.kpis.counted],
      ['Chưa kiểm', snap.kpis.uncounted],
      ['Khớp', snap.kpis.match],
      ['Dư (mã)', snap.kpis.surplus],
      ['Thiếu (mã, gồm chưa kiểm)', snap.kpis.shortage],
      ['Tổng SL dư', snap.kpis.surplusQty],
      ['Tổng SL thiếu', snap.kpis.shortageQty],
      ['GT dư', snap.kpis.surplusValue ?? ''],
      ['GT thiếu', snap.kpis.shortageValue ?? ''],
      ['Khớp kho — tiền', snap.khopKho.match.value ?? ''],
      ['Khớp kho — SL', snap.khopKho.match.qty],
      ['Chưa kiểm tính thiếu (mã)', snap.khopKho.uncountedAsShortage],
      ['Chưa kiểm tính thiếu (SL)', snap.khopKho.uncountedAsShortageQty],
      ['Chưa kiểm tính thiếu (tiền)', snap.khopKho.uncountedAsShortageValue ?? ''],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(kpi), 'TongHop');

    const groupRows = snap.groups.map((g) => ({
      Nhóm: g.nhom,
      SKU: g.skus,
      'Đã kiểm': g.counted,
      Khớp: g.match,
      Dư: g.surplus,
      Thiếu: g.shortage,
      'SL dư': g.surplusQty,
      'SL thiếu': g.shortageQty,
      'GT dư': g.surplusValue ?? '',
      'GT thiếu': g.shortageValue ?? '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(groupRows), 'TheoNhom');

    const valueRows = snap.statusValueRows.map((s) => ({
      'Trạng thái': s.name,
      SKU: s.sku,
      'SL thực tế': s.qty,
      'Giá trị tồn': s.value ?? '',
      '% giá trị': s.pct ?? '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(valueRows), 'CoCauGiaTri');

    const allLech = snap.allDiffRows.map((r) => ({
      'Mã hàng': r.maHang,
      'Tên hàng': r.tenHang,
      Nhóm: r.nhom,
      'Loại hàng':
        r.productKind === 'thuoc_vattu'
          ? 'Thuốc / vật tư'
          : r.productKind === 'hang_hoa'
            ? 'Hàng hóa'
            : 'Khác',
      'Danh mục': r.ngoaiDanhMuc ? 'Ngoài DM' : 'Trong DM',
      'Hệ thống': r.slHeThong,
      'Thực tế': r.slThucTe,
      'Chênh lệch (SL)': r.chenhLech,
      'Đơn giá': r.giaVon ?? '',
      'Lệch tiền ±':
        r.giaTriLech == null
          ? ''
          : (r.chenhLech || 0) < 0
            ? -Math.abs(r.giaTriLech)
            : r.giaTriLech,
      'Trạng thái': r.daKiem ? r.trangThai : `${r.trangThai} (chưa kiểm)`,
      'Nghi vấn': r.nghiVan || nghiVanByMa[r.maHang] || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(allLech), 'ChiTietLech');

    XLSX.writeFile(wb, `PhanTich_${store || 'kho'}_${session?.name || 'dot'}.xlsx`.replace(/\s+/g, '_'));
  };

  if (!enriched.length) {
    return (
      <div className="alert alert-light border fw-bold text-muted">
        Chọn kho và đợt. Báo cáo tự tải với tài khoản admin / Ketoan. Nhóm/giá lấy từ database web.
      </div>
    );
  }

  const pieData = snap.statusBars
    .filter((s) => s.count > 0)
    .map((s) => ({ name: s.name, value: s.count }));

  const groupChart = snap.groups.slice(0, 12).map((g) => ({
    nhom: g.nhom.length > 18 ? `${g.nhom.slice(0, 16)}…` : g.nhom,
    full: g.nhom,
    dư: Math.round(g.surplusQty * 10) / 10,
    thiếu: Math.round(g.shortageQty * 10) / 10,
  }));

  const topChart = snap.topDiffQty.slice(0, 15).map((r) => ({
    ma: r.maHang,
    ten: r.tenHang.slice(0, 28),
    lech: r.chenhLech || 0,
  }));

  return (
    <>
      <div className="row g-3 mb-3">
        <Kpi label="% đã kiểm" value={`${snap.kpis.pctChecked}%`} hint={`${snap.kpis.counted}/${snap.kpis.counted + snap.kpis.uncounted} mã`} />
        <Kpi
          label="Khớp kho"
          value={money(snap.khopKho.match.value)}
          hint={`${snap.khopKho.match.skus} mã · SL ${qty(snap.khopKho.match.qty)}`}
          tone="success"
        />
        <Kpi
          label="Dư hàng"
          value={`${snap.kpis.surplus} mã`}
          hint={`SL ${qty(snap.kpis.surplusQty)} · ${money(snap.kpis.surplusValue)}`}
        />
        <Kpi
          label="Thiếu hàng"
          value={`${snap.kpis.shortage} mã`}
          hint={`SL ${qty(snap.kpis.shortageQty)} · ${money(snap.kpis.shortageValue)} · gồm ${snap.kpis.uncounted} chưa kiểm`}
          tone="danger"
        />
      </div>
      <div className="row g-3 mb-3">
        <Kpi
          label="Σ Dương / Âm tiền"
          value={`${money(moneyTot.duongTien)} / ${money(moneyTot.amTien)}`}
          hint={`Cấn trừ tối đa ${money(moneyTot.canTruToiDa)} · ${moneyTot.thieuGia} mã thiếu giá · chưa kiểm tính thiếu`}
        />
        <Kpi
          label="Chưa kiểm → thiếu"
          value={`${snap.khopKho.uncountedAsShortage} mã`}
          hint={`SL ${qty(snap.khopKho.uncountedAsShortageQty)} · ${money(snap.khopKho.uncountedAsShortageValue)}`}
          tone="danger"
        />
      </div>

      {excluded.length > 0 && (
        <div className="alert alert-info py-2 small fw-bold">
          Đang bỏ {excluded.length} nhóm → SL lệch còn {qty(snap.kpis.surplusQty + snap.kpis.shortageQty)}
          {full.kpis.surplusQty + full.kpis.shortageQty > 0 && (
            <> (giảm {qty(full.kpis.surplusQty + full.kpis.shortageQty - snap.kpis.surplusQty - snap.kpis.shortageQty)} so với đủ nhóm)</>
          )}
          . <button className="btn btn-link btn-sm p-0 align-baseline" onClick={() => setExcluded([])}>Bỏ lọc</button>
        </div>
      )}

      <div className="row g-3 mb-3">
        <div className="col-lg-4">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="fw-bold mb-2">Cơ cấu trạng thái</div>
            <ReportNote>Theo số SKU. Chưa kiểm được gộp vào Thiếu hàng.</ReportNote>
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={82} paddingAngle={2}>
                    {pieData.map((d) => (
                      <Cell key={d.name} fill={STATUS_COLORS[d.name] || '#999'} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="fw-bold mt-2 mb-1">Cơ cấu theo giá trị</div>
            <ReportNote>Giá trị tồn thực tế = SL thực tế × giá vốn. Chưa kiểm: A = 0.</ReportNote>
            <div className="table-responsive">
              <table className="table table-sm mb-0">
                <thead>
                  <tr>
                    <th>Trạng thái</th>
                    <th className="text-end">SKU</th>
                    <th className="text-end">SL</th>
                    <th className="text-end">Giá trị</th>
                    <th className="text-end">%</th>
                  </tr>
                </thead>
                <tbody>
                  {snap.statusValueRows.map((s) => (
                    <tr key={s.name}>
                      <td>
                        <span
                          className="d-inline-block rounded-circle me-1"
                          style={{ width: 8, height: 8, background: STATUS_COLORS[s.name] || STATUS_COLORS['Ngoài DM'] }}
                        />
                        {s.name === 'Ngoài danh mục' ? 'Ngoài DM' : s.name}
                      </td>
                      <td className="text-end">{s.sku}</td>
                      <td className="text-end">{qty(s.qty)}</td>
                      <td className="text-end">{money(s.value)}</td>
                      <td className="text-end">{s.pct == null ? '—' : `${s.pct}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="col-lg-8">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <div className="fw-bold">Lệch theo nhóm hàng (SL)</div>
              <button className="btn btn-sm btn-outline-success fw-bold" onClick={exportSheet}>
                Xuất sheet phân tích
              </button>
            </div>
            <div style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer>
                <BarChart data={groupChart} margin={{ left: 8, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="nhom" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="dư" fill="#0d6efd" stackId="a" />
                  <Bar dataKey="thiếu" fill="#dc3545" stackId="a" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      <div className="row g-3 mb-3">
        <div className="col-lg-4">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="fw-bold mb-2">Bỏ nhóm để xem “nếu không tính…”</div>
            <div className="small text-muted mb-2">Bỏ chọn nhóm → KPI & biểu đồ tính lại ngay.</div>
            <div className="d-flex flex-column gap-1" style={{ maxHeight: 320, overflow: 'auto' }}>
              {nhoms.map((n) => {
                const g = full.groups.find((x) => x.nhom === n);
                const off = excluded.includes(n);
                return (
                  <label
                    key={n}
                    className={`d-flex align-items-center gap-2 px-2 py-1 rounded ${off ? 'bg-light text-muted' : ''}`}
                    style={{ cursor: 'pointer' }}
                  >
                    <input type="checkbox" checked={!off} onChange={() => toggleNhom(n)} />
                    <span className="flex-grow-1 small">
                      <strong>{n}</strong>
                      {g && (
                        <span className="text-muted">
                          {' '}
                          · lệch {qty((g.surplusQty || 0) + (g.shortageQty || 0))}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
        <div className="col-lg-8">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="fw-bold mb-2">Top mã lệch (theo |SL|)</div>
            <div style={{ width: '100%', height: 320 }}>
              <ResponsiveContainer>
                <BarChart data={topChart} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="ma" width={88} tick={{ fontSize: 10 }} />
                  <Tooltip
                    formatter={(v) => qty(Number(v))}
                    labelFormatter={(_, payload) => {
                      const p = payload?.[0]?.payload as { ten?: string; ma?: string } | undefined;
                      return p ? `${p.ma} — ${p.ten}` : '';
                    }}
                  />
                  <Bar dataKey="lech">
                    {topChart.map((d) => (
                      <Cell key={d.ma} fill={d.lech >= 0 ? '#0d6efd' : '#dc3545'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      <DiffTable snap={snap} nghiVanByMa={nghiVanByMa} />
    </>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'success' | 'danger';
}) {
  return (
    <div className="col-6 col-md-3">
      <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
        <div className="small text-muted">{label}</div>
        <div className={`fs-5 fw-bold ${tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-dark'}`}>
          {value}
        </div>
        {hint && <div className="small text-muted">{hint}</div>}
      </div>
    </div>
  );
}

function DiffTable({
  snap,
  nghiVanByMa,
}: {
  snap: AnalysisSnapshot;
  nghiVanByMa: Record<string, string>;
}) {
  const rows = snap.allDiffRows;
  const sumQty = rows.reduce((s, r) => s + Math.abs(r.chenhLech || 0), 0);
  const sumTien = rows.reduce((s, r) => {
    if (r.giaTriLech == null) return s;
    return s + ((r.chenhLech || 0) < 0 ? -Math.abs(r.giaTriLech) : Math.abs(r.giaTriLech));
  }, 0);
  const missingPrice = rows.filter((r) => r.giaTriLech == null).length;
  return (
    <div className="card border-0 shadow-sm rounded-4 p-3">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div className="fw-bold">
          Chi tiết mã lệch{' '}
          <span className="badge bg-secondary">{rows.length}</span>
        </div>
        <div className="small text-muted">
          Σ |SL| {qty(sumQty)}
          {snap.kpis.hasAnyPrice && (
            <>
              {' · '}Σ lệch tiền (có giá){' '}
              <strong className={sumTien < 0 ? 'text-danger' : 'text-primary'}>{money(sumTien)}</strong>
              {missingPrice > 0 && <> · {missingPrice} mã thiếu giá</>}
            </>
          )}
          {' · '}cuộn để xem hết — không cắt top
        </div>
      </div>
      <div className="table-responsive" style={{ maxHeight: 560 }}>
        <table className="table table-sm table-hover align-middle mb-0">
          <thead className="table-light sticky-top">
            <tr>
              <th>Mã</th>
              <th>Tên</th>
              <th>DM</th>
              <th>Loại</th>
              <th>Nhóm</th>
              <th className="text-end">HT</th>
              <th className="text-end">TT</th>
              <th className="text-end">Lệch SL</th>
              <th className="text-end">Đơn giá</th>
              <th className="text-end">Lệch tiền ±</th>
              <th>TT</th>
              <th>Nghi vấn</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={12} className="text-muted text-center py-3">
                  Không có mã lệch trong phạm vi lọc hiện tại.
                </td>
              </tr>
            )}
            {rows.map((r) => {
              const dm = catalogBadge(Boolean(r.ngoaiDanhMuc));
              const kind = productKindBadge(r.productKind);
              const lechTien =
                r.giaTriLech == null
                  ? null
                  : (r.chenhLech || 0) < 0
                    ? -Math.abs(r.giaTriLech)
                    : r.giaTriLech;
              const nghi = r.nghiVan || nghiVanByMa[r.maHang] || '';
              return (
                <tr key={r.maHang}>
                  <td>
                    <strong className="text-primary">{r.maHang}</strong>
                  </td>
                  <td className="small">{r.tenHang}</td>
                  <td>
                    <span className={`badge ${dm.className}`}>{dm.label}</span>
                  </td>
                  <td>
                    <span className={`badge ${kind.className}`}>{kind.label}</span>
                  </td>
                  <td className="small">{r.nhom}</td>
                  <td className="text-end">{qty(r.slHeThong)}</td>
                  <td className="text-end">{qty(r.slThucTe)}</td>
                  <td
                    className={`text-end fw-bold ${(r.chenhLech || 0) < 0 ? 'text-danger' : 'text-primary'}`}
                  >
                    {qty(r.chenhLech)}
                  </td>
                  <td className="text-end small">{r.giaVon != null ? money(r.giaVon) : '—'}</td>
                  <td
                    className={`text-end fw-bold small ${
                      (lechTien ?? 0) < 0 ? 'text-danger' : 'text-primary'
                    }`}
                  >
                    {lechTien == null ? '—' : money(lechTien)}
                  </td>
                  <td>
                    <span className="badge bg-secondary">{r.trangThai}</span>
                    {!r.daKiem && <span className="badge bg-dark ms-1">chưa kiểm</span>}
                  </td>
                  <td className="small text-warning-emphasis" style={{ maxWidth: 220 }}>
                    {nghi || '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
