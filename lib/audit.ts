import { db } from '@/lib/supabase';

export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'submit'
  | 'confirm'
  | 'reject'
  | 'upload'
  | 'save_workspace'
  | 'correct_stock'
  | 'undo_correct_stock';

export type AuditEntity =
  | 'count'
  | 'offset_workspace'
  | 'adjust_line'
  | 'stock'
  | 'surplus_sale_workspace'
  | 'recount_override';

export async function writeAudit(opts: {
  sessionId: number;
  entityType: AuditEntity;
  entityId: string | number;
  action: AuditAction;
  actor: string;
  actorRole?: string;
  before?: unknown;
  after?: unknown;
  note?: string;
}) {
  const { error } = await db()
    .from('audit_log')
    .insert({
      session_id: opts.sessionId,
      entity_type: opts.entityType,
      entity_id: String(opts.entityId),
      action: opts.action,
      actor: (opts.actor || '').trim() || 'unknown',
      actor_role: opts.actorRole || 'admin',
      before_data: opts.before ?? null,
      after_data: opts.after ?? null,
      note: opts.note || null,
    });
  if (error) {
    // Không chặn nghiệp vụ chính nếu log lỗi — vẫn ghi console
    console.error('audit_log insert failed:', error.message);
  }
}

export function actorRoleFromName(name: string): string {
  const n = name.trim().toLowerCase();
  if (n === 'phuong') return 'admin';
  if (n === 'admin') return 'viewer';
  if (n.includes('ketoan') || n.includes('kế toán') || n === 'kt') return 'ketoan';
  return 'user';
}
