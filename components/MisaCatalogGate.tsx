'use client';

import React, { useRef } from 'react';
import * as XLSX from 'xlsx';
import type { AdjustRow } from '@/lib/misa-kiem-ke';
import {
  buildMissingMisaCatalogWorkbook,
  missingCatalogFileName,
  parseMisaCatalogAllowFile,
  type MisaCatalogParse,
} from '@/lib/misa-catalog-gate';

type Props = {
  rows: AdjustRow[];
  missing: AdjustRow[];
  inCatalogCount: number;
  catalog: MisaCatalogParse | null;
  catalogError: string;
  busy: boolean;
  readOnly?: boolean;
  storeLabel: string;
  stepLabel?: string;
  /**
   * `exclude` (mặc định): mã ngoài DM không vào file xuất.
   * `separate`: trang điều chuyển — mã trong DM → lệnh MISA; mã ngoài DM → file riêng (tạo hàng trước).
   */
  missingPolicy?: 'exclude' | 'separate';
  onCatalog: (parsed: MisaCatalogParse | null, fileName: string, error: string) => void;
};

export default function MisaCatalogGate({
  rows,
  missing,
  inCatalogCount,
  catalog,
  catalogError,
  busy,
  readOnly,
  storeLabel,
  stepLabel = '3) Danh mục MISA (bắt buộc trước khi xuất)',
  missingPolicy = 'exclude',
  onCatalog,
}: Props) {
  const separate = missingPolicy === 'separate';
  const inputRef = useRef<HTMLInputElement>(null);

  const onPick = async (file: File | null) => {
    if (!file) return;
    if (!rows.length) {
      alert('Hãy nạp lệch kiểm kê trước, rồi upload danh mục MISA.');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseMisaCatalogAllowFile(buf, file.name);
      onCatalog(parsed, file.name, '');
    } catch (e: any) {
      onCatalog(null, '', e?.message || 'Không đọc được file danh mục MISA.');
      alert(e?.message || 'Không đọc được file danh mục MISA.');
    }
  };

  const downloadMissing = () => {
    if (!missing.length) return;
    const wb = buildMissingMisaCatalogWorkbook(missing);
    XLSX.writeFile(wb, missingCatalogFileName(storeLabel));
  };

  return (
    <>
      <hr className="my-3" />
      <div className="fw-bold mb-2">{stepLabel}</div>
      <p className="small text-muted mb-2">
        Upload file <strong>Nhập khẩu cập nhật thông tin hàng hóa</strong> xuất từ MISA.{' '}
        {separate ? (
          <>
            Xuất tách 2 nhóm: mã <strong>trong DM</strong> → file lệnh điều chuyển (import MISA); mã{' '}
            <strong>ngoài DM</strong> → file riêng để tạo hàng trước. Mỗi nhóm ≤ 200 SKU/file.
          </>
        ) : (
          <>
            Chỉ mã có trong file này mới được đưa vào file xuất kiểm kê / lệnh điều chuyển. Mã thiếu → tải danh sách để
            tạo hàng trên MISA trước.
          </>
        )}
      </p>
      <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
        <label className={`btn fw-bold mb-0 ${catalog ? 'btn-success' : 'btn-danger'}`}>
          {catalog ? 'Đã gắn danh mục MISA — chọn lại' : 'Upload danh mục MISA *'}
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls"
            className="d-none"
            disabled={busy || readOnly || !rows.length}
            onChange={(e) => onPick(e.target.files?.[0] || null)}
          />
        </label>
        {catalog && (
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm fw-bold"
            disabled={busy}
            onClick={() => {
              onCatalog(null, '', '');
              if (inputRef.current) inputRef.current.value = '';
            }}
          >
            Bỏ danh mục
          </button>
        )}
        {!rows.length && <span className="small text-muted">Nạp lệch trước.</span>}
      </div>
      {catalog && (
        <div className="small text-success fw-bold">
          ✅ {catalog.fileLabel} · {catalog.allowSet.size} mã được phép xuất · {catalog.productCount} dòng có tên
          {catalog.altRowCount ? ` · ${catalog.altRowCount} dòng ĐVT phụ` : ''}
        </div>
      )}
      {catalogError && <div className="small text-danger fw-bold mt-1">❌ {catalogError}</div>}

      {!catalog && rows.length > 0 && (
        <div className="alert alert-warning py-2 mt-2 mb-0 small fw-bold">
          Chưa gắn danh mục MISA — xuất sẽ bị chặn (chỉ xuất mã có trong file cập nhật thông tin hàng hóa).
        </div>
      )}

      {catalog && missing.length > 0 && (
        <div className="alert alert-danger py-2 mt-3 mb-0">
          <div className="fw-bold mb-1">
            {missing.length} mã lệch / điều chỉnh <u>không có</u> trong danh mục MISA
            {separate
              ? ' — xuất file riêng (tạo hàng trước), không vào lệnh import.'
              : ' — không xuất các mã này.'}
            {inCatalogCount > 0
              ? ` Có ${inCatalogCount} mã trong DM cho lệnh import.`
              : separate
                ? ' Hiện chưa có mã trong DM cho lệnh import.'
                : ' Không còn mã nào để xuất.'}
          </div>
          <p className="small mb-2">
            {separate
              ? 'Khi bấm xuất từng chiều (Q7→CN / CN→Q7): nhận file lệnh trong DM + file ngoài DM theo chiều đó. Hoặc tải toàn bộ mã thiếu ngay bên dưới.'
              : 'Bước tiếp theo: tải danh sách mã thiếu → tạo hàng trên MISA bằng mẫu «Nhập khẩu cập nhật thông tin hàng hóa» → upload lại danh mục đầy đủ → xuất lại.'}
          </p>
          <button type="button" className="btn btn-sm btn-light fw-bold border" onClick={downloadMissing}>
            📥 Tải danh sách mã thiếu (mẫu tạo hàng MISA)
          </button>
          <div className="table-responsive mt-2" style={{ maxHeight: 180 }}>
            <table className="table table-sm table-bordered bg-white mb-0">
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Tên</th>
                  <th>ĐVT</th>
                </tr>
              </thead>
              <tbody>
                {missing.slice(0, 80).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <code>{r.maHang || '—'}</code>
                    </td>
                    <td className="small">{r.tenHang || '—'}</td>
                    <td>{r.dvt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {missing.length > 80 && (
              <div className="small text-muted mt-1">… và {missing.length - 80} mã khác (đủ trong file tải về).</div>
            )}
          </div>
        </div>
      )}

      {catalog && missing.length === 0 && rows.some((r) => !r.excluded) && (
        <div className="alert alert-success py-2 mt-2 mb-0 small fw-bold">
          Tất cả mã xuất đều có trong danh mục MISA.
        </div>
      )}
    </>
  );
}
