# Logic cốt lõi của ứng dụng Kiểm kê (kiem-ke-app)

> **Mục đích:** ghi lại những quy tắc mà nếu sửa sai sẽ làm hỏng số liệu kiểm kê.
> **Ai đọc:** người và AI sửa dự án. **Đọc file này TRƯỚC KHI sửa** `app/api/*`, `lib/*`, `supabase/migrations/*`, `app/page.tsx`.
> **Quy tắc:** thay đổi nào chạm vào mục 3 (Bất biến) hoặc mục 5 (Báo cáo) phải cập nhật file này trong cùng commit.
>
> Trạng thái file: **ĐÃ DUYỆT** (03/12/2026). Báo cáo v2 đã lên `main`. Khóa khu + phiếu recheck: nhánh `feature/zone-lock-slip`.
> Kiểm lại khu vực / mẫu spot-check: mục **4.4f** (migration `kiemke_recount`).
> Đợt Q7 id 6 là **đợt test** — dùng **Hủy đợt**, không chốt số.

---

## 1. Tổng quan

- Ứng dụng kiểm kê hàng hóa dùng trên điện thoại và máy tính, cho nhiều cửa hàng (kho).
- Nhân viên quét hoặc tìm hàng, nhập số lượng thực tế. Admin mở đợt, chốt số, xuất báo cáo chênh lệch.
- Công nghệ: Next.js 16 (App Router, có thay đổi so với bản cũ, xem `AGENTS.md`), React 19, Bootstrap 5, TypeScript.
- Dữ liệu: Supabase Postgres, schema `kiemke`. Trình duyệt **không** gọi thẳng database; mọi truy cập đi qua `app/api/*` bằng khóa bí mật phía máy chủ (`lib/supabase.ts`).
- Triển khai: Vercel, dự án `kiem-ke-app`, nhánh `main` là bản chính.

## 2. Mô hình dữ liệu (schema `kiemke`)

| Bảng | Vai trò | Khóa / ràng buộc quan trọng |
|---|---|---|
| `stores` | Danh sách kho. Tên phải khớp `lib/stores.ts` | `name` duy nhất |
| `products` | Danh mục hàng hóa (mã hàng, tên, ĐVT, mã vạch, `catalog_kind`: `in`/`out`, `tracked`) | `ma_hang` |
| `product_barcodes` | Mã vạch phụ của đơn vị lớn (thùng, hộp): `dvt`, `ty_le` (quy đổi ra đơn vị cơ sở) | `ma_vach_norm` |
| `sessions` | Đợt kiểm kê của một kho: `open` hoặc `closed` | Chỉ **1 đợt mở / kho** (unique index `sessions_one_open_per_store`) |
| `stock` | Ảnh chụp tồn kho **của từng đợt** (kèm tên, ĐVT lúc đó) | PK `(session_id, ma_hang)` |
| `counts` | Từng lượt đếm: `count_qty`, `sys_qty` (tồn lúc lưu), `diff`, `location`, `user_name`, `is_outside`, `client_id`, `size`, `price` (ngoài DM) | `client_id` duy nhất (chống ghi trùng khi gửi lại) |
| `zone_locks` | Khu (vị trí) đã khóa trong đợt: không thêm/sửa/xóa `counts` thuộc khu đó | PK `(session_id, location_norm)` |
| `recount_plans` | Kế hoạch mẫu kiểm lại theo đợt (số khu đề xuất / đã chọn) | PK `session_id` |
| `recount_zones` | Trạng thái kiểm lại từng khu (`planned`/`open`/`completed`) + snapshot % lệch | Unique `(session_id, location_norm)` |
| `recount_counts` | Lượt đếm **lần kiểm lại** (tách khỏi `counts`) | `client_id` duy nhất |

Chuẩn hóa mã: `kiemke.norm(t)` = chữ thường, bỏ mọi ký tự không phải a-z, 0-9. Dùng để so khớp mã hàng và mã vạch.
Quét mã (`scan_lookup`): khớp biến thể UPC-A 12 số ↔ EAN-13 (thêm/bớt `0` đầu). Nếu nhiều SP cùng mã vạch → chọn ưu tiên (có trong tồn đợt → trong danh mục → mã ngắn); không còn trả "không tìm thấy" chỉ vì trùng mã vạch.

Migrations (chỉ thêm mới, không sửa file đã áp dụng):
`20261202151335_kiemke_schema.sql`, `20261202160000_kiemke_sessions.sql`, `20261202170000_kiemke_excel_import.sql`,
`20261203130000_kiemke_catalog_kind.sql`, `20261203131000_kiemke_search_catalog_kind.sql`,
`20261203150000_kiemke_tracked.sql`, `20261222040000_kiemke_outside_catalog_remember.sql`,
`20261222041000_kiemke_outside_remember_recount_norm.sql`.

`catalog_kind = 'in'`: hàng trong DanhSach (có mã). `catalog_kind = 'out'`: ngoài danh mục gốc (không mã vạch/mã chuẩn, mã sinh `NDM-…`); vẫn tìm được theo tên, badge **Ngoài danh mục**. Lượt đếm thủ công ngoài DM vẫn dùng `counts.is_outside` như cũ.

Khi **cùng tên** (hoặc tên lồng nhau) có cả `in` và `out`, `search_products` / `scan_lookup` **chỉ hiện bản trong danh mục** (`has_in_catalog_twin`).

Tồn ngoài DM lấy từ Google Sheet LichSu (+ map mã trong DM nếu khớp): sau `open`/`refresh` tồn Excel, `mergeOutsideStockIntoSession` ghi thêm vào `stock` đợt đang mở — `sysQty` hiện khi quét/tìm.

`tracked = false` (**Ngừng theo dõi**): ẩn khỏi `scan_lookup` / `search_products` / `lookup_product`; quét mã trả `stopped: true` (không mở form ngoài DM). Nạp lại danh mục (`import_catalog`) **không** reset cờ này. Đánh dấu bằng `mark_untracked`.

Cột **Trạng thái** trên sheet `Danh sách hàng hóa` (khớp `Mã hàng hóa`) là cổng chọn mã. Chỉ `Đang theo dõi` được quét, tìm, gõ và ghi. `Ngừng theo dõi` bị chặn dù `tracked` còn true. Mã không có trên file đó giữ `tracked`. API `/api/search`, `/api/product`, `/api/save`, `/api/save-outside` và đổi mã trên lịch sử áp dụng cổng này (`lib/catalog-active.ts`, bản trạng thái `lib/product-list-status.json`). Không dùng `public.products.is_active` để chặn mã vắng mặt trên file. App chưa nạp file Excel này; sau deploy, nguồn bền là bản trạng thái đi kèm app. Không xóa `counts` / báo cáo cũ; sửa số của dòng đã ghi vẫn được.

## 3. Bất biến, KHÔNG ĐƯỢC phá vỡ

