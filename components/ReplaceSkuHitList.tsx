'use client';

import {
  formatMoneyVnd,
  formatQtyLabel,
  type CountStatus,
  type EnrichedSearchHit,
} from '@/lib/search-replace-labels';

type Hit = Omit<Partial<EnrichedSearchHit>, 'catalogKind'> & {
  maHang: string;
  ten?: string;
  maVach?: string;
  dvt?: string;
  catalogKind?: string;
};

function statusBadgeClass(status: CountStatus | undefined, catalogKind?: string): string {
  if (catalogKind === 'out' || status === 'ngoai_dm') return 'bg-warning text-dark';
  switch (status) {
    case 'chua_kiem':
      return 'bg-secondary';
    case 'thieu':
      return 'bg-danger';
    case 'du':
      return 'bg-primary';
    case 'khop':
      return 'bg-success';
    case 'khong_ton':
      return 'bg-light text-muted border';
    default:
      return 'bg-light text-muted border';
  }
}

export default function ReplaceSkuHitList({
  hits,
  searching,
  query,
  onPick,
}: {
  hits: Hit[];
  searching: boolean;
  query: string;
  onPick: (hit: Hit) => void;
}) {
  return (
    <ul className="list-group mb-3">
      {hits.map((h) => {
        const enriched = h.status != null || h.ton != null || h.daKiem != null || h.giaBan != null;
        return (
          <li
            key={h.maHang}
            className="list-group-item list-group-item-action py-3"
            style={{ cursor: 'pointer' }}
            onClick={() => onPick(h)}
          >
            <div className="d-flex flex-wrap align-items-start gap-2 mb-1">
              <strong className="text-primary">{h.ten}</strong>
              {h.catalogKind === 'out' && (
                <span className="badge bg-warning text-dark">Ngoài DM</span>
              )}
              {h.statusLabel && h.catalogKind !== 'out' && (
                <span className={`badge ${statusBadgeClass(h.status, h.catalogKind)}`}>
                  {h.statusLabel}
                </span>
              )}
            </div>
            <small className="text-muted d-block">
              {h.maHang} · ĐVT {h.dvt || '-'}
              {h.maVach ? ` · MV ${h.maVach}` : ''}
            </small>
            {enriched && (
              <small className="d-block mt-1" style={{ lineHeight: 1.45 }}>
                <span className="me-2">
                  Tồn: <strong>{formatQtyLabel(h.ton)}</strong>
                </span>
                <span className="me-2">
                  Đã kiểm: <strong>{formatQtyLabel(h.daKiem)}</strong>
                  {h.countRows != null && h.countRows > 0 ? (
                    <span className="text-muted"> ({h.countRows} lượt)</span>
                  ) : null}
                </span>
                <span>
                  Giá bán: <strong>{formatMoneyVnd(h.giaBan)}</strong>
                </span>
              </small>
            )}
          </li>
        );
      })}
      {!searching && query.trim().length >= 2 && hits.length === 0 && (
        <li className="list-group-item text-muted">Không tìm thấy trong danh mục.</li>
      )}
    </ul>
  );
}
