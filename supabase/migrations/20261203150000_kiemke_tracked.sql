-- Hàng "Ngừng theo dõi": không hiện khi quét / tìm trong kiểm kê.

alter table kiemke.products
  add column if not exists tracked boolean not null default true;

comment on column kiemke.products.tracked is
  'false = Ngừng theo dõi: ẩn khỏi scan_lookup / search_products / lookup_product';

create index if not exists products_tracked_idx on kiemke.products (tracked)
  where tracked = false;

-- import_catalog: không ghi đè cờ tracked (danh sách ngừng theo dõi riêng).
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
    insert into kiemke.products (ma_hang, ma_vach, ten, dvt, catalog_kind, tracked, synced_at)
    select s.ma_hang, s.ma_vach, s.ten, s.dvt, s.catalog_kind, true, v_now from src s
    on conflict (ma_hang) do update
      set ma_vach = excluded.ma_vach,
          ten = excluded.ten,
          dvt = excluded.dvt,
          catalog_kind = excluded.catalog_kind,
          synced_at = excluded.synced_at
          -- tracked giữ nguyên (không reset khi nạp lại danh mục đang theo dõi)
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

-- Đánh dấu / thêm hàng Ngừng theo dõi (tracked=false).
create or replace function kiemke.mark_untracked(p_rows jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_n bigint;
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
    insert into kiemke.products (ma_hang, ma_vach, ten, dvt, catalog_kind, tracked, synced_at)
    select s.ma_hang, s.ma_vach, s.ten, s.dvt, 'in', false, v_now from src s
    on conflict (ma_hang) do update
      set ma_vach = case when excluded.ma_vach <> '' then excluded.ma_vach else kiemke.products.ma_vach end,
          ten = case when excluded.ten <> '' then excluded.ten else kiemke.products.ten end,
          dvt = case when excluded.dvt <> '-' then excluded.dvt else kiemke.products.dvt end,
          tracked = false,
          synced_at = excluded.synced_at
    returning 1
  )
  select count(*) into v_n from up;

  return jsonb_build_object('marked', v_n);
end
$$;

revoke all on function kiemke.mark_untracked(jsonb) from public, anon, authenticated;
grant execute on function kiemke.mark_untracked(jsonb) to service_role;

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
  where p.tracked
    and (p.ma_hang_norm = any (v_codes) or p.ma_vach_norm = any (v_codes))
  order by
    (p.catalog_kind = 'in') desc,
    length(p.ma_hang),
    p.ma_hang
  limit 1;
end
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

