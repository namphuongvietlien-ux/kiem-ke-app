'use client';

import React from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import ToolNav from '@/components/ToolNav';
import { PANORAMA_REPORT, PROCESS_DECK, PROCESS_STANDARD, TOOL_GROUPS } from '@/lib/tool-cards';

function cardAnchor(href: string) {
  return href === '/' ? 'kiem-ke' : href.slice(1);
}

export default function HuongDanPage() {
  return (
    <main className="container py-3 py-md-4" style={{ maxWidth: 960 }}>
      <ToolNav current="/huong-dan" />
      <h1 className="h4 fw-bold text-primary mb-2">Hướng dẫn thẻ chức năng</h1>
      <p className="text-muted">
        Các thẻ được gom thành 5 nhóm. Mở nhóm trên thanh phía trên để vào từng thẻ. Mỗi thẻ ghi ai dùng, khi nào
        dùng, và các bước.
      </p>

      <div className="alert alert-success d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="small">
          <span className="fw-bold">Quy trình chuẩn (dự thảo trình ký).</span> Markdown chi tiết thay slide — các vai trò chưa
          chốt được đánh dấu chờ xác nhận.
        </div>
        <a href={PROCESS_STANDARD.href} download={PROCESS_STANDARD.fileName} className="btn btn-success btn-sm fw-bold">
          {PROCESS_STANDARD.label}
        </a>
      </div>

      <div className="alert alert-light border d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="small">
          <span className="fw-bold">Slide quy trình cũ.</span> 9 slide kiểm kê → sửa số (PowerPoint).
        </div>
        <a href={PROCESS_DECK.href} download={PROCESS_DECK.fileName} className="btn btn-outline-secondary btn-sm fw-bold">
          {PROCESS_DECK.label}
        </a>
      </div>

      <div className="alert alert-success d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="small">
          <span className="fw-bold">Báo cáo phân tích tổng hợp.</span> Bức tranh kiểm kê (ngày trên trang báo cáo, hiện 30/12/2026), chỉ đọc,
          không đổi tồn.
        </div>
        <div className="d-flex flex-wrap gap-2">
          <a href={PANORAMA_REPORT.pageHref} className="btn btn-success btn-sm fw-bold">
            {PANORAMA_REPORT.reportLabel}
          </a>
          <a
            href={PANORAMA_REPORT.excelHref}
            download={PANORAMA_REPORT.excelFileName}
            className="btn btn-outline-success btn-sm fw-bold"
          >
            {PANORAMA_REPORT.excelLabel}
          </a>
        </div>
      </div>

      <div className="d-flex flex-wrap gap-2 mb-4">
        {TOOL_GROUPS.map((g) => (
          <a key={g.id} href={`#nhom-${g.id}`} className="btn btn-outline-secondary btn-sm fw-bold">
            {g.label}
          </a>
        ))}
      </div>

      {TOOL_GROUPS.map((g) => (
        <section key={g.id} id={`nhom-${g.id}`} className="mb-4">
          <h2 className="h5 fw-bold mb-1">{g.label}</h2>
          <p className="small text-muted mb-3">{g.hint}</p>
          {g.cards.map((card) => (
            <article key={card.href} id={cardAnchor(card.href)} className="card border-0 shadow-sm mb-3">
              <div className="card-body">
                <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                  <h3 className="h6 fw-bold mb-0">{card.label}</h3>
                  <a href={card.href} className="btn btn-outline-primary btn-sm fw-bold">
                    Mở thẻ
                  </a>
                </div>
                <p className="mb-2">{card.summary}</p>
                <p className="small mb-1">
                  <strong>Ai dùng:</strong> {card.who}
                </p>
                <p className="small mb-2">
                  <strong>Khi nào:</strong> {card.when}
                </p>
                <ol className="small mb-0 ps-3">
                  {card.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            </article>
          ))}
        </section>
      ))}
    </main>
  );
}
