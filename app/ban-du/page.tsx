'use client';

import React, { useEffect, useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ReportWorkbench from '@/components/ReportWorkbench';
import ToolNav from '@/components/ToolNav';
import AuditTrailPanel from '@/components/AuditTrailPanel';
import { qty } from '@/lib/analysis-stats';
import { catalogBadge } from '@/lib/catalog-filter';
import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ExportSessionInfo } from '@/lib/export-report';
import {
  buildSurplusSaleCandidates,
  mergeSurplusSaleWorkspace,
  qtyBanOnSelect,
  type SurplusSaleLine,
  type SurplusSaleWorkspacePayload,
} from '@/lib/surplus-sale';
import { downloadWorkbook } from '@/lib/browser-export';
import { displayStoreName } from '@/lib/stores';

export default function BanDuPage() {
  return (
    <ReportWorkbench
      title="Bán mã dư hàng (A > B)"
      subtitle="Theo chi nhánh: mọi mã đã kiểm có thực tế (A) > tồn sổ (B). Bán hết tồn cũ rồi bán tiếp phần dư — xuất điều chỉnh / MISA khớp số."
      skipBanDu
    >
      {({ store, session, sessionId, pin, userName, readOnly, accountingEditor, pinOptional, enriched }) => (
        <>
          <ToolNav current="/ban-du" />
          <BanDuBody
            enriched={enriched}
            store={store}
            session={session}
            sessionId={sessionId}
            pin={pin}
            userName={userName}
            readOnly={readOnly || accountingEditor}
            pinOptional={pinOptional}
          />
        </>
      )}
    </ReportWorkbench>
  );
}

