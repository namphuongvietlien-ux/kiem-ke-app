import { foldKey } from './warehouse-sheet';
import { classifyQ7Zone, isQ7Floor2 } from './q7-floor';

export const Q7_MEDICINE_RULE =
  'Chỉ đợt kiểm kê Kho Địa điểm kinh doanh Q7. Chỉ thuốc ngoài danh mục. ' +
  'Tầng trệt so với tồn phần mềm Kho 269A. Tầng 2 và mọi khu còn lại so với tồn phần mềm Kho Công Ty. ' +
  'Số đã kiểm = số ngoài danh mục + số trong danh mục cùng mã và cùng đơn vị. ' +
  'Chênh = số đã kiểm − tồn phần mềm. Dương thì tăng kho đó, âm thì giảm kho đó. ' +
  'Không cộng đơn vị khác nhau. Mã gần đúng và thuốc chưa có mã chỉ đánh dấu, không tự sửa. ' +
  'Trang chỉ đọc, không ghi điều chỉnh tồn lên Google Sheet.';

export type MedicineMatch = 'exact' | 'near' | 'missing';

export type MedicineRule = {
  id: string;
  label: string;
  match: MedicineMatch;
  catalogCode: string | null;
  note: string;
  names: string[];
  barcodes: string[];
  codes: string[];
};

