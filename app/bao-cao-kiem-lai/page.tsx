'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import ReportNote from '@/components/ReportNote';
import { STORE_LIST, canonicalStoreName, displayStoreName } from '@/lib/stores';
import { keepOrDefaultSessionId, sessionOptionLabel, sessionOptionsFromApi } from '@/lib/session-options';
import type { QtyEditRow, RecountReport, RecountSkuRow, RecountZoneRow } from '@/lib/recount-report';

type SessionOpt = { id: number; name: string; status: string; closedAt?: string | null };

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

export default function BaoCaoKiemLaiPage() {
  const [store, setStore] = useState('');
  const [sessions, setSessions] = useState<SessionOpt[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [report, setReport] = useState<RecountReport | null>(null);
  const [sessionName, setSessionName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [skuFilter, setSkuFilter] = useState('');
  const [onlyMismatch, setOnlyMismatch] = useState(false);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const qStore = (sp.get('store') || '').trim();
    const savedStore = qStore || localStorage.getItem('kiemke_store') || '';
    if (savedStore) setStore(canonicalStoreName(savedStore) || savedStore);
    const qSid = Number(sp.get('sessionId'));
    if (Number.isInteger(qSid) && qSid > 0) setSessionId(qSid);
  }, []);

  useEffect(() => {
    if (!store) {
      setSessions([]);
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
        if (!cancelled) setErr('Không tải được danh sách kỳ kiểm.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store]);

  const loadReport = useCallback(async () => {
    if (!store || !sessionId) {
      setReport(null);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const qs = new URLSearchParams({ store, sessionId: String(sessionId) });
      const res = await fetch(`/api/recount-report?${qs}`);
      const json = await res.json();
      if (!json.success) {
        setReport(null);
        setErr(json.error || 'Không tải được báo cáo kiểm lại');
        return;
      }
      setSessionName(json.session?.name || '');
      setReport(json.report);
    } catch {
      setReport(null);
      setErr('Lỗi mạng khi tải báo cáo kiểm lại');
    } finally {
      setBusy(false);
    }
  }, [store, sessionId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const zones = useMemo(() => {
    const list = report?.zones || [];
    const t = zoneFilter.trim().toLowerCase();
    if (!t) return list;
    return list.filter((z) => z.locationLabel.toLowerCase().includes(t) || z.statusLabel.toLowerCase().includes(t));
  }, [report, zoneFilter]);

  const skus = useMemo(() => {
    let list = report?.skus || [];
    if (onlyMismatch) list = list.filter((s) => !s.matched);
    const t = skuFilter.trim().toLowerCase();
    if (!t) return list;
    return list.filter(
      (s) =>
        s.maHang.toLowerCase().includes(t) ||
        s.tenHang.toLowerCase().includes(t) ||
        s.locationLabel.toLowerCase().includes(t)
    );
  }, [report, skuFilter, onlyMismatch]);

  return (
    <main className="container py-3 py-md-4" style={{ maxWidth: 1180 }}>
      <ToolNav current="/bao-cao-kiem-lai" />
      <h1 className="h4 fw-bold text-primary mb-2">Báo cáo kết quả kiểm đếm lại</h1>
      <ReportNote>
        Trang chỉ đọc. Số liệu lấy từ lần đếm một, lần kiểm lại và nhật ký sửa số. Không ghi tồn và không đổi số đã
        kiểm.
      </ReportNote>

      <div className="card border-0 shadow-sm rounded-4 p-3 mb-3">
        <div className="row g-2 align-items-end">
          <div className="col-md-5">
            <label className="form-label small fw-bold mb-1">Cửa hàng</label>
            <select
              className="form-select"
              value={store}
              onChange={(e) => {
                const v = e.target.value;
                setStore(v);
                localStorage.setItem('kiemke_store', v);
                setSessionId(null);
                setReport(null);
              }}
            >
              <option value="">— Chọn cửa hàng —</option>
              {STORE_LIST.map((s) => (
                <option key={s.name} value={s.name}>
                  {displayStoreName(s.name)}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-5">
            <label className="form-label small fw-bold mb-1">Kỳ kiểm</label>
            <select
              className="form-select"
              value={sessionId ?? ''}
              onChange={(e) => setSessionId(e.target.value ? Number(e.target.value) : null)}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {sessionOptionLabel(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <button className="btn btn-primary fw-bold w-100" disabled={busy || !sessionId} onClick={() => void loadReport()}>
              {busy ? 'Đang tải…' : 'Tải lại'}
            </button>
          </div>
        </div>
      </div>

      {err && <div className="alert alert-danger">{err}</div>}

      {report && (
        <>
          <p className="small text-success fw-bold">
            {displayStoreName(store)}
            {sessionName ? ` · ${sessionName}` : ''}
          </p>
          <div className="row g-2 mb-3">
            <SummaryCard label="Khu đã kiểm lại" value={String(report.zoneCount)} hint={`${report.completedZoneCount} khu đã hoàn thành · ${report.openZoneCount} khu đang kiểm lại`} />
            <SummaryCard label="Số mã trong các khu đó" value={String(report.skuCount)} hint={`${report.matchCount} mã khớp · ${report.mismatchCount} mã lệch`} />
            <SummaryCard
              label="Khu có kết quả kiểm lại không còn dùng được"
              value={String(report.unusableZoneCount)}
              hint="Số lần một bị sửa sau khi đã kiểm lại"
            />
          </div>

          {report.zoneCount === 0 ? (
            <div className="alert alert-light border">Kỳ này chưa có khu nào bắt đầu kiểm đếm lại.</div>
          ) : (
            <>
              <section className="mb-4">
                <h2 className="h5 fw-bold">1. Các khu đã kiểm đếm lại</h2>
                <ReportNote>
                  Mỗi dòng là một khu đã bắt đầu hoặc đã hoàn thành kiểm lại. Số khớp / số lệch so số đếm lần một với số
                  kiểm lại hiện tại của từng mã.
                </ReportNote>
                <input
                  className="form-control form-control-sm mb-2"
                  style={{ maxWidth: 280 }}
                  placeholder="Tìm tên khu…"
                  value={zoneFilter}
                  onChange={(e) => setZoneFilter(e.target.value)}
                />
                <ZoneTable zones={zones} />
              </section>

              <section className="mb-4">
                <h2 className="h5 fw-bold">2. Kết quả từng mã của các khu đã kiểm lại</h2>
                <ReportNote>
                  Chênh lệch = số kiểm lại − số đếm lần một. Nếu admin đã sửa số kiểm lại, cột số kiểm lại là số đang
                  dùng sau lần sửa đó.
                </ReportNote>
                <div className="d-flex flex-wrap gap-2 mb-2 align-items-center">
                  <input
                    className="form-control form-control-sm"
                    style={{ maxWidth: 280 }}
                    placeholder="Tìm mã, tên hàng hoặc khu…"
                    value={skuFilter}
                    onChange={(e) => setSkuFilter(e.target.value)}
                  />
                  <label className="small mb-0 d-flex align-items-center gap-1">
                    <input type="checkbox" checked={onlyMismatch} onChange={(e) => setOnlyMismatch(e.target.checked)} />
                    Chỉ mã lệch
                  </label>
                  <span className="small text-muted">
                    {skus.length}/{report.skus.length} mã
                  </span>
                </div>
                <SkuTable rows={skus} />
              </section>
            </>
          )}

          <section className="mb-4">
            <h2 className="h5 fw-bold">3. Các lần chỉnh sửa số sau khi kiểm đếm lại</h2>
            <ReportNote>
              Gồm sửa số đếm lần một, đổi khu, xóa dòng đếm sau khi khu đã kiểm lại, và sửa số kiểm lại trên trang Sửa
              kiểm lại. Nếu số lần một bị sửa sau khi đã kiểm lại, dòng được đánh dấu vì kết quả kiểm lại đó không còn
              dùng được.
            </ReportNote>
            {report.edits.length === 0 ? (
              <div className="alert alert-light border">Kỳ này chưa có lần chỉnh sửa số sau kiểm lại được ghi nhật ký.</div>
            ) : (
              <EditTable rows={report.edits} />
            )}
          </section>
        </>
      )}
    </main>
  );
}

function SummaryCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="col-md-4">
      <div className="border rounded-3 p-3 h-100 bg-light">
        <div className="small text-muted">{label}</div>
        <div className="fs-4 fw-bold">{value}</div>
        <div className="small">{hint}</div>
      </div>
    </div>
  );
}

function ZoneTable({ zones }: { zones: RecountZoneRow[] }) {
  if (!zones.length) return <div className="text-muted small">Không có khu khớp bộ lọc.</div>;
  return (
    <div className="table-responsive">
      <table className="table table-sm table-bordered align-middle">
        <thead className="table-light">
          <tr>
            <th>Tên khu</th>
            <th>Tình trạng</th>
            <th className="text-end">Số mã</th>
            <th className="text-end">Số khớp</th>
            <th className="text-end">Số lệch</th>
            <th className="text-end">Số lượng lần đếm một</th>
            <th className="text-end">Số lượng kiểm lại</th>
          </tr>
        </thead>
        <tbody>
          {zones.map((z) => (
            <tr key={z.location || '_empty'} className={z.recountUnusable ? 'table-danger' : undefined}>
              <td>
                <strong>{z.locationLabel}</strong>
                {z.inSample && <div className="badge text-bg-secondary">Khu mẫu</div>}
                {z.recountUnusable && (
                  <div className="small text-danger fw-bold mt-1">
                    Số lần một đã sửa sau khi kiểm lại. Kết quả kiểm lại của khu này không còn dùng được.
                  </div>
                )}
                {z.snapshotDiffers && (
                  <div className="small text-danger">
                    Số lúc hoàn thành kiểm lại: lần một {fmt(z.snapshotOriginalQty)}, kiểm lại {fmt(z.snapshotRecountQty)}.
                    Số hiện tại đã khác.
                  </div>
                )}
              </td>
              <td>
                {z.statusLabel}
                {z.completedBy && <div className="small text-muted">Hoàn thành: {z.completedBy}</div>}
                {!z.completedBy && z.startedBy && <div className="small text-muted">Bắt đầu: {z.startedBy}</div>}
              </td>
              <td className="text-end">{z.skuCount}</td>
              <td className="text-end">{z.matchCount}</td>
              <td className="text-end">{z.mismatchCount}</td>
              <td className="text-end">{fmt(z.firstQty)}</td>
              <td className="text-end">{fmt(z.recountQty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SkuTable({ rows }: { rows: RecountSkuRow[] }) {
  if (!rows.length) return <div className="text-muted small">Không có mã khớp bộ lọc.</div>;
  return (
    <div className="table-responsive" style={{ maxHeight: 560, overflowY: 'auto' }}>
      <table className="table table-sm table-hover align-middle mb-0">
        <thead className="table-light sticky-top">
          <tr>
            <th>Khu</th>
            <th>Mã hàng</th>
            <th>Tên hàng</th>
            <th>ĐVT</th>
            <th className="text-end">Số đếm lần một</th>
            <th className="text-end">Số kiểm lại</th>
            <th className="text-end">Chênh lệch</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={`${r.location}|${r.maHang}`}
              className={r.recountUnusable ? 'table-danger' : r.matched ? undefined : 'table-warning'}
            >
              <td className="small">{r.locationLabel}</td>
              <td className="small">
                <strong>{r.maHang}</strong>
                {r.isOutside && <div className="badge text-bg-secondary">Ngoài danh mục</div>}
                {r.hasAdminOverride && <div className="badge text-bg-info">Đã sửa số kiểm lại</div>}
                {r.recountUnusable && (
                  <div className="small text-danger fw-bold">
                    Số lần một đã sửa sau khi kiểm lại. Kết quả kiểm lại không còn dùng được.
                  </div>
                )}
              </td>
              <td className="small">{r.tenHang}</td>
              <td className="small">{r.dvt}</td>
              <td className="text-end">{fmt(r.firstQty)}</td>
              <td className="text-end">
                {fmt(r.recountQty)}
                {r.hasAdminOverride && r.recountQtyRaw !== r.recountQty && (
                  <div className="small text-muted">Số quét kiểm lại: {fmt(r.recountQtyRaw)}</div>
                )}
              </td>
              <td className={`text-end ${r.matched ? '' : 'fw-bold text-danger'}`}>{fmt(r.diff)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EditTable({ rows }: { rows: QtyEditRow[] }) {
  return (
    <div className="table-responsive">
      <table className="table table-sm table-bordered align-middle">
        <thead className="table-light">
          <tr>
            <th>Loại sửa</th>
            <th>Khu</th>
            <th>Mã hàng</th>
            <th className="text-end">Số trước</th>
            <th className="text-end">Số sau</th>
            <th>Người sửa</th>
            <th>Lúc sửa</th>
            <th className="text-end">Số kiểm lại liên quan</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.recountUnusable ? 'table-danger' : undefined}>
              <td className="small">
                {r.kindLabel}
                {r.warning && <div className="fw-bold text-danger mt-1">{r.warning}</div>}
                {r.note && <div className="text-muted">Lý do: {r.note}</div>}
                {(r.stockBefore != null || r.stockAfter != null) && (
                  <div className="text-muted">
                    Tồn thực tế lúc kiểm lại: {fmt(r.stockBefore)} → {fmt(r.stockAfter)}
                  </div>
                )}
              </td>
              <td className="small">{r.locationLabel}</td>
              <td className="small">
                <strong>{r.maHang}</strong>
              </td>
              <td className="text-end">{fmt(r.qtyBefore)}</td>
              <td className="text-end">{r.qtyAfter == null && r.kind === 'first_count' ? 'Đã xóa' : fmt(r.qtyAfter)}</td>
              <td className="small">{r.actor || 'Không rõ'}</td>
              <td className="small">{r.editedAtLabel}</td>
              <td className="text-end">{fmt(r.recountQty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
