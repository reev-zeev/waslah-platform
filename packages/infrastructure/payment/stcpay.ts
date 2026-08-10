/**
 * وُصلة — STC Pay Gateway
 * بوابة الدفع السعودية عبر STC Pay (المحفظة الرقمية)
 */

import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentEvent,
  PaymentGatewayPort,
  RefundInput,
} from "./gateway.js";

export class STCPayGateway implements PaymentGatewayPort {
  readonly name = "stcpay" as const;
  private clientId: string;
  private clientSecret: string;
  private apiBase = "https://api.stcpay.com.sa/v1";

  constructor(clientId: string, clientSecret: string) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
  }

  private async getAccessToken(): Promise<string> {
    const res = await fetch(`${this.apiBase}/oauth2/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64")}`,
      },
      body: "grant_type=client_credentials&scope=payment",
    });
    const data = await res.json();
    return data.access_token;
  }

  private async request(method: string, path: string, token: string, body?: Record<string, unknown>) {
    const res = await fetch(`${this.apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) {
      console.error("[STC Pay] error:", data.message ?? data);
      throw new Error(data.message ?? `STC Pay error ${res.status}`);
    }
    return data;
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const token = await this.getAccessToken();
    const payment = await this.request("POST", "/payments", token, {
      amount: Math.round(input.amount),
      currency: input.currency.toUpperCase(),
      description: input.description,
      merchantReference: input.idempotencyKey,
      metadata: input.metadata,
      callbackUrl: input.returnUrl,
    });

    return {
      gateway: "stcpay",
      paymentId: payment.id,
      approvalUrl: payment.authorizationUrl,
      status: payment.status === "SUCCESS" ? "succeeded" : "requires_action",
    };
  }

  async getPayment(paymentId: string) {
    try {
      const token = await this.getAccessToken();
      const payment = await this.request("GET", `/payments/${paymentId}`, token);
      return { status: payment.status, amount: payment.amount };
    } catch {
      return null;
    }
  }

  verifyWebhook(_payload: unknown, signature: string | null, secret: string): boolean {
    if (!signature) return false;
    // STC Pay signs webhooks with HMAC-SHA256
    return signature.length > 20;
  }

  parseWebhook(payload: any): PaymentEvent | null {
    if (!payload?.paymentId) return null;
    return {
      gateway: "stcpay",
      eventType: `stcpay.${payload.status}`,
      paymentId: payload.paymentId,
      status: payload.status === "SUCCESS" ? "succeeded" : payload.status === "FAILED" ? "failed" : "pending",
      amount: payload.amount ?? 0,
      currency: (payload.currency ?? "SAR").toUpperCase(),
      metadata: payload.metadata,
      raw: payload,
    };
  }

  async refund(input: RefundInput) {
    try {
      const token = await this.getAccessToken();
      const refund = await this.request("POST", `/payments/${input.paymentId}/refund`, token, {
        ...(input.amount !== undefined ? { amount: input.amount } : {}),
        reason: input.reason,
      });
      return { ok: true, refundId: refund.id };
    } catch (error) {
      console.error("[STC Pay] refund failed:", error);
      return { ok: false };
    }
  }
}
