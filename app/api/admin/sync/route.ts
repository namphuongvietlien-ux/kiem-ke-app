import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getGoogleSheets } from '@/lib/google';
import { db, fail } from '@/lib/supabase';
import { parseQty } from '@/lib/qty';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function authorized(request: Request): boolean {
  const expected = process.env.ADMIN_SYNC_TOKEN || '';
  const got = request.headers.get('x-admin-token') || '';
  if (!expected || expected.length < 16) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

const quote = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`;
const cleanBarcode = (v: unknown) => {
  let s = String(v ?? '').trim();
  if (s.endsWith('.0')) s = s.slice(0, -2);
  return s;
};

// "M/D/YYYY H:mm:ss" (sheet kiemke) hoặc "H:mm:ss D/M/YYYY" (sheet ngoaidanhmuc, định dạng vi-VN) -> ISO, giờ Việt Nam
function parseSheetTime(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  const pad = (n: string) => n.padStart(2, '0');
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})$/);
  if (m) return `${m[3]}-${pad(m[1])}-${pad(m[2])}T${pad(m[4])}:${m[5]}:${m[6]}+07:00`;
  m = s.match(/^(\d{1,2}):(\d{2}):(\d{2})\s+(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[6]}-${pad(m[5])}-${pad(m[4])}T${pad(m[1])}:${m[2]}:${m[3]}+07:00`;
  return null;
}

const looksNumeric = (v: unknown) => /^[\d.,\s-]+$/.test(String(v ?? '').trim()) && String(v ?? '').trim() !== '';

// POST /api/admin/sync  (header x-admin-token = ADMIN_SYNC_TOKEN)
// NHẬP LỊCH SỬ CŨ từ Google Sheets (sheet `kiemke` + các sheet `ngoaidanhmuc*`).
// Mỗi kho được nhập thành 1 đợt "Dữ liệu cũ (Google Sheets)" đã chốt. Chỉ nhập 1 lần cho mỗi kho; chạy lại sẽ bỏ qua kho đã nhập.
// (Mở đợt kiểm kê mới + chụp tồn kho dùng /api/session, không dùng route này.)
export async function POST(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ success: false, error: 'Không có quyền' }, { status: 401 });
  }

  try {
    const spreadsheetId = process.env.SPREADSHEET_ID || process.env.GOOGLE_SHEET_ID;
    if (!spreadsheetId) throw new Error('Thiếu SPREADSHEET_ID');

    const sheets = await getGoogleSheets();
    const stamp = new Date().toISOString();

    const { data: storeRows, error: storeError } = await db().from('stores').select('id,name');
    if (storeError) throw storeError;
    const storeIds = new Map<string, number>((storeRows || []).map((s) => [String(s.name).trim().toLowerCase(), s.id]));

    const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties.title' });
    const titles = (meta.data.sheets || []).map((s) => String(s.properties?.title || ''));
    const outsideTabs = titles.filter((t) => t.toLowerCase().startsWith('ngoaidanhmuc'));

    const byStore = new Map<number, Record<string, unknown>[]>();
    const push = (storeId: number, row: Record<string, unknown>) => {
      if (!byStore.has(storeId)) byStore.set(storeId, []);
      byStore.get(storeId)!.push(row);
    };
    const skipped: Record<string, number> = {};

    // sheet kiemke: [Thời gian, Kho, Vị trí, Mã hàng, Tên SP, Tồn HT, Thực tế, Lệch, Mã vạch, ĐVT, Người kiểm]
    const kk = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${quote('kiemke')}!A:K` });
    const kkRows = kk.data.values || [];
    skipped.kiemke = 0;
    for (let i = 1; i < kkRows.length; i++) {
      const r = kkRows[i] || [];
      const storeId = storeIds.get(String(r[1] ?? '').trim().toLowerCase());
      const maHang = String(r[3] ?? '').trim();
      if (!storeId || !maHang) {
        skipped.kiemke++;
        continue;
      }
      const loc = String(r[2] ?? '').trim();
      push(storeId, {
        legacy_key: `kiemke:${i + 1}`,
        counted_at: parseSheetTime(r[0]) || stamp,
        location: loc.toLowerCase() === String(r[1]).trim().toLowerCase() ? '' : loc,
        ma_hang: maHang,
        ten: String(r[4] ?? '').trim(),
        sys_qty: parseQty(r[5]),
        count_qty: parseQty(r[6]),
        ma_vach: cleanBarcode(r[8]),
        dvt: String(r[9] ?? '').trim() || '-',
        user_name: String(r[10] ?? '').trim() || 'Không rõ',
        is_outside: false,
      });
    }

    // các sheet ngoaidanhmuc*: [Thời gian, Kho, Vị trí, Mã vạch, Tên, Số lượng, ĐVT, Người nhập]
    for (const tab of outsideTabs) {
      const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${quote(tab)}!A:H` });
      const rows = res.data.values || [];
      skipped[tab] = 0;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || [];
        if (i === 0 && !looksNumeric(r[5])) continue; // dòng tiêu đề
        const storeId = storeIds.get(String(r[1] ?? '').trim().toLowerCase());
        const code = String(r[3] ?? '').trim();
        if (!storeId || !code || !looksNumeric(r[5])) {
          skipped[tab]++;
          continue;
        }
        push(storeId, {
          legacy_key: `${tab}:${i + 1}`,
          counted_at: parseSheetTime(r[0]) || stamp,
          location: String(r[2] ?? '').trim(),
          ma_hang: code,
          ten: String(r[4] ?? '').trim(),
          sys_qty: 0,
          count_qty: parseQty(r[5]),
          ma_vach: code,
          dvt: String(r[6] ?? '').trim() || 'Cái',
          user_name: String(r[7] ?? '').trim() || 'Không rõ',
          is_outside: true,
        });
      }
    }

    const storeNameById = new Map<number, string>((storeRows || []).map((s) => [s.id, String(s.name)]));
    const imported: Record<string, number> = {};
    const alreadyImported: string[] = [];
    for (const [storeId, rows] of byStore) {
      const { data, error } = await db().rpc('import_legacy', { p_store_id: storeId, p_rows: rows });
      if (error) throw error;
      const name = storeNameById.get(storeId) || String(storeId);
      if (data === null) alreadyImported.push(name);
      else imported[name] = rows.length;
    }

    return NextResponse.json({ success: true, imported, alreadyImported, skipped });
  } catch (error) {
    return fail(error);
  }
}
