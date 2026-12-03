-- Ẩn hàng ngoài DM khi đã có hàng trong DM cùng tên (hoặc tên lồng nhau).
-- Giữ search/scan chỉ trả bản trong danh mục cho cùng một sản phẩm.

create or replace function kiemke.has_in_catalog_twin(p_ten_fold text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from kiemke.products i
    where i.tracked
      and i.catalog_kind = 'in'
      and i.ten_fold <> ''
      and p_ten_fold <> ''
      and (
        i.ten_fold = p_ten_fold
        or (
          length(p_ten_fold) >= 5
          and (
            i.ten_fold like p_ten_fold || '%'
            or p_ten_fold like i.ten_fold || '%'
          )
        )
      )
  );
$$;

drop function if exists kiemke.search_products(text, integer);

create function kiemke.search_products(p_query text, p_limit int default 20)
returns table (ma_hang text, ma_vach text, ten text, dvt text, catalog_kind text)
language sql
stable
set search_path = ''
as $$
  with q as (
    select
      kiemke.norm(p_query) as code,
      replace(replace(replace(kiemke.fold(trim(p_query)), '\', '\\'), '%', '\%'), '_', '\_') as name
  ),
  via_alt as (
    select distinct b.ma_hang
    from kiemke.product_barcodes b
    join kiemke.products p on p.ma_hang = b.ma_hang and p.tracked
    , q
    where q.code <> ''
      and (
        b.ma_vach_norm = q.code
        or b.ma_vach_norm = any (kiemke.barcode_variants(q.code))
        or (length(q.code) >= 8 and b.ma_vach_norm like '%' || q.code)
      )
  )
  select p.ma_hang, p.ma_vach, p.ten, p.dvt, p.catalog_kind
  from kiemke.products p, q
  where p.tracked
    and p.ten <> ''
    and length(trim(p_query)) >= 2
    and (
      (q.code <> '' and (p.ma_hang_norm like '%' || q.code || '%' or p.ma_vach_norm like '%' || q.code || '%'))
      or p.ten_fold like '%' || q.name || '%'
      or p.ma_hang in (select ma_hang from via_alt)
    )
    and not (
      p.catalog_kind = 'out'
      and kiemke.has_in_catalog_twin(p.ten_fold)
    )
  order by
    (p.catalog_kind = 'in') desc,
    (p.ma_hang_norm = q.code or p.ma_vach_norm = q.code) desc,
    (exists (select 1 from via_alt a where a.ma_hang = p.ma_hang)) desc,
    (p.ma_vach_norm like '%' || q.code) desc,
    p.ten
  limit greatest(1, least(coalesce(p_limit, 20), 50))
$$;

revoke all on function kiemke.search_products(text, integer) from public, anon, authenticated;
grant execute on function kiemke.search_products(text, integer) to service_role;
grant execute on function kiemke.has_in_catalog_twin(text) to service_role;
