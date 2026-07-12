import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { systemSettings } from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, key))
    .limit(1);
  if (!row) return fallback;
  return row.value as T;
}

export async function setSetting(
  key: string,
  value: unknown,
  updatedBy = 'system',
): Promise<void> {
  await db
    .insert(systemSettings)
    .values({ key, value, updatedBy, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value, updatedBy, updatedAt: new Date() },
    });

  await logAudit({
    eventType: 'system_setting_changed',
    entityType: 'system_setting',
    // system_settings keys aren't uuids; audit entity_id is uuid — use a
    // stable namespace uuid and put the key in metadata.
    entityId: '00000000-0000-0000-0000-00000000c0f6',
    actor: updatedBy,
    newValue: { key, value },
  });
}

/** Global kill switch: pauses autopilot, monitoring cadence, and experiments. */
export async function isAutopilotPaused(): Promise<boolean> {
  return getSetting<boolean>('autopilot_paused', false);
}
