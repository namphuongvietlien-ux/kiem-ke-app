-- scan_lookup: bỏ qua hàng ngoài DM nếu đã có twin trong DM (cùng tên / tên lồng nhau).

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
      and not (p.catalog_kind = 'out' and kiemke.has_in_catalog_twin(p.ten_fold))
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
      and not (p.catalog_kind = 'out' and kiemke.has_in_catalog_twin(p.ten_fold))
    order by
      case when p.catalog_kind = 'in' then 0 else 1 end,
      case when b.ma_vach_norm = v_code then 0 else 1 end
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
          and not (p.catalog_kind = 'out' and kiemke.has_in_catalog_twin(p.ten_fold))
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
