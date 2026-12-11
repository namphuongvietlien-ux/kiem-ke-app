-- Giải trình chênh lệch biên bản kiểm kê (theo mẫu K9 VET).
-- Lưu theo đợt + phạm vi (toàn CN hoặc 1 vị trí) để xuất lại vào sheet Chi tiết / Giải trình.

create table if not exists kiemke.bien_ban_meta (
  id                bigint generated always as identity primary key,
  session_id        bigint not null references kiemke.sessions (id) on delete cascade,
  -- '' = toàn chi nhánh; khác = đúng chuỗi location trên counts
  location          text not null default '',
  so_bb             text not null default '',
  dia_chi           text not null default '',
  ngay_kiem         text not null default '',
  gio_kiem          text not null default '',
  pham_vi           text not null default '',
  cut_off           text not null default '',
  chung_tu_cuoi     text not null default '',
  ten_giam_sat      text not null default '',
  ten_ql_ch         text not null default '',
  ten_nv_kiem       text not null default '',
  ten_ketoan        text not null default '',
  nguoi_giai_trinh  text not null default '',
  ngay_gui          text not null default '',
  nguyen_nhan_chinh text not null default '',
  bien_phap_1       text not null default '',
  bien_phap_2       text not null default '',
  bien_phap_3       text not null default '',
  de_xuat_trach_nhiem text not null default '',
  updated_by        text not null default '',
  updated_at        timestamptz not null default now(),
  unique (session_id, location)
);

comment on table kiemke.bien_ban_meta is
  'Header + mục III giải trình biên bản kiểm kê (mẫu K9), theo đợt và phạm vi vị trí.';

create index if not exists bien_ban_meta_session_idx
  on kiemke.bien_ban_meta (session_id);

alter table kiemke.bien_ban_meta enable row level security;
grant all on kiemke.bien_ban_meta to service_role;

create table if not exists kiemke.bien_ban_line_notes (
  id               bigint generated always as identity primary key,
  session_id       bigint not null references kiemke.sessions (id) on delete cascade,
  location         text not null default '',
  ma_hang          text not null,
  is_outside       boolean not null default false,
  nhom_nguyen_nhan text not null default '',
  giai_trinh_ch    text not null default '',
  phuong_an        text not null default '',
  so_chung_tu      text not null default '',
  ghi_chu_kho      text not null default '',
  updated_by       text not null default '',
  updated_at       timestamptz not null default now(),
  unique (session_id, location, ma_hang, is_outside)
);

comment on table kiemke.bien_ban_line_notes is
  'Cột K–O sheet Chi tiết mẫu biên bản: nguyên nhân / giải trình / phương án theo mã.';

create index if not exists bien_ban_line_notes_session_idx
  on kiemke.bien_ban_line_notes (session_id, location);

alter table kiemke.bien_ban_line_notes enable row level security;
grant all on kiemke.bien_ban_line_notes to service_role;
