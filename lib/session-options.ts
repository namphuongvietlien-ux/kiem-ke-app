export type SessionOpt = {
  id: number;
  name: string;
  status: string;
  closedAt?: string | null;
};

type SessionApiRow = {
  id: number;
  name: string;
  status?: string;
  closedAt?: string | null;
};

/** Đợt đang mở (nếu có) + mọi đợt đã chốt — dùng cho mọi trang báo cáo. */
export function sessionOptionsFromApi(json: {
  current?: SessionApiRow | null;
  past?: SessionApiRow[] | null;
}): SessionOpt[] {
  const list: SessionOpt[] = [];
  if (json.current) {
    list.push({
      id: json.current.id,
      name: json.current.name,
      status: 'open',
      closedAt: json.current.closedAt ?? null,
    });
  }
  for (const s of json.past || []) {
    list.push({
      id: s.id,
      name: s.name,
      status: 'closed',
      closedAt: s.closedAt ?? null,
    });
  }
  return list;
}

export function keepOrDefaultSessionId(list: SessionOpt[], prev: number | null): number | null {
  if (prev && list.some((x) => x.id === prev)) return prev;
  return list[0]?.id ?? null;
}

export function sessionOptionLabel(s: SessionOpt): string {
  return `${s.status === 'open' ? '🟢' : '🔒'} ${s.name}`;
}
