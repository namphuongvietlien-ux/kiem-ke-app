/**
 * Tải /api/panorama-report từ deployment (preview hoặc production) và ghi markdown + Excel.
 * Ví dụ: PANORAMA_BASE_URL=https://kiem-ke-app-mauve.vercel.app npx tsx scripts/generate-panorama-from-url.ts
 */
import { writeFileSync } from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { buildPanoramaMarkdown } from '../lib/panorama-markdown';
import { buildPanoramaWorkbook } from '../lib/panorama-excel';
import type { PanoramaReport } from '../lib/panorama-report';

const base = (process.env.PANORAMA_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

async function main() {
  const res = await fetch(`${base}/api/panorama-report`);
  const json = await res.json();
  if (!json.success || !json.report) {
    console.error('API lỗi:', json.error || res.status);
    process.exit(1);
  }
  const report = json.report as PanoramaReport;
  const md = buildPanoramaMarkdown(report);
  const wb = buildPanoramaWorkbook(report);
  const mdPublic = path.join(process.cwd(), 'public', 'tai-lieu', 'phan-tich-tong-hop-toan-canh.md');
  const xlsxPublic = path.join(process.cwd(), 'public', 'tai-lieu', 'phan-tich-tong-hop-toan-canh.xlsx');
  writeFileSync(mdPublic, md, 'utf8');
  XLSX.writeFile(wb, xlsxPublic);
  console.log('Base URL:', base);
  console.log('Wrote', mdPublic);
  console.log('Wrote', xlsxPublic);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});