/**
 * وُصلة — Fraud Detection (كشف الاحتيال)
 * نظام متعدد الطبقات لكشف الاحتيال والتلاعب
 */

import type { FraudAlert, FraudIndicator } from "../../domain/safety/index.js";
import { type AIGateway, defaultAI } from "./gateway.js";

export interface FraudCheckInput {
  entityId: string;
  entityType: "rider" | "driver" | "merchant";
  telegramId: number;
  phone?: string;
  actions: Array<{
    type: string;
    timestamp: Date;
    details: Record<string, unknown>;
  }>;
  recentRatings?: Array<{ stars: number; fromId: string; createdAt: Date }>;
  deviceInfo?: { ip?: string; userAgent?: string };
}

export interface FraudCheckResult {
  riskLevel: "low" | "medium" | "high" | "critical";
  riskScore: number; // 0-100
  indicators: Array<{
    type: FraudIndicator;
    confidence: number;
    evidence: string;
  }>;
  recommendedAction: "allow" | "review" | "block";
}

export class FraudDetectionSystem {
  constructor(private ai: AIGateway = defaultAI) {}

  /** Full fraud check on an entity */
  async checkEntity(input: FraudCheckInput): Promise<FraudCheckResult> {
    const ruleBased = this.ruleBasedCheck(input);
    const aiResult = await this.aiFraudAnalysis(input);

    // Combine rule-based + AI scores
    const combinedScore = Math.min(100, ruleBased.riskScore * 0.4 + aiResult.riskScore * 0.6);
    const allIndicators = [...ruleBased.indicators, ...aiResult.indicators];

    const riskLevel =
      combinedScore >= 80 ? "critical" : combinedScore >= 60 ? "high" : combinedScore >= 30 ? "medium" : "low";
    const recommendedAction = combinedScore >= 70 ? "block" : combinedScore >= 40 ? "review" : "allow";

    return {
      riskLevel,
      riskScore: combinedScore,
      indicators: allIndicators,
      recommendedAction,
    };
  }

  /** Rule-based checks (instant, no AI cost) */
  private ruleBasedCheck(input: FraudCheckInput): { riskScore: number; indicators: FraudCheckResult["indicators"] } {
    let riskScore = 0;
    const indicators: FraudCheckResult["indicators"] = [];

    // 1. Rapid cancellation detection
    const cancellations = input.actions.filter((a) => a.type === "cancel_ride");
    if (cancellations.length > 10) {
      riskScore += 25;
      indicators.push({
        type: "fake_rides",
        confidence: 0.7,
        evidence: `إلغاء متكرر: ${cancellations.length} مرة`,
      });
    }

    // 2. Multiple accounts from same device/IP
    if (input.deviceInfo?.ip) {
      // This would check against a DB of known IPs
      riskScore += 5;
    }

    // 3. Rating manipulation detection
    if (input.recentRatings && input.recentRatings.length > 0) {
      const ratings = input.recentRatings;
      const allSame = ratings.every((r) => r.stars === ratings[0].stars);
      const tooFrequent =
        ratings.length > 20 && new Date().getTime() - ratings[ratings.length - 1].createdAt.getTime() < 3600000;

      if (allSame && ratings.length > 5) {
        riskScore += 15;
        indicators.push({
          type: "rating_manipulation",
          confidence: 0.6,
          evidence: `تقييمات متطابقة: ${ratings.length} تقييم كلها ${ratings[0].stars} نجوم`,
        });
      }

      if (tooFrequent) {
        riskScore += 10;
        indicators.push({
          type: "rating_manipulation",
          confidence: 0.5,
          evidence: "تقييمات متكررة في وقت قصير",
        });
      }
    }

    // 4. New account with suspicious activity
    const recentActions = input.actions.filter((a) => new Date().getTime() - a.timestamp.getTime() < 86400000);
    if (recentActions.length > 50) {
      riskScore += 20;
      indicators.push({
        type: "multiple_accounts",
        confidence: 0.6,
        evidence: `نشاط مكثف: ${recentActions.length} عملية في آخر 24 ساعة`,
      });
    }

    return { riskScore, indicators };
  }

  /** AI-based fraud analysis */
  private async aiFraudAnalysis(
    input: FraudCheckInput,
  ): Promise<{ riskScore: number; indicators: FraudCheckResult["indicators"] }> {
    const prompt = {
      entity: { id: input.entityId, type: input.entityType },
      activity: input.actions.slice(-50).map((a) => ({
        type: a.type,
        time: a.timestamp.toISOString(),
      })),
      ratingPattern: input.recentRatings?.slice(-20).map((r) => r.stars) || [],
    };

    const result = await this.ai.askJSON<{
      riskScore: number;
      suspiciousPatterns: Array<{ type: string; confidence: number; evidence: string }>;
    }>(
      `أنت خبير كشف احتيال في منصة لوجستية.
حلل سلوك المستخدم التالي واكتشف أي أنماط مشبوهة.
الأنماط المطلوبة: حسابات متعددة، طلبات وهمية، تلاعب بالتقييمات، احتيال دفع.
رد بـ JSON: { riskScore: 0-100, suspiciousPatterns: [{ type, confidence, evidence }] }`,
      JSON.stringify(prompt),
    );

    if (!result) {
      return { riskScore: 0, indicators: [] };
    }

    return {
      riskScore: result.riskScore,
      indicators: result.suspiciousPatterns.map((p) => ({
        type: p.type as FraudIndicator,
        confidence: p.confidence,
        evidence: p.evidence,
      })),
    };
  }

  /** Check for promo abuse */
  async detectPromoAbuse(
    userId: string,
    promoCode: string,
    usageHistory: Array<{ userId: string; timestamp: Date; ip?: string }>,
  ): Promise<{ isAbusive: boolean; reason?: string; confidence: number }> {
    // Rule: same IP used multiple promos
    const ipGroups = new Map<string, Set<string>>();
    for (const usage of usageHistory) {
      if (usage.ip) {
        const users = ipGroups.get(usage.ip) || new Set();
        users.add(usage.userId);
        ipGroups.set(usage.ip, users);
      }
    }

    for (const [, users] of ipGroups) {
      if (users.size > 3) {
        return {
          isAbusive: true,
          reason: `نفس عنوان IP استخدم ${users.size} حسابات مختلفة`,
          confidence: 0.8,
        };
      }
    }

    return { isAbusive: false, confidence: 0.9 };
  }

  /** Generate a fraud report */
  async generateFraudReport(alerts: FraudAlert[]): Promise<string> {
    const result = await this.ai.ask(
      `أنت محلل احتيال. لخص تقرير الاحتيال التالي:\n${JSON.stringify(alerts, null, 2)}
      
قدم التقرير بالعربية مع:
- ملخص عام
- أهم المؤشرات
- الإجراءات الموصى بها`,
      "حلل التقرير",
    );
    return result;
  }
}

export const defaultFraudDetection = new FraudDetectionSystem();
