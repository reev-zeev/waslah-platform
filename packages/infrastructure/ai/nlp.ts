/**
 * وُصلة — NLP Parser (فهم اللغة الطبيعية)
 * تحليل طلبات العملاء حتى لو كانت مكتوبة بوصف غير دقيق
 */

import { type AIGateway, defaultAI } from "./gateway.js";

export interface ParsedRequest {
  serviceType: "ride" | "delivery" | "unknown";
  pickup?: { label: string; isLocation: boolean };
  dropoff?: { label: string; isLocation: boolean };
  price?: number;
  paymentMethod?: string;
  notes?: string;
  confidence: number; // 0-1
}

const SYSTEM_PROMPT_PARSE = `أنت مساعد فهم طلبات منصة وُصلة اللوجستية.
مهمتك تحليل رسالة العميل واستخراج معلومات الطلب.
الخدمات المتاحة: مشوار (ride) أو توصيل (delivery).
ردك必须是 JSON بالصيغة التالية:
{
  "serviceType": "ride" | "delivery" | "unknown",
  "pickup": { "label": "اسم المكان", "isLocation": true/false } | null,
  "dropoff": { "label": "اسم المكان", "isLocation": true/false } | null,
  "price": number | null,
  "paymentMethod": string | null,
  "notes": string | null,
  "confidence": number
}`;

export class NLPParser {
  constructor(private ai: AIGateway = defaultAI) {}

  /** Parse a natural language request into structured data */
  async parseRequest(userMessage: string): Promise<ParsedRequest> {
    const result = await this.ai.askJSON<ParsedRequest>(SYSTEM_PROMPT_PARSE, userMessage);
    return (
      result || {
        serviceType: "unknown",
        confidence: 0,
      }
    );
  }

  /** Extract location from a messy address description */
  async extractLocation(text: string): Promise<string | null> {
    const result = await this.ai.ask(
      "أنت مساعد تحديد مواقع. استخرج اسم المنطقة أو الحي أو المعلم من النص. رد باسم المكان فقط.",
      text,
    );
    return result.trim() || null;
  }

  /** Categorize a product or service description */
  async categorizeProduct(description: string): Promise<string> {
    const categories = [
      "أطعمة ومشروبات",
      "ملابس وإكسسوارات",
      "إلكترونيات",
      "أدوات منزلية",
      "كتب وقرطاسية",
      "هدايا",
      "خدمات",
      "أخرى",
    ];
    const result = await this.ai.ask(
      `صنّف المنتج التالي إلى أحد هذه التصنيفات: ${categories.join("، ")}\nأجب باسم التصنيف فقط.`,
      description,
    );
    const matched = categories.find((c) => result.includes(c));
    return matched || "أخرى";
  }

  /** Detect sentiment from user feedback */
  async detectSentiment(text: string): Promise<{ sentiment: "positive" | "negative" | "neutral"; score: number }> {
    const result = await this.ai.askJSON<{ sentiment: string; score: number }>(
      'حلل المشاعر في النص التالي. رد بـ JSON: { sentiment: "positive"|"negative"|"neutral", score: 0-1 }',
      text,
    );
    return {
      sentiment: (result?.sentiment as any) || "neutral",
      score: result?.score ?? 0.5,
    };
  }
}

export const defaultNLP = new NLPParser();
