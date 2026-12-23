/**
 * Cổng mã đang theo dõi: cột Trạng thái của Danh sách hàng hóa, rồi tracked cho mã vắng mặt.
 * Chạy: npx --yes tsx scripts/smoke-active-catalog.ts
 */
import {
  catalogCodeKey,
  catalogListBlock,
  filterPickableByListStatus,
  isCatalogPickable,
  stoppedCatalogMessage,
} from '../lib/catalog-active';
import {
  STATUS_STOPPED,
  STATUS_TRACKING,
  productListStatus,
  productListStatusCounts,
} from '../lib/product-list-status';

let failed = 0;

function check(name: string, ok: boolean) {
  if (ok) {
    console.log(`ok  ${name}`);
    return;
  }
  failed += 1;
  console.error(`FAIL  ${name}`);
}

const counts = productListStatusCounts();
check('status map has 3308 codes', counts.total === 3308);
check('status map has 3009 Đang theo dõi', counts.tracking === 3009);
check('status map has 299 Ngừng theo dõi', counts.stopped === 299);

check('B-101 is Đang theo dõi', productListStatus('B-101') === STATUS_TRACKING);
check('B-101 tracked is pickable', isCatalogPickable(true, productListStatus('b-101')));
check('LC001-1 is Ngừng theo dõi', productListStatus('LC001-1') === STATUS_STOPPED);
check('LC001-1 stays blocked even if tracked', !isCatalogPickable(true, productListStatus('LC001-1')));
check('CQTVCC0001 is Ngừng theo dõi', productListStatus('CQTVCC0001') === STATUS_STOPPED);
check('BLP1001 is absent from the status file', productListStatus('BLP1001') === null);
check('absent tracked code stays pickable', isCatalogPickable(true, productListStatus('BLP1001')));
check('absent untracked code stays blocked', !isCatalogPickable(false, null));
check('tracked false stays blocked even if file says Đang theo dõi', !isCatalogPickable(false, STATUS_TRACKING));
check('unknown status value is blocked', !isCatalogPickable(true, 'Khác'));
check('code key ignores case and space', catalogCodeKey('  blp1001 ') === 'BLP1001');
check(
  'stopped message names the product',
  stoppedCatalogMessage('BLP1001', 'BA LÔ CỬA TRƯỚC') === 'Mã ngừng theo dõi — không kiểm kê: BA LÔ CỬA TRƯỚC'
);
check('in-memory gate allows B-101', catalogListBlock('B-101') === null);
check('in-memory gate blocks LC001-1', catalogListBlock('LC001-1')?.maHang === 'LC001-1');
check(
  'in-memory search filter drops stopped SKU',
  !filterPickableByListStatus(['B-101', 'LC001-1']).has('LC001-1') &&
    filterPickableByListStatus(['B-101', 'LC001-1']).has('B-101')
);

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log('all checks passed');
