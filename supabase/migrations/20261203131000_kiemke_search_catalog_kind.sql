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
  )
  select p.ma_hang, p.ma_vach, p.ten, p.dvt, p.catalog_kind
  from kiemke.products p, q
  where p.ten <> ''
    and length(trim(p_query)) >= 2
    and (
      (q.code <> '' and (p.ma_hang_norm like '%' || q.code || '%' or p.ma_vach_norm like '%' || q.code || '%'))
      or p.ten_fold like '%' || q.name || '%'
    )
  order by
    (p.catalog_kind = 'in') desc,
    (p.ma_hang_norm = q.code or p.ma_vach_norm = q.code) desc,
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
  v_store   smallint;
  v_session bigint;
  v_code    text := kiemke.norm(coalesce(p_code, ''));
  v_ma      text := nullif(trim(coalesce(p_ma_hang, '')), '');
  v_prod    record;
  v_alt_dvt text;
  v_alt_ty  numeric;
  v_stock   record;
  v_total   numeric;
  v_by      text;
  v_n       bigint;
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
      into v_prod
    from kiemke.products p
    where p.ma_hang = v_ma
    limit 1;
  else
    select b.ma_hang, b.dvt, b.ty_le
      into v_ma, v_alt_dvt, v_alt_ty
    from kiemke.product_barcodes b
    where b.ma_vach_norm = v_code
    limit 1;

    if v_ma is not null then
      select p.ma_hang, p.ma_vach, p.ten, p.dvt, p.catalog_kind
        into v_prod
      from kiemke.products p
      where p.ma_hang = v_ma
      limit 1;
    else
      with hits as (
        select p.ma_hang, p.ma_vach, p.ten, p.dvt, p.catalog_kind
        from kiemke.products p
        where p.ma_hang_norm = v_code or p.ma_vach_norm = v_code
        limit 2
      )
      select h.ma_hang, h.ma_vach, h.ten, h.dvt, h.catalog_kind
        into v_prod
      from hits h
      where (select count(*) from hits) = 1;
    end if;
  end if;

  if v_prod is null or v_prod.ma_hang is null then
    return jsonb_build_object(
      'ok', true,
      'found', false,
      'sessionId', v_session
    );
  end if;

  select k.qty, k.ten, k.dvt
    into v_stock
  from kiemke.stock k
  where k.session_id = v_session and k.ma_hang = v_prod.ma_hang;

  select
    coalesce(round(sum(c.count_qty), 2), 0),
    coalesce(string_agg(distinct c.user_name, ', ') filter (where c.user_name <> ''), ''),
    count(*)
  into v_total, v_by, v_n
  from kiemke.counts c
  where c.session_id = v_session and c.ma_hang = v_prod.ma_hang;

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sessionId', v_session,
    'product', jsonb_build_object(
      'maHang', v_prod.ma_hang,
      'barcode', v_prod.ma_vach,
      'name', coalesce(nullif(v_stock.ten, ''), v_prod.ten),
      'unit', coalesce(nullif(v_stock.dvt, ''), nullif(v_prod.dvt, ''), '-'),
      'sysQty', coalesce(v_stock.qty, 0),
      'catalogKind', coalesce(v_prod.catalog_kind, 'in'),
      'scannedUnit', case
        when v_alt_dvt is not null then jsonb_build_object('dvt', v_alt_dvt, 'ratio', v_alt_ty)
        else null
      end
    ),
    'counted', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'by', coalesce(v_by, ''),
      'rows', coalesce(v_n, 0)
    )
  );
end
$$;
