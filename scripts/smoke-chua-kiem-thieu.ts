import {
  buildBienBanDetailRows,
  fillBienBanTemplateWorkbook,
  khopKhoFromBienBanDetails,
  loadBienBanTemplateBuffer,
} from '../lib/bien-ban-template';
import { buildAnalysis } from '../lib/analysis-stats';
import { enrichReportRows } from '../lib/report-enrich';
import { buildMoneyVarRows } from '../lib/money-variance';
import { rowsFromExportData } from '../lib/misa-kiem-ke';
import type { ExportReportRow } from '../lib/export-report';

const base = (over: Partial<ExportReportRow> & Pick<ExportReportRow, 'maHang'>): ExportReportRow => ({
  tenHang: over.tenHang || over.maHang,
  dvt: 'Cái',
  slHeThong: 0,
  slThucTe: null,
  chenhLech: null,
  trangThai: 'Chưa kiểm',
  daKiem: false,
  ngoaiDanhMuc: false,
  soLanDem: 0,
  soNguoiDem: 0,
  ghiChu: '',
  tonLucChot: null,
  chenhLechSoVoiChot: null,
  canDemLai: false,
  ...over,
});

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const rows: ExportReportRow[] = [
    base({
      maHang: 'KHOP',
      slHeThong: 10,
      slThucTe: 10,
      chenhLech: 0,
      trangThai: 'Khớp',
      daKiem: true,
      soLanDem: 1,
    }),
    base({
      maHang: 'DU',
      slHeThong: 4,
      slThucTe: 6,
      chenhLech: 2,
      trangThai: 'Dư hàng',
      daKiem: true,
      soLanDem: 1,
    }),
    base({
      maHang: 'THIEU',
      slHeThong: 8,
      slThucTe: 5,
      chenhLech: -3,
      trangThai: 'Thiếu hàng',
      daKiem: true,
      soLanDem: 1,
    }),
    base({
      maHang: 'CHUA',
      slHeThong: 7,
      slThucTe: null,
      chenhLech: null,
      trangThai: 'Chưa kiểm',
      daKiem: false,
    }),
    base({
      maHang: 'T0',
      slHeThong: 0,
      trangThai: 'Chưa kiểm',
      daKiem: false,
      ghiChu: 'Tồn 0',
    }),
  ];

  const meta = {
    KHOP: { nhom: 'Thuốc', giaVon: 1000 },
    DU: { nhom: 'Thuốc', giaVon: 2000 },
    THIEU: { nhom: 'Hàng hóa', giaVon: 500 },
    CHUA: { nhom: 'Hàng hóa', giaVon: 300 },
    T0: { nhom: 'Hàng hóa', giaVon: 100 },
  };
  const enriched = enrichReportRows(rows, { meta });
  const snap = buildAnalysis(enriched);

  assert(snap.kpis.uncounted === 1, `uncounted KPI ${snap.kpis.uncounted}`);
  assert(snap.kpis.counted === 3, `counted ${snap.kpis.counted}`);
  assert(snap.kpis.match === 2, `match includes tồn 0 chưa kiểm, got ${snap.kpis.match}`);
  assert(snap.kpis.surplus === 1, `surplus ${snap.kpis.surplus}`);
  assert(snap.kpis.shortage === 2, `shortage counted+uncounted ${snap.kpis.shortage}`);
  assert(snap.kpis.shortageQty === 10, `shortage qty 3+7=${snap.kpis.shortageQty}`);
  assert(snap.kpis.shortageValue === 3 * 500 + 7 * 300, `shortage value ${snap.kpis.shortageValue}`);
  assert(snap.khopKho.match.value === 10 * 1000 + 0 * 100, `khop value ${snap.khopKho.match.value}`);
  assert(snap.khopKho.uncountedAsShortage === 1, 'uncounted as shortage');
  assert(snap.khopKho.uncountedAsShortageQty === 7, 'uncounted qty');
  assert(snap.allDiffRows.some((r) => r.maHang === 'CHUA' && r.chenhLech === -7), 'CHUA in diff');
  assert(!snap.statusBars.some((s) => s.name === 'Chưa kiểm'), 'pie folds chưa kiểm into thiếu');

  const thieuVal = snap.statusValueRows.find((s) => s.name === 'Thiếu hàng');
  assert(thieuVal?.sku === 2, `value table thiếu sku ${thieuVal?.sku}`);
  assert(thieuVal?.qty === 5, `value table thiếu SL thực tế 5+0=${thieuVal?.qty}`);
  assert(thieuVal?.value === 5 * 500 + 0, `value table thiếu tiền ${thieuVal?.value}`);

  const moneyDefault = buildMoneyVarRows(enriched);
  assert(!moneyDefault.some((r) => r.maHang === 'CHUA'), 'cấn trừ mặc định bỏ chưa kiểm');
  const moneyAna = buildMoneyVarRows(enriched, { includeUncountedAsShortage: true });
  const chuaMoney = moneyAna.find((r) => r.maHang === 'CHUA');
  assert(chuaMoney?.slLech === -7 && chuaMoney.lechTien === -2100, 'phân tích tiền chưa kiểm');

  const transfer = rowsFromExportData(rows, [], { onlyDiff: true });
  assert(!transfer.rows.some((r) => r.maHang === 'CHUA'), 'Q7 transfer vẫn bỏ chưa kiểm');

  const details = buildBienBanDetailRows({
    mode: 'branch',
    rows,
    counts: [],
    giaVonByMa: {
      KHOP: 1000,
      DU: 2000,
      THIEU: 500,
      CHUA: 300,
      T0: 100,
    },
  });
  const chua = details.find((d) => d.maHang === 'CHUA');
  assert(chua?.tonThucTe === 0 && chua.chuaKiem, 'K9 A=0 cho chưa kiểm');
  const recap = khopKhoFromBienBanDetails(details);
  assert(recap.shortage.skus === 2 && recap.shortage.qty === 10, 'K9 recap thiếu');
  assert(recap.match.value === 10000, `K9 khớp tiền ${recap.match.value}`);

  const tpl = await loadBienBanTemplateBuffer();
  const { workbook } = fillBienBanTemplateWorkbook({
    template: tpl,
    storeLabel: 'K9 Quận 7',
    storeCode: 'Q7',
    meta: {
      soBb: '1/BBKK-Q7',
      diaChi: 'x',
      ngayKiem: '1/1/2026',
      gioKiem: '',
      phamVi: 'Toàn CH',
      cutOff: '',
      chungTuCuoi: '',
      tenGiamSat: '',
      tenQlCh: '',
      tenNvKiem: '',
      tenKetoan: '',
      nguoiGiaiTrinh: '',
      ngayGui: '',
      nguyenNhanChinh: '',
      bienPhap1: '',
      bienPhap2: '',
      bienPhap3: '',
      deXuatTrachNhiem: '',
    },
    details,
  });
  const ct = workbook.Sheets['Chi tiết'];
  const chuaRow = details.findIndex((d) => d.maHang === 'CHUA') + 2;
  assert(ct[`F${chuaRow}`]?.v === 0, `K9 F chưa kiểm = 0, got ${ct[`F${chuaRow}`]?.v}`);
  assert(String(ct[`J${chuaRow}`]?.f || '').includes('Chưa đếm'), 'giữ công thức J');

  console.log('SMOKE chưa kiểm = thiếu OK', {
    shortage: snap.kpis.shortage,
    shortageQty: snap.kpis.shortageQty,
    shortageValue: snap.kpis.shortageValue,
    matchValue: snap.khopKho.match.value,
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
