'use client';

import React, { useMemo, useState } from 'react';
import {
  GUIDE_HREF,
  PANORAMA_REPORT,
  PROCESS_DECK,
  TOOL_GROUPS,
  findToolCard,
  findToolGroup,
} from '@/lib/tool-cards';

export default function ToolNav({ current }: { current?: string }) {
  const currentCard = findToolCard(current);
  const currentGroup = findToolGroup(current) ?? TOOL_GROUPS[0];
  const [openGroupId, setOpenGroupId] = useState(currentGroup.id);
  const [showGuide, setShowGuide] = useState(false);

  const openGroup = useMemo(
    () => TOOL_GROUPS.find((g) => g.id === openGroupId) ?? currentGroup,
    [openGroupId, currentGroup]
  );

  return (
    <nav className="mb-3" aria-label="Thẻ chức năng">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        {TOOL_GROUPS.map((g) => {
          const active = g.id === openGroup.id;
          const holdsCurrent = g.id === currentGroup.id;
          return (
            <button
              key={g.id}
              type="button"
              className={`btn btn-sm fw-bold ${
                active ? 'btn-primary' : holdsCurrent ? 'btn-outline-primary' : 'btn-outline-secondary'
              }`}
              aria-pressed={active}
              title={g.hint}
              onClick={() => setOpenGroupId(g.id)}
            >
              {g.label}
              <span className={`badge ms-1 ${active ? 'text-bg-light text-dark' : 'text-bg-secondary'}`}>
                {g.cards.length}
              </span>
            </button>
          );
        })}
        <a
          href={GUIDE_HREF}
          className={`btn btn-sm fw-bold ${current === GUIDE_HREF ? 'btn-dark' : 'btn-outline-dark'}`}
        >
          Hướng dẫn
        </a>
        <a
          href={PROCESS_DECK.href}
          download={PROCESS_DECK.fileName}
          className="btn btn-sm fw-bold btn-outline-success"
        >
          {PROCESS_DECK.label}
        </a>
        <a
          href="/bao-cao-kiem-lai"
          className={`btn btn-sm fw-bold ${
            current === '/bao-cao-kiem-lai' ? 'btn-success' : 'btn-outline-success'
          }`}
        >
          Báo cáo kiểm lại
        </a>
        <a
          href={PANORAMA_REPORT.pageHref}
          className={`btn btn-sm fw-bold ${
            current === PANORAMA_REPORT.pageHref ? 'btn-success' : 'btn-outline-success'
          }`}
        >
          {PANORAMA_REPORT.reportLabel}
        </a>
        <a
          href={PANORAMA_REPORT.excelHref}
          download={PANORAMA_REPORT.excelFileName}
          className="btn btn-sm fw-bold btn-outline-success"
        >
          {PANORAMA_REPORT.excelLabel}
        </a>
      </div>

      <div className="d-flex flex-wrap gap-2 mb-2">
        {openGroup.cards.map((card) => (
          <a
            key={card.href}
            href={card.href}
            className={`btn btn-sm fw-bold ${current === card.href ? 'btn-primary' : 'btn-outline-secondary'}`}
          >
            {card.label}
          </a>
        ))}
      </div>

      {openGroup.id !== currentGroup.id && (
        <div className="small text-muted mb-2">
          Nhóm <strong>{openGroup.label}</strong>: {openGroup.hint}. Chọn một thẻ để mở.
        </div>
      )}

      {currentCard && openGroup.id === currentGroup.id && (
        <div className="border rounded-3 bg-light px-3 py-2">
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
            <div className="small">
              <span className="fw-bold">{currentCard.label}.</span>{' '}
              {currentCard.groupId === 'bao-cao' ? (
                <details className="report-note d-inline-block align-middle ms-1">
                  <summary aria-label="Ghi chú">ⓘ</summary>
                  <span className="report-note-body text-muted">{currentCard.summary}</span>
                </details>
              ) : (
                <span className="text-muted">{currentCard.summary}</span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-link btn-sm p-0 fw-bold text-decoration-none"
              onClick={() => setShowGuide((v) => !v)}
              aria-expanded={showGuide}
            >
              {showGuide ? 'Ẩn cách dùng' : 'Cách dùng thẻ này'}
            </button>
          </div>
          {showGuide && (
            <div className="small mt-2">
              <div>
                <strong>Ai dùng:</strong> {currentCard.who}
              </div>
              <div>
                <strong>Khi nào:</strong> {currentCard.when}
              </div>
              <ol className="mb-1 ps-3">
                {currentCard.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <a href={`${GUIDE_HREF}#${currentCard.href === '/' ? 'kiem-ke' : currentCard.href.slice(1)}`}>
                Xem hướng dẫn các thẻ
              </a>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
