/**
 * وُصلة — Dispatch Worker (عامل التوزيع الدوري)
 *
 * جدولة تشغيل محرك التوزيع الذكي كل 15 ثانية:
 * - تسليم العروض المستحقة
 * - انتهاء صلاحية الطلبات المعلقة
 * - فحص الاحتيال
 * - إعادة التوزيع الاستباقية
 */

import { buildDispatchSystem } from "../lib/dispatch-container.js";

export interface WorkerConfig {
  intervalMs?: number;
  runOnStart?: boolean;
  logEachCycle?: boolean;
}

export class DispatchWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly system: ReturnType<typeof buildDispatchSystem>;

  constructor(private config: WorkerConfig = {}) {
    this.system = buildDispatchSystem({ ai: process.env.DISABLE_AI_DISPATCH !== "true" });
  }

  get engine() {
    return this.system.engine;
  }

  get sweep() {
    return this.system.sweep;
  }

  start(): void {
    if (this.timer) return;

    const interval = this.config.intervalMs ?? 15_000;
    this.timer = setInterval(() => this.tick(), interval);
    console.log(`🧠 Dispatch Worker started (every ${interval / 1000}s)`);

    if (this.config.runOnStart !== false) {
      void this.tick();
    }
  }

  async tick(): Promise<void> {
    if (this.running) return; // avoid overlapping cycles
    this.running = true;

    const started = Date.now();
    try {
      const result = await this.system.sweep.run();
      if (this.config.logEachCycle && result.ok) {
        const r = result.value;
        console.log(
          `[dispatch-worker] delivered=${r.delivered} considered=${r.considered} ` +
            `expired=${r.expired} fraud=${r.fraudFlagged} zones=${r.zonesPredicted} ` +
            `took=${Date.now() - started}ms`,
        );
      }
    } catch (error) {
      console.error("[dispatch-worker] cycle failed:", error);
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      console.log("🧠 Dispatch Worker stopped");
    }
  }
}

// ============================================================
// Self-contained entry point: run as standalone worker process
// ============================================================
export function startWorker(): DispatchWorker {
  const worker = new DispatchWorker({
    intervalMs: 15_000,
    logEachCycle: true,
  });
  worker.start();
  return worker;
}

if (import.meta.main) {
  startWorker();
}
