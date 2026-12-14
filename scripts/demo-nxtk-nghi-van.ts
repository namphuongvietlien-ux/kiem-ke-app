/**
 * Concrete demo: import NXTK → cột Nghi vấn on non-K9 report; K9 has no that column.
 * Usage: npx tsx scripts/demo-nxtk-nghi-van.ts
 */
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import {
  parseNxtkWorkbook,
  buildNghiVanMap,
  collectEnteredDvtsByMa,
  type NxtkAgg,
} from '../lib/nxtk-import';
import { buildReportWorkbook, type ExportReportRow, type ExportCountRow } from '../lib/export-report';
import {
  fillBienBanTemplateWorkbook,
  loadBienBanTemplateBuffer,
  buildBienBanDetailRows,
  emptyBienBanMeta,
} from '../lib/bien-ban-template';

const NXTK =
  '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA (2).xlsx';
const OUT_DIR = '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/media';
const STORE = 'Kho Địa điểm kinh doanh Q7';

function sampleReportFromNxtk(byMa: Record<string, NxtkAgg>): {
  rows: ExportReportRow[];
  counts: ExportCountRow[];
} {
  const skus = Object.values(byMa);
  // Mix: correct match, wrong HT, wrong DVT, missing in NXTK, entered DVT mismatch
  const pick = (i: number) => skus[i % skus.length];
  const a = pick(0);
  const b = pick(10);
  const c = pick(20);
  const d = pick(30);

  const rows: ExportReportRow[] = [
    {
      maHang: a.maHang,
      tenHang: a.tenHang,
      dvt: a.dvt,
      slHeThong: a.tonCuoiKy ?? 0,
      slThucTe: a.tonCuoiKy ?? 0,
      chenhLech: 0,
      trangThai: 'Khớp',
      daKiem: true,
      ngoaiDanhMuc: false,
      soLanDem: 1,
      soNguoiDem: 1,
      ghiChu: '',
      tonLucChot: null,
      chenhLechSoVoiChot: null,
      canDemLai: false,
    },
    {
      maHang: b.maHang,
      tenHang: b.tenHang,
      dvt: b.dvt,
      slHeThong: (b.tonCuoiKy ?? 0) + 17, // force tồn NXTK ≠ HT
      slThucTe: (b.tonCuoiKy ?? 0) + 5,
      chenhLech: -12,
      trangThai: 'Thiếu hàng',
      daKiem: true,
      ngoaiDanhMuc: false,
      soLanDem: 1,
      soNguoiDem: 1,
      ghiChu: '',
      tonLucChot: null,
      chenhLechSoVoiChot: null,
      canDemLai: false,
    },
    {
      maHang: c.maHang,
      tenHang: c.tenHang,
      dvt: 'ZZZ_SAI', // force sai ĐVT
      slHeThong: c.tonCuoiKy ?? 0,
      slThucTe: (c.tonCuoiKy ?? 0) - 1,
      chenhLech: -1,
      trangThai: 'Thiếu hàng',
      daKiem: true,
      ngoaiDanhMuc: false,
      soLanDem: 2,
      soNguoiDem: 1,
      ghiChu: '',
      tonLucChot: null,
      chenhLechSoVoiChot: null,
      canDemLai: false,
    },
    {
      maHang: d.maHang,
      tenHang: d.tenHang,
      dvt: d.dvt,
      slHeThong: d.tonCuoiKy ?? 0,
      slThucTe: d.tonCuoiKy ?? 0,
      chenhLech: 0,
      trangThai: 'Khớp',
      daKiem: true,
      ngoaiDanhMuc: false,
      soLanDem: 1,
      soNguoiDem: 1,
      ghiChu: '',
      tonLucChot: null,
      chenhLechSoVoiChot: null,
      canDemLai: false,
    },
    {
      maHang: 'NDM-DEMO-MISSING',
      tenHang: 'Mã demo không có trong NXTK',
      dvt: 'Cái',
      slHeThong: 3,
      slThucTe: 2,
      chenhLech: -1,
      trangThai: 'Thiếu hàng',
      daKiem: true,
      ngoaiDanhMuc: true,
      soLanDem: 1,
      soNguoiDem: 1,
      ghiChu: '',
      tonLucChot: null,
      chenhLechSoVoiChot: null,
      canDemLai: false,
    },
  ];

  const counts: ExportCountRow[] = [
    {
      time: '14/12/2026 09:00:00',
      location: 'Kệ A1',
      maHang: d.maHang,
      tenHang: d.tenHang,
      slHeThong: d.tonCuoiKy ?? 0,
      slThucTe: d.tonCuoiKy ?? 0,
      dvt: d.dvt,
      maVach: '',
      userName: 'Demo',
      isOutside: false,
      enteredQty: 1,
      enteredDvt: 'Hộp', // ĐVT nhập đếm lệch
      ratio: 10,
    },
  ];

  return { rows, counts };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const raw = fs.readFileSync(NXTK);
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

  console.log('=== 1) Import NXTK ===');
  const parsed = await parseNxtkWorkbook(ab, STORE);
  console.log(
    JSON.stringify(
      {
        store: STORE,
        storeInFile: parsed.storeLabelInFile,
        period: parsed.period,
        rowCount: parsed.rowCount,
        skuCount: parsed.skuCount,
        warnings: parsed.warnings,
      },
      null,
      2
    )
  );

  const { rows, counts } = sampleReportFromNxtk(parsed.byMa);
  const entered = collectEnteredDvtsByMa(counts);
  const nghiVanByMa = buildNghiVanMap(
    rows.map((r) => ({
      maHang: r.maHang,
      dvt: r.dvt,
      slHeThong: r.slHeThong,
      slThucTe: r.slThucTe,
      trangThai: r.trangThai,
    })),
    parsed.byMa,
    entered
  );

  const flagged = Object.entries(nghiVanByMa);
  console.log('\n=== 2) Nghi vấn on sample report rows ===');
  console.log(`flagged ${flagged.length} / ${rows.length} sample SKUs`);
  for (const [ma, text] of flagged) {
    const r = rows.find((x) => x.maHang === ma)!;
    console.log(`- ${ma} | HT=${r.slHeThong} ĐVT=${r.dvt} → ${text}`);
  }

  // Also scan: how many real NXTK SKUs would flag if HT were intentionally off by 1
  let mismatchIfOffByOne = 0;
  for (const a of Object.values(parsed.byMa).slice(0, 200)) {
    const m = buildNghiVanMap(
      [
        {
          maHang: a.maHang,
          dvt: a.dvt,
          slHeThong: (a.tonCuoiKy ?? 0) + 1,
          slThucTe: a.tonCuoiKy,
          trangThai: 'Thiếu hàng',
        },
      ],
      parsed.byMa
    );
    if (m[a.maHang]) mismatchIfOffByOne++;
  }
  console.log(
    `\n(sanity) among first 200 NXTK SKUs, HT=ton+1 flags tồn mismatch: ${mismatchIfOffByOne}/200`
  );

  console.log('\n=== 3) Non-K9 Excel has column Nghi vấn ===');
  const { workbook, fileName } = buildReportWorkbook({
    storeLabel: 'K9 Quận 7',
    session: {
      name: 'Demo NXTK',
      status: 'open',
      stockTakenAt: null,
      openedAt: new Date().toISOString(),
      closedAt: null,
    },
    rows,
    counts,
    summary: {
      totalRows: rows.length,
      counted: rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).length,
      uncounted: 0,
      match: rows.filter((r) => r.trangThai === 'Khớp').length,
      surplus: 0,
      shortage: rows.filter((r) => r.trangThai === 'Thiếu hàng').length,
      outside: rows.filter((r) => r.ngoaiDanhMuc).length,
      recount: 0,
      multiCount: 0,
      totalSurplusQty: 0,
      totalShortageQty: -13,
      hasCloseStock: false,
    },
    nghiVanByMa,
  });
  const daKiem = workbook.Sheets['DaKiem'];
  const aoa = XLSX.utils.sheet_to_json<string[]>(daKiem, { header: 1 }) as unknown as string[][];
  const headers = (aoa[0] || []).map(String);
  const hasNghi = headers.includes('Nghi vấn');
  console.log('DaKiem headers include Nghi vấn?', hasNghi, '→', headers.join(' | '));
  const outBaoCao = path.join(OUT_DIR, `demo-${fileName}`);
  XLSX.writeFile(workbook, outBaoCao);
  console.log('wrote', outBaoCao);

  console.log('\n=== 4) K9 biên bản mẫu has NO Nghi vấn column ===');
  const tpl = await loadBienBanTemplateBuffer();
  const details = buildBienBanDetailRows({ mode: 'branch', rows, counts, notesByKey: {} });
  const k9 = fillBienBanTemplateWorkbook({
    template: tpl,
    storeLabel: 'K9 Quận 7',
    storeCode: 'Q7',
    meta: { ...emptyBienBanMeta(), soBb: 'DEMO/BBKK-Q7', phamVi: 'Demo NXTK' },
    details,
  });
  const ct = k9.workbook.Sheets['Chi tiết'];
  const ctAoa = XLSX.utils.sheet_to_json<string[]>(ct, { header: 1 }) as unknown as string[][];
  const ctHeaders = (ctAoa[0] || []).map(String);
  const k9HasNghi = ctHeaders.some((h) => /nghi\s*v[aâ]n/i.test(h));
  console.log('K9 Chi tiết headers:', ctHeaders.join(' | '));
  console.log('K9 has Nghi vấn?', k9HasNghi);
  const outK9 = path.join(OUT_DIR, `demo-${k9.fileName}`);
  XLSX.writeFile(k9.workbook, outK9);
  console.log('wrote', outK9);

  const summaryPath = path.join(OUT_DIR, 'demo-nxtk-nghi-van-summary.json');
  fs.writeFileSync(
    summaryPath,
    JSON.stringify(
      {
        nxtk: {
          store: STORE,
          rowCount: parsed.rowCount,
          skuCount: parsed.skuCount,
          period: parsed.period,
        },
        sampleFlagged: flagged.map(([ma, text]) => ({ ma, text, ...rows.find((r) => r.maHang === ma) })),
        nonK9HasNghiVanColumn: hasNghi,
        k9HasNghiVanColumn: k9HasNghi,
        artifacts: { baoCao: outBaoCao, k9: outK9 },
      },
      null,
      2
    )
  );
  console.log('\nsummary →', summaryPath);
  if (!hasNghi) throw new Error('Expected Nghi vấn on BaoCao');
  if (k9HasNghi) throw new Error('K9 must NOT have Nghi vấn');
  if (flagged.length < 3) throw new Error('Expected several flagged sample rows');
  console.log('\nDEMO OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
