/**
 * وُصلة — Broadcast Service (البث الجماعي)
 *
 * يرسل رسالة من لوحة الإدارة إلى فئة محدّدة (سائقون / عملاء) ضمن نطاق
 * مدينة معيّنة أو كل المدن، مع احترام تفضيل المستخدم (broadcast_opt_in).
 *
 * مبادئ:
 * - الإرسال بدفعات وبتأخير لتفادي حدود تيليجرام وضمان الوصول التدريجي.
 * - التدقيق: كل حملة تُسجَّل مع عدّادات التسليم والفشل.
 * - الذرّية النسبية: لا نتراجع عن المُرسَل، لكن نُسجّل الفشل لكل مستلم.
 * - قابل للاختبار: المستودع والمرسِل قابلان للحقن.
 */

import { type Result, failure, success } from "@waslah/shared/result/index.js";

export type BroadcastAudience = "drivers" | "riders";

export interface BroadcastRepository {
  /** جلب معرّفات تيليجرام للمستلمين (تحترم الانسحاب والنشاط). */
  getRecipients(audience: BroadcastAudience, city: string | null): Promise<number[]>;
  /** تسجيل الحملة + الأثر. */
  logBroadcast(params: {
    actorTelegramId: number;
    audience: BroadcastAudience;
    city: string | null;
    message: string;
    totalRecipients: number;
    delivered: number;
    failed: number;
  }): Promise<void>;
  /** قائمة المدن النشطة (لعرضها في لوحة الإدارة). */
  listCities(): Promise<Array<{ city: string; usersCount: number }>>;
}

export interface BroadcastSender {
  /** إرسال رسالة لمحادثة واحدة. يعيد true عند النجاح. */
  send(chatId: number, text: string): Promise<boolean>;
}

export interface BroadcastOptions {
  batchSize?: number;
  batchDelayMs?: number;
  /** حدّ السرعة لتفادي اختناق تيليجرام. */
  rateLimitPerSecond?: number;
}

const DEFAULTS = {
  batchSize: 25,
  batchDelayMs: 1000,
  rateLimitPerSecond: 30,
};

export class BroadcastService {
  constructor(
    private repo: BroadcastRepository,
    private sender: BroadcastSender,
    options: BroadcastOptions = {},
  ) {
    this.batchSize = options.batchSize ?? DEFAULTS.batchSize;
    this.batchDelayMs = options.batchDelayMs ?? DEFAULTS.batchDelayMs;
    this.minIntervalMs = options.rateLimitPerSecond ? Math.ceil(1000 / options.rateLimitPerSecond) : 0;
  }

  private batchSize: number;
  private batchDelayMs: number;
  private minIntervalMs: number;

  /**
   * تنفيذ حملة بث.
   * يعيد ملخّص النتيجة. لا يرمي استثناء؛ الفشل الجزئي مُسجَّل في العدّادات.
   */
  async send(params: {
    actorTelegramId: number;
    audience: BroadcastAudience;
    city: string | null;
    message: string;
  }): Promise<Result<{ totalRecipients: number; delivered: number; failed: number }>> {
    const message = params.message?.trim();
    if (!message) {
      return failure("empty_message", "نص الرسالة فارغ");
    }
    if (params.audience !== "drivers" && params.audience !== "riders") {
      return failure("invalid_audience", "الفئة غير صحيحة");
    }

    const recipients = await this.repo.getRecipients(params.audience, params.city);

    let delivered = 0;
    let failed = 0;

    for (let i = 0; i < recipients.length; i += this.batchSize) {
      const batch = recipients.slice(i, i + this.batchSize);
      // أرسل كل دفعة بالتوازي المحدود، مع احترام حدّ السرعة داخل الدفعة
      const results = await this.sendBatch(batch, message);
      for (const ok of results) {
        if (ok) delivered++;
        else failed++;
      }
      // تأخير بين الدفعات (إلّا الأخيرة)
      if (i + this.batchSize < recipients.length && this.batchDelayMs > 0) {
        await sleep(this.batchDelayMs);
      }
    }

    await this.repo.logBroadcast({
      actorTelegramId: params.actorTelegramId,
      audience: params.audience,
      city: params.city,
      message,
      totalRecipients: recipients.length,
      delivered,
      failed,
    });

    return success({ totalRecipients: recipients.length, delivered, failed });
  }

  private async sendBatch(batch: number[], message: string): Promise<boolean[]> {
    const results: boolean[] = [];
    let lastSend = 0;
    for (const chatId of batch) {
      const now = Date.now();
      const wait = this.minIntervalMs - (now - lastSend);
      if (wait > 0) await sleep(wait);
      lastSend = Date.now();
      try {
        const ok = await this.sender.send(chatId, message);
        results.push(ok);
      } catch {
        results.push(false);
      }
    }
    return results;
  }

  /** قائمة المدن المتاحة للبث (لعرضها في لوحة الإدارة). */
  async listCities(): Promise<Array<{ city: string; usersCount: number }>> {
    return this.repo.listCities();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
