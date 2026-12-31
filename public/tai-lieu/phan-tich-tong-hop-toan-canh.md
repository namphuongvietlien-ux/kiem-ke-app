# Phân tích tổng hợp toàn cảnh kiểm kê

Kính gửi Ban giám đốc và các bộ phận liên quan,

Báo cáo làm mới **17:04:50 30/12/2026** (giờ Việt Nam) từ app [https://kiem-ke-app-mauve.vercel.app](https://kiem-ke-app-mauve.vercel.app). Chỉ đọc — không ghi điều chỉnh tồn vào Google Sheet, Apps Script hay app.

File Excel kèm theo: `docs/phan-tich-tong-hop-toan-canh.xlsx`. Tiền chênh lệch và tồn PM: «Giá vốn» MISA đúng ĐVT đếm (hoặc giá nhập/cost trên phần mềm khi không có dòng MISA). Cột tiền ghi «Giá vốn» — không dùng giá bán. Khi Giá vốn > Giá bán cùng ĐVT: giữ SL thiếu/dư, bỏ tiền khỏi tổng và liệt kê ở mục dòng loại trừ. Mã thiếu nguồn giá vốn: vẫn có SL, không có tiền.

Đã tra: cột last_purchase_price, cost_price, average_cost trên public.products (hiện chưa có giá > 0 trên toàn danh mục); file nhập khẩu MISA «Giá vốn» theo (mã, ĐVT) (3296 mã tổng hợp). Dòng có Giá vốn > Giá bán cùng ĐVT: bỏ khỏi tổng tiền, không thay bằng Giá bán (30 dòng). File bán hàng chỉ phục vụ doanh thu trung bình.

## 1. Kiểm kê đang ở đâu

Trạng thái đợt và tiến độ đọc trực tiếp từ database (cùng nguồn với `/api/progress` cho Q7).

| Chi nhánh | Đợt | Trạng thái đợt | Mã đã kiểm (danh mục) | Mã chưa kiểm | Ghi chú |
|---|---:|---|---:|---:|---|
| K9 Quận 7 | 13 | open | 2.471 | 750 | 74% tiến độ (mã còn tồn dương đã có số đếm) |
| K9 Quận 4 Mới | 12 | open | 1.618 | 345 | Xem % trên app kho tương ứng |
| K9 Quận 8 | 9 | closed | 1.545 | 292 | Xem % trên app kho tương ứng |
| K9 Phạm Hùng | 8 | closed | 1.511 | 330 | Xem % trên app kho tương ứng |
| K9 Quận 5 | 11 | open | 1.422 | 284 | Xem % trên app kho tương ứng |
| K9 Quận 1 | 10 | closed | 1.419 | 304 | Xem % trên app kho tương ứng |
| K9 Quận 4 Cũ | — | Chưa có đợt kiểm kê | 0 | 0 | — |

Tại **K9 Quận 7** (đợt mở): đã kiểm **2.471** mã danh mục, còn **750** mã chưa kiểm. So với **tồn phần mềm lúc chốt tồn**: **322** mã khớp, **3.383** mã lệch (gồm ngoài danh mục nếu đã đếm).

## 2. Chênh lệch theo chi nhánh (so tồn phần mềm vận hành)

Công thức: **số đã kiểm** (đã trừ bán dư nếu có) **− tồn PM**; nếu không đọc được tồn PM thì dùng **tồn phần mềm lúc chốt tồn**. Thiếu/dư tách riêng. Cột tiền dùng **Giá vốn** MISA đúng ĐVT (không dùng giá bán). Dòng **Giá vốn > Giá bán** cùng ĐVT: giữ SL thiếu/dư, **bỏ tiền** khỏi tổng (không thay bằng giá bán).

Tổng **30** dòng loại trừ khỏi tổng tiền — giá trị Giá vốn tương ứng **4.658.613.564 đ** (chi tiết sheet «Bo khoi tong tien» trong Excel).

| Chi nhánh | Dư SL | Dư tiền (GV) | Thiếu SL | Thiếu tiền (GV) | % thiếu GV / tồn GV PM | TB doanh thu/tháng | Thiếu GV / TB tháng | Mã lệch thiếu GV | Dòng bỏ tiền |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| K9 Quận 7 | 64.452 | 581.659.921 đ | 307.898 | 4.906.976.588 đ | 44.2% | 1.793.225.284 đ | 2.74 | 243 | 8 |
| K9 Quận 4 Mới | 10.511 | 192.101.692 đ | 29.111 | 278.207.465 đ | 27% | 1.471.384.333 đ | 0.19 | 123 | 5 |
| K9 Quận 8 | 6.643 | 75.116.661 đ | 17.253 | 258.885.929 đ | 30.7% | 631.096.667 đ | 0.41 | 105 | 4 |
| K9 Phạm Hùng | 7.563 | 98.488.026 đ | 26.562 | 320.802.407 đ | 36.3% | 871.966.500 đ | 0.37 | 136 | 3 |
| K9 Quận 5 | 3.369 | 48.729.837 đ | 10.355 | 100.190.679 đ | 24.8% | 327.021.833 đ | 0.31 | 109 | 5 |
| K9 Quận 1 | 5.701 | 91.390.835 đ | 13.796 | 151.287.212 đ | 20.6% | 743.418.500 đ | 0.2 | 93 | 5 |
| K9 Quận 4 Cũ | 0 | 0 đ | 0 | 0 đ | — | 225.614.600 đ | — | 0 | 0 |

### Doanh thu trung bình (so sánh với thiếu tiền)

- Từ ngày 01/01/2026 đến ngày 31/12/2026
- Thành tiền sau thuế từng dòng hàng trên file chi tiết bán hàng eShop (không trừ khuyến mãi đơn riêng nếu đã nằm trong cột).
- Ba file cùng cấu trúc sheet chi tiết bán hàng. Dữ liệu thực tế có dòng bán từ 01/07/2026; tháng 1–6/2026 không có dòng trong các file đã nộp. Một số đơn có mã tiền tố lạ (marketplace offline) không gắn chi nhánh — bỏ qua khi gộp theo kho.
- **K9 Quận 4 Cũ**: có doanh thu trong file bán hàng đến **11/2026**; tháng 12 chưa có trong file; tháng 1–6/2026 không có dòng bán trong ba file đã nộp.

## 3. Nguyên nhân / phân loại (theo tần suất)

Thống kê **không** thay biên bản đã ký. Cột «Loại»: **Ghi nhận** chỉ khi có lý do trong biên bản/dữ liệu ký; còn lại ghi **Suy luận** (hệ thống suy từ việc còn lại Q7, vật tư, đơn xuất khi tồn 0). **Không** liệt kê «khớp tồn» như một nguyên nhân.

| Thứ tự | Phân loại | Số đếm | Loại | Ghi chú ngắn |
|---:|---|---:|---|---|
| 1 | Dư hàng — cần hóa đơn nhập | 757 | Suy luận | Đếm theo số mã trong phân loại việc còn lại tại Q7 (suy luận từ đối chiếu tồn, không phải lý do biên bản đã ký). |
| 2 | Chưa kiểm xong — cần kiểm tiếp | 736 | Suy luận | Đếm theo số mã trong phân loại việc còn lại tại Q7 (suy luận từ đối chiếu tồn, không phải lý do biên bản đã ký). |
| 3 | Thiếu hàng — đề xuất giảm tồn hệ thống | 710 | Suy luận | Đếm theo số mã trong phân loại việc còn lại tại Q7 (suy luận từ đối chiếu tồn, không phải lý do biên bản đã ký). |
| 4 | Thiếu hàng — đối chiếu hóa đơn / đơn xuất sau kiểm | 633 | Suy luận | Đếm theo số mã trong phân loại việc còn lại tại Q7 (suy luận từ đối chiếu tồn, không phải lý do biên bản đã ký). |
| 5 | Vật tư y tế lệch so với tồn phần mềm kỳ kiểm | 278 | Suy luận | Tổng hợp từ mã vật tư lệch theo từng kho. |
| 6 | Xuất khi tồn hiện tại bằng 0 | 208 | Suy luận | Danh sách đơn xuất sau kiểm khi tồn vận hành không còn (phát sinh sau kiểm). |
| 7 | Vật tư y tế — điều chỉnh trên MISA | 76 | Suy luận | Đếm theo số mã trong phân loại việc còn lại tại Q7 (suy luận từ đối chiếu tồn, không phải lý do biên bản đã ký). |

## 4. Tiến độ và đối chiếu tại K9 Quận 7

- **Số mã danh mục đã kiểm tại Q7:** 2.471
- **Số mã danh mục chưa kiểm tại Q7:** 750
- **Tiến độ (% mã còn tồn dương đã có số đếm):** 74%
- **Số mã đã kiểm khớp tồn phần mềm lúc chốt tồn:** 322
- **Số mã đã kiểm còn lệch so với tồn phần mềm lúc chốt tồn:** 3.383

Phần việc còn lại tại Q7 (hóa đơn nhập, giảm tồn, kiểm tiếp, đối chiếu xuất…) nằm trong sheet **Nguyên nhân** của Excel và API `/api/q7-discrepancy` — mục 3 trên là thống kê tần suất, không phải danh sách từng mã.

## 5. Điều chuyển Q7 và chỉnh tồn phần mềm (tóm tắt từ phân tích hiện tại)

Quy tắc đang dùng: Chỉ mã trong danh mục đã kiểm tại chi nhánh. Chênh = thực tế đã kiểm (đã trừ bán dư nếu có) − tồn phần mềm đợt. Vật tư y tế không điều chuyển: sku_industry = VT, hoặc mã HVT / VTYT, hoặc mã nhãn Vật tư trong nhom-map. Phần đó để điều chỉnh MISA. Điều chuyển là chuyển số trên phần mềm MISA để số thực tế khớp tồn phần mềm. Chênh dương: Q7 chuyển sang chi nhánh đúng phần dư đó, lấy từ tồn phần mềm Q7, không dùng số đã kiểm Q7. Nhiều chi nhánh cùng cần một mã thì chia tồn phần mềm Q7, lệch dương lớn trước. Không chuyển quá tồn phần mềm Q7 để tồn phần mềm Q7 không bị âm. Nếu tồn phần mềm Q7 không đủ phần dư chi nhánh, ghi rõ phần còn lại. Chênh âm: chi nhánh chuyển về Q7, không vượt tồn phần mềm chi nhánh hiện tại. Mã chưa kiểm và mã ngoài danh mục không đưa vào phương án. Sau điều chuyển, đối chiếu tồn phần mềm Q7 còn lại với số đã kiểm Q7 và lập phương án tăng hoặc giảm tồn phần mềm Q7 cho khớp số kiểm.

| Chi nhánh | Dư SL (đã kiểm) | Thiếu SL | Q7 → chi nhánh (SL) | Chi nhánh → Q7 (SL) |
|---|---:|---:|---:|---:|
| K9 Quận 4 Mới | 7.559 | -24.152 | 3.843 | 23.215,5 |
| K9 Quận 8 | 5.022 | -13.951 | 1.756 | 13.638 |
| K9 Phạm Hùng | 5.872 | -20.675 | 2.270 | 19.719 |
| K9 Quận 5 | 2.592 | -8.589 | 1.475 | 7.329 |
| K9 Quận 1 | 3.676 | -11.783 | 1.357 | 11.242 |

Chi tiết giá trị điều chuyển, phần còn lại không chuyển được, và phương án tăng/giảm tồn phần mềm Q7 sau điều chuyển: xem `docs/bao-cao-chenh-lech-q7.md` và trang **Chênh lệch Q7** trên app (số lượng cập nhật theo từng lần làm mới API).

## 6. Thuốc ngoài danh mục và giá trị tồn thực tế (Q7)

Thuốc ngoài danh mục chỉ áp đợt Kho Địa điểm kinh doanh Q7: tầng trệt so **Kho 269A**; tầng 2 và khu còn lại so **Kho Công Ty**. Báo cáo chuyên đề: `docs/thuoc-ngoai-danh-muc.md`, trang `/chenh-lech-q7`.

| Chi nhánh | Giá trị tồn đếm trong danh mục (tham khảo) | Nguồn giá API chênh lệch |
|---|---:|---|
| K9 Quận 4 Mới | 1.303.693.000 đ | giá bán |
| K9 Quận 8 | 955.985.000 đ | giá bán |
| K9 Phạm Hùng | 921.438.000 đ | giá bán |
| K9 Quận 5 | 491.454.000 đ | giá bán |
| K9 Quận 1 | 885.924.000 đ | giá bán |
| K9 Quận 7 | 7.747.175.615 đ | giá bán |

Lưu ý: bảng trên dùng nguồn giá trong `followup.inventory` của API chênh lệch (có thể là giá bán khi vốn trống). **Mục 2** dùng **Giá vốn** MISA theo ĐVT và quy tắc loại trừ Giá vốn > Giá bán.

## 7. Tồn chưa kiểm đưa về 0 (phân tích, không ghi tồn)

Báo cáo `docs/bao-cao-ton-chua-kiem-ve-0.md` mô tả kịch bản đưa các mã **chưa kiểm** về 0 trên phần mềm chỉ để phân tích — **không** tự động ghi điều chỉnh PM. Thực hiện điều chỉnh chỉ khi có quyết định và quyền (「Chờ xác nhận」 trong quy trình).

## 8. K9 Quận 4 Cũ — 178 Hoàng Diệu (tồn sót trên phần mềm)

Ngày đọc: 30/12/2026. Q4 cũ đã gộp với Q4 mới. Kho đã hết hàng thực tế. Số còn trên cột là tồn phần mềm hệ thống còn sót, dự kiến chuyển về Q7 — lần báo cáo này chưa chuyển.

| Chỉ số | Giá trị |
|---|---:|
| Mã tồn phần mềm khác 0 | 71 |
| Tổng số lượng (mỗi mã một lần) | 1.187 |
| Tồn dương | 1.301 trên 67 mã |
| Tồn âm | -114 trên 4 mã |

Chi tiết từng mã: `internal/q4-cu-ton.md` trong kho tài liệu dự án. Báo cáo này **không** ghi tồn, **không** chuyển kho.

## 9. Top 50 và Excel chi tiết

File Excel có sheet **Thiếu** / **Dư** theo chi nhánh, **Top 50** theo |chênh lệch số lượng| và |chênh lệch tiền (Giá vốn)|, **Bo khoi tong tien**, **Chenh vs ton PM**, **Ban hang TB thang**, **Nguyen nhan**. Sheet **Tom tat** cột «Ghi chú» dẫn sang **Huong dan**.

## 10. Quy trình chuẩn

Văn bản quy trình trình ký: `public/tai-lieu/quy-trinh-kiem-ke-chuan.md` (tải trên app). Vai trò chưa ban hành được ghi **「Chờ xác nhận」**; không gán tên cá nhân khi chưa được xác nhận.

## Tài liệu liên quan (giữ nguyên)

- `docs/bao-cao-chenh-lech-q7.md` / `.xlsx`
- `docs/chi-nhanh-tra-ve-q7.md` / `.xlsx`
- `docs/thuoc-ngoai-danh-muc.md`
- `docs/bao-cao-ton-chua-kiem-ve-0.md`