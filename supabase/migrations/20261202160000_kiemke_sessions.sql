-- Đợt kiểm kê theo chi nhánh: mỗi đợt có ảnh chụp tồn kho riêng (tại thời điểm đi kiểm).
-- Khi chốt, toàn bộ số liệu và tồn kho của đợt bị khoá ở mức database.
-- Bảng stock/counts còn trống tại thời điểm migration nên được tạo lại.

-- ---------------------------------------------------------------------------
-- Dọn mô hình cũ (tồn kho theo kho, bị ghi đè khi đồng bộ)
-- ---------------------------------------------------------------------------
drop function if exists kiemke.counted(text, text);
drop function if exists kiemke.progress(text);
drop function if exists kiemke.report(text);
drop function if exists kiemke.add_count(uuid, text, text, text, text, numeric, text, text, text, boolean);
drop function if exists kiemke.prune_stock(timestamptz);
drop table if exists kiemke.counts;
drop table if exists kiemke.stock;

-- ---------------------------------------------------------------------------
-- Đợt kiểm kê
-- ---------------------------------------------------------------------------
create table kiemke.sessions (
  id             bigint generated always as identity primary key,
  store_id       smallint not null references kiemke.stores (id),
  name           text not null,
  status         text not null default 'open' check (status in ('open', 'closed')),
  stock_taken_at timestamptz,                       -- thời điểm lấy tồn kho (ảnh chụp)
  opened_at      timestamptz not null default now(),
  opened_by      text,
  closed_at      timestamptz,
  closed_by      text,
  is_legacy      boolean not null default false,    -- dữ liệu cũ nhập từ Google Sheets
  note           text
);

-- Mỗi kho chỉ có tối đa 1 đợt đang mở; các kho khác nhau mở độc lập
create unique index sessions_one_open_per_store on kiemke.sessions (store_id) where status = 'open';
create index sessions_store_opened_idx on kiemke.sessions (store_id, opened_at desc);

-- Tồn kho theo đợt (ảnh chụp: gồm cả tên/ĐVT lúc đó để đổi danh mục sau này không làm đổi báo cáo đã chốt)
create table kiemke.stock (
  session_id bigint not null references kiemke.sessions (id) on delete cascade,
  ma_hang    text not null,
  qty        numeric not null default 0,
  ten        text not null default '',
  dvt        text not null default '-',
  ma_vach    text not null default '',
  synced_at  timestamptz not null default now(),
  primary key (session_id, ma_hang)
);

-- Kết quả kiểm kê theo đợt
create table kiemke.counts (
  id           bigint generated always as identity primary key,
  session_id   bigint not null references kiemke.sessions (id),
  store_id     smallint not null references kiemke.stores (id),
  client_id    uuid unique,
  legacy_key   text unique,
  counted_at   timestamptz not null default now(),
  location     text not null default '',
  ma_hang      text not null,
  ma_hang_norm text generated always as (kiemke.norm(ma_hang)) stored,
  ten          text not null default '',
  sys_qty      numeric not null default 0,         -- tồn lúc lưu, lấy từ ảnh chụp của đợt
  count_qty    numeric not null,
  diff         numeric generated always as (count_qty - sys_qty) stored,
  ma_vach      text not null default '',
  ma_vach_norm text generated always as (kiemke.norm(ma_vach)) stored,
  dvt          text not null default '-',
  user_name    text not null default 'Không rõ',
  is_outside   boolean not null default false
);

create index counts_session_ma_hang_idx on kiemke.counts (session_id, ma_hang);
create index counts_session_norm_idx    on kiemke.counts (session_id, ma_hang_norm);
create index counts_session_vach_idx    on kiemke.counts (session_id, ma_vach_norm) where ma_vach_norm <> '';
create index counts_session_user_idx    on kiemke.counts (session_id, (lower(user_name)), counted_at desc);
create index counts_session_time_idx    on kiemke.counts (session_id, counted_at desc);
create index counts_user_idx            on kiemke.counts ((lower(user_name)), counted_at desc);
create index counts_store_idx           on kiemke.counts (store_id);

-- ---------------------------------------------------------------------------
-- Khoá dữ liệu khi đã chốt (chạy ở database nên app/API nào cũng không vượt qua được)
-- ---------------------------------------------------------------------------
create or replace function kiemke.guard_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'closed' then
    raise exception 'Đợt kiểm kê đã chốt, không thể thay đổi hoặc xóa' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.store_id <> old.store_id then
    raise exception 'Không được đổi kho của đợt kiểm kê' using errcode = '55000';
  end if;
  return new;
