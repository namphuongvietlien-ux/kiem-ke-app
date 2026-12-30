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
    `Kính gửi Ban giám đốc và các bộ phận liên quan,`
  );
  lines.push('');
  lines.push(
    `Báo cáo làm mới **${report.reportDateLabel}** (giờ Việt Nam) từ app [https://kiem-ke-app-mauve.vercel.app](https://kiem-ke-app-mauve.vercel.app). Chỉ đọc — không ghi điều chỉnh tồn vào Google Sheet, Apps Script hay app.`
  );
  lines.push('');
  lines.push(`File Excel kèm theo: \`docs/phan-tich-tong-hop-toan-canh.xlsx\`. ${report.priceNote}`);
  lines.push('');
  lines.push(report.priceSearchNote);
  lines.push('');

  lines.push('## 1. Kiểm kê đang ở đâu');
  lines.push('');
  lines.push('Trạng thái đợt và tiến độ đọc trực tiếp từ database (cùng nguồn với `/api/progress` cho Q7).');
  lines.push('');
  lines.push('| Chi nhánh | Đợt | Trạng thái đợt | Mã đã kiểm (danh mục) | Mã chưa kiểm | Ghi chú |');
  lines.push('|---|---:|---|---:|---:|---|');
  for (const s of report.storeSessions) {
    const progress =
      s.storeShort === 'K9 Quận 7' && report.q7ProgressPercent != null
        ? `${report.q7ProgressPercent}% tiến độ (mã còn tồn dương đã có số đếm)`
        : s.sessionId === 0
          ? '—'
          : 'Xem % trên app kho tương ứng';
    lines.push(
      `| ${s.storeShort} | ${s.sessionId || '—'} | ${s.sessionStatus} | ${fmt(s.countedSku)} | ${fmt(s.uncountedSku)} | ${progress} |`
    );
  }
  lines.push('');
  lines.push(
    `Tại **K9 Quận 7** (đợt mở): đã kiểm **${fmt(report.q7CountedSku)}** mã danh mục, còn **${fmt(report.q7UncountedSku)}** mã chưa kiểm. ` +
      `So với **tồn chụp lúc mở đợt**: **${fmt(report.q7MatchSku)}** mã khớp, **${fmt(report.q7DiffSku)}** mã lệch (gồm ngoài danh mục nếu đã đếm).`
  );
  lines.push('');
  if (report.missingStores.length) {
    lines.push(`Các kho chưa có đợt trên app (ngoài Q4 cũ đã mô tả riêng): ${report.missingStores.join(', ')}.`);
    lines.push('');
  }

  lines.push('## 2. Chênh lệch theo chi nhánh (so tồn phần mềm vận hành)');
  lines.push('');
  lines.push(
    'Công thức: **số đã kiểm** (đã trừ bán dư nếu có) **− tồn PM**; nếu không đọc được tồn PM thì dùng **tồn chụp lúc mở đợt**. Thiếu/dư tách riêng. Cột tiền dùng **Giá vốn** MISA đúng ĐVT (không dùng giá bán). Dòng **Giá vốn > Giá bán** cùng ĐVT: giữ SL thiếu/dư, **bỏ tiền** khỏi tổng (không thay bằng giá bán).'
  );
  lines.push('');
  lines.push(
    `Tổng **${report.excludedLineCount}** dòng loại trừ khỏi tổng tiền — giá trị Giá vốn tương ứng **${money(report.excludedAmountTotal)}** (chi tiết sheet «Bo khoi tong tien» trong Excel).`
  );
  lines.push('');
  lines.push(
    '| Chi nhánh | Dư SL | Dư tiền (GV) | Thiếu SL | Thiếu tiền (GV) | % thiếu GV / tồn GV PM | TB doanh thu/tháng | Thiếu GV / TB tháng | Mã lệch thiếu GV | Dòng bỏ tiền |'
  );
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const b of report.branchSummaries) {
    const pct =
      b.pctShortageAmountOfStock != null ? `${Math.round(b.pctShortageAmountOfStock * 10) / 10}%` : '—';
    const sales = b.avgMonthlySales != null ? money(b.avgMonthlySales) : b.salesNote || '—';
    const months =
      b.shortageVsAvgSalesMonths != null ? String(Math.round(b.shortageVsAvgSalesMonths * 100) / 100) : '—';
    lines.push(
      `| ${b.storeShort} | ${fmt(b.surplusQty)} | ${money(b.surplusAmount)} | ${fmt(b.shortageQty)} | ${money(b.shortageAmount)} | ${pct} | ${sales} | ${months} | ${b.noPriceSku} | ${b.excludedFromMoneyLines} |`
    );
  }
  lines.push('');
  if (report.unitPriceAudit?.length) {
    for (const u of report.unitPriceAudit) {
      lines.push(
        `Đối chiếu ĐVT đếm **${u.maHang}**: đơn vị trên phiên kiểm «${u.countDvt}», đơn vị MISA khớp «${u.misaDvt}».`
      );
    }
    lines.push('');
  }
  lines.push('### Doanh thu trung bình (so sánh với thiếu tiền)');
  lines.push('');
  lines.push(`- ${report.salesMeta.periodHeader}`);
  lines.push(`- ${report.salesMeta.amountBasis}`);
  lines.push(`- ${report.salesMeta.note}`);
  lines.push(
    '- **K9 Quận 4 Cũ**: có doanh thu trong sổ đến **11/2026**; tháng 12 chưa có trong file; tháng 1–6/2026 không có dòng bán trong ba file đã nộp.'
  );
  lines.push('');

  lines.push('## 3. Nguyên nhân / phân loại (theo tần suất)');
  lines.push('');
  lines.push(
    'Thống kê **không** thay biên bản đã ký. Cột «Loại»: **Ghi nhận** chỉ khi có lý do trong biên bản/dữ liệu ký; còn lại ghi **Suy luận** (hệ thống suy từ việc còn lại Q7, vật tư, đơn xuất khi tồn 0). **Không** liệt kê «khớp tồn» như một nguyên nhân.'
  );
  lines.push('');
  lines.push('| Thứ tự | Phân loại | Số đếm | Loại | Ghi chú ngắn |');
  lines.push('|---:|---|---:|---|---|');
  report.causes.forEach((c, i) => {
    const kind = c.kind === 'inferred' ? 'Suy luận' : 'Ghi nhận';
    lines.push(`| ${i + 1} | ${c.cause} | ${c.count} | ${kind} | ${c.note} |`);
  });
  lines.push('');

  lines.push('## 4. Tiến độ và đối chiếu tại K9 Quận 7');
  lines.push('');
  lines.push(`- **Số mã danh mục đã kiểm tại Q7:** ${fmt(report.q7CountedSku)}`);
  lines.push(`- **Số mã danh mục chưa kiểm tại Q7:** ${fmt(report.q7UncountedSku)}`);
  lines.push(
    `- **Tiến độ (% mã còn tồn dương đã có số đếm):** ${report.q7ProgressPercent ?? '—'}%`
  );
  lines.push(
    `- **Số mã đã kiểm khớp tồn chụp lúc mở đợt:** ${fmt(report.q7MatchSku)}`
  );
  lines.push(
    `- **Số mã đã kiểm còn lệch so với tồn chụp lúc mở đợt:** ${fmt(report.q7DiffSku)}`
  );
  lines.push('');
  lines.push(
    'Phần việc còn lại tại Q7 (hóa đơn nhập, giảm tồn, kiểm tiếp, đối chiếu xuất…) nằm trong sheet **Nguyên nhân** của Excel và API `/api/q7-discrepancy` — mục 3 trên là thống kê tần suất, không phải danh sách từng mã.'
  );
  lines.push('');

  lines.push('## 5. Điều chuyển Q7 và chỉnh sổ (tóm tắt từ phân tích hiện tại)');
  lines.push('');
  lines.push(`Quy tắc đang dùng: ${report.plan?.rule || report.followup.remainingRule}`);
  lines.push('');
  if (report.plan?.branches?.length) {
    lines.push('| Chi nhánh | Dư SL (đã kiểm) | Thiếu SL | Q7 → chi nhánh (SL) | Chi nhánh → Q7 (SL) |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const row of report.plan.branches) {
      lines.push(
        `| ${row.storeShort} | ${fmt(row.surplusQty)} | ${fmt(row.shortageQty)} | ${fmt(row.q7ToCnQty)} | ${fmt(row.cnToQ7Qty)} |`
      );
    }
    lines.push('');
  }
  lines.push(
    'Chi tiết giá trị điều chuyển, phần còn lại không chuyển được, và phương án tăng/giảm sổ Q7 sau điều chuyển: xem `docs/bao-cao-chenh-lech-q7.md` và trang **Chênh lệch Q7** trên app (số lượng cập nhật theo từng lần làm mới API).'
  );
  lines.push('');

  lines.push('## 6. Thuốc ngoài danh mục và giá trị tồn thực tế (Q7)');
  lines.push('');
  lines.push(
    'Thuốc ngoài danh mục chỉ áp đợt Kho Địa điểm kinh doanh Q7: tầng trệt so **Kho 269A**; tầng 2 và khu còn lại so **Kho Công Ty**. Báo cáo chuyên đề: `docs/thuoc-ngoai-danh-muc.md`, trang `/chenh-lech-q7`.'
  );
  lines.push('');
  const inv = report.followup.inventory;
  if (inv?.length) {
    lines.push('| Chi nhánh | Giá trị tồn đếm trong danh mục (tham khảo) | Nguồn giá API chênh lệch |');
    lines.push('|---|---:|---|');
    for (const row of inv) {
      lines.push(`| ${row.storeShort} | ${money(row.totalValue)} | ${row.priceSource} |`);
    }
    lines.push('');
    lines.push(
      'Lưu ý: bảng trên dùng nguồn giá trong `followup.inventory` của API chênh lệch (có thể là giá bán khi vốn trống). **Mục 2** dùng **Giá vốn** MISA theo ĐVT và quy tắc loại trừ Giá vốn > Giá bán.'
    );
    lines.push('');
  }

  lines.push('## 7. Tồn chưa kiểm đưa về 0 (phân tích, không ghi tồn)');
  lines.push('');
  lines.push(
    'Báo cáo `docs/bao-cao-ton-chua-kiem-ve-0.md` mô tả kịch bản đưa các mã **chưa kiểm** về 0 trên sổ chỉ để phân tích — **không** tự động ghi điều chỉnh PM. Thực hiện điều chỉnh chỉ khi có quyết định và quyền (「Chờ xác nhận」 trong quy trình).'
  );
  lines.push('');

  const q4 = report.q4CuLeftover;
  lines.push('## 8. K9 Quận 4 Cũ — 178 Hoàng Diệu (tồn sót sổ)');
  lines.push('');
  lines.push(`Ngày đọc: ${q4.readDateLabel}. ${q4.note}`);
  lines.push('');
  lines.push('| Chỉ số | Giá trị |');
  lines.push('|---|---:|');
  lines.push(`| Mã tồn sổ khác 0 | ${q4.skuNonZero} |`);
  lines.push(`| Tổng số lượng (mỗi mã một lần) | ${fmt(q4.totalQty)} |`);
  lines.push(`| Tồn dương | ${fmt(q4.positiveQty)} trên ${q4.positiveSku} mã |`);
  lines.push(`| Tồn âm | ${fmt(q4.negativeQty)} trên ${q4.negativeSku} mã |`);
  lines.push('');
  lines.push(
    'Chi tiết từng mã: `internal/q4-cu-ton.md` trong kho tài liệu dự án. Báo cáo này **không** ghi tồn, **không** chuyển kho.'
  );
  lines.push('');

  lines.push('## 9. Top 50 và Excel chi tiết');
  lines.push('');
  lines.push(
    'File Excel có sheet **Thiếu** / **Dư** theo chi nhánh, **Top 50** theo |chênh lệch số lượng| và |chênh lệch tiền (Giá vốn)|, **Bo khoi tong tien**, **Chenh vs ton PM**, **Ban hang TB thang**, **Nguyen nhan**. Sheet **Tom tat** cột «Ghi chú» dẫn sang **Huong dan**.'
  );
  lines.push('');

  lines.push('## 10. Quy trình chuẩn');
  lines.push('');
  lines.push(
    'Văn bản quy trình trình ký: `public/tai-lieu/quy-trinh-kiem-ke-chuan.md` (tải trên app). Vai trò chưa ban hành được ghi **「Chờ xác nhận」**; không gán tên cá nhân khi chưa được xác nhận.'
  );
  lines.push('');
  lines.push('## Tài liệu liên quan (giữ nguyên)');
  lines.push('');
  lines.push('- `docs/bao-cao-chenh-lech-q7.md` / `.xlsx`');
  lines.push('- `docs/chi-nhanh-tra-ve-q7.md` / `.xlsx`');
  lines.push('- `docs/thuoc-ngoai-danh-muc.md`');
  lines.push('- `docs/bao-cao-ton-chua-kiem-ve-0.md`');

  return lines.join('\n');
}