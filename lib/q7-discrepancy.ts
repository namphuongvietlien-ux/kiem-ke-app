import { STORE_LIST, type StoreInfo } from '@/lib/stores';
import { isMedicalSupply } from '@/lib/medical-supply';

/** Hub kiểm kê: kho địa điểm Q7. Không dùng «Kho Tổng công ty» (chưa có đợt). */
export const Q7_COUNT_STORE = STORE_LIST.find((s) => s.code === 'KHODDKD0007')!;

export const BRANCH_WAREHOUSE: Record<string, string> = {
  'Kho Địa điểm kinh doanh 01': 'Q4_275',
  'Kho Địa điểm kinh doanh 02': 'Q8',
  'Kho Địa điểm kinh doanh 03': 'PH',
  'Kho Địa điểm kinh doanh 04': 'Q5',
  'Kho Địa điểm kinh doanh 05': 'Q1',
  'Kho Địa điểm kinh doanh Q7': 'Q7',
};

export const MATCH_RULE =
  'Chỉ mã trong danh mục đã kiểm tại chi nhánh. Chênh = thực tế đã kiểm (đã trừ bán dư nếu có) − tồn sổ đợt. ' +
  'Vật tư y tế không điều chuyển: sku_industry = VT, hoặc mã HVT / VTYT, hoặc mã nhãn Vật tư trong nhom-map. Phần đó để điều chỉnh MISA. ' +
  'Chênh dương: Q7 chuyển sang chi nhánh, không vượt phần Q7 xuất được. ' +
  'Phần Q7 xuất được = số đã kiểm Q7 nếu mã đã kiểm tại Q7, không vượt tồn sổ Q7 hiện tại; nếu Q7 chưa kiểm mã đó thì dùng tồn sổ Q7 hiện tại và đánh dấu tạm. ' +
  'Nhiều chi nhánh cùng cần một mã thì chia tồn Q7 cho chi nhánh lệch dương lớn trước. ' +
  'Chênh âm: chi nhánh chuyển về Q7, không vượt tồn sổ chi nhánh hiện tại. ' +
  'Mã chưa kiểm và mã ngoài danh mục không đưa vào phương án. Điều chuyển là chỉnh sổ cho khớp số đã kiểm, không tự tạo hàng khi cả hai bên cùng thiếu.';

export type Q7ReportLine = {
  maHang: string;
  tenHang: string;
  dvt: string;
  slHeThong: number;
  slThucTe: number | null;
  daKiem: boolean;
  ngoaiDanhMuc: boolean;
};

export type LiveStockMap = Map<string, number>;

export type BranchSessionInput = {
  store: StoreInfo;
  warehouseCode: string;
  sessionId: number;
  sessionStatus: string;
  rows: Q7ReportLine[];
  live: LiveStockMap;
  surplusSold: Map<string, number>;
};

export type Q7HubInput = {
  sessionId: number;
  sessionStatus: string;
  rows: Q7ReportLine[];
  live: LiveStockMap;
};

export type TransferPlanLine = {
  storeName: string;
  storeShort: string;
  warehouseCode: string;
  sessionId: number;
  maHang: string;
  tenHang: string;
  dvt: string;
  book: number;
  counted: number;
  chenh: number;
  cnLive: number | null;
  q7Book: number | null;
  q7Counted: number | null;
  q7CountDone: boolean;
  q7Live: number | null;
  q7Ship: number;
  qtyQ7ToCn: number;
  qtyCnToQ7: number;
  conLai: number;
  price: number | null;
  note: string;
};

export type BranchDiscrepancySummary = {
  storeName: string;
  storeShort: string;
  warehouseCode: string;
  sessionId: number;
  sessionStatus: string;
  countedIn: number;
  uncountedIn: number;
  surplusSku: number;
  shortageSku: number;
  surplusQty: number;
  shortageQty: number;
  q7ToCnSku: number;
  q7ToCnQty: number;
  cnToQ7Sku: number;
  cnToQ7Qty: number;
  unresolvedSku: number;
  unresolvedQty: number;
  q7ToCnValue: number;
  cnToQ7Value: number;
};

export type Q7DiscrepancyPlan = {
  rule: string;
  branches: BranchDiscrepancySummary[];
  lines: TransferPlanLine[];
  totals: {
    surplusQty: number;
    shortageQty: number;
    q7ToCnQty: number;
    cnToQ7Qty: number;
    unresolvedQty: number;
    q7ToCnValue: number;
    cnToQ7Value: number;
  };
};

const EPS = 0.001;

export function stockKey(maHang: string, dvt: string): string {
  return `${maHang.trim()}|${dvt.trim().toLowerCase()}`;
}

