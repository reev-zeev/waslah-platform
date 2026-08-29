/**
 * وُصلة — Broadcast Container (Composition Root)
 *
 * يجمع مستودع Supabase الحقيقي مع مرسِل تيليجرام المخصّص (بوت السائق أو بوت العميل)
 * ويُنتج BroadcastService جاهزاً للبث من لوحة الإدارة.
 *
 * المرسِل: نُمرّر TelegramBot مناسب لكل فئة حتى تصدر الرسالة من البوت المتوقَّع
 * (السائقون يستلمون من بوت السائق، العملاء من بوت العميل).
 */

import {
  type BroadcastAudience,
  type BroadcastRepository,
  BroadcastService,
} from "@waslah/application/broadcast/index.js";
import { getAdminClient } from "@waslah/infrastructure/supabase/client.js";
import type { TelegramBot } from "@waslah/infrastructure/telegram/index.js";

// ============================================================
// Supabase broadcast repository
// ============================================================

export class SupabaseBroadcastRepository implements BroadcastRepository {
  // lazy: لا يُنشأ العميل إلا عند أول استدعاء، فلا يفشل البناء إن لم تُهيّأ Supabase بعد.
  private _db: ReturnType<typeof getAdminClient> | null = null;
  private db() {
    if (!this._db) this._db = getAdminClient();
    return this._db;
  }

  async getRecipients(audience: BroadcastAudience, city: string | null): Promise<number[]> {
    const { data, error } = await this.db().rpc("broadcast_recipients", {
      _audience: audience,
      _city: city ?? null,
    });
    if (error) {
      console.error("[broadcast-repo] getRecipients error:", error.message);
      return [];
    }
    return (data ?? []).map((row: any) => Number(row.telegram_id));
  }

  async listCities(): Promise<Array<{ city: string; usersCount: number }>> {
    const { data, error } = await this.db().rpc("active_cities");
    if (error) {
      console.error("[broadcast-repo] listCities error:", error.message);
      return [];
    }
    return (data ?? []).map((row: any) => ({
      city: row.city as string,
      usersCount: Number(row.users_count),
    }));
  }

  /** تبديل تفضيل استقبال البث لمستخدم (يستدعي RPC آمن). */
  async setOptIn(telegramId: number, optIn: boolean): Promise<boolean> {
    const { data, error } = await this.db().rpc("set_broadcast_opt_in", {
      _telegram_id: telegramId,
      _opt_in: optIn,
    });
    if (error) {
      console.error("[broadcast-repo] setOptIn error:", error.message);
      return false;
    }
    return Boolean(data);
  }

  async logBroadcast(params: {
    actorTelegramId: number;
    audience: BroadcastAudience;
    city: string | null;
    message: string;
    totalRecipients: number;
    delivered: number;
    failed: number;
  }): Promise<void> {
    const { error } = await this.db().from("broadcasts").insert({
      actor_telegram_id: params.actorTelegramId,
      audience: params.audience,
      city: params.city,
      message: params.message,
      total_recipients: params.totalRecipients,
      delivered: params.delivered,
      failed: params.failed,
      status: "completed",
    });
    if (error) console.error("[broadcast-repo] logBroadcast error:", error.message);

    // أثر تدقيق مستقل
    try {
      await this.db()
        .from("audit_log")
        .insert({
          actor: `admin:${params.actorTelegramId}`,
          action: "broadcast",
          subject_type: params.audience,
          details: {
            city: params.city,
            total: params.totalRecipients,
            delivered: params.delivered,
            failed: params.failed,
          },
        });
    } catch (e) {
      // أثر التدقيق لا يعطّل العمل
    }
  }
}

// ============================================================
// Migrator: تطبيق الهجرة داخل الاختبارات (اختياري)
// ============================================================

/** غلاف مرسِل يفوض إلى TelegramBot الحقيقي. */
export class TelegramBroadcastSender {
  constructor(private bot: TelegramBot) {}

  async send(chatId: number, text: string): Promise<boolean> {
    return this.bot.sendMessage({ chatId, text, parseMode: "HTML" });
  }
}

export function buildBroadcastService(
  driverBot: TelegramBot,
  riderBot: TelegramBot,
  options?: { batchSize?: number; batchDelayMs?: number },
): { drivers: BroadcastService; riders: BroadcastService; repo: SupabaseBroadcastRepository } {
  const repo = new SupabaseBroadcastRepository();
  const drivers = new BroadcastService(repo, new TelegramBroadcastSender(driverBot), options);
  const riders = new BroadcastService(repo, new TelegramBroadcastSender(riderBot), options);
  return { drivers, riders, repo };
}
