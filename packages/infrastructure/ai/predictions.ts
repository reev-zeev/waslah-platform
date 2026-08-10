/**
 * وُصلة — Demand Prediction & Analytics (التنبؤ بالطلب والتحليلات)
 * نماذج تنبؤية للطلب والتسعير وإعداد التقارير الذكية
 */

import { type AIGateway, defaultAI } from "./gateway.js";

export interface DemandPredictionInput {
  cityId: string;
  zone: string;
  hour: number;
  dayOfWeek: number;
  isWeekend: boolean;
  isHoliday: boolean;
  historicalData: number[]; // last 30 days demand per hour
  weather?: string;
  events?: string[];
  activeDrivers: number;
}

export interface DemandPrediction {
  predictedDemand: number;
  lowerBound: number;
  upperBound: number;
  confidence: number;
  recommendedDrivers: number;
  peakProbability: number; // 0-1
  surgeMultiplier: number;
}

export interface BusinessReport {
  summary: string;
  keyMetrics: Record<string, number>;
  trends: Array<{ metric: string; direction: "up" | "down" | "stable"; change: number }>;
  insights: string[];
  recommendations: string[];
}

export class AIPredictions {
  constructor(private ai: AIGateway = defaultAI) {}

  /** Predict demand for a zone/time slot */
  async predictDemand(input: DemandPredictionInput): Promise<DemandPrediction> {
    const result = await this.ai.askJSON<DemandPrediction>(
      `أنت خبير توقع طلب لوجستي.
بناءً على البيانات التاريخية والظروف الحالية، توقع الطلب في المنطقة للساعة القادمة.
رد بـ JSON: {
  predictedDemand: number,
  lowerBound: number,
  upperBound: number,
  confidence: 0-1,
  recommendedDrivers: number,
  peakProbability: 0-1,
  surgeMultiplier: number
}`,
      JSON.stringify(input),
    );

    return (
      result || {
        predictedDemand: input.historicalData[input.historicalData.length - 1] || 0,
        lowerBound: 0,
        upperBound: (input.historicalData[input.historicalData.length - 1] || 0) * 1.5,
        confidence: 0.5,
        recommendedDrivers: Math.ceil((input.historicalData[input.historicalData.length - 1] || 0) / 3),
        peakProbability: 0.3,
        surgeMultiplier: 1.0,
      }
    );
  }

  /** Generate business report from metrics */
  async generateReport(
    title: string,
    metrics: Record<string, number>,
    period: { from: Date; to: Date },
    additionalContext?: string,
  ): Promise<BusinessReport> {
    const result = await this.ai.askJSON<BusinessReport>(
      `أنت محلل أعمال لمنصة لوجستية.
قم بتحليل المؤشرات التالية وقدّم تقريراً بالعربية.
رد بـ JSON: {
  summary: string,
  keyMetrics: object,
  trends: [{ metric, direction: "up"|"down"|"stable", change: number }],
  insights: [string],
  recommendations: [string]
}`,
      JSON.stringify({
        title,
        period: { from: period.from.toISOString(), to: period.to.toISOString() },
        metrics,
        context: additionalContext,
      }),
    );

    return (
      result || {
        summary: "تقرير آلي",
        keyMetrics: metrics,
        trends: Object.keys(metrics).map((k) => ({
          metric: k,
          direction: "stable" as const,
          change: 0,
        })),
        insights: ["لا توجد تحليلات متاحة"],
        recommendations: ["مراجعة البيانات يدوياً"],
      }
    );
  }

  /** Convert natural language query to analytics */
  async nlQueryToReport(
    query: string,
    availableMetrics: string[],
  ): Promise<{
    interpretation: string;
    sql?: string;
    data?: Record<string, unknown>;
    visualization?: "table" | "chart" | "both";
  }> {
    const result = await this.ai.askJSON<{
      interpretation: string;
      sql?: string;
      visualization: string;
    }>(
      `أنت محلل بيانات. المستخدم يسأل سؤالاً بالعربية عن بيانات المنصة.
المؤشرات المتاحة: ${availableMetrics.join("، ")}
فسّر السؤال وحدد نوع التصور المناسب.
رد بـ JSON: { interpretation, sql (اختياري), visualization: "table"|"chart"|"both" }`,
      query,
    );

    return {
      interpretation: result?.interpretation || "لم يتم فهم السؤال",
      visualization: (result?.visualization as any) || "table",
    };
  }

  /** Predict driver churn risk */
  async predictChurn(driverData: {
    totalTrips: number;
    recentTrips: number; // last 7 days
    rating: number;
    acceptanceRate: number;
    subscriptionMonths: number;
    complaints: number;
    lastActiveDays: number;
  }): Promise<{ churnRisk: "low" | "medium" | "high"; probability: number; factors: string[] }> {
    const prompt = `تحليل خطر فقدان سائق:
- إجمالي الرحلات: ${driverData.totalTrips}
- رحلات آخر 7 أيام: ${driverData.recentTrips}
- التقييم: ${driverData.rating}
- نسبة القبول: ${driverData.acceptanceRate}
- أشهر الاشتراك: ${driverData.subscriptionMonths}
- الشكاوى: ${driverData.complaints}
- آخر نشاط: ${driverData.lastActiveDays} يوم`;

    const result = await this.ai.askJSON<{
      churnRisk: string;
      probability: number;
      factors: string[];
    }>(
      `أنت خبير تحليل بيانات سائقين. حلّل خطر فقدان السائق واقترح إجراءات.
رد بـ JSON: { churnRisk: "low"|"medium"|"high", probability: 0-1, factors: [] }`,
      prompt,
    );

    return {
      churnRisk: (result?.churnRisk as any) || "low",
      probability: result?.probability || 0.1,
      factors: result?.factors || ["بيانات غير كافية"],
    };
  }
}

export const defaultAIPredictions = new AIPredictions();
