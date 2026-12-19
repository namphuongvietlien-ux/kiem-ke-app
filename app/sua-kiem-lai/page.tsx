'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import AuditTrailPanel from '@/components/AuditTrailPanel';
import { canViewAllName, isFullAdminName, isViewerName } from '@/lib/adjust-auth';
import { STORE_LIST, canonicalStoreName, displayStoreName } from '@/lib/stores';
import { qty } from '@/lib/analysis-stats';
import { keepOrDefaultSessionId, sessionOptionLabel, sessionOptionsFromApi } from '@/lib/session-options';

type SessionOpt = { id: number; name: string; status: string; closedAt?: string | null };

type RecountZone = {
  location: string;
  locationLabel?: string;
  status: string;
  inSample?: boolean;
};

type SkuRow = {
  maHang: string;
  tenHang: string;
  dvt: string;
  isOutside: boolean;
  daKiem?: boolean;
  originalQty: number;
  bookQty?: number;
  recountQty: number;
  pctDiff: number;
  mismatched: boolean;
  actualStockQty: number | null;
  hasAdminOverride: boolean;
  trangThai?: string;
};

type ScopeMode = 'session' | 'zone';

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

export default function SuaKiemLaiPage() {
  const [userName, setUserName] = useState('');
  const [store, setStore] = useState('');
  const [sessions, setSessions] = useState<SessionOpt[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [pin, setPin] = useState('');
  const [scope, setScope] = useState<ScopeMode>('session');
  const [zones, setZones] = useState<RecountZone[]>([]);
  const [location, setLocation] = useState('');
  const [rows, setRows] = useState<SkuRow[]>([]);
  const [filter, setFilter] = useState('');
  const [onlyOverride, setOnlyOverride] = useState(false);
  const [editMa, setEditMa] = useState<string | null>(null);
  const [editRecount, setEditRecount] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editNote, setEditNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [auditKey, setAuditKey] = useState(0);
  const [bootMa, setBootMa] = useState('');

  const admin = isFullAdminName(userName);
  const viewer = isViewerName(userName);
  const canOpen = canViewAllName(userName);

  useEffect(() => {
    setUserName(localStorage.getItem('kiemke_username') || '');
    const sp = new URLSearchParams(window.location.search);
    const qStore = (sp.get('store') || '').trim();
    const savedStore = qStore || localStorage.getItem('kiemke_store') || '';
    if (savedStore) setStore(canonicalStoreName(savedStore) || savedStore);
    const qMa = (sp.get('ma') || sp.get('q') || '').trim();
    if (qMa) {
      setFilter(qMa);
      setBootMa(qMa);
    }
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
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store]);

  const loadZones = useCallback(async () => {
    if (!store || !sessionId) {
      setZones([]);
      return;
    }
    try {
      const qs = new URLSearchParams({ store, sessionId: String(sessionId) });
      const res = await fetch(`/api/recount?${qs}`);
      const json = await res.json();
      if (!json.success) return;
      const raw = (json.status?.zones || []) as RecountZone[];
      setZones(
        raw.map((z) => ({
          location: z.location || '',
          locationLabel: z.locationLabel || (z.location ? z.location : '(Không có vị trí)'),
          status: z.status || '',
          inSample: Boolean(z.inSample),
        }))
      );
    } catch {
      /* ignore */
    }
  }, [store, sessionId]);

  useEffect(() => {
    void loadZones();
  }, [loadZones]);

  const mapRow = (r: Record<string, unknown>): SkuRow => ({
    maHang: String(r.maHang || ''),
    tenHang: String(r.tenHang || ''),
    dvt: String(r.dvt || '-'),
    isOutside: Boolean(r.isOutside),
    daKiem: r.daKiem == null ? true : Boolean(r.daKiem),
    originalQty: Number(r.originalQty) || 0,
    bookQty: r.bookQty == null ? undefined : Number(r.bookQty) || 0,
    recountQty: Number(r.recountQty) || 0,
    pctDiff: Number(r.pctDiff) || 0,
    mismatched: Boolean(r.mismatched),
    actualStockQty:
      r.actualStockQty == null || r.actualStockQty === '' ? null : Number(r.actualStockQty),
    hasAdminOverride: Boolean(r.hasAdminOverride),
    trangThai: r.trangThai == null ? undefined : String(r.trangThai),
  });

  const loadSkus = useCallback(async () => {
    if (!store || !sessionId) {
      setRows([]);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const qs = new URLSearchParams({ store, sessionId: String(sessionId) });
      if (scope === 'session') {
        qs.set('scope', 'session');
      } else {
        qs.set('location', location);
      }
      const res = await fetch(`/api/recount?${qs}`);
      const json = await res.json();
      if (!json.success) {
        setErr(json.error || 'Không tải danh sách mã');
        setRows([]);
        return;
      }
      const raw =
        scope === 'session'
          ? Array.isArray(json.sessionSkus)
            ? json.sessionSkus
            : []
          : Array.isArray(json.compare)
            ? json.compare
            : [];
      const mapped = raw.map((r: Record<string, unknown>) => mapRow(r));
      setRows(mapped);
      setMsg(
        scope === 'session'
          ? `Đã tải ${mapped.length} mã toàn đợt (mọi SKU trong báo cáo).`
          : `Đã tải ${mapped.length} mã — khu «${location.trim() || '(Không có vị trí)'}».`
      );
    } catch {
      setErr('Lỗi mạng khi tải danh sách');
    }
    setBusy(false);
  }, [store, sessionId, scope, location]);

  useEffect(() => {
    if (!bootMa || !store || !sessionId) return;
    void loadSkus();
  }, [bootMa, store, sessionId, loadSkus]);

  const filtered = useMemo(() => {
    let list = rows;
    if (onlyOverride) list = list.filter((r) => r.hasAdminOverride);
    const t = filter.trim().toLowerCase();
    if (!t) return list;
    return list.filter(
      (r) =>
        r.maHang.toLowerCase().includes(t) ||
        r.tenHang.toLowerCase().includes(t) ||
        (r.trangThai || '').toLowerCase().includes(t)
    );
  }, [rows, filter, onlyOverride]);

  const startEdit = (r: SkuRow) => {
    setEditMa(r.maHang);
    setEditRecount(String(r.recountQty));
    setEditStock(r.actualStockQty == null ? '' : String(r.actualStockQty));
    setEditNote('');
    setErr('');
    setMsg('');
  };

  const saveEdit = async () => {
    if (!admin) {
      setErr('Chỉ Phuong được sửa. Tên admin chỉ xem.');
      return;
    }
    if (!editMa) return;
    if (!store || !sessionId) {
      setErr('Chọn kho và đợt.');
      return;
    }
    if (!pin.trim()) {
      setErr('Nhập PIN quản trị.');
      return;
    }
    if (editNote.trim().length < 5) {
      setErr('Ghi chú lý do tối thiểu 5 ký tự.');
      return;
    }
    const recountQty =
      editRecount.trim() === '' ? null : Number(String(editRecount).replace(',', '.'));
    const actualStockQty =
      editStock.trim() === '' ? null : Number(String(editStock).replace(',', '.'));
    if (recountQty != null && (!Number.isFinite(recountQty) || recountQty < 0)) {
      setErr('SL thực tế không hợp lệ.');
      return;
    }
    if (actualStockQty != null && (!Number.isFinite(actualStockQty) || actualStockQty < 0)) {
      setErr('Tồn thực tế không hợp lệ.');
      return;
    }
    if (recountQty == null && actualStockQty == null) {
      setErr('Nhập SL thực tế hoặc tồn thực tế.');
      return;
    }
    const scopeLabel =
      scope === 'session' ? 'Toàn đợt' : `Khu: ${location.trim() || '(Không có vị trí)'}`;
    if (
      !confirm(
        `Sửa admin mã ${editMa}\n` +
          `${scopeLabel}\n` +
          `SL thực tế: ${recountQty == null ? '(giữ)' : fmt(recountQty)}\n` +
          `Tồn thực tế lúc kiểm lại: ${actualStockQty == null ? '(giữ/trống)' : fmt(actualStockQty)}\n` +
          `Lý do: ${editNote.trim()}\n\n` +
          `Số đếm gốc (counts / recount_counts) KHÔNG bị sửa — chỉ ghi đè admin.`
      )
    )
      return;

    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/recount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'adminEdit',
          store,
          sessionId,
          scope,
          location: scope === 'zone' ? location : undefined,
          maHang: editMa,
          recountQty,
          actualStockQty,
          note: editNote.trim(),
          pin: pin.trim(),
          user: userName,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setErr(json.error || 'Không lưu được');
        setBusy(false);
        return;
      }
      setMsg(`✅ Đã lưu sửa admin cho ${editMa}.`);
      setEditMa(null);
      setAuditKey((k) => k + 1);
      await loadSkus();
    } catch {
      setErr('Lỗi mạng');
    }
    setBusy(false);
  };

  const clearOverride = async (maHang: string) => {
    if (!admin) return;
    if (!pin.trim()) return alert('Nhập PIN.');
    const note = prompt('Lý do xóa bản sửa admin (≥ 5 ký tự):', 'Hủy sửa admin');
    if (!note || note.trim().length < 5) return;
    if (!confirm(`Xóa override admin mã ${maHang}?`)) return;
    setBusy(true);
    try {
      const res = await fetch('/api/recount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'adminClear',
          store,
          sessionId,
          scope,
          location: scope === 'zone' ? location : undefined,
          maHang,
          note: note.trim(),
          pin: pin.trim(),
          user: userName,
        }),
      });
      const json = await res.json();
      if (!json.success) alert(json.error || 'Không xóa được');
      else {
        setAuditKey((k) => k + 1);
        await loadSkus();
      }
    } catch {
      alert('Lỗi mạng');
    }
    setBusy(false);
  };

  if (!canOpen) {
    return (
      <div className="container py-4">
        <ToolNav current="/sua-kiem-lai" />
        <div className="alert alert-warning fw-bold">
          Trang dành cho Phuong (sửa) hoặc tên admin (chỉ xem). Đăng nhập tên trên trang Kiểm kê.
        </div>
      </div>
    );
  }

  return (
    <div className="container py-4">
      <ToolNav current="/sua-kiem-lai" />
      <h1 className="h3 fw-bold mb-2">Sửa số kiểm lại (admin)</h1>
      <p className="text-muted small mb-3">
        Phuong chỉnh <strong>số lượng thực tế</strong> và <strong>tồn thực tế tại thời điểm kiểm lại</strong> cho{' '}
        <strong>mọi mã trong đợt</strong> (mặc định), hoặc theo từng khu kiểm lại. Ghi đè có lý do + nhật ký —{' '}
        <em>không sửa</em> <code>counts</code> / <code>recount_counts</code> gốc.
      </p>

      <div className="card border-0 shadow-sm rounded-4 p-3 p-md-4 mb-3">
        <div className="row g-2 align-items-end">
          <div className="col-md-4">
            <label className="form-label small fw-bold mb-1">Chi nhánh</label>
            <select
              className="form-select"
              value={store}
              onChange={(e) => {
                const v = e.target.value;
                setStore(v);
                localStorage.setItem('kiemke_store', v);
              }}
            >
              <option value="">— Chọn kho —</option>
              {STORE_LIST.map((s) => (
                <option key={s.name} value={s.name}>
                  {displayStoreName(s.name)}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label small fw-bold mb-1">Kỳ kiểm kê</label>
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
          <div className="col-md-4">
            <label className="form-label small fw-bold mb-1">PIN {viewer ? '(không cần khi chỉ xem)' : ''}</label>
            <input
              type="password"
              className="form-control"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              disabled={viewer}
              placeholder={viewer ? '—' : 'PIN quản trị'}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label small fw-bold mb-1">Phạm vi</label>
            <select
              className="form-select"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value as ScopeMode);
                setRows([]);
                setMsg('');
              }}
            >
              <option value="session">Toàn đợt — mọi mã</option>
              <option value="zone">Theo khu kiểm lại</option>
            </select>
          </div>
          {scope === 'zone' && (
            <div className="col-md-4">
              <label className="form-label small fw-bold mb-1">Khu / vị trí</label>
              <select className="form-select" value={location} onChange={(e) => setLocation(e.target.value)}>
                <option value="">(Không có vị trí / để trống)</option>
                {zones.map((z) => (
                  <option key={z.location || '_empty'} value={z.location}>
                    {z.locationLabel || z.location || '(Không có vị trí)'} — {z.status}
                    {z.inSample ? ' · mẫu' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="col-md-4 d-flex gap-2">
            <button className="btn btn-primary fw-bold" disabled={busy || !sessionId} onClick={loadSkus}>
              {scope === 'session' ? 'Tải mọi mã đợt' : 'Tải so sánh khu'}
            </button>
            {scope === 'zone' && (
              <button className="btn btn-outline-secondary" disabled={busy} onClick={loadZones}>
                Làm mới khu
              </button>
            )}
          </div>
        </div>
        {err && <div className="alert alert-danger mt-3 mb-0 py-2 small">{err}</div>}
        {msg && <div className="alert alert-success mt-3 mb-0 py-2 small">{msg}</div>}
      </div>

      {editMa && admin && (
        <div className="card border-warning shadow-sm rounded-4 p-3 mb-3">
          <div className="fw-bold mb-2">
            Sửa mã {editMa}{' '}
            <span className="badge text-bg-secondary">{scope === 'session' ? 'Toàn đợt' : 'Theo khu'}</span>
          </div>
          <div className="row g-2">
            <div className="col-md-3">
              <label className="form-label small mb-1">SL thực tế (admin)</label>
              <input
                className="form-control"
                value={editRecount}
                onChange={(e) => setEditRecount(e.target.value)}
                placeholder="Để trống = không đổi"
              />
            </div>
            <div className="col-md-3">
              <label className="form-label small mb-1">Tồn thực tế lúc kiểm lại</label>
              <input
                className="form-control"
                value={editStock}
                onChange={(e) => setEditStock(e.target.value)}
                placeholder="Nhập tồn tại thời điểm kiểm lại"
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small mb-1">Lý do (≥ 5 ký tự)</label>
              <input
                className="form-control"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="VD: Đối chiếu lại sau khi chi nhánh xong"
              />
            </div>
            <div className="col-md-2 d-flex align-items-end gap-2">
              <button className="btn btn-warning fw-bold" disabled={busy} onClick={saveEdit}>
                Lưu
              </button>
              <button className="btn btn-outline-secondary" disabled={busy} onClick={() => setEditMa(null)}>
                Hủy
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="card border-0 shadow-sm rounded-4 p-3 mb-3">
        <div className="d-flex flex-wrap gap-2 mb-2 align-items-center">
          <input
            className="form-control form-control-sm"
            style={{ maxWidth: 260 }}
            placeholder="Lọc mã / tên / trạng thái…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <label className="small mb-0 d-flex align-items-center gap-1">
            <input type="checkbox" checked={onlyOverride} onChange={(e) => setOnlyOverride(e.target.checked)} />
            Chỉ đã sửa admin
          </label>
          <span className="small text-muted">
            {filtered.length}/{rows.length} mã
          </span>
        </div>
        {rows.length === 0 ? (
          <div className="text-muted small">
            {scope === 'session'
              ? 'Bấm «Tải mọi mã đợt» để xem toàn bộ SKU trong báo cáo đợt.'
              : 'Chọn khu và bấm «Tải so sánh khu».'}
          </div>
        ) : (
          <div className="table-responsive" style={{ maxHeight: 520, overflowY: 'auto' }}>
            <table className="table table-sm table-hover align-middle mb-0">
              <thead className="table-light sticky-top">
                <tr>
                  <th>Mã</th>
                  <th>Tên</th>
                  {scope === 'session' && <th className="text-end">Tồn sổ</th>}
                  <th className="text-end">{scope === 'session' ? 'Thực tế gốc' : 'Lần 1'}</th>
                  <th className="text-end">{scope === 'session' ? 'Thực tế (admin)' : 'Kiểm lại'}</th>
                  <th className="text-end">Tồn TT kiểm lại</th>
                  <th className="text-end">% lệch</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr
                    key={r.maHang}
                    className={
                      r.hasAdminOverride ? 'table-info' : r.mismatched ? 'table-warning' : undefined
                    }
                  >
                    <td className="small">
                      <strong>{r.maHang}</strong>
                      {r.hasAdminOverride && <div className="badge text-bg-info">Đã sửa admin</div>}
                      {scope === 'session' && r.daKiem === false && (
                        <div className="badge text-bg-secondary">Chưa kiểm</div>
                      )}
                      {r.trangThai && scope === 'session' && (
                        <div className="small text-muted">{r.trangThai}</div>
                      )}
                    </td>
                    <td className="small">{r.tenHang}</td>
                    {scope === 'session' && <td className="text-end">{qty(r.bookQty ?? 0)}</td>}
                    <td className="text-end">{qty(r.originalQty)}</td>
                    <td className="text-end fw-bold">{qty(r.recountQty)}</td>
                    <td className="text-end">{fmt(r.actualStockQty)}</td>
                    <td className={`text-end ${r.mismatched ? 'text-danger fw-bold' : ''}`}>{r.pctDiff}%</td>
                    <td className="text-nowrap">
                      {admin && (
                        <>
                          <button
                            className="btn btn-sm btn-outline-primary me-1"
                            disabled={busy}
                            onClick={() => startEdit(r)}
                          >
                            Sửa
                          </button>
                          {r.hasAdminOverride && (
                            <button
                              className="btn btn-sm btn-outline-danger"
                              disabled={busy}
                              onClick={() => clearOverride(r.maHang)}
                            >
                              Xóa sửa
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {sessionId && (
        <AuditTrailPanel
          store={store}
          pin={pin}
          userName={userName}
          sessionId={sessionId}
          entityType="recount_override"
          title="Nhật ký sửa admin (toàn đợt / khu)"
          refreshKey={auditKey}
        />
      )}
    </div>
  );
}
