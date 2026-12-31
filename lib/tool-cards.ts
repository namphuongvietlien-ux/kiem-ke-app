export type ToolCard = {
  href: string;
  label: string;
  groupId: string;
  summary: string;
  who: string;
  when: string;
  steps: string[];
};

export type ToolGroup = {
  id: string;
  label: string;
  hint: string;
  cards: ToolCard[];
};

/** Thẻ chức năng hiện có, gom theo luồng việc. Không bỏ trang. */
export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: 'kiem-ke',
    label: 'Kiểm kê',
    hint: 'Đếm hàng tại kho',
    cards: [
      {
        href: '/',
        label: 'Kiểm kê',
        groupId: 'kiem-ke',
        summary: 'Đăng nhập, đếm hàng theo vị trí, khóa khu, mở/chốt đợt.',
        who: 'Nhân viên đếm hàng. Phuong mở/chốt đợt. admin chỉ xem. Ketoan xem báo cáo.',
        when: 'Trong suốt đợt kiểm kê: đếm, sửa lịch sử (Phuong), xuất Excel chênh lệch và biên bản cả chi nhánh.',
        steps: [
          'Nhập tên, chọn kho, bấm Bắt đầu làm việc.',
          'Nhân viên: quét mã hoặc tìm tên, nhập số lượng, lưu theo vị trí. Súng trên máy tính: beep ngắn khi được quét tiếp; lỗi dừng quét thì beep dài và đọc lỗi.',
          'Phuong: mở đợt (danh mục + tồn kho), khóa khu sau khi kiểm xong vị trí, rồi chốt số khi xong.',
          'Phuong/admin: chọn kỳ kiểm kê rồi tải Excel chênh lệch. Biên bản mẫu K9 mở ở thẻ riêng.',
        ],
      },
    ],
  },
  {
    id: 'bao-cao',
    label: 'Báo cáo',
    hint: 'Biên bản, phân tích, tổng hợp Q7',
    cards: [
      {
        href: '/bien-ban',
        label: 'Biên bản K9',
        groupId: 'bao-cao',
        summary: 'Điền biên bản mẫu K9, giải trình lệch, xuất Excel/PDF để ký.',
        who: 'Phuong và admin.',
        when: 'Sau khi có số kiểm (đợt đang mở hoặc đã chốt), khi cần biên bản có giải trình.',
        steps: [
          'Đăng nhập Phuong hoặc admin trên trang Kiểm kê, rồi mở Biên bản K9.',
          'Chọn kho và kỳ kiểm kê, tải số liệu.',
          'Chọn phạm vi toàn chi nhánh hoặc một vị trí. Điền thông tin chung và giải trình.',
          'Lưu giải trình, rồi xuất Excel theo mẫu K9 hoặc xuất PDF/in A4 để ký.',
        ],
      },
      {
        href: '/phan-tich',
        label: 'Phân tích',
        groupId: 'bao-cao',
        summary: 'KPI kiểm kê, biểu đồ, mã lệch và tiền lệch theo nhóm hàng.',
        who: 'Phuong, admin, Ketoan.',
        when: 'Khi cần xem hiệu suất kiểm, cơ cấu lệch, hoặc xuất sheet ChiTietLech.',
        steps: [
          'Chọn kho và kỳ kiểm kê. Phuong nhập PIN rồi Tải báo cáo. admin/Ketoan thường tự tải.',
          'Lọc danh mục và loại hàng nếu chỉ xem một phần.',
          'Xem KPI, biểu đồ, bảng chi tiết mã lệch. Bỏ nhóm để xem ảnh hưởng tới tổng lệch.',
          'Bấm Xuất sheet phân tích khi cần file Excel.',
        ],
      },
      {
        href: '/bao-cao-nhanh',
        label: 'Báo cáo nhanh',
        groupId: 'bao-cao',
        summary: 'Tóm tắt chênh lệch theo chi nhánh (tồn PM, giá nhập), doanh thu TB/tháng và phân loại lệch.',
        who: 'Ban giám đốc, kế toán, Phuong, admin.',
        when: 'Khi cần xem nhanh trước khi mở báo cáo tổng hợp hoặc Excel.',
        steps: [
          'Mở Báo cáo nhanh — trang tự tải /api/panorama-report.',
          'Xem bảng thiếu tiền so tồn PM và so với doanh thu trung bình tháng.',
          'Tải Excel hoặc quy trình chuẩn nếu cần chi tiết.',
        ],
      },
      {
        href: '/bao-cao-kiem-lai',
        label: 'Báo cáo kiểm lại',
        groupId: 'bao-cao',
        summary: 'Kết quả kiểm đếm lại theo cửa hàng và kỳ kiểm: khu, từng mã, và các lần sửa số sau kiểm lại.',
        who: 'Phuong, admin, kế toán, ban giám đốc. Trang chỉ đọc.',
        when: 'Sau khi một hoặc nhiều khu đã bắt đầu kiểm lại, khi cần đối chiếu số lần một với số kiểm lại.',
        steps: [
          'Mở Báo cáo kiểm lại, chọn cửa hàng và kỳ kiểm.',
          'Xem các khu đã kiểm lại: tình trạng, số mã, số khớp, số lệch, số lượng lần đếm một và số lượng kiểm lại.',
          'Xem từng mã: số đếm lần một, số kiểm lại, chênh lệch.',
          'Xem các lần sửa số sau kiểm lại. Nếu số lần một bị sửa sau khi đã kiểm lại, dòng được đánh dấu vì kết quả kiểm lại không còn dùng được.',
        ],
      },
      {
        href: '/chenh-lech-q7',
        label: 'Chênh lệch Q7',
        groupId: 'bao-cao',
        summary: 'Lệch các chi nhánh với hub Q7, điều chuyển theo tồn phần mềm, phương án điều chỉnh tồn phần mềm Q7.',
        who: 'Người xem báo cáo. Trang không hỏi PIN và không ghi số.',
        when: 'Khi cần nhìn một lần cả hệ thống: điều chuyển Q7↔CN, vật tư, ngoài danh mục, việc còn lại tại Q7.',
        steps: [
          'Mở thẻ Chênh lệch Q7. Trang tự tải tổng hợp và phần thuốc ngoài danh mục.',
          'Xem thuốc ngoài danh mục Q7: tầng trệt so Kho 269A, tầng 2 và khu còn lại so Kho Công Ty. Chênh = đã kiểm − tồn phần mềm.',
          'Xem Q7→CN lấy từ tồn phần mềm Q7, CN→Q7, phần còn lại khi tồn phần mềm Q7 không đủ, giá trị tồn thực tế theo kho.',
          'Xem tồn phần mềm Q7 còn lại sau điều chuyển so với số đã kiểm Q7, và tăng hoặc giảm tồn phần mềm Q7 cho khớp.',
          'Lọc chi nhánh hoặc chiều điều chuyển nếu cần.',
          'Xuất Excel tổng hợp. Muốn xuất lệnh MISA thì sang thẻ Điều chuyển Q7.',
        ],
      },
    ],
  },
  {
    id: 'xu-ly-lech',
    label: 'Xử lý lệch',
    hint: 'Cấn trừ, bán dư, kế toán',
    cards: [
      {
        href: '/can-tru',
        label: 'Cấn trừ',
        groupId: 'xu-ly-lech',
        summary: 'Ghép cặp mã dư với mã thiếu nghi bán nhầm, gửi báo cáo kế toán.',
        who: 'Phuong chọn cặp. admin chỉ xem. Không sửa số đã kiểm.',
        when: 'Sau khi có báo cáo lệch, khi nghi hai mã bị nhầm với nhau.',
        steps: [
          'Tải báo cáo đợt, lọc danh mục/loại hàng nếu cần.',
          'Xem gợi ý cặp dư ↔ thiếu. Với mỗi cặp: OK, từ chối, hoặc ghi chú.',
          'Lưu workspace, rồi gửi báo cáo cấn trừ để kế toán xác nhận.',
          'Xuất danh sách còn recheck (lệch còn lại sau khi trừ số đã cấn).',
        ],
      },
      {
        href: '/ban-du',
        label: 'Bán dư (A>B)',
        groupId: 'xu-ly-lech',
        summary: 'Chọn mã đã kiểm có thực tế lớn hơn tồn sổ để bán hết tồn cũ rồi bán phần dư.',
        who: 'Phuong chọn và lưu. admin chỉ xem.',
        when: 'Khi chi nhánh còn hàng dư sau kiểm và cần ghi nhận bán phần dư trước khi khớp MISA.',
        steps: [
          'Tải báo cáo đợt. Trang này lấy số gốc, chưa trừ bán dư.',
          'Xem danh sách mã A > B. Chọn mã bán, chỉnh số lượng bán nếu cần.',
          'Lưu workspace. Báo cáo các trang khác sẽ trừ số đã lưu.',
          'Xuất Excel danh sách bán dư khi cần đối chiếu.',
        ],
      },
      {
        href: '/ke-toan',
        label: 'Kế toán xác nhận',
        groupId: 'xu-ly-lech',
        summary: 'Duyệt dòng điều chỉnh: nháp → chờ KT → xác nhận hoặc từ chối → đã upload.',
        who: 'Ketoan và Phuong. admin chỉ xem.',
        when: 'Sau khi cấn trừ hoặc điều chỉnh khác đã tạo dòng chờ kế toán.',
        steps: [
          'Tải báo cáo kho và đợt. Lọc trạng thái hoặc tìm mã.',
          'Gửi chờ KT, xác nhận, hoặc từ chối (từ chối cần lý do).',
          'Sửa số lượng đề xuất nếu cần. Đánh dấu đã upload sau khi nhập MISA.',
          'Xem nhật ký dấu vết phía dưới trang.',
        ],
      },
    ],
  },
  {
    id: 'misa',
    label: 'MISA',
    hint: 'Xuất kiểm kê và điều chuyển',
    cards: [
      {
        href: '/misa-adjust',
        label: 'MISA',
        groupId: 'misa',
        summary: 'Xuất file kiểm kê 1 phần lên MISA: tồn hiện tại cộng chênh lệch kiểm kê.',
        who: 'Phuong xuất file. Ketoan theo luồng KT. admin chỉ xem.',
        when: 'Khi cần chỉnh tồn MISA theo số kiểm, sau khi đã có tồn hiện tại và danh mục MISA.',
        steps: [
          'Tải báo cáo đợt, lọc nếu chỉ xử lý một phần.',
          'Nạp lệch từ DB đợt hoặc từ dòng KT đã xác nhận.',
          'Upload TỔNG HỢP TỒN KHO hiện tại đúng kho, rồi upload danh mục «Nhập khẩu cập nhật thông tin hàng hóa».',
          'Xuất file (tối đa 200 SKU/file). Mã thiếu danh mục: tạo hàng trên MISA rồi xuất lại.',
        ],
      },
      {
        href: '/misa-transfer',
        label: 'Điều chuyển Q7',
        groupId: 'misa',
        summary: 'Xuất lệnh điều chuyển Q7↔chi nhánh để bù lệch, tách trong DM và ngoài DM.',
        who: 'Phuong xuất lệnh. admin chỉ xem.',
        when: 'Khi xử lý lệch chi nhánh bằng tồn hub Q7, không dùng phiếu kiểm kê 1 phần.',
        steps: [
          'Chọn kho chi nhánh (không chọn kho Q7) và đợt, rồi tải báo cáo.',
          'Nạp lệch, upload TỔNG HỢP TỒN KHO có cả chi nhánh và Q7, rồi upload danh mục MISA.',
          'Xem hai chiều Q7→CN / CN→Q7 và phần còn lại.',
          'Xuất từng chiều, tách file trong DM (lệnh MISA) và ngoài DM (tạo hàng trước).',
        ],
      },
    ],
  },
  {
    id: 'sua-so',
    label: 'Sửa số',
    hint: 'Tồn sổ, tồn PM, số kiểm lại',
    cards: [
      {
        href: '/cap-nhat-ban',
        label: 'Cập nhật bán hàng',
        groupId: 'sua-so',
        summary: 'Trừ số bán vào tồn sổ đợt đang mở khi cửa hàng vẫn bán trong lúc kiểm.',
        who: 'Phuong ghi (cần PIN). admin chỉ xem trước.',
        when: 'Đợt kiểm nhiều ngày, cửa hàng vẫn bán. Làm trước khi đếm khu tiếp theo hoặc trước khi chốt.',
        steps: [
          'Đăng nhập Phuong, chọn kho, mở Cập nhật bán hàng.',
          'Chọn file Sổ chi tiết bán hàng cộng dồn từ ngày mở đợt.',
          'Từ ngày = ngày lấy tồn. Đến ngày = ngày bán cần trừ. Bấm Xem trước.',
          'Áp vào tồn sổ. Không xóa lượt đếm. Tải lại báo cáo sau lần áp.',
        ],
      },
      {
        href: '/sua-ton',
        label: 'Sửa tồn PM',
        groupId: 'sua-so',
        summary: 'Sửa tồn phần mềm của một mã trên ảnh chụp đợt (sai ĐVT, tồn ảo). Không đổi số đã đếm.',
        who: 'Phuong sửa (cần PIN). admin chỉ xem.',
        when: 'Khi phát hiện tồn phần mềm sai, ví dụ chuyển nhầm thùng/cái.',
        steps: [
          'Chọn kho và kỳ kiểm kê, nhập PIN khi được hỏi.',
          'Tra mã, xem tồn PM hiện tại và số đã kiểm.',
          'Nhập tồn đúng và ghi chú (tối thiểu 5 ký tự), rồi lưu.',
          'Tải lại báo cáo. Có thể sửa lại hoặc hoàn tác lần sửa mới nhất của mã.',
        ],
      },
      {
        href: '/sua-kiem-lai',
        label: 'Sửa kiểm lại',
        groupId: 'sua-so',
        summary: 'Ghi đè số thực tế / tồn lúc kiểm lại cho mã trong đợt. Không sửa lượt đếm gốc.',
        who: 'Phuong sửa. admin chỉ xem.',
        when: 'Sau kiểm lại hoặc khi biên bản K9 cần chỉnh số thực tế có lý do.',
        steps: [
          'Chọn chi nhánh, kỳ kiểm kê, và phạm vi cả đợt hoặc một khu.',
          'Tìm mã, nhập số thực tế mới và/hoặc tồn lúc kiểm lại, kèm lý do.',
          'Lưu. Báo cáo dùng số ghi đè; lịch sử đếm gốc giữ nguyên.',
          'Xem nhật ký sửa admin phía dưới trang.',
        ],
      },
    ],
  },
];

