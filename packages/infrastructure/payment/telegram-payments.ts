/**
 * وُصلة — Telegram Payments API
 * الدفع المباشر داخل البوت عبر Telegram Stars / Provider Token
 */

import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentEvent,
  PaymentGatewayPort,
  RefundInput,
} from "./gateway.js";

export interface TelegramPaymentsConfig {
  providerToken: string;  // from @BotFather → Payments → provider token
  botToken: string;
}

export class TelegramPaymentsGateway implements PaymentGatewayPort {
  readonly name = "telegram" as const;
  private providerToken: string;
  private botToken: string;
  private apiBase: string;

  constructor(config: TelegramPaymentsConfig) {
    this.providerToken = config.providerToken;
    this.botToken = config.botToken;
    this.apiBase = `https://api.telegram.org/bot${config.botToken}`;
  }

  /** Send an invoice to a chat (inline flow) */
  async sendInvoice(params: {
    chatId: number;
    title: string;
    description: string;
    payload: string;
    prices: Array<{ label: string; amount: number }>; // amounts in smallest unit
    photoUrl?: string;
    needPhoneNumber?: boolean;
    providerToken?: string;
  }): Promise<boolean> {
    const body: Record<string, unknown> = {
      chat_id: params.chatId,
      title: params.title.slice(0, 32),
      description: (params.description || "وُصلة").slice(0, 255),
      payload: params.payload,
      currency: "SAR",
      prices: JSON.stringify(params.prices),
      provider_token: params.providerToken ?? this.providerToken,
      need_phone_number: params.needPhoneNumber ?? false,
    };
    if (params.photoUrl) body.photo_url = params.photoUrl;

    try {
      const res = await fetch(`${this.apiBase}/sendInvoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!data.ok) {
        console.error("[Telegram Payments] sendInvoice failed:", data.description);
        return false;
      }
      return true;
    } catch (error) {
      console.error("[Telegram Payments] error:", error);
      return false;
    }
  }

  /** Answer pre-checkout query (must happen within 10 seconds) */
  async answerPreCheckout(
    preCheckoutQueryId: string,
    ok: boolean,
    errorMessage?: string
  ): Promise<boolean> {
    try {
      const res = await fetch(`${this.apiBase}/answerPreCheckoutQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pre_checkout_query_id: preCheckoutQueryId,
          ok,
          ...(ok ? {} : { error_message: errorMessage || "تم رفض الدفع" }),
        }),
      });
      const data = await res.json();
      return data.ok;
    } catch {
      return false;
    }
  }

  // ---- GatewayPort interface (partial — Telegram handles UI flow) ----

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    // For Telegram, the invoice is sent directly from the bot
    return {
      gateway: "telegram",
      paymentId: input.idempotencyKey || `tg_${Date.now()}`,
      status: "pending",
    };
  }

  async getPayment(paymentId: string) {
    return { status: "pending", amount: 0 };
  }

  verifyWebhook(_payload: unknown, signature: string | null, _secret: string): boolean {
    // Telegram updates are verified by update_id idempotency + HMAC at webhook layer
    return true;
  }

  parseWebhook(payload: any): PaymentEvent | null {
    // From successful_payment update
    if (!payload?.successful_payment) return null;
    const sp = payload.successful_payment;
    return {
      gateway: "telegram",
      eventType: "successful_payment",
      paymentId: sp.telegram_payment_charge_id,
      status: "succeeded",
      amount: sp.total_amount,
      currency: sp.currency,
      metadata: { invoice_payload: sp.invoice_payload, provider: sp.provider_payment_charge_id },
      raw: payload,
    };
  }

  async refund(input: RefundInput) {
    return { ok: false }; // Telegram refunds handled by provider dashboard
  }
}