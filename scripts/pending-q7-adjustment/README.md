# Cập nhật sau khi duyệt phương án Q7 — KHÔNG CHẠY

Các file trong thư mục này chỉ chuẩn bị. Không chạy trên production cho đến khi ban giám đốc duyệt phương án điều chuyển.

Thẻ chỉ đọc: `/chenh-lech-q7`.

## Hiện trạng cần xử lý trước khi chốt số

1. Đợt Q7 `13` còn mở, bán hàng từ ngày lấy tồn chưa được áp (`sales_stock_runs` = 0, `sales_applied_qty` = 0).
2. Chưa nạp tồn lúc chốt (`stock.close_qty` trống) ở mọi đợt.
3. Đợt Quận 5 (`11`) và Quận 4 Mới (`12`) còn mở.
4. Quận 4 Cũ và «Kho Tổng công ty» chưa có đợt kiểm kê.
5. Tồn sổ chi nhánh trên `public.stock_on_hand` lần cập nhật gần nhất 2026-12-21; Q7 được cập nhật 2026-12-24.
6. Giá vốn `public.products.cost_price` / `average_cost` đang trống. Tiền trên thẻ dùng giá bán.
7. Vật tư y tế không điều chuyển. Phần lệch vật tư đề xuất điều chỉnh MISA sau khi duyệt, không nằm trong lệnh chuyển Q7.

## File

| File | Việc |
|---|---|
| `00-hien-trang-readonly.sql` | Chỉ SELECT. Xem lại số trước khi duyệt. |
| `01-sau-duyet-KHONG-CHAY.sql` | Chặn chạy. Ghi đúng bảng sẽ đụng sau khi duyệt. Không có câu UPDATE. |

## Sau khi duyệt, làm theo thứ tự app, không sửa SQL tay

1. Xuất sổ bán hàng Q7 từ ngày lấy tồn đợt 13 đến ngày bán đã chốt. Xem trước trên `/cap-nhat-ban`. Chỉ Phuong + PIN mới áp. Việc này ghi `kiemke.stock.qty`, `open_qty`, `sales_applied_qty` và `kiemke.sales_stock_runs`.
2. Đếm nốt mã Q7 chưa kiểm, hoặc giữ ngoài phương án.
3. Nạp lại TỔNG HỢP TỒN KHO hiện tại. Đối chiếu `public.stock_on_hand`.
4. Xuất lệnh điều chuyển trên `/misa-transfer` theo từng chi nhánh. Việc ghi tồn vận hành nằm ở MISA / `public.stock_on_hand`, không sửa `kiemke.counts`.
5. Phần còn lại sau cap: kiểm kê 1 phần trên `/misa-adjust`, sau khi kế toán xác nhận.
6. Chốt đợt đang mở chỉ khi số đã khóa.

Không dùng các file này để đổi số đã kiểm.
