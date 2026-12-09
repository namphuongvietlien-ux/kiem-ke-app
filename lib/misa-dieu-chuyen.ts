import * as XLSX from 'xlsx';
import type { AdjustRow, CurrentStockMap } from '@/lib/misa-kiem-ke';
import { MISA_MAX_SKU_PER_FILE, chunkRows } from '@/lib/misa-kiem-ke';
import { STORE_LIST, findStore, type StoreInfo } from '@/lib/stores';

/** Kho hub Q7 dùng làm đối ứng điều chuyển tạm khi xử lý lệch kiểm kê. */
export const Q7_HUB = STORE_LIST.find((s) => s.code === 'KHODDKD0007')!;

export const DIEU_CHUYEN_MAX_SKU_PER_FILE = MISA_MAX_SKU_PER_FILE;

export type TransferDirection = 'q7_to_cn' | 'cn_to_q7';

export type TransferRow = AdjustRow & {
  /** Tồn hiện tại chi nhánh (null = chưa gắn) */
  tonChiNhanh: number | null;
  /** Tồn hiện tại Q7 (null = chưa gắn) */
  tonQ7: number | null;
  /** SL điều chuyển Q7 → chi nhánh (đã cap theo tồn Q7) */
  qtyQ7ToCn: number;
  /** SL điều chuyển chi nhánh → Q7 (đã cap theo tồn CN) */
  qtyCnToQ7: number;
  /**
   * Phần chênh lệch còn chưa xử lý được bằng điều chuyển
   * (thiếu tồn Q7 / thiếu tồn CN / không đủ để khớp sổ ↔ thực tế).
   * Dấu giữ theo chiều chênh gốc: dương = còn thiếu nhập từ Q7; âm = còn thiếu xuất về Q7.
   */
  conLai: number;
};

export function storeKhoLabel(store: StoreInfo | string): string {
  const s = typeof store === 'string' ? findStore(store) : store;
  if (!s) return String(store || '').trim();
  return `${s.code} | ${s.name}`;
}

export function isQ7HubStore(storeName: string): boolean {
  const s = findStore(storeName);
  return !!s && s.code === Q7_HUB.code;
}

/**
 * Tính SL điều chuyển để đưa tồn sổ chi nhánh về khớp thực tế kiểm kê.
 * Chênh = thực tế − sổ lúc mở đợt (đã khóa).
 * - Chênh > 0 (sổ thấp hơn thực tế): cần nhập từ Q7 → CN, cap theo tồn Q7.
 * - Chênh < 0 (sổ cao hơn thực tế): cần xuất CN → Q7, cap theo tồn CN hiện tại.
 */
export function computeTransferRows(
  rows: AdjustRow[],
  branchStock: CurrentStockMap | null,
  q7Stock: CurrentStockMap | null
): TransferRow[] {
  return rows.map((r) => {
    const chenh =
      r.chenhLechKiemKe != null && Number.isFinite(r.chenhLechKiemKe)
        ? Number(r.chenhLechKiemKe)
        : (Number(r.slThucTe) || 0) - (Number(r.slHeThong) || 0);
    const ma = r.maHang.trim();
    const tonCn =
      branchStock && ma
        ? branchStock.has(ma)
          ? Number(branchStock.get(ma)) || 0
          : 0
        : null;
    const tonQ7 =
      q7Stock && ma
        ? q7Stock.has(ma)
          ? Number(q7Stock.get(ma)) || 0
          : 0
        : null;

    let qtyQ7ToCn = 0;
    let qtyCnToQ7 = 0;
    let conLai = 0;

    if (chenh > 0) {
      const need = chenh;
      const available = tonQ7 == null ? need : Math.max(0, tonQ7);
      qtyQ7ToCn = Math.min(need, available);
      conLai = need - qtyQ7ToCn;
    } else if (chenh < 0) {
      const need = Math.abs(chenh);
      const available = tonCn == null ? need : Math.max(0, tonCn);
      qtyCnToQ7 = Math.min(need, available);
      conLai = -(need - qtyCnToQ7);
    }

    return {
      ...r,
      chenhLechKiemKe: chenh,
      tonHienTai: tonCn,
      tonChiNhanh: tonCn,
      tonQ7,
      qtyQ7ToCn,
      qtyCnToQ7,
      conLai,
    };
  });
}

/** Dòng có SL > 0 theo chiều xuất. */
export function rowsForDirection(rows: TransferRow[], dir: TransferDirection): TransferRow[] {
  return rows.filter((r) => !r.excluded && (dir === 'q7_to_cn' ? r.qtyQ7ToCn > 0 : r.qtyCnToQ7 > 0));
}

