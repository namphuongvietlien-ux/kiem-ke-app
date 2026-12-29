---
cursor:
  subagentId: "bc-0a595ab3-08fe-5c7b-925b-bce53a59e893"
---

# Phân tích tổng hợp toàn cảnh kiểm kê

Kính gửi Ban giám đốc và các bộ phận liên quan,

Báo cáo này gom các phân tích đã làm thành một bức tranh: kiểm kê đang ở đâu, chỗ nào khớp, chỗ nào lệch, phương án điều chuyển Q7, việc chỉnh sổ Q7 sau điều chuyển, và thuốc ngoài danh mục. Số liệu làm mới ngày **29/12/2026** từ hệ thống production [https://kiem-ke-app-mauve.vercel.app](https://kiem-ke-app-mauve.vercel.app). Báo cáo chỉ đọc. Không ghi điều chỉnh tồn vào Google Sheet, Apps Script hay app.

File Excel kèm theo: `docs/phan-tich-tong-hop-toan-canh.xlsx`. Mỗi sheet một phần, số liệu để dạng số.

Các báo cáo trước vẫn giữ nguyên:

- `docs/bao-cao-chenh-lech-q7.md` và `.xlsx` (24/12/2026)
- `docs/chi-nhanh-tra-ve-q7.md` và `.xlsx` (24/12/2026)
- `docs/thuoc-ngoai-danh-muc.md` (26/12/2026)
- `docs/huong-dan-the-chuc-nang.md`

## 1. Kiểm kê đang ở đâu

Nguồn trạng thái đợt: `/api/session`, `/api/progress`, `/api/zones`, đọc khoảng 09:28 giờ Việt Nam ngày 29/12/2026.

| Kho | Đợt | Trạng thái | Tiến độ | Khớp sổ đợt | Lệch sổ đợt | Lượt đếm cuối | Số còn đổi được |
|---|---:|---|---:|---:|---:|---|---|
| K9 Quận 7 | 13 | Đang mở | 74% | 322 | 3.384 | 27/12/2026 19:40 | Có |
| K9 Quận 4 Mới | 12 | Đang mở | 85% | 632 | 1.013 | 18/12/2026 14:08 | Có |
| K9 Quận 5 | 11 | Đang mở | 85% | 830 | 609 | 16/12/2026 01:05 | Có |
| K9 Quận 8 | 9 | Đã chốt 15/12 | 85% | 698 | 855 | 14/12/2026 09:04 | Đợt đã chốt |
| K9 Phạm Hùng | 8 | Đã chốt 09/12 | 81% | 674 | 884 | 07/12/2026 16:12 | Đợt đã chốt |
| K9 Quận 1 | 10 | Đã chốt 15/12 | 83% | 712 | 741 | 12/12/2026 01:19 | Đợt đã chốt |
| K9 Quận 4 Cũ | — | Chưa có đợt | — | — | — | — | — |

Tiến độ là tỷ lệ mã còn tồn dương đã kiểm. Cột khớp và lệch so số đã đếm với tồn sổ lúc mở đợt, và gồm cả mã ngoài danh mục. Không khu nào đang khóa.

Q7 đợt 13 vẫn mở. Trong danh mục, Q7 đã kiểm **2.471** mã và còn **750** mã chưa kiểm. Nguồn: `/api/q7-discrepancy` lúc 29/12/2026 09:27. Vì đợt còn mở, số kiểm Q7 còn đổi được. Ba đợt đã chốt thì số kiểm của đợt đó không còn là đợt đang mở; nếu mở đợt mới thì số sẽ khác.

Tồn sổ vận hành dùng cho phương án được cập nhật ngày 29/12/2026: Q7 lúc 08:47, các chi nhánh lúc 08:23. Nguồn: `liveUpdatedAt` trên `/api/q7-discrepancy`.

## 2. Chỗ khớp và chỗ lệch

### 2.1 Theo kho chi nhánh

Nguồn: `/api/q7-discrepancy` lúc 29/12/2026 09:27. Chênh = số đã kiểm, đã trừ bán dư nếu có, trừ tồn sổ đợt. Quận 8 đã trừ 3 mã bán dư, tổng 8 đơn vị. Vật tư y tế tách riêng.

| Chi nhánh | Trong DM đã kiểm | Chưa kiểm | Khớp trong DM | Dư SL | Thiếu SL | Vật tư lệch mã |
|---|---:|---:|---:|---:|---:|---:|
| K9 Quận 4 Mới | 1.618 | 345 | 632 | 7.559 | −24.152 | 47 |
| K9 Quận 8 | 1.545 | 292 | 694 | 5.022 | −13.951 | 35 |
| K9 Phạm Hùng | 1.511 | 330 | 674 | 5.872 | −20.675 | 46 |
| K9 Quận 5 | 1.422 | 284 | 830 | 2.592 | −8.589 | 43 |
| K9 Quận 1 | 1.419 | 304 | 712 | 3.676 | −11.783 | 33 |
| **Tổng chi nhánh** | **7.515** | **1.555** | **3.542** | **24.721** | **−79.150** | **204** |

Khớp trong danh mục = mã đã kiểm − mã lệch ngoài vật tư − mã lệch vật tư. Quận 8 trên trang tiến độ ghi 698 mã khớp, cao hơn 694 vì tiến độ chưa trừ bán dư.

Phần thiếu của chi nhánh lớn hơn phần dư. Quận 4 Mới lệch nhiều nhất.

### 2.2 Q7 so với sổ

Với Q7, trang tiến độ ngày 29/12 ghi **322** mã khớp và **3.384** mã lệch trên các mã đã có số đếm, gồm cả ngoài danh mục. Báo cáo xuất từng mã cần PIN quản trị, nên không lấy được danh sách Khớp / Dư / Thiếu trong danh mục của Q7 từ API đó.

So số đã kiểm Q7 với **tồn sổ Q7 hiện tại**, trước điều chuyển, ngày 29/12/2026 09:27:

| Việc | Số mã | Chênh SL | Giá trị theo giá bán |
|---|---:|---:|---:|
| Khớp tồn hiện tại | 301 | 0 | — |
| Dư, cần hóa đơn nhập | 770 | +59.716 | 1.118.931.000 đ |
| Thiếu, đã có xuất sau lần kiểm | 572 | −206.127 | 6.317.324.000 đ |
| Thiếu, chưa thấy đơn xuất sau lần kiểm | 752 | −102.073 | 2.945.538.000 đ |
| Vật tư y tế, chỉ điều chỉnh MISA | 76 | −134.790 | 515.000.000 đ |
| Chưa kiểm, sổ còn tồn | 736 | — | — |

Đây là đối chiếu trước khi áp điều chuyển, để xem hóa đơn và xuất nhập. Phương án tăng giảm sổ sau điều chuyển nằm ở mục 3.

### 2.3 Theo khu tại Q7

Nguồn: `/api/zones` đợt 13, ngày 29/12/2026. API này chỉ trả số đã đếm theo vị trí. Không có tồn sổ theo từng khu, nên không kết luận khớp hay lệch theo khu cho toàn bộ hàng.

| Nhóm khu | Số khu | Lượt đếm | Số lượng đã đếm | Lượt cuối |
|---|---:|---:|---:|---|
| Tầng trệt | 46 | 3.056 | 55.126 | 25/12/2026 03:18 |
| Tầng 2 | 32 | 630 | 132.805 | 26/12/2026 09:31 |
| Khu còn lại | 136 | 6.435 | 253.756 | 27/12/2026 19:40 |
| **Tổng** | **214** | **10.121** | **441.687** | **27/12/2026 19:40** |

Tầng trệt gồm `Tầng G`, `G141`, `Vaccin tầng G` và các vị trí G. Tầng 2 gồm `L2`, `L2-…`, `Lầu 2`. Kệ `L213`, `L249` không phải tầng 2. Khu còn lại gồm tầng hầm, phòng mổ, lầu 1 và vị trí trống. Vị trí trống đang giữ 146.888 đơn vị đã đếm.

Phần khớp lệch theo khu chỉ có ở thuốc ngoài danh mục, mục 4: tầng trệt so Kho 269A, tầng 2 và khu còn lại so Kho Công Ty.

### 2.4 Vật tư y tế

Vật tư không vào điều chuyển. Nhận diện khi ngành hàng là VT, mã bắt đầu `HVT` hoặc `VTYT`, hoặc mã có nhãn Vật tư. Nguồn: `/api/q7-discrepancy` ngày 29/12/2026.

| Kho | Mã lệch | Dư SL | Thiếu SL | Giá trị chênh theo giá bán |
|---|---:|---:|---:|---:|
| K9 Phạm Hùng | 46 | 910 | −19.832 | −44.460.000 đ |
| K9 Quận 8 | 35 | 419 | −14.110 | −35.811.000 đ |
| K9 Quận 1 | 33 | 673 | −7.727 | −19.812.000 đ |
| K9 Quận 5 | 43 | 524 | −3.530 | −1.700.000 đ |
| K9 Quận 4 Mới | 47 | 296 | −47.849 | −74.029.000 đ |
| K9 Quận 7 | 74 | 6.465 | −140.275 | −508.378.000 đ |

Q7 thiếu vật tư so với sổ đợt. Hướng xử lý là kiểm lại rồi điều chỉnh MISA. Chưa ghi MISA.

### 2.5 Giá trị tồn thực tế

Công thức: số đã kiểm × đơn giá. Giá vốn đang trống, nên hàng trong danh mục dùng giá bán. Nguồn: `followup.inventory` ngày 29/12/2026 09:27. Danh mục 4.383 mã, 4.055 mã có giá bán.

| Kho | Giá trị trong danh mục | Giá trị ngoài danh mục | Tổng |
|---|---:|---:|---:|
| K9 Quận 4 Mới | 1.303.693.000 đ | 0 đ | 1.303.693.000 đ |
| K9 Quận 8 | 955.985.000 đ | 0 đ | 955.985.000 đ |
| K9 Phạm Hùng | 921.438.000 đ | 0 đ | 921.438.000 đ |
| K9 Quận 5 | 491.454.000 đ | 0 đ | 491.454.000 đ |
| K9 Quận 1 | 884.484.000 đ | 0 đ | 884.484.000 đ |
| K9 Quận 7 | 7.655.576.000 đ | 10.608.679.615 đ | 18.264.255.615 đ |
| **Tổng** | **12.212.630.000 đ** | **10.608.679.615 đ** | **22.821.309.615 đ** |

Giá trị ngoài danh mục Q7 bị hai dòng áo Noel đẩy lên: số 14 số lượng 75.000, số 12 số lượng 70.000, cộng 10.525.000.000 đ. Tách hai dòng này thì phần ngoài danh mục Q7 còn khoảng 83.679.615 đ. Hai dòng chưa được sửa. Một dòng kem đánh răng bioline đang lưu giá 10, số lượng 1, cũng chưa sửa.

## 3. Điều chuyển Q7 và chỉnh sổ sau điều chuyển

### 3.1 Quy tắc đang dùng trên production

Nguồn quy tắc: trường `rule` của `/api/q7-discrepancy` ngày 29/12/2026.

- Chỉ mã trong danh mục đã kiểm tại chi nhánh.
- Chênh dương: Q7 chuyển sang chi nhánh đúng phần dư đó, lấy từ **tồn sổ Q7**, không dùng số đã kiểm Q7.
- Nhiều chi nhánh cùng cần một mã thì chia tồn sổ Q7, lệch dương lớn trước. Không chuyển quá tồn sổ Q7.
- Chênh âm: chi nhánh chuyển về Q7, không vượt tồn sổ chi nhánh hiện tại.
- Vật tư y tế không điều chuyển.
- Sau điều chuyển, tồn sổ Q7 còn lại được so với số đã kiểm Q7 để lập phương án tăng hoặc giảm sổ.

Báo cáo ngày 24/12 cắt số chuyển theo số đã kiểm Q7, nên các số Q7 sang chi nhánh 15.316 và chi nhánh soạn trả 9.357 của báo cáo cũ không dùng cho phương án hiện tại.

### 3.2 Phương án ngày 29/12/2026

Nguồn: `/api/q7-discrepancy` lúc 09:27. Giá trị dùng giá bán. 10 dòng Q7 sang chi nhánh và 6 dòng chi nhánh về Q7 chưa có giá, chưa vào cột tiền.

| Chi nhánh | Dư SL | Thiếu SL | Q7 → chi nhánh | Giá trị | Chi nhánh → Q7 | Giá trị | Còn lại |
|---|---:|---:|---:|---:|---:|---:|---:|
| K9 Quận 4 Mới | 7.559 | −24.152 | 3.844 | 132.622.000 đ | 23.213,5 | 567.343.000 đ | 4.653,5 |
| K9 Quận 8 | 5.022 | −13.951 | 1.756 | 56.179.000 đ | 13.631 | 358.283.000 đ | 3.586 |
| K9 Phạm Hùng | 5.872 | −20.675 | 2.270 | 59.505.000 đ | 19.717 | 522.083.000 đ | 4.560 |
| K9 Quận 5 | 2.592 | −8.589 | 1.475 | 42.161.000 đ | 7.331 | 152.766.000 đ | 2.375 |
| K9 Quận 1 | 3.676 | −11.783 | 1.357 | 41.905.000 đ | 11.242 | 240.408.000 đ | 2.860 |
| **Tổng** | **24.721** | **−79.150** | **10.702** | **332.372.000 đ** | **75.134,5** | **1.840.883.000 đ** | **18.034,5** |

Q7 chuyển được 10.702 trên 24.721 phần dư. Phần dư còn lại **14.019** vì tồn sổ Q7 không đủ. Trong đó 12.688 nằm trên 285 dòng không thấy tồn sổ Q7 hiện tại đúng đơn vị. Phần thiếu chi nhánh chuyển về được 75.134,5 trên 79.150. Còn lại **4.015,5** vì tồn sổ chi nhánh hiện tại không đủ, phần lớn trên dòng không thấy đúng đơn vị.

Phần còn lại là số chưa chuyển được trên sổ. Đây chưa phải lệnh chi nhánh mang hàng về Q7.

### 3.3 Sau điều chuyển, chỉnh sổ Q7

Nguồn: `q7Adjust` ngày 29/12/2026 09:27.

Tồn sổ Q7 còn lại = tồn sổ Q7 hiện tại − số chuyển sang chi nhánh + số chi nhánh chuyển về. So tồn còn lại với số đã kiểm Q7:

| Việc | Số mã | Số lượng |
|---|---:|---:|
| Tăng sổ Q7 cho khớp số kiểm | 843 | 62.226 |
| Giảm sổ Q7 cho khớp số kiểm | 1.260 | 353.285 |
| Có điều chuyển nhưng Q7 chưa kiểm | 189 | — |
| Khớp sau chuyển | 50 | 0 |

Các mã lệch lớn sau chuyển, cần đếm lại trước khi duyệt giảm hoặc tăng sổ:

| Mã | Tên | Sổ Q7 sau chuyển | Q7 đã kiểm | Việc |
|---|---|---:|---:|---|
| HĐTTKV1001 | Dosone 100v/lọ | 29.268 | 2.532 | Giảm 26.736 |
| TKS2018 | Inflamine 100v/lọ | 23.602 | 668 | Giảm 22.934 |
| TKS2014 | Lixen tablets | 23.123 | 3.078 | Giảm 20.045 |
| HĐTHTR1005 | Hepatotab | 5.614 | 22.300 | Tăng 16.686 |

HĐTHTR1005 lần kiểm tháng 8 là 413, lần này 22.300. TKS2018 lần tháng 8 là 5.739, lần này 668. Nguồn đối chiếu tháng 8: `followup.previous` trên cùng API ngày 29/12/2026, lấy từ Google Sheet `KiemKe _20260821`. AppSheet lần kiểm trước vẫn không đọc được vì cần đăng nhập.

Chưa ghi tăng sổ, chưa ghi giảm sổ, chưa xuất lệnh điều chuyển. Đợt Q7 còn mở nên các số này còn đổi được.

## 4. Thuốc ngoài danh mục

Nguồn: `/api/q7-outside-medicine` lúc 29/12/2026 09:27. Đợt Q7 số 13 đang mở. Chỉ áp cho kiểm kê Kho Địa điểm kinh doanh Q7.

- Tầng trệt so với tồn sổ **Kho 269A**.
- Tầng 2 và mọi khu còn lại so với tồn sổ **Kho Công Ty**.
- Số đã kiểm = số ngoài danh mục + số trong danh mục cùng mã, cùng đơn vị.
- Chênh = số đã kiểm − tồn sổ.
- Đơn vị khác nhau không cộng.
- Mã gần đúng và thuốc chưa có mã chỉ đánh dấu, không tự sửa.

Tồn Levothyroxin tại Kho Công Ty trên API ngày 29/12 là **258**. Báo cáo ngày 26/12 ghi 408. Báo cáo này dùng số ngày 29/12.

### 4.1 Khớp mã — có số đề xuất, chưa ghi

| Thuốc | Kho 269A | Kho Công Ty |
|---|---|---|
| Cantrix, Viên | Đã kiểm tầng trệt 50, sổ 0, tăng 50 | Đã kiểm khu khác 40, sổ 88, giảm 48 |
| Fabricil, Chai | Đã kiểm tầng trệt 5, sổ 10, giảm 5 | Đã kiểm tầng 2 và tầng hầm 44, sổ 36, tăng 8 |
| Telmisartan 40mg, Viên | Chưa có dòng tầng trệt, chưa đụng Kho 269A | Đã kiểm 30, sổ 30, khớp, không sửa |

### 4.2 Gần đúng — chờ người xác nhận

9 mặt hàng. API không ra số sửa.

| Tên đã kiểm | Mã gần đúng | Đã kiểm | Lý do chưa chốt |
|---|---|---|---|
| Levothyroxine 100mg | DV055 | 210 Viên, L2-thuốc | Sheet không ghi hàm lượng. Tồn kho tổng 258, tồn 269A 10 |
| Hafenthyl 145mg | SP7240 | tầng trệt trong DM 2; tầng 2 ngoài DM 50 | Cùng hoạt chất, khác tên thương mại. Tồn kho tổng 145 |
| Mirgy 100mg | Gabapentin 100mg | ngoài DM 90 + trong DM 30 = 120 | Sheet chưa ghi tên Mirgy. Tồn kho tổng 365 |
| Ninazol | Ketoconazole 200 mg | 100 Viên | Sheet chưa ghi Ninazol. Tồn kho tổng 10 |
| Vincomid | Metoclopramide 10mg ống | tầng trệt trong DM 6; tầng 2 ngoài DM 60 + hầm 7 = 67 | Tồn kho tổng 74 |
| Zodalan | DV057 Midazolam | tầng trệt trong DM 19; tầng 2 ngoài DM 5 | Tồn kho tổng 2 |
| Ventolin nebules | SP7181 | 15 Vỉ | Sổ ghi Ống, lệch đơn vị |
| Glucose kabi 30% | Glucoso 30% | 550 Ống | Sổ ghi Chai, lệch đơn vị. Tồn kho tổng 525 Chai |
| Dernaseb spray | Demaseb xịt | 1 Cái, Tầng G | Sổ ghi Chai, lệch đơn vị |

### 4.3 Chưa có mã — không tự sửa

11 dòng, giữ nguyên đơn vị:

| Tên | Đã kiểm | ĐVT | Vị trí | Kho nếu sau này thêm mã |
|---|---:|---|---|---|
| Cammic 250mg/5ml | 250 | Ống | L2 | Kho Công Ty |
| Mediaamin 500mg | 80 | Viên | L2 | Kho Công Ty |
| Draensa | 60 | Ống | L2 | Kho Công Ty |
| Depo-medeton 150mg | 46 | Chai | L2 | Kho Công Ty |
| Neutrivit 5000 | 24 | Chai | L2 | Kho Công Ty |
| Neutrivit 5000 | 3 | Ống | G141 | Kho 269A |
| Lidocain 2% | 10 | ml | Phòng mổ 234 | Kho Công Ty |
| Bio-Glucose5% truyền | 16 | Cái | L2-phòng xét nghiệm | Kho Công Ty |
| 4 bệnh | 250 | Liều | Lầu 2 _ sau | Kho Công Ty |
| philevomels | 2 | hộp | tầng hầm | Kho Công Ty |
| alpha chymosin ford | 1 | Hộp | tầng hầm | Kho Công Ty |

24 Chai và 3 Ống Neutrivit không cộng chung. Muốn sổ có các thuốc này thì phải thêm mã vào danh mục kho trước, tồn ban đầu bằng 0. Chưa thêm mã thì chưa có tồn để sửa.

## 5. Việc đã rõ và việc còn chờ người xác nhận

Đã rõ trên hệ thống, vẫn chưa ghi sổ:

- Điều chuyển lấy phần dư chi nhánh từ tồn sổ Q7. Số kiểm Q7 không dùng để cắt số chuyển.
- Vật tư y tế để ngoài điều chuyển.
- Sửa thuốc ngoài danh mục chỉ cho kiểm kê Q7, đúng tầng đúng kho, chênh = đã kiểm − tồn sổ.
- 3 thuốc khớp mã đã có hướng tăng giảm. 9 thuốc gần đúng và 11 dòng chưa mã chưa được sửa.

Còn chờ người xác nhận:

- Chốt đợt Q7 số 13, Quận 4 Mới số 12, Quận 5 số 11. Ba đợt này còn mở.
- Đếm lại HĐTHTR1005, TKS2018, hai dòng áo Noel; xác nhận giá 10.
- Dược và kho xác nhận từng thuốc gần đúng, kể cả chỗ lệch đơn vị.
- Người giữ danh mục kho quyết định thêm mã cho 11 dòng chưa có mã.
- Ban giám đốc duyệt số điều chuyển 10.702 và 75.134,5, và quyết phần còn lại 18.034,5.
- Kế toán kiểm lại vật tư rồi mới điều chỉnh MISA.
- Đối chiếu hóa đơn nhập và đơn xuất Q7 trước khi tăng hoặc giảm tồn.

Ghi chú trên API ngày 29/12 vẫn nói sổ bán POS chưa được áp vào tồn đợt. Tồn vận hành thì đã có mốc cập nhật ngày 29/12, khác ghi chú cũ trong báo cáo 24/12.

## 6. Việc tiếp theo

1. Kiểm tiếp 750 mã trong danh mục Q7 chưa kiểm. 736 mã trong số đó sổ còn tồn.
2. Đếm lại các mã Q7 lệch rất lớn và hai dòng áo Noel. Xác nhận giá 10.
3. Chốt số các đợt còn mở trước khi duyệt lệnh.
4. Xác nhận thuốc gần đúng và thuốc chưa có mã. Không tự sửa.
5. Sau khi số Q7 không còn đổi, duyệt 3 thuốc khớp mã. Chỉ ghi đúng kho của từng tầng.
6. Duyệt điều chuyển phần mềm: Q7 sang chi nhánh 10.702, chi nhánh về Q7 75.134,5.
7. Quyết phần còn lại 18.034,5 vì tồn sổ không đủ để chuyển hết.
8. Sau điều chuyển, duyệt tăng sổ Q7 62.226 và giảm sổ Q7 353.285 trên các mã đã kiểm.
9. Kiểm lại vật tư y tế rồi điều chỉnh MISA.
10. Đối chiếu hóa đơn nhập và đơn xuất Q7. Chưa lập hóa đơn, chưa giảm tồn, chưa ghi MISA.

## 7. Số không làm mới được trong lần này

- Báo cáo xuất từng mã của từng kho cần PIN quản trị. Không dùng PIN. Vì vậy khớp trong danh mục của Q7 với sổ đợt không lấy được theo từng mã. Dùng số tiến độ 322 khớp / 3.384 lệch, gồm cả ngoài danh mục, và số 301 mã Q7 khớp tồn hiện tại.
- API khu chỉ có số đã đếm. Không có tồn sổ theo khu, nên không kết luận khớp lệch theo từng khu cho toàn bộ hàng.
- AppSheet lần kiểm Q7 trước vẫn không đọc được. Số tháng 8 lấy từ Google Sheet mà API production đang dùng.
- Giao diện Apps Script không mở lại trong lần này. Tồn thuốc ngoài danh mục lấy từ API production ngày 29/12/2026.

## Tóm tắt để trình bày

Kiểm kê ngày 29/12/2026: Q7 đợt 13 còn mở, đã kiểm 2.471 mã trong danh mục, còn 750 mã chưa kiểm, tiến độ 74%. Số kiểm Q7 còn đổi được. Quận 4 Mới và Quận 5 cũng còn mở. Quận 8, Phạm Hùng và Quận 1 đã chốt.

Chi nhánh đã kiểm phần lớn mã, nhưng sổ vẫn lệch. Phần thiếu 79.150 lớn hơn phần dư 24.721, sau khi đã trừ vật tư. Vật tư y tế không điều chuyển. Q7 đang lệch vật tư 74 mã, thiếu 140.275.

Phương án hiện tại lấy phần dư chi nhánh từ tồn sổ Q7. Q7 chuyển sang chi nhánh được 10.702, giá trị 332.372.000 đ. Chi nhánh chuyển về Q7 được 75.134,5, giá trị 1.840.883.000 đ. Còn lại 18.034,5 vì tồn sổ không đủ. Sau điều chuyển, trên các mã Q7 đã kiểm, đề xuất tăng sổ 62.226 và giảm sổ 353.285. Chưa duyệt, chưa ghi.

Thuốc ngoài danh mục tại Q7: 3 mặt hàng khớp mã đã có hướng sửa; 9 mặt hàng gần đúng chờ xác nhận; 11 dòng chưa có mã. Tầng trệt so Kho 269A, tầng 2 và khu khác so Kho Công Ty. Chưa ghi sheet.

Việc cần làm trước: kiểm tiếp Q7, đếm lại các mã lệch lớn, chốt đợt còn mở, xác nhận thuốc chưa chắc mã, rồi mới duyệt điều chuyển và chỉnh sổ.
