# Quy trình kiểm kê và xử lý chênh lệch hàng tồn kho K9

**Phiên bản:** 1.1 — 30/12/2026  
**Phạm vi:** Các kho địa điểm kinh doanh K9 (chi nhánh và Kho Địa điểm kinh doanh Quận 7) sử dụng ứng dụng `kiem-ke-app` và phần mềm tồn kho MISA / eShop.

Tài liệu này thay slide quy trình ngắn, dùng trình ký nội bộ. Mọi mục ghi **「Chờ xác nhận」** là vai trò, thẩm quyền hoặc mẫu biểu **chưa** được ban hành — không coi là đã quyết định.

---

## 1. Mục đích và nguyên tắc

1. Xác định số tồn thực tế sau kiểm kê, đối chiếu với tồn trên phần mềm vận hành (PM) và tồn chụp lúc mở đợt.
2. Tách bạch các bước: **đếm** → **phân tích** → **điều chuyển** → **điều chỉnh sổ** → **hạch toán** (nếu có).
3. Mọi chỉnh sửa tồn PM, số đếm, hoặc số trên sổ đợt phải có **lý do**, **người thực hiện** và **nhật ký** trên app (audit).
4. Báo cáo tổng hợp tiền lệch dùng **giá nhập / giá vốn** khi có nguồn; **không** dùng giá bán thay thế. Thiếu giá phải ghi rõ số mã/dòng.

---

## 2. Vai trò và trách nhiệm

| Vai trò | Trách nhiệm chính | Ghi chú |
|---|---|---|
| **Nhân viên đếm** | Quét mã, nhập số lượng theo vị trí; không tự ý sửa tồn PM | Theo phân công từng kho |
| **Phụ trách kiểm kê** **「Chờ xác nhận」** | Mở/chốt đợt, khóa/mở khóa khu, điều phối kiểm lại, xuất báo cáo và file MISA | Mỗi thao tác ghi trên app cần **PIN quản trị** (theo cấu hình app) |
| **Kế toán** | Xác nhận hoặc từ chối dòng điều chỉnh; lưu chứng từ sau upload MISA | Không sửa số đã đếm |
| **Tài khoản chỉ xem (admin)** | Xem báo cáo, biên bản; không ghi số | Theo phân quyền app |
| **Ban giám đốc** **「Chờ xác nhận」** | Phê duyệt phương án giảm tồn lớn, write-off, hoặc ngoại lệ | Ngưỡng tiền/số lượng **「Chờ xác nhận」** |
| **Người phê duyệt điều chỉnh ngoài danh mục** **「Chờ xác nhận」** | Quyết định xử lý mã ngoài danh mục tại từng chi nhánh | Hiện chỉ phân tích tại Q7 |

---

## 3. Chuẩn bị trước kiểm kê

1. **Xuất dữ liệu MISA** đúng kho, đúng thời điểm: danh mục hàng, tồn kho mở đợt, và (khi cần) sổ chi tiết bán hàng.
2. **Phụ trách kiểm kê** **「Chờ xác nhận」** mở **đợt kiểm kê** trên app: nạp file tồn và danh mục cho **một kho**. Tồn chụp lúc mở đợt **cố định** đến khi chốt hoặc hủy đợt.
3. Nếu cửa hàng vẫn bán trong lúc kiểm: trước khi đếm tiếp hoặc chốt, nạp **Sổ chi tiết bán hàng** và **áp vào tồn chụp lúc mở đợt** (trang **Cập nhật bán hàng** — chỉ tài khoản được phép + PIN).
4. Phân khu/vị trí đếm; giao kế hoạch ngày và người đếm **「Chờ xác nhận mẫu phân công」**.

---

## 4. Đếm hàng và khóa khu

1. Nhân viên chọn **kho**, **vị trí**, quét mã, nhập **số lượng** (đơn vị tính cơ sở).
2. **Hàng ngoài danh mục:** nhập tên, đơn vị, giá (nếu yêu cầu) lần đầu; lần sau trong cùng đợt app có thể nhớ thông tin. Mã **ngừng theo dõi** bị chặn theo quy tắc app.
3. Sau khi hoàn tất một vị trí, **Phụ trách kiểm kê** **「Chờ xác nhận」** **khóa khu** (PIN). Nhân viên **không** thêm lượt đếm vào khu đã khóa.
4. **Cấm** chỉnh tồn PM hoặc số đếm chỉ để “cho khớp” trong lúc đếm. Mọi sửa sau đếm phải qua chức năng có lý do (mục 9).

---

## 5. Kiểm lại theo khu (recheck)

1. **Phụ trách kiểm kê** **「Chờ xác nhận」** lập **kế hoạch mẫu** các khu cần kiểm lại (PIN).
2. Nhân viên / phụ trách thực hiện **kiểm lại khu vực** trên các khu được giao; số lần 2 lưu riêng, không ghi đè lịch sử lần 1 trừ khi có quy trình sửa số được phép.
3. Khóa khu **không** chặn bảng kiểm lại (recount) theo thiết kế app.

---

## 6. Chốt đợt kiểm kê

