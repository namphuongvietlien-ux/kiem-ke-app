-- Kiểm lại khu vực (recount / spot-check): lưu riêng, không sửa counts gốc.
-- Xem docs/CORE_LOGIC.md mục 4.4f.

-- ---------------------------------------------------------------------------
-- Bảng kế hoạch mẫu + trạng thái khu kiểm lại + dòng đếm lần 2
-- ---------------------------------------------------------------------------
create table if not exists kiemke.recount_plans (
  session_id     bigint primary key references kiemke.sessions (id) on delete cascade,
  population_n   integer not null check (population_n >= 0),
  proposed_n     integer not null check (proposed_n >= 0),
  target_n       integer not null check (target_n >= 0),
  confidence     numeric not null default 0.90,
  margin_error   numeric not null default 0.15,
  formula_note   text not null default '',
  created_at     timestamptz not null default now(),
  created_by     text,
  updated_at     timestamptz not null default now(),
  updated_by     text
);

create table if not exists kiemke.recount_zones (
  id                   bigint generated always as identity primary key,
  session_id           bigint not null references kiemke.sessions (id) on delete cascade,
  location             text not null default '',
  location_norm        text not null,
  status               text not null check (status in ('planned', 'open', 'completed')),
  in_sample            boolean not null default false,
  started_at           timestamptz,
  started_by           text,
  completed_at         timestamptz,
  completed_by         text,
  original_item_count  integer,
  recount_item_count   integer,
  original_total_qty   numeric,
  recount_total_qty    numeric,
  zone_pct_diff        numeric,
  sku_mismatch_count   integer,
  unique (session_id, location_norm)
);

create index if not exists recount_zones_session_idx on kiemke.recount_zones (session_id);

create table if not exists kiemke.recount_counts (
  id           bigint generated always as identity primary key,
  session_id   bigint not null references kiemke.sessions (id) on delete cascade,
  store_id     smallint not null references kiemke.stores (id),
  client_id    uuid unique,
  counted_at   timestamptz not null default now(),
  location     text not null default '',
  ma_hang      text not null,
  ma_hang_norm text generated always as (kiemke.norm(ma_hang)) stored,
  ten          text not null default '',
  count_qty    numeric not null,
  ma_vach      text not null default '',
  dvt          text not null default '-',
  user_name    text not null default 'Không rõ',
  is_outside   boolean not null default false,
  entered_qty  numeric,
  entered_dvt  text,
  ratio        numeric
);

create index if not exists recount_counts_session_loc_idx
  on kiemke.recount_counts (session_id, (kiemke.norm(location)), ma_hang);
create index if not exists recount_counts_session_time_idx
  on kiemke.recount_counts (session_id, counted_at desc);

alter table kiemke.recount_plans enable row level security;
alter table kiemke.recount_zones enable row level security;
alter table kiemke.recount_counts enable row level security;

revoke all on kiemke.recount_plans from public, anon, authenticated;
revoke all on kiemke.recount_zones from public, anon, authenticated;
revoke all on kiemke.recount_counts from public, anon, authenticated;
grant all on kiemke.recount_plans to service_role;
grant all on kiemke.recount_zones to service_role;
grant all on kiemke.recount_counts to service_role;

-- Khóa ghi khi đợt đã chốt (cùng guard như counts/stock)
drop trigger if exists recount_counts_guard on kiemke.recount_counts;
create trigger recount_counts_guard
  before insert or update or delete on kiemke.recount_counts
  for each row execute function kiemke.guard_closed_session();

drop trigger if exists recount_zones_guard on kiemke.recount_zones;
create trigger recount_zones_guard
  before insert or update or delete on kiemke.recount_zones
  for each row execute function kiemke.guard_closed_session();

drop trigger if exists recount_plans_guard on kiemke.recount_plans;
create trigger recount_plans_guard
  before insert or update or delete on kiemke.recount_plans
  for each row execute function kiemke.guard_closed_session();

