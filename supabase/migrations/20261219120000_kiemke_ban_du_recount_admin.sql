-- Bán mã dư hàng / thiếu tồn + admin sửa số kiểm lại (không đụng counts gốc).
-- Xem docs/CORE_LOGIC.md mục 4.4f / 4.8 / 4.9.

-- ---------------------------------------------------------------------------
-- 1) adjust_lines: thêm loại bán dư thiếu tồn
-- ---------------------------------------------------------------------------
alter table kiemke.adjust_lines drop constraint if exists adjust_lines_loai_check;
alter table kiemke.adjust_lines
  add constraint adjust_lines_loai_check
  check (loai in (
    'dieu_chinh',
    'can_tru_du',
    'can_tru_thieu',
    'sua_lich_su',
    'ban_du_thieu_ton'
  ));

-- ---------------------------------------------------------------------------
-- 2) Workspace chọn mã bán dư theo đợt (giống offset_workspace)
-- ---------------------------------------------------------------------------
create table if not exists kiemke.surplus_sale_workspace (
  session_id bigint primary key references kiemke.sessions (id) on delete cascade,
  payload    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

comment on table kiemke.surplus_sale_workspace is
  'Workspace bán mã dư hàng thiếu tồn theo đợt: danh sách mã đã chọn + SL bán + ghi chú.';

alter table kiemke.surplus_sale_workspace enable row level security;
revoke all on kiemke.surplus_sale_workspace from public, anon, authenticated;
grant all on kiemke.surplus_sale_workspace to service_role;

-- ---------------------------------------------------------------------------
-- 3) Override admin trên số kiểm lại (không sửa recount_counts / counts gốc)
-- ---------------------------------------------------------------------------
create table if not exists kiemke.recount_sku_overrides (
  id                bigint generated always as identity primary key,
  session_id        bigint not null references kiemke.sessions (id) on delete cascade,
  location          text not null default '',
  location_norm     text generated always as (kiemke.norm(coalesce(location, ''))) stored,
  ma_hang           text not null,
  -- null = giữ tổng SL kiểm lại gốc
  recount_qty       numeric,
  -- tồn thực tế tại thời điểm kiểm lại (admin nhập)
  actual_stock_qty  numeric,
  note              text not null,
  created_by        text not null default '',
  created_at        timestamptz not null default now(),
  updated_by        text not null default '',
  updated_at        timestamptz not null default now(),
  unique (session_id, location_norm, ma_hang)
);

create index if not exists recount_sku_overrides_session_idx
  on kiemke.recount_sku_overrides (session_id, location_norm);

comment on table kiemke.recount_sku_overrides is
  'Admin sửa SL kiểm lại + tồn thực tế lúc kiểm lại theo SKU/khu — không đụng recount_counts / counts.';

alter table kiemke.recount_sku_overrides enable row level security;
revoke all on kiemke.recount_sku_overrides from public, anon, authenticated;
grant all on kiemke.recount_sku_overrides to service_role;

-- ---------------------------------------------------------------------------
-- 4) So sánh khu: áp override nếu có
-- ---------------------------------------------------------------------------
drop function if exists kiemke.recount_zone_compare(bigint, text);

