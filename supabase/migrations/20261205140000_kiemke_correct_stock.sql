-- Cửa admin: sửa tồn phần mềm (stock.qty) 1 mã trong đợt.
-- Mọi báo cáo (kiemke.report → xuất / phân tích / cấn trừ / MISA từ DB) đọc stock.qty.
-- Xem docs/CORE_LOGIC.md mục 4.7.

-- Cho phép UPDATE stock/counts khi RPC bật cờ (đợt đã chốt). Chỉ INSERT cũ dùng kiemke.importing.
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

  if v_status is null and tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'INSERT' and coalesce(current_setting('kiemke.importing', true), '') = 'on' then
    return new;
  end if;

  -- Ngoại lệ có kiểm soát: sửa tồn 1 mã (RPC correct_stock_qty)
  if tg_op = 'UPDATE' and coalesce(current_setting('kiemke.correct_stock', true), '') = 'on' then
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

create or replace function kiemke.lookup_session_stock(p_session_id bigint, p_ma_hang text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text := btrim(coalesce(p_ma_hang, ''));
  v_norm text;
  v_ma text;
  v_qty numeric;
  v_ten text;
  v_dvt text;
  v_ma_vach text;
  v_status text;
  v_count_qty numeric := 0;
  v_count_rows int := 0;
begin
  if p_session_id is null or p_session_id <= 0 then
    raise exception 'Thiếu mã đợt' using errcode = '22023';
  end if;
  if v_code = '' then
    raise exception 'Thiếu mã hàng' using errcode = '22023';
  end if;

  select s.status into v_status from kiemke.sessions s where s.id = p_session_id;
  if v_status is null then
    raise exception 'Không tìm thấy đợt' using errcode = '22023';
  end if;

  v_norm := kiemke.norm(v_code);

  select k.ma_hang, k.qty, k.ten, k.dvt, k.ma_vach
    into v_ma, v_qty, v_ten, v_dvt, v_ma_vach
  from kiemke.stock k
  where k.session_id = p_session_id
    and (k.ma_hang = v_code or kiemke.norm(k.ma_hang) = v_norm)
  order by case when k.ma_hang = v_code then 0 else 1 end
  limit 1;

  if v_ma is null then
    return null;
  end if;

  select coalesce(sum(c.count_qty), 0), count(*)::int
    into v_count_qty, v_count_rows
  from kiemke.counts c
  where c.session_id = p_session_id
    and c.is_outside = false
    and (c.ma_hang = v_ma or c.ma_hang_norm = kiemke.norm(v_ma));

  return jsonb_build_object(
    'maHang', v_ma,
    'ten', coalesce(v_ten, ''),
    'dvt', coalesce(v_dvt, '-'),
    'maVach', coalesce(v_ma_vach, ''),
    'qtyHeThong', v_qty,
    'slThucTe', case when v_count_rows > 0 then v_count_qty else null end,
    'chenhLech', case when v_count_rows > 0 then v_count_qty - v_qty else null end,
    'soLanDem', v_count_rows,
    'sessionStatus', v_status
  );
end
$$;

comment on function kiemke.lookup_session_stock(bigint, text) is
  'Tra tồn phần mềm 1 mã trong đợt (trước khi correct_stock_qty).';

revoke all on function kiemke.lookup_session_stock(bigint, text) from public, anon, authenticated;
grant execute on function kiemke.lookup_session_stock(bigint, text) to service_role;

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

  select k.ma_hang, k.qty, k.ten, k.dvt, k.ma_vach
    into v_ma, v_before, v_ten, v_dvt, v_ma_vach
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

  -- Đợt đã chốt: bật cờ local để vượt stock_guard / counts_guard (chỉ UPDATE)
  if v_status <> 'open' then
    perform set_config('kiemke.correct_stock', 'on', true);
  end if;

  update kiemke.stock
  set qty = p_qty, synced_at = v_now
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

comment on function kiemke.correct_stock_qty(bigint, text, numeric, text, text) is
  'Admin: sửa stock.qty 1 mã (+ sync counts.sys_qty). Nguồn tồn phần mềm cho mọi báo cáo.';

revoke all on function kiemke.correct_stock_qty(bigint, text, numeric, text, text) from public, anon, authenticated;
grant execute on function kiemke.correct_stock_qty(bigint, text, numeric, text, text) to service_role;
