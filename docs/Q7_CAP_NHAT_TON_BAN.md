# Quận 7 — cập nhật tồn sổ khi kiểm kê nhiều ngày

Cửa hàng Quận 7 kiểm khoảng 4 ngày và vẫn bán. Nhân viên kiểm kho trước, khóa khu, rồi lần ra khu bán. Tồn sổ trên đợt phải trừ hàng đã bán thì số dùng lúc đếm mới đúng.

Trang: `/cap-nhat-ban` (Phuong + PIN để ghi; tên `admin` chỉ xem trước).

## Việc cần làm

1. Mở đợt Q7 như thường: nạp danh mục + tồn kho. Ghi nhận **ngày lấy tồn**.
2. Kiểm kho. Xong khu thì **khóa khu**. Khu đã khóa không thêm/sửa/xóa lượt đếm.
3. Mỗi buổi, trước khi kiểm khu tiếp theo, xuất **Sổ chi tiết bán hàng** cộng dồn từ ngày mở đợt đến hết ngày bán gần nhất (file gồm mọi kênh; app chỉ lấy đơn Quận 7).
4. Mở `/cap-nhat-ban`, chọn kho Quận 7, chọn file.
   - **Từ ngày** = ngày lấy tồn lúc mở đợt.
   - **Đến ngày** = ngày bán cuối đã chốt để trừ (thường là hôm qua nếu đang kiểm buổi sáng, hoặc hôm nay nếu đã hết ca).
5. Bấm **Xem trước tồn trước / sau**. Đọc bảng đổi tồn và danh sách dòng bị từ chối.
6. Bấm **Áp vào tồn sổ đợt đang mở**. Quét mã sau đó sẽ thấy tồn sổ còn lại.
7. Làm lại bước 3–6 khi có thêm ngày bán. Nộp lại file cộng dồn; app thay SL bán đã áp, không trừ chồng.
8. Cuối đợt, báo cáo chênh lệch dùng tồn sổ đã trừ bán. Tải lại báo cáo sau lần áp cuối, rồi mới chốt số.

## Ngày bán được tính

- Chỉ dòng có ngày trong khoảng **Từ ngày → Đến ngày**.
- Đơn Quận 7: mã đơn bắt đầu `Q7-` (kể cả Shopee, không có tên thu ngân).
- Dòng kho khác bị bỏ qua, không hiện là lỗi.
- Trả hàng (số lượng âm hoặc mã đơn kết thúc `TH`) làm **giảm** SL bán ròng, tức cộng lại tồn sổ.

## Khu đã kiểm được giữ thế nào

- Áp bán **không xóa** và **không sửa** `counts`.
- `sys_qty` trên lịch sử đếm và phiếu khu giữ số lúc lưu.
- Khu đã khóa vẫn khóa.
- Báo cáo chi nhánh (`kiemke.report`) đọc `stock.qty` mới, nên chênh lệch = thực tế − tồn sổ đã trừ bán. Cùng một nguồn cho Excel, phân tích, cấn trừ, biên bản, MISA từ DB.

## Dòng bị từ chối

App không áp mã khi:

- không nhận ra kho,
- ngày / số lượng không hợp lệ,
- mã không có trong tồn đợt (dịch vụ khám, grooming, mã chưa có ảnh chụp),
- ĐVT bán khác ĐVT tồn và không có tỷ lệ quy đổi.

Các mã còn lại vẫn được áp. Sửa file hoặc danh mục rồi xem trước lại.

## Không dùng

- **Nạp lại tồn kho** sau khi đã có dòng kiểm: app chặn, và thao tác đó thay cả ảnh chụp.
- Chỉ nộp doanh số một ngày rồi áp như thể đó là toàn bộ kỳ: lần áp sau coi file là nguồn cộng dồn của khoảng ngày đã chọn.