1. **Đợt đã chốt là bất biến.** Trigger `sessions_guard`, `counts_guard`, `stock_guard` chặn thêm, sửa, xóa ở tầng database (lỗi `55000` → HTTP 409). Không viết code hay migration nào vô hiệu hóa các trigger này. Ngoại lệ: `import_legacy` bật cờ `kiemke.importing` (INSERT dữ liệu cũ); `correct_stock_qty` bật `kiemke.correct_stock` (UPDATE tồn 1 mã — mục 4.7).
2. **Mỗi kho tối đa 1 đợt đang mở.** Các kho độc lập nhau. Kho A mở/chốt không ảnh hưởng kho B.
3. **Mọi số liệu gắn với một đợt.** Tồn kho là ảnh chụp theo đợt (`stock.session_id`). Báo cáo, tiến độ, tra cứu "đã kiểm" đều tính trên đợt, không tính trên tồn kho hiện tại hay danh mục hiện tại. Đổi danh mục sau này **không** làm đổi báo cáo đã chốt.
4. **`count_qty` luôn là số lượng theo đơn vị cơ sở của mặt hàng** (đơn vị trong cột `dvt` của `stock`). Xem mục 6.
5. **Ghi kiểm kê chỉ qua hàm `kiemke.add_count`.** Hàm tự tìm đợt đang mở của kho, tự lấy `sys_qty` từ ảnh chụp, từ chối nếu không có đợt mở. Không insert thẳng vào `counts` từ API.
6. **Chống ghi trùng bằng `client_id` (UUID).** App tự gửi lại khi mất mạng; `add_count` trả `null` nếu `client_id` đã tồn tại, API coi là thành công (`duplicate: true`).
7. **Chỉ máy chủ được chạm database.** RLS bật, không có policy nào; quyền chỉ cấp cho `service_role`. Khóa bí mật `SUPABASE_SECRET_KEY` không bao giờ đưa xuống trình duyệt (`lib/supabase.ts` chỉ dùng phía server). Schema `kiemke` phải nằm trong *Exposed schemas* của Supabase.
8. **Hành động quản trị cần PIN.** Mở đợt, nạp lại tồn, cập nhật danh mục, chốt số, xuất báo cáo: `checkAdminAccess` (`lib/admin-auth.ts`) kiểm `ADMIN_PIN` (≥ 4 ký tự) hoặc header `x-admin-token` = `ADMIN_SYNC_TOKEN`. UI sửa (mở đợt, khóa khu, ghi số…) chỉ khi tên là **Phuong**; gõ tên đó **không** thay PIN. Tên **admin** (`isViewerName`) mở mọi trang ở chế độ **chỉ xem** (đọc báo cáo không cần PIN); mọi API ghi từ chối tên này. Tên **Ketoan** sửa phần kế toán (xác nhận / từ chối / SL đề xuất / đánh dấu upload / file MISA), không sửa số đã kiểm, không mở đợt. Tên vẫn có thể giả mạo — PIN mới là khóa sửa của Phuong.
9. **Tên kho chuẩn hóa một chỗ:** `lib/stores.ts` (`STORE_LIST`, `canonicalStoreName`, `displayStoreName`). Giá trị gửi lên API và so khớp trong DB là **tên đầy đủ** (`name`); tên ngắn (`short`) chỉ để hiển thị.
10. **Tiến độ dùng mẫu số là mã có tồn > 0.001** (`kiemke.progress`). Nếu đổi cách tính, phải đổi cả báo cáo và tài liệu này.

## 4. Luồng nghiệp vụ

### 4.1 Mở đợt kiểm kê (admin)
`POST /api/session` với `action: 'open'`, cần PIN.
1. Admin chọn **file danh mục** (`Nhap_khau_cap_nhat_thong_tin_hang_hoa*.xlsx`) và **file tồn kho** (`TỔNG HỢP TỒN KHO*.xlsx`).
2. Trình duyệt đọc file (`lib/import-excel.ts`), gửi JSON lên máy chủ. Máy chủ **kiểm tra lại** bằng `sanitizeStockRows` / `sanitizeCatalog` (lỗi dữ liệu → mã `22023` → HTTP 400).
3. Thứ tự: áp danh mục (`import_catalog`) → `open_session` → nạp tồn (`import_stock`). Nếu nạp tồn lỗi, **xóa đợt vừa tạo** (không để đợt rỗng).
4. Tên file lưu vào `sessions.note`.

Quy tắc đọc file tồn kho (một file cho tất cả kho):
- Dòng có cột A bắt đầu bằng "Kho ..." là dòng của kho. Chỉ lấy dòng của kho đang mở đợt.
- Dòng cột A là tên hàng (cột H trống) là tổng theo mặt hàng: **bỏ qua**, chỉ dùng để lấy tên hàng.
- Số lượng = cột "Cuối kỳ".

Quy tắc đọc file danh mục:
- Dòng có tên hàng là mặt hàng gốc. Dòng không có tên nhưng có mã vạch, ĐVT, "Tỷ lệ quy đổi" là đơn vị phụ → lưu vào `product_barcodes`.

### 4.2 Đếm hàng (nhân viên)
- Quét mã vạch (`components/BarcodeScanner.tsx`, `lib/barcode-scanner.ts`) hoặc tìm theo tên/mã.
- Camera liên tục: quét xong thì nhập số lượng. **OK** lưu rồi mở lại camera. **Bỏ qua** bỏ mã vừa quét và quét tiếp. **Hủy scan** kết thúc phiên quét và về nhập tay. Mã `Ngừng theo dõi` bị từ chối trong vòng quét này, không mở form số lượng.
- Súng mã vạch trên máy tính gõ mã vào ô tìm rồi gửi Enter: tra `/api/product` ngay, không chờ camera, không tải lại trang. Mã trong danh mục có tồn đợt vào số lượng (hoặc lưu 1 pcs) như khi quét camera. Lần quét sau được xếp hàng, không đọc khi lần trước còn tra cứu hoặc lưu; mã không bị bỏ hay dính vào mã trước. Beep ngắn khi đã lưu xong và được quét mã tiếp. Nếu lần quét súng lỗi và không quét liên tục được (mã ngừng theo dõi, kho chưa có đợt mở, chưa xác nhận đổi khu, lỗi tra cứu, lỗi lưu), phát beep dài và đọc lỗi để người kiểm dừng scan. Quét thành công không phát beep lỗi.
- Chế độ quét **1 pcs** / **nhiều pcs** áp dụng cho camera và súng. **nhiều pcs**: sau mã hợp lệ hiện form số lượng như cũ. **1 pcs**: mã trong danh mục có tồn, hoặc mã ngoài DM đã nhớ, lưu số lượng 1 rồi quay lại lần quét tiếp; không mở form số lượng và không hỏi số lượng. Khu / vị trí đang xác nhận được giữ. Khi nhân viên đổi khu / vị trí, hiện câu hỏi xác nhận khu mới; chưa xác nhận thì lần quét sau không lưu vào khu đó. Mã không thấy hoặc ngoài DM lần đầu vẫn **Xác nhận** rồi nhập tên, size, giá. Mã `Ngừng theo dõi` vẫn bị chặn.
- Mã trong danh mục (`catalog_kind` không phải `out`) và `sysQty` > 0 của đợt hiện tại: vào thẳng nhập số lượng, không hỏi thêm. Mã không thấy, hàng `catalog_kind = out`, hoặc tồn đợt bằng 0 / không có dòng tồn (`scan_lookup` trả `sysQty` 0 cho cả hai): hiện **Xác nhận**, **Quét lại**, **Nhập tay**. Chưa xác nhận thì không mở form ngoài danh mục và không lưu.
- `/api/product` và `/api/search`: RPC đã lọc `tracked`; cổng `Ngừng theo dõi` trên file trạng thái đọc trong bộ nhớ, không hỏi lại `products` cho mỗi lần quét mã đã thấy.
- Mã ngoài danh mục có mã vạch: lần đầu sau xác nhận nhập **tên, size, giá**, ĐVT và số lượng. `POST /api/save-outside` ghi `counts.ten`, `counts.size`, `counts.price`, `counts.dvt` cùng `is_outside = true`. Lần quét sau cùng mã vạch trong đợt/kho đó (`lookup_outside_remembered`) lấy lại tên/size/giá, bỏ bước xác nhận và form ngoài DM, chỉ hỏi số lượng như hàng trong danh mục. Mã lần đầu chưa từng lưu vẫn giữ **Xác nhận / Quét lại / Nhập tay**. Mã `Ngừng theo dõi` vẫn bị chặn. Không xóa dòng đếm cũ; dòng lịch sử chưa có size/giá vẫn nhớ được tên.
- `GET /api/product?code=` tra mã: trước hết `lookup_alt_barcode` (mã đơn vị phụ), kèm `scannedUnit {dvt, ratio}`. Không thấy trong danh mục thì mới tra `lookup_outside_remembered`.
- `POST /api/save` (hàng trong danh mục) hoặc `POST /api/save-outside` (hàng ngoài danh mục, `is_outside = true`) → `add_count`.
- Hàng ngoài danh mục: không có tồn, `sys_qty = 0`.

