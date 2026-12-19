'use client';

import React, { useEffect, useMemo, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import * as XLSX from 'xlsx';
import ReportWorkbench from '@/components/ReportWorkbench';
import ToolNav from '@/components/ToolNav';
import AuditTrailPanel from '@/components/AuditTrailPanel';
import { findOffsetPairs, type OffsetPair } from '@/lib/offset-match';
import { money, qty } from '@/lib/analysis-stats';
import { buildMoneyVarRows, sumMoneyVariance } from '@/lib/money-variance';
import { catalogBadge } from '@/lib/catalog-filter';
import { productKindBadge } from '@/lib/product-kind';
import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ExportSessionInfo } from '@/lib/export-report';

type PairStatus = 'suggested' | 'accepted' | 'rejected';

type SavedPair = {
  id: string;
  maDu: string;
  maThieu: string;
  status: PairStatus;
  note?: string;
};

export default function CanTruPage() {
  return (
    <ReportWorkbench
      title="Cấn trừ / nghi bán nhầm mã"
      subtitle="OK = chọn cặp vào báo cáo cấn trừ (KT). Số kiểm kê thực tế upload MISA riêng. Sau OK xuất danh sách còn recheck."
    >
      {({
        enriched,
        store,
        session,
        sessionId,
        pin,
        userName,
        readOnly,
        accountingEditor,
        pinOptional,
        nghiVanByMa,
      }) => (
        <>
          <ToolNav current="/can-tru" />
          <CanTruBody
            enriched={enriched}
            store={store}
            session={session}
            sessionId={sessionId}
            pin={pin}
            userName={userName}
            readOnly={readOnly || accountingEditor}
            pinOptional={pinOptional}
            nghiVanByMa={nghiVanByMa}
          />
        </>
      )}
    </ReportWorkbench>
  );
}

