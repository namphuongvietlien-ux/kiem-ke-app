import type { PanoramaReport } from '@/lib/panorama-report';

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('vi-VN');
const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : `${Math.round(n).toLocaleString('vi-VN')} đ`;

export function buildPanoramaMarkdown(report: PanoramaReport): string {
  const lines: string[] = [];
  lines.push('# Phân tích tổng hợp toàn cảnh kiểm kê');
  lines.push('');
  lines.push(
    `Báo cáo làm mới **${report.reportDateLabel}** (giờ Việt Nam) từ app [https://kiem-ke-app-mauve.vercel.app](https://kiem-ke-app-mauve.vercel.app). Chỉ đọc. Không ghi điều chỉnh tồn vào Google Sheet, Apps Script hay app.`
  );
  lines.push('');
  lines.push(`File Excel kèm theo: \`docs/phan-tich-tong-hop-toan-canh.xlsx\`. ${report.priceNote}`);
  lines.push('');
  lines.push('## 1. Tóm tắt theo chi nhánh (đến K9 Quận 7)');
  lines.push('');
  lines.push(
    'Chênh lệch so **tồn phần mềm vận hành** (ưu tiên tồn PM; không có thì dùng tồn sổ đợt). Tiền theo **giá nhập**. Mã không có giá nhập vẫn tính số lượng; cột tiền bỏ qua các dòng đó.'
  );
  lines.push('');
  lines.push(
    '| Chi nhánh | Chênh thiếu SL | Chênh thiếu tiền (giá nhập) | % thiếu tiền / tồn tiền PM | TB doanh thu/tháng | Thiếu tiền / TB tháng | Ghi chú giá |'
  );
  lines.push('|---|---:|---:|---:|---:|---:|---|');
  for (const b of report.branchSummaries) {
    const pct =
      b.pctShortageAmountOfStock != null ? `${Math.round(b.pctShortageAmountOfStock * 10) / 10}%` : '—';
    const sales = b.avgMonthlySales != null ? money(b.avgMonthlySales) : '—';
    const months =
      b.shortageVsAvgSalesMonths != null ? String(Math.round(b.shortageVsAvgSalesMonths * 100) / 100) : '—';
    lines.push(
      `| ${b.storeShort} | ${fmt(-b.shortageQty)} | ${money(b.shortageAmount)} | ${pct} | ${sales} | ${months} | thiếu giá nhập: ${b.noPriceSku} mã lệch |`
    );
  }
  lines.push('');
  lines.push('### Nguồn doanh thu trung bình');
  lines.push('');
  lines.push(`- ${report.salesMeta.periodHeader}`);
  lines.push(`- ${report.salesMeta.amountBasis}`);
  lines.push(`- ${report.salesMeta.note}`);
  lines.push(
    '- Chi nhánh **K9 Quận 4 Cũ** có doanh thu đến 11/2026 (chưa có tháng 12 trong file). Tháng 1–6/2026 không có dòng bán trong các file đã nộp.'
  );
  lines.push('');
  lines.push('## 2. Nguyên nhân / phân loại (theo tần suất)');
  lines.push('');
  lines.push(
    'Thống kê dưới đây **không** thay biên bản đã ký. Các dòng «Suy luận» lấy từ phân loại hệ thống (việc còn lại Q7, vật tư, đơn xuất khi tồn 0).'
  );
  lines.push('');
  lines.push('| Thứ tự | Phân loại | Số đếm | Loại |');
  lines.push('|---:|---|---:|---|');
  report.causes.forEach((c, i) => {
    lines.push(`| ${i + 1} | ${c.cause} | ${c.count} | ${c.kind === 'inferred' ? 'Suy luận' : 'Ghi nhận'} |`);
  });
  lines.push('');
  lines.push('## 3. Tiến độ và mã tại Q7 (diễn giải dễ đọc)');
  lines.push('');
  lines.push(`- **Số mã trong danh mục tại Q7 đã kiểm:** ${fmt(report.q7CountedSku)}`);
  lines.push(`- **Số mã trong danh mục tại Q7 chưa kiểm:** ${fmt(report.q7UncountedSku)}`);
  lines.push(
    `- **% số lượng mã đã kiểm theo tiến độ:** ${report.q7ProgressPercent ?? '—'}% (tỷ lệ mã còn tồn dương trong ảnh đợt đã có số đếm)`
  );
  lines.push(`- **Số mã tại Q7 đã kiểm khớp tồn sổ đợt:** ${fmt(report.q7MatchSku)} (gồm ngoài danh mục nếu đã đếm)`);
  lines.push(`- **Số mã tại Q7 đã kiểm còn lệch so với tồn sổ đợt:** ${fmt(report.q7DiffSku)}`);
  lines.push('');
  lines.push('## 4. Top 50 và sheet thiếu/dư');
  lines.push('');
  lines.push(
    'Excel có sheet **Thiếu** / **Dư** riêng từng chi nhánh và toàn hệ thống, kèm **Top 50** theo |chênh lệch số lượng| và theo |chênh lệch tiền| (giá nhập).'
  );
  lines.push('');
  lines.push('## 5. Các phần giữ từ phân tích trước');
  lines.push('');
  lines.push(
    'Điều chuyển Q7, thuốc ngoài danh mục, tồn Q4 cũ 178 Hoàng Diệu, đưa tồn chưa kiểm về 0 (phân tích, không ghi tồn), và tồn Molnup vẫn được ghi trong Excel sheet chuyên đề và tài liệu `docs/bao-cao-ton-chua-kiem-ve-0.md`, `internal/q4-cu-ton.md`.'
  );
  lines.push('');
  lines.push('## 6. Quy trình chuẩn');
  lines.push('');
  lines.push(
    'Xem `public/tai-lieu/quy-trinh-kiem-ke-chuan.md` (và bản tải trên app) — thay slide quy trình cũ, có đánh dấu vai trò chờ xác nhận.'
  );
  return lines.join('\n');
}