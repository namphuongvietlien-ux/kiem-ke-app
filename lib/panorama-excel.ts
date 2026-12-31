import * as XLSX from 'xlsx';
import { countedSharePercent } from '@/lib/counted-share';
import type { PanoramaReport } from '@/lib/panorama-report';
import type { VarianceLine } from '@/lib/panorama-variance';

const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '' : Math.round(n));

function varianceRows(lines: VarianceLine[]) {
  return lines.map((l) => ({
    'Chi nhánh': l.storeShort,
    'Mã hàng': l.maHang,
    'Tên hàng': l.tenHang,
    'ĐVT': l.dvt,
    'Đã kiểm': l.counted,
    'Tồn kho PM': l.warehouseQty,
    'Chênh SL': l.chenh,
    'Giá vốn': l.giaVon ?? '',
    'Giá bán (MISA)': l.giaBan ?? '',
    'Bỏ khỏi tổng tiền (GV>GB)': l.excludedCostAboveSale ? 'Có' : '',
    'Chênh tiền (Giá vốn)': money(l.chenhAmount),
  }));
}

function sheetName(base: string) {
  return base.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
}

export function buildPanoramaWorkbook(report: PanoramaReport): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const tomTat: (string | number)[][] = [
    ['Phân tích tổng hợp toàn cảnh kiểm kê', '', '', ''],
    [
      'Ngày làm báo cáo',
      report.reportDateLabel,
      '',
      'Giải thích cột và nguồn: xem sheet «Huong dan»',
    ],
    [
      'Chưa ghi',
      'Không ghi điều chỉnh tồn vào Google Sheet, Apps Script hay app',
      '',
      '',
    ],
    [],
    ['Chỉ số', 'Giá trị', 'Đơn vị', 'Ghi chú ngắn'],
    [
      'Số mã trong danh mục tại Q7 đã kiểm',
      report.q7CountedSku,
      'mã',
      'Đếm trong phiên kiểm Q7',
    ],
    ['Số mã trong danh mục tại Q7 chưa kiểm', report.q7UncountedSku, 'mã', ''],
    [
      '% tổng số mã đã đếm (Q7)',
      countedSharePercent(report.q7CountedSku, report.q7UncountedSku) ?? '',
      '%',
      'Số mã đã đếm chia tổng số mã của đợt',
    ],
    [
      'Số mã tại Q7 đã kiểm khớp tồn phần mềm lúc chốt tồn',
      report.q7MatchSku ?? '',
      'mã',
      'Gồm cả ngoài danh mục nếu đã đếm',
    ],
    [
      'Số mã tại Q7 đã kiểm còn lệch so với tồn phần mềm lúc chốt tồn',
      report.q7DiffSku ?? '',
      'mã',
      'Gồm cả ngoài danh mục nếu đã đếm',
    ],
    [],
    ['Tổng hợp chênh so tồn vận hành (Giá vốn)', '', '', report.priceNote],
    [
      'Dòng loại trừ khỏi tổng tiền (Giá vốn > Giá bán)',
      report.excludedLineCount,
      'dòng',
      money(report.excludedAmountTotal),
    ],
    [
      'Chi nhánh',
      'Dư SL',
      'Dư tiền',
      'Thiếu SL',
      'Thiếu tiền',
      '% thiếu tiền / tồn tiền PM',
      'TB doanh thu/tháng',
      'Thiếu tiền ≈ bao nhiêu tháng bán',
      'Mã lệch thiếu Giá vốn',
      'Dòng bỏ tiền (GV>GB)',
      'Tiền đã bỏ (GV>GB)',
    ],
  ];

  for (const b of report.branchSummaries) {
    tomTat.push([
      b.storeShort,
      Math.round(b.surplusQty),
      money(b.surplusAmount),
      Math.round(b.shortageQty),
      money(b.shortageAmount),
      b.pctShortageAmountOfStock != null ? Math.round(b.pctShortageAmountOfStock * 10) / 10 : '',
      b.avgMonthlySales != null ? money(b.avgMonthlySales) : b.salesNote || '—',
      b.shortageVsAvgSalesMonths != null ? Math.round(b.shortageVsAvgSalesMonths * 100) / 100 : '',
      b.noPriceSku,
      b.excludedFromMoneyLines,
      money(b.excludedFromMoneyAmount),
    ]);
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tomTat), sheetName('Tom tat'));

  const huongDan = [
    ['Huong dan doc bao cao'],
    ['Cot «Chênh SL»', 'Số đã kiểm (đã trừ bán dư nếu có) trừ tồn phần mềm vận hành; nếu không đọc được tồn PM thì dùng tồn phần mềm lúc chốt tồn.'],
    ['Cot tien', report.priceNote],
    ['Doanh thu trung binh', `${report.salesMeta.periodHeader}. ${report.salesMeta.amountBasis} ${report.salesMeta.note}`],
    ['Nguyen nhan', 'Sheet Nguyen nhan: tan suat theo phan loai; muc «suy luan» khong phai bien ban da ky.'],
    ['Nguon API', 'https://kiem-ke-app-mauve.vercel.app — /api/q7-discrepancy, /api/panorama-report, /api/progress'],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(huongDan), sheetName('Huong dan'));

  const tomTatKho = [
    [
      'Chi nhánh',
      'Đợt',
      'Đã kiểm mã',
      'Chưa kiểm',
      'Tồn PM SL',
      'Tồn PM tiền (Giá vốn)',
      'Mã tồn chưa Giá vốn',
      'Mã tồn bỏ tiền (GV>GB)',
      'Dư SL',
      'Thiếu SL',
      'Dư tiền',
      'Thiếu tiền',
      'Mã lệch chưa Giá vốn',
      'Dòng bỏ tiền (GV>GB)',
      'Tiền đã bỏ (GV>GB)',
      '% thiếu tiền/tồn tiền',
    ],
    ...report.branchSummaries.map((b) => [
      b.storeShort,
      b.sessionId,
      b.countedSku,
      b.uncountedSku,
      Math.round(b.warehouseStockQty),
      money(b.warehouseStockAmount),
      b.warehouseNoPriceSku,
      b.warehouseExcludedCostAboveSaleSku,
      Math.round(b.surplusQty),
      Math.round(b.shortageQty),
      money(b.surplusAmount),
      money(b.shortageAmount),
      b.noPriceSku,
      b.excludedFromMoneyLines,
      money(b.excludedFromMoneyAmount),
      b.pctShortageAmountOfStock != null ? Math.round(b.pctShortageAmountOfStock * 10) / 10 : '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tomTatKho), sheetName('Chenh vs ton PM'));

  const banHang = [
    ['Chi nhánh', 'Số tháng có dữ liệu', 'Từ tháng', 'Đến tháng', 'Tổng doanh thu', 'TB tháng', 'Ghi chú'],
    ...report.branchSummaries.map((b) => [
      b.storeShort,
      b.salesMonthCount || '',
      b.salesRange?.split(' → ')[0] || '',
      b.salesRange?.split(' → ')[1] || '',
      b.salesTotalRevenue != null ? money(b.salesTotalRevenue) : '',
      b.avgMonthlySales != null ? money(b.avgMonthlySales) : '',
      b.salesNote || report.salesMeta.note,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(banHang), sheetName('Ban hang TB thang'));

  const causes = [
    ['Nguyên nhân / phân loại', 'Số lượt (mã hoặc dòng)', 'Loại', 'Ghi chú'],
    ...report.causes.map((c) => [c.cause, c.count, c.kind === 'inferred' ? 'Suy luận' : 'Ghi nhận', c.note]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(causes), sheetName('Nguyen nhan'));

  const excluded = report.excludedMoneyLines.map((e) => ({
    'Chi nhánh': e.storeShort,
    'Mã hàng': e.maHang,
    'Tên hàng': e.tenHang,
    'ĐVT đếm': e.dvt,
    'ĐVT MISA': e.misaDvtMatched ?? '',
    'Hướng': e.direction === 'shortage' ? 'Thiếu' : 'Dư',
    'SL': e.qty,
    'Giá vốn': e.giaVon,
    'Giá bán': e.giaBan,
    'Tiền loại trừ': money(e.excludedAmount),
  }));
  if (excluded.length) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(excluded), sheetName('Bo khoi tong tien'));
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(varianceRows(report.top50QtyOverall)), sheetName('Top50 SL toan he'));

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(varianceRows(report.top50AmountOverall)),
    sheetName('Top50 tien toan he')
  );

  for (const [store, bucket] of Object.entries(report.varianceByStore)) {
    const slug = store.replace(/K9 /, '').replace(/\s/g, '');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(varianceRows(bucket.shortage)), sheetName(`Thieu ${slug}`));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(varianceRows(bucket.surplus)), sheetName(`Du ${slug}`));
    const q = report.top50QtyByStore[store] || [];
    const a = report.top50AmountByStore[store] || [];
    if (q.length)
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(varianceRows(q)), sheetName(`Top50 SL ${slug}`));
    if (a.length)
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(varianceRows(a)), sheetName(`Top50 tien ${slug}`));
  }

  return wb;
}