/**
 * وُصلة — Payment Retry Worker (عامل إعادة محاولة الدفع)
 *
 * يعالج المدفوعات المعلقة/المعالجة التي فشلت مؤقتاً:
 * - يجد العمليات التي استحقت إعادة المحاولة (next_retry_at <= now)
 * - يطبق قفل ذرّي (claimForRetry) لمنع التزامن
 * - يعيد استدعاء البوابة بنفس المرجعية (idempotency)
 * - يحدد الجدولة القادمة بتراجع أسّي أو يتوقف نهائياً
 *
 * يعمل بتردد قابل للتكوين (افتراضي كل 60 ثانية).
 */

import { buildFinancialSystem } from "../lib/financial-container.js";

export interface RetryWorkerConfig {
  intervalMs?: number;
  runOnStart?: boolean;
  logEachCycle?: boolean;
  batchLimit?: number;
}

export class PaymentRetryWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly system: ReturnType<typeof buildFinancialSystem>;

  constructor(private config: RetryWorkerConfig = {}) {
    this.system = buildFinancialSystem({});
  }

  get paymentService() {
    return this.system.paymentService;
  }

  get retryEngine() {
    return this.system.retryEngine;
  }

  start(): void {
    if (this.timer) return;
    const interval = this.config.intervalMs ?? 60_000;
    this.timer = setInterval(() => this.tick(), interval);
    console.log(`🔁 Payment Retry Worker started (every ${interval / 1000}s)`);
    if (this.config.runOnStart !== false) void this.tick();
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const started = Date.now();
    try {
      await this.system.processDueRetries(this.config.batchLimit ?? 50);
      if (this.config.logEachCycle) {
        console.log(`[retry-worker] cycle done in ${Date.now() - started}ms`);
      }
    } catch (error) {
      console.error("[payment-retry-worker] cycle failed:", error);
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      console.log("🔁 Payment Retry Worker stopped");
    }
  }
}

export function startWorker(): PaymentRetryWorker {
  const worker = new PaymentRetryWorker({
    intervalMs: 60_000,
    logEachCycle: true,
  });
  worker.start();
  return worker;
}

if (import.meta.main) {
  startWorker();
}
