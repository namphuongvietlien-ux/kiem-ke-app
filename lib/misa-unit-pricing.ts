import unitsSnapshot from '@/data/purchase-price-misa-units.json';
import type { CatalogPrice } from '@/lib/q7-followup';
import { purchaseUnitPrice, type PurchasePriceSource } from '@/lib/purchase-price';

export type MisaUnitRow = {
  maHang: string;
  dvt: string;
  giaVon: number;
  giaBan: number;
};

type UnitsFile = {
  rows: MisaUnitRow[];
};

export function normDvt(d: string): string {
  return String(d || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

export function normMa(ma: string): string {
  return String(ma || '').trim().toUpperCase();
}

let indexCache: {
  byMaDvt: Map<string, MisaUnitRow[]>;
  byMa: Map<string, MisaUnitRow[]>;
} | null = null;

function misaIndex() {
  if (indexCache) return indexCache;
  const byMaDvt = new Map<string, MisaUnitRow[]>();
  const byMa = new Map<string, MisaUnitRow[]>();
  for (const row of (unitsSnapshot as UnitsFile).rows) {
    const ma = normMa(row.maHang);
    const key = `${ma}|${normDvt(row.dvt)}`;
    const listD = byMaDvt.get(key) || [];
    listD.push(row);
    byMaDvt.set(key, listD);
    const listM = byMa.get(ma) || [];
    listM.push(row);
    byMa.set(ma, listM);
  }
  indexCache = { byMaDvt, byMa };
  return indexCache;
}

export function pickMisaUnitRow(maHang: string, dvt: string): MisaUnitRow | null {
  const index = misaIndex();
  const ma = normMa(maHang);
  const key = `${ma}|${normDvt(dvt)}`;
  const exact = index.byMaDvt.get(key);
  if (exact?.length) {
    return exact.reduce((a, b) => (a.giaVon < b.giaVon ? a : b));
  }
  const any = index.byMa.get(ma);
  if (!any?.length) return null;
  return any.reduce((a, b) => (a.giaVon < b.giaVon ? a : b));
}

export function misaRowsForMa(maHang: string): MisaUnitRow[] {
  return misaIndex().byMa.get(normMa(maHang)) || [];
}

export function isCostAboveSale(row: MisaUnitRow): boolean {
  return row.giaBan > 0 && row.giaVon > row.giaBan;
}

export type PanoramaUnitPriceResult = {
  unitPrice: number | null;
  hasPriceForMoney: boolean;
  excludedCostAboveSale: boolean;
  giaVon: number | null;
  giaBan: number | null;
  misaDvtMatched: string | null;
  source: PurchasePriceSource | null;
};

/**
 * Giá cho dòng chênh panorama: ưu tiên Giá vốn MISA đúng ĐVT; bỏ tiền khi Giá vốn > Giá bán;
 * nếu không có dòng MISA thì fallback catalog (last_purchase / cost / average / min MISA theo mã).
 */
export function panoramaUnitPrice(
  catalog: Map<string, CatalogPrice>,
  maHang: string,
  dvt: string
): PanoramaUnitPriceResult {
  const misaRow = pickMisaUnitRow(maHang, dvt);
  if (misaRow) {
    if (isCostAboveSale(misaRow)) {
      return {
        unitPrice: null,
        hasPriceForMoney: false,
        excludedCostAboveSale: true,
        giaVon: misaRow.giaVon,
        giaBan: misaRow.giaBan,
        misaDvtMatched: misaRow.dvt,
        source: 'misa_gia_von',
      };
    }
    return {
      unitPrice: misaRow.giaVon,
      hasPriceForMoney: true,
      excludedCostAboveSale: false,
      giaVon: misaRow.giaVon,
      giaBan: misaRow.giaBan > 0 ? misaRow.giaBan : null,
      misaDvtMatched: misaRow.dvt,
      source: 'misa_gia_von',
    };
  }

  const cat = purchaseUnitPrice(catalog, maHang);
  return {
    unitPrice: cat.unitPrice,
    hasPriceForMoney: cat.hasPrice,
    excludedCostAboveSale: false,
    giaVon: cat.unitPrice,
    giaBan: null,
    misaDvtMatched: null,
    source: cat.source,
  };
}

/** Tồn PM khi chỉ có mã (không ĐVT): dùng ĐVT hợp lệ có Giá vốn ≤ Giá bán, chọn Giá vốn thấp nhất. */
export function panoramaStockUnitPrice(
  catalog: Map<string, CatalogPrice>,
  maHang: string,
  dvt?: string
): PanoramaUnitPriceResult {
  if (dvt) {
    return panoramaUnitPrice(catalog, maHang, dvt);
  }
  const rows = misaRowsForMa(maHang);
  if (rows.length) {
    const eligible = rows.filter((r) => !isCostAboveSale(r));
    if (!eligible.length) {
      const worst = rows.reduce((a, b) => (a.giaVon > b.giaVon ? a : b));
      return {
        unitPrice: null,
        hasPriceForMoney: false,
        excludedCostAboveSale: true,
        giaVon: worst.giaVon,
        giaBan: worst.giaBan > 0 ? worst.giaBan : null,
        misaDvtMatched: worst.dvt,
        source: 'misa_gia_von',
      };
    }
    const best = eligible.reduce((a, b) => (a.giaVon < b.giaVon ? a : b));
    return {
      unitPrice: best.giaVon,
      hasPriceForMoney: true,
      excludedCostAboveSale: false,
      giaVon: best.giaVon,
      giaBan: best.giaBan > 0 ? best.giaBan : null,
      misaDvtMatched: best.dvt,
      source: 'misa_gia_von',
    };
  }
  const cat = purchaseUnitPrice(catalog, maHang);
  return {
    unitPrice: cat.unitPrice,
    hasPriceForMoney: cat.hasPrice,
    excludedCostAboveSale: false,
    giaVon: cat.unitPrice,
    giaBan: null,
    misaDvtMatched: null,
    source: cat.source,
  };
}