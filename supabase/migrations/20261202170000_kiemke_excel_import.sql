-- Nhập danh mục hàng hóa + tồn kho từ file Excel (lưu hoàn toàn trong database, không đọc Google Sheets nữa)

-- Mã vạch của các đơn vị tính khác (hộp/thùng...) trỏ về cùng 1 mã hàng
create table if not exists kiemke.product_barcodes (
  ma_vach_norm text primary key,
  ma_vach      text not null,
  ma_hang      text not null references kiemke.products (ma_hang) on delete cascade,
  dvt          text not null default '-',
  ty_le        numeric,                 -- 1 <dvt> = ty_le đơn vị gốc của mã hàng
  synced_at    timestamptz not null default now()
);

create index if not exists product_barcodes_ma_hang_idx on kiemke.product_barcodes (ma_hang);

alter table kiemke.product_barcodes enable row level security;

-- Cập nhật danh mục (dùng chung mọi kho). Không xóa sản phẩm nào không có trong file.
-- p_rows: [{ma_hang, ma_vach, ten, dvt}], p_alt: [{ma_hang, ma_vach, dvt, ty_le}]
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
           coalesce(nullif(btrim(coalesce(r.dvt, '')), ''), '-') as dvt
    from jsonb_to_recordset(p_rows) as r(ma_hang text, ma_vach text, ten text, dvt text)
    where nullif(btrim(coalesce(r.ma_hang, '')), '') is not null
  ), up as (
    insert into kiemke.products (ma_hang, ma_vach, ten, dvt, synced_at)
    select s.ma_hang, s.ma_vach, s.ten, s.dvt, v_now from src s
    on conflict (ma_hang) do update
      set ma_vach = excluded.ma_vach, ten = excluded.ten, dvt = excluded.dvt, synced_at = excluded.synced_at
    returning 1
  )
  select count(*) into v_products from up;

  -- Mã vạch đơn vị khác của các sản phẩm có trong file được thay bằng đúng nội dung file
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

-- Ghi tồn kho (ảnh chụp) vào 1 đợt đang mở. p_rows: [{ma_hang, ten, dvt, qty}] (đã gộp theo mã).
-- Mã hàng chưa có trong danh mục được tạo mới (tìm được theo tên/mã) nhưng KHÔNG ghi đè danh mục.
create or replace function kiemke.import_stock(p_session_id bigint, p_rows jsonb, p_replace boolean default false)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_n bigint;
  v_now timestamptz := now();
begin
  if p_replace then
    delete from kiemke.stock where session_id = p_session_id;
  end if;

  with r as (
    select btrim(x.ma_hang) as ma_hang,
           max(btrim(coalesce(x.ten, ''))) as ten,
           max(btrim(coalesce(x.dvt, ''))) as dvt,
           sum(coalesce(x.qty, 0)) as qty
    from jsonb_to_recordset(p_rows) as x(ma_hang text, ten text, dvt text, qty numeric)
    where nullif(btrim(coalesce(x.ma_hang, '')), '') is not null
    group by btrim(x.ma_hang)
  )
  insert into kiemke.products (ma_hang, ma_vach, ten, dvt, synced_at)
  select r.ma_hang, '', r.ten, coalesce(nullif(r.dvt, ''), '-'), v_now
  from r
  on conflict (ma_hang) do nothing;

  with r as (
    select btrim(x.ma_hang) as ma_hang,
           max(btrim(coalesce(x.ten, ''))) as ten,
           max(btrim(coalesce(x.dvt, ''))) as dvt,
           sum(coalesce(x.qty, 0)) as qty
    from jsonb_to_recordset(p_rows) as x(ma_hang text, ten text, dvt text, qty numeric)
    where nullif(btrim(coalesce(x.ma_hang, '')), '') is not null
    group by btrim(x.ma_hang)
  ), ins as (
    insert into kiemke.stock (session_id, ma_hang, qty, ten, dvt, ma_vach, synced_at)
    select p_session_id, r.ma_hang, r.qty,
           coalesce(nullif(p.ten, ''), r.ten, ''),
           coalesce(nullif(r.dvt, ''), nullif(p.dvt, ''), '-'),
           coalesce(p.ma_vach, ''),
           v_now
    from r
    join kiemke.products p on p.ma_hang = r.ma_hang
    on conflict (session_id, ma_hang) do update
      set qty = excluded.qty, ten = excluded.ten, dvt = excluded.dvt,
          ma_vach = excluded.ma_vach, synced_at = excluded.synced_at
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end
$$;

-- Quét mã của đơn vị khác (hộp/thùng...) => mã hàng + ĐVT + tỉ lệ quy đổi
create or replace function kiemke.lookup_alt_barcode(p_code text)
returns table (ma_hang text, dvt text, ty_le numeric)
language sql
stable
set search_path = ''
as $$
  select b.ma_hang, b.dvt, b.ty_le
  from kiemke.product_barcodes b
  where b.ma_vach_norm = kiemke.norm(p_code) and kiemke.norm(p_code) <> ''
$$;

revoke all on kiemke.product_barcodes from public, anon, authenticated;
revoke all on all functions in schema kiemke from public, anon, authenticated;
grant all on kiemke.product_barcodes to service_role;
grant execute on all functions in schema kiemke to service_role;