export const ALL_TOOL_CARDS: ToolCard[] = TOOL_GROUPS.flatMap((g) => g.cards);

export const GUIDE_HREF = '/huong-dan';

export const PROCESS_DECK = {
  href: '/tai-lieu/quy-trinh-kiem-ke-sua-so.pptx',
  fileName: 'quy-trinh-kiem-ke-sua-so.pptx',
  label: 'Tải slide quy trình kiểm kê → sửa số',
};

export const PROCESS_STANDARD = {
  href: '/tai-lieu/quy-trinh-kiem-ke-chuan.md',
  fileName: 'quy-trinh-kiem-ke-chuan.md',
  label: 'Tải quy trình kiểm kê chuẩn (Markdown)',
};

export const QUICK_REPORT = {
  pageHref: '/bao-cao-nhanh',
  label: 'Báo cáo nhanh',
};

export const PANORAMA_REPORT = {
  pageHref: '/bao-cao-tong-hop',
  markdownHref: '/tai-lieu/phan-tich-tong-hop-toan-canh.md',
  markdownFileName: 'phan-tich-tong-hop-toan-canh.md',
  excelHref: '/tai-lieu/phan-tich-tong-hop-toan-canh.xlsx',
  excelFileName: 'phan-tich-tong-hop-toan-canh.xlsx',
  reportLabel: 'Tải báo cáo phân tích tổng hợp',
  excelLabel: 'Tải Excel báo cáo tổng hợp',
};

export function findToolCard(href: string | undefined): ToolCard | undefined {
  if (!href) return undefined;
  return ALL_TOOL_CARDS.find((c) => c.href === href);
}

export function findToolGroup(href: string | undefined): ToolGroup | undefined {
  const card = findToolCard(href);
  if (!card) return undefined;
  return TOOL_GROUPS.find((g) => g.id === card.groupId);
}
