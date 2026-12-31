# Hướng dẫn sử dụng — Admin / Kế toán (kiem-ke-app)

Tài liệu thao tác cho người quản trị và kế toán. Logic kỹ thuật chi tiết nằm ở [`CORE_LOGIC.md`](./CORE_LOGIC.md).

**Ai dùng tài liệu này**

| Vai trò (ô tên trên app) | Việc được làm |
|---|---|
| **Phuong** | Toàn quyền UI admin: mở/chốt đợt, khóa khu, xuất báo cáo, sửa tồn PM, cấn trừ, MISA, điều chuyển Q7… Mỗi thao tác ghi vẫn cần **PIN**. |
| **admin** | **Chỉ xem**: vào mọi trang báo cáo/phân tích, tải số liệu **không cần PIN**. Không ghi, không sửa, không xuất file ghi vào hệ thống. |
| **Ketoan** (hoặc tên chứa `ketoan` / `kế toán` / `kt`) | Xác nhận / từ chối / sửa SL đề xuất / đánh dấu đã upload trên `/ke-toan`; dùng `/misa-adjust` theo luồng KT. Không mở đợt, không sửa số đã kiểm. |
| Nhân viên (tên khác) | Chỉ đếm hàng trên trang Kiểm kê. |

> Gõ đúng tên **Phuong** / **admin** / **Ketoan** (không phân biệt hoa thường). Tên có thể bị giả — **PIN mới khóa thao tác ghi** của Phuong.

---

Thẻ chức năng được gom nhóm trên thanh điều hướng. Hướng dẫn từng thẻ (ai dùng, khi nào, các bước) nằm trên app tại [`/huong-dan`](/huong-dan).

## Mục lục

