-- Báo cáo phiên bản 2, quy đổi đơn vị tính, đếm nhiều lần, tồn lúc chốt, hủy đợt đang mở.
-- Xem docs/CORE_LOGIC.md (mục 5 và 8). Chỉ THÊM cột / thay hàm; không đụng dữ liệu hiện có, không đụng trigger khóa đợt đã chốt.

-- ---------------------------------------------------------------------------
-- Cột mới
-- ---------------------------------------------------------------------------
-- Truy vết quy đổi đơn vị: count_qty luôn là đơn vị CƠ SỞ; entered_* là số người đếm đã gõ (vd 3 thùng, ratio 24 => count_qty 72)
alter table kiemke.counts
  add column if not exists entered_qty numeric,
  add column if not exists entered_dvt text,
  add column if not exists ratio       numeric;

-- Tồn kho tại thời điểm chốt (tùy chọn, do admin nạp file lúc chốt). Tồn lúc mở đợt (stock.qty) KHÔNG đổi.
alter table kiemke.stock    add column if not exists close_qty numeric;
alter table kiemke.sessions add column if not exists close_stock_taken_at timestamptz;

-- ---------------------------------------------------------------------------
-- add_count: thêm thông tin quy đổi đơn vị (tùy chọn)
-- ---------------------------------------------------------------------------
drop function if exists kiemke.add_count(uuid, text, text, text, text, numeric, text, text, text, boolean);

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
  p_ratio       numeric default null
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

  -- Quy đổi đơn vị: phải đủ cả số nhập + tỉ lệ, và count_qty phải đúng bằng số nhập x tỉ lệ
  if p_entered_qty is not null or p_ratio is not null then
    if p_entered_qty is null or p_ratio is null or p_ratio <= 0 then
      raise exception 'Thông tin quy đổi đơn vị không hợp lệ' using errcode = '22023';
    end if;
    if abs(p_count_qty - p_entered_qty * p_ratio) > 0.0001 then
      raise exception 'Số lượng không khớp với số nhập x tỉ lệ quy đổi' using errcode = '22023';
    end if;
  end if;

  if not coalesce(p_is_outside, false) then
    v_sys := coalesce(
      (select k.qty from kiemke.stock k where k.session_id = v_session and k.ma_hang = trim(p_ma_hang)),
      0
    );
  end if;

  insert into kiemke.counts (
    session_id, store_id, client_id, location, ma_hang, ten, sys_qty, count_qty, ma_vach, dvt, user_name, is_outside,
    entered_qty, entered_dvt, ratio
  ) values (
    v_session, v_store, p_client_id, coalesce(trim(p_location), ''), trim(p_ma_hang), coalesce(trim(p_ten), ''),
    v_sys, p_count_qty, coalesce(trim(p_ma_vach), ''), coalesce(nullif(trim(p_dvt), ''), '-'),
    coalesce(nullif(trim(p_user), ''), 'Không rõ'), coalesce(p_is_outside, false),
    p_entered_qty, nullif(trim(coalesce(p_entered_dvt, '')), ''), p_ratio
  )
  on conflict (client_id) do nothing
  returning id into v_id;

  return v_id;
end
$$;

-- ---------------------------------------------------------------------------
-- counted: thêm số lượt đã đếm (để cảnh báo đếm trùng)
-- ---------------------------------------------------------------------------
drop function if exists kiemke.counted(bigint, text);

create or replace function kiemke.counted(p_session_id bigint, p_code text)
returns table (total numeric, counted_by text, n bigint)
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
    coalesce(string_agg(distinct user_name, ', ') filter (where user_name <> ''), '') as counted_by,
    count(*) as n
  from hit
$$;

-- ---------------------------------------------------------------------------
-- sessions_for_store: thêm close_stock_taken_at
-- ---------------------------------------------------------------------------
drop function if exists kiemke.sessions_for_store(text);

