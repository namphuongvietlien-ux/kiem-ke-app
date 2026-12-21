'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { isFullAdminName, isKetoanName, isViewerName } from '@/lib/adjust-auth';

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
  undo_correct_stock: 'Hoàn tác sửa tồn',
  apply_sales: 'Áp sổ bán hàng',
};

const ENTITY_LABEL: Record<string, string> = {
  count: 'Lịch sử đếm',
  adjust_line: 'Điều chỉnh',
  offset_workspace: 'Cấn trừ',
  stock: 'Tồn phần mềm',
  surplus_sale_workspace: 'Bán dư (A>B)',
  recount_override: 'Sửa kiểm lại',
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
  /** Hiển thị nút Sửa / Hoàn tác cho nhật ký correct_stock (trang /sua-ton). */
  stockControls?: boolean;
  onEditStock?: (item: AuditItem) => void;
  onUndoStock?: (item: AuditItem) => void | Promise<void>;
  onDeletedAdjust?: () => void;
  /** Cho phép xóa dòng adjust_line từ bảng nhật ký (Admin Phuong). */
  allowDeleteAdjust?: boolean;
};

function qtyOf(data: unknown): number | null {
  if (!data || typeof data !== 'object') return null;
  const q = (data as Record<string, unknown>).qty;
  const n = typeof q === 'number' ? q : Number(q);
  return Number.isFinite(n) ? n : null;
}

function fmtQty(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return '—';
  return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
}