-- ---------------------------------------------------------------------------
-- Công thức đề xuất mẫu (mirror lib/recount-sample.ts)
-- ---------------------------------------------------------------------------
create or replace function kiemke.recount_suggest_n(p_population_n integer)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  n integer := greatest(0, coalesce(p_population_n, 0));
  z numeric := 1.645;
  p numeric := 0.5;
  e numeric := 0.15;
  n0 numeric;
  n_fpc numeric;
  raw integer;
  min_floor integer := 2;
  hard_cap integer := 15;
begin
  if n <= 0 then return 0; end if;
  if n = 1 then return 1; end if;
  n0 := (z * z * p * (1 - p)) / (e * e);
  n_fpc := n0 / (1 + (n0 - 1) / n);
  raw := ceil(n_fpc)::integer;
  return least(n, greatest(min_floor, least(hard_cap, raw)));
end
$$;

create or replace function kiemke.recount_formula_note(p_population_n integer, p_proposed integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select format(
    'Cochran + FPC: n₀=Z²p(1−p)/E², n=n₀/(1+(n₀−1)/N); Z=1.645 (~90%%), p=0.5, E=0.15; kẹp [2…15] và ≤ N. N=%s → đề xuất %s khu.',
    p_population_n, p_proposed
  );
$$;

-- ---------------------------------------------------------------------------
-- Snapshot so sánh lần 1 vs lần kiểm lại theo khu
-- ---------------------------------------------------------------------------
create or replace function kiemke.recount_zone_compare(p_session_id bigint, p_location text)
returns table (
  ma_hang text,
  ten_hang text,
  dvt text,
  is_outside boolean,
  original_qty numeric,
  recount_qty numeric,
  pct_diff numeric,
  mismatched boolean
)
language sql
stable
set search_path = ''
as $$
  with loc as (
    select kiemke.norm(coalesce(trim(p_location), '')) as location_norm
  ),
  orig as (
    select
      c.ma_hang,
      bool_or(c.is_outside) as is_outside,
      coalesce(
        (array_agg(nullif(c.ten, '') order by c.id desc) filter (where nullif(c.ten, '') is not null))[1],
        '(không rõ tên)'
      ) as ten_hang,
      coalesce(
        (array_agg(nullif(c.dvt, '') order by c.id desc) filter (where nullif(c.dvt, '') is not null))[1],
        '-'
      ) as dvt,
      sum(c.count_qty) as original_qty
    from kiemke.counts c, loc
    where c.session_id = p_session_id
      and kiemke.norm(coalesce(c.location, '')) = loc.location_norm
    group by c.ma_hang
  ),
  rc as (
    select
      r.ma_hang,
      bool_or(r.is_outside) as is_outside,
      coalesce(
        (array_agg(nullif(r.ten, '') order by r.id desc) filter (where nullif(r.ten, '') is not null))[1],
        '(không rõ tên)'
      ) as ten_hang,
      coalesce(
        (array_agg(nullif(r.dvt, '') order by r.id desc) filter (where nullif(r.dvt, '') is not null))[1],
        '-'
      ) as dvt,
      sum(r.count_qty) as recount_qty
    from kiemke.recount_counts r, loc
    where r.session_id = p_session_id
      and kiemke.norm(coalesce(r.location, '')) = loc.location_norm
    group by r.ma_hang
  ),
  merged as (
    select
      coalesce(o.ma_hang, r.ma_hang) as ma_hang,
      coalesce(nullif(r.ten_hang, ''), nullif(o.ten_hang, ''), '(không rõ tên)') as ten_hang,
      coalesce(nullif(r.dvt, ''), nullif(o.dvt, ''), '-') as dvt,
      coalesce(o.is_outside, r.is_outside, false) as is_outside,
      coalesce(o.original_qty, 0) as original_qty,
      coalesce(r.recount_qty, 0) as recount_qty
    from orig o
    full outer join rc r on r.ma_hang = o.ma_hang
  )
  select
    m.ma_hang,
    m.ten_hang,
    m.dvt,
    m.is_outside,
    m.original_qty,
    m.recount_qty,
    round(
      (abs(m.recount_qty - m.original_qty) / greatest(abs(m.original_qty), 0.001)) * 100,
      2
    ) as pct_diff,
    abs(m.recount_qty - m.original_qty) > 0.001 as mismatched
  from merged m
  order by m.ten_hang, m.ma_hang
$$;

-- ---------------------------------------------------------------------------
-- Bắt đầu kiểm lại một khu (nhân viên / Phuong — không cần PIN ở RPC)
-- ---------------------------------------------------------------------------
create or replace function kiemke.start_recount_zone(p_store text, p_location text, p_by text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_session bigint;
  v_loc text := coalesce(trim(p_location), '');
  v_norm text := kiemke.norm(v_loc);
  v_has_counts boolean;
  v_row kiemke.recount_zones%rowtype;
begin
  select s.id into v_session
  from kiemke.sessions s
  join kiemke.stores st on st.id = s.store_id
  where s.status = 'open' and lower(st.name) = lower(trim(p_store));

  if v_session is null then
    raise exception 'Kho chưa có đợt kiểm kê đang mở' using errcode = '55000';
  end if;

  select exists (
    select 1 from kiemke.counts c
    where c.session_id = v_session and kiemke.norm(coalesce(c.location, '')) = v_norm
  ) into v_has_counts;

  if not v_has_counts then
    raise exception 'Khu này chưa có lượt kiểm lần 1 — không thể kiểm lại' using errcode = '22023';
  end if;

  select * into v_row
  from kiemke.recount_zones rz
  where rz.session_id = v_session and rz.location_norm = v_norm;

  if v_row.id is not null and v_row.status = 'completed' then
    raise exception
      'Khu đã hoàn thành kiểm lại. Dùng «Kiểm lại từ đầu» (xóa số lần 2 của khu) nếu muốn đếm lại.'
      using errcode = '55000';
  end if;

  insert into kiemke.recount_zones as rz (
    session_id, location, location_norm, status, in_sample, started_at, started_by
  ) values (
    v_session, v_loc, v_norm, 'open', false, now(), nullif(trim(coalesce(p_by, '')), '')
  )
  on conflict (session_id, location_norm) do update
    set status = 'open',
        location = excluded.location,
        started_at = coalesce(rz.started_at, now()),
        started_by = coalesce(nullif(trim(coalesce(p_by, '')), ''), rz.started_by)
  returning * into v_row;

  -- INSERT mới: in_sample=false; ON CONFLICT không đụng in_sample → giữ cờ mẫu nếu đã có.

  return jsonb_build_object(
    'sessionId', v_session,
    'location', v_row.location,
    'locationLabel', case when v_row.location = '' then '(Không có vị trí)' else v_row.location end,
    'status', v_row.status,
    'inSample', v_row.in_sample,
    'startedAt', v_row.started_at,
    'startedBy', v_row.started_by
  );
end
$$;

-- Xóa dòng kiểm lại của khu rồi mở lại (khi hoàn thành rồi muốn đếm lại từ đầu)
create or replace function kiemke.reset_recount_zone(p_store text, p_location text, p_by text)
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

  delete from kiemke.recount_counts r
  where r.session_id = v_session and kiemke.norm(coalesce(r.location, '')) = v_norm;

  -- Đưa về planned (hoặc tạo mới) rồi mở lại — tránh start_recount_zone chặn status=completed
  insert into kiemke.recount_zones (session_id, location, location_norm, status, in_sample)
  values (v_session, v_loc, v_norm, 'planned', false)
  on conflict (session_id, location_norm) do update
    set status = 'planned',
        completed_at = null,
        completed_by = null,
        original_item_count = null,
        recount_item_count = null,
        original_total_qty = null,
        recount_total_qty = null,
        zone_pct_diff = null,
        sku_mismatch_count = null;

  return kiemke.start_recount_zone(p_store, p_location, p_by);
end
$$;

-- ---------------------------------------------------------------------------
-- Ghi một dòng kiểm lại (không đụng counts)
-- ---------------------------------------------------------------------------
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
  p_ratio numeric default null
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

  insert into kiemke.recount_counts (
    session_id, store_id, client_id, location, ma_hang, ten, count_qty,
    ma_vach, dvt, user_name, is_outside, entered_qty, entered_dvt, ratio
  ) values (
    v_session, v_store_id, p_client_id, v_loc, trim(p_ma_hang), coalesce(p_ten, ''),
    p_count_qty, coalesce(p_ma_vach, ''), coalesce(nullif(trim(p_dvt), ''), '-'),
    coalesce(nullif(trim(p_user), ''), 'Không rõ'), coalesce(p_is_outside, false),
    p_entered_qty, p_entered_dvt, p_ratio
  )
  returning id into v_id;

  return v_id;
end
$$;

-- ---------------------------------------------------------------------------
-- Hoàn thành khu vực kiểm lại + snapshot % chênh
-- ---------------------------------------------------------------------------
create or replace function kiemke.complete_recount_zone(p_store text, p_location text, p_by text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_session bigint;
  v_loc text := coalesce(trim(p_location), '');
  v_norm text := kiemke.norm(v_loc);
  v_status text;
  v_orig_items int;
  v_rc_items int;
  v_orig_qty numeric;
  v_rc_qty numeric;
  v_pct numeric;
  v_mismatch int;
  v_sku_json jsonb;
begin
  select s.id into v_session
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
    raise exception 'Khu không đang ở trạng thái kiểm lại' using errcode = '22023';
  end if;

  select
    count(*) filter (where abs(original_qty) > 0.001)::int,
    count(*) filter (where abs(recount_qty) > 0.001)::int,
    coalesce(sum(original_qty), 0),
    coalesce(sum(recount_qty), 0),
    count(*) filter (where mismatched)::int,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'maHang', ma_hang,
          'tenHang', ten_hang,
          'dvt', dvt,
          'isOutside', is_outside,
          'originalQty', original_qty,
          'recountQty', recount_qty,
          'pctDiff', pct_diff,
          'mismatched', mismatched
        )
        order by ten_hang, ma_hang
      ),
      '[]'::jsonb
    )
  into v_orig_items, v_rc_items, v_orig_qty, v_rc_qty, v_mismatch, v_sku_json
  from kiemke.recount_zone_compare(v_session, v_loc);

  v_pct := round(
    (abs(v_rc_qty - v_orig_qty) / greatest(abs(v_orig_qty), 0.001)) * 100,
    2
  );

  update kiemke.recount_zones
  set status = 'completed',
      completed_at = now(),
      completed_by = nullif(trim(coalesce(p_by, '')), ''),
      original_item_count = v_orig_items,
      recount_item_count = v_rc_items,
      original_total_qty = v_orig_qty,
      recount_total_qty = v_rc_qty,
      zone_pct_diff = v_pct,
      sku_mismatch_count = v_mismatch
  where session_id = v_session and location_norm = v_norm;

  return jsonb_build_object(
    'sessionId', v_session,
    'location', v_loc,
    'locationLabel', case when v_loc = '' then '(Không có vị trí)' else v_loc end,
    'status', 'completed',
    'originalItemCount', v_orig_items,
    'recountItemCount', v_rc_items,
    'originalTotalQty', v_orig_qty,
    'recountTotalQty', v_rc_qty,
    'zonePctDiff', v_pct,
    'skuMismatchCount', v_mismatch,
    'skus', v_sku_json
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Lưu / cập nhật kế hoạch mẫu (Phuong + PIN ở API)
-- p_locations: mảng vị trí được chọn; null/[] → chọn ngẫu nhiên target_n khu đã kiểm
-- ---------------------------------------------------------------------------
create or replace function kiemke.save_recount_plan(
  p_store text,
  p_target_n integer,
  p_by text,
  p_locations text[] default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_session bigint;
  v_pop int;
  v_proposed int;
  v_target int;
  v_note text;
  v_picked text[] := '{}';
  v_loc text;
  v_norm text;
  v_all text[];
begin
  select s.id into v_session
  from kiemke.sessions s
  join kiemke.stores st on st.id = s.store_id
  where s.status = 'open' and lower(st.name) = lower(trim(p_store));

  if v_session is null then
    raise exception 'Kho chưa có đợt kiểm kê đang mở' using errcode = '55000';
  end if;

  select count(distinct kiemke.norm(coalesce(c.location, '')))::int into v_pop
  from kiemke.counts c
  where c.session_id = v_session;

  v_proposed := kiemke.recount_suggest_n(v_pop);
  v_target := greatest(0, least(v_pop, coalesce(p_target_n, v_proposed)));
  v_note := kiemke.recount_formula_note(v_pop, v_proposed);

  -- Danh sách vị trí đã kiểm (giữ label gốc: lấy max theo location string)
  select coalesce(array_agg(x.location order by x.location), '{}') into v_all
  from (
    select distinct on (kiemke.norm(coalesce(c.location, '')))
      coalesce(c.location, '') as location
    from kiemke.counts c
    where c.session_id = v_session
    order by kiemke.norm(coalesce(c.location, '')), c.location
  ) x;

  if p_locations is not null and cardinality(p_locations) > 0 then
    v_picked := '{}';
    foreach v_loc in array p_locations loop
      v_norm := kiemke.norm(coalesce(trim(v_loc), ''));
      if exists (
        select 1 from unnest(v_all) a(loc)
        where kiemke.norm(a.loc) = v_norm
      ) then
        v_picked := array_append(v_picked, coalesce(trim(v_loc), ''));
      end if;
    end loop;
    v_target := cardinality(v_picked);
  else
    -- Random sample: shuffle bằng md5(session||location||random seed time)
    select coalesce(array_agg(y.location), '{}') into v_picked
    from (
      select z.location
      from unnest(v_all) as z(location)
      order by md5(v_session::text || '|' || z.location || '|' || clock_timestamp()::text)
      limit v_target
    ) y;
  end if;

  insert into kiemke.recount_plans (
    session_id, population_n, proposed_n, target_n, confidence, margin_error,
    formula_note, created_by, updated_by
  ) values (
    v_session, v_pop, v_proposed, v_target, 0.90, 0.15, v_note,
    nullif(trim(coalesce(p_by, '')), ''), nullif(trim(coalesce(p_by, '')), '')
  )
  on conflict (session_id) do update
    set population_n = excluded.population_n,
        proposed_n = excluded.proposed_n,
        target_n = excluded.target_n,
        formula_note = excluded.formula_note,
        updated_at = now(),
        updated_by = excluded.updated_by;

  -- Bỏ cờ in_sample cũ (giữ zone rows đang open/completed)
  update kiemke.recount_zones
  set in_sample = false
  where session_id = v_session;

  foreach v_loc in array v_picked loop
    v_norm := kiemke.norm(coalesce(trim(v_loc), ''));
    insert into kiemke.recount_zones (
      session_id, location, location_norm, status, in_sample
    ) values (
      v_session, coalesce(trim(v_loc), ''), v_norm, 'planned', true
    )
    on conflict (session_id, location_norm) do update
      set in_sample = true,
          location = excluded.location,
          status = case
            when kiemke.recount_zones.status in ('open', 'completed') then kiemke.recount_zones.status
            else 'planned'
          end;
  end loop;

  return jsonb_build_object(
    'sessionId', v_session,
    'populationN', v_pop,
    'proposedN', v_proposed,
    'targetN', v_target,
    'formulaNote', v_note,
    'pickedLocations', to_jsonb(v_picked)
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Trạng thái tổng hợp kiểm lại + ước lượng sai số
-- ---------------------------------------------------------------------------
create or replace function kiemke.recount_status(p_session_id bigint)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_pop int;
  v_proposed int;
  v_plan kiemke.recount_plans%rowtype;
  v_zones jsonb;
  v_sample_done int;
  v_sample_mismatch int;
  v_avg_pct numeric;
  v_est_prob numeric;
begin
  select count(distinct kiemke.norm(coalesce(c.location, '')))::int into v_pop
  from kiemke.counts c
  where c.session_id = p_session_id;

  v_proposed := kiemke.recount_suggest_n(v_pop);

  select * into v_plan from kiemke.recount_plans where session_id = p_session_id;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.location), '[]'::jsonb)
  into v_zones
  from (
    select
      rz.location,
      case when rz.location = '' then '(Không có vị trí)' else rz.location end as location_label,
      rz.status,
      rz.in_sample,
      rz.started_at,
      rz.started_by,
      rz.completed_at,
      rz.completed_by,
      rz.original_item_count,
      rz.recount_item_count,
      rz.original_total_qty,
      rz.recount_total_qty,
      rz.zone_pct_diff,
      rz.sku_mismatch_count,
      (
        select count(*)::int from kiemke.recount_counts rc
        where rc.session_id = p_session_id
          and kiemke.norm(coalesce(rc.location, '')) = rz.location_norm
      ) as recount_rows
    from kiemke.recount_zones rz
    where rz.session_id = p_session_id
  ) t;

  select
    count(*) filter (where rz.in_sample and rz.status = 'completed'),
    count(*) filter (
      where rz.in_sample and rz.status = 'completed'
        and (
          coalesce(rz.sku_mismatch_count, 0) > 0
          or coalesce(rz.zone_pct_diff, 0) > 5
        )
    ),
    avg(rz.zone_pct_diff) filter (where rz.in_sample and rz.status = 'completed')
  into v_sample_done, v_sample_mismatch, v_avg_pct
  from kiemke.recount_zones rz
  where rz.session_id = p_session_id;

  if v_sample_done > 0 then
    v_est_prob := round((v_sample_mismatch::numeric / v_sample_done) * 100, 2);
  else
    v_est_prob := null;
  end if;

  return jsonb_build_object(
    'populationN', v_pop,
    'proposedN', v_proposed,
    'formulaNote', coalesce(v_plan.formula_note, kiemke.recount_formula_note(v_pop, v_proposed)),
    'plan', case when v_plan.session_id is null then null else jsonb_build_object(
      'populationN', v_plan.population_n,
      'proposedN', v_plan.proposed_n,
      'targetN', v_plan.target_n,
      'confidence', v_plan.confidence,
      'marginError', v_plan.margin_error,
      'formulaNote', v_plan.formula_note,
      'createdAt', v_plan.created_at,
      'createdBy', v_plan.created_by,
      'updatedAt', v_plan.updated_at,
      'updatedBy', v_plan.updated_by
    ) end,
    'zones', v_zones,
    'estimate', jsonb_build_object(
      'sampleCompleted', coalesce(v_sample_done, 0),
      'sampleMismatched', coalesce(v_sample_mismatch, 0),
      'mismatchProbabilityPct', v_est_prob,
      'avgZonePctDiff', case when v_avg_pct is null then null else round(v_avg_pct, 2) end,
      'zoneMismatchThresholdPct', 5,
      'note', 'Xác suất/sai số ước lượng từ các khu trong mẫu đã hoàn thành: khu lệch nếu % chênh tổng SL > 5% hoặc có ≥1 mã lệch.'
    )
  );
end
$$;

revoke all on all functions in schema kiemke from public, anon, authenticated;
grant execute on all functions in schema kiemke to service_role;
