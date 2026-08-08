/**
 * وُصلة — Dispatch Container
 *
 * حاوية ربط (Composition Root) تجمع:
 * - مستودع Supabase الحقيقي
 * - خدمة الخرائط (OSRM/Mapbox)
 * - طبقة الذكاء الاصطناعي (Matching, Fraud, Predictions)
 *
 * وتنتج: AIDispatchEngine جاهز للاستخدام + DispatchSweep دوري
 */

import { AIDispatchEngine, type AIDispatchRepository, type AIGeoService } from "@waslah/application/dispatch/ai-dispatch.js";
import { DispatchSweep, type SweepRepository } from "@waslah/application/dispatch/dispatch-sweep.js";
import { AIMatchingEngine } from "@waslah/infrastructure/ai/matching.js";
import { FraudDetectionSystem } from "@waslah/infrastructure/ai/fraud.js";
import { AIPredictions } from "@waslah/infrastructure/ai/predictions.js";
import { getAdminClient } from "@waslah/infrastructure/supabase/client.js";

// ============================================================
// Supabase repository adapter
// ============================================================

export class SupabaseDispatchRepository implements AIDispatchRepository, SweepRepository {
  private db = getAdminClient();

  // ---- AIDispatchRepository ----

  async findNearbyDrivers(params: {
    lat: number; lng: number; radiusKm: number; serviceType: string;
    limit: number; requireSubscription: boolean; cityId: string; genderPref?: string;
  }) {
    const { data, error } = await this.db.rpc("nearby_drivers", {
      _lat: params.lat,
      _lng: params.lng,
      _radius_km: params.radiusKm,
      _service_type: params.serviceType,
      _limit: params.limit,
      _require_subscription: params.requireSubscription,
      _city_id: params.cityId || null,
      _gender_pref: params.genderPref || null,
    });

    if (error) {
      console.error("[dispatch-repo] nearby_drivers error:", error.message);
      return [];
    }

    return (data ?? []).map((d: any) => ({
      driverId: d.driver_id,
      telegramId: d.telegram_id,
      fullName: d.full_name,
      distanceKm: d.distance_km ?? 99,
      etaMinutes: Math.ceil((d.distance_km ?? 99) * 2),
      ratingAvg: d.rating_avg ?? 5,
      acceptanceRate: d.acceptance_rate ?? 1,
      totalTrips: d.total_trips ?? 0,
      isSubscribed: true,
      preferredAreas: [],
      activeServiceMode: "both" as const,
    }));
  }

  async getDriverLocations(driverIds: string[]) {
    if (driverIds.length === 0) return [];
    const { data } = await this.db
      .from("drivers")
      .select("id, last_lat, last_lng")
      .in("id", driverIds);
    return (data ?? [])
      .filter((d: any) => d.last_lat != null && d.last_lng != null)
      .map((d: any) => ({ driverId: d.id, lat: d.last_lat, lng: d.last_lng }));
  }

  async createOffers(rideId: string, driverIds: string[], expiresAt: Date) {
    if (driverIds.length === 0) return;
    const rows = driverIds.map(driverId => ({
      ride_id: rideId,
      driver_id: driverId,
      expires_at: expiresAt.toISOString(),
      wave: 1,
    }));
    await this.db.from("ride_offers").insert(rows);
  }

  async updateRideStatus(rideId: string, status: string, wave: number) {
    await this.db
      .from("rides")
      .update({ status, dispatch_wave: wave, updated_at: new Date().toISOString() })
      .eq("id", rideId);
  }

