/**
 * وُصلة — Smart Support (الدعم الفني الذكي)
 * ردود تلقائية، تلخيص شكاوى، اقتراح إجراءات
 */

import { type AIGateway, defaultAI } from "./gateway.js";

export interface SupportTicket {
  id: string;
  subject: string;
  description: string;
  requesterRole: string;
  priority: string;
  rideId?: string;
}

export interface AutoReplyResult {
  reply: string;
  confidence: number;
  requiresHuman: boolean;
  suggestedAction?: string;
  category: string;
}

export class SmartSupport {
  constructor(private ai: AIGateway = defaultAI) {}

  /** Generate auto-reply for a support ticket */
  async generateAutoReply(ticket: SupportTicket): Promise<AutoReplyResult> {
    const result = await this.ai.askJSON<{
      reply: string;
      confidence: number;
      requiresHuman: boolean;
      suggestedAction: string;
      category: string;
    }>(
      `أنت مساعد دعم فني لمنصة وُصلة اللوجستية.
اقرأ التذكرة التالية وقدّم رداً تلقائياً مناسباً.
التصنيفات الممكنة: استفسار عام، مشكلة دفع، شكوى سائق، مشكلة توصيل، إلغاء واسترداد، مشكلة تقنية، أخرى.
إذا كانت المشكلة معقدة أو حساسة، اجعل requiresHuman = true.
رد بـ JSON: { reply, confidence 0-1, requiresHuman bool, suggestedAction, category }`,
      JSON.stringify(ticket),
    );

    return (
      result || {
        reply: "شكراً لتواصلك. تم إرسال طلبك لفريق الدعم وسيتم الرد عليك قريباً.",
        confidence: 0.3,
        requiresHuman: true,
        category: "أخرى",
      }
    );
  }

  /** Summarize a long conversation */
  async summarizeConversation(messages: Array<{ role: string; content: string; timestamp: Date }>): Promise<{
    summary: string;
    keyPoints: string[];
    sentiment: string;
    suggestedAction: string;
  }> {
    const result = await this.ai.askJSON<{
      summary: string;
      keyPoints: string[];
      sentiment: string;
      suggestedAction: string;
    }>(
      `لخّص المحادثة التالية بدعم العملاء.
استخرج: ملخص، النقاط الرئيسية، المشاعر العامة، الإجراء المقترح.
رد بـ JSON: { summary, keyPoints: [], sentiment, suggestedAction }`,
      JSON.stringify(messages.slice(-20)),
    );

    return (
      result || {
        summary: "تعذر تلخيص المحادثة",
        keyPoints: [],
        sentiment: "محايد",
        suggestedAction: "مراجعة يدوية",
      }
    );
  }

  /** Generate common Q&A responses */
  async getQuickResponse(topic: string): Promise<string> {
    const responses: Record<string, string> = {
      where_order: "📦 يمكنك تتبع طلبك عبر بوت العميل > زر 'تتبع الطلب'. أدخل رقم الطلب لمعرفة حالته.",
      payment_issue:
        "💳 لمشاكل الدفع، تأكد من:\n1. رصيد كافٍ في المحفظة\n2. صحة بيانات البطاقة\n3. تجربة طريقة دفع أخرى\nإذا استمرت المشكلة، تواصل مع فريق الدعم.",
      cancel_refund:
        "❌ سياسة الإلغاء:\n• قبل قبول السائق: إلغاء مجاني\n• بعد القبول: قد تطبق رسوم\n• يتم الرد خلال 3 أيام عمل",
      driver_complaint:
        "🚗 للإبلاغ عن سائق:\nيرجى تقديم:\n• رقم الرحلة\n• وصف المشكلة\n• أي إثبات (صورة)\nسيتم التحقيق خلال 24 ساعة",
      rating_issue: "⭐ لا يمكن تغيير التقييم بعد إرساله.\nللاستفسار، تواصل مع الدعم وسنراجع الحالة.",
    };

    return (
      responses[topic] ||
      (await this.ai.ask("أنت مساعد دعم منصة وُصلة. قدّم رداً مفيداً بالعربية على الاستفسار التالي:", topic))
    );
  }

  /** Categorize and prioritize tickets automatically */
  async categorizeTicket(ticket: Pick<SupportTicket, "subject" | "description" | "requesterRole">): Promise<{
    category: string;
    priority: "low" | "normal" | "high" | "critical";
    estimatedResolution: string;
    department: string;
  }> {
    const result = await this.ai.askJSON<{
      category: string;
      priority: string;
      estimatedResolution: string;
      department: string;
    }>(
      `صنّف تذكرة الدعم التالية وحدد أولويتها.
الأقسام: الدعم المالي، الدعم الفني، العمليات، خدمة العملاء، الامتثال.
الأولوية: low, normal, high, critical.
رد بـ JSON: { category, priority, estimatedResolution, department }`,
      JSON.stringify(ticket),
    );

    if (result) {
      const valid: Array<"low" | "normal" | "high" | "critical"> = ["low", "normal", "high", "critical"];
      return {
        category: result.category,
        priority: valid.includes(result.priority as any) ? (result.priority as any) : "normal",
        estimatedResolution: result.estimatedResolution,
        department: result.department,
      };
    }

    return {
      category: "أخرى",
      priority: "normal",
      estimatedResolution: "24 ساعة",
      department: "خدمة العملاء",
    };
  }
}

export const defaultSmartSupport = new SmartSupport();