/** Tên ngoài danh mục đã đối chiếu. Mã gần đúng không được coi là đã chốt. */
export const Q7_MEDICINE_RULES: MedicineRule[] = [
  {
    id: 'cantrix',
    label: 'Cantrix',
    match: 'exact',
    catalogCode: 'cantrix',
    note: 'Mã vạch là thuốc carnidazole. Trên DanhSach đang ghi Hàng hóa.',
    names: ['cantrix', 'canktrix'],
    barcodes: ['8935020300255'],
    codes: ['cantrix', '8935020300255'],
  },
  {
    id: 'fabricil',
    label: 'Fabricil',
    match: 'exact',
    catalogCode: 'Fabricil',
    note: 'Tên và mã sheet trùng.',
    names: ['fabricil'],
    barcodes: ['5051779060011'],
    codes: ['fabricil', '5051779060011'],
  },
  {
    id: 'telmisartan',
    label: 'Telmisartan 40mg',
    match: 'exact',
    catalogCode: 'SP7248',
    note: 'Sheet ghi Telmisartran 40, cùng hàm lượng 40mg.',
    names: ['telmisartan 40mg', 'telmisartan 40', 'telmisartran 40'],
    barcodes: [],
    codes: ['telmisartan 40', 'sp7248'],
  },
  {
    id: 'levothyroxine',
    label: 'Levothyroxine 100mg',
    match: 'near',
    catalogCode: 'DV055',
    note: 'Gần với Levothyroxin. Dòng kiểm ghi 100mg, sheet không ghi hàm lượng.',
    names: ['levothyroxine 100mg', 'levothyroxine', 'levothyroxin'],
    barcodes: [],
    codes: ['levothyroxine'],
  },
  {
    id: 'hafenthyl',
    label: 'Hafenthyl 145mg',
    match: 'near',
    catalogCode: 'SP7240',
    note: 'Cùng fenofibrate 145mg, khác tên thương mại với Fenofibrate 145mg.',
    names: ['hafenthyl 145mg', 'hafenthyl'],
    barcodes: [],
    codes: ['hafenthyl'],
  },
  {
    id: 'mirgy',
    label: 'Mirgy 100mg',
    match: 'near',
    catalogCode: 'Gabapentin 100mg',
    note: 'Mirgy là gabapentin 100mg. Sheet chưa ghi tên Mirgy.',
    names: ['mirgy 100mg', 'mirgy'],
    barcodes: [],
    codes: ['mirgy'],
  },
  {
    id: 'ninazol',
    label: 'Ninazol',
    match: 'near',
    catalogCode: 'Ketoconazole 200 mg',
    note: 'Ninazol là ketoconazole. Sheet chưa ghi Ninazol hay mã vạch này.',
    names: ['ninazol'],
    barcodes: ['8851881145098'],
    codes: ['ninazol', '8851881145098'],
  },
  {
    id: 'vincomid',
    label: 'Vincomid',
    match: 'near',
    catalogCode: 'Metoclopramide 10mg',
    note: 'Vincomid là metoclopramide ống. Không gộp với Metoclopramide viên.',
    names: ['vincomid'],
    barcodes: [],
    codes: ['vincomid'],
  },
  {
    id: 'zodalan',
    label: 'Zodalan',
    match: 'near',
    catalogCode: 'DV057',
    note: 'Zodalan là midazolam. Sheet chưa ghi Zodalan.',
    names: ['zodalan'],
    barcodes: [],
    codes: ['zodalan', 'zoda'],
  },
  {
    id: 'ventolin',
    label: 'Ventolin nebules',
    match: 'near',
    catalogCode: 'SP7181',
    note: 'Tên gần Ventolin. Dòng ngoài danh mục đếm theo Vỉ, phần mềm ghi Ống.',
    names: ['ventolin nebules', 'ventolin nebules 2.5mg', 'ventolin'],
    barcodes: [],
    codes: ['ventolin nebules', 'ventolin nebu'],
  },
  {
    id: 'glucose-kabi',
    label: 'Glucose kabi 30%',
    match: 'near',
    catalogCode: 'Glucoso 30%',
    note: 'Tên gần Glucose 30%. Dòng ngoài danh mục đếm theo Ống, phần mềm ghi Chai.',
    names: ['glucose kabi 30%', 'glucose kabi', 'glucose ka'],
    barcodes: [],
    codes: ['glucose kabi', 'glucose ka'],
  },
  {
    id: 'dernaseb',
    label: 'Dernaseb spray',
    match: 'near',
    catalogCode: 'Demaseb xịt',
    note: 'Gần Demaseb xịt. Dòng kiểm ghi Cái. Không gộp Dermasebb cream hay Nokodermaseb.',
    names: ['dernaseb spray', 'dernaseb', 'demaseb spray', 'demaseb xit'],
    barcodes: [],
    codes: ['dernaseb spray'],
  },
  {
    id: 'cammic',
    label: 'Cammic 250mg/5ml',
    match: 'missing',
    catalogCode: null,
    note: 'Tranexamic dạng ống. DanhSach chưa có mã Cammic.',
    names: ['cammic 250mg/ 5ml', 'cammic 250mg/5ml', 'cammic'],
    barcodes: [],
    codes: ['cammic'],
  },
  {
    id: 'mediaamin',
    label: 'Mediaamin 500mg',
    match: 'missing',
    catalogCode: null,
    note: 'Medisamin, tranexamic viên. Sheet chỉ có Tranexamic acid dạng ống.',
    names: ['mediaamin 500mg', 'mediaamin', 'medisamin 500mg', 'medisamin'],
    barcodes: ['8935041000387'],
    codes: ['8935041000387'],
  },
  {
    id: 'draensa',
    label: 'Draensa',
    match: 'missing',
    catalogCode: null,
    note: 'Tranexamic ống. DanhSach chưa có mã Draensa.',
    names: ['draensa', 'drensa'],
    barcodes: [],
    codes: ['draensa', 'drensa'],
  },
  {
    id: 'depo-medeton',
    label: 'Depo-medeton 150mg',
    match: 'missing',
    catalogCode: null,
    note: 'Thuốc thú y. DanhSach chưa có mã.',
    names: ['depo-medeton 150mg', 'depo-medeton', 'depo medeton'],
    barcodes: [],
    codes: ['depo'],
  },
  {
    id: 'neutrivit',
    label: 'Neutrivit 5000',
    match: 'missing',
    catalogCode: null,
    note: 'Vitamin B dạng tiêm. DanhSach chưa có mã. Chai và Ống không cộng chung.',
    names: ['neutrivit 5000', 'neutrivit'],
    barcodes: [],
    codes: ['neutrivit', 'neutri'],
  },
  {
    id: 'lidocain-2',
    label: 'Lidocain 2%',
    match: 'missing',
    catalogCode: null,
    note: 'Thuốc tê. Không gộp với Lidocain ống, Lidocain chai tiêm hay Lidocain 10% xịt.',
    names: ['lidocain 2%', 'lidocain 2'],
    barcodes: ['8938501545053'],
    codes: ['8938501545053'],
  },
  {
    id: 'bio-glucose',
    label: 'Bio-Glucose 5% truyền',
    match: 'missing',
    catalogCode: null,
    note: 'Mã quét là đường dẫn. DanhSach sheet chưa có mã này. Không cộng với Bio-Glucose chai trong danh mục app vì khác đơn vị.',
    names: ['bio-glucose5% truyền', 'bio-glucose 5%', 'bio-glucose5%', 'bio glucose 5%'],
    barcodes: [],
    codes: [],
  },
  {
    id: 'vaccine-4-benh',
    label: '4 bệnh',
    match: 'missing',
    catalogCode: null,
    note: 'Vaccine 4 bệnh. Không tự gộp vào Vaccine mèo 4B.',
    names: ['4 bệnh', '4 benh'],
    barcodes: [],
    codes: ['4 bệnh', '4 benh'],
  },
  {
    id: 'philevomels',
    label: 'philevomels',
    match: 'missing',
    catalogCode: null,
    note: 'Thuốc nhỏ mắt levofloxacin. Không gộp với Levofloxacin 500mg viên.',
    names: ['philevomels (levofloxacin)', 'philevomels', 'philevomels levofloxacin'],
    barcodes: [],
    codes: ['philevomels'],
  },
  {
    id: 'alpha-chymosin',
    label: 'alpha chymosin ford',
    match: 'missing',
    catalogCode: null,
    note: 'Tên gần thuốc nhưng chưa chốt là Alpha chymotrypsin hay Chymosin Fort.',
    names: ['alpha chymosin ford', 'alphachymosin ford'],
    barcodes: [],
    codes: ['alphachymosin ford'],
  },
];