function CanTruBody({
  enriched,
  store,
  session,
  sessionId,
  pin,
  userName,
  readOnly,
  pinOptional,
  nghiVanByMa,
}: {
  enriched: EnrichedReportRow[];
  store: string;
  session: ExportSessionInfo | null;
  sessionId: number | null;
  pin: string;
  userName: string;
  readOnly: boolean;
  pinOptional: boolean;
  nghiVanByMa: Record<string, string>;
}) {
  const [minScore, setMinScore] = useState(0.35);
  const [filter, setFilter] = useState('');
  const [moneyFilter, setMoneyFilter] = useState('');
  const [pairStatus, setPairStatus] = useState<Record<string, PairStatus>>({});
  const [pairNotes, setPairNotes] = useState<Record<string, string>>({});
  const [saveMsg, setSaveMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);

  const moneyRows = useMemo(() => buildMoneyVarRows(enriched), [enriched]);
  const pairs = useMemo(() => findOffsetPairs(enriched, { minScore }), [enriched, minScore]);

  // Khi có cặp mới từ thuật toán, mặc định suggested nếu chưa có status
  useEffect(() => {
    if (!pairs.length) return;
    setPairStatus((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const p of pairs) {
        if (!next[p.id]) {
          next[p.id] = 'suggested';
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pairs]);

  // Tải workspace đã lưu khi có báo cáo + PIN + session
  useEffect(() => {
    if (!enriched.length || !store || !sessionId) return;
    if (!pinOptional && !pin.trim()) return;
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams({ store, pin: pin.trim(), sessionId: String(sessionId), user: userName });
        const res = await fetch(`/api/offset-workspace?${qs}`);
        const json = await res.json();
        if (cancelled || !json.success || !json.exists) return;
        const pl = json.payload || {};
        if (typeof pl.minScore === 'number') setMinScore(pl.minScore);
        const statuses: Record<string, PairStatus> = {};
        const notes: Record<string, string> = {};
        for (const p of (pl.pairs || []) as SavedPair[]) {
          if (p?.id && p.status) statuses[p.id] = p.status;
          if (p?.id && p.note) notes[p.id] = p.note;
        }
        if (Object.keys(statuses).length) setPairStatus((prev) => ({ ...statuses, ...prev }));
        if (Object.keys(notes).length) setPairNotes(notes);
        setLoadedAt(json.updatedAt || null);
        setSaveMsg(
          `Đã tải bản lưu ${json.updatedAt ? new Date(json.updatedAt).toLocaleString('vi-VN') : ''} (bởi ${json.updatedBy || '—'}).`
        );
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enriched.length, store, pin, sessionId, pinOptional, userName]);

  const acceptedOffsetValue = useMemo(() => {
    let v = 0;
    for (const p of pairs) {
      const st = pairStatus[p.id] || 'suggested';
      if (st !== 'accepted' && st !== 'suggested') continue;
      // Tổng "có thể cấn trừ" ưu tiên cặp đã chấp nhận; nếu chưa chọn thì cộng gợi ý
      if (st === 'accepted' && p.offsetValue != null) v += p.offsetValue;
    }
    const anyAccepted = pairs.some((p) => pairStatus[p.id] === 'accepted');
    if (!anyAccepted) {
      v = 0;
      for (const p of pairs) {
        if ((pairStatus[p.id] || 'suggested') === 'rejected') continue;
        if (p.offsetValue != null) v += p.offsetValue;
      }
    }
    return v;
  }, [pairs, pairStatus]);

  const moneyTotals = useMemo(
    () => sumMoneyVariance(moneyRows, acceptedOffsetValue),
    [moneyRows, acceptedOffsetValue]
  );

  /** Mã đã nằm trong cặp OK (phần SL đã “gán” cấn trừ) */
  const acceptedPairs = useMemo(
    () => pairs.filter((p) => (pairStatus[p.id] || 'suggested') === 'accepted'),
    [pairs, pairStatus]
  );

  /**
   * Còn recheck sau cấn trừ: mã lệch chưa nằm trong cặp OK,
   * hoặc còn dư lệch sau khi trừ offsetQty của cặp OK.
   */
  const recheckAfterOffset = useMemo(() => {
    const coveredQty = new Map<string, number>(); // maHang → SL đã cấn (tuyệt đối)
    for (const p of acceptedPairs) {
      coveredQty.set(p.surplus.maHang, (coveredQty.get(p.surplus.maHang) || 0) + p.offsetQty);
      coveredQty.set(p.shortage.maHang, (coveredQty.get(p.shortage.maHang) || 0) + p.offsetQty);
    }
    const out: {
      maHang: string;
      tenHang: string;
      nhom: string;
      slLechGoc: number;
      slDaCanTru: number;
      slConLai: number;
      donGia: number | null;
      lechTienCon: number | null;
      ngoaiDanhMuc: boolean;
      trangThai: string;
    }[] = [];
    for (const r of moneyRows) {
      const covered = coveredQty.get(r.maHang) || 0;
      const absGoc = Math.abs(r.slLech);
      const con = Math.max(0, absGoc - covered);
      if (con < 0.0005) continue;
      const sign = r.slLech >= 0 ? 1 : -1;
      const slConLai = sign * con;
      out.push({
        maHang: r.maHang,
        tenHang: r.tenHang,
        nhom: r.nhom,
        slLechGoc: r.slLech,
        slDaCanTru: covered,
        slConLai,
        donGia: r.donGia,
        lechTienCon: r.donGia != null ? slConLai * r.donGia : null,
        ngoaiDanhMuc: r.ngoaiDanhMuc,
        trangThai: r.trangThai,
      });
    }
    out.sort((a, b) => Math.abs(b.slConLai) - Math.abs(a.slConLai));
    return out;
  }, [moneyRows, acceptedPairs]);

  const visiblePairs = useMemo(() => {
    const t = filter.trim().toLowerCase();
    return pairs.filter((p) => {
      const st = pairStatus[p.id] || 'suggested';
      if (st === 'rejected' && !t) return false; // ẩn từ chối trừ khi đang lọc
      if (!t) return true;
      return (
        p.surplus.maHang.toLowerCase().includes(t) ||
        p.shortage.maHang.toLowerCase().includes(t) ||
        p.surplus.tenHang.toLowerCase().includes(t) ||
        p.shortage.tenHang.toLowerCase().includes(t) ||
        st.includes(t)
      );
    });
  }, [pairs, filter, pairStatus]);

  const visibleMoney = useMemo(() => {
    const t = moneyFilter.trim().toLowerCase();
    if (!t) return moneyRows;
    return moneyRows.filter(
      (r) =>
        r.maHang.toLowerCase().includes(t) ||
        r.tenHang.toLowerCase().includes(t) ||
        r.nhom.toLowerCase().includes(t)
    );
  }, [moneyRows, moneyFilter]);

  const setStatus = (id: string, status: PairStatus) => {
    setPairStatus((prev) => ({ ...prev, [id]: status }));
  };

  const buildPayload = () => ({
    minScore,
    pairs: pairs.map((p) => ({
      id: p.id,
      maDu: p.surplus.maHang,
      maThieu: p.shortage.maHang,
      status: pairStatus[p.id] || 'suggested',
      note: pairNotes[p.id] || '',
      offsetQty: p.offsetQty,
      offsetValue: p.offsetValue,
      score: p.score,
    })),
    moneySnapshot: {
      duongTien: moneyTotals.duongTien,
      amTien: moneyTotals.amTien,
      canTruToiDa: moneyTotals.canTruToiDa,
      canTruDaChon: moneyTotals.canTruDaChon,
    },
    savedAt: new Date().toISOString(),
  });

  const saveWorkspace = async () => {
    if (!store || !pin.trim()) return alert('Cần kho + PIN (ô phía trên).');
    if (!sessionId && !session?.id) return alert('Chưa chọn đợt kiểm kê.');
    setSaving(true);
    setSaveMsg('');
    try {
      const res = await fetch('/api/offset-workspace', {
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
      setSaveMsg(`✅ Đã lưu vào database (${new Date(json.updatedAt || Date.now()).toLocaleString('vi-VN')}).`);
    } catch (e: any) {
      setSaveMsg('❌ ' + (e?.message || 'Lỗi lưu'));
    }
    setSaving(false);
  };

  /** Đẩy báo cáo cấn trừ (cặp OK) sang KT — không phải file tồn thực tế MISA */
  const pushToKeToan = async () => {
    if (!acceptedPairs.length) return alert('Chưa có cặp nào bấm OK. OK = đưa vào báo cáo cấn trừ cho KT.');
    if (!pin.trim() || !sessionId) return alert('Cần PIN + đợt.');
    setSaving(true);
    setSaveMsg('');
    try {
      const lines: Record<string, unknown>[] = [];
      for (const p of acceptedPairs) {
        const noteBase = pairNotes[p.id] || p.reasons.join('; ');
        lines.push({
          maHang: p.surplus.maHang,
          ten: p.surplus.tenHang,
          dvt: p.surplus.dvt || '-',
          maVach: '',
          qtyDeXuat: p.offsetQty,
          qtyHeThong: Math.abs(Number(p.surplus.chenhLech) || 0),
          maHangLienQuan: p.shortage.maHang,
          loai: 'can_tru_du',
          status: 'cho_xac_nhan',
          source: 'can_tru',
          note: `BC cấn trừ (dư): SL cấn ${p.offsetQty} với ${p.shortage.maHang}. ${noteBase}`,
        });
        lines.push({
          maHang: p.shortage.maHang,
          ten: p.shortage.tenHang,
          dvt: p.shortage.dvt || '-',
          maVach: '',
          qtyDeXuat: p.offsetQty,
          qtyHeThong: Math.abs(Number(p.shortage.chenhLech) || 0),
          maHangLienQuan: p.surplus.maHang,
          loai: 'can_tru_thieu',
          status: 'cho_xac_nhan',
          source: 'can_tru',
          note: `BC cấn trừ (thiếu): SL cấn ${p.offsetQty} với ${p.surplus.maHang}. ${noteBase}`,
        });
      }
      const res = await fetch('/api/adjustments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store,
          pin: pin.trim(),
          currentUser: userName,
          sessionId,
          lines,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Không đẩy được');
      setSaveMsg(
        `✅ Đã gửi ${(json.data || []).length} dòng báo cáo cấn trừ → KT (chờ xác nhận). Số kiểm kê thực tế vẫn upload ở trang MISA.`
      );
    } catch (e: any) {
      setSaveMsg('❌ ' + (e?.message || 'Lỗi đẩy KT'));
    }
    setSaving(false);
  };

  const exportCanTruReport = () => {
    if (!acceptedPairs.length) return alert('Chưa có cặp OK để xuất báo cáo cấn trừ.');
    const wb = XLSX.utils.book_new();
    const rows = acceptedPairs.map((p) => ({
      'Mã dư': p.surplus.maHang,
      'Tên dư': p.surplus.tenHang,
      'SL lệch dư': p.surplus.chenhLech,
      'Mã thiếu': p.shortage.maHang,
      'Tên thiếu': p.shortage.tenHang,
      'SL lệch thiếu': p.shortage.chenhLech,
      'SL cấn trừ': p.offsetQty,
      'GT cấn trừ': p.offsetValue ?? '',
      'Đơn giá dư': p.surplus.giaVon ?? '',
      'Đơn giá thiếu': p.shortage.giaVon ?? '',
      'Ghi chú': pairNotes[p.id] || p.reasons.join('; '),
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'BaoCaoCanTru');
    XLSX.writeFile(wb, `BaoCaoCanTru_${store || 'kho'}_${session?.name || 'dot'}.xlsx`.replace(/\s+/g, '_'));
  };

  const exportRecheck = () => {
    if (!recheckAfterOffset.length) {
      return alert('Không còn mã lệch sau các cặp OK — hoặc chưa có dữ liệu lệch.');
    }
    const wb = XLSX.utils.book_new();
    const rows = recheckAfterOffset.map((r) => ({
      'Mã hàng': r.maHang,
      'Tên hàng': r.tenHang,
      Nhóm: r.nhom,
      'Danh mục': r.ngoaiDanhMuc ? 'Ngoài DM' : 'Trong DM',
      'Trạng thái': r.trangThai,
      'SL lệch gốc': r.slLechGoc,
      'SL đã cấn trừ (OK)': r.slDaCanTru,
      'SL còn lại cần recheck': r.slConLai,
      'Đơn giá': r.donGia ?? '',
      'Tiền còn lại ±': r.lechTienCon ?? '',
      'Nghi vấn': nghiVanByMa[r.maHang] || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'ConRecheck');
    XLSX.writeFile(wb, `ConRecheck_${store || 'kho'}_${session?.name || 'dot'}.xlsx`.replace(/\s+/g, '_'));
  };

  const exportAll = () => {
    const wb = XLSX.utils.book_new();
    const moneySheet = moneyRows.map((r) => ({
      'Mã hàng': r.maHang,
      'Tên hàng': r.tenHang,
      Nhóm: r.nhom,
      'Loại hàng':
        r.productKind === 'thuoc_vattu'
          ? 'Thuốc / vật tư'
          : r.productKind === 'hang_hoa'
            ? 'Hàng hóa'
            : 'Khác',
      'Danh mục': r.ngoaiDanhMuc ? 'Ngoài DM' : 'Trong DM',
      'SL lệch': r.slLech,
      'Đơn giá': r.donGia ?? '',
      'Lệch tiền (+/−)': r.lechTien ?? '',
      'Trạng thái': r.trangThai,
      'Nghi vấn': nghiVanByMa[r.maHang] || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(moneySheet), 'LechTien');

    const sum = [
      ['Tổng dương tiền (dư)', moneyTotals.duongTien],
      ['Tổng âm tiền (thiếu)', moneyTotals.amTien],
      ['Trần cấn trừ (min dương/âm)', moneyTotals.canTruToiDa],
      ['Cấn trừ theo cặp OK', moneyTotals.canTruDaChon],
      ['Số cặp OK', acceptedPairs.length],
      ['Số mã còn recheck', recheckAfterOffset.length],
      ['Số mã có giá', moneyTotals.coGia],
      ['Số mã thiếu giá', moneyTotals.thieuGia],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), 'TongHopTien');

    const pairSheet = pairs.map((p) => ({
      Điểm: Math.round(p.score * 100),
      Trạng_thái: pairStatus[p.id] || 'suggested',
      'Mã dư': p.surplus.maHang,
      'Tên dư': p.surplus.tenHang,
      'Đơn giá dư': p.surplus.giaVon ?? '',
      'Lệch tiền dư': p.surplus.giaTriLech ?? '',
      'Mã thiếu': p.shortage.maHang,
      'Tên thiếu': p.shortage.tenHang,
      'Đơn giá thiếu': p.shortage.giaVon ?? '',
      'Lệch tiền thiếu': p.shortage.giaTriLech != null ? -Math.abs(p.shortage.giaTriLech) : '',
      'SL cấn trừ': p.offsetQty,
      'GT cấn trừ': p.offsetValue ?? '',
      'Ghi chú': pairNotes[p.id] || '',
      'Lý do': p.reasons.join('; '),
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pairSheet), 'CanTru');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        recheckAfterOffset.map((r) => ({
          'Mã hàng': r.maHang,
          'Tên': r.tenHang,
          'SL còn lại': r.slConLai,
          'Tiền còn lại': r.lechTienCon ?? '',
          'Nghi vấn': nghiVanByMa[r.maHang] || '',
        }))
      ),
      'ConRecheck'
    );
    XLSX.writeFile(wb, `CanTru_${store || 'kho'}_${session?.name || 'dot'}.xlsx`.replace(/\s+/g, '_'));
  };

  if (!enriched.length) {
    return (
      <div className="alert alert-light border fw-bold text-muted">
        Chọn kho và đợt — báo cáo tự tải với tài khoản admin / Ketoan. Phuong nhập PIN rồi bấm Tải báo cáo.
      </div>
    );
  }

  return (
    <>
      <div className="alert alert-info border-0 shadow-sm rounded-4 small mb-3">
        <div className="fw-bold mb-1">Luồng làm việc</div>
        <ol className="mb-0 ps-3">
          <li>
            <strong>OK</strong> trên cặp dư↔thiếu = chọn vào <em>báo cáo cấn trừ</em> cho kế toán (không đổi số đếm
            trong app, không tự upload MISA).
          </li>
          <li>
            <strong>Upload tồn thực tế</strong> lên phần mềm bán hàng: trang <a href="/misa-adjust">MISA</a> — lấy số
            kiểm kê thực tế từ DB đợt. Mã dư hàng thiếu tồn (tồn sổ ≈ 0): trang{' '}
            <a href="/ban-du">Bán dư thiếu tồn</a>.
          </li>
          <li>
            Sau khi chọn OK: xuất <em>còn recheck</em> (lệch còn lại) để KT cân đối / báo cáo thuế.
          </li>
        </ol>
      </div>

      {/* SUMPRODUCT tiền */}
      <div className="row g-3 mb-3">
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100 border-start border-primary border-4">
            <div className="small text-muted">Σ Dương tiền (dư × giá)</div>
            <div className="fs-4 fw-bold text-primary">{money(moneyTotals.duongTien)}</div>
            <div className="small text-muted">SUMPRODUCT lệch &gt; 0</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100 border-start border-danger border-4">
            <div className="small text-muted">Σ Âm tiền (thiếu × giá)</div>
            <div className="fs-4 fw-bold text-danger">{money(moneyTotals.amTien)}</div>
            <div className="small text-muted">SUMPRODUCT |lệch| khi lệch &lt; 0</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100 border-start border-success border-4">
            <div className="small text-muted">Có thể cấn trừ (trần)</div>
            <div className="fs-4 fw-bold text-success">{money(moneyTotals.canTruToiDa)}</div>
            <div className="small text-muted">= MIN(dương, âm)</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="card border-0 shadow-sm rounded-4 p-3 h-100">
            <div className="small text-muted">Cặp OK / còn recheck</div>
            <div className="fs-4 fw-bold">
              {acceptedPairs.length} / {recheckAfterOffset.length}
            </div>
            <div className="small text-muted">
              GT cặp OK {money(moneyTotals.canTruDaChon)} · {moneyTotals.coGia} mã có giá
            </div>
          </div>
        </div>
      </div>

      <div className="d-flex flex-wrap gap-2 mb-3 align-items-center">
        <button className="btn btn-primary fw-bold" disabled={saving || readOnly} onClick={saveWorkspace}>
          {saving ? 'Đang lưu…' : '💾 Lưu DB'}
        </button>
        <button className="btn btn-success fw-bold" onClick={exportCanTruReport}>
          Xuất BC cấn trừ (OK)
        </button>
        <button className="btn btn-outline-danger fw-bold" onClick={exportRecheck}>
          Xuất còn recheck ({recheckAfterOffset.length})
        </button>
        <button className="btn btn-warning fw-bold text-dark" disabled={saving || readOnly} onClick={pushToKeToan}>
          Gửi BC cấn trừ → KT
        </button>
        <a className="btn btn-outline-primary fw-bold" href="/misa-adjust">
          Upload thực tế → MISA
        </a>
        <a className="btn btn-outline-secondary fw-bold" href="/ke-toan">
          Trang KT
        </a>
        <button className="btn btn-outline-success fw-bold" onClick={exportAll}>
          Xuất Excel đủ sheet
        </button>
        {loadedAt && (
          <span className="small text-muted">Bản DB: {new Date(loadedAt).toLocaleString('vi-VN')}</span>
        )}
        {saveMsg && <span className="small fw-bold">{saveMsg}</span>}
      </div>

      {/* Bảng lệch tiền */}
      <div className="card border-0 shadow-sm rounded-4 p-3 mb-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <h5 className="fw-bold mb-0">Lệch tiền theo mã</h5>
          <input
            className="form-control"
            style={{ maxWidth: 280 }}
            placeholder="Lọc mã / tên / nhóm…"
            value={moneyFilter}
            onChange={(e) => setMoneyFilter(e.target.value)}
          />
        </div>
        <div className="small text-muted mb-2">
          Hiện đủ {visibleMoney.length} mã lệch (SL + tiền) trong phạm vi lọc phía trên — cuộn để xem hết.
        </div>
        <div className="table-responsive" style={{ maxHeight: 560 }}>
          <table className="table table-sm table-hover align-middle mb-0">
            <thead className="table-light sticky-top">
              <tr>
                <th>Mã</th>
                <th>Tên</th>
                <th>DM</th>
                <th>Loại</th>
                <th>Nhóm</th>
                <th className="text-end">SL lệch</th>
                <th className="text-end">Đơn giá</th>
                <th className="text-end">Lệch tiền (+/−)</th>
              </tr>
            </thead>
            <tbody>
              {visibleMoney.map((r) => {
                const dm = catalogBadge(r.ngoaiDanhMuc);
                const kind = productKindBadge(r.productKind);
                return (
                <tr key={r.maHang}>
                  <td>
                    <strong className="text-primary">{r.maHang}</strong>
                  </td>
                  <td className="small">{r.tenHang}</td>
                  <td>
                    <span className={`badge ${dm.className}`}>{dm.label}</span>
                  </td>
                  <td>
                    <span className={`badge ${kind.className}`}>{kind.label}</span>
                  </td>
                  <td className="small">{r.nhom}</td>
                  <td className={`text-end fw-bold ${r.slLech >= 0 ? 'text-primary' : 'text-danger'}`}>
                    {qty(r.slLech)}
                  </td>
                  <td className="text-end small">{r.donGia != null ? money(r.donGia) : '—'}</td>
                  <td
                    className={`text-end fw-bold ${
                      (r.lechTien ?? 0) >= 0 ? 'text-primary' : 'text-danger'
                    }`}
                  >
                    {r.lechTien == null ? '—' : money(r.lechTien)}
                  </td>
                </tr>
                );
              })}
            </tbody>
            <tfoot className="table-light fw-bold">
              <tr>
                <td colSpan={6}>
                  Tổng {visibleMoney.length} mã (các dòng có giá)
                </td>
                <td className="text-end text-muted">—</td>
                <td className="text-end">
                  <span className="text-primary">+{money(moneyTotals.duongTien)}</span>
                  {' / '}
                  <span className="text-danger">−{money(moneyTotals.amTien)}</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Cặp cấn trừ */}
      <div className="row g-3 mb-3">
        <div className="col-md-4">
          <label className="small text-muted mb-1">Ngưỡng điểm cặp (≥ {(minScore * 100).toFixed(0)})</label>
          <input
            type="range"
            className="form-range"
            min={20}
            max={80}
            value={Math.round(minScore * 100)}
            onChange={(e) => setMinScore(Number(e.target.value) / 100)}
          />
        </div>
        <div className="col-md-8">
          <label className="small text-muted mb-1">Lọc cặp</label>
          <input
            className="form-control"
            placeholder="Mã / tên…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      <div className="table-responsive border rounded-4 bg-white shadow-sm mb-4">
        <table className="table table-hover align-middle mb-0">
          <thead className="table-light sticky-top">
            <tr>
              <th>Điểm</th>
              <th>Dư (+)</th>
              <th></th>
              <th>Thiếu (−)</th>
              <th>Cấn trừ</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {visiblePairs.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center text-muted py-4">
                  Không có cặp. Hạ ngưỡng điểm hoặc kiểm tra giá/tên.
                </td>
              </tr>
            ) : (
              visiblePairs.map((p) => (
                <PairRow
                  key={p.id}
                  pair={p}
                  status={pairStatus[p.id] || 'suggested'}
                  note={pairNotes[p.id] || ''}
                  onStatus={(s) => setStatus(p.id, s)}
                  onNote={(n) => setPairNotes((prev) => ({ ...prev, [p.id]: n }))}
                  readOnly={readOnly}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {recheckAfterOffset.length > 0 && (
        <div className="card border-0 shadow-sm rounded-4 p-3 mb-4">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <h5 className="fw-bold mb-0">Còn recheck sau các cặp OK ({recheckAfterOffset.length})</h5>
            <button type="button" className="btn btn-sm btn-outline-danger fw-bold" onClick={exportRecheck}>
              Xuất Excel
            </button>
          </div>
          <p className="small text-muted mb-2">
            Lệch còn lại sau khi trừ SL đã gán cấn trừ ở cặp OK — dùng để KT cân đối / nghĩ hướng báo cáo thuế.
          </p>
          <div className="small text-muted mb-1">Đủ {recheckAfterOffset.length} mã còn lệch — không cắt danh sách.</div>
          <div className="table-responsive" style={{ maxHeight: 420 }}>
            <table className="table table-sm table-hover mb-0">
              <thead className="table-light sticky-top">
                <tr>
                  <th>Mã</th>
                  <th>Tên</th>
                  <th className="text-end">Lệch gốc</th>
                  <th className="text-end">Đã cấn</th>
                  <th className="text-end">Còn lại</th>
                  <th className="text-end">Tiền còn</th>
                </tr>
              </thead>
              <tbody>
                {recheckAfterOffset.map((r) => (
                  <tr key={r.maHang}>
                    <td>
                      <strong className="text-primary">{r.maHang}</strong>
                    </td>
                    <td className="small">{r.tenHang}</td>
                    <td className="text-end">{qty(r.slLechGoc)}</td>
                    <td className="text-end text-success">{qty(r.slDaCanTru)}</td>
                    <td className={`text-end fw-bold ${r.slConLai >= 0 ? 'text-primary' : 'text-danger'}`}>
                      {qty(r.slConLai)}
                    </td>
                    <td className="text-end small">{money(r.lechTienCon)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AuditTrailPanel
        store={store}
        pin={pin}
        userName={userName}
        sessionId={sessionId}
        title="Nhật ký dấu vết (cấn trừ / sửa liên quan đợt)"
      />
    </>
  );
}

function PairRow({
  pair: p,
  status,
  note,
  onStatus,
  onNote,
  readOnly = false,
}: {
  pair: OffsetPair;
  status: PairStatus;
  note: string;
  onStatus: (s: PairStatus) => void;
  onNote: (n: string) => void;
  readOnly?: boolean;
}) {
  return (
    <tr className={status === 'accepted' ? 'table-success' : status === 'rejected' ? 'table-secondary' : ''}>
      <td>
        <span
          className={`badge ${p.score >= 0.55 ? 'bg-success' : p.score >= 0.4 ? 'bg-warning text-dark' : 'bg-secondary'}`}
        >
          {(p.score * 100).toFixed(0)}
        </span>
      </td>
      <td>
        <strong className="text-primary">{p.surplus.maHang}</strong>
        <div className="small">{p.surplus.tenHang}</div>
        <div className="small text-muted">
          SL +{qty(p.surplus.chenhLech)} · giá {p.surplus.giaVon != null ? money(p.surplus.giaVon) : '—'} · tiền{' '}
          <strong className="text-primary">{money(p.surplus.giaTriLech)}</strong>
        </div>
      </td>
      <td className="text-center text-muted fw-bold">↔</td>
      <td>
        <strong className="text-danger">{p.shortage.maHang}</strong>
        <div className="small">{p.shortage.tenHang}</div>
        <div className="small text-muted">
          SL {qty(p.shortage.chenhLech)} · giá {p.shortage.giaVon != null ? money(p.shortage.giaVon) : '—'} · tiền{' '}
          <strong className="text-danger">
            {p.shortage.giaTriLech != null ? money(-Math.abs(p.shortage.giaTriLech)) : '—'}
          </strong>
        </div>
      </td>
      <td>
        <div className="fw-bold">SL {qty(p.offsetQty)}</div>
        <div className="small text-success">{p.offsetValue != null ? money(p.offsetValue) : '—'}</div>
        <ul className="small mb-0 ps-3">
          {p.reasons.slice(0, 2).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </td>
      <td style={{ minWidth: 160 }}>
        <div className="btn-group btn-group-sm mb-1">
          <button
            type="button"
            className={`btn ${status === 'accepted' ? 'btn-success' : 'btn-outline-success'}`}
            title="Đưa vào báo cáo cấn trừ (KT)"
            disabled={readOnly}
            onClick={() => onStatus('accepted')}
          >
            OK
          </button>
          <button
            type="button"
            className={`btn ${status === 'suggested' ? 'btn-secondary' : 'btn-outline-secondary'}`}
            title="Chưa quyết"
            disabled={readOnly}
            onClick={() => onStatus('suggested')}
          >
            ?
          </button>
          <button
            type="button"
            className={`btn ${status === 'rejected' ? 'btn-danger' : 'btn-outline-danger'}`}
            title="Loại khỏi BC cấn trừ"
            disabled={readOnly}
            onClick={() => onStatus('rejected')}
          >
            ✕
          </button>
        </div>
        <input
          className="form-control form-control-sm"
          placeholder="Ghi chú…"
          value={note}
          disabled={readOnly}
          onChange={(e) => onNote(e.target.value)}
        />
      </td>
    </tr>
  );
}