create or replace function kiemke.sessions_for_store(p_store text)
returns table (
  id bigint, name text, status text, stock_taken_at timestamptz, opened_at timestamptz, opened_by text,
  closed_at timestamptz, closed_by text, is_legacy boolean,
  stock_items bigint, counted_items bigint, counted_qty numeric, count_rows bigint,
  close_stock_taken_at timestamptz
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
    (select count(*) from kiemke.counts c where c.session_id = s.id),
    s.close_stock_taken_at
  from kiemke.sessions s
  join kiemke.stores st on st.id = s.store_id
  where lower(st.name) = lower(trim(p_store))
  order by s.opened_at desc, s.id desc
$$;

-- ---------------------------------------------------------------------------
-- Báo cáo v2
--   trang_thai: Khớp | Dư hàng | Thiếu hàng | Chưa kiểm | Ngoài danh mục
--   Chưa kiểm: có trong tồn kho của đợt nhưng chưa có lượt đếm nào => sl_thuc_te và chenh_lech để NULL (không tính chênh lệch)
--   Gom theo (ma_hang, is_outside): hàng ngoài danh mục trùng mã với mã trong tồn kho vẫn nằm dòng riêng
--   Giữ cả mã có tồn <= 0 (ghi chú "Tồn âm" / "Tồn 0")
--   can_dem_lai: chênh lệch tuyệt đối >= p_abs hoặc >= p_pct x tồn (tồn > 0); chỉ hàng trong danh mục đã kiểm
-- ---------------------------------------------------------------------------
drop function if exists kiemke.report(bigint);

create or replace function kiemke.report(p_session_id bigint, p_abs numeric default 10, p_pct numeric default 0.2)
returns table (
  ma_hang text, ten_hang text, dvt text,
  sl_he_thong numeric, sl_thuc_te numeric, chenh_lech numeric, trang_thai text,
  da_kiem boolean, ngoai_danh_muc boolean, so_lan_dem integer, so_nguoi_dem integer, ghi_chu text,
  ton_luc_chot numeric, chenh_lech_so_voi_chot numeric, can_dem_lai boolean
)
language sql
stable
set search_path = ''
as $$
  with stk as (
    select k.ma_hang, k.qty, k.ten, k.dvt, k.close_qty
    from kiemke.stock k where k.session_id = p_session_id
  ),
  sess as (
    select (s.close_stock_taken_at is not null) as has_close from kiemke.sessions s where s.id = p_session_id
  ),
  chk as (
    select c.ma_hang, c.is_outside,
           sum(c.count_qty) as qty,
           count(*)::int as n,
           count(distinct lower(c.user_name))::int as users,
           max(c.sys_qty) as sys_snap,
           (array_agg(nullif(c.ten, '') order by c.id desc) filter (where nullif(c.ten, '') is not null))[1] as ten,
           (array_agg(nullif(c.dvt, '') order by c.id desc) filter (where nullif(c.dvt, '') is not null))[1] as dvt
    from kiemke.counts c where c.session_id = p_session_id
    group by c.ma_hang, c.is_outside
  ),
  inside_ as (
    select
      coalesce(t.ma_hang, c.ma_hang) as ma_hang,
      coalesce(nullif(t.ten, ''), c.ten, '(không rõ tên)') as ten_hang,
      coalesce(nullif(t.dvt, ''), c.dvt, '-') as dvt,
      coalesce(t.qty, c.sys_snap, 0) as sys_q,
      c.qty as actual_q,
      (c.ma_hang is not null) as counted,
      false as outside,
      coalesce(c.n, 0) as n,
      coalesce(c.users, 0) as users,
      (t.ma_hang is null) as not_in_stock,
      t.close_qty as close_q
    from stk t
    full join (select * from chk where not is_outside) c on c.ma_hang = t.ma_hang
  ),
  outside_ as (
    select
      c.ma_hang as ma_hang,
      coalesce(c.ten, '(không rõ tên)') as ten_hang,
      coalesce(c.dvt, '-') as dvt,
      0::numeric as sys_q,
      c.qty as actual_q,
      true as counted,
      true as outside,
      c.n as n,
      c.users as users,
      false as not_in_stock,
      null::numeric as close_q
    from chk c where c.is_outside
  ),
  rows_ as (
    select * from inside_
    union all
    select * from outside_
  )
  select
    r.ma_hang, r.ten_hang, r.dvt,
    r.sys_q as sl_he_thong,
    case when r.counted then r.actual_q end as sl_thuc_te,
    case when r.counted then r.actual_q - r.sys_q end as chenh_lech,
    case
      when r.outside then 'Ngoài danh mục'
      when not r.counted then 'Chưa kiểm'
      when r.actual_q - r.sys_q > 0.001 then 'Dư hàng'
      when r.actual_q - r.sys_q < -0.001 then 'Thiếu hàng'
      else 'Khớp'
    end as trang_thai,
    r.counted as da_kiem,
    r.outside as ngoai_danh_muc,
    r.n as so_lan_dem,
    r.users as so_nguoi_dem,
    nullif(concat_ws('; ',
      case
        when not r.outside and not r.not_in_stock and r.sys_q < -0.001 then 'Tồn âm'
        when not r.outside and not r.not_in_stock and abs(r.sys_q) <= 0.001 then 'Tồn 0'
      end,
      case when not r.outside and r.not_in_stock then 'Không có trong tồn kho' end,
      case when r.n > 1 then 'Đếm nhiều lần (' || r.n || ' lượt, ' || r.users || ' người)' end
    ), '') as ghi_chu,
    case when (select has_close from sess) and not r.outside then coalesce(r.close_q, 0) end as ton_luc_chot,
    case when (select has_close from sess) and not r.outside and r.counted then r.actual_q - coalesce(r.close_q, 0) end
      as chenh_lech_so_voi_chot,
    (r.counted and not r.outside and (
       abs(r.actual_q - r.sys_q) >= p_abs
       or (r.sys_q > 0.001 and abs(r.actual_q - r.sys_q) >= p_pct * r.sys_q)
    )) as can_dem_lai
  from rows_ r
  order by (not r.counted), (r.actual_q - r.sys_q), r.ma_hang, r.outside
$$;

-- ---------------------------------------------------------------------------
-- Nạp tồn kho tại thời điểm chốt (đợt đang mở). Không đổi stock.qty (tồn lúc mở đợt).
-- Mã đã có trong đợt mà không có trong file => close_qty = 0. Mã mới (chưa có trong đợt) được thêm với qty = 0.
-- p_reset = true ở lô đầu tiên để xóa close_qty cũ.
-- ---------------------------------------------------------------------------
create or replace function kiemke.import_close_stock(p_session_id bigint, p_rows jsonb, p_reset boolean default false)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_n bigint;
  v_now timestamptz := now();
begin
  select s.status into v_status from kiemke.sessions s where s.id = p_session_id;
  if v_status is distinct from 'open' then
    raise exception 'Chỉ nạp tồn lúc chốt cho đợt đang mở' using errcode = '55000';
  end if;

  if p_reset then
    update kiemke.stock set close_qty = 0 where session_id = p_session_id;
  end if;

  with r as (
    select btrim(x.ma_hang) as ma_hang,
           max(btrim(coalesce(x.ten, ''))) as ten,
           max(btrim(coalesce(x.dvt, ''))) as dvt,
           sum(coalesce(x.qty, 0)) as qty
    from jsonb_to_recordset(p_rows) as x(ma_hang text, ten text, dvt text, qty numeric)
    where nullif(btrim(coalesce(x.ma_hang, '')), '') is not null
    group by btrim(x.ma_hang)
  )
  insert into kiemke.products (ma_hang, ma_vach, ten, dvt, synced_at)
  select r.ma_hang, '', r.ten, coalesce(nullif(r.dvt, ''), '-'), v_now
  from r
  on conflict (ma_hang) do nothing;

  with r as (
    select btrim(x.ma_hang) as ma_hang,
           max(btrim(coalesce(x.ten, ''))) as ten,
           max(btrim(coalesce(x.dvt, ''))) as dvt,
           sum(coalesce(x.qty, 0)) as qty
    from jsonb_to_recordset(p_rows) as x(ma_hang text, ten text, dvt text, qty numeric)
    where nullif(btrim(coalesce(x.ma_hang, '')), '') is not null
    group by btrim(x.ma_hang)
  ), ins as (
    insert into kiemke.stock (session_id, ma_hang, qty, ten, dvt, ma_vach, close_qty, synced_at)
    select p_session_id, r.ma_hang, 0,
           coalesce(nullif(p.ten, ''), r.ten, ''),
           coalesce(nullif(r.dvt, ''), nullif(p.dvt, ''), '-'),
           coalesce(p.ma_vach, ''),
           r.qty, v_now
    from r
    join kiemke.products p on p.ma_hang = r.ma_hang
    on conflict (session_id, ma_hang) do update set close_qty = excluded.close_qty
    returning 1
  )
  select count(*) into v_n from ins;

  update kiemke.sessions set close_stock_taken_at = v_now where id = p_session_id;
  return v_n;
end
$$;

-- ---------------------------------------------------------------------------
-- Tóm tắt trước khi chốt / hủy (để UI hiện cảnh báo)
-- ---------------------------------------------------------------------------
create or replace function kiemke.session_preflight(p_session_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with r as (select * from kiemke.report(p_session_id))
  select jsonb_build_object(
    'stockItems',       (select count(*) from kiemke.stock k where k.session_id = p_session_id),
    'stockPositive',    (select count(*) from kiemke.stock k where k.session_id = p_session_id and k.qty > 0.001),
    'countRows',        (select count(*) from kiemke.counts c where c.session_id = p_session_id),
    'countedItems',     (select count(*) from r where r.da_kiem and not r.ngoai_danh_muc),
    'uncounted',        (select count(*) from r where r.trang_thai = 'Chưa kiểm' and r.sl_he_thong > 0.001),
    'matchCount',       (select count(*) from r where r.trang_thai = 'Khớp'),
    'surplusCount',     (select count(*) from r where r.trang_thai = 'Dư hàng'),
    'shortageCount',    (select count(*) from r where r.trang_thai = 'Thiếu hàng'),
    'outsideCount',     (select count(*) from r where r.trang_thai = 'Ngoài danh mục'),
    'recountCount',     (select count(*) from r where r.can_dem_lai),
    'multiCount',       (select count(*) from r where r.so_lan_dem > 1),
    'hasCloseStock',    (select s.close_stock_taken_at is not null from kiemke.sessions s where s.id = p_session_id)
  )
$$;

-- ---------------------------------------------------------------------------
-- Hủy đợt đang mở (xóa luôn dòng đếm và tồn của đợt). Đợt đã chốt không hủy được (trigger chặn).
-- ---------------------------------------------------------------------------
create or replace function kiemke.cancel_session(p_store text, p_by text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
  v_counts bigint;
  v_stock bigint;
begin
  select s.id into v_id
  from kiemke.sessions s
  where s.status = 'open'
    and s.store_id = (select st.id from kiemke.stores st where lower(st.name) = lower(trim(p_store)))
  for update;

  if v_id is null then
    raise exception 'Kho này không có đợt kiểm kê đang mở để hủy' using errcode = '55000';
  end if;

  select count(*) into v_stock from kiemke.stock where session_id = v_id;
  with d as (delete from kiemke.counts where session_id = v_id returning 1)
  select count(*) into v_counts from d;
  delete from kiemke.sessions where id = v_id;

  return jsonb_build_object('sessionId', v_id, 'deletedCounts', v_counts, 'deletedStock', v_stock, 'by', nullif(trim(coalesce(p_by, '')), ''));
end
$$;

-- Quyền: chỉ service_role (như các migration trước)
revoke all on all functions in schema kiemke from public, anon, authenticated;
grant execute on all functions in schema kiemke to service_role;
