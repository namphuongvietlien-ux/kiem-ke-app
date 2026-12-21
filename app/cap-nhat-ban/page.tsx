'use client';

import React, { useEffect, useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import { canViewAllName, isFullAdminName, isViewerName } from '@/lib/adjust-auth';
import { STORE_LIST, canonicalStoreName, displayStoreName } from '@/lib/stores';
import {
  aggregateSalesLines,
  parseSalesLedgerFile,
  type SalesLedgerParse,
  type SalesReject,
} from '@/lib/sales-ledger';
import type { SalesPreviewLine } from '@/lib/sales-stock';

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

type PreviewState = {
  apply: SalesPreviewLine[];
  applyTotal: number;
  rejected: SalesReject[];
  unchanged: number;
  soldSku: number;
  warningNegative: number;
};

export default function CapNhatBanPage() {
  const [userName, setUserName] = useState('');
  const [store, setStore] = useState('');
  const [pin, setPin] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [throughDate, setThroughDate] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<SalesLedgerParse | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [lockedZones, setLockedZones] = useState<string[]>([]);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [lastRun, setLastRun] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const admin = isFullAdminName(userName);
  const viewer = isViewerName(userName);
  const canOpen = canViewAllName(userName);

  useEffect(() => {
    setUserName(localStorage.getItem('kiemke_username') || '');
    const saved = localStorage.getItem('kiemke_store') || '';
    if (saved) setStore(canonicalStoreName(saved) || saved);
  }, []);

  useEffect(() => {
    if (!store || !canOpen) return;
    let cancelled = false;
    (async () => {
      try {
        const q = new URLSearchParams({ store, user: userName });
        const res = await fetch(`/api/sales-stock?${q.toString()}`);
        const json = await res.json();
        if (cancelled || !json.success) return;
        setSessionOpen(json.session?.status === 'open');
        if (json.defaultFromDate) setFromDate((prev) => prev || json.defaultFromDate);
        setLockedZones(json.lockedZones || []);
        if (json.lastRun) {
          setLastRun(
            `Lần áp gần nhất: ${json.lastRun.from_date} → ${json.lastRun.through_date}` +
              ` · ${json.lastRun.sku_changed} mã · ${json.lastRun.file_name || ''}`
          );
        } else {
          setLastRun('Chưa áp sổ bán hàng cho đợt này.');
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, userName, canOpen]);

  const agg = useMemo(() => {
    if (!parsed || !fromDate || !throughDate) return null;
    return aggregateSalesLines(parsed.lines, fromDate, throughDate);
  }, [parsed, fromDate, throughDate]);

  const onFile = async (file: File | undefined) => {
    setErr('');
    setMsg('');
    setPreview(null);
    setParsed(null);
    setFileName(file?.name || '');
    if (!file) return;
    if (!store) {
      setErr('Chọn kho trước khi mở file.');
      return;
    }
    setBusy(true);
    try {
      const result = await parseSalesLedgerFile(await file.arrayBuffer(), store);
      setParsed(result);
      if (result.dateMax) setThroughDate(result.dateMax);
      setMsg(
        `Đã đọc ${result.storeRows} dòng của ${displayStoreName(store)}` +
          ` (bỏ ${result.otherStoreRows} dòng kho khác). Ngày trong file: ${result.dateMin || '—'} → ${result.dateMax || '—'}.`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không đọc được file');
    } finally {
      setBusy(false);
    }
  };

  const call = async (action: 'preview' | 'apply') => {
    setErr('');
    setMsg('');
    if (!canOpen) {
      setErr('Chỉ Phuong hoặc tên admin (chỉ xem) dùng được trang này.');
      return;
    }
    if (action === 'apply' && !admin) {
      setErr('Tên admin chỉ được xem, không áp bán hàng.');
      return;
    }
    if (!sessionOpen) {
      setErr('Kho chưa có đợt đang mở.');
      return;
    }
    if (!agg || !parsed) {
      setErr('Chọn file sổ bán hàng trước.');
      return;
    }
    if (!viewer && !pin.trim() && action === 'apply') {
      setErr('Nhập PIN quản trị.');
      return;
    }
    if (action === 'apply') {
      const ok = confirm(
        `Áp sổ bán hàng vào tồn sổ đợt đang mở?\n` +
          `${displayStoreName(store)}\n` +
          `Ngày ${fromDate} → ${throughDate}\n` +
          `Không xóa lượt đếm. Khu đã khóa giữ số đã kiểm và sys_qty lúc lưu.\n` +
          `Báo cáo dùng tồn sổ mới sau khi tải lại.`
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/sales-stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          store,
          user: userName,
          pin: pin.trim(),
          fromDate,
          throughDate,
          fileName,
          units: agg.bySkuUnit,
          parseRejected: parsed.rejected,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setErr(json.error || 'Không thực hiện được');
        return;
      }
      const p = json.preview as PreviewState;
      setPreview({
        apply: p.apply || [],
        applyTotal: p.applyTotal ?? (p.apply || []).length,
        rejected: p.rejected || [],
        unchanged: p.unchanged || 0,
        soldSku: p.soldSku || 0,
        warningNegative: p.warningNegative || 0,
      });
      setLockedZones(json.lockedZones || lockedZones);
      if (action === 'preview') {
        setMsg(
          `Xem trước: ${p.applyTotal ?? 0} mã đổi tồn sổ, ${p.unchanged ?? 0} mã không đổi, ` +
            `${(p.rejected || []).length} dòng/mã bị từ chối.`
        );
      } else if (json.unchanged) {
        setMsg('Tồn sổ đã khớp sổ bán hàng này. Không đổi số.');
      } else {
        setMsg(
          `Đã áp bán hàng: ${json.result?.skuChanged ?? 0} mã đổi tồn sổ. ` +
            `Tải lại báo cáo / quét mã để thấy tồn còn lại. Lượt đếm cũ không bị xóa.`
        );
      }
    } catch {
      setErr('Lỗi mạng.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="container py-3 py-md-4">
      <ToolNav current="/cap-nhat-ban" />
      <h1 className="h4 fw-bold text-primary mb-2">Cập nhật tồn sổ từ sổ bán hàng</h1>
      <p className="text-muted">
        Dùng khi kiểm kê nhiều ngày mà cửa hàng vẫn bán. Tồn sổ còn lại = tồn lúc mở đợt − SL bán ròng trong khoảng ngày đã chọn.
        Không xóa lịch sử đếm.
      </p>

      {!canOpen && (
        <div className="alert alert-warning">Đăng nhập tên Phuong trên trang Kiểm kê, chọn kho, rồi mở lại trang này.</div>
      )}
      {viewer && <div className="alert alert-secondary">Tên admin chỉ xem trước, không ghi tồn.</div>}

      <div className="card p-3 shadow-sm border-0 mb-3">
        <div className="row g-2">
          <div className="col-md-4">
            <label className="form-label fw-bold">Kho</label>
            <select
              className="form-select"
              value={store}
              onChange={(e) => {
                setStore(e.target.value);
                localStorage.setItem('kiemke_store', e.target.value);
                setParsed(null);
                setPreview(null);
              }}
            >
              <option value="">— Chọn kho —</option>
              {STORE_LIST.map((s) => (
                <option key={s.code} value={s.name}>
                  {displayStoreName(s.name)}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label fw-bold">Từ ngày bán</label>
            <input className="form-control" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div className="col-md-4">
            <label className="form-label fw-bold">Đến ngày bán</label>
            <input className="form-control" type="date" value={throughDate} onChange={(e) => setThroughDate(e.target.value)} />
          </div>
          <div className="col-md-8">
            <label className="form-label fw-bold">File «Sổ chi tiết bán hàng»</label>
            <input
              className="form-control"
              type="file"
              accept=".xlsx,.xls"
              disabled={!canOpen || busy}
              onChange={(e) => onFile(e.target.files?.[0])}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label fw-bold">PIN</label>
            <input
              className="form-control"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              disabled={viewer}
            />
          </div>
        </div>
        <div className="small text-muted mt-2">
          Mặc định từ ngày = ngày lấy tồn lúc mở đợt. Mỗi lần nộp file cộng dồn từ ngày mở đợt đến ngày đã bán xong, không chỉ nộp doanh số một ngày.
        </div>
        {lastRun && <div className="small mt-1">{lastRun}</div>}
        {lockedZones.length > 0 && (
          <div className="small text-success mt-1">
            Khu đã khóa (không sửa lượt đếm khi áp bán): {lockedZones.join(', ')}
          </div>
        )}
      </div>

      {parsed && agg && (
        <div className="alert alert-light border">
          File {fileName}: {parsed.storeRows} dòng kho này. Trong khoảng ngày: {agg.included.length} dòng
          (bỏ {agg.skippedBefore} dòng trước ngày bắt đầu, {agg.skippedAfter} dòng sau ngày kết thúc).
          {parsed.period ? ` ${parsed.period}` : ''}
        </div>
      )}

      <div className="d-flex flex-wrap gap-2 mb-3">
        <button className="btn btn-outline-primary fw-bold" disabled={busy || !parsed} onClick={() => call('preview')}>
          Xem trước tồn trước / sau
        </button>
        <button className="btn btn-primary fw-bold" disabled={busy || !parsed || !admin} onClick={() => call('apply')}>
          Áp vào tồn sổ đợt đang mở
        </button>
      </div>

      {err && <div className="alert alert-danger">{err}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      {preview && (
        <>
          <h2 className="h6 fw-bold">Tồn sổ trước → sau ({preview.applyTotal} mã đổi)</h2>
          <div className="table-responsive mb-3">
            <table className="table table-sm table-bordered bg-white">
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Tên</th>
                  <th>ĐVT</th>
                  <th className="text-end">Tồn trước</th>
                  <th className="text-end">SL bán ròng</th>
                  <th className="text-end">Tồn sau</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {preview.apply.map((r) => (
                  <tr key={r.maHang}>
                    <td>{r.maHang}</td>
                    <td>{r.tenHang}</td>
                    <td>{r.dvt}</td>
                    <td className="text-end">{fmt(r.qtyBefore)}</td>
                    <td className="text-end">{fmt(r.qtySold)}</td>
                    <td className="text-end fw-bold">{fmt(r.qtyAfter)}</td>
                    <td className="small">{r.warning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.applyTotal > preview.apply.length && (
            <div className="small text-muted mb-3">Chỉ hiện {preview.apply.length} mã lệch nhiều nhất trên bảng; máy chủ áp đủ {preview.applyTotal} mã.</div>
          )}

          <h2 className="h6 fw-bold">Dòng / mã không áp được ({preview.rejected.length})</h2>
          {preview.rejected.length === 0 ? (
            <div className="text-muted mb-3">Không có dòng bị từ chối.</div>
          ) : (
            <div className="table-responsive mb-3">
              <table className="table table-sm table-bordered bg-white">
                <thead>
                  <tr>
                    <th>Dòng</th>
                    <th>Mã</th>
                    <th>Đơn</th>
                    <th>Lý do</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rejected.slice(0, 200).map((r, i) => (
                    <tr key={`${r.row}-${r.maHang}-${i}`}>
                      <td>{r.row || '—'}</td>
                      <td>{r.maHang || '—'}</td>
                      <td>{r.orderCode || '—'}</td>
                      <td>{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </main>
  );
}
