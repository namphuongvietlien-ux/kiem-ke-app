/**
 * Tạo lại markdown + Excel báo cáo tổng hợp. Cần SUPABASE_URL + SUPABASE_SECRET_KEY (production read-only).
 * Không ghi tồn hay số kiểm.
 */
import { writeFileSync } from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { config } from 'dotenv';
import { loadPanoramaRawData } from '../lib/panorama-data';
import { buildPanoramaReport } from '../lib/panorama-report';
import { buildPanoramaMarkdown } from '../lib/panorama-markdown';
import { buildPanoramaWorkbook } from '../lib/panorama-excel';
import { db } from '../lib/supabase';
import { resolveReportSession } from '../lib/session';
import { Q7_COUNT_STORE } from '../lib/q7-discrepancy';

config({ path: path.join(process.cwd(), '.env.local') });
config();

async function main() {
  if (!process.env.SUPABASE_URL) {
    console.error('Thiếu SUPABASE_URL — chạy: vercel env pull .env.local --environment=production');
    process.exit(1);
  }

  const raw = await loadPanoramaRawData();
  const q7Session = await resolveReportSession(Q7_COUNT_STORE.name, null);
  let progress = null as { percent: number; matchCount: number; diffCount: number } | null;
  if (q7Session) {
    const { data } = await db().rpc('progress', { p_session_id: q7Session.id });
    const p = (data || {}) as Record<string, number>;
    const totalItems = Number(p.totalItems || 0);
    const validChecked = Number(p.validChecked || 0);
    let percent = 0;
    if (totalItems > 0) percent = Math.min(100, Math.round((validChecked / totalItems) * 100));
    progress = {
      percent,
      matchCount: Number(p.matchCount || 0),
      diffCount: Number(p.diffCount || 0),
    };
  }

  const report = buildPanoramaReport(raw, progress);
  const md = buildPanoramaMarkdown(report);
  const wb = buildPanoramaWorkbook(report);

  const mdPublic = path.join(process.cwd(), 'public', 'tai-lieu', 'phan-tich-tong-hop-toan-canh.md');
  const xlsxPublic = path.join(process.cwd(), 'public', 'tai-lieu', 'phan-tich-tong-hop-toan-canh.xlsx');
  writeFileSync(mdPublic, md, 'utf8');
  XLSX.writeFile(wb, xlsxPublic);
  console.log('Wrote', mdPublic);
  console.log('Wrote', xlsxPublic);
  console.log('Report date:', report.reportDateLabel);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});