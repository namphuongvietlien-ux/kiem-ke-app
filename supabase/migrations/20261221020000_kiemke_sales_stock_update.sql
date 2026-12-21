-- Cập nhật tồn sổ đợt đang mở từ sổ bán hàng (kiểm kê nhiều ngày, vẫn bán).
-- stock.qty = tồn mở đợt − SL bán đã áp. Không sửa counts / recount_counts.
-- Xem docs/CORE_LOGIC.md mục 4.9.

alter table kiemke.stock
  add column if not exists open_qty numeric,
  add column if not exists sales_applied_qty numeric not null default 0;

comment on column kiemke.stock.open_qty is
  'Tồn lúc mở đợt (ảnh chụp). Null = chưa từng áp bán, khi đó open_qty hiểu là qty hiện tại.';
comment on column kiemke.stock.sales_applied_qty is
  'SL bán ròng đã trừ khỏi tồn sổ đợt (đơn vị cơ sở).';

create table if not exists kiemke.sales_stock_runs (
  id            bigint generated always as identity primary key,
  session_id    bigint not null references kiemke.sessions (id) on delete cascade,
  from_date     date not null,
  through_date  date not null,
  file_name     text not null default '',
  applied_by    text not null default '',
  sku_changed   integer not null default 0,
  qty_sold      numeric not null default 0,
  note          text,
  created_at    timestamptz not null default now()
);

create index if not exists sales_stock_runs_session_created_idx
  on kiemke.sales_stock_runs (session_id, created_at desc);

alter table kiemke.sales_stock_runs enable row level security;
revoke all on kiemke.sales_stock_runs from public, anon, authenticated;
grant all on kiemke.sales_stock_runs to service_role;

-- Nạp lại tồn Excel: ảnh chụp mới là tồn mở; xóa SL bán đã áp của đợt đó.
create or replace function kiemke.import_stock(p_session_id bigint, p_rows jsonb, p_replace boolean default false)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_n bigint;
  v_now timestamptz := now();
begin
  if p_replace then
    delete from kiemke.stock where session_id = p_session_id;
    delete from kiemke.sales_stock_runs where session_id = p_session_id;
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
    insert into kiemke.stock (session_id, ma_hang, qty, ten, dvt, ma_vach, synced_at, open_qty, sales_applied_qty)
    select p_session_id, r.ma_hang, r.qty,
           coalesce(nullif(p.ten, ''), r.ten, ''),
           coalesce(nullif(r.dvt, ''), nullif(p.dvt, ''), '-'),
           coalesce(p.ma_vach, ''),
           v_now,
           r.qty,
           0
    from r
    join kiemke.products p on p.ma_hang = r.ma_hang
    on conflict (session_id, ma_hang) do update
      set qty = excluded.qty, ten = excluded.ten, dvt = excluded.dvt,
          ma_vach = excluded.ma_vach, synced_at = excluded.synced_at,
          open_qty = excluded.qty, sales_applied_qty = 0
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end
$$;