1. [Đăng nhập & PIN](#1-đăng-nhập--pin)
2. [Trang Kiểm kê (home) — đợt, báo cáo Excel, khu](#2-trang-kiểm-kê-home--đợt-báo-cáo-excel-khu). Thanh nhóm: Kiểm kê · Báo cáo · Xử lý lệch · MISA · Sửa số · Hướng dẫn.
3. [Mở đợt / nạp tồn / chốt / hủy](#3-mở-đợt--nạp-tồn--chốt--hủy)
4. [Xuất Excel báo cáo (DaKiem / ChenhLech…)](#4-xuất-excel-báo-cáo-dakiem--chenhlech)
5. [Thanh công cụ báo cáo (ReportWorkbench)](#5-thanh-công-cụ-báo-cáo-reportworkbench)
6. [Lọc danh mục & loại hàng](#6-lọc-danh-mục--loại-hàng)
7. [Phân tích `/phan-tich`](#7-phân-tích-phan-tich)
8. [Cấn trừ `/can-tru`](#8-cấn-trừ-can-tru)
9. [Kế toán xác nhận `/ke-toan`](#9-kế-toán-xác-nhận-ke-toan)
10. [Sửa tồn phần mềm `/sua-ton`](#10-sửa-tồn-phần-mềm-sua-ton)
11. [Xuất MISA kiểm kê 1 phần `/misa-adjust`](#11-xuất-misa-kiểm-kê-1-phần-misa-adjust)
12. [Điều chuyển Q7 ↔ CN `/misa-transfer`](#12-điều-chuyển-q7--cn-misa-transfer)
13. [Cập nhật tồn sổ từ sổ bán hàng `/cap-nhat-ban`](#13-cập-nhật-tồn-sổ-từ-sổ-bán-hàng-cap-nhat-ban)
14. [Luồng gợi ý sau kiểm kê](#14-luồng-gợi-ý-sau-kiểm-kê)
15. [Câu hỏi thường gặp](#15-câu-hỏi-thường-gặp)

---

## 1. Đăng nhập & PIN

### Bước vào app

1. Mở URL production (vd. `https://kiem-ke-app-mauve.vercel.app`).
2. Ở ô **Tên người dùng**, gõ đúng vai trò:
   - `Phuong` — admin đầy đủ  
   - `admin` — chỉ xem  
   - `Ketoan` — kế toán  
3. Chọn **kho** (tên đầy đủ trong danh sách).
4. Tên + kho được lưu trên trình duyệt (localStorage) cho lần sau.

### Khi nào cần PIN?

| Việc | Phuong | admin (xem) | Ketoan |
|---|---|---|---|
| Đếm hàng / quét mã | Có (như NV) | Không được ghi | Không (không đếm) |
| Mở đợt, refresh tồn, chốt, hủy | **PIN** | Không | Không |
| Xuất Excel từ trang Kiểm kê | **PIN** | Không (có thể tải xem theo UI viewer) | — |
| Tải báo cáo trên `/phan-tich`, `/can-tru`, … | **PIN** (trừ khi viewer/KT) | Tự tải, không PIN | Tự tải, không PIN |
| Sửa tồn `/sua-ton` | **PIN** | Chỉ xem | Không |
| Xác nhận KT / xuất MISA ghi | **PIN** khi API yêu cầu | Chỉ xem | Theo từng thao tác |

PIN = biến môi trường `ADMIN_PIN` (≥ 4 ký tự). Không ghi PIN vào tài liệu này.

### Chế độ chỉ xem (`admin`)

- Thanh công cụ và các trang phân tích/MISA vẫn mở được.
- Banner / chú thích: *chỉ xem — không lưu, không gửi, không sửa số*.
- Nút ghi (mở đợt, chốt, sửa tồn, xác nhận…) bị chặn hoặc không hiện.

---

## 2. Trang Kiểm kê (home) — đợt, báo cáo Excel, khu

Đường dẫn: `/`

### Khung quản trị (chỉ hiện khi tên = Phuong)

- **Mở đợt kiểm kê** — nhập 2 file Excel (xem mục 3).
- **Chốt số kho** — khóa đợt vĩnh viễn (cần xác nhận tóm tắt).
- **Hủy đợt** — chỉ đợt đang mở; đợt test nên **Hủy**, không chốt.
- **Nạp lại tồn** / **Cập nhật danh mục** / **Tồn lúc chốt** (tuỳ chọn).
- **Kỳ kiểm kê cho báo cáo / biên bản** — chọn kỳ đang mở hoặc bất kỳ kỳ đã chốt; Excel, biên bản cả CN và panel khu dùng kỳ đó.
- **Xuất báo cáo Excel** — nhiều sheet (mục 4).
- **Biên bản theo vị trí (A4)** — panel Khu / vị trí: **In biên bản A4** hoặc Excel từng khu để hai bên ký (ưu tiên dùng cái này).
- **Biên bản cả chi nhánh** — Excel tổng (có thể rất dài); chỉ khi cần file lưu trữ cả kho.
- **Khóa khu** — panel khu (`ZonePanel`); khóa/mở vẫn cần PIN.

### Nhân viên đang đếm

- Quét mã / tìm tên → nhập SL → lưu theo vị trí (vd. `Kho thuốc`, `Sảnh`).
- Camera liên tục: quét → nhập SL → **OK** để quét mã tiếp. **Bỏ qua** không lưu mã vừa quét. **Hủy scan** về nhập tay. Mã ngừng theo dõi không được nhận.
- Mã trong danh mục và có tồn kho đợt này: vào thẳng nhập số lượng. Không thấy mã, hàng ngoài danh mục, hoặc tồn 0: **Xác nhận**, **Quét lại**, hoặc **Nhập tay**. Chưa xác nhận thì không lưu.
- Mã ngoài danh mục có mã vạch, lần đầu: nhập tên, size, giá rồi số lượng. Lần sau quét cùng mã: hiện tên đã lưu, chỉ nhập số lượng.
- Cảnh báo đếm trùng: chọn **Cộng thêm** hoặc **Không lưu**. Muốn **thay số** → Phuong sửa ở **Lịch sử**.
- **Xem khu / vị trí:** mọi tài khoản đều thấy panel vị trí (không cần PIN); in/tải phiếu recheck không cần PIN.

### Khóa khu (cuốn chiếu)

1. Kiểm xong một vị trí → **Khóa khu** (PIN, chỉ Phuong).
2. In / tải **phiếu recheck** (HTML hoặc Excel) — không cần PIN.
3. Đối chiếu; nếu lệch → **Mở khóa** → sửa lịch sử → khóa lại.

### Biên bản theo mẫu K9 (khuyến nghị — có giải trình)

1. Đăng nhập **Phuong** (PIN) hoặc **admin** → mở **/bien-ban** (nút **Biên bản mẫu K9** trên trang chủ).
2. Chọn kho / **kỳ kiểm kê** (🟢 mở hoặc 🔒 đã chốt) → **Tải số liệu**. Bảng **Khớp kho** hiện tiền khớp, dư/thiếu (SKU, SL, tiền). Mã **chưa kiểm** (toàn chi nhánh) điền A = 0 và tính **thiếu**.
   - Bảng Chi tiết mặc định lọc **Chỉ mã lệch**. Gõ mã/tên vào ô tìm để **vẫn thấy mã khớp kho**, rồi sửa giải trình. Phuong bấm **Sửa số** để sang `/sua-kiem-lai`.
3. Chọn phạm vi: **Toàn chi nhánh** hoặc **một vị trí**.
4. Điền thông tin chung + **giải trình cửa hàng** (mục III). Với **thuốc / vật tư**, app tự điền nhóm «Xuất cho dịch vụ/điều trị chưa trừ kho» và giải trình «Hàng có xuất vật tư; kế toán xuất sau» (có thể sửa). Các mã khác vẫn nhập tay.
5. **Lưu giải trình** (lưu DB theo đợt + phạm vi, gồm default thuốc/VT đang hiện).
6. **Xuất Excel theo mẫu K9** (đúng file mẫu) hoặc **Xuất PDF** (hộp thoại in → Lưu thành PDF) / In A4 để ký — lý do đã điền sẵn.
7. Nếu trình duyệt báo chặn cửa sổ in: cho phép pop-up cho domain app, hoặc dùng **Xuất Excel** rồi in từ file. PDF/In dùng cửa sổ tạm (không `noopener` giả chặn) + fallback iframe nếu pop-up thật sự bị chặn.

### Import NXTK → cột Nghi vấn (không vào mẫu K9)

1. Trên trang chủ (trước khi tải báo cáo Excel) hoặc trên `/phan-tich` / `/can-tru` / `ReportWorkbench`: chọn file **CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA**.
2. App lọc theo kho đang chọn, gắn cột **Nghi vấn** (sai ĐVT, tồn NXTK ≠ HT, ĐVT nhập đếm lệch, mã không có trong NXTK).
3. Xuất báo cáo Excel / sheet phân tích / cấn trừ sẽ có cột này. **Biên bản mẫu K9 không có cột Nghi vấn.**

### In / xuất biên bản nhanh theo vị trí (A4)

1. Panel **Khu / vị trí** → **In biên bản A4** / Excel biên bản (ký nhanh, không qua form giải trình mẫu K9).
2. Hộp thoại in: khổ **A4**; ký Bên đi kiểm + Bên cửa hàng.

### Xuất biên bản cả chi nhánh (Excel cũ / file tổng)

1. Phuong/admin/Ketoan → **Biên bản cả CN** (có cảnh báo nếu quá dài).
2. Không thay mẫu K9; dùng khi cần file tổng nội bộ.

---

## 3. Mở đợt / nạp tồn / chốt / hủy

### 3.1 Mở đợt mới

1. Đăng nhập **Phuong**, chọn đúng kho.
2. Bấm **Mở đợt kiểm kê**.
3. Chọn:
   - File **danh mục**: `Nhập khẩu cập nhật thông tin hàng hóa…xlsx`
   - File **tồn kho**: `TỔNG HỢP TỒN KHO…xlsx` (một file nhiều kho; app chỉ lấy dòng của kho đang chọn)
4. Nhập **PIN** → chờ thành công.
5. Kiểm tra: đợt hiện **đang mở** (🟢), tiến độ bắt đầu từ 0%.

**Lưu ý**

- Mỗi kho chỉ **1 đợt mở** tại một thời điểm.
- Tồn trên đợt lúc mở là ảnh chụp. Khi cửa hàng vẫn bán trong lúc kiểm, dùng **Cập nhật bán hàng** (`/cap-nhat-ban`) để trừ SL bán vào tồn sổ. *Nạp lại tồn* chỉ khi đợt chưa có dòng kiểm. *Sửa tồn PM* vẫn dùng cho sai ĐVT / tồn ảo.
- Nếu nạp tồn lỗi, đợt vừa tạo bị xóa (không để đợt rỗng).

### 3.2 Nạp lại tồn / cập nhật danh mục

- **Nạp lại tồn**: thay ảnh chụp tồn của đợt **đang mở**. Lượt đếm cũ giữ `sys_qty` đã lưu lúc đếm.
- **Cập nhật danh mục**: cập nhật hàng hóa toàn hệ thống, không gắn một đợt.
- **Tồn lúc chốt** (tuỳ chọn trước chốt): lưu cột riêng để so “chênh sau bán hàng”.

### 3.3 Chốt số

1. Xem tóm tắt: số **chưa kiểm**, số **lệch**.
2. Nhập PIN → xác nhận chốt.
3. Sau chốt: **không** thêm/sửa/xóa lượt đếm (database khóa). Báo cáo vẫn xem/xuất được.

### 3.4 Hủy đợt đang mở

1. Chọn **Hủy đợt** → gõ lại **tên đầy đủ kho** để xác nhận → PIN.
2. Xóa counts + đợt. Dùng cho đợt thử / mở nhầm. **Đợt đã chốt không hủy được.**

---

## 4. Xuất Excel báo cáo (DaKiem / ChenhLech)

Trên trang Kiểm kê (Phuong + PIN), hoặc qua `/api/export`.

### Các sheet chính

| Sheet | Nội dung |
|---|---|
| **TongHop** | KPI: % đã kiểm, khớp / dư / thiếu / chưa kiểm / ngoài DM, tổng SL dư–thiếu |
| **DaKiem** | **Mọi mã đã kiểm trong DM** — gồm **Khớp** + Dư + Thiếu (kết quả kiểm kê đầy đủ theo SKU) |
| **ChenhLech** | Chỉ mã **lệch** (không gồm Khớp) — dùng xử lý lệch / MISA / điều chuyển |
| **ChuaKiem** | Có tồn nhưng chưa đếm |
| **NgoaiDanhMuc** | Hàng ngoài danh mục |
| **CanDemLai** | Lệch lớn (≥ 10 đơn vị **hoặc** ≥ 20% tồn) |
| **ChiTietLuotDem** | Từng lượt: thời gian, vị trí, người, SL |
| **ThongTinDot** | Thông tin đợt |

**Công thức lệch:** `Chênh lệch = Thực tế (A) − Hệ thống lúc mở đợt (B)`.

Giá trị **tiền** không nằm trong Excel chốt này — xem ở `/phan-tich` và `/can-tru`.

---

## 5. Thanh công cụ báo cáo (ReportWorkbench)

Các trang sau dùng chung khung tải báo cáo:

`/phan-tich` · `/can-tru` · `/ban-du` · `/ke-toan` · `/misa-adjust` · `/misa-transfer` · `/chenh-lech-q7` · `/bao-cao-kiem-lai` · (điều hướng từ ToolNav theo 5 nhóm: Kiểm kê, Báo cáo, Xử lý lệch, MISA, Sửa số). Hướng dẫn từng thẻ: `/huong-dan`.

### Báo cáo kiểm lại `/bao-cao-kiem-lai`

Trang chỉ đọc, không hỏi PIN. Chọn cửa hàng và kỳ kiểm. Trang hiện:

1. Các khu đã kiểm đếm lại: tên khu, tình trạng, số mã, số khớp, số lệch, số lượng lần đếm một, số lượng kiểm lại.
2. Từng mã của các khu đó: số đếm lần một, số kiểm lại, chênh lệch.
3. Các lần chỉnh sửa số sau kiểm lại: mã, số trước, số sau, người sửa, lúc sửa, số kiểm lại liên quan.

Nếu số đếm lần một bị sửa sau khi khu đã kiểm lại, dòng được đánh dấu vì kết quả kiểm lại đó không còn dùng được.

### Cách tải số

1. Vào trang (vd. **Phân tích**).
2. Chọn **kho** + **kỳ kiểm kê** (🟢 mở hoặc 🔒 đã chốt — mọi kỳ của kho, không chỉ kỳ đang mở).
3. **Phuong**: nhập PIN → **Tải báo cáo**.  
   **admin / Ketoan**: báo cáo thường **tự tải** khi đã chọn kho + đợt.
4. (Tuỳ chọn) Đè Excel nhóm/giá nếu thiếu meta web.
5. Dùng hai hàng **lọc** (mục 6) rồi thao tác phía dưới.

Nhóm + giá lấy từ database web (`public.products`: `category_group`, giá). Fallback `data/nhom-map.json`.

---

## 6. Lọc danh mục & loại hàng

Hiện trên mọi trang ReportWorkbench sau khi đã tải báo cáo.

### 6.1 Lọc danh mục

| Nút | Ý nghĩa |
|---|---|
| **Tất cả** | Trong DM + ngoài DM |
| **Trong danh mục** | Chỉ hàng trong DanhSach |
| **Ngoài danh mục** | Badge “Ngoài DM” |

### 6.2 Lọc loại hàng

| Nút | Ý nghĩa |
|---|---|
| **Tất cả loại** | Không lọc |
| **Thuốc / vật tư** | `category_group = THUOC`, ngành `VT`, hoặc nhãn nhóm Thuốc / Vật tư / Vitamin·TPCN… |
| **Hàng hóa** | `category_group = HANG_HOA` (trừ ngành VT), hoặc nhãn Hàng hóa… |

- Badge đếm cập nhật theo từng nút.
- **Phân tích / cấn trừ / KT / MISA / điều chuyển** đều tôn trọng hai bộ lọc này khi nạp từ DB.

---

## 7. Phân tích `/phan-tich`

### Xem nhanh

1. Tải báo cáo + chọn lọc DM / loại hàng.
2. KPI: % đã kiểm, **khớp kho** (tiền / SKU / SL), dư và thiếu (SKU / SL / tiền). Mã **chưa kiểm** tính vào thiếu (A = 0).
3. Biểu đồ cơ cấu trạng thái (SKU) + bảng **Cơ cấu theo giá trị** + lệch theo nhóm.
4. **Bỏ nhóm**: bỏ chọn nhóm hàng → KPI/biểu đồ tính lại (xem “nếu không tính nhóm đó”).
5. Biểu đồ top mã lệch (theo |SL|) — chỉ hỗ trợ nhìn nhanh.

### Chi tiết mã lệch (đầy đủ)

- Bảng **Chi tiết mã lệch**: **toàn bộ** mã lệch trong phạm vi lọc (không cắt top).
- Cột: mã, tên, DM, **loại**, nhóm, HT, TT, **lệch SL**, **đơn giá**, **lệch tiền ±**, trạng thái.
- Cuộn trong bảng để xem hết; dòng tiêu đề có số lượng mã + tổng |SL| / tiền.

### Xuất sheet phân tích

Nút **Xuất sheet phân tích** → Excel gồm:

- `TongHop`, `TheoNhom`, `CoCauGiaTri`
- **`ChiTietLech`**: đủ mã lệch (kể cả chưa kiểm tính thiếu) + SL + đơn giá + lệch tiền + loại hàng

---

## 8. Cấn trừ `/can-tru`

Mục tiêu: chọn cặp **dư ↔ thiếu** nghi bán nhầm mã → gửi kế toán. **Không** sửa số đã kiểm, **không** thay file MISA.

### Bước làm

1. Tải báo cáo đợt + lọc DM / loại hàng nếu cần.
2. Xem bảng **Lệch tiền theo mã** (đủ mã: SL + đơn giá + lệch tiền).
3. Điều chỉnh ngưỡng điểm cặp (slider) → duyệt gợi ý.
4. Với mỗi cặp: **OK** (đưa vào BC cấn trừ) hoặc từ chối / ghi chú.
5. **Lưu workspace** (ghi DB `offset_workspace` + audit).
6. **Gửi BC cấn trừ** → tạo dòng `adjust_lines` chờ KT.
7. Xem / xuất danh sách **còn recheck** (lệch còn lại sau khi trừ SL đã cấn) — đủ mã, có tiền còn lại.

### Liên kết tiếp

- Upload tồn thực tế / phiếu MISA: `/misa-adjust`
- Xác nhận KT: `/ke-toan`

---

## 9. Kế toán xác nhận `/ke-toan`

### Luồng trạng thái

`draft` → `cho_xac_nhan` → `da_xac_nhan` / `tu_choi` → `da_upload`

### Thao tác

1. Tải báo cáo (kho + đợt). Lọc DM / loại hàng sẽ giới hạn danh sách đang xem.
2. Lọc theo trạng thái / ô tìm mã.
3. Chọn dòng →:
   - **Gửi chờ KT** (`submit`)
   - **Xác nhận** / **Từ chối** (từ chối cần lý do)
   - **Đánh dấu đã upload**
4. Sửa **SL đề xuất** (Phuong hoặc Ketoan).
5. Phuong có thể **xóa** dòng `adjust_lines` (không đụng tồn kho).
6. Xem **nhật ký dấu vết** (audit) phía dưới.

---

## 10. Sửa tồn phần mềm `/sua-ton`

Dùng khi **sai ĐVT / tồn ảo** trên ảnh chụp đợt (ví dụ chuyển nhầm thùng↔cái làm `stock.qty` phình). Sửa **một lần** → mọi báo cáo (Excel, phân tích, MISA từ DB) thấy số mới sau khi tải lại.

**Không** đổi số thực tế đã đếm (`count_qty`).

### Sửa mới

1. Đăng nhập **Phuong** → `/sua-ton`.
2. Chọn kho + **kỳ kiểm kê** (mở hoặc đã chốt) → nhập PIN khi được hỏi.
3. Tra mã → xem tồn PM hiện tại.
4. Nhập **tồn đúng** + **ghi chú** (≥ 5 ký tự) → lưu.
5. Hệ thống cập nhật `stock.qty`, đồng bộ `sys_qty` lịch sử đếm trong DM, ghi audit `correct_stock`.

### Lịch sử / sửa lại / hoàn tác

- Bảng nhật ký các lần `correct_stock` / `undo_correct_stock`.
- **Sửa lại**: nạp mã + số hiện tại vào form → gọi sửa mới.
- **Hoàn tác**: chỉ lần sửa **mới nhất** của mỗi mã; từ chối nếu tồn đã đổi sau đó hoặc đã undo. Khôi phục về số `before` của lần sửa.

---

## 11. Xuất MISA kiểm kê 1 phần `/misa-adjust`

Xuất file nhập khẩu **kiểm kê 1 phần** lên MISA để chỉnh tồn thực tế.

### Công thức

**SL xuất MISA = tồn hệ thống hiện tại (file TỔNG HỢP mới) + chênh lệch kiểm kê (A − B)**  
→ bù bán hàng trong lúc đợt còn mở / sau kiểm.

### Các bước (đúng thứ tự)

1. **Tải báo cáo** đợt trên khung trên; chọn lọc DM / loại hàng nếu chỉ xử lý một phần.
2. **Nạp lệch** từ một trong các nguồn:
   - **Từ DB đợt** (theo lọc đang chọn)
   - **Từ KT đã xác nhận**
   - (Tuỳ chọn) Excel lệch
3. **Bắt buộc** upload **TỔNG HỢP TỒN KHO hiện tại** đúng kho đang xử lý.
4. **Bắt buộc** upload danh mục MISA «**Nhập khẩu cập nhật thông tin hàng hóa**».
   - Chỉ xuất mã **có trong** file danh mục.
   - Mã thiếu → hiện danh sách + **tải mẫu tạo hàng** trên MISA trước, rồi upload lại danh mục / xuất lại.
5. Kiểm tra bảng (có thể lọc chỉ lệch).
6. **Xuất file** — tối đa **200 SKU / file** (app tách nhiều file nếu vượt).
7. Import từng file lên MISA theo hướng dẫn phần mềm kế toán.

Tài khoản **admin** chỉ xem; không xuất ghi.

---

## 12. Điều chuyển Q7 ↔ CN `/misa-transfer`

**Đường riêng** xử lý lệch bằng **lệnh điều chuyển** với hub Quận 7 — **không** thay phiếu kiểm kê 1 phần.

### Quy tắc chiều

| Tình huống | Hướng | Số lượng (cap) |
|---|---|---|
| Thực tế > sổ (A > B) | **Q7 → CN** | A − B, **không vượt tồn Q7** |
| Thực tế < sổ (A < B) | **CN → Q7** | B − A, **không vượt tồn CN** |

Không chọn đợt kho Q7 làm chi nhánh đang xử lý.

### Các bước

1. Chọn kho **chi nhánh** (không phải Q7) + đợt → tải báo cáo + lọc.
2. Nạp lệch từ DB / KT (giống MISA).
3. Upload **TỔNG HỢP TỒN KHO** có đủ **CN + Q7**.
4. Upload **danh mục MISA** (cùng cổng «Nhập khẩu cập nhật thông tin hàng hóa»).
5. Xem tóm tắt 2 chiều + phần **còn lại** (Q7 hết tồn / thiếu DM…).
6. Xuất từng chiều (**Q7→CN** / **CN→Q7**) — **tách 2 nhóm**, mỗi nhóm **≤ 200 SKU / file**:
   - **Trong DM** → file lệnh điều chuyển (import MISA, không cảnh báo thiếu mã).
   - **Ngoài DM** → file riêng (mẫu tạo hàng + SL điều chuyển) — tạo hàng trên MISA trước, rồi upload lại DM và xuất lại lệnh.

---

## 13. Cập nhật tồn sổ từ sổ bán hàng `/cap-nhat-ban`

Dùng khi kiểm kê nhiều ngày mà cửa hàng vẫn bán (Quận 7 khoảng 4 ngày: kiểm kho trước, khóa khu, rồi lần ra khu bán).

1. Chọn kho + file **Sổ chi tiết bán hàng** cộng dồn từ ngày mở đợt.
2. **Từ ngày** = ngày lấy tồn; **Đến ngày** = ngày bán cần trừ.
3. **Xem trước** tồn trước / sau và dòng bị từ chối.
4. Phuong + PIN: **Áp vào tồn sổ**. Không xóa lượt đếm. Khu đã khóa giữ số đã kiểm.
5. Tải lại báo cáo sau lần áp. Chi tiết thao tác Q7: [`Q7_CAP_NHAT_TON_BAN.md`](./Q7_CAP_NHAT_TON_BAN.md).

Mỗi lần nộp lại file cộng dồn của cùng khoảng ngày. Không nộp riêng doanh số một ngày.

---

## 14. Luồng gợi ý sau kiểm kê

Thứ tự thực tế thường dùng:

1. **Đếm xong / chốt** (hoặc giữ mở nếu còn bán) → xuất Excel **DaKiem** + **ChenhLech**.
2. `/phan-tich` — lọc **Thuốc·VT** / **Hàng hóa**, xem đủ mã lệch + tiền; xuất `ChiTietLech`.
3. (Tuỳ chọn) `/sua-ton` nếu phát hiện tồn PM ảo.
4. `/can-tru` — chọn cặp nghi nhầm mã → gửi KT.
5. `/ke-toan` — xác nhận dòng điều chỉnh.
6. Xem tổng hợp mọi chi nhánh với Q7: `/chenh-lech-q7` (chỉ đọc, không cần PIN). Trang này chuyển số trên phần mềm từ tồn sổ Q7, không cắt theo số đã kiểm Q7; tách vật tư y tế khỏi điều chuyển; sau điều chuyển hiện tồn sổ Q7 còn lại so với số kiểm và phương án tăng hoặc giảm sổ Q7. Ưu tiên lệch bằng tồn hub: `/misa-transfer` (Q7 ↔ CN).
7. Song song / phần còn lại: `/misa-adjust` (kiểm kê 1 phần MISA).
8. Phần Q7 hết hàng / thiếu danh mục: lập bảng riêng + tạo hàng MISA rồi xuất lại.

---

## 15. Câu hỏi thường gặp

**Vì sao tài khoản `admin` không mở được đợt?**  
Đúng thiết kế: `admin` = chỉ xem. Dùng `Phuong` + PIN để ghi.

**Xuất Excel không thấy mã khớp?**  
Xem sheet **DaKiem** (có Khớp). Sheet **ChenhLech** cố ý chỉ mã lệch.

**Bảng phân tích trước đây chỉ ~25 mã?**  
Đã đổi: bảng chi tiết + sheet `ChiTietLech` hiện **toàn bộ** mã lệch; biểu đồ top vẫn rút gọn.

**Lọc “Thuốc / vật tư” thiếu mã?**  
Kiểm tra nhóm trên web (`category_group` / `sku_industry`) hoặc map DanhSach. Mã “Chưa phân nhóm” chỉ hiện ở **Tất cả loại**.

**MISA báo thiếu mã?**  
Upload đúng file «Nhập khẩu cập nhật thông tin hàng hóa». Trên `/misa-transfer`, mã ngoài DM ra file riêng (không vào lệnh import); tạo hàng trên MISA → upload lại DM → xuất lại lệnh trong DM. Trên `/misa-adjust`, cổng danh mục vẫn chỉ xuất mã trong DM.

**Vì sao SL MISA ≠ số thực tế đã đếm?**  
Vì cộng thêm **tồn hiện tại** trên file TỔNG HỢP mới (bán hàng sau ảnh chụp đợt).

**Sửa tồn PM có đổi số đã đếm không?**  
Không. Chỉ đổi tồn phần mềm (ảnh chụp); chênh lệch = thực tế − tồn PM mới.

**Đợt test nên làm gì?**  
**Hủy đợt**, không chốt (chốt khóa vĩnh viễn).

---

*Cập nhật theo bản production sau PR lọc loại hàng & chi tiết lệch đầy đủ. Khi đổi luồng nghiệp vụ, sửa file này cùng commit với `CORE_LOGIC.md` nếu đụng bất biến / báo cáo.*