### 4.3 Sửa, xóa lượt đếm
- `PUT/DELETE /api/history`: chỉ "Admin". **Lưu ý đã biết:** hiện nhận diện admin bằng *tên* (`isAdminName`) nên có thể giả mạo; chỉ nên dùng khi đợt còn mở (đợt đã chốt được database chặn).

### 4.4 Khóa khu và phiếu recheck
Dùng khi kiểm cuốn chiếu theo khu (Q7) trong lúc vẫn bán hàng.
- Vị trí = ô `location` khi lưu đếm (vd: `Kho thuốc`, `Sảnh`). Chuẩn hóa bằng `kiemke.norm`.
- **Xem từng vị trí:** panel `ZonePanel` hiện với **mọi tài khoản** (Phuong / admin / Ketoan / nhân viên) khi có đợt — **không ẩn**, **không cần PIN**. Trên màn đếm, thứ tự từ trên xuống: lịch sử đã scan, các chức năng quét / đợt / tiến độ, cuối cùng là panel khu. Ô **Tìm vị trí nhanh** mở một vị trí để xem lại số đã kiểm hoặc kiểm lại.
- `POST /api/zones` `action: 'lock'|'unlock'` + PIN → `lock_zone` / `unlock_zone` (chỉ Phuong trên UI).
- Trigger `counts_zone_guard`: khu đã khóa → không thêm/sửa/xóa dòng đếm của khu đó (lỗi `55000`). Muốn sửa sau recheck: **mở khóa** rồi sửa.
- `GET /api/zones?store=` danh sách khu + trạng thái khóa (không PIN).
- `GET /api/zones/slip?store=&location=` phiếu recheck (in HTML hoặc Excel): cột SL đã kiểm + cột trống SL recheck / ghi chú + chỗ ký — **xem/xuất không cần PIN**.
- Quy trình gợi ý: kiểm xong khu → khóa khu (PIN) → in phiếu recheck → đối chiếu → lệch thì mở khóa và sửa → khóa lại.

### 4.4b Biên bản kiểm kê theo chi nhánh
- Xuất Excel chứng từ **"Biên bản kiểm kê" + tên chi nhánh/kho** (`lib/bien-ban.ts` → `buildBienBanWorkbook`).
- Nguồn cùng `/api/export` (PIN hoặc admin/Ketoan qua `allowReadAccess`). Sheet: `Bia`, `ChiTiet` (tồn sổ / thực tế / chênh lệch / người kiểm / vị trí / thời gian…), `ChiTietLuotDem`, `ChuKy` (chữ ký 2 bên: bên đi kiểm + bên cửa hàng).
- UI: nút trên trang chủ (Phuong / admin / Ketoan) và `ReportWorkbench` sau khi tải báo cáo — **có thể rất dài**; ưu tiên biên bản theo vị trí (4.4c) khi cần in ký A4.

### 4.4c Biên bản kiểm kê theo vị trí (A4)
- Mục tiêu: **một biên bản / vị trí** (hoặc Excel nhiều sheet), in khổ A4 để 2 bên ký — tránh dump cả chi nhánh (~hàng trăm trang).
- `lib/bien-ban.ts`: `buildBienBanLinesForLocation`, `printBienBanLocation` (HTML `@page A4`), `buildBienBanLocationWorkbook`, `buildBienBanAllLocationsWorkbook`.
- Nguồn vị trí: `GET /api/zones/slip` (bổ sung `slHeThong` + `counts` lượt đếm; **không PIN**, như phiếu recheck) hoặc counts từ `/api/export` trên `ReportWorkbench`.
- Nội dung: tiêu đề Biên bản kiểm kê + chi nhánh + vị trí; cột tồn sổ / thực tế tại vị trí / chênh; người kiểm; thời gian; chữ ký **Bên đi kiểm** + **Bên cửa hàng**.
- UI: `ZonePanel` — **In biên bản A4** / **Excel biên bản** từng khu; `ReportWorkbench` — chọn vị trí, in A4, Excel 1 vị trí, hoặc Excel mọi vị trí (mỗi sheet).

