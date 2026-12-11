'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ReportWorkbench from '@/components/ReportWorkbench';
import AuditTrailPanel from '@/components/AuditTrailPanel';
import ToolNav from '@/components/ToolNav';
import { canAccessAdjustUi, isAdminActor, isKetoanName } from '@/lib/adjust-auth';
import { qty } from '@/lib/analysis-stats';
import type { ExportSessionInfo } from '@/lib/export-report';

type AdjustLine = {
  id: number;
  maHang: string;
  ten: string;
  dvt: string;
  maVach: string;
  qtyDeXuat: number;
  qtyHeThong: number;
  maHangLienQuan: string;
  loai: string;
  status: string;
  note: string;
  source: string;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  confirmedBy: string;
  confirmedAt: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  draft: 'Nháp',
  cho_xac_nhan: 'Chờ KT',
  da_xac_nhan: 'Đã xác nhận',
  tu_choi: 'Từ chối',
  da_upload: 'Đã upload',
};

const STATUS_BADGE: Record<string, string> = {
  draft: 'bg-secondary',
  cho_xac_nhan: 'bg-warning text-dark',
  da_xac_nhan: 'bg-success',
  tu_choi: 'bg-danger',
  da_upload: 'bg-info text-dark',
};

export default function KeToanPage() {
  return (
    <ReportWorkbench
      title="Kế toán xác nhận điều chỉnh"
      subtitle="Phân luồng: nháp → chờ KT → xác nhận → upload. Mọi thao tác ghi dấu vết."
    >
      {({ store, pin, userName, sessionId, session, enriched, catalogScope, productKind, readOnly, pinOptional }) => (
        <>
          <ToolNav current="/ke-toan" />
          <KeToanBody
            store={store}
            pin={pin}
            userName={userName}
            sessionId={sessionId}
            session={session}
            hasReport={enriched.length > 0}
            allowedMaHang={
              catalogScope === 'all' && productKind === 'all'
                ? null
                : new Set(enriched.map((r) => r.maHang))
            }
            readOnly={readOnly}
            pinOptional={pinOptional}
          />
        </>
      )}
    </ReportWorkbench>
  );
}

