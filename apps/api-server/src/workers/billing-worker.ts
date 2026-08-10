/**
 * وُصلة — Billing Worker (عامل الفوترة الدورية)
 *
 * جدولة تشغيل نظام التجديد المتكرر للاشتراكات:
 * - كل 6 ساعات: فحص الاشتراكات المنتهية خلال 3 أيام
 * - إنشاء فواتير التجديد (VAT 15%)
 * - محاولة الدفع التلقائي بالوسيلة المحفوظة
 * - إنهاء الاشتراكات غير المجددة
 */

import { buildFinancialSystem } from "../lib/financial-container.js";

export interface BillingWorkerConfig {
  intervalMs?: number;
  runOnStart?: boolean;
  logEachCycle?: boolean;
}

export class BillingWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly system: ReturnType<typeof buildFinancialSystem>;

  constructor(private config: BillingWorkerConfig = {}) {
    this.system = buildFinancialSystem({});
  }

  get subscriptionService() {
    return this.system.subscriptionService;
  }

  get invoiceService() {
    return this.system.invoiceService;
  }

  start(): void {
    if (this.timer) return;

    const interval = this.config.intervalMs ?? 6 * 3600_000; // every 6h
    this.timer = setInterval(() => this.tick(), interval);
    console.log(`🧾 Billing Worker started (every ${interval / 3600_000}h)`);

    if (this.config.runOnStart !== false) {
      void this.tick();
    }
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;

    const started = Date.now();
    try {
      const result = await this.system.subscriptionService.processRenewals();
      if (result.ok) {
        const r = result.value;
        console.log(
          `[billing-worker] due=${r.due} renewed=${r.renewed} ` +
            `charged=${r.charged} expired=${r.expired} took=${Date.now() - started}ms`,
        );
      } else {
        console.error("[billing-worker] renewal sweep failed:", result.error.message);
      }
    } catch (error) {
      console.error("[billing-worker] cycle failed:", error);
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      console.log("🧾 Billing Worker stopped");
    }
  }
}

export function startWorker(): BillingWorker {
  const worker = new BillingWorker({
    intervalMs: 6 * 3600_000,
    logEachCycle: true,
  });
  worker.start();
  return worker;
}

if (import.meta.main) {
  startWorker();
}
