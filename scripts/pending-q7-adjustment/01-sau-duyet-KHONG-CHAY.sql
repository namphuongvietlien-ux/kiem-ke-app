-- KHÔNG CHẠY.
-- File này cố ý dừng ngay. Không có câu ghi dữ liệu.
-- Sau khi ban giám đốc duyệt, cập nhật bằng đúng màn hình app, không chạy SQL tay.

do $$
begin
  raise exception 'CHUA DUYET: khong cap nhat ton, khong sua so kiem ke, khong chay file nay';
end $$;

-- Khi đã duyệt, các ghi dự kiến là:
-- 1) /cap-nhat-ban áp sổ bán vào đợt đang mở:
--    kiemke.stock.qty, kiemke.stock.open_qty, kiemke.stock.sales_applied_qty
--    kiemke.sales_stock_runs, kiemke.audit_log
--    Không đổi kiemke.counts.
-- 2) Lệnh điều chuyển MISA sau khi xuất từ /misa-transfer:
--    tồn vận hành public.stock_on_hand do hệ thống kho/MISA ghi, không phải app kiểm kê.
-- 3) Phần còn lại: /misa-adjust và kiemke.adjust_lines sau xác nhận kế toán.
-- 4) Chốt đợt: kiemke.sessions.status = closed, chỉ khi số đã khóa.
--
-- Không cập nhật:
-- kiemke.counts.count_qty
-- kiemke.recount_counts
-- đợt đã chốt, trừ cửa /sua-ton nếu sau này phát hiện sai ĐVT.
