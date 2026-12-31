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
  'Chỉ mã trong danh mục đã kiểm tại chi nhánh. Chênh = thực tế đã kiểm (đã trừ bán dư nếu có) − tồn phần mềm đợt. ' +
  'Vật tư y tế không điều chuyển: sku_industry = VT, hoặc mã HVT / VTYT, hoặc mã nhãn Vật tư trong nhom-map. Phần đó để điều chỉnh MISA. ' +
  'Điều chuyển là chuyển số trên phần mềm MISA để số thực tế khớp tồn phần mềm. ' +
  'Chênh dương: Q7 chuyển sang chi nhánh đúng phần dư đó, lấy từ tồn phần mềm Q7, không dùng số đã kiểm Q7. ' +
  'Nhiều chi nhánh cùng cần một mã thì chia tồn phần mềm Q7, lệch dương lớn trước. Không chuyển quá tồn phần mềm Q7 để tồn phần mềm Q7 không bị âm. ' +
  'Nếu tồn phần mềm Q7 không đủ phần dư chi nhánh, ghi rõ phần còn lại. ' +
  'Chênh âm: chi nhánh chuyển về Q7, không vượt tồn phần mềm chi nhánh hiện tại. ' +
  'Mã chưa kiểm và mã ngoài danh mục không đưa vào phương án. ' +
  'Sau điều chuyển, đối chiếu tồn phần mềm Q7 còn lại với số đã kiểm Q7 và lập phương án tăng hoặc giảm tồn phần mềm Q7 cho khớp số kiểm.';

export const Q7_ADJUST_RULE =
  'Sau phương án điều chuyển phần mềm, tồn phần mềm Q7 còn lại = tồn phần mềm Q7 hiện tại − số chuyển sang chi nhánh + số chi nhánh chuyển về. ' +
  'Đối chiếu tồn phần mềm còn lại với số đã kiểm Q7. ' +
  'Nếu tồn phần mềm còn lại thấp hơn số kiểm: tăng tồn phần mềm Q7. Nếu tồn phần mềm còn lại cao hơn số kiểm: giảm tồn phần mềm Q7. ' +
  'Không dùng số đã kiểm Q7 để cắt số chuyển sang chi nhánh. Vật tư y tế không nằm trong phương án điều chuyển; phần lệch của chúng giữ ở mục vật tư.';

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

export type Q7AdjustAction = 'tang_so' | 'giam_so' | 'khop' | 'chua_kiem';

export type Q7AdjustLine = {
  maHang: string;
  tenHang: string;
  dvt: string;
  softwareBefore: number | null;
  qtyOut: number;
  qtyIn: number;
  softwareAfter: number | null;
  counted: number | null;
  countDone: boolean;
  delta: number | null;
  action: Q7AdjustAction;
  adjustQty: number;
  note: string;
};

export type Q7AdjustPlan = {
  rule: string;
  lines: Q7AdjustLine[];
  totals: {
    increaseSku: number;
    increaseQty: number;
    decreaseSku: number;
    decreaseQty: number;
    uncountedSku: number;
  };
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
  q7Adjust: Q7AdjustPlan;
};

const EPS = 0.001;

export function stockKey(maHang: string, dvt: string): string {
  return `${maHang.trim()}|${dvt.trim().toLowerCase()}`;
}

export function liveOf(map: LiveStockMap, maHang: string, dvt: string): number | null {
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
      const q7Software = q7Live != null ? q7Live : q7Book;
      const q7Ship = Math.max(0, q7Software ?? 0);

      const notes: string[] = [];
      if (q7Live == null && q7Book != null) notes.push('Không thấy tồn phần mềm Q7 hiện tại đúng ĐVT — dùng tồn phần mềm Q7 đợt');
      else if (q7Live == null) notes.push('Không thấy tồn phần mềm Q7 hiện tại đúng ĐVT');
      if (cnLive == null) notes.push('Không thấy tồn phần mềm chi nhánh hiện tại đúng ĐVT');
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
      if (line.conLai > EPS) {
        const extra = `Tồn phần mềm Q7 không đủ chuyển hết phần dư chi nhánh (cần ${line.need}, chuyển ${qty})`;
        line.note = line.note ? `${line.note}; ${extra}` : extra;
      }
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
    q7Adjust: buildQ7AdjustPlan(q7, lines, industryByMa),
  };
}

