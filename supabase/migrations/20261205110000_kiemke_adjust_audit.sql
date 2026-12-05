-- Luồng điều chỉnh chờ kế toán xác nhận + nhật ký sửa/xác nhận.
-- Xem docs/CORE_LOGIC.md mục 8.8.

create table if not exists kiemke.audit_log (
  id          bigint generated always as identity primary key,
  session_id  bigint not null references kiemke.sessions (id) on delete cascade,
  entity_type text not null,
  entity_id   text not null,
  action      text not null,
  actor       text not null default '',
  actor_role  text not null default 'admin',
  before_data jsonb,
  after_data  jsonb,
  note        text,
  created_at  timestamptz not null default now()
);

create index if not exists audit_log_session_created_idx
  on kiemke.audit_log (session_id, created_at desc);
create index if not exists audit_log_entity_idx
  on kiemke.audit_log (entity_type, entity_id);

comment on table kiemke.audit_log is
  'Dấu vết: ai sửa / xác nhận / từ chối trên counts, offset_workspace, adjust_lines.';

alter table kiemke.audit_log enable row level security;
grant all on kiemke.audit_log to service_role;

create table if not exists kiemke.adjust_lines (
  id               bigint generated always as identity primary key,
  session_id       bigint not null references kiemke.sessions (id) on delete cascade,
  ma_hang          text not null,
  ten              text not null default '',
  dvt              text not null default '-',
  ma_vach          text not null default '',
  qty_de_xuat      numeric not null,
  qty_he_thong     numeric not null default 0,
  ma_hang_lien_quan text,
  loai             text not null default 'dieu_chinh'
                   check (loai in ('dieu_chinh', 'can_tru_du', 'can_tru_thieu', 'sua_lich_su')),
  status           text not null default 'draft'
                   check (status in ('draft', 'cho_xac_nhan', 'da_xac_nhan', 'tu_choi', 'da_upload')),
  note             text,
  source           text not null default 'manual',
  created_by       text,
  created_at       timestamptz not null default now(),
  updated_by       text,
  updated_at       timestamptz not null default now(),
  confirmed_by     text,
  confirmed_at     timestamptz
);

create index if not exists adjust_lines_session_status_idx
  on kiemke.adjust_lines (session_id, status);
create index if not exists adjust_lines_session_ma_idx
  on kiemke.adjust_lines (session_id, ma_hang);

comment on table kiemke.adjust_lines is
  'Dòng điều chỉnh chờ kế toán xác nhận trước khi upload (MISA / hệ thống).';

alter table kiemke.adjust_lines enable row level security;
grant all on kiemke.adjust_lines to service_role;