create or replace function kiemke.recount_zone_compare(p_session_id bigint, p_location text)
returns table (
  ma_hang text,
  ten_hang text,
  dvt text,
  is_outside boolean,
  original_qty numeric,
  recount_qty numeric,
  pct_diff numeric,
  mismatched boolean,
  actual_stock_qty numeric,
  has_admin_override boolean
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
  ov as (
    select o.ma_hang, o.recount_qty, o.actual_stock_qty
    from kiemke.recount_sku_overrides o, loc
    where o.session_id = p_session_id
      and o.location_norm = loc.location_norm
  ),
  merged as (
    select
      coalesce(o.ma_hang, r.ma_hang, v.ma_hang) as ma_hang,
      coalesce(nullif(r.ten_hang, ''), nullif(o.ten_hang, ''), '(không rõ tên)') as ten_hang,
      coalesce(nullif(r.dvt, ''), nullif(o.dvt, ''), '-') as dvt,
      coalesce(o.is_outside, r.is_outside, false) as is_outside,
      coalesce(o.original_qty, 0) as original_qty,
      coalesce(v.recount_qty, r.recount_qty, 0) as recount_qty,
      v.actual_stock_qty as actual_stock_qty,
      (v.ma_hang is not null) as has_admin_override
    from orig o
    full outer join rc r on r.ma_hang = o.ma_hang
    full outer join ov v on v.ma_hang = coalesce(o.ma_hang, r.ma_hang)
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
    abs(m.recount_qty - m.original_qty) > 0.001 as mismatched,
    m.actual_stock_qty,
    m.has_admin_override
  from merged m
  order by m.ten_hang, m.ma_hang
$$;

-- ---------------------------------------------------------------------------
-- 5) RPC upsert override (Phuong + PIN ở API)
-- ---------------------------------------------------------------------------
create or replace function kiemke.admin_upsert_recount_override(
  p_session_id bigint,
  p_location text,
  p_ma_hang text,
  p_recount_qty numeric,
  p_actual_stock_qty numeric,
  p_by text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ma text := btrim(coalesce(p_ma_hang, ''));
  v_loc text := coalesce(trim(p_location), '');
  v_note text := btrim(coalesce(p_note, ''));
  v_by text := coalesce(nullif(trim(p_by), ''), 'unknown');
  v_before jsonb;
  v_after jsonb;
  v_id bigint;
  v_status text;
begin
  if p_session_id is null or p_session_id <= 0 then
    raise exception 'Thiếu mã đợt' using errcode = '22023';
  end if;
  if v_ma = '' then
    raise exception 'Thiếu mã hàng' using errcode = '22023';
  end if;
  if char_length(v_note) < 5 then
    raise exception 'Ghi chú lý do tối thiểu 5 ký tự' using errcode = '22023';
  end if;
  if p_recount_qty is not null and (p_recount_qty <> p_recount_qty or p_recount_qty < 0) then
    raise exception 'SL kiểm lại không hợp lệ' using errcode = '22023';
  end if;
  if p_actual_stock_qty is not null and (p_actual_stock_qty <> p_actual_stock_qty or p_actual_stock_qty < 0) then
    raise exception 'Tồn thực tế không hợp lệ' using errcode = '22023';
  end if;
  if p_recount_qty is null and p_actual_stock_qty is null then
    raise exception 'Cần nhập SL kiểm lại hoặc tồn thực tế' using errcode = '22023';
  end if;

  select s.status into v_status from kiemke.sessions s where s.id = p_session_id;
  if v_status is null then
    raise exception 'Không tìm thấy đợt' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'id', o.id,
    'maHang', o.ma_hang,
    'location', o.location,
    'recountQty', o.recount_qty,
    'actualStockQty', o.actual_stock_qty,
    'note', o.note
  )
  into v_before
  from kiemke.recount_sku_overrides o
  where o.session_id = p_session_id
    and o.location_norm = kiemke.norm(v_loc)
    and o.ma_hang = v_ma;

  insert into kiemke.recount_sku_overrides (
    session_id, location, ma_hang, recount_qty, actual_stock_qty, note, created_by, updated_by, updated_at
  ) values (
    p_session_id, v_loc, v_ma, p_recount_qty, p_actual_stock_qty, v_note, v_by, v_by, now()
  )
  on conflict (session_id, location_norm, ma_hang) do update set
    recount_qty = excluded.recount_qty,
    actual_stock_qty = excluded.actual_stock_qty,
    note = excluded.note,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning id into v_id;

  select jsonb_build_object(
    'id', o.id,
    'maHang', o.ma_hang,
    'location', o.location,
    'recountQty', o.recount_qty,
    'actualStockQty', o.actual_stock_qty,
    'note', o.note,
    'sessionStatus', v_status
  )
  into v_after
  from kiemke.recount_sku_overrides o
  where o.id = v_id;

  insert into kiemke.audit_log (
    session_id, entity_type, entity_id, action, actor, actor_role, before_data, after_data, note
  ) values (
    p_session_id,
    'recount_override',
    v_id::text,
    case when v_before is null then 'create' else 'update' end,
    v_by,
    'admin',
    v_before,
    v_after,
    v_note
  );

  return v_after;
end
$$;

comment on function kiemke.admin_upsert_recount_override(bigint, text, text, numeric, numeric, text, text) is
  'Admin: ghi đè SL kiểm lại + tồn thực tế lúc kiểm lại (không sửa recount_counts).';

revoke all on function kiemke.admin_upsert_recount_override(bigint, text, text, numeric, numeric, text, text)
  from public, anon, authenticated;
grant execute on function kiemke.admin_upsert_recount_override(bigint, text, text, numeric, numeric, text, text)
  to service_role;

create or replace function kiemke.admin_delete_recount_override(
  p_session_id bigint,
  p_location text,
  p_ma_hang text,
  p_by text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ma text := btrim(coalesce(p_ma_hang, ''));
  v_loc text := coalesce(trim(p_location), '');
  v_note text := btrim(coalesce(p_note, ''));
  v_by text := coalesce(nullif(trim(p_by), ''), 'unknown');
  v_row kiemke.recount_sku_overrides%rowtype;
begin
  if p_session_id is null or p_session_id <= 0 then
    raise exception 'Thiếu mã đợt' using errcode = '22023';
  end if;
  if v_ma = '' then
    raise exception 'Thiếu mã hàng' using errcode = '22023';
  end if;
  if char_length(v_note) < 5 then
    raise exception 'Ghi chú lý do tối thiểu 5 ký tự' using errcode = '22023';
  end if;

  select * into v_row
  from kiemke.recount_sku_overrides o
  where o.session_id = p_session_id
    and o.location_norm = kiemke.norm(v_loc)
    and o.ma_hang = v_ma;

  if v_row.id is null then
    raise exception 'Không có bản ghi sửa admin để xóa' using errcode = '22023';
  end if;

  delete from kiemke.recount_sku_overrides where id = v_row.id;

  insert into kiemke.audit_log (
    session_id, entity_type, entity_id, action, actor, actor_role, before_data, note
  ) values (
    p_session_id,
    'recount_override',
    v_row.id::text,
    'delete',
    v_by,
    'admin',
    jsonb_build_object(
      'maHang', v_row.ma_hang,
      'location', v_row.location,
      'recountQty', v_row.recount_qty,
      'actualStockQty', v_row.actual_stock_qty,
      'note', v_row.note
    ),
    v_note
  );

  return jsonb_build_object('deleted', true, 'maHang', v_ma, 'location', v_loc);
end
$$;

revoke all on function kiemke.admin_delete_recount_override(bigint, text, text, text, text)
  from public, anon, authenticated;
grant execute on function kiemke.admin_delete_recount_override(bigint, text, text, text, text)
  to service_role;
