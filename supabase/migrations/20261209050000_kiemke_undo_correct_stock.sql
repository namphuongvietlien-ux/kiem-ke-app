-- Hoàn tác (undo) một lần sửa tồn phần mềm đã ghi trong audit_log.
-- Khôi phục stock.qty (+ counts.sys_qty) về before_data của bản ghi correct_stock gốc.
-- Xem docs/CORE_LOGIC.md mục 4.7.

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

  -- Đã hoàn tác rồi?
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

  -- Có lần sửa/hoàn tác mới hơn cùng mã → không cho undo bản cũ (tránh nhảy tồn sai).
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

  select k.qty, k.ten, k.dvt into v_current, v_ten, v_dvt
  from kiemke.stock k
  where k.session_id = v_audit.session_id and k.ma_hang = v_ma;
  if v_current is null then
    raise exception 'Mã % không còn trong tồn đợt', v_ma using errcode = '22023';
  end if;

  -- An toàn: tồn hiện tại phải còn khớp số sau lần sửa (chưa bị đổi tay ngoài nhật ký).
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
  set qty = v_qty_before, synced_at = v_now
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

comment on function kiemke.undo_correct_stock(bigint, text, text) is
  'Admin: hoàn tác 1 lần correct_stock — khôi phục stock.qty về before_data và ghi audit undo_correct_stock.';

revoke all on function kiemke.undo_correct_stock(bigint, text, text) from public, anon, authenticated;
grant execute on function kiemke.undo_correct_stock(bigint, text, text) to service_role;
