/**
 * وُصلة — Payment Safety Layer (طبقة حماية الدفع التلقائي)
 *
 * ثلاثة مكوّنات للحماية:
 * 1. WebhookGuard      — منع إعادة التشغيل (replay) والازدواج (idempotency)
 * 2. RetryEngine        — إعادة محاولة ذكية بتراجع أسّي + تشويش
 * 3. DoubleChargeGuard  — منع التحصيل المزدوج (قفل ذرّي لكل عملية)
 *
 * تُربط داخل PaymentService لضمانات على مستوى كل عملية.
 */

import { success, failure, type Result } from "@waslah/shared/result/index.js";
import { createHash } from "node:crypto";

// ============================================================
// 1. Webhook Guard — منع إعادة التشغيل والازدواج
// ============================================================

export interface WebhookReceipt {
  eventId: string;          // معرّف الحدث الفريد (من البوابة)
  gateway: string;
  eventType: string;
  paymentId: string;
  status: string;
  receivedAt: Date;
  hash: string;             // بصمة الحمولة (تكشف إعادة إرسال نفس الحدث)
}

export interface WebhookGuardRepo {
  /** سجّل استلام حدث؛ يُرجع isDuplicate إذا سبق معالجته */
  recordWebhookReceipt(receipt: WebhookReceipt): Promise<{ isDuplicate: boolean; id: string }>;
  /** هل هذه البصمة سبق استلامها؟ */
  isReplayed(hash: string): Promise<boolean>;
  /** سجّل حدثاً تم تجاهله (مكرر) */
  recordIgnored(reason: string, eventId: string, gateway: string): Promise<void>;
}

const REPLAY_WINDOW_MS = 5 * 60_000; // قبول إعادة الإرسال خلال 5 دقائق فقط

export class WebhookGuard {
  private recentEvents = new Map<string, number>(); // hash → timestamp (ذاكرة سريعة)

  constructor(private repo: WebhookGuardRepo) {}

  /** بصمة SHA-256 للحمولة — ثابتة لنفس الحدث */
  static hashPayload(payload: unknown): string {
    const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
    return createHash("sha256").update(raw).digest("hex");
  }

  /** قبل المعالجة: قرر هل يُعالَج الحدث أم يُتجاهل كإعادة تشغيل */
  async preprocess(event: {
    gateway: string;
    eventType: string;
    paymentId: string;
    status: string;
    raw: unknown;
  }): Promise<Result<{ shouldProcess: boolean; reason?: string }>> {
    const hash = WebhookGuard.hashPayload(event.raw);
    const now = Date.now();

    // 1) نافذة زمنية في الذاكرة (سريع، يمنع طوفان إعادة الإرسال)
    const last = this.recentEvents.get(hash);
    if (last && now - last < REPLAY_WINDOW_MS) {
      await this.repo.recordIgnored("replay_rapid", hash, event.gateway);
      return success({ shouldProcess: false, reason: "replay_within_window" });
    }
    this.recentEvents.set(hash, now);
    if (this.recentEvents.size > 10_000) {
      const cutoff = now - REPLAY_WINDOW_MS;
      for (const [k, v] of this.recentEvents) if (v < cutoff) this.recentEvents.delete(k);
    }

    // 2) سجل مستمر في DB (يبقى عبر إعادة تشغيل الخادم)
    if (await this.repo.isReplayed(hash)) {
      await this.repo.recordIgnored("db_duplicate", hash, event.gateway);
      return success({ shouldProcess: false, reason: "replayed_event" });
    }

    // 3) سجّل الاستلام ذرياً (يُفحص الازدواج داخل DB)
    const receipt = await this.repo.recordWebhookReceipt({
      eventId: `${event.gateway}:${event.paymentId}:${event.status}:${hash.slice(0, 12)}`,
      gateway: event.gateway,
      eventType: event.eventType,
      paymentId: event.paymentId,
      status: event.status,
      receivedAt: new Date(),
      hash,
    });

    if (receipt.isDuplicate) {
      await this.repo.recordIgnored("atomic_duplicate", hash, event.gateway);
      return success({ shouldProcess: false, reason: "atomic_duplicate" });
    }

    return success({ shouldProcess: true });
  }
}

// ============================================================
// 2. Retry Engine — إعادة محاولة ذكية
// ============================================================