function BanDuBody({
  enriched,
  store,
  session,
  sessionId,
  pin,
  userName,
  readOnly,
  pinOptional,
}: {
  enriched: EnrichedReportRow[];
  store: string;
  session: ExportSessionInfo | null;
  sessionId: number | null;
  pin: string;
  userName: string;
  readOnly: boolean;
  pinOptional: boolean;
}) {
  const [lines, setLines] = useState<SurplusSaleLine[]>([]);
  const [filter, setFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [auditKey, setAuditKey] = useState(0);

  const candidates = useMemo(() => buildSurplusSaleCandidates(enriched), [enriched]);

  useEffect(() => {
    setLines(candidates.map((c) => ({ ...c })));
  }, [candidates]);

  useEffect(() => {
    if (!store || !sessionId) return;
    if (!pinOptional && !pin.trim()) return;
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams({
          store,
          sessionId: String(sessionId),
          pin: pin.trim(),
          user: userName,
        });
        const res = await fetch(`/api/surplus-sale-workspace?${qs}`);
        const json = await res.json();
        if (cancelled || !json.success) return;
        const payload = json.payload as SurplusSaleWorkspacePayload;
        setLines((prev) => mergeSurplusSaleWorkspace(prev.length ? prev : candidates, payload));
        setLoadedAt(json.updatedAt || null);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, sessionId, pin, pinOptional, userName, candidates]);

  const filtered = useMemo(() => {
    const t = filter.trim().toLowerCase();
    if (!t) return lines;
    return lines.filter(
      (l) =>
        l.maHang.toLowerCase().includes(t) ||
        l.tenHang.toLowerCase().includes(t) ||
        (l.note || '').toLowerCase().includes(t)
    );
  }, [lines, filter]);

  const selected = useMemo(() => lines.filter((l) => l.selected && l.qtyBan > 0), [lines]);
  const totalBanQty = useMemo(() => selected.reduce((s, l) => s + (Number(l.qtyBan) || 0), 0), [selected]);

  const patchLine = (maHang: string, patch: Partial<SurplusSaleLine>) => {
    setLines((prev) => prev.map((l) => (l.maHang === maHang ? { ...l, ...patch } : l)));
  };

  const selectAll = (on: boolean) => {
    setLines((prev) =>
      prev.map((l) =>
        on
          ? { ...l, selected: true, qtyBan: qtyBanOnSelect(l.chenhLech, l.qtyBan) }
          : { ...l, selected: false, qtyBan: 0 }
      )
    );
  };

  const toggleSelect = (maHang: string, on: boolean) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.maHang !== maHang) return l;
        if (!on) return { ...l, selected: false, qtyBan: 0 };
        return { ...l, selected: true, qtyBan: qtyBanOnSelect(l.chenhLech, l.qtyBan) };
      })
    );
  };

  /** Chỉ lưu mã đã chọn bán — tránh workspace chứa qtyBan=dư cho mọi dòng chưa bán. */
  const buildPayload = (): SurplusSaleWorkspacePayload => ({
    lines: lines
      .filter((l) => l.selected && Number(l.qtyBan) > 0)
      .map((l) => ({
        maHang: l.maHang,
        qtyBan: Number(l.qtyBan) || 0,
        selected: true,
        note: l.note || '',
      })),
    savedAt: new Date().toISOString(),
  });

  const saveWorkspace = async () => {
    if (!store || (!pinOptional && !pin.trim())) return alert('Cần kho + PIN (ô phía trên).');
    if (!sessionId && !session?.id) return alert('Chưa chọn đợt kiểm kê.');
    setSaving(true);
    setSaveMsg('');
    try {
      const res = await fetch('/api/surplus-sale-workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store,
          sessionId: sessionId || session?.id,
          pin: pin.trim(),
          currentUser: userName,
          payload: buildPayload(),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không lưu được');
      setLoadedAt(json.updatedAt || null);
      setSaveMsg(`✅ Đã lưu ${selected.length} mã chọn (${new Date(json.updatedAt || Date.now()).toLocaleString('vi-VN')}).`);
      setAuditKey((k) => k + 1);
    } catch (e: unknown) {
      setSaveMsg('❌ ' + ((e as Error)?.message || 'Lỗi lưu'));
    }
    setSaving(false);
  };

  const pushToKeToan = async () => {
    if (!selected.length) return alert('Chưa chọn mã nào để bán.');
    if (!pin.trim() || !sessionId) return alert('Cần PIN + đợt.');
    const bad = selected.find((l) => !Number.isFinite(l.qtyBan) || l.qtyBan <= 0);
    if (bad) return alert(`SL bán không hợp lệ: ${bad.maHang}`);
    if (
      !confirm(
        `Đẩy ${selected.length} mã bán dư (A>B) sang kế toán?\nTổng SL bán: ${qty(totalBanQty)}\n` +
          `KT xác nhận → MISA / điều chỉnh trừ phần dư đã bán.`
      )
    )
      return;
    setSaving(true);
    setSaveMsg('');
    try {
      await saveWorkspace();
      const linesPayload = selected.map((l) => ({
        maHang: l.maHang,
        ten: l.tenHang,
        dvt: l.dvt || '-',
        maVach: '',
        qtyDeXuat: l.qtyBan,
        qtyHeThong: l.slHeThong,
        loai: 'ban_du_thieu_ton',
        status: 'cho_xac_nhan',
        source: 'ban_du',
        note:
          l.note.trim() ||
          `Bán dư A>B: dư ${qty(l.chenhLech)}, tồn sổ ${qty(l.slHeThong)}, thực tế ${qty(l.slThucTe)}, SL bán ${qty(l.qtyBan)}`,
      }));
      const res = await fetch('/api/adjustments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store,
          pin: pin.trim(),
          currentUser: userName,
          sessionId,
          lines: linesPayload,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không đẩy được');
      setSaveMsg(`✅ Đã đẩy ${json.data?.length || linesPayload.length} dòng sang /ke-toan (chờ xác nhận).`);
      setAuditKey((k) => k + 1);
    } catch (e: unknown) {
      setSaveMsg('❌ ' + ((e as Error)?.message || 'Lỗi đẩy KT'));
    }
    setSaving(false);
  };

  const exportExcel = () => {
    if (!selected.length) return alert('Chưa chọn mã nào.');
    const rows = selected.map((l, i) => ({
      STT: i + 1,
      'Mã hàng': l.maHang,
      'Tên hàng': l.tenHang,
      ĐVT: l.dvt,
      'Tồn sổ (đợt)': l.slHeThong,
      'SL thực tế': l.slThucTe,
      'Chênh dư': l.chenhLech,
      'SL bán': l.qtyBan,
      'Ghi chú': l.note || 'Bán phần dư (A>B) để khớp điều chỉnh',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'BanDuThieuTon');
    const label = displayStoreName(store) || store || 'kho';
    downloadWorkbook(wb, `Ban_du_thieu_ton_${label}_${sessionId || 'dot'}.xlsx`);
  };

  return (
    <div className="card border-0 shadow-sm rounded-4 p-3 p-md-4 mb-4">
      <div className="alert alert-info small mb-3">
        <strong>Ứng viên</strong> = đã kiểm và <em>thực tế (A) &gt; tồn sổ (B)</em> — kể cả còn tồn sổ &gt; 0.
        Tick mã cần bán → SL bán mới điền (mặc định = dư). <strong>Chưa tick = chưa bán</strong> (ô SL bán trống «—»).
        Sau <strong>Lưu</strong>, báo cáo / phân tích / cấn trừ / K9 / Excel / MISA trừ đúng mã đã chọn. Trang này tải{' '}
        <em>số gốc</em>. Không sửa số đếm gốc.
      </div>

      <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
        <div className="fw-bold">
          Ứng viên: {lines.length} mã · Đã chọn: {selected.length} · Tổng SL bán:{' '}
          <span className="text-primary">{qty(totalBanQty)}</span>
        </div>
        {loadedAt && (
          <span className="small text-muted">Đã lưu: {new Date(loadedAt).toLocaleString('vi-VN')}</span>
        )}
      </div>

      <div className="d-flex flex-wrap gap-2 mb-3">
        <input
          className="form-control form-control-sm"
          style={{ maxWidth: 280 }}
          placeholder="Lọc mã / tên / ghi chú…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button className="btn btn-outline-secondary btn-sm fw-bold" disabled={readOnly || !lines.length} onClick={() => selectAll(true)}>
          Chọn hết
        </button>
        <button className="btn btn-outline-secondary btn-sm" disabled={readOnly} onClick={() => selectAll(false)}>
          Bỏ chọn
        </button>
        <button className="btn btn-primary btn-sm fw-bold" disabled={saving || readOnly} onClick={saveWorkspace}>
          💾 Lưu lựa chọn
        </button>
        <button className="btn btn-success btn-sm fw-bold" disabled={saving || readOnly || !selected.length} onClick={pushToKeToan}>
          Đẩy sang kế toán
        </button>
        <button className="btn btn-outline-dark btn-sm fw-bold" disabled={!selected.length} onClick={exportExcel}>
          📥 Excel phiếu bán
        </button>
        <a className="btn btn-outline-primary btn-sm fw-bold" href="/misa-adjust">
          → MISA điều chỉnh
        </a>
      </div>

      {saveMsg && <div className="small mb-2">{saveMsg}</div>}

      {lines.length === 0 ? (
        <div className="text-muted">Không có mã A &gt; B (dư hàng) trong phạm vi lọc hiện tại.</div>
      ) : (
        <div className="table-responsive" style={{ maxHeight: 480, overflowY: 'auto' }}>
          <table className="table table-sm table-hover align-middle mb-0">
            <thead className="table-light sticky-top">
              <tr>
                <th style={{ width: 40 }}></th>
                <th>Mã</th>
                <th>Tên</th>
                <th className="text-end">Tồn sổ</th>
                <th className="text-end">Thực tế</th>
                <th className="text-end">Dư</th>
                <th className="text-end" style={{ minWidth: 100 }}>
                  SL bán
                </th>
                <th>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.maHang} className={l.selected ? 'table-success' : 'table-light text-muted'}>
                  <td>
                    <input
                      type="checkbox"
                      className="form-check-input"
                      checked={l.selected}
                      disabled={readOnly}
                      onChange={(e) => toggleSelect(l.maHang, e.target.checked)}
                      title={l.selected ? 'Bỏ bán' : 'Chọn bán'}
                    />
                  </td>
                  <td className="small">
                    <strong className={l.selected ? '' : 'text-muted'}>{l.maHang}</strong>
                    <div className="d-flex flex-wrap gap-1 mt-1">
                      {l.selected ? (
                        <span className="badge text-bg-success">Đã chọn bán</span>
                      ) : (
                        <span className="badge text-bg-light border">Chưa bán</span>
                      )}
                      {l.thieuTon ? (
                        <span className="badge text-bg-warning">Thiếu tồn</span>
                      ) : (
                        <span className="badge text-bg-secondary">Còn tồn sổ</span>
                      )}
                      {l.ngoaiDanhMuc ? (
                        <span className={`badge ${catalogBadge(true).className}`}>{catalogBadge(true).label}</span>
                      ) : null}
                    </div>
                  </td>
                  <td className="small">{l.tenHang}</td>
                  <td className="text-end text-muted">{qty(l.slHeThong)}</td>
                  <td className="text-end">{qty(l.slThucTe)}</td>
                  <td className="text-end text-primary fw-bold">+{qty(l.chenhLech)}</td>
                  <td>
                    {l.selected ? (
                      <input
                        type="number"
                        className="form-control form-control-sm text-end"
                        min={0}
                        step="any"
                        disabled={readOnly}
                        value={l.qtyBan || ''}
                        placeholder="SL bán"
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const n = raw === '' ? 0 : Number(String(raw).replace(',', '.'));
                          patchLine(l.maHang, {
                            qtyBan: Number.isFinite(n) ? n : 0,
                            selected: true,
                          });
                        }}
                      />
                    ) : (
                      <span className="form-control form-control-sm text-end text-muted bg-light border-0 user-select-none">
                        —
                      </span>
                    )}
                  </td>
                  <td>
                    <input
                      className="form-control form-control-sm"
                      disabled={readOnly || !l.selected}
                      placeholder={l.selected ? 'Lý do bán…' : '—'}
                      value={l.selected ? l.note : ''}
                      onChange={(e) => patchLine(l.maHang, { note: e.target.value })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sessionId && (
        <div className="mt-4">
          <AuditTrailPanel
            store={store}
            pin={pin}
            userName={userName}
            sessionId={sessionId}
            entityType="surplus_sale_workspace"
            title="Nhật ký lưu bán dư"
            refreshKey={auditKey}
          />
        </div>
      )}
    </div>
  );
}
