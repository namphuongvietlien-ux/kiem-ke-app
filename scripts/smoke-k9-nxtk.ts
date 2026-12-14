import fs from 'fs';
import {
  parseNxtkWorkbook,
  buildNghiVanMap,
} from '../lib/nxtk-import';
import {
  applyThuocVattuDefaultNote,
  emptyLineNote,
  THUOC_VATTU_DEFAULT_GIAI_TRINH,
  fillBienBanTemplateWorkbook,
  loadBienBanTemplateBuffer,
  buildBienBanDetailRows,
} from '../lib/bien-ban-template';

async function main() {
  const buf = fs.readFileSync(
    '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA (2).xlsx'
  );
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const parsed = await parseNxtkWorkbook(ab, 'Kho Địa điểm kinh doanh Q7');
  console.log('NXTK', {
    sku: parsed.skuCount,
    rows: parsed.rowCount,
    period: parsed.period.slice(0, 80),
    warnings: parsed.warnings,
  });

  const ma0 = 'MTPCHI1037';
  const ma1 = Object.keys(parsed.byMa).find((m) => m !== ma0) || ma0;
  const rows = [
    { maHang: ma0, dvt: 'Túi', slHeThong: 999, slThucTe: 5, trangThai: 'Thiếu hàng' },
    { maHang: 'FAKE999', dvt: 'Cái', slHeThong: 10, slThucTe: 8, trangThai: 'Thiếu hàng' },
    {
      maHang: ma1,
      dvt: 'ZZZ',
      slHeThong: parsed.byMa[ma1].tonCuoiKy ?? 0,
      slThucTe: 1,
      trangThai: 'Thiếu hàng',
    },
  ];
  const nghi = buildNghiVanMap(rows, parsed.byMa, { [ma0]: ['Hộp'] });
  console.log('nghiVan', nghi);

  const n = applyThuocVattuDefaultNote(emptyLineNote('X', false), 'thuoc_vattu');
  if (n.giaiTrinhCh !== THUOC_VATTU_DEFAULT_GIAI_TRINH) throw new Error('auto giai trình failed');
  const n2 = applyThuocVattuDefaultNote(
    { ...emptyLineNote('X', false), giaiTrinhCh: 'đã sửa' },
    'thuoc_vattu'
  );
  if (n2.giaiTrinhCh !== 'đã sửa') throw new Error('preserve failed');
  console.log('auto lý do OK');

  const tpl = await loadBienBanTemplateBuffer();
  const details = buildBienBanDetailRows({
    mode: 'branch',
    rows: [
      {
        maHang: 'T1',
        tenHang: 'Thuốc A',
        dvt: 'Viên',
        slHeThong: 10,
        slThucTe: 8,
        chenhLech: -2,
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
    ],
    counts: [],
    productKindByMa: { T1: 'thuoc_vattu' },
  });
  const { workbook, fileName } = fillBienBanTemplateWorkbook({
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
      nguoiGiaiTrinh: 'Phuong',
      ngayGui: '',
      nguyenNhanChinh: '',
      bienPhap1: '',
      bienPhap2: '',
      bienPhap3: '',
      deXuatTrachNhiem: '',
    },
    details,
  });
  const K = workbook.Sheets['Chi tiết']['K2']?.v;
  const L = workbook.Sheets['Chi tiết']['L2']?.v;
  console.log('K9', fileName, { K, L });
  if (L !== THUOC_VATTU_DEFAULT_GIAI_TRINH) throw new Error('K9 L2 missing auto lý do');
  console.log('ALL SMOKE OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