export function buildDieuChuyenWorkbook(
  rows: TransferRow[],
  opts: {
    sourceStore: StoreInfo;
    direction: TransferDirection;
    part?: number;
    totalParts?: number;
    note?: string;
  }
): XLSX.WorkBook {
  const part = opts.part || 1;
  const total = opts.totalParts || 1;
  const title =
    total > 1
      ? `DANH MỤC HÀNG HÓA LỆNH ĐIỀU CHUYỂN (${part}/${total})`
      : 'DANH MỤC HÀNG HÓA LỆNH ĐIỀU CHUYỂN';

  const header = [
    'Mã hàng hóa (*)',
    'Mã vạch (*)',
    'Tên hàng hóa',
    'Số lô',
    'Hạn sử dụng',
    'Kho (*)',
    'Vị trí lưu kho',
    'Đơn vị tính (*)',
    'Số lượng (*)',
    'Ghi chú',
  ];
  const note1 = [
    'Không bắt buộc nhập đồng thời cột Mã vạch và cột Mã SKU',
    '',
    '',
    '',
    '',
    'Bắt buộc',
    '',
    'Bắt buộc',
    'Bắt buộc',
    '',
  ];
  const note2 = [
    '',
    '',
    'Nhập tên của hàng hóa muốn điều chuyển',
    'Nhập số lô của hàng hóa muốn điều chuyển',
    'Nhập hạn sử dụng của hàng hóa muốn điều chuyển',
    'Chọn kho',
    'Chọn vị trí lưu kho của kho điều chuyển',
    'Nhập đơn vị tính của hàng hóa xuất',
    'Nhập số lượng hàng hóa muốn điều chuyển',
    'Nhập ghi chú cho hàng hóa',
  ];

  const kho = storeKhoLabel(opts.sourceStore);
  const defaultNote =
    opts.note ||
    (opts.direction === 'q7_to_cn'
      ? 'KK: Q7 → CN bù lệch thiếu sổ'
      : 'KK: CN → Q7 giảm sổ về thực tế');

  const dataRows = rows.map((r) => {
    const maHang = r.maHang.trim();
    const maVach = maHang ? '' : r.maVach.trim();
    const qty = opts.direction === 'q7_to_cn' ? r.qtyQ7ToCn : r.qtyCnToQ7;
    return [
      maHang,
      maVach,
      r.tenHang || '',
      r.soLo || '',
      r.hanSuDung || '',
      kho,
      '',
      r.dvt || '-',
      Number.isFinite(qty) ? qty : 0,
      defaultNote,
    ];
  });

  const aoa = [[title], header, note1, note2, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 14 },
    { wch: 40 },
    { wch: 12 },
    { wch: 14 },
    { wch: 42 },
    { wch: 18 },
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
  ];

  const guide = XLSX.utils.aoa_to_sheet([
    ['STT', 'Tên trường', 'Hướng dẫn'],
    ['', 'Lưu ý: Vui lòng chọn loại nhập kho trước khi thực hiện tải file mẫu để lấy đúng mẫu nhập khẩu', ''],
    [1, 'Mã hàng hóa (*)', 'Bắt buộc nhập: Nhập đúng mã hàng hóa'],
    ['', 'Mã vạch(*)', ''],
    [3, 'Tên hàng hóa ', 'Nhập tên của hàng hóa. Có thể không nhập tên hàng hóa chỉ cần nhập mã'],
    [
      4,
      'Số lô',
      'Nhập lô của hàng hóa. Bắt buộc nhập nếu hàng hóa thiết lập Bắt buộc nhập thông tin Lô/Hạn sử dụng.',
    ],
    [5, 'Hạn sử dụng', 'Nhập hạn sử dụng của hàng hóa theo lô. dd/mm/yyyy'],
    [
      6,
      'Kho (*)',
      'Bắt buộc nhập: Chọn kho xuất cho từng hàng hóa. Nếu là kho mới thì vui lòng thêm kho trước và tải lại mẫu. ',
    ],
    [
      7,
      'Vị trí lưu kho',
      'Chọn vị trí lưu kho của từng hàng hóa đúng kho đã chọn. Nếu là vị trí mới thì vui lòng thêm vị trí lưu kho trước và tải lại mẫu. ',
    ],
    [
      8,
      'Đơn vị tính (*)',
      'Bắt buộc nhập: Nhập đúng đơn vị tính sắn có của hàng hóa. Hệ thống không hỗ trợ thêm mới đơn vị tính với file nhập khẩu này',
    ],
    [9, 'Số lượng (*)', 'Bắt buộc nhập: Nhập số lượng chuyển kho của từng hàng hóa'],
    [10, 'Ghi chú', 'Nhập ghi chú cho từng dòng hàng hóa'],
  ]);

  const stockNames = XLSX.utils.aoa_to_sheet([[kho]]);
  const stockLoc = XLSX.utils.aoa_to_sheet([['']]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Nhập khẩu hàng hóa lệnh');
  XLSX.utils.book_append_sheet(wb, guide, 'Hướng dẫn nhập khẩu');
  XLSX.utils.book_append_sheet(wb, stockNames, 'StockNamesSheet');
  XLSX.utils.book_append_sheet(wb, stockLoc, 'StockLocSheet');
  return wb;
}

export function dieuChuyenFileName(
  storeLabel: string,
  direction: TransferDirection,
  part: number,
  total: number
): string {
  const slug = storeLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const dir = direction === 'q7_to_cn' ? 'Q7_to_CN' : 'CN_to_Q7';
  return `${slug || 'dieu_chuyen'}_${dir}_${stamp}_p${part}of${total}.xlsx`;
}

export function chunkTransferRows(rows: TransferRow[], size = DIEU_CHUYEN_MAX_SKU_PER_FILE): TransferRow[][] {
  return chunkRows(rows, size);
}

export function transferSummary(rows: TransferRow[]) {
  const active = rows.filter((r) => !r.excluded);
  let q7ToCnSku = 0;
  let cnToQ7Sku = 0;
  let q7ToCnQty = 0;
  let cnToQ7Qty = 0;
  let unresolvedSku = 0;
  for (const r of active) {
    if (r.qtyQ7ToCn > 0) {
      q7ToCnSku++;
      q7ToCnQty += r.qtyQ7ToCn;
    }
    if (r.qtyCnToQ7 > 0) {
      cnToQ7Sku++;
      cnToQ7Qty += r.qtyCnToQ7;
    }
    if (Math.abs(r.conLai) > 0.0001) unresolvedSku++;
  }
  return { q7ToCnSku, cnToQ7Sku, q7ToCnQty, cnToQ7Qty, unresolvedSku, total: active.length };
}
