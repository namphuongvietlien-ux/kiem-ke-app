'use client';

import React, { useState } from 'react';
import {
  parseCatalogFile,
  parseStockFile,
  type CatalogParse,
  type StockParse,
} from '@/lib/import-excel';
import { displayStoreName, findStore } from '@/lib/stores';

export type ImportMode = 'open' | 'refresh' | 'catalog' | 'closeStock';

export type ImportPayload = {
  pin: string;
  name: string;
  stock?: StockParse['rows'];
  stockFileName?: string;
  catalog?: { products: CatalogParse['products']; alt: CatalogParse['alt'] };
  catalogFileName?: string;
};

type Props = {
  mode: ImportMode;
  storeLabel: string;
  storeName: string;
  busy: boolean;
  onSubmit: (payload: ImportPayload) => void;
  onCancel: () => void;
};

const TITLES: Record<ImportMode, string> = {
  open: '➕ Mở đợt kiểm kê từ file Excel',
  refresh: '🔄 Nạp lại tồn kho từ file Excel',
  catalog: '📦 Cập nhật danh mục hàng hóa từ file Excel',
  closeStock: '📥 Nạp tồn kho lúc chốt (tùy chọn)',
};

const SUBMIT_LABEL: Record<ImportMode, string> = {
  open: 'Mở đợt & lưu vào database',
  refresh: 'Nạp lại tồn kho',
  catalog: 'Cập nhật danh mục',
  closeStock: 'Lưu tồn lúc chốt',
};

const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const MAX_BODY_BYTES = 4_000_000; // giới hạn body của Vercel ~4.5MB

