import * as XLSX from 'xlsx';

export type ZoneSlipMeta = {
  storeLabel: string;
  session: { name?: string; status?: string } | null;
  locationLabel: string;
  locked: boolean;
  lockedAt: string | null;
  lockedBy: string | null;
  itemCount: number;
  totalQty: number;
  printedAt: string;
};

export type ZoneSlipRow = {
  stt: number;
  maHang: string;
  tenHang: string;
  dvt: string;
  maVach: string;
  slThucTe: number;
  soLanDem: number;
  nguoiDem: string;
  isOutside: boolean;
  recheckQty: string;
  recheckNote: string;
};

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

/** Xuất Excel phiếu recheck khu (có cột trống để ghi tay / điền lại). */
export function downloadZoneSlipExcel(meta: ZoneSlipMeta, rows: ZoneSlipRow[]) {
  const wb = XLSX.utils.book_new();
  const info = XLSX.utils.aoa_to_sheet([
    ['PHIẾU RECHECK THEO KHU'],
    ['Kho', meta.storeLabel],
    ['Đợt', meta.session?.name || '—'],
    ['Khu / vị trí', meta.locationLabel],
    ['Trạng thái khu', meta.locked ? `Đã khóa (${fmt(meta.lockedAt)}${meta.lockedBy ? ` · ${meta.lockedBy}` : ''})` : 'Chưa khóa'],
    ['Số mã', meta.itemCount],
    ['Tổng SL đã kiểm', meta.totalQty],
    ['In lúc', fmt(meta.printedAt)],
    [],
    ['Hướng dẫn: cột "SL recheck" và "Ghi chú" để đối chiếu lại sau khi kiểm.'],
  ]);
  info['!cols'] = [{ wch: 18 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(wb, info, 'ThongTin');

  const data = rows.map((r) => ({
    STT: r.stt,
    'Mã hàng': r.maHang,
    'Tên hàng': r.tenHang,
    ĐVT: r.dvt,
    'Mã vạch': r.maVach,
    'SL đã kiểm': r.slThucTe,
    'Số lượt': r.soLanDem,
    'Người đếm': r.nguoiDem,
    'Ngoài DM': r.isOutside ? 'Có' : '',
    'SL recheck': '',
    'Ghi chú': '',
  }));
  const sheet = XLSX.utils.json_to_sheet(data.length ? data : [{ STT: '' }]);
  sheet['!cols'] = [
    { wch: 5 }, { wch: 14 }, { wch: 40 }, { wch: 8 }, { wch: 14 },
    { wch: 12 }, { wch: 8 }, { wch: 18 }, { wch: 10 }, { wch: 12 }, { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, sheet, 'PhieuRecheck');

  const fileName = `${slug(meta.storeLabel)}_${slug(meta.locationLabel)}_PhieuRecheck.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/** Mở cửa sổ in phiếu recheck (HTML + window.print). */
export function printZoneSlip(meta: ZoneSlipMeta, rows: ZoneSlipRow[]) {
  const escape = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const trs = rows
    .map(
      (r) => `<tr>
      <td class="c">${r.stt}</td>
      <td>${escape(r.maHang)}</td>
      <td>${escape(r.tenHang)}${r.isOutside ? ' <em>(ngoài DM)</em>' : ''}</td>
      <td class="c">${escape(r.dvt)}</td>
      <td class="c">${escape(r.slThucTe)}</td>
      <td class="c">${escape(r.soLanDem)}</td>
      <td>${escape(r.nguoiDem)}</td>
      <td class="blank"></td>
      <td class="blank"></td>
    </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"/>
<title>Phiếu recheck — ${escape(meta.locationLabel)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  body { font-family: Arial, sans-serif; font-size: 12px; color: #111; }
  h1 { font-size: 18px; margin: 0 0 8px; }
  .meta { margin-bottom: 12px; line-height: 1.45; }
  .meta b { display: inline-block; min-width: 110px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #333; padding: 4px 6px; vertical-align: middle; }
  th { background: #eee; font-size: 11px; }
  td.c { text-align: center; }
  td.blank { height: 22px; min-width: 70px; }
  .sign { display: flex; justify-content: space-between; margin-top: 28px; }
  .sign div { width: 45%; text-align: center; }
  .hint { margin-top: 8px; color: #444; font-size: 11px; }
  @media print { .noprint { display: none; } }
</style></head><body>
<button class="noprint" onclick="window.print()" style="margin-bottom:12px;padding:8px 14px;font-weight:bold;">In phiếu</button>
<h1>PHIẾU RECHECK THEO KHU</h1>
<div class="meta">
  <div><b>Kho:</b> ${escape(meta.storeLabel)}</div>
  <div><b>Đợt:</b> ${escape(meta.session?.name || '—')}</div>
  <div><b>Khu / vị trí:</b> ${escape(meta.locationLabel)} ${meta.locked ? '(ĐÃ KHÓA)' : ''}</div>
  <div><b>Khóa lúc:</b> ${escape(fmt(meta.lockedAt))}${meta.lockedBy ? ` — ${escape(meta.lockedBy)}` : ''}</div>
  <div><b>Số mã / tổng SL:</b> ${meta.itemCount} mã · ${meta.totalQty}</div>
  <div><b>In lúc:</b> ${escape(fmt(meta.printedAt))}</div>
</div>
<table>
  <thead>
    <tr>
      <th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th>
      <th>SL đã kiểm</th><th>Lượt</th><th>Người đếm</th>
      <th>SL recheck</th><th>Ghi chú</th>
    </tr>
  </thead>
  <tbody>${trs || '<tr><td colspan="9" class="c">Chưa có dòng đếm trong khu này</td></tr>'}</tbody>
</table>
<p class="hint">Đối chiếu lại từng mã. Nếu lệch, ghi vào cột SL recheck / Ghi chú rồi báo Admin mở khóa khu để sửa.</p>
<div class="sign">
  <div><strong>Người kiểm khu</strong><br/><br/><br/>Ký tên</div>
  <div><strong>Người recheck</strong><br/><br/><br/>Ký tên</div>
</div>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`;

  const w = window.open('', '_blank', 'noopener,noreferrer,width=900,height=700');
  if (!w) {
    alert('Trình duyệt đang chặn cửa sổ in. Hãy cho phép pop-up rồi thử lại.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
