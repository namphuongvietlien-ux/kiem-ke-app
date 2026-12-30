# Phân tích tổng hợp toàn cảnh kiểm kê

Báo cáo làm mới **16:32:40 30/12/2026** (giờ Việt Nam) từ app [https://kiem-ke-app-mauve.vercel.app](https://kiem-ke-app-mauve.vercel.app). Chỉ đọc. Không ghi điều chỉnh tồn vào Google Sheet, Apps Script hay app.

File Excel kèm theo: `docs/phan-tich-tong-hop-toan-canh.xlsx`. Tiền chênh lệch và giá trị tồn kho dùng giá nhập (last_purchase_price). Mã không có giá nhập vẫn vào số lượng; cột tiền bỏ qua và ghi số mã/dòng thiếu giá.

## 1. Tóm tắt theo chi nhánh (đến K9 Quận 7)

Chênh lệch so **tồn phần mềm vận hành** (ưu tiên tồn PM; không có thì dùng tồn sổ đợt). Tiền theo **giá nhập**. Mã không có giá nhập vẫn tính số lượng; cột tiền bỏ qua các dòng đó.

| Chi nhánh | Chênh thiếu SL | Chênh thiếu tiền (giá nhập) | % thiếu tiền / tồn tiền PM | TB doanh thu/tháng | Thiếu tiền / TB tháng | Ghi chú giá |
|---|---:|---:|---:|---:|---:|---|
| K9 Quận 7 | -307.898 | 0 đ | — | 1.793.225.284 đ | — | thiếu giá nhập: 2091 mã lệch |
| K9 Quận 4 Mới | -29.111 | 0 đ | — | 1.471.384.333 đ | — | thiếu giá nhập: 1270 mã lệch |
| K9 Quận 8 | -17.253 | 0 đ | — | 631.096.667 đ | — | thiếu giá nhập: 1067 mã lệch |
| K9 Phạm Hùng | -26.562 | 0 đ | — | 871.966.500 đ | — | thiếu giá nhập: 1157 mã lệch |
| K9 Quận 5 | -10.355 | 0 đ | — | 327.021.833 đ | — | thiếu giá nhập: 826 mã lệch |
| K9 Quận 1 | -13.796 | 0 đ | — | 743.418.500 đ | — | thiếu giá nhập: 1017 mã lệch |

### Nguồn doanh thu trung bình

- Từ ngày 01/01/2026 đến ngày 31/12/2026
- Thành tiền sau thuế từng dòng hàng trên sổ chi tiết bán hàng eShop (không trừ khuyến mãi đơn riêng nếu đã nằm trong cột).
- Ba file cùng cấu trúc sheet «SỔ CHI TIẾT BÁN HÀNG». Dữ liệu thực tế có dòng bán từ 01/07/2026; tháng 1–6/2026 không có dòng trong các file đã nộp. Một số đơn có mã tiền tố lạ (marketplace offline) không gắn chi nhánh — bỏ qua khi gộp theo kho.
- Chi nhánh **K9 Quận 4 Cũ** có doanh thu đến 11/2026 (chưa có tháng 12 trong file). Tháng 1–6/2026 không có dòng bán trong các file đã nộp.

## 2. Nguyên nhân / phân loại (theo tần suất)

Thống kê dưới đây **không** thay biên bản đã ký. Các dòng «Suy luận» lấy từ phân loại hệ thống (việc còn lại Q7, vật tư, đơn xuất khi tồn 0).

| Thứ tự | Phân loại | Số đếm | Loại |
|---:|---|---:|---|
| 1 | Dư hàng — cần hóa đơn nhập | 753 | Suy luận |
| 2 | Thiếu hàng — đề xuất giảm tồn hệ thống | 746 | Suy luận |
| 3 | Chưa kiểm xong — cần kiểm tiếp | 736 | Suy luận |
| 4 | Thiếu hàng — đối chiếu hóa đơn / đơn xuất sau kiểm | 603 | Suy luận |
| 5 | Khớp tồn sau đối chiếu | 293 | Suy luận |
| 6 | Vật tư y tế lệch so với sổ đợt | 278 | Suy luận |
| 7 | Xuất khi tồn hiện tại bằng 0 | 209 | Suy luận |
| 8 | Vật tư y tế — điều chỉnh trên MISA | 76 | Suy luận |

## 3. Tiến độ và mã tại Q7 (diễn giải dễ đọc)

- **Số mã trong danh mục tại Q7 đã kiểm:** 2.471
- **Số mã trong danh mục tại Q7 chưa kiểm:** 750
- **% số lượng mã đã kiểm theo tiến độ:** 74% (tỷ lệ mã còn tồn dương trong ảnh đợt đã có số đếm)
- **Số mã tại Q7 đã kiểm khớp tồn sổ đợt:** 322 (gồm ngoài danh mục nếu đã đếm)
- **Số mã tại Q7 đã kiểm còn lệch so với tồn sổ đợt:** 3.383

## 4. Top 50 và sheet thiếu/dư

Excel có sheet **Thiếu** / **Dư** riêng từng chi nhánh và toàn hệ thống, kèm **Top 50** theo |chênh lệch số lượng| và theo |chênh lệch tiền| (giá nhập).

## 5. Các phần giữ từ phân tích trước

Điều chuyển Q7, thuốc ngoài danh mục, tồn Q4 cũ 178 Hoàng Diệu, đưa tồn chưa kiểm về 0 (phân tích, không ghi tồn), và tồn Molnup vẫn được ghi trong Excel sheet chuyên đề và tài liệu `docs/bao-cao-ton-chua-kiem-ve-0.md`, `internal/q4-cu-ton.md`.

## 6. Quy trình chuẩn

Xem `public/tai-lieu/quy-trinh-kiem-ke-chuan.md` (và bản tải trên app) — thay slide quy trình cũ, có đánh dấu vai trò chờ xác nhận.