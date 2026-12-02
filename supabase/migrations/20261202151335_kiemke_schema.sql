-- Kiểm kê kho: database riêng (schema `kiemke`) thay cho Google Sheets.
-- Chỉ thêm mới, không chạm vào bảng của schema `public`.
-- Truy cập: chỉ qua server (service_role). anon/authenticated KHÔNG có quyền.

create schema if not exists kiemke;

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------------
-- Hàm chuẩn hoá (immutable để dùng cho cột generated + index)
-- ---------------------------------------------------------------------------

-- Chỉ giữ a-z0-9 (giống logic chuẩn hoá mã ở client trước đây)
create or replace function kiemke.norm(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]', '', 'g')
$$;

-- Bỏ dấu tiếng Việt + chữ thường để tìm tên không cần gõ dấu
create or replace function kiemke.fold(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, '')))
$$;

-- ---------------------------------------------------------------------------
-- Bảng
-- ---------------------------------------------------------------------------

create table if not exists kiemke.stores (
  id   smallint generated always as identity primary key,
  name text not null unique
);

insert into kiemke.stores (name) values
  ('Kho Địa điểm kinh doanh Q7'),
  ('Kho Địa điểm kinh doanh 01'),
  ('Kho Địa điểm kinh doanh 02'),
  ('Kho Địa điểm kinh doanh 03'),
  ('Kho Địa điểm kinh doanh 04'),
  ('Kho Địa điểm kinh doanh 05'),
  ('Kho Địa điểm kinh doanh 06'),
  ('Kho Tổng công ty')
on conflict (name) do nothing;

-- Danh mục hàng (sheet `danhmuc`)
create table if not exists kiemke.products (
  ma_hang      text primary key,
  ma_vach      text not null default '',
  ten          text not null default '',
  dvt          text not null default '-',
  ma_hang_norm text generated always as (kiemke.norm(ma_hang)) stored,
  ma_vach_norm text generated always as (kiemke.norm(ma_vach)) stored,
  ten_fold     text generated always as (kiemke.fold(ten)) stored,
  synced_at    timestamptz not null default now()
);

create index if not exists products_ma_hang_norm_idx on kiemke.products (ma_hang_norm);
create index if not exists products_ma_vach_norm_idx on kiemke.products (ma_vach_norm);
create index if not exists products_ma_hang_trgm_idx on kiemke.products using gin (ma_hang_norm extensions.gin_trgm_ops);
create index if not exists products_ma_vach_trgm_idx on kiemke.products using gin (ma_vach_norm extensions.gin_trgm_ops);
create index if not exists products_ten_trgm_idx     on kiemke.products using gin (ten_fold extensions.gin_trgm_ops);
create index if not exists products_synced_at_idx    on kiemke.products (synced_at);

-- Tồn hệ thống theo kho (sheet `TỔNG HỢP TỒN KHO`), đã cộng gộp theo (kho, mã)
create table if not exists kiemke.stock (
  store_id  smallint not null references kiemke.stores (id) on delete cascade,
  ma_hang   text not null,
  qty       numeric not null default 0,
  synced_at timestamptz not null default now(),
  primary key (store_id, ma_hang)
);

create index if not exists stock_synced_at_idx on kiemke.stock (synced_at);

-- Kết quả kiểm kê (thay sheet `kiemke` và các sheet `ngoaidanhmuc*`)
create table if not exists kiemke.counts (
  id           bigint generated always as identity primary key,
  client_id    uuid unique,           -- chống ghi trùng khi app tự gửi lại
  legacy_key   text unique,           -- dòng cũ import từ Google Sheets (để import lặp lại không bị trùng)
  counted_at   timestamptz not null default now(),
  store_id     smallint not null references kiemke.stores (id),
  location     text not null default '',
  ma_hang      text not null,
  ma_hang_norm text generated always as (kiemke.norm(ma_hang)) stored,
  ten          text not null default '',
  sys_qty      numeric not null default 0,
  count_qty    numeric not null,
  diff         numeric generated always as (count_qty - sys_qty) stored,
  ma_vach      text not null default '',
  ma_vach_norm text generated always as (kiemke.norm(ma_vach)) stored,
  dvt          text not null default '-',
  user_name    text not null default 'Không rõ',
  is_outside   boolean not null default false
);

