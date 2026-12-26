import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyQ7Zone, isQ7Floor2, isQ7GroundFloor } from './q7-floor';
import { bookBalancesFromLichSu, buildQ7MedicineComparison, type CountLine } from './q7-outside-medicine';

test('tầng trệt và tầng 2 không nhầm mã kệ L2xx', () => {
  assert.equal(isQ7GroundFloor('Tầng G'), true);
  assert.equal(isQ7GroundFloor('G141'), true);
  assert.equal(isQ7GroundFloor('g-146'), true);
  assert.equal(isQ7GroundFloor('Vaccin tầng G'), true);
  assert.equal(isQ7GroundFloor('Tầng trệt'), true);
  assert.equal(isQ7Floor2('L2-thuốc'), true);
  assert.equal(isQ7Floor2('Lầu 2 _ sau'), true);
  assert.equal(isQ7Floor2('L2/ L17'), true);
  assert.equal(isQ7Floor2('L213'), false);
  assert.equal(isQ7Floor2('L249 lầu 1'), false);
  assert.equal(classifyQ7Zone('L213'), 'other');
  assert.equal(classifyQ7Zone('tầng hầm'), 'other');
  assert.equal(classifyQ7Zone('Phòng mổ 234'), 'other');
  assert.equal(classifyQ7Zone(''), 'other');
});

test('tồn sổ cộng LichSu và xuất dương thành số âm', () => {
  const book = bookBalancesFromLichSu([
    ['Thời gian', 'Cửa hàng', 'Loại', 'Mã hàng', 'Tên', 'ĐVT', 'Số lượng'],
    ['1', 'Kho 269A', 'nhap', 'Fabricil', 'Fabricil', 'Chai', '10'],
    ['2', 'Kho Công Ty', 'nhap', 'Fabricil', 'Fabricil', 'Chai', '46'],
    ['3', 'Kho Công Ty', 'xuat', 'Fabricil', 'Fabricil', 'Chai', '10'],
    ['4', 'Kho Công Ty', 'xuat', 'cantrix', 'cantrix', 'Viên', '88'],
    ['5', 'Kho Công Ty', 'nhap', 'cantrix', 'cantrix', 'Viên', '100'],
    ['6', 'Kho Công Ty', 'xuat', 'cantrix', 'cantrix', 'Viên', '-12'],
  ]);
  const fabricil = book.find((row) => row.code === 'Fabricil');
  const cantrix = book.find((row) => row.code === 'cantrix');
  assert.equal(fabricil?.kho269A, 10);
  assert.equal(fabricil?.khoCongTy, 36);
  assert.equal(cantrix?.khoCongTy, 0);
});

