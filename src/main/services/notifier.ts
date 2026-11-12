import { Notification } from 'electron';
import type { NotificationSettings } from '../../shared/model';
import type { FocusDb } from '../db';

export type NotificationKind = 'limits' | 'focus' | 'summaries' | 'safety';

/**
 * Local desktop notifications (native Windows toasts). Nothing is sent to any
 * external notification service. Respects the user's categories and quiet hours,
 * and de-duplicates via the notification log.
 */
export class Notifier {
  constructor(private readonly db: FocusDb, private readonly settings: () => NotificationSettings) {}

  notify(kind: NotificationKind, title: string, body: string, dedupeKey?: string): void {
    const s = this.settings();
    if (!s.enabled || !s.categories[kind]) return;
    if (inQuietHours(s, new Date())) return;
    if (dedupeKey && !this.db.claimNotification(dedupeKey, Date.now())) return;
    if (!Notification.isSupported()) return;
    new Notification({ title, body, silent: false }).show();
  }
}

export function inQuietHours(s: NotificationSettings, now: Date): boolean {
  if (!s.quietHours.enabled) return false;
  const m = now.getHours() * 60 + now.getMinutes();
  const { start, end } = s.quietHours;
  return start <= end ? m >= start && m < end : m >= start || m < end;
}