function KeToanBody({
  store,
  pin,
  userName,
  sessionId,
  session,
  hasReport,
  allowedMaHang,
  readOnly,
  pinOptional,
}: {
  store: string;
  pin: string;
  userName: string;
  sessionId: number | null;
  session: ExportSessionInfo | null;
  hasReport: boolean;
  /** Khi lọc DM / loại hàng trên workbench — chỉ hiện dòng thuộc phạm vi. */
  allowedMaHang: Set<string> | null;
  readOnly: boolean;
  pinOptional: boolean;
}) {
  const [rows, setRows] = useState<AdjustLine[]>([]);
  const [byStatus, setByStatus] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [auditKey, setAuditKey] = useState(0);
  const [rejectNote, setRejectNote] = useState('');

  const allowed = canAccessAdjustUi(userName);
  const admin = isAdminActor(userName);
  const ketoan = isKetoanName(userName) || admin;

  const load = useCallback(async () => {
    if (!store || !sessionId) return;
    if (!pinOptional && !pin.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      const qs = new URLSearchParams({ store, pin: pin.trim(), sessionId: String(sessionId), user: userName });
      if (statusFilter) qs.set('status', statusFilter);
      const res = await fetch(`/api/adjustments?${qs}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải được');
      setRows(json.data || []);
      setByStatus(json.byStatus || {});
      setSelected(new Set());
      setAuditKey((k) => k + 1);
    } catch (e: any) {
      setMsg('❌ ' + (e?.message || 'Lỗi'));
      setRows([]);
    }
    setBusy(false);
  }, [store, pin, sessionId, statusFilter, pinOptional, userName]);

  useEffect(() => {
    if (hasReport || (store && pin && sessionId)) load();
  }, [hasReport, load, store, pin, sessionId]);

  const visible = useMemo(() => {
    const scoped = allowedMaHang ? rows.filter((r) => allowedMaHang.has(r.maHang)) : rows;
    const t = filter.trim().toLowerCase();
    if (!t) return scoped;
    return scoped.filter(
      (r) =>
        r.maHang.toLowerCase().includes(t) ||
        r.ten.toLowerCase().includes(t) ||
        r.createdBy.toLowerCase().includes(t) ||
        r.confirmedBy.toLowerCase().includes(t) ||
        r.status.includes(t)
    );
  }, [rows, filter, allowedMaHang]);

  const toggle = (id: number) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const toggleAll = () => {
    if (selected.size === visible.length) setSelected(new Set());
    else setSelected(new Set(visible.map((r) => r.id)));
  };

  const runAction = async (action: 'submit' | 'confirm' | 'reject' | 'upload') => {
    const ids = [...selected];
    if (!ids.length) return alert('Chọn ít nhất 1 dòng.');
    if (!pinOptional && !pin.trim()) return alert('Nhập PIN phía trên.');
    if (action === 'reject' && !rejectNote.trim()) {
      return alert('Nhập lý do từ chối.');
    }
    setBusy(true);
    try {
      const res = await fetch('/api/adjustments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store,
          pin: pin.trim(),
          currentUser: userName,
          sessionId,
          ids,
          action,
          note: rejectNote.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Thất bại');
      setMsg(`✅ ${STATUS_LABEL[action === 'submit' ? 'cho_xac_nhan' : action === 'confirm' ? 'da_xac_nhan' : action === 'reject' ? 'tu_choi' : 'da_upload']} — ${ids.length} dòng`);
      setRejectNote('');
      await load();
    } catch (e: any) {
      setMsg('❌ ' + (e?.message || 'Lỗi'));
    }
    setBusy(false);
  };

  const editQty = async (row: AdjustLine) => {
    if (!admin && !ketoan) return;
    const next = prompt(`SL đề xuất mới cho ${row.maHang}:`, String(row.qtyDeXuat));
    if (next === null || next.trim() === '') return;
    setBusy(true);
    try {
      const res = await fetch('/api/adjustments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store,
          pin: pin.trim(),
          currentUser: userName,
          sessionId,
          id: row.id,
          qtyDeXuat: next,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không sửa được');
      await load();
    } catch (e: any) {
      alert(e?.message || 'Lỗi');
    }
    setBusy(false);
  };

  const deleteLine = async (row: AdjustLine) => {
    if (!admin) return;
    const ok = confirm(
      `Xóa dòng điều chỉnh #${row.id} (${row.maHang})?\n` +
        `Chỉ xóa hàng đợi KT — không đụng tồn phần mềm / số đã đếm.\nTiếp tục?`
    );
    if (!ok) return;
    if (!pinOptional && !pin.trim()) return alert('Nhập PIN phía trên.');
    setBusy(true);
    try {
      const qs = new URLSearchParams({
        store,
        pin: pin.trim(),
        currentUser: userName,
        sessionId: String(sessionId),
        id: String(row.id),
      });
      const res = await fetch(`/api/adjustments?${qs}`, { method: 'DELETE' });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không xóa được');
      setMsg(`✅ Đã xóa dòng #${row.id}`);
      await load();
    } catch (e: any) {
      alert(e?.message || 'Lỗi xóa');
    }
    setBusy(false);
  };

  const exportConfirmed = () => {
    const conf = rows.filter((r) => r.status === 'da_xac_nhan' || r.status === 'da_upload');
    if (!conf.length) return alert('Chưa có dòng đã xác nhận.');
    const sheet = conf.map((r) => ({
      'Mã hàng': r.maHang,
      'Tên hàng': r.ten,
      ĐVT: r.dvt,
      'Mã vạch': r.maVach,
      'SL đề xuất': r.qtyDeXuat,
      'SL hệ thống': r.qtyHeThong,
      'Mã liên quan': r.maHangLienQuan,
      Loại: r.loai,
      'Trạng thái': STATUS_LABEL[r.status] || r.status,
      'Người tạo': r.createdBy,
      'Người xác nhận': r.confirmedBy,
      'Ngày xác nhận': r.confirmedAt || '',
      'Ghi chú': r.note,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), 'XacNhan');
    XLSX.writeFile(wb, `KeToan_${store}_${session?.name || 'dot'}.xlsx`.replace(/\s+/g, '_'));
  };

  if (!allowed) {
    return (
      <div className="alert alert-warning fw-bold">
        Trang dành cho Phuong, tên admin (chỉ xem) hoặc tài khoản <code>Ketoan</code>.
      </div>
    );
  }

  return (
    <>
      <div className="row g-2 mb-3">
        {['draft', 'cho_xac_nhan', 'da_xac_nhan', 'tu_choi', 'da_upload'].map((s) => (
          <div className="col" key={s}>
            <button
              type="button"
              className={`card border-0 shadow-sm rounded-3 p-2 w-100 text-start ${statusFilter === s ? 'border border-primary' : ''}`}
              onClick={() => setStatusFilter((prev) => (prev === s ? '' : s))}
            >
              <div className="small text-muted">{STATUS_LABEL[s]}</div>
              <div className="fs-5 fw-bold">{byStatus[s] || 0}</div>
            </button>
          </div>
        ))}
      </div>

      <div className="d-flex flex-wrap gap-2 mb-3 align-items-center">
        <button className="btn btn-outline-primary fw-bold" disabled={busy} onClick={load}>
          {busy ? 'Đang tải…' : 'Tải danh sách DB'}
        </button>
        {admin && (
          <button className="btn btn-warning fw-bold text-dark" disabled={busy} onClick={() => runAction('submit')}>
            Gửi kế toán xác nhận
          </button>
        )}
        {ketoan && (
          <>
            <button className="btn btn-success fw-bold" disabled={busy || readOnly} onClick={() => runAction('confirm')}>
              Xác nhận
            </button>
            <button className="btn btn-danger fw-bold" disabled={busy || readOnly} onClick={() => runAction('reject')}>
              Từ chối
            </button>
          </>
        )}
        {ketoan && (
          <button className="btn btn-info fw-bold" disabled={busy || readOnly} onClick={() => runAction('upload')}>
            Đánh dấu đã upload
          </button>
        )}
        <button className="btn btn-outline-success fw-bold" onClick={exportConfirmed}>
          Xuất Excel đã xác nhận
        </button>
        <input
          className="form-control"
          style={{ maxWidth: 280 }}
          placeholder="Lọc mã / tên / người…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      {(ketoan || admin) && (
        <div className="mb-3">
          <input
            className="form-control"
            placeholder="Lý do từ chối (bắt buộc khi Từ chối)…"
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
          />
        </div>
      )}

      {msg && <div className="alert alert-light border py-2 small fw-bold">{msg}</div>}

      <div className="table-responsive border rounded-4 bg-white shadow-sm mb-4">
        <table className="table table-hover align-middle mb-0">
          <thead className="table-light sticky-top">
            <tr>
              <th>
                <input type="checkbox" checked={visible.length > 0 && selected.size === visible.length} onChange={toggleAll} />
              </th>
              <th>Mã / tên</th>
              <th className="text-end">HT</th>
              <th className="text-end">Đề xuất</th>
              <th>Loại</th>
              <th>TT</th>
              <th>Người tạo / sửa</th>
              <th>Xác nhận</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={9} className="text-center text-muted py-4">
                  Chưa có dòng. Từ trang <a href="/can-tru">Cấn trừ</a> bấm «Đẩy sang kế toán» các cặp đã OK, hoặc tạo tay sau.
                </td>
              </tr>
            ) : (
              visible.map((r) => (
                <tr key={r.id} className={r.status === 'cho_xac_nhan' ? 'table-warning' : r.status === 'da_xac_nhan' ? 'table-success' : ''}>
                  <td>
                    <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  </td>
                  <td>
                    <strong className="text-primary">{r.maHang}</strong>
                    {r.maHangLienQuan && <span className="small text-muted"> ↔ {r.maHangLienQuan}</span>}
                    <div className="small">{r.ten}</div>
                    <div className="small text-muted">{r.source} · {r.dvt}</div>
                  </td>
                  <td className="text-end">{qty(r.qtyHeThong)}</td>
                  <td className="text-end fw-bold">{qty(r.qtyDeXuat)}</td>
                  <td className="small">{r.loai}</td>
                  <td>
                    <span className={`badge ${STATUS_BADGE[r.status] || 'bg-secondary'}`}>
                      {STATUS_LABEL[r.status] || r.status}
                    </span>
                  </td>
                  <td className="small">
                    {r.createdBy || '—'}
                    {r.updatedBy && r.updatedBy !== r.createdBy && (
                      <>
                        <br />→ {r.updatedBy}
                      </>
                    )}
                  </td>
                  <td className="small">
                    {r.confirmedBy ? (
                      <>
                        {r.confirmedBy}
                        <br />
                        <span className="text-muted">
                          {r.confirmedAt
                            ? new Date(r.confirmedAt).toLocaleString('vi-VN', { hour12: false })
                            : ''}
                        </span>
                      </>
                    ) : (
                      '—'
                    )}
                    {r.note && <div className="text-danger">{r.note}</div>}
                  </td>
                  <td>
                    <div className="d-flex flex-column gap-1">
                      {!readOnly && (admin || ketoan) && r.status !== 'da_upload' && (
                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => editQty(r)}>
                          Sửa SL
                        </button>
                      )}
                      {!readOnly && admin && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => deleteLine(r)}
                        >
                          Xóa
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <AuditTrailPanel
        store={store}
        pin={pin}
        userName={userName}
        sessionId={sessionId}
        refreshKey={auditKey}
        title="Nhật ký: ai sửa / ai xác nhận (toàn đợt)"
        allowDeleteAdjust={!readOnly && admin}
        onDeletedAdjust={() => {
          setAuditKey((k) => k + 1);
          load();
        }}
      />
    </>
  );
}