export type SheetCatalogItem = {
  code: string;
  name: string;
  unit: string;
  category: string;
};

export type CountLine = {
  outside: boolean;
  code: string;
  barcode: string;
  name: string;
  unit: string;
  location: string;
  qty: number;
};

export type BookBalance = {
  code: string;
  kho269A: number;
  khoCongTy: number;
};

export type ZoneCompare = {
  counted: boolean;
  outsideQty: number;
  inCatalogQty: number;
  countedQty: number | null;
  bookQty: number | null;
  diff: number | null;
  action: 'tang' | 'giam' | 'khop' | 'chua_kiem' | 'khong_sua';
  actionLabel: string;
};

export type MedicineCompareRow = {
  key: string;
  countedName: string;
  match: MedicineMatch;
  matchLabel: string;
  catalogCode: string | null;
  catalogName: string | null;
  countedUnit: string;
  bookUnit: string | null;
  unitMismatch: boolean;
  note: string;
  locations: string[];
  ground: ZoneCompare;
  other: ZoneCompare;
};

const MATCH_LABEL: Record<MedicineMatch, string> = {
  exact: 'Khớp mã',
  near: 'Gần đúng — không tự sửa',
  missing: 'Chưa có mã',
};

export function foldUnit(unit: string): string {
  return foldKey(unit);
}

function foldName(value: string): string {
  return foldKey(value);
}

function ruleHits(rule: MedicineRule, line: CountLine): boolean {
  const barcode = foldName(line.barcode);
  const code = foldName(line.code);
  const name = foldName(line.name);
  if (barcode && rule.barcodes.some((item) => foldName(item) === barcode)) return true;
  if (code && rule.codes.some((item) => foldName(item) === code)) return true;
  if (name && rule.names.some((item) => foldName(item) === name)) return true;
  return false;
}

export function findMedicineRule(line: CountLine): MedicineRule | null {
  const hits = Q7_MEDICINE_RULES.filter((rule) => ruleHits(rule, line));
  if (!hits.length) return null;
  const barcode = foldName(line.barcode);
  const byBarcode = hits.find((rule) => barcode && rule.barcodes.some((item) => foldName(item) === barcode));
  return byBarcode || hits[0];
}

const SUPPLY_MARKERS = ['kim buom', 'kim tiem', 'kim luon', 'ong tiem', 'ong thong', 'bang thun', 'que test', 'bao toc', 'bang chan'];

function looksLikeSupply(name: string, code: string): boolean {
  const folded = `${foldLocationSafe(name)} ${foldLocationSafe(code)}`;
  return SUPPLY_MARKERS.some((marker) => folded.includes(marker));
}

function foldLocationSafe(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd');
}

function catalogThuocMatch(line: CountLine, catalog: SheetCatalogItem[]): SheetCatalogItem | null {
  if (looksLikeSupply(line.name, line.code)) return null;
  const name = foldName(line.name);
  const code = foldName(line.code);
  return (
    catalog.find((item) => {
      if (foldName(item.category) !== 'thuoc') return false;
      if (looksLikeSupply(item.name, item.code)) return false;
      return (name && foldName(item.name) === name) || (code && foldName(item.code) === code) || (name && foldName(item.code) === name);
    }) || null
  );
}

function emptyZone(action: ZoneCompare['action'], label: string): ZoneCompare {
  return {
    counted: false,
    outsideQty: 0,
    inCatalogQty: 0,
    countedQty: null,
    bookQty: null,
    diff: null,
    action,
    actionLabel: label,
  };
}

function actionFor(diff: number): ZoneCompare['action'] {
  if (Math.abs(diff) < 0.0005) return 'khop';
  return diff > 0 ? 'tang' : 'giam';
}

