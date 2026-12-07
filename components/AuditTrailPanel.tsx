'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { isKetoanName, isViewerName } from '@/lib/adjust-auth';

export type AuditItem = {
  id: number;
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  actorRole: string;
  before: unknown;
  after: unknown;
  note: string;
  time: string;
  createdAt: string;
};

const ACTION_LABEL: Record<string, string> = {
  create: 'Tạo',
  update: 'Sửa',
  delete: 'Xóa',
  submit: 'Gửi KT',
  confirm: 'Xác nhận',
  reject: 'Từ chối',
  upload: 'Đã upload',
  save_workspace: 'Lưu workspace',
  correct_stock: 'Sửa tồn PM',
};

const ENTITY_LABEL: Record<string, string> = {
  count: 'Lịch sử đếm',
  adjust_line: 'Điều chỉnh',
  offset_workspace: 'Cấn trừ',
  stock: 'Tồn phần mềm',
};

type Props = {
  store: string;
  pin: string;
  userName?: string;
  sessionId: number | null;
  entityType?: string;
  entityId?: string;
  title?: string;
  refreshKey?: number;
};

export default function AuditTrailPanel({
  store,
  pin,
  userName = '',
  sessionId,
  entityType,
  entityId,
  title = 'Nhật ký dấu vết',
  refreshKey = 0,
}: Props) {
  const [rows, setRows] = useState<AuditItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const pinOptional = isViewerName(userName) || isKetoanName(userName);
    if (!store || !sessionId) return;
    if (!pinOptional && !pin.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const qs = new URLSearchParams({
        store,
        pin: pin.trim(),
        sessionId: String(sessionId),
        limit: '150',
        user: userName,
      });
      if (entityType) qs.set('entityType', entityType);
      if (entityId) qs.set('entityId', entityId);
      const res = await fetch(`/api/audit?${qs}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không tải nhật ký');
      setRows(json.data || []);
    } catch (e: any) {
      setErr(e?.message || 'Lỗi');
      setRows([]);
    }
    setBusy(false);
  }, [store, pin, sessionId, entityType, entityId, userName]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const summarize = (item: AuditItem) => {
    const b = item.before as Record<string, unknown> | null;
    const a = item.after as Record<string, unknown> | null;
    if (item.entityType === 'count' && a) {
      const parts: string[] = [];
      if (b && a.countQty !== b.countQty) parts.push(`SL ${b.countQty} → ${a.countQty}`);
      if (b && a.maHang !== b.maHang) parts.push(`Mã ${b.maHang} → ${a.maHang}`);
      if (b && a.location !== b.location) parts.push(`VT ${b.location || '—'} → ${a.location || '—'}`);
      return parts.join(' · ') || 'Cập nhật dòng đếm';
    }
    if (item.entityType === 'adjust_line' && a) {
      return `${a.maHang || ''} · SL ${a.qtyDeXuat ?? ''} · ${a.status || ''}`;
    }
    if (item.action === 'save_workspace' && a) {
      return `${(a as { pairCount?: number }).pairCount ?? '?'} cặp`;
    }
    return item.note || '—';
  };

  return (
    <div className="card border-0 shadow-sm rounded-4 p-3">
      <div className="d-flex justify-content-between align-items-center mb-2">
        <h6 className="fw-bold mb-0">{title}</h6>
        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={load}>
          {busy ? '…' : 'Làm mới'}
        </button>
      </div>
      {err && <div className="small text-danger mb-2">{err}</div>}
      {!sessionId || !pin ? (
        <div className="small text-muted">Chọn đợt + PIN rồi tải để xem dấu vết.</div>
      ) : rows.length === 0 ? (
        <div className="small text-muted">{busy ? 'Đang tải…' : 'Chưa có nhật ký.'}</div>
      ) : (
        <div className="table-responsive" style={{ maxHeight: 420 }}>
          <table className="table table-sm table-hover align-middle mb-0">
            <thead className="table-light sticky-top">
              <tr>
                <th>Thời gian</th>
                <th>Người</th>
                <th>Vai trò</th>
                <th>Hành động</th>
                <th>Đối tượng</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="small text-muted text-nowrap">{r.time}</td>
                  <td>
                    <strong>{r.actor}</strong>
                  </td>
                  <td>
                    <span className="badge bg-secondary">{r.actorRole}</span>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        r.action === 'confirm'
                          ? 'bg-success'
                          : r.action === 'reject' || r.action === 'delete'
                            ? 'bg-danger'
                            : r.action === 'submit'
                              ? 'bg-warning text-dark'
                              : 'bg-primary'
                      }`}
                    >
                      {ACTION_LABEL[r.action] || r.action}
                    </span>
                  </td>
                  <td className="small">
                    {ENTITY_LABEL[r.entityType] || r.entityType} #{r.entityId}
                  </td>
                  <td className="small">{summarize(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
