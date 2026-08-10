/**
 * وُصلة — AI Matching Engine (محرك المطابقة الذكي)
 * طبقة تعلّم آلي فوق محرك التوزيع لتحسين الإسناد
 */

import type { DispatchCandidate } from "../../domain/dispatch/index.js";
import { type AIGateway, defaultAI } from "./gateway.js";

export interface AIMatchInput {
  rideId: string;
  pickup: { lat: number; lng: number; label?: string };
  dropoff?: { lat: number; lng: number; label?: string };
  serviceType: "ride" | "delivery" | string;
  city: string;
  candidates: Array<{
    driverId: string;
    name: string;
    distanceKm: number;
    etaMinutes: number;
    ratingAvg: number;
    acceptanceRate: number;
    totalTrips: number;
    isSubscribed: boolean;
    preferredAreas: string[];
    lastLocation?: { lat: number; lng: number };
  }>;
  weather?: string;
  traffic?: string;
  timeOfDay: string;
  dayOfWeek: string;
  isHoliday?: boolean;
  peakScore?: number;
}

export interface AIMatchResult {
  rankedDriverIds: string[];
  scores: Record<string, number>;
  reasoning: string;
  suggestedStrategy: "greedy" | "batched" | "ai";
}

const SYSTEM_PROMPT_MATCH = `أنت خبير في تحسين إسناد الطلبات اللوجستية.
مهمتك تحليل بيانات الطلب والسائقين المتاحين وترتيبهم حسب الأنسب.
عوامل التقييم: القرب، التقييم، نسبة القبول، عدد الرحلات السابقة، الاشتراك، المناطق المفضلة،
ظروف الطقس والمرور، وقت الذروة، ونوع الخدمة.

رد بـ JSON:
{
  "rankedDriverIds": ["id1", "id2", ...],
  "scores": { "driverId": score },
  "reasoning": "شرح موجز للترتيب",
  "suggestedStrategy": "greedy" | "batched" | "ai"
}`;

export class AIMatchingEngine {
  constructor(private ai: AIGateway = defaultAI) {}

  /** Rank drivers using AI for optimal matching */
  async rankDrivers(input: AIMatchInput): Promise<AIMatchResult> {
    const prompt = this.buildPrompt(input);
    const result = await this.ai.askJSON<AIMatchResult>(SYSTEM_PROMPT_MATCH, prompt);

    return (
      result || {
        rankedDriverIds: input.candidates.map((c) => c.driverId),
        scores: Object.fromEntries(input.candidates.map((c) => [c.driverId, 0])),
        reasoning: "تعذر تحليل AI، استخدام الترتيب الافتراضي",
        suggestedStrategy: "batched",
      }
    );
  }

  /** Predict demand for a zone in the next hour */
  async predictDemand(zoneData: {
    zone: string;
    historicalDemand: number[];
    dayOfWeek: string;
    hour: number;
    weather?: string;
    events?: string[];
  }): Promise<{ predictedDemand: number; confidence: number; recommendedDrivers: number }> {
    const result = await this.ai.askJSON<{
      predictedDemand: number;
      confidence: number;
      recommendedDrivers: number;
    }>(
      `أنت خبير توقع طلب لوجستي. بناءً على البيانات التاريخية والظروف الحالية، توقع الطلب في المنطقة.
رد بـ JSON: { predictedDemand: number, confidence: 0-1, recommendedDrivers: number }`,
      JSON.stringify(zoneData),
    );

    return (
      result || {
        predictedDemand: zoneData.historicalDemand[zoneData.historicalDemand.length - 1] || 0,
        confidence: 0.5,
        recommendedDrivers: Math.ceil((zoneData.historicalDemand[zoneData.historicalDemand.length - 1] || 0) / 3),
      }
    );
  }

  /** Predict ETA with AI (beyond simple distance calculation) */
  async predictETA(params: {
    origin: { lat: number; lng: number };
    destination: { lat: number; lng: number };
    distanceKm: number;
    traffic?: string;
    weather?: string;
    timeOfDay: string;
    city: string;
  }): Promise<{ etaMinutes: number; confidence: number; factors: string[] }> {
    const result = await this.ai.askJSON<{
      etaMinutes: number;
      confidence: number;
      factors: string[];
    }>(
      `أنت خبير تقدير وقت وصول. بناءً على المسافة وظروف المرور والطقس والوقت، قدر وقت الوصول بالدقائق.
رد بـ JSON: { etaMinutes: number, confidence: 0-1, factors: ["سبب1", "سبب2"] }`,
      JSON.stringify(params),
    );

    return (
      result || {
        etaMinutes: Math.ceil(params.distanceKm * 2), // fallback: 2 min per km
        confidence: 0.5,
        factors: ["تقدير مبدئي"],
      }
    );
  }

  /** Determine dynamic pricing multiplier */
  async calculateSurge(params: {
    zone: string;
    demand: number;
    availableDrivers: number;
    hour: number;
    isPeak: boolean;
    weather?: string;
    events?: string[];
  }): Promise<{ multiplier: number; reason: string }> {
    const prompt = `منطقة: ${params.zone}
الطلب الحالي: ${params.demand} (المتاح: ${params.availableDrivers} سائق)
الوقت: ${params.hour}:00 ${params.isPeak ? "(ذروة)" : ""}
الطقس: ${params.weather || "عادي"}
الأحداث: ${(params.events || []).join("، ") || "لا يوجد"}

احسب مضاعف التسعير الديناميكي (1.0 = عادي، 1.5 = متوسط، 2.0+ = مرتفع).
رد بـ JSON: { multiplier: number, reason: string }`;

    const result = await this.ai.askJSON<{ multiplier: number; reason: string }>(
      "أنت خبير تسعير ديناميكي لخدمات النقل. رد بـ JSON فقط.",
      prompt,
    );

    return (
      result || {
        multiplier: 1.0,
        reason: "تسعير عادي",
      }
    );
  }

  private buildPrompt(input: AIMatchInput): string {
    return JSON.stringify({
      ride: {
        id: input.rideId,
        type: input.serviceType,
        pickup: input.pickup,
        dropoff: input.dropoff,
        city: input.city,
      },
      candidates: input.candidates.map((c) => ({
        id: c.driverId,
        name: c.name,
        distance_km: c.distanceKm,
        eta: c.etaMinutes,
        rating: c.ratingAvg,
        acceptance_rate: c.acceptanceRate,
        total_trips: c.totalTrips,
        subscribed: c.isSubscribed,
        preferred_areas: c.preferredAreas,
      })),
      conditions: {
        weather: input.weather || "normal",
        traffic: input.traffic || "normal",
        time: input.timeOfDay,
        day: input.dayOfWeek,
        holiday: input.isHoliday || false,
        peak: (input.peakScore || 0) > 0.7,
      },
    });
  }
}

export const defaultAIMatching = new AIMatchingEngine();
