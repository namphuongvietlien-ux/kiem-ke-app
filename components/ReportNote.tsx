import type { ReactNode } from 'react';

/** Note mark. Hidden by default; the note text opens only after a click. */
export default function ReportNote({ children }: { children: ReactNode }) {
  return (
    <details className="report-note mb-2">
      <summary aria-label="Ghi chú">ⓘ</summary>
      <div className="report-note-body small text-muted mt-1">{children}</div>
    </details>
  );
}
