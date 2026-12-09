'use client';

import React, { useEffect, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import AuditTrailPanel, { type AuditItem } from '@/components/AuditTrailPanel';
import { canViewAllName, isFullAdminName, isViewerName } from '@/lib/adjust-auth';
import { STORE_LIST, canonicalStoreName, displayStoreName } from '@/lib/stores';

type SessionOpt = { id: number; name: string; status: string; closedAt?: string | null };

type StockPreview = {
  maHang: string;
  ten: string;
  dvt: string;
  maVach: string;
  qtyHeThong: number;
  slThucTe: number | null;
  chenhLech: number | null;
  soLanDem: number;
  sessionStatus?: string;
};

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

export default function SuaTonPage() {
  const [userName, setUserName] = useState('');
  const [store, setStore] = useState('');
  const [sessions, setSessions] = useState<SessionOpt[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [pin, setPin] = useState('');
  const [maHang, setMaHang] = useState('');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<StockPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [auditKey, setAuditKey] = useState(0);

  const admin = isFullAdminName(userName);
  const viewer = isViewerName(userName);
  const canOpen = canViewAllName(userName);

  useEffect(() => {
    setUserName(localStorage.getItem('kiemke_username') || '');
    const savedStore = localStorage.getItem('kiemke_store') || '';
    if (savedStore) setStore(canonicalStoreName(savedStore) || savedStore);
  }, []);

  useEffect(() => {
    if (!store) {
      setSessions([]);
      setSessionId(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/session?store=${encodeURIComponent(store)}`);
        const json = await res.json();
        if (cancelled || !json.success) return;
        const list: SessionOpt[] = [];
        if (json.current) list.push({ id: json.current.id, name: json.current.name, status: 'open' });
        for (const s of json.past || []) {
          list.push({ id: s.id, name: s.name, status: 'closed', closedAt: s.closedAt });
        }
        setSessions(list);
        setSessionId((prev) => {
          if (prev && list.some((x) => x.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store]);

  const call = async (action: 'lookupStock' | 'correctStock') => {
    setErr('');
    setMsg('');
    if (!canOpen) {
      setErr('Chỉ Phuong hoặc tên admin (chỉ xem) dùng được cửa này.');
      return;
    }
    if (action === 'correctStock' && !admin) {
      setErr('Tên admin chỉ được xem tồn, không cập nhật.');
      return;
    }
    if (!store || !sessionId) {
      setErr('Chọn kho và đợt kiểm kê.');
      return;
    }
    if (!viewer && !pin.trim()) {
      setErr('Nhập PIN quản trị.');
      return;
    }
    if (!maHang.trim()) {
      setErr('Nhập mã hàng.');
      return;
    }
    if (action === 'correctStock') {
      const n = Number(String(qty).replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) {
        setErr('Số tồn mới phải >= 0.');
        return;
      }
      if (note.trim().length < 5) {
        setErr('Ghi chú lý do tối thiểu 5 ký tự.');
        return;
      }
      const ok = confirm(
        `Sửa tồn phần mềm mã ${maHang.trim()}\n` +
          `Đợt #${sessionId}\n` +
          `${preview ? `Cũ: ${fmt(preview.qtyHeThong)} → ` : ''}Mới: ${fmt(n)}\n` +
          `Lý do: ${note.trim()}\n\n` +
          `Số này là nguồn cho MỌI báo cáo (xuất Excel, phân tích, cấn trừ, MISA từ DB).\nTiếp tục?`
      );
      if (!ok) return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          store,
          sessionId,
          pin: pin.trim(),
          user: userName,
          maHang: maHang.trim(),
          qty: action === 'correctStock' ? Number(String(qty).replace(',', '.')) : undefined,
          note: action === 'correctStock' ? note.trim() : undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setErr(json.error || 'Không thực hiện được');
        setPreview(null);
        return;
      }
      setPreview(json.stock as StockPreview);
      if (action === 'lookupStock') {
        setMsg('Đã tra tồn. Kiểm tra rồi nhập số đúng + lý do.');
        if (json.stock?.qtyHeThong != null && !qty) setQty(String(json.stock.qtyHeThong));
      } else {
        const c = json.correction || {};
        setMsg(
          `Đã sửa ${c.maHang || maHang}: ${fmt(Number(c.qtyBefore))} → ${fmt(Number(c.qtyAfter))} ` +
            `(đồng bộ ${c.countsSynced ?? 0} dòng đếm). Tải lại báo cáo trên Phân tích / Cấn trừ / MISA.`
        );
        setNote('');
        setAuditKey((k) => k + 1);
      }
    } catch (e) {
      console.error(e);
      setErr('Lỗi mạng.');
    } finally {
      setBusy(false);
    }
  };

  const onEditStock = (item: AuditItem) => {
    const after = item.after as Record<string, unknown> | null;
    const before = item.before as Record<string, unknown> | null;
    const ma = String(after?.maHang || before?.maHang || item.entityId || '');
    const currentQty = after?.qty != null ? String(after.qty) : '';
    setMaHang(ma);
    setQty(currentQty);
    setNote(`Sửa lại sau lần #${item.id}`);
    setMsg(`Đã nạp mã ${ma} từ nhật ký #${item.id}. Đổi số tồn + ghi chú rồi bấm «Cập nhật tồn phần mềm».`);
    setErr('');
    setPreview(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const onUndoStock = async (item: AuditItem) => {
    if (!admin || !store || !sessionId) return;
    const before = item.before as Record<string, unknown> | null;
    const after = item.after as Record<string, unknown> | null;
    const reason = prompt(
      `Hoàn tác sửa tồn #${item.id} (${item.entityId})\n` +
        `${fmt(Number(after?.qty))} → ${fmt(Number(before?.qty))} (về số trước khi sửa)\n\n` +
        `Nhập lý do hoàn tác (≥ 5 ký tự):`,
      `Hoàn tác lần sửa #${item.id}`
    );
    if (reason === null) return;
    if (reason.trim().length < 5) {
      alert('Lý do tối thiểu 5 ký tự.');
      return;
    }
    const ok = confirm(
      `Xác nhận hoàn tác?\n` +
        `Mã ${item.entityId}: ${fmt(Number(after?.qty))} → ${fmt(Number(before?.qty))}\n` +
        `Đồng bộ counts.sys_qty. Không đổi số đã đếm thực tế.\n` +
        `Nếu tồn hiện tại đã khác số sau lần sửa, hệ thống sẽ từ chối.`
    );
    if (!ok) return;

    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'undoCorrectStock',
          store,
          sessionId,
          pin: pin.trim(),
          user: userName,
          auditId: item.id,
          note: reason.trim(),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không hoàn tác được');
      const u = json.undo || {};
      setMsg(
        `Đã hoàn tác #${u.revertsAuditId || item.id}: ${u.maHang || item.entityId} ` +
          `${fmt(Number(u.qtyBefore))} → ${fmt(Number(u.qtyAfter))} (đồng bộ ${u.countsSynced ?? 0} dòng đếm).`
      );
      if (json.stock) setPreview(json.stock as StockPreview);
      setMaHang(String(u.maHang || item.entityId));
      setAuditKey((k) => k + 1);
    } catch (e: any) {
      setErr(e?.message || 'Lỗi hoàn tác');
      alert(e?.message || 'Lỗi hoàn tác');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="container py-4" style={{ maxWidth: 900 }}>
      <ToolNav current="/sua-ton" />
      <h1 className="h3 fw-bold text-primary mb-1">Sửa tồn phần mềm (1 mã)</h1>
      <p className="text-muted mb-3">
        Dùng khi phát hiện trước đó chuyển nhầm ĐVT làm tồn phần mềm tăng đột biến. Sửa{' '}
        <strong>một lần</strong> trên ảnh chụp tồn của đợt → mọi báo cáo (Excel, phân tích, cấn trừ, MISA từ DB) dùng số mới.
        Không thay số đã đếm thực tế. Lịch sử bên dưới cho phép <strong>sửa lại</strong> hoặc <strong>hoàn tác</strong>.
      </p>

      {!canOpen && (
        <div className="alert alert-warning">
          Đăng nhập tên <strong>Phuong</strong> (sửa) hoặc <strong>admin</strong> (chỉ xem) trên trang Kiểm kê.
        </div>
      )}
      {viewer && (
        <div className="alert alert-secondary">Tên admin: xem tồn từng mã, không ghi số mới.</div>
      )}

      <div className="card border-0 shadow-sm p-3 p-md-4 mb-3">
        <div className="row g-3">
          <div className="col-md-6">
            <label className="form-label fw-bold">Kho</label>
            <select
              className="form-select"
              value={store}
              onChange={(e) => {
                const v = e.target.value;
                setStore(v);
                if (v) localStorage.setItem('kiemke_store', v);
                setPreview(null);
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
          <div className="col-md-6">
            <label className="form-label fw-bold">Đợt</label>
            <select
              className="form-select"
              value={sessionId ?? ''}
              onChange={(e) => {
                setSessionId(e.target.value ? Number(e.target.value) : null);
                setPreview(null);
                setAuditKey((k) => k + 1);
              }}
              disabled={!sessions.length}
            >
              {!sessions.length && <option value="">Chưa có đợt</option>}
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.id} {s.name} ({s.status === 'open' ? 'đang mở' : 'đã chốt'})
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-6">
            <label className="form-label fw-bold">Mã hàng</label>
            <input
              className="form-control"
              value={maHang}
              onChange={(e) => {
                setMaHang(e.target.value);
                setPreview(null);
              }}
              placeholder="VD: SP001"
            />
          </div>
          <div className="col-md-6">
            <label className="form-label fw-bold">PIN quản trị</label>
            <input
              type="password"
              className="form-control"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              autoComplete="off"
            />
          </div>
        </div>

        <div className="mt-3 d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline-primary fw-bold" disabled={busy || !canOpen} onClick={() => call('lookupStock')}>
            Tra tồn hiện tại
          </button>
        </div>

        {preview && (
          <div className="mt-3 p-3 bg-light rounded-3 border">
            <div className="fw-bold">
              {preview.maHang} · {preview.ten || '(không tên)'}
            </div>
            <div className="small text-muted">
              ĐVT: {preview.dvt}
              {preview.maVach ? ` · MV: ${preview.maVach}` : ''} · Đợt: {preview.sessionStatus || '—'}
            </div>
            <div className="row g-2 mt-2 small">
              <div className="col-4">
                <div className="text-muted">Tồn phần mềm</div>
                <div className="fs-5 fw-bold text-danger">{fmt(preview.qtyHeThong)}</div>
              </div>
              <div className="col-4">
                <div className="text-muted">SL thực tế</div>
                <div className="fs-5 fw-bold">{fmt(preview.slThucTe)}</div>
              </div>
              <div className="col-4">
                <div className="text-muted">Chênh lệch</div>
                <div className="fs-5 fw-bold">{fmt(preview.chenhLech)}</div>
              </div>
            </div>
            <div className="small text-muted mt-1">{preview.soLanDem} lượt đếm trong DM</div>
          </div>
        )}

        <hr className="my-4" />

        <div className="row g-3">
          <div className="col-md-4">
            <label className="form-label fw-bold">Tồn phần mềm đúng</label>
            <input
              className="form-control"
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="Số theo ĐVT cơ sở"
            />
          </div>
          <div className="col-md-8">
            <label className="form-label fw-bold">Lý do (bắt buộc)</label>
            <input
              className="form-control"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Trước đó nhập nhầm thùng→cái, tồn phần mềm nhân 24"
            />
          </div>
        </div>

        <button
          type="button"
          className="btn btn-danger fw-bold mt-3"
          disabled={busy || !admin}
          onClick={() => call('correctStock')}
        >
          {busy ? 'Đang lưu…' : 'Cập nhật tồn phần mềm'}
        </button>

        {err && <div className="alert alert-danger mt-3 mb-0 py-2">{err}</div>}
        {msg && <div className="alert alert-success mt-3 mb-0 py-2">{msg}</div>}
      </div>

      <AuditTrailPanel
        store={store}
        pin={pin}
        userName={userName}
        sessionId={sessionId}
        entityType="stock"
        refreshKey={auditKey}
        title="Lịch sử điều chỉnh tồn phần mềm (sau kiểm kê)"
        stockControls
        onEditStock={onEditStock}
        onUndoStock={onUndoStock}
      />
    </main>
  );
}