### 4.4d Biên bản theo mẫu K9 (Excel + PDF)
- File mẫu: `public/templates/mau-bien-ban-k9.xlsx` (sheet **Biên bản**, **Chi tiết**, **Giải trình**, **Hướng dẫn**, **DanhMuc**). Không invent layout khác — chỉ điền ô.
- `lib/bien-ban-template.ts` → `fillBienBanTemplateWorkbook`: ghi header Biên bản (B6–B12, A17–A20), Chi tiết A–F/H/K–O (giữ công thức G/I/J), Giải trình B5–B6 + B35–B39.
- **PDF**: `exportBienBanPdfFromTemplate` / `printBienBanFromTemplate` — HTML A4 bám form (Biên bản + Chi tiết + Giải trình), hộp thoại in → **Lưu thành PDF**; lý do/giải trình đã điền sẵn để chỉ in và ký.
- Phạm vi: **toàn chi nhánh** hoặc **một vị trí** (lọc dòng Chi tiết + ô Phạm vi kiểm kê).
- **Chưa kiểm trên mẫu K9 (toàn chi nhánh):** mã trong DM chưa đếm được điền **A = 0**, công thức G/I/J tính **Thiếu** và giá trị chênh. Ghi chú kho mặc định «Chưa kiểm — tính thiếu hàng (A=0)» nếu ô còn trống. `/bien-ban` và PDF mục III hiện **khớp kho** (SKU / SL / tiền), **dư**, **thiếu** (gồm chưa kiểm). Phạm vi **một vị trí** không bịa mã chưa đếm tại vị trí đó.
- Báo cáo vận hành (`kiemke.report`, sheet `ChuaKiem`, tiến độ) vẫn giữ trạng thái `Chưa kiểm` và A/chênh trống. Pipeline điều chuyển Q7 / MISA adjust / cấn trừ **không** lấy mã chưa kiểm.
- Giải trình persist: bảng `kiemke.bien_ban_meta` + `kiemke.bien_ban_line_notes`; API `GET/PUT /api/bien-ban/giai-trinh`. Sửa: **Phuong** (PIN) hoặc tên **admin**.
- **Auto lý do thuốc/vật tư:** mã `productKind = thuoc_vattu` → mặc định nhóm nguyên nhân `Xuất cho dịch vụ/điều trị chưa trừ kho` + giải trình CH `Hàng có xuất vật tư; kế toán xuất sau` (không đè ô đã lưu/sửa). Lưu giải trình ghi luôn default đang hiển thị.
- UI: `/bien-ban` — tải số liệu → (auto lý do thuốc/VT) → Lưu → **Xuất Excel theo mẫu** / **Xuất PDF** / In A4.
- Bảng Chi tiết mặc định **Chỉ mã lệch**. Ô tìm **luôn gồm mã khớp kho** (A ≈ B) để Phuong/admin mở dòng và sửa giải trình. Phuong sửa số lượng tại `/sua-kiem-lai` (PIN, mọi mã trong đợt, kể cả khớp). Tên `admin` chỉ xem số; quyền vai trò khác giữ nguyên.
- Mọi trang báo cáo (trang chủ xuất Excel/biên bản, `/bien-ban`, ReportWorkbench: phân tích / cấn trừ / bán dư / kế toán / MISA / điều chuyển, `/sua-kiem-lai`, `/sua-ton`, `/bao-cao-kiem-lai`) chọn được **mọi kỳ** của kho (đang mở + đã chốt). `/api/export` khi không gửi `sessionId`: đợt đang mở, hoặc đợt đã chốt mới nhất nếu kho không còn đợt mở.

### 4.4f Kiểm lại khu vực (recount / spot-check)
Dùng để **kiểm lại** các vị trí đã kiểm lần 1 mà **không sửa** `counts` gốc.

**Dữ liệu (tách biệt lần 1):**
| Bảng | Vai trò |
|---|---|
| `recount_plans` | Kế hoạch mẫu theo đợt: `population_n`, `proposed_n`, `target_n`, ghi chú công thức |
| `recount_zones` | Trạng thái từng khu: `planned` / `open` / `completed`; cờ `in_sample`; snapshot % lệch khi hoàn thành |
| `recount_counts` | Dòng đếm lần 2 (`client_id` chống trùng); trigger `guard_closed_session` như `counts` |

**Công thức đề xuất số khu (UI + `lib/recount-sample.ts` + RPC `recount_suggest_n`):**
- Cochran + hiệu chỉnh tổng thể hữu hạn (FPC): \(n_0 = Z^2 p(1-p)/E^2\), \(n = n_0/(1+(n_0-1)/N)\).
- Mặc định: \(Z \approx 1.645\) (~90% tin cậy), \(p=0.5\), \(E=0.15\) (sai số biên 15%).
- Kẹp: tối thiểu 2 (khi \(N\ge 2\)), trần 15, và \(\le N\).
- \(N\) = số khu đã có ≥1 lượt đếm lần 1. Phuong có thể chỉnh `target_n` rồi tạo kế hoạch (PIN) — app chọn ngẫu nhiên các khu mẫu.

**Luồng:**
1. Phuong: panel khu → xem đề xuất → chỉnh số khu → **Tạo / cập nhật kế hoạch (PIN)**.
2. Nhân viên / Phuong: trên khu đã kiểm → **Kiểm lại khu vực** → quét/tìm + lưu (API `/api/recount` `save`/`saveOutside`) trong đúng vị trí đó.
3. Xong khu → **Hoàn thành khu vực** → tính % lệch tổng SL khu và từng SKU vs lần 1; không đụng `counts`.
4. Khi đủ khu mẫu hoàn thành: ước **xác suất khu lệch** = % khu mẫu lệch (lệch nếu % chênh tổng SL > 5% hoặc ≥1 mã lệch) và TB % lệch tổng SL.

**Quyền:** xem trạng thái mọi tài khoản; bắt đầu/lưu/hoàn thành kiểm lại = mọi người ghi được (không phải `admin` chỉ-xem); tạo kế hoạch mẫu + «Kiểm lại từ đầu» (xóa số lần 2) = Phuong + PIN. Zone lock **không** chặn `recount_counts` (bảng riêng).

API: `GET/POST /api/recount`. RPC: `start_recount_zone`, `add_recount_count`, `complete_recount_zone`, `save_recount_plan`, `recount_status`, `recount_zone_compare`, `reset_recount_zone`, `admin_upsert_recount_override`, `admin_delete_recount_override`.

### 4.4g Admin sửa số kiểm lại / thực tế (không đụng lần 1)
Sau khi chi nhánh kiểm xong, **Phuong + PIN** chỉnh:
- **Số lượng thực tế** (ghi đè admin)
- **Tồn thực tế tại thời điểm kiểm lại**

**Phạm vi mặc định = toàn đợt** — mọi mã trong `kiemke.report` (không chỉ khu recount / mẫu). Override toàn đợt dùng `location = '__SESSION__'`. Vẫn có chế độ theo khu (so sánh recount).

Dữ liệu: `kiemke.recount_sku_overrides` (unique đợt + location_norm + mã). RPC `session_admin_sku_list`. **Không** UPDATE `counts` / `recount_counts`. API: `GET /api/recount?scope=session`, `POST` `adminEdit`/`adminClear` với `scope=session`. Nhật ký `entity_type=recount_override`. UI: `/sua-kiem-lai`. Tên `admin` chỉ xem.

### 4.8 Bán mã dư hàng A > B (theo chi nhánh)
Dùng khi cần «bán» phần dư để xuất điều chỉnh / MISA khớp số: bán hết tồn sổ cũ rồi bán tiếp phần dư (kể cả khi còn tồn sổ > 0, hoặc đã thiếu tồn).