function upperMa(ma: string): string {
  return ma.trim().toUpperCase();
}

/** Tồn phần mềm Q7 còn lại sau điều chuyển phần mềm, so với số đã kiểm Q7. */
export function buildQ7AdjustPlan(
  q7: Q7HubInput,
  lines: TransferPlanLine[],
  industryByMa?: Map<string, string>
): Q7AdjustPlan {
  const moved = new Map<string, { qtyOut: number; qtyIn: number; tenHang: string; dvt: string; software: number | null }>();
  for (const line of lines) {
    const key = upperMa(line.maHang);
    const cur = moved.get(key) || {
      qtyOut: 0,
      qtyIn: 0,
      tenHang: line.tenHang,
      dvt: line.dvt,
      software: line.q7Live != null ? line.q7Live : line.q7Book,
    };
    cur.qtyOut += line.qtyQ7ToCn;
    cur.qtyIn += line.qtyCnToQ7;
    moved.set(key, cur);
  }

  const seen = new Set<string>();
  const out: Q7AdjustLine[] = [];

  const pushLine = (row: {
    maHang: string;
    tenHang: string;
    dvt: string;
    softwareBefore: number | null;
    counted: number | null;
    countDone: boolean;
  }) => {
    const key = upperMa(row.maHang);
    if (seen.has(key)) return;
    if (isMedicalSupply(row.maHang, industryOf(industryByMa, row.maHang))) return;
    seen.add(key);
    const move = moved.get(key);
    const qtyOut = move?.qtyOut ?? 0;
    const qtyIn = move?.qtyIn ?? 0;
    const softwareAfter =
      row.softwareBefore == null ? null : row.softwareBefore - qtyOut + qtyIn;
    const notes: string[] = [];
    if (row.softwareBefore == null) notes.push('Không thấy tồn phần mềm Q7 để đối chiếu');
    if (qtyOut > EPS) notes.push(`Đã chuyển sang chi nhánh ${qtyOut}`);
    if (qtyIn > EPS) notes.push(`Chi nhánh chuyển về ${qtyIn}`);

    let action: Q7AdjustAction = 'khop';
    let delta: number | null = null;
    let adjustQty = 0;
    if (!row.countDone || row.counted == null) {
      if (qtyOut <= EPS && qtyIn <= EPS) return;
      action = 'chua_kiem';
      notes.push('Q7 chưa kiểm — chưa lập tăng hoặc giảm tồn phần mềm');
    } else if (softwareAfter == null) {
      action = 'chua_kiem';
    } else {
      delta = row.counted - softwareAfter;
      if (delta > EPS) {
        action = 'tang_so';
        adjustQty = delta;
        notes.push(`Tăng tồn phần mềm Q7 ${adjustQty} để khớp số kiểm`);
      } else if (delta < -EPS) {
        action = 'giam_so';
        adjustQty = -delta;
        notes.push(`Giảm tồn phần mềm Q7 ${adjustQty} để khớp số kiểm`);
      } else {
        notes.push('Tồn phần mềm Q7 còn lại khớp số kiểm');
      }
    }

    if (action === 'khop' && qtyOut <= EPS && qtyIn <= EPS) return;

    out.push({
      maHang: row.maHang,
      tenHang: row.tenHang,
      dvt: row.dvt,
      softwareBefore: row.softwareBefore,
      qtyOut,
      qtyIn,
      softwareAfter,
      counted: row.counted,
      countDone: row.countDone,
      delta,
      action,
      adjustQty,
      note: notes.join('; '),
    });
  };

  for (const row of q7.rows) {
    if (row.ngoaiDanhMuc) continue;
    const ma = row.maHang.trim();
    const countDone = Boolean(row.daKiem && row.slThucTe != null && Number.isFinite(row.slThucTe));
    const live = liveOf(q7.live, ma, row.dvt);
    const book = Number(row.slHeThong) || 0;
    pushLine({
      maHang: ma,
      tenHang: row.tenHang,
      dvt: row.dvt,
      softwareBefore: live != null ? live : book,
      counted: countDone ? Number(row.slThucTe) : null,
      countDone,
    });
  }

  for (const [key, move] of moved) {
    if (seen.has(key)) continue;
    const live = liveOf(q7.live, key, move.dvt);
    pushLine({
      maHang: key,
      tenHang: move.tenHang,
      dvt: move.dvt,
      softwareBefore: live != null ? live : move.software,
      counted: null,
      countDone: false,
    });
  }

  const linesOut = out.sort((a, b) => {
    const rank = (action: Q7AdjustAction) => (action === 'giam_so' || action === 'tang_so' ? 0 : action === 'chua_kiem' ? 1 : 2);
    return rank(a.action) - rank(b.action) || Math.abs(b.delta || 0) - Math.abs(a.delta || 0) || a.maHang.localeCompare(b.maHang, 'vi');
  });

  const increase = linesOut.filter((l) => l.action === 'tang_so');
  const decrease = linesOut.filter((l) => l.action === 'giam_so');
  return {
    rule: Q7_ADJUST_RULE,
    lines: linesOut,
    totals: {
      increaseSku: increase.length,
      increaseQty: increase.reduce((s, l) => s + l.adjustQty, 0),
      decreaseSku: decrease.length,
      decreaseQty: decrease.reduce((s, l) => s + l.adjustQty, 0),
      uncountedSku: linesOut.filter((l) => l.action === 'chua_kiem').length,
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
    'Tồn phần mềm đợt (B)': l.book,
    'Thực tế đã kiểm (A)': l.counted,
    'Chênh A−B': l.chenh,
    'Tồn phần mềm CN hiện tại': l.cnLive ?? '',
    'Tồn phần mềm Q7 đợt': l.q7Book ?? '',
    'Q7 đã kiểm': l.q7CountDone ? l.q7Counted : '',
    'Tồn phần mềm Q7 hiện tại': l.q7Live ?? '',
    'Tồn phần mềm Q7 chuyển được': l.q7Ship,
    'Q7 → CN': l.qtyQ7ToCn || '',
    'CN → Q7': l.qtyCnToQ7 || '',
    'Còn lại': l.conLai || '',
    'Đơn giá bán': l.price ?? '',
    'Ghi chú': l.note,
  }));
}

export function buildQ7AdjustWorkbookRows(plan: Q7DiscrepancyPlan) {
  return plan.q7Adjust.lines
    .filter((l) => l.action !== 'khop')
    .map((l) => ({
      'Mã hàng': l.maHang,
      'Tên hàng': l.tenHang,
      ĐVT: l.dvt,
      'Tồn phần mềm Q7 trước chuyển': l.softwareBefore ?? '',
      'Q7 → CN': l.qtyOut || '',
      'CN → Q7': l.qtyIn || '',
      'Tồn phần mềm Q7 sau chuyển': l.softwareAfter ?? '',
      'Q7 đã kiểm': l.countDone ? l.counted : '',
      'Chênh kiểm − tồn phần mềm sau chuyển': l.delta ?? '',
      Việc:
        l.action === 'tang_so'
          ? 'Tăng tồn phần mềm Q7'
          : l.action === 'giam_so'
            ? 'Giảm tồn phần mềm Q7'
            : l.action === 'chua_kiem'
              ? 'Q7 chưa kiểm'
              : 'Khớp',
      'SL điều chỉnh': l.adjustQty || '',
      'Ghi chú': l.note,
    }));
}
