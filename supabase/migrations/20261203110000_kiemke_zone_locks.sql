-- Khóa khu (vị trí) trong đợt đang mở + dữ liệu phiếu recheck theo khu.
-- Xem docs/CORE_LOGIC.md mục khóa khu. Không đụng trigger khóa đợt đã chốt.

-- ---------------------------------------------------------------------------
-- Bảng khóa khu: một dòng = một vị trí đã khóa trong một đợt
-- location_norm dùng kiemke.norm để so khớp; '' = "(Không có vị trí)"
-- ---------------------------------------------------------------------------
create table if not exists kiemke.zone_locks (
  session_id    bigint not null references kiemke.sessions (id) on delete cascade,
  location_norm text not null,
  location      text not null default '',
  locked_at     timestamptz not null default now(),
  locked_by     text,
  primary key (session_id, location_norm)
);

create index if not exists zone_locks_session_idx on kiemke.zone_locks (session_id);

alter table kiemke.zone_locks enable row level security;
revoke all on kiemke.zone_locks from public, anon, authenticated;
grant all on kiemke.zone_locks to service_role;

-- Chặn thêm/sửa/xóa dòng đếm thuộc khu đã khóa (kể cả sửa qua API lịch sử)
create or replace function kiemke.guard_zone_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_session bigint;
  v_loc text;
  v_locked boolean;
begin
  if tg_op = 'DELETE' then
    v_session := old.session_id;
    v_loc := coalesce(old.location, '');
  else
    v_session := new.session_id;
    v_loc := coalesce(new.location, '');
  end if;

  select exists (
    select 1 from kiemke.zone_locks z
    where z.session_id = v_session and z.location_norm = kiemke.norm(v_loc)
  ) into v_locked;

  if v_locked then
    raise exception 'Khu "%" đã khóa. Hãy mở khóa khu (Admin + PIN) trước khi thêm/sửa/xóa số đếm.',
      coalesce(nullif(trim(v_loc), ''), '(Không có vị trí)')
      using errcode = '55000';
  end if;

  -- Đổi vị trí sang khu khác đang khóa cũng bị chặn
  if tg_op = 'UPDATE' and kiemke.norm(coalesce(old.location, '')) is distinct from kiemke.norm(v_loc) then
    select exists (
      select 1 from kiemke.zone_locks z
      where z.session_id = old.session_id and z.location_norm = kiemke.norm(coalesce(old.location, ''))
    ) into v_locked;
    if v_locked then
      raise exception 'Khu cũ đã khóa, không được sửa dòng đếm này' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;

drop trigger if exists counts_zone_guard on kiemke.counts;
create trigger counts_zone_guard
  before insert or update or delete on kiemke.counts
  for each row execute function kiemke.guard_zone_lock();

