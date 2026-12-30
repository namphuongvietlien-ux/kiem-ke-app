# Quy trình kiểm kê và xử lý chênh lệch (dự thảo trình ký)

**Phiên bản:** 1.0 — 30/12/2026  
**Phạm vi:** Các kho K9 (chi nhánh và Kho Địa điểm kinh doanh Quận 7) dùng app kiểm kê `kiem-ke-app`.

Tài liệu này thay slide quy trình ngắn. Các mục ghi **「Chờ xác nhận」** là vai trò hoặc bước chưa được ban hành chính thức — không coi là đã quyết.

---

## 1. Mục đích

- Đảm bảo số tồn thực tế sau kiểm kê được đối chiếu với tồn trên phần mềm (MISA / eShop).
- Phân tách rõ: đếm hàng, phân tích lệch, điều chuyển giữa Q7 và chi nhánh, điều chỉnh tồn, và hạch toán.
- Mọi chỉnh sửa tồn hoặc số kiểm phải có dấu vết trong app (audit).

## 2. Vai trò (tóm tắt)

| Vai trò | Việc chính |
|---|---|
| Nhân viên đếm | Quét mã, nhập số lượng theo vị trí, không sửa tồn PM |
| Phụ trách kiểm kê (Phuong) | Mở/chốt đợt, khóa khu, xuất báo cáo, điều phối kiểm lại, xuất MISA |
| Kế toán | Xác nhận hoặc từ chối dòng điều chỉnh, upload chứng từ sau khi nhập MISA |
| Admin chỉ xem | Xem báo cáo, không ghi số |
| **Ban giám đốc** **「Chờ xác nhận」** | Phê duyệt phương án giảm tồn lớn / write-off |
| **Người ghi ngoài danh mục chi nhánh** **「Chờ xác nhận」** | Quyết định ai được ghi điều chỉnh tồn ngoài danh mục tại từng chi nhánh |

## 3. Chuẩn bị

1. Xuất tồn và danh mục từ MISA đúng kho, đúng thời điểm mở đợt.
2. Phuong **mở đợt kiểm kê** trên app: nạp file tồn và danh mục cho **một kho** — ảnh chụp tồn giữ cố định đến khi chốt hoặc hủy đợt.
3. Nếu cửa hàng vẫn bán trong lúc kiểm: trước khi đếm tiếp hoặc chốt, nạp **Sổ chi tiết bán hàng** và **áp vào tồn sổ đợt** (trang Cập nhật bán hàng).

## 4. Đếm và khóa khu

1. Nhân viên chọn kho, vị trí, quét mã, nhập số lượng (ĐVT cơ sở).
2. Hàng ngoài danh mục: nhập một lần; lần sau app nhớ tên/giá **chỉ trong đợt đó** (tại Q7: quy tắc đối chiếu tồn ngoài danh mục theo tầng — xem báo cáo Chênh lệch Q7).
3. Phuong **khóa khu** sau khi xác nhận xong vị trí; nhân viên không ghi thêm vào khu đã khóa.
4. **Không** sửa tồn PM hoặc số đếm để “cho khớp” trong lúc đếm; sửa có lý do ở mục 8.

## 5. Chốt đợt

1. Khi toàn kho hoàn tất (hoặc theo kế hoạch từng giai đoạn): Phuong **chốt số** — đợt khóa vĩnh viễn, không thêm lượt đếm.
2. (Tùy chọn) Nạp tồn **lúc chốt** để so sánh biến động sau chốt — không thay tồn lúc mở đợt.
3. Xuất Excel chênh lệch / biên bản K9 từ app.

## 6. Phân tích lệch

1. **Báo cáo nhanh** và **báo cáo tổng hợp** (app): so tồn thực tế đã kiểm với tồn vận hành; tiền lệch theo **giá nhập** khi có; top 50 thiếu/dư; đối chiếu thiếu tiền với doanh thu TB/tháng (từ sổ bán hàng nộp).
2. **Phân tích** theo đợt (`/phan-tich`): KPI, nhóm hàng, xuất `ChiTietLech`.
3. **Chênh lệch Q7** (`/chenh-lech-q7`): phương án điều chuyển Q7 ↔ chi nhánh theo tồn sổ PM; vật tư y tế tách riêng; thuốc ngoài danh mục Q7.

## 7. Xử lý lệch thường gặp

| Tình huống | Hướng xử lý trên app |
|---|---|
| Nghi bán nhầm mã | Trang **Cấn trừ** — gửi kế toán xác nhận |
| Dư do bán tồn cũ (A &gt; B) | Trang **Bán dư** — trừ vào báo cáo sau khi lưu |
| Sai tồn PM (ĐVT, ảo) | **Sửa tồn PM** (ảnh chụp đợt), không đổi số đếm |
| Cần ghi đè số kiểm sau kiểm lại | **Sửa kiểm lại** + lý do |
| Điều chuyển hub Q7 | **Điều chuyển Q7** → xuất lệnh MISA |
| Điều chỉnh tồn MISA theo kiểm | **MISA** — tồn hiện tại + chênh kiểm |

## 8. Điều chuyển và chỉnh sổ Q7

1. Chỉ mã **trong danh mục đã kiểm** tại chi nhánh; vật tư y tế **không** điều chuyển.
2. Chênh dương: lấy tồn sổ **Q7** chuyển sang chi nhánh; không vượt tồn Q7.
3. Chênh âm: chi nhánh chuyển về Q7; không vượt tồn chi nhánh hiện tại.
4. Sau điều chuyển: phương án **tăng/giảm sổ Q7** so với số đã kiểm — xem báo cáo `DieuChinhQ7`.
5. **Hạch toán bút điều chỉnh** **「Chờ xác nhận」**: bộ phận kế toán ban hành quy tắc định khoản sau khi upload MISA.

## 9. Thuốc ngoài danh mục (Q7)

- Chỉ đợt Kho Địa điểm kinh doanh Q7.
- Tầng trệt so Kho 269A; tầng 2 và khu còn lại so Kho Công Ty.
- Điều chỉnh tồn ngoài danh mục **chỉ đọc/phân tích** trong báo cáo trừ khi ban hành quyết định riêng **「Chờ xác nhận」**.

## 10. Tồn đặc biệt (phân tích, không tự động ghi)

- **Q4 cũ 178 Hoàng Diệu:** tồn sót ghi nhận để phân tích chuyển về Q7 — không zero hóa trong báo cáo.
- **Tồn chưa kiểm đưa về 0:** chỉ trong báo cáo phân tích `bao-cao-ton-chua-kiem-ve-0` — thực hiện điều chỉnh PM chỉ khi có quyết định và quyền **「Chờ xác nhận」**.

## 11. Lưu trữ và ký duyệt

1. Biên bản K9 có giải trình → lưu PDF/Excel đã ký.
2. File MISA upload → lưu theo quy định kế toán.
3. Báo cáo tổng hợp định kỳ đính kèm email BGĐ **「Chờ xác nhận mẫu trình」**.

## 12. Cấm

- Không sửa Google Sheet tồn / Apps Script qua báo cáo này.
- Không ghi tồn kho qua agent hoặc script khi không có quy trình phê duyệt.
- Không dùng giá bán thay giá nhập trong báo cáo tổng hợp tiền lệch (trừ khi thiếu giá nhập — phải ghi rõ số dòng thiếu giá).

---

**Người soạn:** app kiểm kê (tự động) + bổ sung 30/12/2026  
**Trình ký:** **「Chờ xác nhận」** — Tổng giám đốc / Kế toán trưởng