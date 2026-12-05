'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import Link from 'next/link';
import {
  AdjustRow,
  MISA_MAX_SKU_PER_FILE,
  buildMisaWorkbook,
  chunkRows,
  misaFileName,
  parseDiffWorkbook,
} from '@/lib/misa-kiem-ke';

type SearchHit = {
  maHang: string;
  maVach: string;
  ten: string;
  dvt: string;
  catalogKind?: string;
};

export default function MisaAdjustPage() {
  const [userName, setUserName] = useState('');
  const [storeLabel, setStoreLabel] = useState('KiemKe');
  const [rows, setRows] = useState<AdjustRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const [editId, setEditId] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeq = useRef(0);

  const isAdmin = userName.trim().toLowerCase() === 'phuong';

  useEffect(() => {
    const saved = localStorage.getItem('kiemke_username') || '';
    setUserName(saved);
  }, []);

  const visible = useMemo(() => {
    const t = filter.trim().toLowerCase();
    if (!t) return rows;
    return rows.filter(
      (r) =>
        r.maHang.toLowerCase().includes(t) ||
        r.originalMaHang.toLowerCase().includes(t) ||
        r.tenHang.toLowerCase().includes(t) ||
        r.userName.toLowerCase().includes(t)
    );
  }, [rows, filter]);

  const included = useMemo(() => rows.filter((r) => !r.excluded), [rows]);
  const parts = useMemo(() => chunkRows(included, MISA_MAX_SKU_PER_FILE), [included]);

  const onPickFile = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setMsg('');
    try {
      const buf = await file.arrayBuffer();
      const { rows: parsed, warnings: w } = parseDiffWorkbook(buf);
      setRows(parsed);
      setWarnings(w);
      setMsg(`Đã nạp ${parsed.length} mã từ ${file.name}`);
      const base = file.name.replace(/\.xlsx?$/i, '');
      if (base) setStoreLabel(base.slice(0, 40));
    } catch (e) {
      console.error(e);
      alert('Không đọc được file. Hãy chọn file báo cáo kiểm kê (.xlsx).');
    }
    setBusy(false);
  };

  const updateRow = (id: string, patch: Partial<AdjustRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const openReplace = (row: AdjustRow) => {
    setEditId(row.id);
    setSearchQ(row.maHang);
    setSearchHits([]);
  };

  const runSearch = (q: string) => {
    setSearchQ(q);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (q.trim().length < 2) {
      setSearchHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const seq = ++searchSeq.current;
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}`);
        const json = await res.json();
        if (seq !== searchSeq.current) return;
        setSearchHits(Array.isArray(json.data) ? json.data : []);
      } catch {
        if (seq === searchSeq.current) setSearchHits([]);
      }
      if (seq === searchSeq.current) setSearching(false);
    }, 200);
  };

  const applyProduct = (hit: SearchHit) => {
    if (!editId) return;
    updateRow(editId, {
      maHang: hit.maHang,
      maVach: hit.maVach || '',
      tenHang: hit.ten || '',
      dvt: hit.dvt || '-',
      // giữ nguyên slThucTe, userName, location, slHeThong
    });
    setEditId(null);
    setSearchHits([]);
    setSearchQ('');
  };

  const exportMisa = async () => {
    if (!included.length) {
      alert('Không có dòng nào để xuất (đã bỏ hết hoặc chưa nạp file).');
      return;
    }
    const invalid = included.filter((r) => !r.maHang.trim() || !r.dvt.trim() || !Number.isFinite(r.slThucTe));
    if (invalid.length) {
      alert(`Có ${invalid.length} dòng thiếu Mã hàng / ĐVT / Số lượng. Hãy sửa trước khi xuất.`);
      return;
    }

    setBusy(true);
    try {
      const chunks = chunkRows(included, MISA_MAX_SKU_PER_FILE);
      for (let i = 0; i < chunks.length; i++) {
        const wb = buildMisaWorkbook(chunks[i], {
          title: `DANH MỤC HÀNG HÓA KIỂM KÊ 1 PHẦN (${i + 1}/${chunks.length})`,
        });
        const name = misaFileName(storeLabel, i + 1, chunks.length);
        XLSX.writeFile(wb, name);
        // Cho trình duyệt kịp tải từng file
        if (i < chunks.length - 1) await new Promise((r) => setTimeout(r, 400));
      }
      setMsg(`Đã xuất ${chunks.length} file MISA (≤ ${MISA_MAX_SKU_PER_FILE} SKU/file), tổng ${included.length} mã.`);
    } catch (e) {
      console.error(e);
      alert('Lỗi khi xuất file MISA.');
    }
    setBusy(false);
  };

  if (!isAdmin) {
    return (
      <div className="container py-4" style={{ maxWidth: 720 }}>
        <div className="card p-4 shadow border-0 rounded-4">
          <h4 className="fw-bold text-primary mb-3">Xử lý lệch kho → MISA</h4>
          <p className="text-muted">Trang này chỉ dành cho tài khoản quản trị (đăng nhập tên <strong>Phuong</strong> ở trang kiểm kê).</p>
          <label className="form-label fw-bold">Tên đăng nhập</label>
          <input
            className="form-control form-control-lg mb-3"
            value={userName}
            onChange={(e) => {
              setUserName(e.target.value);
              localStorage.setItem('kiemke_username', e.target.value);
            }}
            placeholder="Phuong"
          />
          <Link href="/" className="btn btn-outline-secondary">
            ← Về trang kiểm kê
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container-fluid bg-light min-vh-100 py-3 px-2 px-md-3">
      <div className="container-xl">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div>
            <h4 className="fw-bold text-primary mb-0">Xử lý lệch kho → xuất MISA</h4>
            <div className="small text-muted">
              Thay mã / sửa SL (giữ người đếm, vị trí…) rồi xuất file nhập khẩu kiểm kê 1 phần (≤ {MISA_MAX_SKU_PER_FILE} SKU/file).
            </div>
          </div>
          <div className="d-flex gap-2">
            <Link href="/" className="btn btn-outline-secondary btn-sm fw-bold">
              ← Kiểm kê
            </Link>
          </div>
        </div>

        <div className="card p-3 p-md-4 shadow border-0 rounded-4 mb-3">
          <div className="row g-3 align-items-end">
            <div className="col-md-5">
              <label className="form-label fw-bold">1. Nạp file báo cáo / sheet lệch (.xlsx)</label>
              <input
                type="file"
                accept=".xlsx,.xls"
                className="form-control"
                disabled={busy}
                onChange={(e) => onPickFile(e.target.files?.[0] || null)}
              />
            </div>
            <div className="col-md-3">
              <label className="form-label fw-bold">Nhãn file xuất</label>
              <input
                className="form-control"
                value={storeLabel}
                onChange={(e) => setStoreLabel(e.target.value)}
                placeholder="Q7"
              />
            </div>
            <div className="col-md-4">
              <label className="form-label fw-bold">Lọc bảng</label>
              <input
                className="form-control"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Mã / tên / người đếm…"
              />
            </div>
          </div>
          {warnings.length > 0 && (
            <ul className="small text-muted mt-3 mb-0">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {msg && <div className="alert alert-success py-2 mt-3 mb-0 fw-bold">{msg}</div>}
        </div>

        <div className="card shadow border-0 rounded-4 mb-3 overflow-hidden">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 p-3 border-bottom bg-white">
            <div className="fw-bold">
              Đang có <span className="text-primary">{included.length}</span> mã xuất
              {rows.length !== included.length ? (
                <span className="text-muted fw-normal"> (đã ẩn {rows.length - included.length})</span>
              ) : null}
              {' · '}
              <span className="text-success">{parts.length}</span> file MISA
            </div>
            <button className="btn btn-success fw-bold" disabled={busy || !included.length} onClick={exportMisa}>
              {busy ? '⏳ Đang xuất…' : `📥 Xuất file MISA (${parts.length} file)`}
            </button>
          </div>

          <div className="table-responsive" style={{ maxHeight: '70vh' }}>
            <table className="table table-sm table-hover align-middle mb-0">
              <thead className="table-light sticky-top">
                <tr>
                  <th style={{ width: 40 }}>#</th>
                  <th>Mã hàng</th>
                  <th>Tên</th>
                  <th>ĐVT</th>
                  <th className="text-end">Hệ thống</th>
                  <th className="text-end">Thực tế</th>
                  <th className="text-end">Chênh</th>
                  <th>Người đếm</th>
                  <th>Vị trí</th>
                  <th style={{ width: 160 }}></th>
                </tr>
              </thead>
              <tbody>
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="text-center text-muted py-5">
                      Chưa có dữ liệu — hãy nạp file báo cáo kiểm kê (sheet ChenhLech / ChiTietLuotDem…).
                    </td>
                  </tr>
                ) : (
                  visible.map((r, idx) => {
                    const chenh = r.slThucTe - r.slHeThong;
                    const replaced = r.maHang !== r.originalMaHang;
                    return (
                      <tr key={r.id} className={r.excluded ? 'table-secondary opacity-50' : ''}>
                        <td className="text-muted small">{idx + 1}</td>
                        <td>
                          <div className="fw-bold text-primary">{r.maHang || '—'}</div>
                          {replaced && (
                            <div className="small text-muted">
                              gốc: <code>{r.originalMaHang}</code>
                            </div>
                          )}
                        </td>
                        <td style={{ maxWidth: 220 }}>
                          <div className="text-truncate" title={r.tenHang}>
                            {r.tenHang || '—'}
                          </div>
                        </td>
                        <td>{r.dvt}</td>
                        <td className="text-end">{r.slHeThong}</td>
                        <td className="text-end" style={{ minWidth: 100 }}>
                          <input
                            type="number"
                            className="form-control form-control-sm text-end fw-bold"
                            value={Number.isFinite(r.slThucTe) ? r.slThucTe : ''}
                            disabled={r.excluded}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              updateRow(r.id, { slThucTe: Number.isFinite(v) ? v : 0 });
                            }}
                          />
                        </td>
                        <td className={`text-end fw-bold ${chenh > 0 ? 'text-success' : chenh < 0 ? 'text-danger' : ''}`}>
                          {Number.isFinite(chenh) ? chenh : '—'}
                        </td>
                        <td className="small">{r.userName || '—'}</td>
                        <td className="small">{r.location || '—'}</td>
                        <td>
                          <div className="d-flex flex-column gap-1">
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm fw-bold"
                              disabled={r.excluded}
                              onClick={() => openReplace(r)}
                            >
                              Đổi mã
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm fw-bold ${r.excluded ? 'btn-outline-success' : 'btn-outline-secondary'}`}
                              onClick={() => updateRow(r.id, { excluded: !r.excluded })}
                            >
                              {r.excluded ? 'Khôi phục' : 'Bỏ khỏi xuất'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="small text-muted mb-4">
          Mẫu xuất theo file <code>nhap_khau_phieu_kiem_ke_kho</code>: có mã hàng thì để trống mã vạch; bắt buộc ĐVT + số lượng tồn thực tế.
          Mỗi file tối đa {MISA_MAX_SKU_PER_FILE} SKU.
        </div>
      </div>

      {/* Modal đổi mã — tìm như lúc quét/tìm kiểm kê */}
      {editId && (
        <div
          className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-end align-items-md-center justify-content-center p-2"
          style={{ background: 'rgba(0,0,0,.45)', zIndex: 2000 }}
          onClick={() => setEditId(null)}
        >
          <div
            className="card shadow border-0 rounded-4 w-100 p-3 p-md-4"
            style={{ maxWidth: 560, maxHeight: '90vh', overflow: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h5 className="fw-bold text-primary mb-2">Chọn mã thay thế</h5>
            <p className="small text-muted mb-3">
              Số lượng thực tế, người đếm, vị trí được giữ nguyên. Chỉ đổi mã / tên / ĐVT theo danh mục.
            </p>
            <input
              className="form-control form-control-lg mb-2"
              autoFocus
              placeholder="Gõ mã hàng, mã vạch hoặc tên…"
              value={searchQ}
              onChange={(e) => runSearch(e.target.value)}
            />
            {searching && <div className="small text-muted mb-2">Đang tìm…</div>}
            <ul className="list-group mb-3">
              {searchHits.map((h) => (
                <li
                  key={h.maHang}
                  className="list-group-item list-group-item-action py-3"
                  style={{ cursor: 'pointer' }}
                  onClick={() => applyProduct(h)}
                >
                  <strong className="text-primary">{h.ten}</strong>
                  {h.catalogKind === 'out' && (
                    <span className="badge bg-warning text-dark ms-2">Ngoài DM</span>
                  )}
                  <br />
                  <small className="text-muted">
                    {h.maHang} · ĐVT {h.dvt || '-'}
                    {h.maVach ? ` · MV ${h.maVach}` : ''}
                  </small>
                </li>
              ))}
              {!searching && searchQ.trim().length >= 2 && searchHits.length === 0 && (
                <li className="list-group-item text-muted">Không tìm thấy trong danh mục.</li>
              )}
            </ul>
            <div className="d-flex gap-2">
              <button className="btn btn-outline-secondary flex-grow-1 fw-bold" onClick={() => setEditId(null)}>
                Hủy
              </button>
              <button
                className="btn btn-primary flex-grow-1 fw-bold"
                onClick={() => {
                  if (!searchQ.trim()) return;
                  updateRow(editId, { maHang: searchQ.trim() });
                  setEditId(null);
                }}
              >
                Giữ mã đã gõ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
