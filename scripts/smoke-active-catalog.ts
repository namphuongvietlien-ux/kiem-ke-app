/**
 * Cổng mã đang theo dõi: tracked + public.products.is_active.
 * Chạy: npx --yes tsx scripts/smoke-active-catalog.ts
 */
import { catalogCodeKey, isCatalogPickable, stoppedCatalogMessage } from '../lib/catalog-active';

let failed = 0;

function check(name: string, ok: boolean) {
  if (ok) {
    console.log(`ok  ${name}`);
    return;
  }
  failed += 1;
  console.error(`FAIL  ${name}`);
}

check('active web + tracked stays pickable', isCatalogPickable(true, true));
check('no web row + tracked stays pickable', isCatalogPickable(true, null));
check('web is_active false is blocked', !isCatalogPickable(true, false));
check('tracked false stays blocked even if web active', !isCatalogPickable(false, true));
check('tracked false and no web row stays blocked', !isCatalogPickable(false, null));
check('code key ignores case and space', catalogCodeKey('  blp1001 ') === 'BLP1001');
check(
  'stopped message names the product',
  stoppedCatalogMessage('BLP1001', 'BA LÔ CỬA TRƯỚC') === 'Mã ngừng theo dõi — không kiểm kê: BA LÔ CỬA TRƯỚC'
);

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log('all checks passed');
