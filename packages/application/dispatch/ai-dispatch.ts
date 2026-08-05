/**
 * وُصلة — AI Dispatch Engine (محرك التوزيع الذكي المتكامل)
 *
 * يدمج محرك التوزيع الأساسي مع طبقة الذكاء الاصطناعي:
 * 1. فحص الاحتيال قبل التوزيع
 * 2. البحث عن السائقين المرشحين
 * 3. ترتيب ذكي: Batched Hungarian + AI re-ranking
 * 4. إشعار الدفع الذكي (التسعير الديناميكي + ETA)
 * 5. إعادة التوزيع التلقائية عند الرفض/الانتهاء
 * 6. تنبؤ الطلب لإعادة توزيع الأسطول استباقياً
 */

import { success, failure, type Result } from "../../packages/shared/result/index.js";
import { runBatchedMatching } from "./batched-matching.js";
import { AIMatchingEngine, defaultAIMatching } from "../../packages/infrastructure/ai/matching.js";
import { FraudDetectionSystem, defaultFraudDetection } from "../../packages/infrastructure/ai/fraud.js";
import { AIPredictions, defaultAIPredictions } from "../../packages/infrastructure/ai/predictions.js";

// ============================================================
// Types
// ============================================================

export interface AIDispatchInput {
  rideId: string;
  riderTelegramId: number;
  riderId: string;
  cityId: string;
  cityName: string;
  pickup: { lat: number; lng: number; label?: string };
  dropoff?: { lat: number; lng: number; label?: string };
  serviceType: "ride" | "delivery" | "courier";
  driverGenderPref?: string;
  weather?: string;
  traffic?: string;
  useAI?: boolean; // enable AI re-ranking (default: true)
  batchingWindowMs?: number;
}

export interface DriverCandidate {
  driverId: string;
  telegramId: number;
  fullName: string;
  distanceKm: number;
  etaMinutes: number;
  ratingAvg: number;
  acceptanceRate: number;
  totalTrips: number;
  isSubscribed: boolean;
  preferredAreas: string[];
  activeServiceMode: "ride" | "delivery" | "both";
  lastLat?: number;
  lastLng?: number;
}

export interface AIDispatchOutput {
  rideId: string;
  strategy: "greedy" | "batched" | "ai";
  wave: number;
  candidatesFound: number;
  rankedDriverIds: string[];
  suggestedFare?: number;
  surgeMultiplier: number;
  etaMinutes?: number;
  fraudRisk?: "low" | "medium" | "high" | "critical";
  status: "dispatching" | "failed" | "matched";
  reasoning?: string;
}

export interface AIDispatchRepository {
  findNearbyDrivers(params: {
    lat: number;
    lng: number;
    radiusKm: number;
    serviceType: string;
    limit: number;
    requireSubscription: boolean;
    cityId: string;
    genderPref?: string;
  }): Promise<Array<DriverCandidate>>;
  getDriverLocations(driverIds: string[]): Promise<Array<{ driverId: string; lat: number; lng: number }>>;
  createOffers(rideId: string, driverIds: string[], expiresAt: Date): Promise<void>;
  updateRideStatus(rideId: string, status: string, wave: number): Promise<void>;
  setSuggestedFare(rideId: string, fare: number, surge: number, etaMinutes: number): Promise<void>;
  getPendingBatchJobs(): Promise<Array<{ rideId: string; pickupLat: number; pickupLng: number; serviceType: string; cityId: string }>>;
  recordFraudCheck(entityId: string, riskScore: number, riskLevel: string): Promise<void>;
}

export interface AIGeoService {
  etaMatrix(origin: { lat: number; lng: number }, destinations: Array<{ lat: number; lng: number }>): Promise<Array<{ minutes: number; km: number }>>;
  getTraffic(cityName: string, zone: string): Promise<{ level: "light" | "normal" | "heavy" | "severe"; description: string }>;
}

// ============================================================
// Config
// ============================================================

