-- Đồng bộ lookup_product với biến thể EAN/UPC + cho phép trùng mã vạch
create or replace function kiemke.lookup_product(p_code text)
returns table (ma_hang text, ma_vach text, ten text, dvt text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_codes text[] := kiemke.barcode_variants(p_code);
begin
  if coalesce(array_length(v_codes, 1), 0) = 0 then
    return;
  end if;

  return query
  select p.ma_hang, p.ma_vach, p.ten, p.dvt
  from kiemke.products p
  where p.ma_hang_norm = any (v_codes) or p.ma_vach_norm = any (v_codes)
  order by
    (p.catalog_kind = 'in') desc,
    length(p.ma_hang),
    p.ma_hang
  limit 1;
end
$$;
