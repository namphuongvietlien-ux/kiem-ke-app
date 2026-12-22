/**
 * Nhớ mã ngoài danh mục: parse giá + nhận diện bản ghi đã lưu.
 * Chạy: npx --yes tsx scripts/smoke-outside-remember.ts
 */
import {
  formatOutsidePrice,
  parseOutsidePrice,
  rememberedOutsideFromRpc,
} from '../lib/outside-remember';

let failed = 0;

function check(name: string, ok: boolean) {
  if (ok) {
    console.log(`ok  ${name}`);
    return;
  }
  failed += 1;
  console.error(`FAIL  ${name}`);
}

check('empty price is null', parseOutsidePrice('') === null);
check('missing price is null', parseOutsidePrice(undefined) === null);
check('negative price is rejected', parseOutsidePrice(-1) === null);
check('text price is rejected', parseOutsidePrice('abc') === null);
check('integer price parses', parseOutsidePrice('150000') === 150000);
check('comma thousands parse', parseOutsidePrice('150,000') === 150000);
check('decimal price rounds to cents', parseOutsidePrice('12.345') === 12.35);
check('zero price is allowed', parseOutsidePrice(0) === 0);

check(
  'rpc miss stays empty',
  rememberedOutsideFromRpc({ found: false }) === null
);
check(
  'rpc hit needs a saved name',
  rememberedOutsideFromRpc({ found: true, barcode: '142536', name: '' }) === null
);

const hit = rememberedOutsideFromRpc({
  found: true,
  maHang: '142536',
  barcode: '142536',
  name: 'Nệm oval 1 lớp',
  unit: 'Cái',
  size: 'M',
  price: 120000,
});
check('rpc hit recalls name', hit?.name === 'Nệm oval 1 lớp');
check('rpc hit recalls size', hit?.size === 'M');
check('rpc hit recalls price', hit?.price === 120000);
check('rpc hit keeps barcode', hit?.barcode === '142536');
check('price formats for display', formatOutsidePrice(120000).length > 0);

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log('all checks passed');