const SEARCH_RADIUS_KM = 25;
const FIRST_WAVE_LIMIT = 8;
const TOP_TO_NOTIFY = 3;
const BATCH_WINDOW_MS = 3000;
const OFFER_TTL_MS = 30_000;

// ============================================================
// Main dispatcher
// ============================================================

export class AIDispatchEngine {
  constructor(
    private deps: {
      repo: AIDispatchRepository;
      geo?: AIGeoService;
      ai?: AIMatchingEngine;
      fraud?: FraudDetectionSystem;
      predictions?: AIPredictions;
    }
  ) {}

  /**
   * Full AI-powered dispatch flow:
   * fraud check → find candidates → rank (Hungarian + AI) → offers
   */
  async dispatch(input: AIDispatchInput): Promise<Result<AIDispatchOutput>> {
    const { repo } = this.deps;

    // ============ 1. Fraud pre-check ============
    const fraudResult = await this.preDispatchFraudCheck(input);

    if (fraudResult && fraudResult.recommendedAction === "block") {
      await repo.recordFraudCheck(input.riderId, fraudResult.riskScore, fraudResult.riskLevel);
      await repo.updateRideStatus(input.rideId, "failed", 1);
      return failure(
        "fraud_blocked",
        "تم رفض الطلب لوجود نشاط مشبوه. يرجى التواصل مع الدعم.",
        { riskScore: fraudResult.riskScore }
      );
    }

    // ============ 2. Find candidates ============
    const candidates = await repo.findNearbyDrivers({
      lat: input.pickup.lat,
      lng: input.pickup.lng,
      radiusKm: SEARCH_RADIUS_KM,
      serviceType: input.serviceType,
      limit: FIRST_WAVE_LIMIT,
      requireSubscription: true, // wave 1 = subscribed only
      cityId: input.cityId,
      genderPref: input.driverGenderPref,
    });

    if (candidates.length === 0) {
      // Fallback: try unsubscribed drivers (wave 2, delayed visibility)
      const fallback = await repo.findNearbyDrivers({
        lat: input.pickup.lat,
        lng: input.pickup.lng,
        radiusKm: SEARCH_RADIUS_KM,
        serviceType: input.serviceType,
        limit: FIRST_WAVE_LIMIT,
        requireSubscription: false,
        cityId: input.cityId,
        genderPref: input.driverGenderPref,
      });

      if (fallback.length === 0) {
        await repo.updateRideStatus(input.rideId, "failed", 2);
        return success({
          rideId: input.rideId,
          strategy: "greedy",
          wave: 2,
          candidatesFound: 0,
          rankedDriverIds: [],
          surgeMultiplier: 1,
          status: "failed",
        });
      }

      return this.dispatchWave(input, fallback, 2, fraudResult?.riskLevel || "low");
    }

    return this.dispatchWave(input, candidates, 1, fraudResult?.riskLevel || "low");
  }

