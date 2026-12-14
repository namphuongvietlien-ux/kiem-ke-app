'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  buildBienBanLinesForLocation,
  buildBienBanLocationWorkbook,
  printBienBanLocation,
  type BienBanLine,
} from '@/lib/bien-ban';
import { downloadWorkbook } from '@/lib/browser-export';
import type { ExportCountRow, ExportSessionInfo } from '@/lib/export-report';
import { downloadZoneSlipExcel, printZoneSlip } from '@/lib/zone-slip';

type Zone = {
  location: string;
  locationLabel: string;
  locked: boolean;
  lockedAt: string | null;
  lockedBy: string | null;
  countRows: number;
  itemCount: number;
  totalQty: number;
  lastCountedAt: string | null;
};

type Props = {
  store: string;
  storeLabel: string;
  sessionId: number | null;
  /** Hiển thị nút in/xuất phiếu (mọi tài khoản được xem). */
  canExportSlip?: boolean;
  /** Khóa/mở khóa khu — chỉ Phuong; vẫn cần PIN. */
  canEdit?: boolean;
  userName: string;
  /** gợi ý vị trí từ localStorage / đang chọn */
  suggestedLocations?: string[];
};

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';

export default function ZonePanel({
  store,
  storeLabel,
  sessionId,
  canExportSlip = true,
  canEdit = false,
  userName,
  suggestedLocations = [],
}: Props) {
  const [zones, setZones] = useState<Zone[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lockLocation, setLockLocation] = useState('');

  const load = useCallback(async () => {
    if (!store) return;
    setLoading(true);
    try {
      const qs = sessionId ? `&sessionId=${sessionId}` : '';
      const res = await fetch(`/api/zones?store=${encodeURIComponent(store)}${qs}`);
      const result = await res.json();
      if (result.success) setZones(result.zones || []);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, [store, sessionId]);

  useEffect(() => {
    load();
  }, [load]);

  const askPin = () => {
    const pin = prompt('Nhập mã PIN quản trị:');
    return pin || null;
  };

  const runLock = async (location: string, action: 'lock' | 'unlock') => {
    if (!canEdit || busy) return;
    const pin = askPin();
    if (!pin) return;
    const label = location.trim() ? location : '(Không có vị trí)';
    if (action === 'lock') {
      if (!confirm(`Khóa khu "${label}"?\nSau khi khóa sẽ không thêm/sửa/xóa số đếm trong khu này cho đến khi mở khóa.`)) return;
    } else if (!confirm(`Mở khóa khu "${label}"?`)) return;

    setBusy(true);
    try {
      const res = await fetch('/api/zones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, store, location, pin, user: userName }),
      });
      const result = await res.json();
      if (!result.success) alert('❌ ' + (result.error || 'Không thực hiện được'));
      else await load();
    } catch {
      alert('❌ Lỗi mạng');
    }
    setBusy(false);
  };

  const fetchSlip = async (location: string) => {
    const qs = new URLSearchParams({
      store,
      location,
      user: userName,
      ...(sessionId ? { sessionId: String(sessionId) } : {}),
    });
    const res = await fetch(`/api/zones/slip?${qs.toString()}`);
    return res.json();
  };

  /** Xem / in / Excel phiếu recheck theo vị trí — không cần PIN. */
  const exportSlip = async (location: string, mode: 'print' | 'excel') => {
    if (!canExportSlip || busy) return;
    setBusy(true);
    try {
      const result = await fetchSlip(location);
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không tải được phiếu'));
        setBusy(false);
        return;
      }
      const meta = {
        storeLabel: result.meta.storeLabel || storeLabel,
        session: result.meta.session,
        locationLabel: result.meta.locationLabel,
        locked: result.meta.locked,
        lockedAt: result.meta.lockedAt,
        lockedBy: result.meta.lockedBy,
        itemCount: result.meta.itemCount,
        totalQty: result.meta.totalQty,
        printedAt: result.meta.printedAt,
      };
      if (mode === 'print') printZoneSlip(meta, result.rows || []);
      else downloadZoneSlipExcel(meta, result.rows || []);
    } catch {
      alert('❌ Lỗi mạng khi lấy phiếu');
    }
    setBusy(false);
  };

  /** Biên bản kiểm kê theo vị trí — in A4 hoặc Excel, chữ ký 2 bên. */
  const exportBienBan = async (location: string, mode: 'print' | 'excel') => {
    if (!canExportSlip || busy) return;
    setBusy(true);
    try {
      const result = await fetchSlip(location);
      if (!result.success) {
        alert('❌ ' + (result.error || 'Không tải được biên bản'));
        setBusy(false);
        return;
      }

      const rows = (result.rows || []) as Array<{
        maHang: string;
        tenHang: string;
        dvt: string;
        slThucTe: number;
        slHeThong?: number;
        soLanDem: number;
        nguoiDem: string;
        thoiGianKiem?: string;
        isOutside: boolean;
      }>;

      const countsAtLocation: ExportCountRow[] = ((result.counts || []) as ExportCountRow[]).map((c) => ({
        ...c,
        tenHang: c.tenHang || rows.find((r) => r.maHang === c.maHang)?.tenHang || '',
        dvt: c.dvt || rows.find((r) => r.maHang === c.maHang)?.dvt || '',
      }));

      let lines: BienBanLine[];
      if (countsAtLocation.length) {
        lines = buildBienBanLinesForLocation(countsAtLocation);
      } else {
        lines = rows.map((r, i) => ({
          stt: i + 1,
          maHang: r.maHang,
          tenHang: r.tenHang,
          dvt: r.dvt,
          tonSo: Number(r.slHeThong) || 0,
          thucTe: r.slThucTe,
          chenhLech: r.slThucTe - (Number(r.slHeThong) || 0),
          trangThai: '',
          nguoiKiem: r.nguoiDem || '',
          viTriKiem: result.meta.locationLabel,
          thoiGianKiem: r.thoiGianKiem || '',
          soLanDem: r.soLanDem,
          ghiChu: '',
          ngoaiDanhMuc: Boolean(r.isOutside),
        }));
      }

      const meta = {
        storeLabel: result.meta.storeLabel || storeLabel,
        location: result.meta.location ?? location,
        locationLabel: result.meta.locationLabel,
        session: (result.meta.session || null) as ExportSessionInfo | null,
        locked: Boolean(result.meta.locked),
        lockedAt: result.meta.lockedAt ?? null,
        lockedBy: result.meta.lockedBy ?? null,
        printedAt: result.meta.printedAt
          ? new Date(result.meta.printedAt).toLocaleString('vi-VN', {
              timeZone: 'Asia/Ho_Chi_Minh',
              hour12: false,
            })
          : undefined,
      };

      if (mode === 'print') {
        printBienBanLocation({ meta, lines, countsAtLocation });
      } else {
        const { workbook, fileName } = buildBienBanLocationWorkbook({ meta, lines, countsAtLocation });
        downloadWorkbook(workbook, fileName);
      }
    } catch {
      alert('❌ Lỗi mạng khi lấy biên bản');
    }
    setBusy(false);
  };

  const known = new Set(zones.map((z) => z.location));
  const extraSuggestions = suggestedLocations.filter((s) => s.trim() && !known.has(s.trim()));

  return (
    <div className="card p-4 shadow border-0 rounded-4 bg-white mb-4">
      <div className="d-flex justify-content-between align-items-center mb-3 gap-2 flex-wrap">
        <h5 className="text-primary fw-bold mb-0">📍 Khu / vị trí kiểm kê</h5>
        <button className="btn btn-outline-secondary btn-sm fw-bold" onClick={load} disabled={loading || busy}>
          {loading ? '⏳' : '↻ Làm mới'}
        </button>
      </div>
      <div className="small text-muted mb-3">
        Mọi tài khoản đều xem được từng vị trí (không cần PIN). In biên bản A4 nhanh theo vị trí để ký; biên bản chính
        thức theo mẫu K9 (có giải trình) tại{' '}
        <a href="/bien-ban" className="fw-bold">
          /bien-ban
        </a>
        .
        {canEdit ? (
          <>
            {' '}
            Kiểm xong một khu thì <strong>khóa khu</strong> (cần PIN). Phiếu recheck để đối chiếu tay; lệch thì mở khóa rồi sửa.
          </>
        ) : (
          <> Phiếu recheck để đối chiếu; khóa/mở khóa khu chỉ dành cho Phuong.</>
        )}
      </div>

      {loading && zones.length === 0 ? (
        <div className="text-muted text-center py-2">⏳ Đang tải khu...</div>
      ) : zones.length === 0 ? (
        <div className="text-muted small">Chưa có lượt đếm theo vị trí. Khi lưu hàng, hãy chọn/ghi vị trí (vd: Kho thuốc, Sảnh).</div>
      ) : (
        <div className="list-group list-group-flush" style={{ maxHeight: 320, overflowY: 'auto' }}>
          {zones.map((z) => (
            <div key={z.location || '__empty'} className="list-group-item px-0 py-3">
              <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                <div>
                  <div className="fw-bold">
                    {z.locationLabel}{' '}
                    {z.locked ? (
                      <span className="badge bg-danger">Đã khóa</span>
                    ) : (
                      <span className="badge bg-secondary">Đang mở</span>
                    )}
                  </div>
                  <div className="small text-muted">
                    {z.itemCount} mã · {z.countRows} dòng · tổng SL {z.totalQty}
                    {z.lastCountedAt ? ` · cuối ${fmt(z.lastCountedAt)}` : ''}
                  </div>
                  {z.locked && (
                    <div className="small text-danger">
                      Khóa lúc {fmt(z.lockedAt)}
                      {z.lockedBy ? ` · ${z.lockedBy}` : ''}
                    </div>
                  )}
                </div>
                {canExportSlip && (
                  <div className="d-flex flex-column gap-1">
                    <div className="d-flex gap-1 flex-wrap">
                      <button
                        className="btn btn-dark btn-sm fw-bold"
                        disabled={busy || z.countRows === 0}
                        onClick={() => exportBienBan(z.location, 'print')}
                        title="Biên bản kiểm kê khổ A4 — chữ ký 2 bên"
                      >
                        🖨️ In biên bản A4
                      </button>
                      <button
                        className="btn btn-outline-dark btn-sm fw-bold"
                        disabled={busy || z.countRows === 0}
                        onClick={() => exportBienBan(z.location, 'excel')}
                      >
                        📄 Excel biên bản
                      </button>
                    </div>
                    <div className="d-flex gap-1 flex-wrap">
                      <button className="btn btn-outline-primary btn-sm fw-bold" disabled={busy} onClick={() => exportSlip(z.location, 'print')}>
                        🖨️ Phiếu recheck
                      </button>
                      <button className="btn btn-outline-success btn-sm fw-bold" disabled={busy} onClick={() => exportSlip(z.location, 'excel')}>
                        📥 Excel recheck
                      </button>
                    </div>
                    {canEdit &&
                      (z.locked ? (
                        <button className="btn btn-warning btn-sm fw-bold" disabled={busy} onClick={() => runLock(z.location, 'unlock')}>
                          🔓 Mở khóa khu
                        </button>
                      ) : (
                        <button className="btn btn-danger btn-sm fw-bold" disabled={busy || z.countRows === 0} onClick={() => runLock(z.location, 'lock')}>
                          🔒 Khóa khu
                        </button>
                      ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {canEdit && (
        <div className="mt-3 pt-3 border-top">
          <div className="fw-bold small mb-2">Khóa thêm khu (theo tên vị trí đang dùng) — cần PIN</div>
          <div className="d-flex gap-2">
            <input
              className="form-control form-control-sm"
              list="zone-lock-suggestions"
              placeholder="VD: Kho thuốc"
              value={lockLocation}
              onChange={(e) => setLockLocation(e.target.value)}
              disabled={busy}
            />
            <datalist id="zone-lock-suggestions">
              {zones.map((z) => (
                <option key={`z-${z.location}`} value={z.location} />
              ))}
              {extraSuggestions.map((s) => (
                <option key={`s-${s}`} value={s} />
              ))}
            </datalist>
            <button
              className="btn btn-danger btn-sm fw-bold text-nowrap"
              disabled={busy || !lockLocation.trim()}
              onClick={() => runLock(lockLocation.trim(), 'lock')}
            >
              🔒 Khóa
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