export interface RetryPolicy {
  maxAttempts: number;          // أقصى عدد محاولات
  baseDelayMs: number;          // تأخير أساسي
  maxDelayMs: number;           // سقف تأخير
  backoffFactor: number;        // معامل التراجع الأسّي
  jitterRatio: number;          // تشويش 0..1 لمنع «عاصفة الثواني»
  retryableStatuses: Set<string>; // حالات قابلة لإعادة المحاولة
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 4,               // الأصلية + 3 إعادة
  baseDelayMs: 60_000,          // دقيقة
  maxDelayMs: 30 * 60_000,      // سقف 30 دقيقة
  backoffFactor: 2,
  jitterRatio: 0.1,
  retryableStatuses: new Set(["processing", "pending", "requires_action"]),
};

export interface RetryRepo {
  createAttempt(record: {
    paymentRecordId: string;
    attemptNumber: number;
    status: string;
    errorCode?: string;
    nextRetryAt?: Date;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
  countAttempts(paymentRecordId: string): Promise<number>;
  getDueRetries(now: Date, limit?: number): Promise<Array<{
    paymentRecordId: string;
    attemptNumber: number;
    idempotencyKey: string;
    gateway: string;
    amount: number;
    purpose: string;
  }>>;
  /** حجز ذرّي لعملية قبل إعادة محاولتها (منع التزامن) */
  claimForRetry(paymentRecordId: string, attemptNumber: number): Promise<boolean>;
  markAttemptCompleted(paymentRecordId: string, attemptNumber: number): Promise<void>;
}

export class RetryEngine {
  constructor(private repo: RetryRepo, private policy: RetryPolicy = DEFAULT_RETRY_POLICY) {}

  /** تأخير المحاولة nth مع تشويش */
  delayForAttempt(attemptNumber: number): number {
    const raw = Math.min(
      this.policy.baseDelayMs * Math.pow(this.policy.backoffFactor, attemptNumber - 1),
      this.policy.maxDelayMs
    );
    const jitter = raw * (Math.random() * this.policy.jitterRatio * 2 - this.policy.jitterRatio);
    return Math.max(1_000, Math.round(raw + jitter));
  }

  canRetry(status: string, attemptNumber: number): boolean {
    return (
      attemptNumber <= this.policy.maxAttempts &&
      this.policy.retryableStatuses.has(status)
    );
  }

  /** حدد الجدولة: رقم المحاولة القادمة + التأخير، أو «استسلم» */
  planNext(status: string, currentAttempt: number): Result<{ nextAttempt: number; delayMs: number } | "give_up"> {
    const next = currentAttempt + 1;
    if (!this.canRetry(status, next)) {
      return success("give_up");
    }
    return success({ nextAttempt: next, delayMs: this.delayForAttempt(next) });
  }
}

// ============================================================
// 3. Double-Charge Guard — منع التحصيل المزدوج
// ============================================================

export interface ChargeLock {
  idempotencyKey: string;
  paymentRecordId: string;
  status: string;              // claimed | processing | settled | void
  lockedAt: Date;
  expiresAt: Date;
}

export interface DoubleChargeRepo {
  /** حجز قفل ذرّي؛ يُرجع الحالي إن كان محجوزاً */
  acquireChargeLock(key: string): Promise<{ acquired: boolean; existing?: ChargeLock }>;
  releaseChargeLock(key: string): Promise<void>;
  markSettled(key: string, paymentId: string): Promise<void>;
  isSettled(key: string): Promise<boolean>;
}

export class DoubleChargeGuard {
  private activeLocks = new Map<string, string>();

  constructor(private repo: DoubleChargeRepo) {}

  /** حاول «المطالبة» بحق تحصيل هذا المرجع — يرفض إن كان قيد التنفيذ */
  async claim(idempotencyKey: string): Promise<Result<{ lockId: string }>> {
    if (this.activeLocks.has(idempotencyKey)) {
      return failure("charge_in_progress", "عملية دفع قيد التنفيذ لهذا المرجع");
    }
    const lock = await this.repo.acquireChargeLock(idempotencyKey);
    if (!lock.acquired) {
      return failure("charge_in_progress", "عملية دفع قيد التنفيذ لهذا المرجع");
    }
    this.activeLocks.set(idempotencyKey, lock.existing?.paymentRecordId ?? idempotencyKey);
    return success({ lockId: lock.existing?.paymentRecordId ?? idempotencyKey });
  }

  async release(idempotencyKey: string): Promise<void> {
    this.activeLocks.delete(idempotencyKey);
    await this.repo.releaseChargeLock(idempotencyKey);
  }

  async isSettled(idempotencyKey: string): Promise<boolean> {
    return this.repo.isSettled(idempotencyKey);
  }
}

// واجهات الأنواع المعتمدة من الحاوية
export type WebhookGuardRepository = WebhookGuardRepo;
export type RetryRepository = RetryRepo;
export type DoubleChargeRepository = DoubleChargeRepo;