  /**
   * Dispatch a wave of candidates using batched Hungarian + optional AI re-rank
   */
  private async dispatchWave(
    input: AIDispatchInput,
    candidates: DriverCandidate[],
    wave: number,
    fraudRisk: string
  ): Promise<Result<AIDispatchOutput>> {
    const { repo, geo, ai } = this.deps;
    const useAI = input.useAI !== false;

    // ============ 3. ETA computation ============
    let etas: Array<{ minutes: number; km: number }> = [];
    if (geo) {
      const locations = await repo.getDriverLocations(candidates.map(c => c.driverId));
      const locMap = new Map(locations.map(l => [l.driverId, { lat: l.lat, lng: l.lng }]));
      const destinations = candidates.map(c => locMap.get(c.driverId) || { lat: 0, lng: 0 });
      etas = await geo.etaMatrix(
        { lat: input.pickup.lat, lng: input.pickup.lng },
        destinations
      );
    }

    // Enrich candidates with ETA
    const enriched = candidates.map((c, i) => ({
      ...c,
      etaMinutes: etas[i]?.minutes ?? Math.ceil(c.distanceKm * 2),
      distanceKm: etas[i]?.km ?? c.distanceKm,
    }));

    // ============ 4. Batched optimal matching (Hungarian) ============
    const batched = runBatchedMatching([
      {
        jobId: input.rideId,
        candidates: enriched.map(c => ({
          driverId: c.driverId,
          etaMinutes: c.etaMinutes,
          distanceKm: c.distanceKm,
          driverRating: c.ratingAvg,
          acceptanceRate: c.acceptanceRate,
          isSubscribed: c.isSubscribed,
          prefersZone: c.preferredAreas.some(p =>
            (input.pickup.label || "").toLowerCase().includes(p) ||
            p.includes((input.pickup.label || "").toLowerCase())
          ),
          jobPriority: c.isSubscribed ? 1 : 0,
        })),
      },
    ], input.batchingWindowMs ?? BATCH_WINDOW_MS);

    // ============ 5. AI re-ranking (optional) ============
    let rankedDriverIds: string[] = [];
    let strategy: "greedy" | "batched" | "ai" = "batched";
    let reasoning: string | undefined;

    if (useAI && ai) {
      const aiResult = await ai.rankDrivers({
        rideId: input.rideId,
        pickup: input.pickup,
        dropoff: input.dropoff,
        serviceType: input.serviceType,
        city: input.cityName,
        candidates: enriched.map(c => ({
          driverId: c.driverId,
          name: c.fullName,
          distanceKm: c.distanceKm,
          etaMinutes: c.etaMinutes,
          ratingAvg: c.ratingAvg,
          acceptanceRate: c.acceptanceRate,
          totalTrips: c.totalTrips,
          isSubscribed: c.isSubscribed,
          preferredAreas: c.preferredAreas,
        })),
        weather: input.weather,
        traffic: input.traffic,
        timeOfDay: new Date().toTimeString().slice(0, 5),
        dayOfWeek: new Date().toLocaleDateString("en", { weekday: "long" }),
        peakScore: undefined,
      });

      if (aiResult.rankedDriverIds.length > 0) {
        rankedDriverIds = aiResult.rankedDriverIds.slice(0, TOP_TO_NOTIFY);
        strategy = "ai";
        reasoning = aiResult.reasoning;
      }
    }

    // Fallback to batched order if AI failed
    if (rankedDriverIds.length === 0) {
      rankedDriverIds = batched.assignments
        .map(a => a.driverId)
        .concat(enriched.sort((a, b) => a.etaMinutes - b.etaMinutes).map(c => c.driverId))
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .slice(0, TOP_TO_NOTIFY);
    }

    // ============ 6. Dynamic pricing (AI surge) ============
    let surgeMultiplier = 1;
    let suggestedFare: number | undefined;
    const etaMinutes = enriched[0]?.etaMinutes;

    if (useAI && this.deps.predictions) {
      const surge = await this.deps.predictions.predictDemand({
        cityId: input.cityId,
        zone: input.pickup.label || input.cityName,
        hour: new Date().getHours(),
        dayOfWeek: new Date().getDay(),
        isWeekend: [0, 5, 6].includes(new Date().getDay()),
        isHoliday: false,
        historicalData: [],
        weather: input.weather,
        activeDrivers: enriched.length,
      });
      surgeMultiplier = surge.surgeMultiplier || 1;
    }

    // ============ 7. Create offers + update status ============
    const expiresAt = new Date(Date.now() + OFFER_TTL_MS);
    await repo.createOffers(input.rideId, rankedDriverIds, expiresAt);
    await repo.updateRideStatus(input.rideId, "dispatching", wave);

    if (suggestedFare && surgeMultiplier) {
      await repo.setSuggestedFare(input.rideId, suggestedFare, surgeMultiplier, etaMinutes || 0);
    }

    return success({
      rideId: input.rideId,
      strategy,
      wave,
      candidatesFound: rankedDriverIds.length,
      rankedDriverIds,
      suggestedFare,
      surgeMultiplier,
      etaMinutes,
      fraudRisk: fraudRisk as any,
      status: "dispatching",
      reasoning,
    });
  }