export default function AuditTrailPanel({
  store,
  pin,
  userName = '',
  sessionId,
  entityType,
  entityId,
  title = 'Nhật ký dấu vết',
  refreshKey = 0,
  stockControls = false,
  onEditStock,
  onUndoStock,
  onDeletedAdjust,
  allowDeleteAdjust = false,
}: Props) {
  const [rows, setRows] = useState<AuditItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [actionBusy, setActionBusy] = useState<number | null>(null);

  const admin = isFullAdminName(userName);
  const pinOptional = isViewerName(userName) || isKetoanName(userName);

  const load = useCallback(async () => {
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
  }, [store, pin, sessionId, entityType, entityId, userName, pinOptional]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  /** auditId đã bị hoàn tác (có undo_correct_stock trỏ về). */
  const undoneIds = useMemo(() => {
    const set = new Set<number>();
    for (const r of rows) {
      if (r.action !== 'undo_correct_stock') continue;
      const after = r.after as Record<string, unknown> | null;
      const id = Number(after?.revertsAuditId);
      if (Number.isInteger(id) && id > 0) set.add(id);
    }
    return set;
  }, [rows]);

  /** Mã hàng → id nhật ký stock mới nhất (để chỉ cho undo lần mới nhất). */
  const latestStockBySku = useMemo(() => {
    const map = new Map<string, number>();
    const sorted = [...rows]
      .filter((r) => r.entityType === 'stock' && (r.action === 'correct_stock' || r.action === 'undo_correct_stock'))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    for (const r of sorted) {
      if (!map.has(r.entityId)) map.set(r.entityId, r.id);
    }
    return map;
  }, [rows]);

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
    if (item.entityType === 'adjust_line' && (a || b)) {
      const row = (a || b) as Record<string, unknown>;
      return `${row.maHang || ''} · SL ${row.qtyDeXuat ?? ''} · ${row.status || ''}`;
    }
    if (item.action === 'save_workspace' && a) {
      return `${(a as { pairCount?: number }).pairCount ?? '?'} cặp`;
    }
    if (item.entityType === 'stock') {
      const qb = qtyOf(item.before);
      const qa = qtyOf(item.after);
      const parts = [`${fmtQty(qb)} → ${fmtQty(qa)}`];
      if (item.note) parts.push(item.note);
      if (item.action === 'undo_correct_stock' && a?.revertsAuditId) {
        parts.push(`(hoàn tác #${a.revertsAuditId})`);
      }
      if (item.action === 'correct_stock' && undoneIds.has(item.id)) {
        parts.push('(đã hoàn tác)');
      }
      return parts.join(' · ');
    }
    return item.note || '—';
  };

  const deleteAdjust = async (item: AuditItem) => {
    if (!admin || item.entityType !== 'adjust_line' || item.action === 'delete') return;
    const ok = confirm(
      `Xóa dòng điều chỉnh #${item.entityId}?\n` +
        `Chỉ xóa hàng đợi KT / đề xuất — không đụng tồn phần mềm.\nTiếp tục?`
    );
    if (!ok) return;
    setActionBusy(item.id);
    try {
      const qs = new URLSearchParams({
        store,
        pin: pin.trim(),
        currentUser: userName,
        sessionId: String(sessionId),
        id: item.entityId,
      });
      const res = await fetch(`/api/adjustments?${qs}`, { method: 'DELETE' });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không xóa được');
      await load();
      onDeletedAdjust?.();
    } catch (e: any) {
      alert(e?.message || 'Lỗi xóa');
    }
    setActionBusy(null);
  };

  const canUndoStock = (item: AuditItem) => {
    if (!stockControls || !admin || item.action !== 'correct_stock') return false;
    if (undoneIds.has(item.id)) return false;
    return latestStockBySku.get(item.entityId) === item.id;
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
      {!sessionId || (!pinOptional && !pin) ? (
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
                {(stockControls || allowDeleteAdjust) && <th style={{ width: 140 }}></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={undoneIds.has(r.id) ? 'table-secondary opacity-75' : ''}>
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
                          : r.action === 'reject' || r.action === 'delete' || r.action === 'undo_correct_stock'
                            ? 'bg-danger'
                            : r.action === 'submit'
                              ? 'bg-warning text-dark'
                              : r.action === 'correct_stock'
                                ? 'bg-danger'
                                : 'bg-primary'
                      }`}
                    >
                      {ACTION_LABEL[r.action] || r.action}
                    </span>
                  </td>
                  <td className="small">
                    {ENTITY_LABEL[r.entityType] || r.entityType}{' '}
                    <code>{r.entityId}</code>
                    <div className="text-muted">#{r.id}</div>
                  </td>
                  <td className="small">{summarize(r)}</td>
                  {(stockControls || allowDeleteAdjust) && (
                    <td>
                      <div className="d-flex flex-column gap-1">
                        {stockControls && r.action === 'correct_stock' && !undoneIds.has(r.id) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary fw-bold"
                            disabled={!admin || actionBusy === r.id}
                            onClick={() => onEditStock?.(r)}
                          >
                            Sửa lại
                          </button>
                        )}
                        {canUndoStock(r) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger fw-bold"
                            disabled={actionBusy === r.id}
                            onClick={async () => {
                              setActionBusy(r.id);
                              try {
                                await onUndoStock?.(r);
                                await load();
                              } finally {
                                setActionBusy(null);
                              }
                            }}
                          >
                            Hoàn tác
                          </button>
                        )}
                        {allowDeleteAdjust &&
                          admin &&
                          r.entityType === 'adjust_line' &&
                          r.action !== 'delete' && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              disabled={actionBusy === r.id}
                              onClick={() => deleteAdjust(r)}
                            >
                              Xóa dòng
                            </button>
                          )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {stockControls && (
        <div className="small text-muted mt-2 mb-0">
          <strong>Hoàn tác:</strong> khôi phục tồn phần mềm về số <em>trước</em> lần sửa đó, đồng bộ{' '}
          <code>counts.sys_qty</code>. Chỉ được hoàn tác lần sửa <em>mới nhất</em> của mỗi mã; nếu tồn đã đổi khác số
          sau lần sửa thì hệ thống từ chối (tránh nhảy số sai). Không đổi số đã đếm thực tế.
        </div>
      )}
    </div>
  );
}