create index if not exists counts_store_ma_hang_idx on kiemke.counts (store_id, ma_hang);
create index if not exists counts_store_norm_idx    on kiemke.counts (store_id, ma_hang_norm);
create index if not exists counts_store_vach_idx    on kiemke.counts (store_id, ma_vach_norm) where ma_vach_norm <> '';
create index if not exists counts_store_user_idx    on kiemke.counts (store_id, (lower(user_name)), counted_at desc);
create index if not exists counts_user_idx          on kiemke.counts ((lower(user_name)), counted_at desc);
create index if not exists counts_store_time_idx    on kiemke.counts (store_id, counted_at desc);

-- ---------------------------------------------------------------------------
-- Hàm nghiệp vụ (security invoker, chỉ service_role gọi được)
-- ---------------------------------------------------------------------------

-- Tìm sản phẩm khi gõ: theo mã hàng, mã vạch (chứa / đuôi) hoặc tên (không cần dấu)
create or replace function kiemke.search_products(p_query text, p_limit int default 20)
returns table (ma_hang text, ma_vach text, ten text, dvt text)
language sql
stable
set search_path = ''
as $$
  with q as (
    select
      kiemke.norm(p_query) as code,
      replace(replace(replace(kiemke.fold(trim(p_query)), '\', '\\'), '%', '\%'), '_', '\_') as name
  )
  select p.ma_hang, p.ma_vach, p.ten, p.dvt
  from kiemke.products p, q
  where p.ten <> ''
    and length(trim(p_query)) >= 2
    and (
      (q.code <> '' and (p.ma_hang_norm like '%' || q.code || '%' or p.ma_vach_norm like '%' || q.code || '%'))
      or p.ten_fold like '%' || q.name || '%'
    )
  order by
    (p.ma_hang_norm = q.code or p.ma_vach_norm = q.code) desc,
    (p.ma_vach_norm like '%' || q.code) desc,
    p.ten
  limit greatest(1, least(coalesce(p_limit, 20), 50))
$$;

-- Quét mã: khớp chính xác mã hàng / mã vạch; nếu không có thì khớp đuôi mã vạch (>= 8 ký tự) và phải duy nhất
create or replace function kiemke.lookup_product(p_code text)
returns table (ma_hang text, ma_vach text, ten text, dvt text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_code text := kiemke.norm(p_code);
  v_count int;
begin
  if v_code = '' then
    return;
  end if;

  select count(*) into v_count
  from kiemke.products p
  where p.ma_hang_norm = v_code or p.ma_vach_norm = v_code;

  if v_count = 1 then
    return query
      select p.ma_hang, p.ma_vach, p.ten, p.dvt
      from kiemke.products p
      where p.ma_hang_norm = v_code or p.ma_vach_norm = v_code;
    return;
  elsif v_count > 1 then
    return;
  end if;

  if length(v_code) < 8 then
    return;
  end if;

  select count(*) into v_count
  from kiemke.products p
  where p.ma_vach_norm like '%' || v_code;

  if v_count = 1 then
    return query
      select p.ma_hang, p.ma_vach, p.ten, p.dvt
      from kiemke.products p
      where p.ma_vach_norm like '%' || v_code;
  end if;
end
$$;

-- Ghi một dòng kiểm kê. Tồn hệ thống do server tính, không tin số từ điện thoại.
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
  v_store smallint;
  v_sys   numeric := 0;
  v_id    bigint;
begin
  select s.id into v_store from kiemke.stores s where lower(s.name) = lower(trim(p_store));
  if v_store is null then
    raise exception 'Kho không hợp lệ: %', p_store using errcode = '22023';
  end if;
  if p_ma_hang is null or trim(p_ma_hang) = '' then
    raise exception 'Thiếu mã hàng' using errcode = '22023';
  end if;
  if p_count_qty is null then
    raise exception 'Thiếu số lượng' using errcode = '22023';
  end if;

  if not coalesce(p_is_outside, false) then
    v_sys := coalesce(
      (select st.qty from kiemke.stock st where st.store_id = v_store and st.ma_hang = trim(p_ma_hang)),
      0
    );
  end if;

  insert into kiemke.counts (
    client_id, store_id, location, ma_hang, ten, sys_qty, count_qty, ma_vach, dvt, user_name, is_outside
  ) values (
    p_client_id, v_store, coalesce(trim(p_location), ''), trim(p_ma_hang), coalesce(trim(p_ten), ''),
    v_sys, p_count_qty, coalesce(trim(p_ma_vach), ''), coalesce(nullif(trim(p_dvt), ''), '-'),
    coalesce(nullif(trim(p_user), ''), 'Không rõ'), coalesce(p_is_outside, false)
  )
  on conflict (client_id) do nothing
  returning id into v_id;

  return v_id;
end
$$;

-- Số đã kiểm của một mã trong kho + danh sách người kiểm
create or replace function kiemke.counted(p_store text, p_code text)
returns table (total numeric, counted_by text)
language sql
stable
set search_path = ''
as $$
  with s as (select id from kiemke.stores where lower(name) = lower(trim(p_store))),
  c as (select kiemke.norm(p_code) as code),
  hit as (
    select k.count_qty, k.user_name
    from kiemke.counts k, s, c
    where k.store_id = s.id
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

-- Tiến độ kiểm kê của một kho (thay cho việc đọc cả 2 sheet mỗi lần lưu)
create or replace function kiemke.progress(p_store text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with s as (select id from kiemke.stores where lower(name) = lower(trim(p_store))),
  stk as (
    select st.ma_hang, st.qty
    from kiemke.stock st join s on s.id = st.store_id
    where st.qty > 0.001
  ),
  chk as (
    select k.ma_hang, sum(k.count_qty) as qty
    from kiemke.counts k join s on s.id = k.store_id
    group by k.ma_hang
  ),
  joined as (
    select c.ma_hang, c.qty as actual, coalesce(t.qty, 0) as system, (t.ma_hang is not null) as in_stock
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

-- Báo cáo chênh lệch (thay cho /api/export đọc 3 sheet)
create or replace function kiemke.report(p_store text)
returns table (ma_hang text, ten_hang text, dvt text, sl_he_thong numeric, sl_thuc_te numeric, chenh_lech numeric, trang_thai text)
language sql
stable
set search_path = ''
as $$
  with s as (select id from kiemke.stores where lower(name) = lower(trim(p_store))),
  stk as (
    select st.ma_hang, st.qty
    from kiemke.stock st join s on s.id = st.store_id
    where st.qty > 0.001
  ),
  chk as (
    select k.ma_hang,
           sum(k.count_qty) as qty,
           (array_agg(nullif(k.ten, '') order by k.id desc) filter (where nullif(k.ten, '') is not null))[1] as ten,
           (array_agg(nullif(k.dvt, '') order by k.id desc) filter (where nullif(k.dvt, '') is not null))[1] as dvt
    from kiemke.counts k join s on s.id = k.store_id
    group by k.ma_hang
  ),
  allcodes as (
    select ma_hang from stk
    union
    select ma_hang from chk
  ),
  rows_ as (
    select
      a.ma_hang,
      coalesce(nullif(p.ten, ''), c.ten, 'Sản phẩm ngoài danh mục') as ten_hang,
      coalesce(nullif(p.dvt, ''), c.dvt, '-') as dvt,
      coalesce(t.qty, 0) as sl_he_thong,
      coalesce(c.qty, 0) as sl_thuc_te
    from allcodes a
    left join stk t on t.ma_hang = a.ma_hang
    left join chk c on c.ma_hang = a.ma_hang
    left join kiemke.products p on p.ma_hang = a.ma_hang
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

-- Dọn dữ liệu cũ sau mỗi lần đồng bộ từ Google Sheets (giữ nguyên dòng mới đồng bộ)
create or replace function kiemke.prune_products(p_before timestamptz)
returns bigint
language sql
set search_path = ''
as $$
  with d as (delete from kiemke.products where synced_at < p_before returning 1)
  select count(*) from d
$$;

create or replace function kiemke.prune_stock(p_before timestamptz)
returns bigint
language sql
set search_path = ''
as $$
  with d as (delete from kiemke.stock where synced_at < p_before returning 1)
  select count(*) from d
$$;

-- ---------------------------------------------------------------------------
-- Phân quyền: khoá toàn bộ, chỉ service_role (server) được dùng
-- ---------------------------------------------------------------------------

alter table kiemke.stores   enable row level security;
alter table kiemke.products enable row level security;
alter table kiemke.stock    enable row level security;
alter table kiemke.counts   enable row level security;

revoke all on schema kiemke from public, anon, authenticated;
revoke all on all tables    in schema kiemke from public, anon, authenticated;
revoke all on all sequences in schema kiemke from public, anon, authenticated;
revoke all on all functions in schema kiemke from public, anon, authenticated;

grant usage on schema kiemke to service_role;
grant all on all tables    in schema kiemke to service_role;
grant all on all sequences in schema kiemke to service_role;
grant execute on all functions in schema kiemke to service_role;
