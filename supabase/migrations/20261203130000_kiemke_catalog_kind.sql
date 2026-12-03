-- Phân biệt hàng trong danh mục (sheet DanhSach) vs ngoài danh mục (chỉ có tên)
alter table kiemke.products
  add column if not exists catalog_kind text not null default 'in'
    check (catalog_kind in ('in', 'out'));

comment on column kiemke.products.catalog_kind is
  'in = trong danh mục (có mã trong DanhSach); out = ngoài danh mục (chỉ tên, không mã vạch/mã chuẩn)';

create index if not exists products_catalog_kind_idx on kiemke.products (catalog_kind);

create or replace function kiemke.import_catalog(p_rows jsonb, p_alt jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_products bigint;
  v_alt bigint;
  v_now timestamptz := now();
begin
  with src as (
    select distinct on (btrim(r.ma_hang))
           btrim(r.ma_hang) as ma_hang,
           btrim(coalesce(r.ma_vach, '')) as ma_vach,
           btrim(coalesce(r.ten, '')) as ten,
           coalesce(nullif(btrim(coalesce(r.dvt, '')), ''), '-') as dvt,
           case
             when lower(btrim(coalesce(r.catalog_kind, 'in'))) = 'out' then 'out'
             else 'in'
           end as catalog_kind
    from jsonb_to_recordset(p_rows) as r(ma_hang text, ma_vach text, ten text, dvt text, catalog_kind text)
    where nullif(btrim(coalesce(r.ma_hang, '')), '') is not null
  ), up as (
    insert into kiemke.products (ma_hang, ma_vach, ten, dvt, catalog_kind, synced_at)
    select s.ma_hang, s.ma_vach, s.ten, s.dvt, s.catalog_kind, v_now from src s
    on conflict (ma_hang) do update
      set ma_vach = excluded.ma_vach,
          ten = excluded.ten,
          dvt = excluded.dvt,
          catalog_kind = excluded.catalog_kind,
          synced_at = excluded.synced_at
    returning 1
  )
  select count(*) into v_products from up;

  delete from kiemke.product_barcodes b
  where b.ma_hang in (
    select btrim(r.ma_hang) from jsonb_to_recordset(p_rows) as r(ma_hang text)
  );

  with a as (
    select distinct on (kiemke.norm(x.ma_vach))
           kiemke.norm(x.ma_vach) as vnorm,
           btrim(x.ma_vach) as ma_vach,
           btrim(x.ma_hang) as ma_hang,
           coalesce(nullif(btrim(coalesce(x.dvt, '')), ''), '-') as dvt,
           x.ty_le
    from jsonb_to_recordset(p_alt) as x(ma_hang text, ma_vach text, dvt text, ty_le numeric)
    where kiemke.norm(x.ma_vach) <> ''
  ), ins as (
    insert into kiemke.product_barcodes (ma_vach_norm, ma_vach, ma_hang, dvt, ty_le, synced_at)
    select a.vnorm, a.ma_vach, a.ma_hang, a.dvt, a.ty_le, v_now
    from a
    join kiemke.products p on p.ma_hang = a.ma_hang
    where not exists (select 1 from kiemke.products q where q.ma_vach_norm = a.vnorm)
    on conflict (ma_vach_norm) do update
      set ma_vach = excluded.ma_vach, ma_hang = excluded.ma_hang, dvt = excluded.dvt,
          ty_le = excluded.ty_le, synced_at = excluded.synced_at
    returning 1
  )
  select count(*) into v_alt from ins;

  return jsonb_build_object('products', v_products, 'altBarcodes', v_alt);
end
$$;
