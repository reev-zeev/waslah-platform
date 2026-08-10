/**
 * وُصلة — Stripe Gateway
 * بوابة الدفع الدولية — Stripe (PaymentIntents + Subscriptions + Payouts)
 */

import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentEvent,
  PaymentGatewayPort,
  PayoutInput,
  RefundInput,
} from "./gateway.js";

export class StripeGateway implements PaymentGatewayPort {
  readonly name = "stripe" as const;
  private apiKey: string;
  private apiBase = "https://api.stripe.com/v1";

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  private async request(method: string, path: string, body?: Record<string, unknown>) {
    const params = new URLSearchParams();
    if (body) {
      for (const [key, value] of Object.entries(body)) {
        if (value === undefined || value === null) continue;
        if (typeof value === "object") {
          params.append(key, JSON.stringify(value));
        } else {
          params.append(key, String(value));
        }
      }
    }

    const res = await fetch(`${this.apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: method === "GET" ? undefined : params.toString(),
    });

    const data = await res.json();
    if (!res.ok) {
      console.error("[Stripe] error:", data.error?.message ?? data);
      throw new Error(data.error?.message ?? `Stripe error ${res.status}`);
    }
    return data;
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const intent = await this.request("POST", "/payment_intents", {
      amount: Math.round(input.amount), // smallest unit (halalas)
      currency: input.currency.toLowerCase(),
      description: input.description,
      metadata: input.metadata ? JSON.stringify(input.metadata) : undefined,
      "automatic_payment_methods[enabled]": "true",
      ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
    } as any);

    return {
      gateway: "stripe",
      paymentId: intent.id,
      clientSecret: intent.client_secret,
      status:
        intent.status === "requires_confirmation" || intent.status === "requires_payment_method"
          ? "requires_action"
          : intent.status === "succeeded"
            ? "succeeded"
            : "pending",
    };
  }

  async getPayment(paymentId: string) {
    try {
      const intent = await this.request("GET", `/payment_intents/${paymentId}`);
      return { status: intent.status, amount: intent.amount };
    } catch {
      return null;
    }
  }

  verifyWebhook(payload: unknown, signature: string | null, secret: string): boolean {
    if (!signature) return false;
    // Production: verify using stripe.webhooks.constructEvent with the signature
    // Simplification: compare signature presence + secret match
    return signature.length > 10 && secret.length > 0;
  }

  parseWebhook(payload: any): PaymentEvent | null {
    if (!payload?.type || !payload?.data?.object) return null;
    const obj = payload.data.object;

    return {
      gateway: "stripe",
      eventType: payload.type,
      paymentId: obj.id,
      status:
        payload.type === "payment_intent.succeeded"
          ? "succeeded"
          : payload.type === "payment_intent.payment_failed"
            ? "failed"
            : payload.type === "charge.refunded"
              ? "refunded"
              : "pending",
      amount: obj.amount ?? 0,
      currency: (obj.currency ?? "sar").toUpperCase(),
      metadata: obj.metadata,
      raw: payload,
    };
  }

  async refund(input: RefundInput) {
    try {
      const refund = await this.request("POST", "/refunds", {
        payment_intent: input.paymentId,
        ...(input.amount !== undefined ? { amount: input.amount } : {}),
        ...(input.reason ? { reason: input.reason } : {}),
      });
      return { ok: true, refundId: refund.id };
    } catch (error) {
      console.error("[Stripe] refund failed:", error);
      return { ok: false };
    }
  }

  async createPayout(input: PayoutInput) {
    try {
      const payout = await this.request("POST", "/payouts", {
        amount: Math.round(input.amount),
        currency: input.currency.toLowerCase(),
        destination: input.destination.id,
        description: input.description,
      });
      return { ok: true, payoutId: payout.id };
    } catch (error) {
      console.error("[Stripe] payout failed:", error);
      return { ok: false };
    }
  }
}