1. Khi kho hoàn tất theo kế hoạch (hoặc theo từng giai đoạn): **Phụ trách kiểm kê** **「Chờ xác nhận」** thực hiện **chốt số** — đợt **khóa vĩnh viễn**, không thêm lượt đếm mới.
2. (Tùy chọn) Nạp tồn **lúc chốt** để theo dõi biến động sau chốt — **không** thay tồn lúc mở đợt.
3. Xuất **Excel chênh lệch**, **biên bản K9**, và các báo cáo chuyên đề (Q7, ngoài danh mục, v.v.).

---

## 7. Phân tích chênh lệch

1. **Báo cáo nhanh** (`/bao-cao-nhanh`) và **báo cáo tổng hợp** (`phan-tich-tong-hop-toan-canh`): so số đã kiểm với **tồn PM**; tách **thiếu** và **dư** (số lượng và tiền); top 50; đối chiếu thiếu tiền với **doanh thu trung bình/tháng** (từ sổ bán hàng đã nộp).
2. **Chênh lệch Q7** (`/chenh-lech-q7`): phương án **điều chuyển** Q7 ↔ chi nhánh theo tồn PM; **vật tư y tế** tách riêng; thuốc **ngoài danh mục** Q7 theo quy tắc tầng/kho sổ.
3. **Phân tích theo đợt** (`/phan-tich`): KPI, nhóm hàng, xuất chi tiết lệch.
4. Nguyên nhân trên báo cáo: ưu tiên **lý do ghi trên biên bản**; nếu không có thì ghi **suy luận** của hệ thống — **không** thay biên bản đã ký.

---

## 8. Xử lý theo tình huống (trên app)

| Tình huống | Hướng xử lý |
|---|---|
| Nghi bán nhầm mã | Trang **Cấn trừ** — gửi kế toán xác nhận |
| Dư do bán tồn cũ (thực tế > tồn chụp) | Trang **Bán dư** — trừ vào báo cáo sau khi lưu |
| Sai tồn PM (đơn vị, ảo) | **Sửa tồn PM** (ảnh chụp đợt), **không** đổi số đếm |
| Ghi đè số kiểm sau kiểm lại | **Sửa kiểm lại** + lý do + PIN |
| Điều chuyển hub Q7 | **Điều chuyển Q7** → xuất lệnh MISA |
| Điều chỉnh tồn MISA theo kiểm | **MISA** — tồn hiện tại + chênh kiểm |

---

## 9. Điều chuyển giữa Q7 và chi nhánh

1. Chỉ mã **trong danh mục đã kiểm** tại chi nhánh; **vật tư y tế không** điều chuyển.
2. Chênh **dương** (chi nhánh): Q7 chuyển sang chi nhánh theo phần dư, lấy từ **tồn PM Q7**, không vượt tồn Q7.
3. Chênh **âm** (chi nhánh): chi nhánh chuyển về Q7, không vượt tồn PM chi nhánh hiện tại.
4. Sau điều chuyển: lập phương án **tăng/giảm sổ Q7** so với số đã kiểm Q7 (báo cáo `DieuChinhQ7` / API chênh lệch).
5. **Hạch toán bút điều chỉnh** **「Chờ xác nhận」**: kế toán ban hành quy tắc định khoản sau upload MISA.

---

## 10. Thuốc ngoài danh mục (Q7)

- Chỉ đợt **Kho Địa điểm kinh doanh Q7** đang mở.
- **Tầng trệt** so tồn sổ **Kho 269A**; **tầng 2** và **khu còn lại** so **Kho Công Ty**.
- Điều chỉnh tồn ngoài danh mục trên PM: **chỉ đọc/phân tích** trong báo cáo trừ khi có quyết định riêng **「Chờ xác nhận」**.

---

## 11. Tồn đặc biệt (phân tích)

- **Q4 cũ (178 Hoàng Diệu):** ghi nhận tồn sổ còn sót để lập phương án chuyển về Q7 — không tự động zero hóa trong báo cáo.
- **Tồn chưa kiểm đưa về 0:** chỉ trong báo cáo phân tích — thực hiện trên PM khi có quyết định **「Chờ xác nhận」**.

---

## 12. Lưu trữ, ký duyệt và báo cáo định kỳ

1. Biên bản K9 có giải trình → lưu bản PDF/Excel **đã ký** theo quy định lưu trữ **「Chờ xác nhận thời hạn」**.
2. File MISA upload → lưu theo quy định kế toán.
3. Báo cáo tổng hợp định kỳ gửi BGĐ **「Chờ xác nhận mẫu trình」**.

---

## 13. Điều cấm

- Không sửa Google Sheet tồn / Apps Script thay cho quy trình app khi chưa được phép.
- Không ghi tồn kho qua script hoặc agent khi chưa có phê duyệt.
- Không dùng **giá bán** thay **giá nhập/vốn** trong báo cáo tổng hợp tiền lệch.

---

**Người soạn:** bộ phận triển khai app kiểm kê (bản văn bản 30/12/2026)  
**Trình ký:** **「Chờ xác nhận」** — Tổng giám đốc / Kế toán trưởng (tên và chức danh ký **「Chờ xác nhận」**)