-- ---------------------------------------------------------------------------
-- Khóa / mở khóa khu (chỉ đợt đang mở)
-- ---------------------------------------------------------------------------
create or replace function kiemke.lock_zone(p_store text, p_location text, p_by text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_session bigint;
  v_loc text := coalesce(trim(p_location), '');
  v_norm text := kiemke.norm(v_loc);
begin
  select s.id into v_session
  from kiemke.sessions s
  join kiemke.stores st on st.id = s.store_id
  where s.status = 'open' and lower(st.name) = lower(trim(p_store));

  if v_session is null then
    raise exception 'Kho chưa có đợt kiểm kê đang mở' using errcode = '55000';
  end if;

  insert into kiemke.zone_locks (session_id, location_norm, location, locked_by)
  values (v_session, v_norm, v_loc, nullif(trim(coalesce(p_by, '')), ''))
  on conflict (session_id, location_norm) do update
    set locked_at = now(),
        locked_by = excluded.locked_by,
        location = excluded.location;

  return jsonb_build_object(
    'sessionId', v_session,
    'location', v_loc,
    'locationLabel', case when v_loc = '' then '(Không có vị trí)' else v_loc end,
    'locked', true
  );
end
$$;

create or replace function kiemke.unlock_zone(p_store text, p_location text, p_by text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_session bigint;
  v_loc text := coalesce(trim(p_location), '');
  v_norm text := kiemke.norm(v_loc);
  v_n int;
begin
  select s.id into v_session
  from kiemke.sessions s
  join kiemke.stores st on st.id = s.store_id
  where s.status = 'open' and lower(st.name) = lower(trim(p_store));

  if v_session is null then
    raise exception 'Kho chưa có đợt kiểm kê đang mở' using errcode = '55000';
  end if;

  delete from kiemke.zone_locks
  where session_id = v_session and location_norm = v_norm;
  get diagnostics v_n = row_count;

  if v_n = 0 then
    raise exception 'Khu này chưa bị khóa' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'sessionId', v_session,
    'location', v_loc,
    'locationLabel', case when v_loc = '' then '(Không có vị trí)' else v_loc end,
    'locked', false,
    'unlockedBy', nullif(trim(coalesce(p_by, '')), '')
  );
end
$$;

-- Danh sách khu của đợt: mọi vị trí đã có lượt đếm + khu đã khóa (kể cả chưa có dòng)
create or replace function kiemke.zones_for_session(p_session_id bigint)
returns table (
  location text,
  location_label text,
  locked boolean,
  locked_at timestamptz,
  locked_by text,
  count_rows bigint,
  item_count bigint,
  total_qty numeric,
  last_counted_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  with from_counts as (
    select
      coalesce(c.location, '') as location,
      kiemke.norm(coalesce(c.location, '')) as location_norm,
      count(*)::bigint as count_rows,
      count(distinct c.ma_hang)::bigint as item_count,
      coalesce(sum(c.count_qty), 0) as total_qty,
      max(c.counted_at) as last_counted_at
    from kiemke.counts c
    where c.session_id = p_session_id
    group by coalesce(c.location, ''), kiemke.norm(coalesce(c.location, ''))
  ),
  all_zones as (
    select location_norm, location, count_rows, item_count, total_qty, last_counted_at
    from from_counts
    union all
    select z.location_norm, z.location, 0::bigint, 0::bigint, 0::numeric, null::timestamptz
    from kiemke.zone_locks z
    where z.session_id = p_session_id
      and not exists (select 1 from from_counts f where f.location_norm = z.location_norm)
  )
  select
    a.location,
    case when a.location = '' then '(Không có vị trí)' else a.location end as location_label,
    (z.session_id is not null) as locked,
    z.locked_at,
    z.locked_by,
    a.count_rows,
    a.item_count,
    a.total_qty,
    a.last_counted_at
  from all_zones a
  left join kiemke.zone_locks z
    on z.session_id = p_session_id and z.location_norm = a.location_norm
  order by (z.session_id is null), a.location
$$;

-- Phiếu recheck theo khu: gom theo mã hàng trong đúng vị trí
create or replace function kiemke.zone_slip(p_session_id bigint, p_location text)
returns table (
  ma_hang text,
  ten_hang text,
  dvt text,
  ma_vach text,
  sl_thuc_te numeric,
  so_lan_dem integer,
  nguoi_dem text,
  lan_dem_cuoi timestamptz,
  is_outside boolean
)
language sql
stable
set search_path = ''
as $$
  select
    c.ma_hang,
    coalesce(
      (array_agg(nullif(c.ten, '') order by c.id desc) filter (where nullif(c.ten, '') is not null))[1],
      '(không rõ tên)'
    ) as ten_hang,
    coalesce(
      (array_agg(nullif(c.dvt, '') order by c.id desc) filter (where nullif(c.dvt, '') is not null))[1],
      '-'
    ) as dvt,
    coalesce(
      (array_agg(nullif(c.ma_vach, '') order by c.id desc) filter (where nullif(c.ma_vach, '') is not null))[1],
      ''
    ) as ma_vach,
    sum(c.count_qty) as sl_thuc_te,
    count(*)::int as so_lan_dem,
    coalesce(string_agg(distinct c.user_name, ', ') filter (where c.user_name <> ''), '') as nguoi_dem,
    max(c.counted_at) as lan_dem_cuoi,
    bool_or(c.is_outside) as is_outside
  from kiemke.counts c
  where c.session_id = p_session_id
    and kiemke.norm(coalesce(c.location, '')) = kiemke.norm(coalesce(trim(p_location), ''))
  group by c.ma_hang
  order by ten_hang, ma_hang
$$;

revoke all on all functions in schema kiemke from public, anon, authenticated;
grant execute on all functions in schema kiemke to service_role;
