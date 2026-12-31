/** Chuẩn hóa vị trí giống `kiemke.norm`: chữ thường, chỉ giữ a-z0-9. */
export function locationNorm(location: string | null | undefined): string {
  return String(location || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export const SESSION_ADMIN_LOCATION = '__SESSION__';
export const QTY_EPS = 0.001;

export function locationLabel(location: string | null | undefined): string {
  const raw = String(location || '').trim();
  if (!raw) return '(Không có vị trí)';
  if (raw === SESSION_ADMIN_LOCATION) return 'Toàn đợt';
  return raw;
}

export function recountStatusLabel(status: string | null | undefined): string {
  if (status === 'completed') return 'Đã hoàn thành kiểm lại';
  if (status === 'open') return 'Đang kiểm lại';
  if (status === 'planned') return 'Đã chọn kiểm lại, chưa bắt đầu';
  return 'Không rõ tình trạng';
}

export function formatReportTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
}

export type RecountZoneInput = {
  location: string;
  status: string;
  inSample: boolean;
  startedAt: string | null;
  startedBy: string | null;
  completedAt: string | null;
  completedBy: string | null;
  snapshotOriginalQty: number | null;
  snapshotRecountQty: number | null;
  snapshotMismatchCount: number | null;
};

export type RecountSkuInput = {
  location: string;
  maHang: string;
  tenHang: string;
  dvt: string;
  isOutside: boolean;
  firstQty: number;
  recountQtyRaw: number;
  recountQtyEffective: number;
  hasAdminOverride: boolean;
};

export type CountAuditInput = {
  id: number;
  action: string;
  actor: string;
  createdAt: string;
  maHang: string;
  locationBefore: string;
  locationAfter: string;
  qtyBefore: number | null;
  qtyAfter: number | null;
};

export type OverrideAuditInput = {
  id: number;
  action: string;
  actor: string;
  createdAt: string;
  note: string;
  maHang: string;
  location: string;
  recountQtyBefore: number | null;
  recountQtyAfter: number | null;
  actualStockBefore: number | null;
  actualStockAfter: number | null;
};

export type RecountZoneRow = {
  location: string;
  locationLabel: string;
  status: string;
  statusLabel: string;
  inSample: boolean;
  skuCount: number;
  matchCount: number;
  mismatchCount: number;
  firstQty: number;
  recountQty: number;
  startedAt: string | null;
  startedBy: string | null;
  completedAt: string | null;
  completedBy: string | null;
  firstCountChangedAfterRecount: boolean;
  recountUnusable: boolean;
  snapshotDiffers: boolean;
  snapshotOriginalQty: number | null;
  snapshotRecountQty: number | null;
};

export type RecountSkuRow = {
  location: string;
  locationLabel: string;
  maHang: string;
  tenHang: string;
  dvt: string;
  isOutside: boolean;
  firstQty: number;
  recountQtyRaw: number;
  recountQty: number;
  diff: number;
  matched: boolean;
  hasAdminOverride: boolean;
  firstCountChangedAfterRecount: boolean;
  recountUnusable: boolean;
};

export type QtyEditRow = {
  id: string;
  kind: 'first_count' | 'recount_override';
  kindLabel: string;
  location: string;
  locationLabel: string;
  maHang: string;
  qtyBefore: number | null;
  qtyAfter: number | null;
  actor: string;
  editedAt: string;
  editedAtLabel: string;
  recountQty: number | null;
  stockBefore: number | null;
  stockAfter: number | null;
  note: string;
  firstCountChangedAfterRecount: boolean;
  recountUnusable: boolean;
  warning: string;
};

export type RecountReport = {
  zones: RecountZoneRow[];
  skus: RecountSkuRow[];
  edits: QtyEditRow[];
  zoneCount: number;
  completedZoneCount: number;
  openZoneCount: number;
  skuCount: number;
  matchCount: number;
  mismatchCount: number;
  unusableZoneCount: number;
};

function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function qtyChanged(a: number | null, b: number | null): boolean {
  if (a == null && b == null) return false;
  if (a == null || b == null) return true;
  return Math.abs(a - b) > QTY_EPS;
}

function recountCutoff(zone: RecountZoneInput): number | null {
  const iso = zone.startedAt || zone.completedAt;
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
}

function auditTouchesLocation(edit: CountAuditInput, locNorm: string): boolean {
  return locationNorm(edit.locationBefore) === locNorm || locationNorm(edit.locationAfter) === locNorm;
}

function firstCountEditsAfter(
  zone: RecountZoneInput,
  edits: CountAuditInput[],
  maHang?: string
): CountAuditInput[] {
  const cutoff = recountCutoff(zone);
  if (cutoff == null) return [];
  const loc = locationNorm(zone.location);
  return edits.filter((e) => {
    if (e.action !== 'update' && e.action !== 'delete') return false;
    const t = new Date(e.createdAt).getTime();
    if (!Number.isFinite(t) || t < cutoff) return false;
    if (!auditTouchesLocation(e, loc)) return false;
    if (maHang) {
      if (!e.maHang) return false;
      if (e.maHang !== maHang) return false;
    }
    return true;
  });
}

export function pickAuditText(data: unknown, keys: string[]): string {
  if (!data || typeof data !== 'object') return '';
  const rec = data as Record<string, unknown>;
  for (const k of keys) {
    const v = rec[k];
    if (v != null && String(v).trim()) return String(v);
  }
  return '';
}

export function pickAuditQty(data: unknown, keys: string[]): number | null {
  if (!data || typeof data !== 'object') return null;
  const rec = data as Record<string, unknown>;
  for (const k of keys) {
    if (k in rec) return num(rec[k]);
  }
  return null;
}

export function buildRecountReport(input: {
  zones: RecountZoneInput[];
  skus: RecountSkuInput[];
  countEdits: CountAuditInput[];
  overrideEdits: OverrideAuditInput[];
}): RecountReport {
  const zonesStarted = input.zones.filter((z) => z.status === 'open' || z.status === 'completed');
  const zoneByNorm = new Map(zonesStarted.map((z) => [locationNorm(z.location), z]));

  const skuRows: RecountSkuRow[] = input.skus
    .filter((s) => zoneByNorm.has(locationNorm(s.location)))
    .map((s) => {
      const zone = zoneByNorm.get(locationNorm(s.location))!;
      const changed = firstCountEditsAfter(zone, input.countEdits, s.maHang).length > 0;
      const recountStarted = zone.status === 'open' || zone.status === 'completed';
      const recountUnusable = recountStarted && changed;
      const diff = s.recountQtyEffective - s.firstQty;
      return {
        location: zone.location,
        locationLabel: locationLabel(zone.location),
        maHang: s.maHang,
        tenHang: s.tenHang,
        dvt: s.dvt,
        isOutside: s.isOutside,
        firstQty: s.firstQty,
        recountQtyRaw: s.recountQtyRaw,
        recountQty: s.recountQtyEffective,
        diff,
        matched: Math.abs(diff) <= QTY_EPS,
        hasAdminOverride: s.hasAdminOverride,
        firstCountChangedAfterRecount: changed,
        recountUnusable,
      };
    })
    .sort((a, b) => a.locationLabel.localeCompare(b.locationLabel, 'vi') || a.tenHang.localeCompare(b.tenHang, 'vi'));

  const zones: RecountZoneRow[] = zonesStarted
    .map((z) => {
      const rows = skuRows.filter((s) => locationNorm(s.location) === locationNorm(z.location));
      const firstQty = rows.reduce((sum, r) => sum + r.firstQty, 0);
      const recountQty = rows.reduce((sum, r) => sum + r.recountQty, 0);
      const matchCount = rows.filter((r) => r.matched).length;
      const mismatchCount = rows.filter((r) => !r.matched).length;
      const changed = firstCountEditsAfter(z, input.countEdits).length > 0;
      const recountStarted = z.status === 'open' || z.status === 'completed';
      const snapshotDiffers =
        z.status === 'completed' &&
        ((z.snapshotOriginalQty != null && Math.abs(z.snapshotOriginalQty - firstQty) > QTY_EPS) ||
          (z.snapshotRecountQty != null && Math.abs(z.snapshotRecountQty - recountQty) > QTY_EPS));
      return {
        location: z.location,
        locationLabel: locationLabel(z.location),
        status: z.status,
        statusLabel: recountStatusLabel(z.status),
        inSample: z.inSample,
        skuCount: rows.length,
        matchCount,
        mismatchCount,
        firstQty,
        recountQty,
        startedAt: z.startedAt,
        startedBy: z.startedBy,
        completedAt: z.completedAt,
        completedBy: z.completedBy,
        firstCountChangedAfterRecount: changed,
        recountUnusable: recountStarted && (changed || snapshotDiffers),
        snapshotDiffers,
        snapshotOriginalQty: z.snapshotOriginalQty,
        snapshotRecountQty: z.snapshotRecountQty,
      };
    })
    .sort((a, b) => a.locationLabel.localeCompare(b.locationLabel, 'vi'));

  const skuRecount = new Map<string, number>();
  for (const s of skuRows) {
    skuRecount.set(`${locationNorm(s.location)}|${s.maHang}`, s.recountQty);
  }

  const edits: QtyEditRow[] = [];

  for (const e of input.countEdits) {
    if (e.action !== 'update' && e.action !== 'delete') continue;
    const locBefore = e.locationBefore;
    const locAfter = e.action === 'delete' ? e.locationBefore : e.locationAfter || e.locationBefore;
    const norms = new Set([locationNorm(locBefore), locationNorm(locAfter)]);
    const touched = [...norms]
      .map((n) => zoneByNorm.get(n))
      .filter((z): z is RecountZoneInput => Boolean(z));
    if (!touched.length) continue;

    const afterRecount = touched.some((z) => {
      const cutoff = recountCutoff(z);
      if (cutoff == null) return false;
      const t = new Date(e.createdAt).getTime();
      return Number.isFinite(t) && t >= cutoff && (z.status === 'open' || z.status === 'completed');
    });
    if (!afterRecount) continue;

    const loc = locAfter || locBefore;
    const locationMoved = locationNorm(locBefore) !== locationNorm(locAfter);
    const recountQty =
      e.maHang && skuRecount.has(`${locationNorm(loc)}|${e.maHang}`)
        ? skuRecount.get(`${locationNorm(loc)}|${e.maHang}`)!
        : e.maHang && skuRecount.has(`${locationNorm(locBefore)}|${e.maHang}`)
          ? skuRecount.get(`${locationNorm(locBefore)}|${e.maHang}`)!
          : null;
    const kindLabel =
      e.action === 'delete'
        ? 'Xóa dòng đếm lần một'
        : qtyChanged(e.qtyBefore, e.qtyAfter)
          ? 'Sửa số đếm lần một'
          : locationMoved
            ? 'Đổi khu của dòng đếm lần một'
            : 'Sửa dòng đếm lần một';

    edits.push({
      id: `count-${e.id}`,
      kind: 'first_count',
      kindLabel,
      location: loc,
      locationLabel: locationMoved
        ? `${locationLabel(locBefore)} → ${locationLabel(locAfter)}`
        : locationLabel(loc),
      maHang: e.maHang || '(không rõ mã)',
      qtyBefore: e.qtyBefore,
      qtyAfter: e.action === 'delete' ? null : e.qtyAfter,
      actor: e.actor || 'Không rõ',
      editedAt: e.createdAt,
      editedAtLabel: formatReportTime(e.createdAt),
      recountQty,
      stockBefore: null,
      stockAfter: null,
      note: '',
      firstCountChangedAfterRecount: true,
      recountUnusable: true,
      warning: 'Số lần một đã sửa sau khi kiểm lại. Kết quả kiểm lại của mã/khu này không còn dùng được.',
    });
  }

  for (const e of input.overrideEdits) {
    const locNorm = locationNorm(e.location);
    const recountQty =
      e.location === SESSION_ADMIN_LOCATION
        ? e.recountQtyAfter
        : skuRecount.get(`${locNorm}|${e.maHang}`) ?? e.recountQtyAfter;
    edits.push({
      id: `override-${e.id}`,
      kind: 'recount_override',
      kindLabel: e.action === 'delete' ? 'Xóa sửa số kiểm lại' : 'Sửa số kiểm lại',
      location: e.location,
      locationLabel: locationLabel(e.location),
      maHang: e.maHang || '(không rõ mã)',
      qtyBefore: e.recountQtyBefore,
      qtyAfter: e.action === 'delete' ? null : e.recountQtyAfter,
      actor: e.actor || 'Không rõ',
      editedAt: e.createdAt,
      editedAtLabel: formatReportTime(e.createdAt),
      recountQty: recountQty ?? null,
      stockBefore: e.actualStockBefore,
      stockAfter: e.actualStockAfter,
      note: e.note || '',
      firstCountChangedAfterRecount: false,
      recountUnusable: false,
      warning: '',
    });
  }

  edits.sort((a, b) => new Date(b.editedAt).getTime() - new Date(a.editedAt).getTime());

  return {
    zones,
    skus: skuRows,
    edits,
    zoneCount: zones.length,
    completedZoneCount: zones.filter((z) => z.status === 'completed').length,
    openZoneCount: zones.filter((z) => z.status === 'open').length,
    skuCount: skuRows.length,
    matchCount: skuRows.filter((s) => s.matched).length,
    mismatchCount: skuRows.filter((s) => !s.matched).length,
    unusableZoneCount: zones.filter((z) => z.recountUnusable).length,
  };
}