end
$$;

create trigger sessions_guard
  before update or delete on kiemke.sessions
  for each row execute function kiemke.guard_session();

create or replace function kiemke.guard_closed_session()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select s.status into v_status
  from kiemke.sessions s
  where s.id = case when tg_op = 'INSERT' then new.session_id else old.session_id end;

  -- Đợt đang bị xóa (chỉ đợt đang mở mới xóa được) => cho phép xóa dây chuyền tồn kho
  if v_status is null and tg_op = 'DELETE' then
    return old;
  end if;

  -- Nhập dữ liệu cũ (hàm import_legacy bật cờ này) được phép ghi vào đợt đã đóng
  if tg_op = 'INSERT' and coalesce(current_setting('kiemke.importing', true), '') = 'on' then
    return new;
  end if;

  if v_status is distinct from 'open' then
    raise exception 'Đợt kiểm kê đã chốt, không thể thêm, sửa hoặc xóa số liệu' using errcode = '55000';
  end if;

  if tg_op = 'UPDATE' and new.session_id <> old.session_id then
    raise exception 'Không được chuyển dòng sang đợt khác' using errcode = '55000';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger counts_guard
  before insert or update or delete on kiemke.counts
  for each row execute function kiemke.guard_closed_session();

create trigger stock_guard
  before insert or update or delete on kiemke.stock
  for each row execute function kiemke.guard_closed_session();

-- ---------------------------------------------------------------------------
-- Hàm nghiệp vụ
-- ---------------------------------------------------------------------------

-- Mở đợt kiểm kê mới cho 1 kho (tồn kho nạp ngay sau đó bởi server)
create or replace function kiemke.open_session(p_store text, p_by text, p_name text default null, p_taken_at timestamptz default null)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_store smallint;
  v_id    bigint;
