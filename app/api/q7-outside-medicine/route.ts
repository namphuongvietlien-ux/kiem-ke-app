import { NextResponse } from 'next/server';
import { fail } from '@/lib/supabase';
import { loadQ7MedicineComparison } from '@/lib/q7-outside-medicine-load';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** So thuốc ngoài danh mục Q7 với tồn sổ file kho. Chỉ đọc. */
export async function GET() {
  try {
    const payload = await loadQ7MedicineComparison();
    return NextResponse.json({ success: true, ...payload });
  } catch (err) {
    return fail(err);
  }
}
