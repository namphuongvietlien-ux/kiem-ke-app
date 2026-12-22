-- Nhớ hàng ngoài danh mục đã nhập: tên, size, giá theo mã vạch trong cùng đợt.
-- Lần quét sau lấy lại các trường này và chỉ hỏi số lượng.
-- Không xóa / không sửa dòng đếm cũ. Cột mới để trống với lịch sử.

alter table kiemke.counts
  add column if not exists size text not null default '',
  add column if not exists price numeric;

alter table kiemke.recount_counts
  add column if not exists size text not null default '',
  add column if not exists price numeric;

comment on column kiemke.counts.size is
  'Size / phân loại hàng ngoài danh mục lúc lưu. Rỗng với dòng cũ.';
comment on column kiemke.counts.price is
  'Giá hàng ngoài danh mục lúc lưu. Null với dòng cũ hoặc hàng trong danh mục.';
comment on column kiemke.recount_counts.size is
  'Size / phân loại hàng ngoài danh mục lúc kiểm lại.';
comment on column kiemke.recount_counts.price is
  'Giá hàng ngoài danh mục lúc kiểm lại.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'counts_price_nonnegative'
      and conrelid = 'kiemke.counts'::regclass
  ) then
    alter table kiemke.counts
      add constraint counts_price_nonnegative check (price is null or price >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'recount_counts_price_nonnegative'
      and conrelid = 'kiemke.recount_counts'::regclass
  ) then
    alter table kiemke.recount_counts
      add constraint recount_counts_price_nonnegative check (price is null or price >= 0);
  end if;
end $$;

create index if not exists counts_outside_session_vach_idx
  on kiemke.counts (session_id, ma_vach_norm)
  where is_outside and ma_vach_norm <> '';

create index if not exists counts_outside_session_ma_idx
  on kiemke.counts (session_id, ma_hang_norm)
  where is_outside and ma_hang_norm <> '';

drop function if exists kiemke.add_count(uuid, text, text, text, text, numeric, text, text, text, boolean, numeric, text, numeric);