- Ứng viên: `daKiem` và **thực tế (A) > tồn sổ đợt (B)** — tức mọi mã dư (`chenhLech > 0` / `trangThai = Dư hàng`). **Không** giới hạn `slHeThong ≈ 0` (`lib/surplus-sale.ts` → `isSurplusForSale`).
- UI: `/ban-du`. Badge «Thiếu tồn» (B≈0) vs «Còn tồn sổ». SL bán mặc định = chênh dư A−B → **Lưu** `surplus_sale_workspace` → đẩy KT (`loai = ban_du_thieu_ton`) hoặc Excel.
- **Áp vào báo cáo:** `GET /api/export` (mặc định) đọc workspace đã chọn → `applySurplusSalesToReportRows` (giảm `slThucTe` / chênh / trạng thái). Nguồn cho `/phan-tich`, `/can-tru`, Excel chênh lệch, `/bien-ban` K9, MISA/điều chuyển khi nạp DB. `?skipBanDu=1` = số gốc (trang `/ban-du`). Không sửa `counts`.
- `/misa-adjust`: nạp DB dùng báo cáo đã trừ bán dư (không trừ lần 2); nạp KT vẫn trừ dòng `ban_du_thieu_ton` nếu có.
- Quyền: Phuong + PIN ghi; tên `admin` chỉ xem.

### 4.4e Import NXTK → cột Nghi vấn (không vào mẫu K9)
- File: «CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA» (`lib/nxtk-import.ts`). Lọc theo kho đang chọn; lấy ĐVT + tồn cuối kỳ (dòng chứng từ mới nhất / mã).
- Cờ nghi vấn: sai ĐVT (KK vs NXTK), tồn NXTK ≠ HT, ĐVT nhập đếm ≠ ĐVT sổ, mã có tồn/đếm nhưng không có trong NXTK.
- Cột **Nghi vấn** gắn vào báo cáo Excel chính (`buildReportWorkbook`), `/phan-tich`, `/can-tru` — **không** đưa vào biên bản mẫu K9.
- UI: `ReportWorkbench` + trang chủ (trước khi tải báo cáo chênh lệch).

### 4.5 Chốt số / hủy đợt (admin)
- `close`: chốt số, khóa đợt vĩnh viễn (mục 3.1). Hiện tóm tắt preflight trước khi chốt.
- `cancel`: hủy đợt đang mở (xóa counts + session; zone_locks cascade). Cần gõ đúng tên đầy đủ kho. **Đợt test dùng hủy, không chốt.**

### 4.6 Nạp lại tồn / cập nhật danh mục / tồn lúc chốt
- `action: 'refresh'`: nạp lại tồn của đợt **đang mở** (thay thế ảnh chụp). Dòng đếm cũ giữ nguyên `sys_qty` đã lưu.
- `action: 'catalog'`: cập nhật danh mục hàng hóa, không đụng đến đợt nào.
- `action: 'closeStock'`: nạp tồn lúc chốt (không đổi `stock.qty`).

### 4.9 Cập nhật tồn sổ từ sổ bán hàng (kiểm kê nhiều ngày)
Dùng khi cửa hàng vẫn bán trong lúc kiểm (Q7 khoảng 4 ngày: kiểm kho trước, khóa khu, rồi lần ra khu bán).

- UI: `/cap-nhat-ban`. File «Sổ chi tiết bán hàng». API `GET/POST /api/sales-stock` (`preview` / `apply`).
- Cột dùng: `Ngày`, `Mã đơn hàng eShop`, `Mã hàng hóa`, `Tên hàng hóa`, `Đơn vị tính`, `Số lượng`, `NV Thu ngân`, `Kênh bán`. Kho lấy từ tiền tố mã đơn (`Q7-`, `0001-`…) hoặc tên thu ngân.
- Khoảng ngày: từ ngày lấy tồn lúc mở đợt đến ngày vận hành chọn. File mỗi lần phải **cộng dồn** cả khoảng đó.
- Tồn sổ còn lại: `stock.qty = open_qty − sales_applied_qty`. `open_qty` giữ ảnh chụp mở đợt. Trả hàng (SL âm / đơn `…TH`) làm giảm SL bán ròng.
- ĐVT bán khác ĐVT tồn: quy đổi bằng `product_barcodes.ty_le`; không quy đổi được thì từ chối mã đó.
- Mã không có trong `stock` đợt (dịch vụ, mã chưa chụp) bị từ chối, không tạo dòng tồn mới.
- **Không** sửa / xóa `counts`. Khu đã khóa giữ nguyên. `counts.sys_qty` giữ số lúc lưu. Báo cáo vẫn đọc `stock.qty`, nên chênh lệch sau khi tải lại dùng tồn đã trừ bán.
- Chỉ đợt `open`. Phuong + PIN để áp. Áp lại cùng file cộng dồn thì không trừ lần hai.
- `correct_stock_qty` sau khi đã áp bán: số sửa là tồn sổ đang dùng; `open_qty` được chỉnh để lần áp bán sau không xóa lần sửa.
- Nạp lại tồn (`import_stock`) đặt lại `open_qty` và `sales_applied_qty` (chỉ khi đợt chưa có dòng kiểm).

### 4.7 Sửa tồn phần mềm 1 mã (cửa admin — sai ĐVT / tồn ảo)
Khi kiểm kê phát hiện trước đó **chuyển nhầm đơn vị tính** (hoặc lỗi nhập) làm `stock.qty` tăng đột biến: sửa **một lần** ảnh chụp tồn của đợt để **mọi báo cáo** cùng đúng.

- UI: `/sua-ton` (Phuong + PIN). API: `POST /api/session` `lookupStock` | `correctStock` | `undoCorrectStock`.
- RPC: `kiemke.correct_stock_qty` cập nhật `stock.qty` của `(session_id, ma_hang)`, đồng bộ `counts.sys_qty` (trong DM) để lịch sử/`diff` khớp, ghi `audit_log` (`entity_type=stock`, `action=correct_stock`). Bắt buộc ghi chú ≥ 5 ký tự.
- **Lịch sử / sửa lại / hoàn tác:** bảng nhật ký trên `/sua-ton` (lọc `entity_type=stock`). **Sửa lại** = nạp mã + số hiện tại vào form rồi gọi `correctStock` mới. **Hoàn tác** = `kiemke.undo_correct_stock(audit_id)` khôi phục `stock.qty` (+ `counts.sys_qty`) về `before_data.qty` của lần `correct_stock`, ghi `undo_correct_stock` (có `revertsAuditId`). Chỉ hoàn tác lần sửa **mới nhất** của mỗi mã; từ chối nếu tồn hiện tại ≠ số sau lần sửa, hoặc đã có undo. **Không** đổi `count_qty`.
- **Không** đổi `count_qty` (số thực tế đã đếm). Chênh lệch báo cáo = thực tế − tồn phần mềm mới.
- Nguồn chung: `kiemke.report` đọc `stock.qty` → xuất Excel, `/phan-tich`, `/can-tru`, `/misa-adjust` (từ DB) đều thấy số mới sau khi tải lại. Dòng `adjust_lines` đã tạo trước đó **không** tự đổi — cần gửi lại nếu cần.
- **Ngoại lệ mục 3.1:** đợt đã chốt vẫn sửa được qua RPC (cờ giao dịch `kiemke.correct_stock`); không tắt trigger toàn cục. Chỉ dùng khi đã chốt mà còn phải chỉnh tồn phần mềm cho báo cáo.