  /**
   * Batch dispatch: process multiple pending jobs in one Hungarian solve.
   * This is the system-wide optimal matching per directive §9.2.
   */
  async batchDispatch(): Promise<Result<{ processed: number; assignments: string[]; unassigned: string[] }>> {
    const pendingJobs = await this.deps.repo.getPendingBatchJobs();
    if (pendingJobs.length === 0) {
      return success({ processed: 0, assignments: [], unassigned: [] });
    }

    // For each job find candidates (simplified: one query for all)
    const allCandidates: Array<{ jobId: string; candidates: any[] }> = [];

    for (const job of pendingJobs.slice(0, 20)) {
      const candidates = await this.deps.repo.findNearbyDrivers({
        lat: job.pickupLat,
        lng: job.pickupLng,
        radiusKm: SEARCH_RADIUS_KM,
        serviceType: job.serviceType,
        limit: 5,
        requireSubscription: true,
        cityId: job.cityId,
      });

      allCandidates.push({
        jobId: job.rideId,
        candidates: candidates.map(c => ({
          driverId: c.driverId,
          etaMinutes: c.etaMinutes,
          distanceKm: c.distanceKm,
          driverRating: c.ratingAvg,
          acceptanceRate: c.acceptanceRate,
          isSubscribed: c.isSubscribed,
          prefersZone: false,
          jobPriority: c.isSubscribed ? 1 : 0,
        })),
      });
    }

    const result = runBatchedMatching(allCandidates, BATCH_WINDOW_MS);

    // Create offers for assigned pairs
    const expiresAt = new Date(Date.now() + OFFER_TTL_MS);
    for (const assignment of result.assignments) {
      await this.deps.repo.createOffers(assignment.jobId, [assignment.driverId], expiresAt);
      await this.deps.repo.updateRideStatus(assignment.jobId, "dispatching", 1);
    }

    return success({
      processed: result.assignments.length,
      assignments: result.assignments.map(a => a.jobId),
      unassigned: result.unassignedJobs,
    });
  }

  /**
   * Proactive fleet repositioning based on demand prediction.
   * Predicts high-demand zones and alerts nearby drivers to move there.
   */
  async proactiveFleetRepositioning(params: {
    cityId: string;
    zones: Array<{ name: string; lat: number; lng: number; historicalDemand: number[] }>;
  }): Promise<Result<Array<{ zone: string; predictedDemand: number; recommendedDrivers: number; peakProbability: number }>>> {
    if (!this.deps.predictions) return success([]);

    const results: Array<{ zone: string; predictedDemand: number; recommendedDrivers: number; peakProbability: number }> = [];

    for (const zone of params.zones) {
      const prediction = await this.deps.predictions.predictDemand({
        cityId: params.cityId,
        zone: zone.name,
        hour: new Date().getHours(),
        dayOfWeek: new Date().getDay(),
        isWeekend: [0, 5, 6].includes(new Date().getDay()),
        isHoliday: false,
        historicalData: zone.historicalDemand,
        activeDrivers: 0,
      });

      results.push({
        zone: zone.name,
        predictedDemand: prediction.predictedDemand,
        recommendedDrivers: prediction.recommendedDrivers,
        peakProbability: prediction.peakProbability,
      });
    }

    return success(results);
  }

  /**
   * Pre-dispatch fraud check on the rider.
   */
  private async preDispatchFraudCheck(input: AIDispatchInput) {
    if (!this.deps.fraud) return null;

    try {
      return await this.deps.fraud.checkEntity({
        entityId: input.riderId,
        entityType: "rider",
        telegramId: input.riderTelegramId,
        actions: [
          {
            type: "request_ride",
            timestamp: new Date(),
            details: { rideId: input.rideId, serviceType: input.serviceType },
          },
        ],
      });
    } catch {
      // Never block dispatch on fraud service failure (fail-open)
      return null;
    }
  }
}

export const defaultAIDispatch = () => {
  throw new Error("AIDispatchEngine requires dependencies. Construct with new AIDispatchEngine(deps).");
};