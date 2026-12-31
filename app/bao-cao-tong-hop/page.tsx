import { readFile } from 'fs/promises';
import path from 'path';
import type { Metadata } from 'next';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import ReportNote from '@/components/ReportNote';
import { markdownToHtml } from '@/lib/markdown-report';
import { PANORAMA_REPORT } from '@/lib/tool-cards';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'Báo cáo phân tích tổng hợp kiểm kê',
  description: 'Báo cáo chỉ đọc: kiểm kê, chỗ khớp lệch, điều chuyển Q7 và thuốc ngoài danh mục.',
};

export default async function BaoCaoTongHopPage() {
  const markdownPath = path.join(process.cwd(), 'public', 'tai-lieu', PANORAMA_REPORT.markdownFileName);
  const markdown = await readFile(markdownPath, 'utf8');
  const bodyHtml = markdownToHtml(markdown, { collapseNotes: true });

  return (
    <main className="container py-3 py-md-4" style={{ maxWidth: 1080 }}>
      <ToolNav current="/bao-cao-tong-hop" />
      <h1 className="h4 fw-bold text-primary mb-2">Báo cáo phân tích tổng hợp</h1>
      <ReportNote>
        Trang chỉ đọc. Báo cáo làm mới ngày 30/12/2026, không ghi số kiểm kê và không đổi tồn.
      </ReportNote>
      <div className="alert alert-success d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="small">
          <span className="fw-bold">Tài liệu kèm theo.</span> Báo cáo markdown và file Excel tổng hợp từng sheet.
        </div>
        <div className="d-flex flex-wrap gap-2">
          <a
            href={PANORAMA_REPORT.markdownHref}
            download={PANORAMA_REPORT.markdownFileName}
            className="btn btn-outline-success btn-sm fw-bold"
          >
            Tải file markdown
          </a>
          <a
            href={PANORAMA_REPORT.excelHref}
            download={PANORAMA_REPORT.excelFileName}
            className="btn btn-success btn-sm fw-bold"
          >
            {PANORAMA_REPORT.excelLabel}
          </a>
        </div>
      </div>
      <article className="bao-cao-tong-hop" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
    </main>
  );
}