function actionLabel(action: ZoneCompare['action'], warehouse: string): string {
  if (action === 'tang') return `Tăng ${warehouse}`;
  if (action === 'giam') return `Giảm ${warehouse}`;
  if (action === 'khop') return 'Khớp';
  if (action === 'chua_kiem') return 'Chưa có dòng kiểm';
  return 'Không tự sửa';
}

function finishZone(opts: {
  outsideQty: number;
  inCatalogQty: number;
  hasLine: boolean;
  bookQty: number | null;
  canCorrect: boolean;
  warehouse: string;
}): ZoneCompare {
  if (!opts.hasLine) return emptyZone('chua_kiem', 'Chưa có dòng kiểm');
  const countedQty = opts.outsideQty + opts.inCatalogQty;
  if (!opts.canCorrect || opts.bookQty == null) {
    return {
      counted: true,
      outsideQty: opts.outsideQty,
      inCatalogQty: opts.inCatalogQty,
      countedQty,
      bookQty: opts.bookQty,
      diff: null,
      action: 'khong_sua',
      actionLabel: actionLabel('khong_sua', opts.warehouse),
    };
  }
  const diff = countedQty - opts.bookQty;
  const action = actionFor(diff);
  return {
    counted: true,
    outsideQty: opts.outsideQty,
    inCatalogQty: opts.inCatalogQty,
    countedQty,
    bookQty: opts.bookQty,
    diff,
    action,
    actionLabel: actionLabel(action, opts.warehouse),
  };
}

type Acc = {
  rule: MedicineRule;
  unit: string;
  outsideName: string;
  locations: Set<string>;
  groundOut: number;
  otherOut: number;
  groundIn: number;
  otherIn: number;
  groundSeen: boolean;
  otherSeen: boolean;
  floor2: boolean;
};

