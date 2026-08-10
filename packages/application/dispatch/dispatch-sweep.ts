/**
 * وُصلة — Dispatch Sweep Worker (الموزع الدوري)
 *
 * يعمل كل ~15 ثانية ويقوم بـ:
 * 1. تسليم العروض التي حان وقتها (موجة 2/3 أو تأخير غير المشتركين)
 * 2. انتهاء صلاحية الطلبات التي لم يقبلها أحد (expiry)
 * 3. فحص الاحتيال على الطلبات المشبوهة
 * 4. إعادة توزيع استباقية بناءً على تنبؤ الطلب
 *
 * الأمان: يستخدم SKIP LOCKED لمنع تعارض العمال المتزامنين
 */

import { type Result, success } from "@waslah/shared/result/index.js";
import type { AIDispatchEngine } from "./ai-dispatch.js";

export interface SweepRepository {
  claimDueOffers(limit: number): Promise<
    Array<{
      offerId: string;
      rideId: string;
      driverId: string;
      wave: number;
      distanceKm: number | null;
      etaMinutes: number | null;
    }>
  >;
  getOfferContext(offerId: string): Promise<{
    driverTelegramId: number;
    driverStatus: string;
    driverAvailability: string;
    rideStatus: string;
    pickupLabel?: string;
    dropoffLabel?: string;
    suggestedFare?: number;
  } | null>;
  expireStaleRides(olderThanSeconds: number): Promise<Array<{ rideId: string; riderTelegramId: number }>>;
  getSuspiciousRides(
    limit: number,
  ): Promise<Array<{ rideId: string; riderId: string; riderTelegramId: number; serviceType: string }>>;
  getHotZones(limit: number): Promise<Array<{ zone: string; lat: number; lng: number; historicalDemand: number[] }>>;
  notifyDriver(telegramId: number, message: string, buttons?: unknown[]): Promise<boolean>;
  notifyRider(telegramId: number, message: string, buttons?: unknown[]): Promise<boolean>;
  pruneProcessedUpdates(): Promise<void>;
}

export interface DispatchSweepOptions {
  batchLimit?: number;
  staleAfterSeconds?: number;
  enableFraudScreening?: boolean;
  enableProactiveRepositioning?: boolean;
}

export interface DispatchSweepResult {
  delivered: number;
  considered: number;
  expired: number;
  fraudFlagged: number;
  zonesPredicted: number;
  pruned: boolean;
}

export class DispatchSweep {
  constructor(
    private repo: SweepRepository,
    private aiEngine: AIDispatchEngine,
    private options: DispatchSweepOptions = {},
  ) {}

  /**
   * Run one sweep cycle. Safe to run concurrently (SKIP LOCKED).
   */
  async run(): Promise<Result<DispatchSweepResult>> {
    const {
      batchLimit = 200,
      staleAfterSeconds = 420,
      enableFraudScreening = true,
      enableProactiveRepositioning = true,
    } = this.options;

    let delivered = 0;
    let fraudFlagged = 0;
    let zonesPredicted = 0;

    // ============ 1. Deliver due offers ============
    const due = await this.repo.claimDueOffers(batchLimit);

    for (const offer of due) {
      const ctx = await this.repo.getOfferContext(offer.offerId);
      if (!ctx) continue;
      if (ctx.driverStatus !== "approved" || ctx.driverAvailability !== "online") continue;
      if (!["requested", "dispatching"].includes(ctx.rideStatus)) continue;

      const lines = [
        "🚖 <b>طلب جديد</b>",
        `📍 الانطلاق: ${ctx.pickupLabel ?? "موقع مشارك"}`,
        `🏁 الوجهة: ${ctx.dropoffLabel ?? "يحددها العميل"}`,
      ];
      if (offer.distanceKm != null) lines.push(`📏 يبعد عنك ~${offer.distanceKm.toFixed(1)} كم`);
      if (offer.etaMinutes != null) lines.push(`⏱ وصولك المتوقع: ~${Math.round(offer.etaMinutes)} دقيقة`);
      if (ctx.suggestedFare != null) lines.push(`💰 السعر المقترح: ${ctx.suggestedFare} ر.س`);

      const ok = await this.repo.notifyDriver(ctx.driverTelegramId, lines.join("\n"), [
        [{ text: "✅ قبول", callbackData: `accept:${offer.rideId}` }],
        [{ text: "❌ تخطي", callbackData: `decline:${offer.rideId}` }],
      ]);
      if (ok) delivered++;
    }

    // ============ 2. Expire stale rides ============
    const expired = await this.repo.expireStaleRides(staleAfterSeconds);
    for (const row of expired) {
      await this.repo.notifyRider(row.riderTelegramId, "⌛️ لم نجد سائقاً متاحاً الآن. جرّب مرة أخرى بعد قليل.", [
        [{ text: "🔁 إعادة الطلب", callbackData: "new_ride" }],
      ]);
    }

    // ============ 3. Fraud screening on suspicious rides ============
    if (enableFraudScreening && this.aiEngine) {
      try {
        const suspicious = await this.repo.getSuspiciousRides(20);
        for (const ride of suspicious) {
          const result = await this.aiEngine.preDispatchFraudCheck({
            rideId: ride.rideId,
            riderId: ride.riderId,
            riderTelegramId: ride.riderTelegramId,
            cityId: "",
            cityName: "",
            pickup: { lat: 0, lng: 0 },
            serviceType: ride.serviceType as any,
          });
          if (result && result.riskScore >= 70) {
            fraudFlagged++;
            // Mark for manual review — auto-block handled by dispatch itself
          }
        }
      } catch {
        // never fail the sweep on fraud errors
      }
    }

    // ============ 4. Proactive repositioning ============
    if (enableProactiveRepositioning) {
      try {
        const zones = await this.repo.getHotZones(10);
        if (zones.length > 0) {
          const result = await this.aiEngine.proactiveFleetRepositioning({
            cityId: "default",
            zones: zones.map((z) => ({
              name: z.zone,
              lat: z.lat,
              lng: z.lng,
              historicalDemand: z.historicalDemand,
            })),
          });
          if (result.ok) {
            zonesPredicted = result.value.length;
            // In production: send repositioning alerts to drivers in adjacent zones
          }
        }
      } catch {
        // non-fatal
      }
    }

    // ============ 5. Housekeeping ============
    let pruned = false;
    try {
      await this.repo.pruneProcessedUpdates();
      pruned = true;
    } catch {
      // non-fatal
    }

    return success({
      delivered,
      considered: due.length,
      expired: expired.length,
      fraudFlagged,
      zonesPredicted,
      pruned,
    });
  }
}