function liveOf(map: LiveStockMap, maHang: string, dvt: string): number | null {
  const key = stockKey(maHang, dvt);
  if (map.has(key)) {
    const n = Number(map.get(key));
    return Number.isFinite(n) ? n : 0;
  }
  const want = `${maHang.trim().toUpperCase()}|${dvt.trim().toLowerCase()}`;
  for (const [k, v] of map) {
    const [ma, unit] = k.split('|');
    if (`${(ma || '').toUpperCase()}|${unit || ''}` === want) {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    }
  }
  return null;
}

function countedAfterSale(row: Q7ReportLine, sold: Map<string, number>): number | null {
  if (!row.daKiem || row.slThucTe == null || !Number.isFinite(row.slThucTe)) return null;
  const sell = sold.get(row.maHang.trim()) || sold.get(row.maHang.trim().toUpperCase()) || 0;
  return Number(row.slThucTe) - sell;
}

function industryOf(industryByMa: Map<string, string> | undefined, ma: string): string | null {
  if (!industryByMa) return null;
  return industryByMa.get(ma) || industryByMa.get(ma.toUpperCase()) || null;
}

/**
 * Phương án điều chuyển chi nhánh ↔ Q7.
 * Không ghi database. Mã ngoài danh mục, mã chưa kiểm và vật tư y tế bị loại.
 */