## 5. Báo cáo chênh lệch (phiên bản 2 — đã triển khai)

Nguồn: `kiemke.report(p_session_id)`, API `GET /api/export?store=&sessionId=&pin=` (cần PIN), Excel nhiều sheet qua `lib/export-report.ts`.

Cách tính:
- Tập mã = **mọi** mã trong `stock` (kể cả tồn ≤ 0) ∪ mã trong `counts`, gom theo `(ma_hang, is_outside)`.
- `sl_thuc_te` / `chenh_lech` chỉ có khi **đã kiểm**; hàng chưa kiểm → trạng thái `Chưa kiểm`, không tính vào tổng chênh lệch.
- Trạng thái: `Khớp` | `Dư hàng` | `Thiếu hàng` | `Chưa kiểm` | `Ngoài danh mục`.
- Cột thêm: `da_kiem`, `ngoai_danh_muc`, `so_lan_dem`, `so_nguoi_dem`, `ghi_chu`, `ton_luc_chot`, `chenh_lech_so_voi_chot`, `can_dem_lai` (ngưỡng ≥10 hoặc ≥20% tồn).
- Sheet Excel: TongHop, DaKiem, ChenhLech, ChuaKiem, NgoaiDanhMuc, CanDemLai, ChiTietLuotDem, ThongTinDot. Cột **Nghi vấn** (từ NXTK, mục 4.4e) trên các sheet mã hàng — không dùng cho mẫu K9.

## 6. Đơn vị tính

- Bất biến: `count_qty` tính theo **đơn vị cơ sở** của mặt hàng.
- `product_barcodes.ty_le` = số đơn vị cơ sở trong 1 đơn vị phụ (1 thùng = `ty_le` cái).
- Hiện tại: quét mã đơn vị phụ chỉ hiện cảnh báo, số nhập được lưu nguyên → có nguy cơ nhập "số thùng" nhưng so với tồn "cái". Sẽ sửa ở mục 8.3.

## 7. Quét mã vạch (đừng làm hỏng)

- Camera: `getUserMedia`, ưu tiên camera sau, xin 4K, mặc định zoom 2x nếu thiết bị hỗ trợ, đèn pin, chạm để lấy nét lại. Chỉ chạy trên **HTTPS**; trình duyệt trong ứng dụng (Zalo, Facebook...) có thể chặn camera → có đường lui chụp ảnh và nhập tay.
- Bộ giải mã: `BarcodeDetector` gốc (Android Chrome) ưu tiên, bổ trợ bằng ZXing-C++ qua `zxing-wasm`.
- `zxing-wasm` **ghim đúng phiên bản 3.1.8**, file `public/wasm/zxing_reader.wasm` phải khớp phiên bản này. Nâng cấp thư viện phải thay luôn file wasm và kiểm tra lại.
- Mã yếu (`code_128`, `code_39`, `itf`) phải đọc trùng 2 lần liên tiếp trong 1,5 giây mới nhận.
- Vùng ngắm `GUIDE` (`lib/barcode-scanner.ts`) phải khớp khung vẽ trong `BarcodeScanner.tsx`.
- Không dùng điều kiện `document.hidden` để dừng vòng quét (đã gây lỗi khi thử nghiệm).
- Phiên camera: sau khi đọc mã, màn nhập số lượng có **OK** (lưu rồi mở lại camera), **Bỏ qua** (không lưu, quét tiếp), **Hủy scan** (về nhập tay). Mã `Ngừng theo dõi` không được nhận trong vòng này.

## 8. Kế hoạch triển khai (ĐÃ DUYỆT 03/12/2026)

Quyết định đã chốt:
- Ngưỡng cần đếm lại: lệch tuyệt đối ≥ **10** đơn vị **hoặc** ≥ **20%** tồn (tồn > 0).
- Đếm trùng: nhân viên chọn **Cộng thêm** hoặc **Không lưu**; muốn thay số thì Admin sửa ở Lịch sử.
- Nạp tồn lúc chốt: **làm** (tùy chọn trước khi chốt).
- Nút **Hủy đợt** đang mở: **có**.
- Giá trị tiền chênh lệch: **ngoài phạm vi** (file danh mục chưa có giá).

### 8.1 Báo cáo phiên bản 2 (logic)
Thay `kiemke.report` bằng bản mới (migration mới, **không sửa migration cũ**). Cột mới: `da_kiem`, `ngoai_danh_muc`, `so_lan_dem`, `so_nguoi_dem`, `ghi_chu`.

Trạng thái mới:

| Trạng thái | Điều kiện | Chênh lệch |
|---|---|---|
| Khớp | Đã kiểm, \|thực tế − hệ thống\| ≤ 0.001 | 0 |
| Dư hàng | Đã kiểm, thực tế > hệ thống | tính |
| Thiếu hàng | Đã kiểm, thực tế < hệ thống | tính |
| Chưa kiểm | Có trong `stock`, không có lượt đếm nào | để trống, **không** tính vào tổng chênh lệch |
| Ngoài danh mục | Mọi lượt đếm có `is_outside = true` | tính so với 0 |

Quy tắc kèm theo:
- Gom nhóm theo `(ma_hang, is_outside)`: hàng ngoài danh mục có mã trùng mã tồn kho vẫn nằm **dòng riêng**.
- Giữ cả mã tồn âm hoặc bằng 0 (cột `ghi_chu` ghi "Tồn âm" / "Tồn 0").
- `so_lan_dem` > 1 hoặc `so_nguoi_dem` > 1 thì ghi chú "Đếm nhiều lần" để soát.
- Mẫu số tiến độ (mục 3.10) giữ nguyên: mã có tồn > 0.001.

### 8.2 File Excel nhiều sheet
1. **TongHop**: số mã, số mã đã kiểm và %, số Khớp / Dư / Thiếu / Chưa kiểm / Ngoài danh mục, tổng dư, tổng thiếu.
2. **DaKiem**: mọi mã đã kiểm trong danh mục (gồm **Khớp**, Dư, Thiếu) — kết quả kiểm kê đầy đủ theo SKU.
3. **ChenhLech**: chỉ hàng đã kiểm mà lệch (không gồm Khớp) — dùng cho xử lý lệch.
4. **ChuaKiem**.
5. **NgoaiDanhMuc**.
6. **ChiTietLuotDem**: thời gian, vị trí, người đếm, số lượng, hàng ngoài danh mục (đọc từ `counts`, phân trang).
7. **ThongTinDot**: giữ như hiện tại.
8. **CanDemLai**: hàng lệch vượt ngưỡng (xem 8.5).

