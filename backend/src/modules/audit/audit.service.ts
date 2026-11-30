import { DbClient, query } from '../../db/index.js';

export interface AuditInput {
  correlationId?: string;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValues?: unknown;
  newValues?: unknown;
  ipAddress?: string | null;
}

export async function recordAudit(input: AuditInput, client?: DbClient): Promise<void> {
  const exec = client ? client.query : query;
  await exec(
    `INSERT INTO audit_logs (correlation_id, actor_id, actor_role, action, entity_type, entity_id, old_values, new_values, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
    [
      input.correlationId || null,
      input.actorId || null,
      input.actorRole || null,
      input.action,
      input.entityType,
      input.entityId || null,
      input.oldValues ? JSON.stringify(input.oldValues) : null,
      input.newValues ? JSON.stringify(input.newValues) : null,
      input.ipAddress || null,
    ]
  );
}

export interface NotificationInput {
  userId?: string | null;
  targetRole?: string | null;
  title: string;
  message: string;
  severity?: 'info' | 'success' | 'warning' | 'error';
  link?: string | null;
}

export async function createNotification(input: NotificationInput, client?: DbClient): Promise<void> {
  const exec = client ? client.query : query;
  await exec(
    `INSERT INTO notifications (user_id, target_role, title, message, severity, link)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      input.userId || null,
      input.targetRole || null,
      input.title,
      input.message,
      input.severity || 'info',
      input.link || null,
    ]
  );
}