export function buildQ7DiscrepancyPlan(
  branches: BranchSessionInput[],
  q7: Q7HubInput,
  priceByMa: Map<string, number>,
  industryByMa?: Map<string, string>
): Q7DiscrepancyPlan {
  const q7ByMa = new Map<string, Q7ReportLine>();
  for (const row of q7.rows) {
    if (row.ngoaiDanhMuc) continue;
    q7ByMa.set(row.maHang.trim(), row);
    q7ByMa.set(row.maHang.trim().toUpperCase(), row);
  }

  type Draft = TransferPlanLine & { need: number };
  const drafts: Draft[] = [];

  for (const branch of branches) {
    for (const row of branch.rows) {
      if (row.ngoaiDanhMuc || !row.daKiem) continue;
      const ma = row.maHang.trim();
      if (isMedicalSupply(ma, industryOf(industryByMa, ma))) continue;
      const counted = countedAfterSale(row, branch.surplusSold);
      if (counted == null) continue;
      const book = Number(row.slHeThong) || 0;
      const chenh = counted - book;
      if (Math.abs(chenh) <= EPS) continue;

      const q7Row = q7ByMa.get(ma) || q7ByMa.get(ma.toUpperCase());
      const q7CountDone = Boolean(q7Row?.daKiem && q7Row.slThucTe != null);
      const q7Counted = q7CountDone ? Number(q7Row!.slThucTe) : null;
      const q7Live = liveOf(q7.live, ma, row.dvt);
      const cnLive = liveOf(branch.live, ma, row.dvt);
      const q7Book = q7Row ? Number(q7Row.slHeThong) || 0 : null;

      let q7Ship = 0;
      if (q7CountDone && q7Counted != null) {
        const liveCap = q7Live == null ? q7Counted : q7Live;
        q7Ship = Math.max(0, Math.min(q7Counted, liveCap));
      } else {
        q7Ship = Math.max(0, q7Live ?? 0);
      }

      const notes: string[] = [];
      if (!q7CountDone) notes.push('Q7 chưa kiểm — tồn xuất tạm theo sổ hiện tại');
      if (q7Live == null) notes.push('Không thấy tồn sổ Q7 hiện tại đúng ĐVT');
      if (cnLive == null) notes.push('Không thấy tồn sổ chi nhánh hiện tại đúng ĐVT');
      const sold = branch.surplusSold.get(ma) || branch.surplusSold.get(ma.toUpperCase());
      if (sold) notes.push(`Đã trừ bán dư ${sold}`);

      drafts.push({
        storeName: branch.store.name,
        storeShort: branch.store.short,
        warehouseCode: branch.warehouseCode,
        sessionId: branch.sessionId,
        maHang: ma,
        tenHang: row.tenHang,
        dvt: row.dvt,
        book,
        counted,
        chenh,
        cnLive,
        q7Book,
        q7Counted,
        q7CountDone,
        q7Live,
        q7Ship,
        qtyQ7ToCn: 0,
        qtyCnToQ7: 0,
        conLai: 0,
        price: priceByMa.get(ma) ?? priceByMa.get(ma.toUpperCase()) ?? null,
        note: notes.join('; '),
        need: chenh > EPS ? chenh : 0,
      });
    }
  }

  const bySku = new Map<string, Draft[]>();
  for (const line of drafts) {
    const list = bySku.get(line.maHang) || [];
    list.push(line);
    bySku.set(line.maHang, list);
  }

  for (const group of bySku.values()) {
    const ship = group[0]?.q7Ship ?? 0;
    const demand = group.filter((g) => g.need > EPS).sort((a, b) => b.need - a.need || a.warehouseCode.localeCompare(b.warehouseCode));
    let left = ship;
    for (const line of demand) {
      const qty = Math.min(line.need, Math.max(0, left));
      line.qtyQ7ToCn = qty;
      left -= qty;
      line.conLai = line.need - qty;
    }
    for (const line of group) {
      if (line.chenh < -EPS) {
        const need = Math.abs(line.chenh);
        const available = Math.max(0, line.cnLive ?? 0);
        line.qtyCnToQ7 = Math.min(need, available);
        line.conLai = -(need - line.qtyCnToQ7);
      }
    }
  }

  const lines: TransferPlanLine[] = drafts
    .map(({ need: _need, ...line }) => line)
    .sort((a, b) => a.storeShort.localeCompare(b.storeShort, 'vi') || a.maHang.localeCompare(b.maHang, 'vi'));

  const branchesOut: BranchDiscrepancySummary[] = branches.map((branch) => {
    const mine = lines.filter((l) => l.sessionId === branch.sessionId);
    const countedIn = branch.rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).length;
    const uncountedIn = branch.rows.filter((r) => !r.daKiem && !r.ngoaiDanhMuc).length;
    const surplus = mine.filter((l) => l.chenh > EPS);
    const shortage = mine.filter((l) => l.chenh < -EPS);
    const unresolved = mine.filter((l) => Math.abs(l.conLai) > EPS);
    const value = (qty: number, price: number | null) => (price && price > 0 ? qty * price : 0);
    return {
      storeName: branch.store.name,
      storeShort: branch.store.short,
      warehouseCode: branch.warehouseCode,
      sessionId: branch.sessionId,
      sessionStatus: branch.sessionStatus,
      countedIn,
      uncountedIn,
      surplusSku: surplus.length,
      shortageSku: shortage.length,
      surplusQty: surplus.reduce((s, l) => s + l.chenh, 0),
      shortageQty: shortage.reduce((s, l) => s + l.chenh, 0),
      q7ToCnSku: mine.filter((l) => l.qtyQ7ToCn > EPS).length,
      q7ToCnQty: mine.reduce((s, l) => s + l.qtyQ7ToCn, 0),
      cnToQ7Sku: mine.filter((l) => l.qtyCnToQ7 > EPS).length,
      cnToQ7Qty: mine.reduce((s, l) => s + l.qtyCnToQ7, 0),
      unresolvedSku: unresolved.length,
      unresolvedQty: unresolved.reduce((s, l) => s + Math.abs(l.conLai), 0),
      q7ToCnValue: mine.reduce((s, l) => s + value(l.qtyQ7ToCn, l.price), 0),
      cnToQ7Value: mine.reduce((s, l) => s + value(l.qtyCnToQ7, l.price), 0),
    };
  });

  return {
    rule: MATCH_RULE,
    branches: branchesOut,
    lines,
    totals: {
      surplusQty: branchesOut.reduce((s, b) => s + b.surplusQty, 0),
      shortageQty: branchesOut.reduce((s, b) => s + b.shortageQty, 0),
      q7ToCnQty: branchesOut.reduce((s, b) => s + b.q7ToCnQty, 0),
      cnToQ7Qty: branchesOut.reduce((s, b) => s + b.cnToQ7Qty, 0),
      unresolvedQty: branchesOut.reduce((s, b) => s + b.unresolvedQty, 0),
      q7ToCnValue: branchesOut.reduce((s, b) => s + b.q7ToCnValue, 0),
      cnToQ7Value: branchesOut.reduce((s, b) => s + b.cnToQ7Value, 0),
    },
  };
}

export function buildQ7DiscrepancyWorkbookRows(plan: Q7DiscrepancyPlan) {
  return plan.lines.map((l) => ({
    'Chi nhánh': l.storeShort,
    'Mã đợt': l.sessionId,
    'Mã hàng': l.maHang,
    'Tên hàng': l.tenHang,
    ĐVT: l.dvt,
    'Tồn sổ đợt (B)': l.book,
    'Thực tế đã kiểm (A)': l.counted,
    'Chênh A−B': l.chenh,
    'Tồn sổ CN hiện tại': l.cnLive ?? '',
    'Tồn sổ Q7 đợt': l.q7Book ?? '',
    'Q7 đã kiểm': l.q7CountDone ? l.q7Counted : '',
    'Tồn sổ Q7 hiện tại': l.q7Live ?? '',
    'Q7 xuất được': l.q7Ship,
    'Q7 → CN': l.qtyQ7ToCn || '',
    'CN → Q7': l.qtyCnToQ7 || '',
    'Còn lại': l.conLai || '',
    'Đơn giá bán': l.price ?? '',
    'Ghi chú': l.note,
  }));
}
