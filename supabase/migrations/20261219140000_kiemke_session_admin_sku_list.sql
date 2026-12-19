-- Admin sửa mọi mã trong đợt (không chỉ khu recount).
-- Override toàn đợt dùng location = '__SESSION__' (tránh đụng khu location rỗng).
-- Xem docs/CORE_LOGIC.md §4.4g.

create or replace function kiemke.session_admin_sku_list(p_session_id bigint)
returns table (
  ma_hang text,
  ten_hang text,
  dvt text,
  is_outside boolean,
  da_kiem boolean,
  original_qty numeric,
  book_qty numeric,
  admin_qty numeric,
  actual_stock_qty numeric,
  has_admin_override boolean,
  trang_thai text
)
language sql
stable
set search_path = ''
as $$
  with base as (
    -- Cùng nguồn báo cáo: mọi mã stock ∪ counts (qua kiemke.report)
    select
      r.ma_hang,
      r.ten_hang,
      r.dvt,
      r.ngoai_danh_muc as is_outside,
      r.da_kiem,
      coalesce(r.sl_thuc_te, 0)::numeric as original_qty,
      coalesce(r.sl_he_thong, 0)::numeric as book_qty,
      r.trang_thai
    from kiemke.report(p_session_id) r
  ),
  ov as (
    select
      o.ma_hang,
      o.recount_qty as admin_qty,
      o.actual_stock_qty
    from kiemke.recount_sku_overrides o
    where o.session_id = p_session_id
      and o.location_norm = kiemke.norm('__SESSION__')
  )
  select
    b.ma_hang,
    b.ten_hang,
    b.dvt,
    b.is_outside,
    b.da_kiem,
    b.original_qty,
    b.book_qty,
    coalesce(v.admin_qty, b.original_qty) as admin_qty,
    v.actual_stock_qty,
    (v.ma_hang is not null) as has_admin_override,
    b.trang_thai
  from base b
  left join ov v on v.ma_hang = b.ma_hang
  order by b.ten_hang, b.ma_hang
$$;

comment on function kiemke.session_admin_sku_list(bigint) is
  'Danh sách mọi mã trong đợt + override admin toàn đợt (location __SESSION__).';

revoke all on function kiemke.session_admin_sku_list(bigint) from public, anon, authenticated;
grant execute on function kiemke.session_admin_sku_list(bigint) to service_role;