begin
  select s.id into v_store from kiemke.stores s where lower(s.name) = lower(trim(p_store));
  if v_store is null then
    raise exception 'Kho không hợp lệ: %', p_store using errcode = '22023';
  end if;
  if exists (select 1 from kiemke.sessions x where x.store_id = v_store and x.status = 'open') then
    raise exception 'Kho này đang có đợt kiểm kê chưa chốt' using errcode = '55000';
  end if;

  insert into kiemke.sessions (store_id, name, stock_taken_at, opened_by)
  values (
    v_store,
    coalesce(nullif(trim(p_name), ''), 'Kiểm kê ' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')),
    coalesce(p_taken_at, now()),
    nullif(trim(p_by), '')
  )
  returning id into v_id;
  return v_id;
end
$$;

-- Chốt số: từ đây đợt bị khoá vĩnh viễn
create or replace function kiemke.close_session(p_store text, p_by text)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  update kiemke.sessions s
     set status = 'closed', closed_at = now(), closed_by = nullif(trim(p_by), '')
   where s.status = 'open'
     and s.store_id = (select st.id from kiemke.stores st where lower(st.name) = lower(trim(p_store)))
  returning s.id into v_id;

  if v_id is null then
    raise exception 'Kho này không có đợt kiểm kê đang mở' using errcode = '55000';
  end if;
  return v_id;
end
$$;

-- Danh sách đợt của 1 kho kèm số liệu tổng hợp (mới nhất trước)
create or replace function kiemke.sessions_for_store(p_store text)
returns table (
  id bigint, name text, status text, stock_taken_at timestamptz, opened_at timestamptz, opened_by text,
  closed_at timestamptz, closed_by text, is_legacy boolean,
  stock_items bigint, counted_items bigint, counted_qty numeric, count_rows bigint
)
language sql
stable
set search_path = ''
as $$
  select
    s.id, s.name, s.status, s.stock_taken_at, s.opened_at, s.opened_by, s.closed_at, s.closed_by, s.is_legacy,
    (select count(*) from kiemke.stock k where k.session_id = s.id),
    (select count(distinct c.ma_hang) from kiemke.counts c where c.session_id = s.id),
    coalesce((select sum(c.count_qty) from kiemke.counts c where c.session_id = s.id), 0),
    (select count(*) from kiemke.counts c where c.session_id = s.id)
  from kiemke.sessions s
  join kiemke.stores st on st.id = s.store_id
  where lower(st.name) = lower(trim(p_store))
  order by s.opened_at desc, s.id desc
$$;

-- Ghi 1 dòng kiểm kê vào đợt ĐANG MỞ của kho. Tồn hệ thống lấy từ ảnh chụp của đợt đó.
-- Trả về null nếu client_id đã tồn tại (gửi lại lần 2 => không tạo dòng trùng).
create or replace function kiemke.add_count(
  p_client_id  uuid,
  p_store      text,
  p_location   text,
  p_ma_hang    text,
  p_ten        text,
  p_count_qty  numeric,
  p_ma_vach    text,
  p_dvt        text,
  p_user       text,
  p_is_outside boolean default false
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

  if not coalesce(p_is_outside, false) then
    v_sys := coalesce(
      (select k.qty from kiemke.stock k where k.session_id = v_session and k.ma_hang = trim(p_ma_hang)),
      0
    );
  end if;

  insert into kiemke.counts (
    session_id, store_id, client_id, location, ma_hang, ten, sys_qty, count_qty, ma_vach, dvt, user_name, is_outside
  ) values (
    v_session, v_store, p_client_id, coalesce(trim(p_location), ''), trim(p_ma_hang), coalesce(trim(p_ten), ''),
    v_sys, p_count_qty, coalesce(trim(p_ma_vach), ''), coalesce(nullif(trim(p_dvt), ''), '-'),
    coalesce(nullif(trim(p_user), ''), 'Không rõ'), coalesce(p_is_outside, false)
  )
  on conflict (client_id) do nothing
  returning id into v_id;

  return v_id;
end
$$;

-- Số đã kiểm của 1 mã trong đợt + danh sách người kiểm
create or replace function kiemke.counted(p_session_id bigint, p_code text)
returns table (total numeric, counted_by text)
language sql
stable
set search_path = ''
as $$
  with c as (select kiemke.norm(p_code) as code),
  hit as (
    select k.count_qty, k.user_name
    from kiemke.counts k, c
    where k.session_id = p_session_id
      and c.code <> ''
      and (
        k.ma_hang_norm = c.code
        or (k.ma_vach_norm <> '' and k.ma_vach_norm = c.code)
        or (k.ma_vach_norm <> '' and length(c.code) >= 8 and k.ma_vach_norm like '%' || c.code)
      )
  )
  select
    coalesce(round(sum(count_qty), 2), 0) as total,
    coalesce(string_agg(distinct user_name, ', ') filter (where user_name <> ''), '') as counted_by
  from hit
$$;

-- Tiến độ của 1 đợt (so với ảnh chụp tồn của chính đợt đó)
create or replace function kiemke.progress(p_session_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with stk as (
    select k.ma_hang, k.qty from kiemke.stock k where k.session_id = p_session_id and k.qty > 0.001
  ),
  chk as (
    select c.ma_hang, sum(c.count_qty) as qty, max(c.sys_qty) as sys_snap
    from kiemke.counts c where c.session_id = p_session_id group by c.ma_hang
  ),
  joined as (
    select c.ma_hang, c.qty as actual, coalesce(t.qty, c.sys_snap, 0) as system, (t.ma_hang is not null) as in_stock
    from chk c left join stk t on t.ma_hang = c.ma_hang
  )
  select jsonb_build_object(
    'totalItems',      (select count(*) from stk),
    'checkedItems',    (select count(*) from joined),
    'validChecked',    (select count(*) from joined where in_stock),
    'matchCount',      (select count(*) from joined where abs(actual - system) < 0.001),
    'diffCount',       (select count(*) from joined where abs(actual - system) >= 0.001),
    'totalSystemQty',  coalesce((select sum(qty) from stk), 0),
    'totalCheckedQty', coalesce((select sum(actual) from joined), 0)
  )
$$;

-- Báo cáo chênh lệch của 1 đợt: dùng tồn + tên + ĐVT đã chụp trong đợt
create or replace function kiemke.report(p_session_id bigint)
returns table (ma_hang text, ten_hang text, dvt text, sl_he_thong numeric, sl_thuc_te numeric, chenh_lech numeric, trang_thai text)
language sql
stable
set search_path = ''
as $$
  with stk as (
    select k.ma_hang, k.qty, k.ten, k.dvt
    from kiemke.stock k where k.session_id = p_session_id and k.qty > 0.001
  ),
  chk as (
    select c.ma_hang,
           sum(c.count_qty) as qty,
           max(c.sys_qty) as sys_snap,
           (array_agg(nullif(c.ten, '') order by c.id desc) filter (where nullif(c.ten, '') is not null))[1] as ten,
           (array_agg(nullif(c.dvt, '') order by c.id desc) filter (where nullif(c.dvt, '') is not null))[1] as dvt
    from kiemke.counts c where c.session_id = p_session_id group by c.ma_hang
  ),
  allcodes as (
    select ma_hang from stk union select ma_hang from chk
  ),
  rows_ as (
    select
      a.ma_hang,
      coalesce(nullif(t.ten, ''), c.ten, 'Sản phẩm ngoài danh mục') as ten_hang,
      coalesce(nullif(t.dvt, ''), c.dvt, '-') as dvt,
      coalesce(t.qty, c.sys_snap, 0) as sl_he_thong,
      coalesce(c.qty, 0) as sl_thuc_te
    from allcodes a
    left join stk t on t.ma_hang = a.ma_hang
    left join chk c on c.ma_hang = a.ma_hang
  )
  select
    ma_hang, ten_hang, dvt, sl_he_thong, sl_thuc_te,
    sl_thuc_te - sl_he_thong as chenh_lech,
    case
      when sl_thuc_te - sl_he_thong > 0.001 then 'Dư hàng'
      when sl_thuc_te - sl_he_thong < -0.001 then 'Thiếu hàng'
      else 'Khớp'
    end as trang_thai
  from rows_
  order by sl_thuc_te - sl_he_thong, ma_hang
$$;

-- Dọn dòng tồn kho không còn trong lần nạp mới nhất của đợt (chỉ đợt đang mở mới bị tác động)
create or replace function kiemke.prune_stock(p_session_id bigint, p_before timestamptz)
returns bigint
language sql
set search_path = ''
as $$
  with d as (delete from kiemke.stock where session_id = p_session_id and synced_at < p_before returning 1)
  select count(*) from d
$$;

-- Nhập dữ liệu cũ từ Google Sheets thành 1 đợt đã chốt cho từng kho (chạy 1 lần/kho, trong 1 giao dịch)
create or replace function kiemke.import_legacy(p_store_id smallint, p_rows jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if exists (select 1 from kiemke.sessions s where s.store_id = p_store_id and s.is_legacy) then
    return null;
  end if;

  insert into kiemke.sessions (store_id, name, status, opened_by, closed_at, closed_by, is_legacy, note)
  values (p_store_id, 'Dữ liệu cũ (Google Sheets)', 'closed', 'import', now(), 'import', true,
          'Nhập từ Google Sheets; không có ảnh chụp tồn kho, so sánh theo tồn ghi lúc lưu')
  returning id into v_id;

  perform set_config('kiemke.importing', 'on', true);

  insert into kiemke.counts (
    session_id, store_id, legacy_key, counted_at, location, ma_hang, ten, sys_qty, count_qty, ma_vach, dvt, user_name, is_outside
  )
  select v_id, p_store_id, r.legacy_key, coalesce(r.counted_at, now()), coalesce(r.location, ''), r.ma_hang,
         coalesce(r.ten, ''), coalesce(r.sys_qty, 0), r.count_qty, coalesce(r.ma_vach, ''),
         coalesce(nullif(r.dvt, ''), '-'), coalesce(nullif(r.user_name, ''), 'Không rõ'), coalesce(r.is_outside, false)
  from jsonb_to_recordset(p_rows) as r(
    legacy_key text, counted_at timestamptz, location text, ma_hang text, ten text,
    sys_qty numeric, count_qty numeric, ma_vach text, dvt text, user_name text, is_outside boolean
  )
  on conflict (legacy_key) do nothing;

  perform set_config('kiemke.importing', 'off', true);
  return v_id;
end
$$;

-- ---------------------------------------------------------------------------
-- Phân quyền: khoá toàn bộ, chỉ service_role (server) được dùng
-- ---------------------------------------------------------------------------
alter table kiemke.sessions enable row level security;
alter table kiemke.stock    enable row level security;
alter table kiemke.counts   enable row level security;

revoke all on all tables    in schema kiemke from public, anon, authenticated;
revoke all on all sequences in schema kiemke from public, anon, authenticated;
revoke all on all functions in schema kiemke from public, anon, authenticated;

grant all on all tables    in schema kiemke to service_role;
grant all on all sequences in schema kiemke to service_role;
grant execute on all functions in schema kiemke to service_role;