create or replace function kiemke.add_count(
  p_client_id   uuid,
  p_store       text,
  p_location    text,
  p_ma_hang     text,
  p_ten         text,
  p_count_qty   numeric,
  p_ma_vach     text,
  p_dvt         text,
  p_user        text,
  p_is_outside  boolean default false,
  p_entered_qty numeric default null,
  p_entered_dvt text default null,
  p_ratio       numeric default null,
  p_size        text default '',
  p_price       numeric default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_store   smallint;
  v_session bigint;
  v_sys     numeric := 0;
  v_id      bigint;
  v_outside boolean := coalesce(p_is_outside, false);
begin
  select st.id into v_store from kiemke.stores st where lower(st.name) = lower(trim(p_store));
  if v_store is null then
    raise exception 'Kho không hợp lệ: %', p_store using errcode = '22023';
  end if;

  select s.id into v_session from kiemke.sessions s where s.store_id = v_store and s.status = 'open';
  if v_session is null then
    raise exception 'Kho chưa có đợt kiểm kê đang mở (hoặc đã chốt số)' using errcode = '55000';
  end if;

  if p_ma_hang is null or trim(p_ma_hang) = '' then
    raise exception 'Thiếu mã hàng' using errcode = '22023';
  end if;
  if p_count_qty is null then
    raise exception 'Thiếu số lượng' using errcode = '22023';
  end if;
  if p_price is not null and p_price < 0 then
    raise exception 'Giá không hợp lệ' using errcode = '22023';
  end if;

  -- Quy đổi đơn vị: phải đủ cả số nhập + tỉ lệ, và count_qty phải đúng bằng số nhập x tỉ lệ
  if p_entered_qty is not null or p_ratio is not null then
    if p_entered_qty is null or p_ratio is null or p_ratio <= 0 then
      raise exception 'Thông tin quy đổi đơn vị không hợp lệ' using errcode = '22023';
    end if;
    if abs(p_count_qty - p_entered_qty * p_ratio) > 0.0001 then
      raise exception 'Số lượng không khớp với số nhập x tỉ lệ quy đổi' using errcode = '22023';
    end if;
  end if;

  if not v_outside then
    v_sys := coalesce(
      (select k.qty from kiemke.stock k where k.session_id = v_session and k.ma_hang = trim(p_ma_hang)),
      0
    );
  end if;

  insert into kiemke.counts (
    session_id, store_id, client_id, location, ma_hang, ten, sys_qty, count_qty, ma_vach, dvt, user_name, is_outside,
    entered_qty, entered_dvt, ratio, size, price
  ) values (
    v_session, v_store, p_client_id, coalesce(trim(p_location), ''), trim(p_ma_hang), coalesce(trim(p_ten), ''),
    v_sys, p_count_qty, coalesce(trim(p_ma_vach), ''), coalesce(nullif(trim(p_dvt), ''), '-'),
    coalesce(nullif(trim(p_user), ''), 'Không rõ'), v_outside,
    p_entered_qty, nullif(trim(coalesce(p_entered_dvt, '')), ''), p_ratio,
    case when v_outside then coalesce(trim(p_size), '') else '' end,
    case when v_outside then p_price else null end
  )
  on conflict (client_id) do nothing
  returning id into v_id;

  return v_id;
end
$$;

drop function if exists kiemke.add_recount_count(uuid, text, text, text, text, numeric, text, text, text, boolean, numeric, text, numeric);

create or replace function kiemke.add_recount_count(
  p_client_id uuid,
  p_store text,
  p_location text,
  p_ma_hang text,
  p_ten text,
  p_count_qty numeric,
  p_ma_vach text,
  p_dvt text,
  p_user text,
  p_is_outside boolean default false,
  p_entered_qty numeric default null,
  p_entered_dvt text default null,
  p_ratio numeric default null,
  p_size text default '',
  p_price numeric default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_session bigint;
  v_store_id smallint;
  v_loc text := coalesce(trim(p_location), '');
  v_norm text := kiemke.norm(v_loc);
  v_status text;
  v_id bigint;
  v_outside boolean := coalesce(p_is_outside, false);
begin
  if p_client_id is not null then
    select id into v_id from kiemke.recount_counts where client_id = p_client_id;
    if v_id is not null then
      return null; -- trùng client_id → coi như đã lưu
    end if;
  end if;

  select s.id, s.store_id into v_session, v_store_id
  from kiemke.sessions s
  join kiemke.stores st on st.id = s.store_id
  where s.status = 'open' and lower(st.name) = lower(trim(p_store));

  if v_session is null then
    raise exception 'Kho chưa có đợt kiểm kê đang mở' using errcode = '55000';
  end if;

  select rz.status into v_status
  from kiemke.recount_zones rz
  where rz.session_id = v_session and rz.location_norm = v_norm;

  if v_status is null or v_status <> 'open' then
    raise exception 'Khu chưa mở chế độ kiểm lại. Bấm «Kiểm lại khu vực» trước.' using errcode = '55000';
  end if;

  if p_count_qty is null or p_count_qty <> p_count_qty then
    raise exception 'Số lượng không hợp lệ' using errcode = '22023';
  end if;
  if p_price is not null and p_price < 0 then
    raise exception 'Giá không hợp lệ' using errcode = '22023';
  end if;

  insert into kiemke.recount_counts (
    session_id, store_id, client_id, location, ma_hang, ten, count_qty,
    ma_vach, dvt, user_name, is_outside, entered_qty, entered_dvt, ratio, size, price
  ) values (
    v_session, v_store_id, p_client_id, v_loc, trim(p_ma_hang), coalesce(p_ten, ''),
    p_count_qty, coalesce(p_ma_vach, ''), coalesce(nullif(trim(p_dvt), ''), '-'),
    coalesce(nullif(trim(p_user), ''), 'Không rõ'), v_outside,
    p_entered_qty, p_entered_dvt, p_ratio,
    case when v_outside then coalesce(trim(p_size), '') else '' end,
    case when v_outside then p_price else null end
  )
  returning id into v_id;

  return v_id;
end
$$;

-- Tra mã vạch ngoài danh mục đã lưu trong đợt đang mở của kho. Không đụng danh mục / tồn.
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

revoke all on function kiemke.add_count(uuid, text, text, text, text, numeric, text, text, text, boolean, numeric, text, numeric, text, numeric) from public, anon, authenticated;
revoke all on function kiemke.add_recount_count(uuid, text, text, text, text, numeric, text, text, text, boolean, numeric, text, numeric, text, numeric) from public, anon, authenticated;
revoke all on function kiemke.lookup_outside_remembered(text, text) from public, anon, authenticated;
grant execute on function kiemke.add_count(uuid, text, text, text, text, numeric, text, text, text, boolean, numeric, text, numeric, text, numeric) to service_role;
grant execute on function kiemke.add_recount_count(uuid, text, text, text, text, numeric, text, text, text, boolean, numeric, text, numeric, text, numeric) to service_role;
grant execute on function kiemke.lookup_outside_remembered(text, text) to service_role;