  async setSuggestedFare(rideId: string, fare: number, surge: number, etaMinutes: number) {
    await this.db
      .from("rides")
      .update({
        suggested_fare: fare,
        surge_multiplier: surge,
        route_duration_min: etaMinutes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", rideId);
  }

  async getPendingBatchJobs() {
    const { data } = await this.db
      .from("rides")
      .select("id, pickup_lat, pickup_lng, service_type, city_id")
      .eq("status", "requested")
      .limit(20);
    return (data ?? []).map((r: any) => ({
      rideId: r.id,
      pickupLat: r.pickup_lat,
      pickupLng: r.pickup_lng,
      serviceType: r.service_type,
      cityId: r.city_id,
    }));
  }

  async recordFraudCheck(entityId: string, riskScore: number, riskLevel: string) {
    await this.db.from("audit_log").insert({
      actor: `rider:${entityId}`,
      action: "fraud.check",
      subject_type: "rider",
      subject_id: entityId,
      details: { riskScore, riskLevel },
    });
  }

  // ---- SweepRepository ----

  async claimDueOffers(limit: number) {
    const { data } = await this.db.rpc("claim_due_offers", { _limit: limit });
    return (data ?? []).map((o: any) => ({
      offerId: o.offer_id,
      rideId: o.ride_id,
      driverId: o.driver_id,
      wave: o.wave ?? 1,
      distanceKm: o.distance_km,
      etaMinutes: o.eta_minutes,
    }));
  }

  async getOfferContext(offerId: string) {
    const { data } = await this.db
      .from("ride_offers")
      .select(`
        driver:drivers(telegram_id, status, availability),
        ride:rides(status, pickup_label, dropoff_label, suggested_fare)
      `)
      .eq("id", offerId)
      .maybeSingle();
    if (!data) return null;
    const driver = Array.isArray(data.driver) ? data.driver[0] : data.driver;
    const ride = Array.isArray(data.ride) ? data.ride[0] : data.ride;
    return {
      driverTelegramId: driver?.telegram_id,
      driverStatus: driver?.status,
      driverAvailability: driver?.availability,
      rideStatus: ride?.status,
      pickupLabel: ride?.pickup_label,
      dropoffLabel: ride?.dropoff_label,
      suggestedFare: ride?.suggested_fare,
    };
  }

  async expireStaleRides(olderThanSeconds: number) {
    const { data } = await this.db.rpc("expire_stale_rides", {
      _older_than_seconds: olderThanSeconds,
    });
    return (data ?? []).map((r: any) => ({
      rideId: r.ride_id,
      riderTelegramId: r.rider_telegram_id,
    }));
  }

  async getSuspiciousRides(limit: number) {
    // Rides stuck in dispatching for > 2 min with no driver — likely spam
    const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
    const { data } = await this.db
      .from("rides")
      .select("id, rider_id, service_type")
      .eq("status", "dispatching")
      .lt("created_at", cutoff)
      .limit(limit);
    const riderIds = [...new Set((data ?? []).map((r: any) => r.rider_id))];
    const { data: riders } = riderIds.length
      ? await this.db.from("riders").select("id, telegram_id").in("id", riderIds)
      : { data: [] };
    const riderMap = new Map((riders ?? []).map((r: any) => [r.id, r.telegram_id]));
    return (data ?? []).map((r: any) => ({
      rideId: r.id,
      riderId: r.rider_id,
      riderTelegramId: riderMap.get(r.rider_id) ?? 0,
      serviceType: r.service_type,
    }));
  }

  async getHotZones(limit: number) {
    // Simplified: return placeholder zones. In production, aggregate from rides
    return [];
  }

  async notifyDriver(telegramId: number, message: string, buttons?: unknown[]) {
    // Injected via telegram service — placeholder returns true
    console.log(`[dispatch] → driver ${telegramId}: ${message.slice(0, 60)}...`);
    return true;
  }

  async notifyRider(telegramId: number, message: string, buttons?: unknown[]) {
    console.log(`[dispatch] → rider ${telegramId}: ${message.slice(0, 60)}...`);
    return true;
  }

  async pruneProcessedUpdates() {
    const cutoff = new Date(Date.now() - 24 * 3600_000).toISOString();
    await this.db.from("telegram_processed_updates").delete().lt("processed_at", cutoff);
  }
}

// ============================================================
// Geo service (OSRM distance matrix)
// ============================================================

export class OSRMGeoService implements AIGeoService {
  constructor(private baseUrl = "https://router.project-osrm.org") {}

  async etaMatrix(origin: { lat: number; lng: number }, destinations: Array<{ lat: number; lng: number }>) {
    if (destinations.length === 0) return [];
    const coords = [
      `${origin.lng},${origin.lat}`,
      ...destinations.map(d => `${d.lng},${d.lat}`),
    ].join(";");

    try {
      const res = await fetch(`${this.baseUrl}/table/v1/driving/${coords}?annotations=duration,distance`);
      const data = await res.json();
      const durations = data.durations?.[0] ?? [];
      const distances = data.distances?.[0] ?? [];
      return destinations.map((_, i) => ({
        minutes: Math.round((durations[i + 1] ?? 0) / 60),
        km: (distances[i + 1] ?? 0) / 1000,
      }));
    } catch {
      return destinations.map(() => ({ minutes: 15, km: 5 }));
    }
  }

  async getTraffic(cityName: string, zone: string) {
    return { level: "normal" as const, description: "حركة مرور عادية" };
  }
}

// ============================================================
// Composition root
// ============================================================

export function buildDispatchSystem(options?: { ai?: boolean }) {
  const useAI = options?.ai !== false;
  const repo = new SupabaseDispatchRepository();
  const geo = new OSRMGeoService();

  const engine = new AIDispatchEngine({
    repo,
    geo,
    ai: useAI ? new AIMatchingEngine() : undefined,
    fraud: useAI ? new FraudDetectionSystem() : undefined,
    predictions: useAI ? new AIPredictions() : undefined,
  });

  const sweep = new DispatchSweep(repo, engine, {
    batchLimit: 200,
    staleAfterSeconds: 420,
    enableFraudScreening: useAI,
    enableProactiveRepositioning: useAI,
  });

  return { engine, sweep, repo };
}

export type DispatchSystem = ReturnType<typeof buildDispatchSystem>;