test('khớp mã cộng trong danh mục, gần đúng và lệch đơn vị không ra số sửa', () => {
  const counts: CountLine[] = [
    { outside: true, code: '8935020300255', barcode: '8935020300255', name: 'Cantrix', unit: 'Viên', location: 'Tầng G', qty: 50 },
    { outside: false, code: 'cantrix', barcode: '', name: 'cantrix', unit: 'Viên', location: 'tầng hầm', qty: 40 },
    { outside: true, code: '5051779060011', barcode: '5051779060011', name: 'Fabricil', unit: 'Chai', location: 'Tầng G', qty: 5 },
    { outside: false, code: 'Fabricil', barcode: '', name: 'Fabricil', unit: 'Chai', location: 'L2-thuốc', qty: 37 },
    { outside: false, code: 'Fabricil', barcode: '', name: 'Fabricil', unit: 'Chai', location: 'tầng hầm', qty: 7 },
    { outside: true, code: 'Telmisartan 40', barcode: 'Telmisartan 40', name: 'Telmisartan 40mg', unit: 'Viên', location: 'L2-thuốc', qty: 30 },
    { outside: true, code: 'Levothyroxine', barcode: 'Levothyroxine', name: 'Levothyroxine 100mg', unit: 'Viên', location: 'L2-thuốc', qty: 210 },
    { outside: true, code: 'Ventolin nebules', barcode: 'Ventolin nebules', name: 'Ventolin nebules 2.5mg', unit: 'Vỉ', location: 'L2', qty: 11 },
    { outside: false, code: 'SP7181', barcode: '', name: 'Xông mũi Ventolin', unit: 'Ống', location: 'G141', qty: 5 },
    { outside: true, code: 'Cammic', barcode: 'Cammic', name: 'Cammic 250mg/ 5ml', unit: 'Ống', location: 'L2', qty: 250 },
    { outside: true, code: 'ao', barcode: 'ao', name: 'Áo noel', unit: 'Cái', location: 'Tầng G', qty: 9 },
    { outside: true, code: 'Kim bướm', barcode: 'Kim bướm', name: 'Kim bướm', unit: 'Cái', location: 'L2', qty: 950 },
    { outside: true, code: 'Ống tiêm áp suất cao', barcode: '', name: 'Ống tiêm áp suất cao', unit: 'Cái', location: 'L2', qty: 9 },
    { outside: true, code: 'Neutri', barcode: 'Neutri', name: 'Neutrivit 5000', unit: 'Chai', location: 'L2', qty: 24 },
    { outside: true, code: 'Neutrivit', barcode: 'Neutrivit', name: 'Neutrivit 5000', unit: 'Ống', location: 'G141', qty: 3 },
  ];
  const rows = buildQ7MedicineComparison({
    counts,
    catalog: [
      { code: 'cantrix', name: 'cantrix', unit: 'Viên', category: 'Hàng hóa' },
      { code: 'Fabricil', name: 'Fabricil', unit: 'Chai', category: 'Thuốc' },
      { code: 'SP7248', name: 'Telmisartran 40', unit: 'Viên', category: 'Thuốc' },
      { code: 'DV055', name: 'Levothyroxin', unit: 'Viên', category: 'Thuốc' },
      { code: 'SP7181', name: 'Xông mũi Ventolin (2.5ml & 5ml)', unit: 'Ống', category: 'Thuốc' },
      { code: 'HVTKIL0002', name: 'kim bướm', unit: 'Cái', category: 'Thuốc' },
      { code: 'ongtiemapsuatcao', name: 'ống tiêm áp suất cao', unit: 'ống', category: 'Thuốc' },
    ],
    book: [
      { code: 'cantrix', kho269A: 0, khoCongTy: 88 },
      { code: 'Fabricil', kho269A: 10, khoCongTy: 36 },
      { code: 'SP7248', kho269A: 0, khoCongTy: 30 },
      { code: 'DV055', kho269A: 10, khoCongTy: 408 },
      { code: 'SP7181', kho269A: 0, khoCongTy: 75 },
    ],
  });

  assert.equal(rows.some((row) => row.countedName === 'Áo noel'), false);
  assert.equal(rows.some((row) => row.countedName === 'Kim bướm'), false);
  assert.equal(rows.some((row) => row.countedName === 'Ống tiêm áp suất cao'), false);

  const cantrix = rows.find((row) => row.catalogCode === 'cantrix');
  assert.equal(cantrix?.ground.countedQty, 50);
  assert.equal(cantrix?.ground.diff, 50);
  assert.equal(cantrix?.ground.action, 'tang');
  assert.equal(cantrix?.other.outsideQty, 0);
  assert.equal(cantrix?.other.inCatalogQty, 40);
  assert.equal(cantrix?.other.countedQty, 40);
  assert.equal(cantrix?.other.diff, -48);
  assert.equal(cantrix?.other.action, 'giam');

  const fabricil = rows.find((row) => row.catalogCode === 'Fabricil');
  assert.equal(fabricil?.ground.diff, -5);
  assert.equal(fabricil?.other.inCatalogQty, 44);
  assert.equal(fabricil?.other.diff, 8);
  assert.equal(fabricil?.other.action, 'tang');

  const telmi = rows.find((row) => row.catalogCode === 'SP7248');
  assert.equal(telmi?.ground.action, 'chua_kiem');
  assert.equal(telmi?.other.diff, 0);
  assert.equal(telmi?.other.action, 'khop');

  const levo = rows.find((row) => row.catalogCode === 'DV055');
  assert.equal(levo?.match, 'near');
  assert.equal(levo?.other.diff, null);
  assert.equal(levo?.other.action, 'khong_sua');
  assert.equal(levo?.other.bookQty, 408);

  const ventolin = rows.find((row) => row.catalogCode === 'SP7181');
  assert.equal(ventolin?.unitMismatch, true);
  assert.equal(ventolin?.ground.inCatalogQty, 0);
  assert.equal(ventolin?.other.diff, null);

  const cammic = rows.find((row) => row.countedName.includes('Cammic'));
  assert.equal(cammic?.match, 'missing');
  assert.equal(cammic?.catalogCode, null);
  assert.equal(cammic?.other.bookQty, null);
  assert.equal(cammic?.other.action, 'khong_sua');

  const neutri = rows.filter((row) => row.countedName === 'Neutrivit 5000');
  assert.equal(neutri.length, 2);
  assert.equal(neutri.find((row) => row.countedUnit === 'Chai')?.other.outsideQty, 24);
  assert.equal(neutri.find((row) => row.countedUnit === 'Ống')?.ground.outsideQty, 3);
});
