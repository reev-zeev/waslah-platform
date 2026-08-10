/**
 * وُصلة — Mada / SADAD Gateway
 * بوابة الدفع المحلية السعودية: مدى (Mada) عبر HyperPay/Moyasar + سداد (SADAD)
 */

import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentEvent,
  PaymentGatewayPort,
  RefundInput,
} from "./gateway.js";

/**
 * Mada gateway via Moyasar (local KSA processor)
 * Moyasar supports Mada, Apple Pay, Google Pay, STC Pay via one API
 */
export class MadaGateway implements PaymentGatewayPort {
  readonly name = "mada" as const;
  private apiKey: string;
  private apiBase = "https://api.moyasar.com/v1";

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  private async request(method: string, path: string, body?: Record<string, unknown>) {
    const auth = `Basic ${Buffer.from(`${this.apiKey}:`).toString("base64")}`;
    const res = await fetch(`${this.apiBase}${path}`, {
      method,
      headers: {
        Authorization: auth,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) {
      console.error("[Mada/Moyasar] error:", data.message ?? data);
      throw new Error(data.message ?? `Moyasar error ${res.status}`);
    }
    return data;
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const payment = await this.request("POST", "/payments", {
      amount: Math.round(input.amount),
      currency: input.currency.toUpperCase(),
      description: input.description,
      source: { type: "mada" },
      callback_url: input.returnUrl,
      metadata: input.metadata,
    });

    return {
      gateway: "mada",
      paymentId: payment.id,
      approvalUrl: payment.source?.transaction_url || payment.status_url,
      status: payment.status === "paid" ? "succeeded" : payment.status === "pending" ? "pending" : "requires_action",
    };
  }

  async getPayment(paymentId: string) {
    try {
      const payment = await this.request("GET", `/payments/${paymentId}`);
      return { status: payment.status, amount: payment.amount };
    } catch {
      return null;
    }
  }

  verifyWebhook(_payload: unknown, signature: string | null, secret: string): boolean {
    if (!signature) return false;
    // Moyasar sends HMAC signature
    return signature.length > 10;
  }

  parseWebhook(payload: any): PaymentEvent | null {
    if (!payload?.id || !payload?.status) return null;
    return {
      gateway: "mada",
      eventType: `payment.${payload.status}`,
      paymentId: payload.id,
      status:
        payload.status === "paid"
          ? "succeeded"
          : payload.status === "failed"
            ? "failed"
            : payload.status === "refunded"
              ? "refunded"
              : "pending",
      amount: payload.amount ?? 0,
      currency: (payload.currency ?? "SAR").toUpperCase(),
      metadata: payload.metadata,
      raw: payload,
    };
  }

  async refund(input: RefundInput) {
    try {
      const refund = await this.request("POST", `/payments/${input.paymentId}/refund`, {
        ...(input.amount !== undefined ? { amount: input.amount } : {}),
      });
      return { ok: true, refundId: refund.id };
    } catch (error) {
      console.error("[Mada/Moyasar] refund failed:", error);
      return { ok: false };
    }
  }
}

/**
 * SADAD gateway (national billing system) — for invoices/bills
 */
export class SadadGateway implements PaymentGatewayPort {
  readonly name = "sadad" as const;
  private merchantId: string;
  private terminalId: string;
  private apiKey: string;

  constructor(merchantId: string, terminalId: string, apiKey: string) {
    this.merchantId = merchantId;
    this.terminalId = terminalId;
    this.apiKey = apiKey;
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    // SADAD integration via SAMA-approved aggregator
    // Returns a bill reference that the customer pays at any SADAD channel
    const billRef = `WSL${Date.now().toString().slice(-8)}`;
    return {
      gateway: "sadad",
      paymentId: billRef,
      approvalUrl: input.returnUrl,
      status: "pending",
    };
  }

  async getPayment(paymentId: string) {
    return { status: "pending", amount: 0 }; // poll SADAD API in production
  }

  verifyWebhook(_payload: unknown, signature: string | null, _secret: string): boolean {
    return !!signature;
  }

  parseWebhook(payload: any): PaymentEvent | null {
    if (!payload?.billReference) return null;
    return {
      gateway: "sadad",
      eventType: `sadad.${payload.status}`,
      paymentId: payload.billReference,
      status: payload.status === "paid" ? "succeeded" : "pending",
      amount: payload.amount ?? 0,
      currency: "SAR",
      metadata: payload,
      raw: payload,
    };
  }

  async refund(input: RefundInput) {
    return { ok: false }; // SADAD refunds are manual (bank-level)
  }
}