create or replace function kiemke.apply_session_sales(
  p_session_id bigint,
  p_rows jsonb,
  p_from date,
  p_through date,
  p_by text default 'admin',
  p_file text default '',
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_changed int := 0;
  v_sold numeric := 0;
  v_now timestamptz := now();
  v_run bigint;
begin
  if p_session_id is null or p_session_id <= 0 then
    raise exception 'Thiếu mã đợt' using errcode = '22023';
  end if;
  if p_from is null or p_through is null or p_through < p_from then
    raise exception 'Khoảng ngày bán hàng không hợp lệ' using errcode = '22023';
  end if;

  select s.status into v_status from kiemke.sessions s where s.id = p_session_id;
  if v_status is null then
    raise exception 'Không tìm thấy đợt' using errcode = '22023';
  end if;
  if v_status is distinct from 'open' then
    raise exception 'Chỉ cập nhật bán hàng khi đợt đang mở' using errcode = '55000';
  end if;

  -- Giữ ảnh chụp mở đợt trước khi trừ bán.
  update kiemke.stock
     set open_qty = qty
   where session_id = p_session_id
     and open_qty is null;

  with src as (
    select btrim(x.ma_hang) as ma_hang,
           sum(coalesce(x.qty_sold, 0)) as qty_sold
      from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as x(ma_hang text, qty_sold numeric)
     where nullif(btrim(coalesce(x.ma_hang, '')), '') is not null
     group by btrim(x.ma_hang)
  ), upd as (
    update kiemke.stock k
       set sales_applied_qty = s.qty_sold,
           qty = k.open_qty - s.qty_sold,
           synced_at = v_now
      from src s
     where k.session_id = p_session_id
       and k.ma_hang = s.ma_hang
       and (
         abs(coalesce(k.sales_applied_qty, 0) - s.qty_sold) > 0.0000001
         or abs(k.qty - (k.open_qty - s.qty_sold)) > 0.0000001
       )
    returning k.ma_hang, s.qty_sold
  )
  select count(*)::int, coalesce(sum(qty_sold), 0)
    into v_changed, v_sold
    from upd;

  insert into kiemke.sales_stock_runs (
    session_id, from_date, through_date, file_name, applied_by, sku_changed, qty_sold, note
  ) values (
    p_session_id, p_from, p_through, left(coalesce(p_file, ''), 180),
    coalesce(nullif(btrim(p_by), ''), 'admin'), v_changed, v_sold, nullif(btrim(coalesce(p_note, '')), '')
  )
  returning id into v_run;

  insert into kiemke.audit_log (
    session_id, entity_type, entity_id, action, actor, actor_role, before_data, after_data, note
  ) values (
    p_session_id,
    'stock',
    'sales_apply',
    'apply_sales',
    coalesce(nullif(btrim(p_by), ''), 'admin'),
    'admin',
    jsonb_build_object('fromDate', p_from, 'throughDate', p_through),
    jsonb_build_object('runId', v_run, 'skuChanged', v_changed, 'qtySold', v_sold, 'fileName', left(coalesce(p_file, ''), 180)),
    coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Áp sổ bán hàng vào tồn sổ đợt')
  );

  return jsonb_build_object(
    'runId', v_run,
    'skuChanged', v_changed,
    'qtySold', v_sold,
    'fromDate', p_from,
    'throughDate', p_through
  );
end
$$;

comment on function kiemke.apply_session_sales(bigint, jsonb, date, date, text, text, text) is
  'Áp SL bán ròng vào tồn sổ đợt mở: qty = open_qty − qty_sold. Không sửa counts.';

-- Sửa tồn 1 mã sau khi đã trừ bán: số mới là tồn sổ đang dùng; giữ SL bán đã áp.
create or replace function kiemke.correct_stock_qty(
  p_session_id bigint,
  p_ma_hang text,
  p_qty numeric,
  p_by text default 'admin',
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := btrim(coalesce(p_ma_hang, ''));
  v_norm text;
  v_note text := btrim(coalesce(p_note, ''));
  v_ma text;
  v_before numeric;
  v_ten text;
  v_dvt text;
  v_ma_vach text;
  v_status text;
  v_counts int := 0;
  v_sold numeric := 0;
  v_now timestamptz := now();
begin
  if p_session_id is null or p_session_id <= 0 then
    raise exception 'Thiếu mã đợt' using errcode = '22023';
  end if;
  if v_code = '' then
    raise exception 'Thiếu mã hàng' using errcode = '22023';
  end if;
  if p_qty is null or p_qty < 0 then
    raise exception 'Số tồn phải >= 0' using errcode = '22023';
  end if;
  if length(v_note) < 5 then
    raise exception 'Ghi chú lý do tối thiểu 5 ký tự (vd: sai ĐVT thùng→cái)' using errcode = '22023';
  end if;

  select s.status into v_status from kiemke.sessions s where s.id = p_session_id;
  if v_status is null then
    raise exception 'Không tìm thấy đợt' using errcode = '22023';
  end if;

  v_norm := kiemke.norm(v_code);

  select k.ma_hang, k.qty, k.ten, k.dvt, k.ma_vach, coalesce(k.sales_applied_qty, 0)
    into v_ma, v_before, v_ten, v_dvt, v_ma_vach, v_sold
  from kiemke.stock k
  where k.session_id = p_session_id
    and (k.ma_hang = v_code or kiemke.norm(k.ma_hang) = v_norm)
  order by case when k.ma_hang = v_code then 0 else 1 end
  limit 1;

  if v_ma is null then
    raise exception 'Mã % không có trong tồn đợt này', v_code using errcode = '22023';
  end if;

  if abs(coalesce(v_before, 0) - p_qty) < 0.0000001 then
    raise exception 'Số tồn mới trùng số hiện tại (%). Không cần sửa.', v_before using errcode = '22023';
  end if;

  if v_status <> 'open' then
    perform set_config('kiemke.correct_stock', 'on', true);
  end if;

  update kiemke.stock
  set qty = p_qty,
      open_qty = p_qty + v_sold,
      synced_at = v_now
  where session_id = p_session_id and ma_hang = v_ma;

  update kiemke.counts
  set sys_qty = p_qty
  where session_id = p_session_id
    and is_outside = false
    and (ma_hang = v_ma or ma_hang_norm = kiemke.norm(v_ma));
  get diagnostics v_counts = row_count;

  insert into kiemke.audit_log (
    session_id, entity_type, entity_id, action, actor, actor_role, before_data, after_data, note
  ) values (
    p_session_id,
    'stock',
    v_ma,
    'correct_stock',
    coalesce(nullif(btrim(p_by), ''), 'admin'),
    'admin',
    jsonb_build_object('maHang', v_ma, 'qty', v_before, 'ten', v_ten, 'dvt', v_dvt, 'sessionStatus', v_status),
    jsonb_build_object('maHang', v_ma, 'qty', p_qty, 'ten', v_ten, 'dvt', v_dvt, 'countsSysSynced', v_counts),
    v_note
  );

  return jsonb_build_object(
    'maHang', v_ma,
    'ten', coalesce(v_ten, ''),
    'dvt', coalesce(v_dvt, '-'),
    'maVach', coalesce(v_ma_vach, ''),
    'qtyBefore', v_before,
    'qtyAfter', p_qty,
    'countsSynced', v_counts,
    'sessionStatus', v_status
  );
end
$$;

create or replace function kiemke.undo_correct_stock(
  p_audit_id bigint,
  p_by text default 'admin',
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_audit kiemke.audit_log%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
  v_ma text;
  v_qty_before numeric;
  v_qty_after numeric;
  v_current numeric;
  v_status text;
  v_ten text;
  v_dvt text;
  v_counts int := 0;
  v_sold numeric := 0;
  v_now timestamptz := now();
  v_newer_id bigint;
  v_undone_id bigint;
begin
  if p_audit_id is null or p_audit_id <= 0 then
    raise exception 'Thiếu mã nhật ký' using errcode = '22023';
  end if;
  if length(v_note) < 5 then
    raise exception 'Ghi chú lý do hoàn tác tối thiểu 5 ký tự' using errcode = '22023';
  end if;

  select * into v_audit from kiemke.audit_log where id = p_audit_id;
  if not found then
    raise exception 'Không tìm thấy nhật ký #%', p_audit_id using errcode = '22023';
  end if;

  if v_audit.entity_type is distinct from 'stock' or v_audit.action is distinct from 'correct_stock' then
    raise exception 'Chỉ hoàn tác được nhật ký sửa tồn (correct_stock)' using errcode = '22023';
  end if;

  select u.id into v_undone_id
  from kiemke.audit_log u
  where u.session_id = v_audit.session_id
    and u.entity_type = 'stock'
    and u.action = 'undo_correct_stock'
    and (u.after_data->>'revertsAuditId') = p_audit_id::text
  limit 1;
  if v_undone_id is not null then
    raise exception 'Lần sửa #% đã được hoàn tác (nhật ký #%)', p_audit_id, v_undone_id using errcode = '22023';
  end if;

  v_ma := coalesce(v_audit.after_data->>'maHang', v_audit.before_data->>'maHang', v_audit.entity_id);
  v_qty_before := (v_audit.before_data->>'qty')::numeric;
  v_qty_after := (v_audit.after_data->>'qty')::numeric;
  if v_ma is null or v_ma = '' or v_qty_before is null then
    raise exception 'Nhật ký #% thiếu dữ liệu before/after để hoàn tác', p_audit_id using errcode = '22023';
  end if;

  select s.status into v_status from kiemke.sessions s where s.id = v_audit.session_id;
  if v_status is null then
    raise exception 'Không tìm thấy đợt' using errcode = '22023';
  end if;

  select n.id into v_newer_id
  from kiemke.audit_log n
  where n.session_id = v_audit.session_id
    and n.entity_type = 'stock'
    and n.entity_id = v_audit.entity_id
    and n.action in ('correct_stock', 'undo_correct_stock')
    and n.created_at > v_audit.created_at
  order by n.created_at desc
  limit 1;
  if v_newer_id is not null then
    raise exception
      'Không hoàn tác #% — đã có lần sửa/hoàn tác mới hơn (#%). Hãy hoàn tác lần mới nhất trước.',
      p_audit_id, v_newer_id
      using errcode = '22023';
  end if;

  select k.qty, k.ten, k.dvt, coalesce(k.sales_applied_qty, 0)
    into v_current, v_ten, v_dvt, v_sold
  from kiemke.stock k
  where k.session_id = v_audit.session_id and k.ma_hang = v_ma;
  if v_current is null then
    raise exception 'Mã % không còn trong tồn đợt', v_ma using errcode = '22023';
  end if;

  if v_qty_after is not null and abs(v_current - v_qty_after) > 0.0000001 then
    raise exception
      'Tồn hiện tại (%) khác số sau lần sửa (%) — không hoàn tác tự động. Sửa thủ công về % nếu cần.',
      v_current, v_qty_after, v_qty_before
      using errcode = '22023';
  end if;

  if abs(v_current - v_qty_before) < 0.0000001 then
    raise exception 'Tồn đã ở mức trước khi sửa (%). Không cần hoàn tác.', v_qty_before using errcode = '22023';
  end if;

  if v_status <> 'open' then
    perform set_config('kiemke.correct_stock', 'on', true);
  end if;

  update kiemke.stock
  set qty = v_qty_before,
      open_qty = v_qty_before + v_sold,
      synced_at = v_now
  where session_id = v_audit.session_id and ma_hang = v_ma;

  update kiemke.counts
  set sys_qty = v_qty_before
  where session_id = v_audit.session_id
    and is_outside = false
    and (ma_hang = v_ma or ma_hang_norm = kiemke.norm(v_ma));
  get diagnostics v_counts = row_count;

  insert into kiemke.audit_log (
    session_id, entity_type, entity_id, action, actor, actor_role, before_data, after_data, note
  ) values (
    v_audit.session_id,
    'stock',
    v_ma,
    'undo_correct_stock',
    coalesce(nullif(btrim(p_by), ''), 'admin'),
    'admin',
    jsonb_build_object(
      'maHang', v_ma,
      'qty', v_current,
      'ten', v_ten,
      'dvt', v_dvt,
      'sessionStatus', v_status,
      'revertsAuditId', p_audit_id
    ),
    jsonb_build_object(
      'maHang', v_ma,
      'qty', v_qty_before,
      'ten', v_ten,
      'dvt', v_dvt,
      'countsSysSynced', v_counts,
      'revertsAuditId', p_audit_id
    ),
    v_note
  );

  return jsonb_build_object(
    'maHang', v_ma,
    'ten', coalesce(v_ten, ''),
    'dvt', coalesce(v_dvt, '-'),
    'qtyBefore', v_current,
    'qtyAfter', v_qty_before,
    'countsSynced', v_counts,
    'sessionStatus', v_status,
    'revertsAuditId', p_audit_id
  );
end
$$;

revoke all on function kiemke.import_stock(bigint, jsonb, boolean) from public, anon, authenticated;
revoke all on function kiemke.apply_session_sales(bigint, jsonb, date, date, text, text, text) from public, anon, authenticated;
revoke all on function kiemke.correct_stock_qty(bigint, text, numeric, text, text) from public, anon, authenticated;
revoke all on function kiemke.undo_correct_stock(bigint, text, text) from public, anon, authenticated;
grant execute on function kiemke.import_stock(bigint, jsonb, boolean) to service_role;
grant execute on function kiemke.apply_session_sales(bigint, jsonb, date, date, text, text, text) to service_role;
grant execute on function kiemke.correct_stock_qty(bigint, text, numeric, text, text) to service_role;
grant execute on function kiemke.undo_correct_stock(bigint, text, text) to service_role;
