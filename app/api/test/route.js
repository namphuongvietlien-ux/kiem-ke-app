import { NextResponse } from 'next/server';

// Chỉ cho biết biến môi trường đã có hay chưa, không bao giờ trả giá trị thật.
export async function GET() {
  return NextResponse.json({
    hasSupabaseUrl: Boolean(process.env.SUPABASE_URL),
    hasSupabaseSecretKey: Boolean(process.env.SUPABASE_SECRET_KEY),
    hasAdminSyncToken: Boolean(process.env.ADMIN_SYNC_TOKEN),
    // Chỉ cần cho lệnh đồng bộ từ Google Sheets
    hasGoogleClientEmail: Boolean(process.env.GOOGLE_CLIENT_EMAIL),
    hasGooglePrivateKey: Boolean(process.env.GOOGLE_PRIVATE_KEY),
    hasSpreadsheetId: Boolean(process.env.SPREADSHEET_ID || process.env.GOOGLE_SHEET_ID),
  });
}
