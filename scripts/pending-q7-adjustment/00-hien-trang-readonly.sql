-- Chỉ đọc. Không INSERT / UPDATE / DELETE.
-- Chạy khi cần xem lại hiện trạng trước lúc duyệt phương án.

select s.id, st.name, s.status, s.stock_taken_at, s.closed_at,
       (select count(*) from kiemke.counts c where c.session_id = s.id) as count_rows,
       (select coalesce(sum(k.sales_applied_qty),0) from kiemke.stock k where k.session_id = s.id) as sales_applied,
       (select count(*) from kiemke.stock k where k.session_id = s.id and k.close_qty is not null) as close_qty_filled
from kiemke.sessions s
join kiemke.stores st on st.id = s.store_id
order by s.id;

select count(*) as sales_runs from kiemke.sales_stock_runs;
select count(*) as surplus_workspaces from kiemke.surplus_sale_workspace;
select count(*) as recount_overrides from kiemke.recount_sku_overrides;
select count(*) as adjust_lines from kiemke.adjust_lines;

select w.code, max(s.updated_at) as live_updated_at, sum(s.quantity) as live_qty
from public.stock_on_hand s
join public.warehouses w on w.id = s.warehouse_id
group by w.code
order by w.code;
