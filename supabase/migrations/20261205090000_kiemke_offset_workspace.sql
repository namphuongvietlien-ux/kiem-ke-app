-- Lưu tiến độ cấn trừ / nghi bán nhầm mã theo đợt (làm nhiều lần, không mất khi thoát).
-- Xem docs/CORE_LOGIC.md mục 8.7.

create table if not exists kiemke.offset_workspace (
  session_id bigint primary key references kiemke.sessions (id) on delete cascade,
  payload    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

comment on table kiemke.offset_workspace is
  'Workspace cấn trừ theo đợt: cặp chấp nhận/từ chối, ghi chú, ngưỡng điểm — Admin lưu để làm tiếp.';

alter table kiemke.offset_workspace enable row level security;
grant all on kiemke.offset_workspace to service_role;