export default function SessionImportForm({ mode, storeLabel, storeName, busy, onSubmit, onCancel }: Props) {
  const needStock = mode !== 'catalog';
  // closeStock chỉ cần file tồn + PIN, không cần danh mục / tên đợt
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [stockFile, setStockFile] = useState<File | null>(null);
  const [stock, setStock] = useState<StockParse | null>(null);
  const [stockError, setStockError] = useState('');
  const [catalogFile, setCatalogFile] = useState<File | null>(null);
  const [catalog, setCatalog] = useState<CatalogParse | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [reading, setReading] = useState(false);

  const onStockFile = async (file: File | undefined) => {
    setStock(null);
    setStockError('');
    setStockFile(file ?? null);
    if (!file) return;
    setReading(true);
    try {
      const parsed = await parseStockFile(await file.arrayBuffer(), storeName);
      if (parsed.rows.length === 0) {
        const found = Object.keys(parsed.storeCounts);
        setStockError(
          found.length === 0
            ? 'Không thấy dòng tồn nào theo kho trong file. Hãy xuất "Tổng hợp tồn kho" cho Tất cả kho.'
            : `File không có dòng tồn nào của kho "${storeLabel}". Các kho trong file: ${found.join(', ')}.`
        );
      } else {
        setStock(parsed);
      }
    } catch (e) {
      setStockError(e instanceof Error ? e.message : 'Không đọc được file tồn kho');
    }
    setReading(false);
  };

  const onCatalogFile = async (file: File | undefined) => {
    setCatalog(null);
    setCatalogError('');
    setCatalogFile(file ?? null);
    if (!file) return;
    setReading(true);
    try {
      setCatalog(await parseCatalogFile(await file.arrayBuffer()));
    } catch (e) {
      setCatalogError(e instanceof Error ? e.message : 'Không đọc được file danh mục');
    }
    setReading(false);
  };

  const ready = (!needStock || stock) && (mode !== 'catalog' || catalog) && !catalogError && pin.length >= 4;

  const submit = () => {
    const payload: ImportPayload = { pin, name: name.trim() };
    if (needStock && stock) {
      payload.stock = stock.rows;
      payload.stockFileName = stockFile?.name;
    }
    if (catalog) {
      payload.catalog = { products: catalog.products, alt: catalog.alt };
      payload.catalogFileName = catalogFile?.name;
    }
    if (JSON.stringify(payload).length > MAX_BODY_BYTES) {
      setCatalogError('Dữ liệu quá lớn để gửi một lần. Hãy cập nhật danh mục riêng (nút "Cập nhật danh mục") rồi mở đợt chỉ với file tồn kho.');
      return;
    }
    onSubmit(payload);
  };

  return (
    <div className="p-3 border border-primary rounded-3 bg-light mb-3">
      <div className="fw-bold text-primary mb-2">{TITLES[mode]}</div>
      <div className="small text-muted mb-3">
        Dữ liệu được lưu vào database. {mode !== 'catalog' && <>Kho: <strong>{storeLabel}</strong>.</>}
      </div>

      {mode === 'open' && (
        <div className="mb-3">
          <label className="form-label fw-bold small mb-1">Tên đợt (không bắt buộc)</label>
          <input className="form-control form-control-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Kiểm kê cuối tháng 12" />
        </div>
      )}

      {needStock && (
        <div className="mb-3">
          <label className="form-label fw-bold small mb-1">1) File tồn kho (TỔNG HỢP TỒN KHO .xlsx) *</label>
          <input type="file" accept=".xlsx,.xls" className="form-control form-control-sm" disabled={busy} onChange={(e) => onStockFile(e.target.files?.[0])} />
          {stock && (
            <div className="small text-success fw-bold mt-1">
              ✅ {fmt(stock.rows.length)} mã có tồn của {storeLabel} (tổng {fmt(stock.totalQty)})
              {stock.period && <div className="text-muted fw-normal">{stock.period}</div>}
              <div className="text-muted fw-normal">
                Kho khác trong file sẽ không được dùng:{' '}
                {Object.entries(stock.storeCounts)
                  .filter(([k]) => (findStore(k)?.name ?? k) !== (findStore(storeName)?.name ?? storeName))
                  .map(([k, v]) => `${displayStoreName(k)} (${v})`)
                  .join(', ')}
              </div>
            </div>
          )}
          {stockError && <div className="small text-danger fw-bold mt-1">❌ {stockError}</div>}
        </div>
      )}

      {mode !== 'closeStock' && (
        <div className="mb-3">
          <label className="form-label fw-bold small mb-1">
            {needStock ? '2) File danh mục hàng hóa (.xlsx)' : 'File danh mục hàng hóa (.xlsx) *'}
            {needStock && <span className="text-muted fw-normal"> — không bắt buộc, chọn khi danh mục có thay đổi</span>}
          </label>
          <input type="file" accept=".xlsx,.xls" className="form-control form-control-sm" disabled={busy} onChange={(e) => onCatalogFile(e.target.files?.[0])} />
          {catalog && (
            <div className="small text-success fw-bold mt-1">
              ✅ {fmt(catalog.products.length)} sản phẩm · {fmt(catalog.alt.length)} mã vạch đơn vị khác (hộp/thùng...)
            </div>
          )}
          {catalogError && <div className="small text-danger fw-bold mt-1">❌ {catalogError}</div>}
        </div>
      )}
      {mode === 'closeStock' && (
        <div className="small text-muted mb-3">
          Tồn lúc mở đợt <strong>không đổi</strong>. File này chỉ dùng để so sánh chênh lệch sau bán hàng trong lúc kiểm.
        </div>
      )}

      <div className="mb-3">
        <label className="form-label fw-bold small mb-1">Mã PIN quản trị *</label>
        <input type="password" className="form-control form-control-sm" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="off" disabled={busy} />
      </div>

      <div className="d-flex gap-2">
        <button className="btn btn-primary btn-sm fw-bold flex-grow-1" disabled={!ready || busy || reading} onClick={submit}>
          {busy ? '⏳ Đang lưu vào database...' : reading ? '⏳ Đang đọc file...' : SUBMIT_LABEL[mode]}
        </button>
        <button className="btn btn-outline-secondary btn-sm fw-bold" disabled={busy} onClick={onCancel}>
          Hủy
        </button>
      </div>
    </div>
  );
}