create or replace function kiemke.scan_lookup(
  p_store   text,
  p_code    text default null,
  p_ma_hang text default null
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_store     smallint;
  v_session   bigint;
  v_code      text := kiemke.norm(coalesce(p_code, ''));
  v_ma        text := nullif(trim(coalesce(p_ma_hang, '')), '');
  v_codes     text[];
  v_ma_hang   text;
  v_ma_vach   text;
  v_ten       text;
  v_dvt       text;
  v_kind      text;
  v_alt_dvt   text;
  v_alt_ty    numeric;
  v_stock_q   numeric;
  v_stock_ten text;
  v_stock_dvt text;
  v_total     numeric;
  v_by        text;
  v_n         bigint;
  v_hit_n     int := 0;
  v_cands     jsonb := '[]'::jsonb;
  v_alt_units jsonb := '[]'::jsonb;
  v_stopped   text;
begin
  select st.id into v_store
  from kiemke.stores st
  where lower(st.name) = lower(trim(coalesce(p_store, '')));

  if v_store is null then
    return jsonb_build_object('ok', false, 'error', 'Kho không hợp lệ');
  end if;

  select s.id into v_session
  from kiemke.sessions s
  where s.store_id = v_store and s.status = 'open';

  if v_session is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'NO_SESSION',
      'error', 'Kho chưa có đợt kiểm kê đang mở. Hãy nhờ Admin mở đợt kiểm kê (lấy tồn kho) trước.'
    );
  end if;

  if v_ma is null and v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'Thiếu mã sản phẩm');
  end if;

  if v_ma is not null then
    select p.ma_hang, p.ma_vach, p.ten, p.dvt, p.catalog_kind
      into v_ma_hang, v_ma_vach, v_ten, v_dvt, v_kind
    from kiemke.products p
    where p.ma_hang = v_ma and p.tracked
    limit 1;

    if v_ma_hang is null then
      select p.ten into v_stopped
      from kiemke.products p
      where p.ma_hang = v_ma and not p.tracked
      limit 1;
      if v_stopped is not null then
        return jsonb_build_object(
          'ok', true,
          'found', false,
          'stopped', true,
          'sessionId', v_session,
          'message', 'Mã ngừng theo dõi — không kiểm kê: ' || v_stopped
        );
      end if;
    end if;
  else
    v_codes := kiemke.barcode_variants(v_code);

    select b.ma_hang, b.dvt, b.ty_le
      into v_ma, v_alt_dvt, v_alt_ty
    from kiemke.product_barcodes b
    join kiemke.products p on p.ma_hang = b.ma_hang and p.tracked
    where b.ma_vach_norm = any (v_codes)
    order by case when b.ma_vach_norm = v_code then 0 else 1 end
    limit 1;

    if v_ma is not null then
      select p.ma_hang, p.ma_vach, p.ten, p.dvt, p.catalog_kind
        into v_ma_hang, v_ma_vach, v_ten, v_dvt, v_kind
      from kiemke.products p
      where p.ma_hang = v_ma and p.tracked
      limit 1;
    else
      with hits as (
        select
          p.ma_hang,
          p.ma_vach,
          p.ten,
          p.dvt,
          p.catalog_kind,
          exists (
            select 1 from kiemke.stock k
            where k.session_id = v_session and k.ma_hang = p.ma_hang
          ) as in_stock
        from kiemke.products p
        where p.tracked
          and (p.ma_hang_norm = any (v_codes) or p.ma_vach_norm = any (v_codes))
      ), ranked as (
        select
          h.*,
          row_number() over (
            order by
              h.in_stock desc,
              (h.catalog_kind = 'in') desc,
              length(h.ma_hang),
              h.ma_hang
          ) as rn,
          count(*) over () as total
        from hits h
      )
      select
        r.ma_hang, r.ma_vach, r.ten, r.dvt, r.catalog_kind, r.total::int,
        coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'maHang', x.ma_hang,
                'barcode', x.ma_vach,
                'name', x.ten,
                'unit', x.dvt,
                'catalogKind', coalesce(x.catalog_kind, 'in'),
                'inStock', x.in_stock
              )
              order by x.rn
            )
            from ranked x
            where x.total > 1 and x.rn <= 8
          ),
          '[]'::jsonb
        )
      into v_ma_hang, v_ma_vach, v_ten, v_dvt, v_kind, v_hit_n, v_cands
      from ranked r
      where r.rn = 1;
    end if;

    if v_ma_hang is null and v_code <> '' then
      select p.ten into v_stopped
      from kiemke.products p
      where not p.tracked
        and (p.ma_hang_norm = any (v_codes) or p.ma_vach_norm = any (v_codes))
      order by length(p.ma_hang), p.ma_hang
      limit 1;
      if v_stopped is not null then
        return jsonb_build_object(
          'ok', true,
          'found', false,
          'stopped', true,
          'sessionId', v_session,
          'message', 'Mã ngừng theo dõi — không kiểm kê: ' || v_stopped
        );
      end if;
    end if;
  end if;

  if v_ma_hang is null then
    return jsonb_build_object(
      'ok', true,
      'found', false,
      'sessionId', v_session
    );
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'dvt', b.dvt,
        'ratio', b.ty_le,
        'barcode', b.ma_vach
      )
      order by
        case
          when lower(b.dvt) like '%thung%' or lower(b.dvt) like '%thùng%' then 2
          when lower(b.dvt) like '%hop%' or lower(b.dvt) like '%hộp%' then 1
          else 0
        end,
        b.dvt,
        b.ma_vach
    ),
    '[]'::jsonb
  )
  into v_alt_units
  from kiemke.product_barcodes b
  where b.ma_hang = v_ma_hang
    and b.ty_le is not null
    and b.ty_le > 0
    and nullif(btrim(b.dvt), '') is not null
    and lower(btrim(b.dvt)) is distinct from lower(btrim(coalesce(v_dvt, '')));

  if v_alt_dvt is null and v_code <> '' then
    select b.dvt, b.ty_le
      into v_alt_dvt, v_alt_ty
    from kiemke.product_barcodes b
    where b.ma_hang = v_ma_hang
      and b.ma_vach_norm = any (coalesce(v_codes, kiemke.barcode_variants(v_code)))
      and b.ty_le is not null and b.ty_le > 0
    order by case when b.ma_vach_norm = v_code then 0 else 1 end
    limit 1;
  end if;

  select k.qty, k.ten, k.dvt
    into v_stock_q, v_stock_ten, v_stock_dvt
  from kiemke.stock k
  where k.session_id = v_session and k.ma_hang = v_ma_hang;

  select
    coalesce(round(sum(c.count_qty), 2), 0),
    coalesce(string_agg(distinct c.user_name, ', ') filter (where c.user_name <> ''), ''),
    count(*)
  into v_total, v_by, v_n
  from kiemke.counts c
  where c.session_id = v_session and c.ma_hang = v_ma_hang;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sessionId', v_session,
    'ambiguous', coalesce(v_hit_n, 1) > 1,
    'candidates', coalesce(v_cands, '[]'::jsonb),
    'product', jsonb_build_object(
      'maHang', v_ma_hang,
      'barcode', coalesce(v_ma_vach, ''),
      'name', coalesce(nullif(v_stock_ten, ''), v_ten, ''),
      'unit', coalesce(nullif(v_stock_dvt, ''), nullif(v_dvt, ''), '-'),
      'sysQty', coalesce(v_stock_q, 0),
      'catalogKind', coalesce(v_kind, 'in'),
      'scannedUnit', case
        when v_alt_dvt is not null and v_alt_ty is not null and v_alt_ty > 0
          then jsonb_build_object('dvt', v_alt_dvt, 'ratio', v_alt_ty)
        else null
      end,
      'altUnits', coalesce(v_alt_units, '[]'::jsonb)
    ),
    'counted', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'by', coalesce(v_by, ''),
      'rows', coalesce(v_n, 0)
    )
  );
end
$$;