### 8.3 Đơn vị tính
- `scan_lookup` luôn trả `altUnits` (Hộp/Thùng…) từ `product_barcodes` nếu mã hàng có ĐVT phụ — kể cả khi vừa quét mã đơn vị nhỏ.
- Quét đúng mã hộp/thùng → `scannedUnit` gắn sẵn ĐVT đó; UI mặc định chọn ĐVT phụ.
- Ô nhập luôn cho chọn đơn vị cơ sở hoặc ĐVT phụ; hiện `= N × ty_le` trước khi lưu.
- Lưu `count_qty` đã **quy đổi** về đơn vị cơ sở; truy vết `entered_qty`, `entered_dvt`, `ratio`.
- Không có `ty_le` thì không cho chọn đơn vị phụ.

### 8.4 Chống đếm trùng
- Khi lưu mã đã có lượt đếm trong đợt (cùng vị trí, hoặc bất kỳ): hiện cảnh báo kèm số đã đếm và người đếm. Nhân viên chọn **Cộng thêm** hoặc **Không lưu**. Muốn thay số thì Admin sửa ở Lịch sử.
- Không đổi quy tắc cộng dồn ở báo cáo; chỉ thêm cảnh báo và cột `so_lan_dem`.

### 8.5 Chốt số và xử lý chênh lệch
- Trước khi chốt: hiện số mã **chưa kiểm** và số mã lệch; Admin phải xác nhận rõ.
- **Đếm lại:** sheet `CanDemLai` liệt kê mã lệch lớn. Ngưỡng đề xuất: chênh lệch tuyệt đối ≥ 10 đơn vị **hoặc** ≥ 20% tồn (tồn > 0). *Cần duyệt con số.*
- **Tồn lúc chốt (tùy chọn):** Admin có thể nạp file tồn kho tại thời điểm chốt, lưu vào cột riêng (`stock.close_qty`, `sessions.close_stock_taken_at`). Báo cáo thêm "Tồn lúc chốt" và "Chênh lệch sau điều chỉnh bán hàng" = thực tế − tồn lúc chốt. Tồn lúc mở đợt vẫn giữ nguyên (mục 3.3).

- **Hủy đợt đang mở (đề xuất):** thêm `action: 'cancel'` trong `/api/session`, cần PIN, chỉ cho đợt `open`, yêu cầu gõ lại tên kho để xác nhận. Đợt đã chốt không hủy được (database chặn).

### 8.6 Quyền truy cập báo cáo
- `/api/export` (và biên bản dựa trên cùng API): PIN quản trị hoặc tên `admin` / Ketoan (`allowReadAccess`). Giao diện hỏi PIN khi bấm xuất (trừ admin/Ketoan).
- Phiếu recheck theo vị trí (`/api/zones/slip`): **không** cần PIN — xem tự do.

### 8.7 Phân tích & cấn trừ (trang phụ, Admin Phuong)
- `/phan-tich` (và các trang dùng `ReportWorkbench`): lọc **Tất cả / Trong DM / Ngoài DM**; lọc loại hàng **Tất cả / Thuốc·vật tư / Hàng hóa** (từ `public.products.category_group` + `sku_industry`, fallback nhãn nhóm / `data/nhom-map.json`). Badge trên bảng. Có thể **bỏ nhóm** để xem “nếu không tính nhóm đó”. Xuất Excel sheet phân tích — sheet **ChiTietLech** gồm **toàn bộ** mã lệch (SL + đơn giá + lệch tiền), không cắt top.
- **Phân tích / khớp kho:** mã chưa kiểm trong DM tính **thiếu** với A = 0 (SL thiếu = tồn sổ, tiền = SL × giá vốn). KPI hiện khớp kho (tiền + SKU + SL), dư và thiếu (SKU / SL / tiền). Cơ cấu trạng thái (pie SKU) gộp chưa kiểm vào Thiếu; thêm bảng **Cơ cấu theo giá trị** (SL thực tế × giá vốn). `% đã kiểm` vẫn tách đã kiểm / chưa kiểm. `/can-tru` không đổi: vẫn chỉ mã đã kiểm đang lệch.
- `/can-tru`: chỉ làm việc trên **mã lệch**. **OK** = chọn cặp vào *báo cáo cấn trừ* (KT), không sửa `counts`, không thay file MISA. Upload **tồn thực tế** = trang `/misa-adjust` từ DB đợt. Sau OK: xuất *còn recheck* (lệch còn lại) để KT cân đối/thuế. Lưu workspace `offset_workspace`; gửi BC cấn trừ → `adjust_lines` chờ KT. Bảng lệch tiền / recheck hiện **đủ mã** trong phạm vi lọc.
- Nguồn số kiểm kê: `kiemke.report` qua `/api/export` (PIN). **Nhóm + giá** từ `public.products` (cùng project). Excel chỉ đè khi thiếu. Fallback `data/nhom-map.json`.
- Giá trị tiền **không** ghi vào báo cáo chốt Excel chính; chỉ trên `/phan-tich` và `/can-tru` (và sheet phân tích).