export function buildQ7MedicineComparison(input: {
  counts: CountLine[];
  catalog: SheetCatalogItem[];
  book: BookBalance[];
}): MedicineCompareRow[] {
  const catalogByCode = new Map(input.catalog.map((item) => [foldName(item.code), item]));
  const bookByCode = new Map(input.book.map((item) => [foldName(item.code), item]));
  const groups = new Map<string, Acc>();

  const ensure = (rule: MedicineRule, unit: string, name: string): Acc => {
    const key = `${rule.id}|${foldUnit(unit) || '-'}`;
    const prev = groups.get(key);
    if (prev) return prev;
    const created: Acc = {
      rule,
      unit: unit || '',
      outsideName: name,
      locations: new Set(),
      groundOut: 0,
      otherOut: 0,
      groundIn: 0,
      otherIn: 0,
      groundSeen: false,
      otherSeen: false,
      floor2: false,
    };
    groups.set(key, created);
    return created;
  };

  for (const line of input.counts) {
    if (!line.outside) continue;
    let rule = findMedicineRule(line);
    if (!rule) {
      const hit = catalogThuocMatch(line, input.catalog);
      if (!hit) continue;
      rule = {
        id: `catalog:${foldName(hit.code)}`,
        label: hit.name,
        match: 'exact',
        catalogCode: hit.code,
        note: 'Tên hoặc mã trùng thuốc trên DanhSach.',
        names: [],
        barcodes: [],
        codes: [],
      };
    }
    const acc = ensure(rule, line.unit, line.name || rule.label);
    const zone = classifyQ7Zone(line.location);
    if (zone === 'ground') {
      acc.groundOut += line.qty;
      acc.groundSeen = true;
    } else {
      acc.otherOut += line.qty;
      acc.otherSeen = true;
    }
    if (line.location) acc.locations.add(line.location);
    if (isQ7Floor2(line.location)) acc.floor2 = true;
  }

  const rows: MedicineCompareRow[] = [];
  for (const acc of groups.values()) {
    const catalog = acc.rule.catalogCode ? catalogByCode.get(foldName(acc.rule.catalogCode)) : undefined;
    const bookUnit = catalog?.unit || null;
    const unitMismatch = Boolean(bookUnit && acc.unit && foldUnit(bookUnit) !== foldUnit(acc.unit));
    const book = acc.rule.catalogCode ? bookByCode.get(foldName(acc.rule.catalogCode)) : undefined;

    if (acc.rule.match === 'exact' && acc.rule.catalogCode && !unitMismatch) {
      for (const line of input.counts) {
        if (line.outside) continue;
        if (foldName(line.code) !== foldName(acc.rule.catalogCode)) continue;
        if (foldUnit(line.unit) !== foldUnit(acc.unit)) continue;
        const zone = classifyQ7Zone(line.location);
        if (zone === 'ground') {
          acc.groundIn += line.qty;
          acc.groundSeen = true;
        } else {
          acc.otherIn += line.qty;
          acc.otherSeen = true;
        }
        if (line.location) acc.locations.add(line.location);
      }
    } else if (acc.rule.catalogCode && !unitMismatch) {
      for (const line of input.counts) {
        if (line.outside) continue;
        if (foldName(line.code) !== foldName(acc.rule.catalogCode)) continue;
        if (foldUnit(line.unit) !== foldUnit(acc.unit)) continue;
        const zone = classifyQ7Zone(line.location);
        if (zone === 'ground') {
          acc.groundIn += line.qty;
          acc.groundSeen = true;
        } else {
          acc.otherIn += line.qty;
          acc.otherSeen = true;
        }
      }
    }

    const canCorrect = acc.rule.match === 'exact' && !unitMismatch && Boolean(acc.rule.catalogCode);
    const noteParts = [acc.rule.note];
    if (unitMismatch) noteParts.push(`Lệch đơn vị: kiểm ${acc.unit || '—'}, phần mềm ${bookUnit}. Không cộng và không ra số sửa.`);
    if (acc.rule.match !== 'exact') noteParts.push('Không dùng dòng này để sửa tồn phần mềm khi chưa chốt mã.');
    if (acc.floor2) noteParts.push('Có dòng tầng 2, so với Kho Công Ty.');

    rows.push({
      key: `${acc.rule.id}|${foldUnit(acc.unit) || '-'}`,
      countedName: acc.outsideName || acc.rule.label,
      match: acc.rule.match,
      matchLabel: unitMismatch && acc.rule.match === 'exact' ? 'Lệch đơn vị — không tự sửa' : MATCH_LABEL[acc.rule.match],
      catalogCode: acc.rule.catalogCode,
      catalogName: catalog?.name || null,
      countedUnit: acc.unit,
      bookUnit,
      unitMismatch,
      note: noteParts.filter(Boolean).join(' '),
      locations: [...acc.locations].sort((a, b) => a.localeCompare(b, 'vi')),
      ground: finishZone({
        outsideQty: acc.groundOut,
        inCatalogQty: acc.groundIn,
        hasLine: acc.groundSeen,
        bookQty: book ? book.kho269A : acc.rule.catalogCode ? 0 : null,
        canCorrect,
        warehouse: 'Kho 269A',
      }),
      other: finishZone({
        outsideQty: acc.otherOut,
        inCatalogQty: acc.otherIn,
        hasLine: acc.otherSeen,
        bookQty: book ? book.khoCongTy : acc.rule.catalogCode ? 0 : null,
        canCorrect,
        warehouse: 'Kho Công Ty',
      }),
    });
  }

  const rank: Record<MedicineMatch, number> = { exact: 0, near: 1, missing: 2 };
  rows.sort((a, b) => rank[a.match] - rank[b.match] || a.countedName.localeCompare(b.countedName, 'vi'));
  return rows;
}

export function bookBalancesFromLichSu(
  rows: string[][],
  stores: { kho269A: string; khoCongTy: string } = { kho269A: 'Kho 269A', khoCongTy: 'Kho Công Ty' }
): BookBalance[] {
  const map = new Map<string, BookBalance>();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const store = String(row[1] || '').trim();
    const code = String(row[3] || '').trim();
    if (!code) continue;
    let qty = Number(String(row[6] || '').replace(/,/g, '').trim());
    if (!Number.isFinite(qty) || qty === 0) continue;
    const loai = foldKey(String(row[2] || ''));
    if (loai.includes('xuat') && qty > 0) qty = -qty;
    if (loai.includes('nhap') && qty < 0) qty = Math.abs(qty);
    const key = foldName(code);
    const prev = map.get(key) || { code, kho269A: 0, khoCongTy: 0 };
    if (store === stores.kho269A) prev.kho269A += qty;
    else if (store === stores.khoCongTy) prev.khoCongTy += qty;
    else continue;
    map.set(key, prev);
  }
  return [...map.values()];
}

export function catalogFromDanhSach(rows: string[][]): SheetCatalogItem[] {
  const items: SheetCatalogItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const code = String(row[0] || '').trim();
    const name = String(row[1] || '').trim();
    if (!code || !name) continue;
    items.push({
      code,
      name,
      unit: String(row[2] || '').trim(),
      category: String(row[3] || '').trim(),
    });
  }
  return items;
}
