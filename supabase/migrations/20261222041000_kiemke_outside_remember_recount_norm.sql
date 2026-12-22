-- recount_counts không có cột ma_vach_norm. Tra cứu lần 2 dùng kiemke.norm(ma_vach).
-- Không sửa dòng đếm.

alter table kiemke.recount_counts
  add column if not exists ma_vach_norm text generated always as (kiemke.norm(ma_vach)) stored;

create or replace function kiemke.lookup_outside_remembered(p_store text, p_code text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_store smallint;
  v_session bigint;
  v_code text := kiemke.norm(coalesce(p_code, ''));
  v_codes text[];
  v_ma_hang text;
  v_ma_vach text;
  v_ten text;
  v_dvt text;
  v_size text;
  v_price numeric;
  v_total numeric;
  v_by text;
  v_n bigint;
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

  if v_code = '' then
    return jsonb_build_object('ok', true, 'found', false, 'sessionId', v_session);
  end if;

  v_codes := kiemke.barcode_variants(v_code);

  select c.ma_hang, c.ma_vach, c.ten, c.dvt, c.size, c.price
    into v_ma_hang, v_ma_vach, v_ten, v_dvt, v_size, v_price
  from kiemke.counts c
  where c.session_id = v_session
    and c.is_outside
    and nullif(btrim(c.ten), '') is not null
    and (
      c.ma_vach_norm = any (v_codes)
      or c.ma_hang_norm = any (v_codes)
    )
  order by c.counted_at desc, c.id desc
  limit 1;

  if v_ten is null then
    select c.ma_hang, c.ma_vach, c.ten, c.dvt, c.size, c.price
      into v_ma_hang, v_ma_vach, v_ten, v_dvt, v_size, v_price
    from kiemke.recount_counts c
    where c.session_id = v_session
      and c.is_outside
      and nullif(btrim(c.ten), '') is not null
      and (
        c.ma_vach_norm = any (v_codes)
        or c.ma_hang_norm = any (v_codes)
      )
    order by c.counted_at desc, c.id desc
    limit 1;
  end if;

  if v_ten is null then
    return jsonb_build_object('ok', true, 'found', false, 'sessionId', v_session);
  end if;

  select
    coalesce(round(sum(c.count_qty), 2), 0),
    coalesce(string_agg(distinct c.user_name, ', ') filter (where c.user_name <> ''), ''),
    count(*)
  into v_total, v_by, v_n
  from kiemke.counts c
  where c.session_id = v_session
    and (
      c.ma_hang_norm = any (v_codes)
      or (c.ma_vach_norm <> '' and c.ma_vach_norm = any (v_codes))
    );

  return jsonb_build_object(
    'ok', true,
    'found', true,
    'sessionId', v_session,
    'maHang', coalesce(nullif(btrim(v_ma_hang), ''), v_ma_vach, p_code),
    'barcode', coalesce(nullif(btrim(v_ma_vach), ''), v_ma_hang, p_code),
    'name', btrim(v_ten),
    'unit', coalesce(nullif(btrim(v_dvt), ''), 'Cái'),
    'size', coalesce(v_size, ''),
    'price', v_price,
    'counted', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'by', coalesce(v_by, ''),
      'rows', coalesce(v_n, 0)
    )
  );
end
$$;

revoke all on function kiemke.lookup_outside_remembered(text, text) from public, anon, authenticated;
grant execute on function kiemke.lookup_outside_remembered(text, text) to service_role;
