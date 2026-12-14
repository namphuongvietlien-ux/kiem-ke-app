/**
 * Browser print / file download helpers.
 *
 * Chromium returns `null` from `window.open(..., 'noopener')` even when the tab
 * opens — our old code treated that as “popup blocked” and never wrote HTML.
 * Downloads after `await` can also lose user-activation; prefer blob+anchor.
 */

import * as XLSX from 'xlsx';

/** Open HTML for print/PDF. Never use noopener in windowFeatures (returns null). */
export function openHtmlPrintWindow(
  html: string,
  opts?: { width?: number; height?: number; title?: string }
): boolean {
  if (typeof window === 'undefined') return false;
  const width = opts?.width ?? 960;
  const height = opts?.height ?? 720;
  // Do NOT pass noopener/noreferrer here — browsers then return null and we
  // cannot document.write. Clear opener after we hold the WindowProxy.
  const w = window.open('', '_blank', `width=${width},height=${height}`);
  if (w) {
    try {
      w.opener = null;
    } catch {
      /* ignore */
    }
    try {
      w.document.open();
      w.document.write(html);
      w.document.close();
      try {
        w.focus();
      } catch {
        /* ignore */
      }
      return true;
    } catch (e) {
      try {
        w.close();
      } catch {
        /* ignore */
      }
      console.error('openHtmlPrintWindow write failed', e);
    }
  }

  // Fallback: hidden iframe print (no popup) — works when popups are truly blocked.
  try {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('title', opts?.title || 'In');
    iframe.style.cssText =
      'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) throw new Error('no iframe document');
    doc.open();
    doc.write(html);
    doc.close();
    const win = iframe.contentWindow;
    const cleanup = () => {
      try {
        document.body.removeChild(iframe);
      } catch {
        /* ignore */
      }
    };
    setTimeout(() => {
      try {
        win?.focus();
        win?.print();
      } finally {
        setTimeout(cleanup, 1500);
      }
    }, 300);
    return true;
  } catch (e) {
    console.error('iframe print fallback failed', e);
    alert(
      'Không mở được cửa sổ in/PDF. Cho phép pop-up cho trang này, hoặc dùng Xuất Excel rồi in từ file.'
    );
    return false;
  }
}

/** Download bytes as a file via blob URL (works after await better than some writeFile paths). */
export function downloadBlob(filename: string, data: BlobPart, mime: string): void {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    try {
      document.body.removeChild(a);
    } catch {
      /* ignore */
    }
  }, 1500);
}

/** Write a SheetJS workbook to .xlsx via blob download. */
export function downloadWorkbook(workbook: XLSX.WorkBook, fileName: string): void {
  const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const name = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  downloadBlob(
    name,
    out,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}