### 8.8 Kế toán xác nhận & dấu vết
- `/ke-toan`: phân luồng `draft` → `cho_xac_nhan` → `da_xac_nhan` / `tu_choi` → `da_upload`. Bảng `kiemke.adjust_lines`. API `/api/adjustments` (PIN). UI: Phuong hoặc tên chứa `ketoan`.
- `kiemke.audit_log`: mọi sửa lịch sử đếm (`counts`), lưu workspace cấn trừ, tạo/sửa/xác nhận/từ chối/upload dòng điều chỉnh, **sửa tồn phần mềm 1 mã** (`stock` / `correct_stock`) — ghi `actor`, `actor_role`, before/after. API `/api/audit`. Hiển thị trên `/ke-toan` (và có thể gắn trang khác).
- `/misa-adjust`: nạp lệch từ **DB đợt** / **KT đã xác nhận** (Excel lệch tuỳ chọn) → **bắt buộc** upload **TỔNG HỢP TỒN KHO hiện tại** đúng kho → **bắt buộc** upload danh mục MISA «Nhập khẩu cập nhật thông tin hàng hóa» → chỉ xuất mã có trong danh mục; mã thiếu hiện danh sách + tải mẫu tạo hàng trên MISA trước. `SL xuất MISA = tồn hiện tại + chênh lệch kiểm kê`. Xuất ≤ 200 SKU/file.
- `/misa-transfer` (**đường riêng**, không thay MISA): cùng nguồn lệch → upload **TỔNG HỢP TỒN KHO** (CN + Q7) → cùng cổng danh mục MISA → xuất **tách** theo chiều: mã **trong DM** → file lệnh điều chuyển (import MISA); mã **ngoài DM** → file riêng (mẫu tạo hàng + chi tiết SL, xử lý trước). Chênh dương → Q7→CN (cap tồn Q7); chênh âm → CN→Q7 (cap tồn CN). ≤ 200 SKU/file **mỗi nhóm**. Không chọn đợt Q7 làm CN. **Xuất Excel rà soát bảng** (nút riêng): đủ cột gồm **Kết quả/còn lại** + đơn giá/tiền theo bucket Q7→CN / CN→Q7 / còn lại / tổng — không thay file lệnh điều chuyển MISA.
- `/chenh-lech-q7` (**chỉ đọc**, không cần PIN): phần **Thuốc ngoài danh mục Q7** (`/api/q7-outside-medicine`) chỉ lấy đợt Q7. Tầng trệt so tồn sổ Kho 269A; tầng 2 và khu còn lại so tồn sổ Kho Công Ty. Chỉ thuốc. Số đã kiểm cộng hàng trong danh mục cùng mã và cùng đơn vị. Chênh = đã kiểm − tồn sổ. Mã gần đúng và thuốc chưa có mã chỉ đánh dấu. Không ghi điều chỉnh tồn lên Google Sheet. Thẻ tổng hợp mọi chi nhánh với hub Q7. Nguồn: `kiemke.report` từng đợt mới nhất, tồn sổ hiện tại `public.stock_on_hand`, bán dư đã lưu. Quy tắc ở `lib/q7-discrepancy.ts`. Không ghi `counts`, `stock`, hay `stock_on_hand`. Mã chưa kiểm không vào phương án. Vật tư y tế (`sku_industry = VT`, mã `HVT`/`VTYT`, hoặc nhãn `Vật tư` trong `data/nhom-map.json`) không điều chuyển; chênh của chúng hiện riêng để điều chỉnh MISA. Điều chuyển là chuyển số trên phần mềm: chênh dương chi nhánh thì Q7 chuyển đúng phần dư đó từ tồn sổ phần mềm Q7, không cắt theo số đã kiểm Q7; nhiều chi nhánh cùng mã thì chia tồn sổ Q7 và không làm sổ Q7 âm; chênh âm thì chi nhánh chuyển về Q7, không vượt tồn sổ chi nhánh hiện tại. Sau điều chuyển, thẻ đối chiếu tồn sổ Q7 còn lại với số đã kiểm Q7 và lập phương án tăng hoặc giảm sổ Q7. Thẻ còn hiện giá trị tồn thực tế = số đã kiểm × đơn giá (`pickUnitPrice`; hiện dùng giá bán vì giá vốn trống), hàng ngoài danh mục, việc còn lại tại Q7, và đối chiếu lần kiểm Q7 ngày 21/08/2026.
- `/sua-ton`: cửa admin sửa `stock.qty` 1 mã (mục 4.7) khi sai ĐVT làm tồn phần mềm ảo — một lần cho mọi báo cáo. Hiển thị lịch sử `correct_stock` / `undo_correct_stock`; Phuong sửa lại hoặc hoàn tác (khôi phục tồn). `/ke-toan`: Phuong xóa dòng `adjust_lines` (không đụng tồn).
- `/ban-du`: bán phần dư A>B theo chi nhánh (mục 4.8) — mọi mã thực tế > tồn sổ; workspace + `adjust_lines.loai=ban_du_thieu_ton`; MISA trừ SL bán khi nạp.
- `/sua-kiem-lai`: admin sửa SL thực tế + tồn thực tế lúc kiểm lại cho **mọi mã trong đợt** (hoặc theo khu) qua `recount_sku_overrides` (mục 4.4g) — không đụng lần 1.
- `/bao-cao-kiem-lai` (**chỉ đọc**, không cần PIN): báo cáo kết quả kiểm đếm lại theo cửa hàng và kỳ kiểm. Hiện các khu đã bắt đầu hoặc hoàn thành kiểm lại (tên khu, tình trạng, số mã, số khớp, số lệch, tổng số lượng lần đếm một, tổng số lượng kiểm lại); từng mã của các khu đó (số đếm lần một, số kiểm lại, chênh lệch = kiểm lại − lần một); các lần sửa số sau kiểm lại từ `audit_log` (`count` và `recount_override`): mã, số trước, số sau, người sửa, thời điểm, số kiểm lại liên quan. Nếu số lần một của khu bị sửa hoặc xóa sau lúc bắt đầu kiểm lại, đánh dấu khu/mã đó vì kết quả kiểm lại không còn dùng được. Nguồn: `recount_zones`, `recount_zone_compare`, `recount_counts`, `recount_sku_overrides`, `audit_log`. Không ghi `counts`, `recount_counts`, `stock`.
- `/cap-nhat-ban`: áp sổ bán hàng vào tồn sổ đợt đang mở (mục 4.9) khi kiểm nhiều ngày mà vẫn bán. Không xóa lượt đếm; khu đã khóa giữ số đã kiểm.

## 9. Việc phải làm mỗi khi thay đổi (quy trình)

1. Làm trên nhánh riêng, không đẩy thẳng `main`. Merge khi đã thử xong.
2. Thay đổi database: **thêm migration mới** (`supabase/migrations/<timestamp>_<tên>.sql`), áp dụng, rồi thử trong khối `DO` có rollback (raise exception ở cuối) để không để lại dữ liệu thử.
3. Không chạy thử trên đợt thật đang mở. Không chốt đợt thử.
4. `npx tsc --noEmit` và `npm run build` phải qua. Nếu build báo lỗi type `.next` cũ, xóa `.next\dev` và `.next\types` rồi build lại.
5. Cập nhật file này nếu đổi bất biến, luồng nghiệp vụ hoặc cách tính báo cáo.

### Danh sách kiểm sau mỗi thay đổi lớn
- [ ] Mở đợt bằng 2 file Excel mẫu: số mã tồn và danh mục khớp mong đợi.
- [ ] Hai kho mở đợt song song không lẫn số liệu.
- [ ] Lưu cùng `client_id` hai lần chỉ ra 1 dòng.
- [ ] Đợt đã chốt: thêm/sửa/xóa `counts` và `stock` đều bị từ chối (409).
- [ ] Báo cáo vận hành (`/api/export`, sheet ChuaKiem): hàng chưa kiểm vẫn trạng thái "Chưa kiểm", không đưa vào pipeline ĐC. K9 / phân tích / khớp kho: chưa kiểm tính thiếu (A=0). Hàng ngoài danh mục có dòng riêng; tổng tiến độ khớp với `progress`.
- [ ] Quét thử mã EAN-13 trên iPhone và Android thật.

## 10. Cấu hình môi trường (tên biến, không ghi giá trị)

| Biến | Dùng cho |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Kết nối database (chỉ phía máy chủ) |
| `ADMIN_PIN` | PIN quản trị (≥ 4 ký tự) |
| `ADMIN_SYNC_TOKEN` | Token cho script/đồng bộ (≥ 16 ký tự) |
| `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `SPREADSHEET_ID` | Chỉ cho nhập dữ liệu cũ ở `/api/admin/sync` (không còn dùng cho đợt mới) |

Mẫu ở `.env.example`. Không commit `.env*` có giá trị thật.

## 11. Hạn chế đã biết (chưa xử lý)

- Nhận diện admin ở Lịch sử bằng tên (có thể giả mạo).
- `/api/export`, `/api/history`, `/api/progress`... chưa có xác thực người dùng thật; chỉ hành động quản trị mới cần PIN.
- Nếu không áp sổ bán hàng (mục 4.9) và không nạp tồn lúc chốt (mục 8.5), bán hàng trong lúc kiểm làm lệch tồn sổ so với hàng còn trên kệ.
