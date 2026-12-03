-- Fix quét mã:
-- 1) Nhiều SP cùng mã vạch (trước đây bắt buộc đúng 1 dòng → không tìm thấy → ngoài DM)
-- 2) UPC-A 12 số ↔ EAN-13 13 số (thêm/bớt số 0 đầu)

create or replace function kiemke.barcode_variants(p_code text)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  with n as (select kiemke.norm(p_code) as v)
  select case
    when n.v = '' then array[]::text[]
    when length(n.v) = 13 and left(n.v, 1) = '0' then array[n.v, substr(n.v, 2)]
    when length(n.v) = 12 and n.v ~ '^[0-9]+$' then array[n.v, '0' || n.v]
    else array[n.v]
  end
  from n;
$$;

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
  v_store    smallint;
  v_session  bigint;
  v_code     text := kiemke.norm(coalesce(p_code, ''));
  v_ma       text := nullif(trim(coalesce(p_ma_hang, '')), '');
  v_codes    text[];
  v_ma_hang  text;
  v_ma_vach  text;
  v_ten      text;
  v_dvt      text;
  v_kind     text;
  v_alt_dvt  text;
  v_alt_ty   numeric;
  v_stock_q  numeric;
  v_stock_ten text;
  v_stock_dvt text;
  v_total    numeric;
  v_by       text;
  v_n        bigint;
  v_hit_n    int := 0;
  v_cands    jsonb := '[]'::jsonb;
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
    where p.ma_hang = v_ma
    limit 1;
  else
    v_codes := kiemke.barcode_variants(v_code);

    -- Mã vạch đơn vị phụ
    select b.ma_hang, b.dvt, b.ty_le
      into v_ma, v_alt_dvt, v_alt_ty
    from kiemke.product_barcodes b
    where b.ma_vach_norm = any (v_codes)
    order by case when b.ma_vach_norm = v_code then 0 else 1 end
    limit 1;

    if v_ma is not null then
      select p.ma_hang, p.ma_vach, p.ten, p.dvt, p.catalog_kind
        into v_ma_hang, v_ma_vach, v_ten, v_dvt, v_kind
      from kiemke.products p
      where p.ma_hang = v_ma
      limit 1;
    else
      -- Ứng viên theo mã hàng / mã vạch (kèm biến thể 12↔13)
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
        where p.ma_hang_norm = any (v_codes)
           or p.ma_vach_norm = any (v_codes)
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
  end if;

  if v_ma_hang is null then
    return jsonb_build_object(
      'ok', true,
      'found', false,
      'sessionId', v_session
    );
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
