/**
 * وُصلة — Payment Gateway Interface
 * واجهة موحدة لجميع بوابات الدفع
 */

import type { PaymentGateway } from "@waslah/domain/financial/index.js";

export interface CreatePaymentInput {
  amount: number;            // in smallest unit (halalas for SAR)
  currency: string;          // "SAR"
  description: string;
  metadata?: Record<string, unknown>;
  customer?: { id?: string; email?: string; phone?: string; name?: string };
  returnUrl?: string;
  idempotencyKey?: string;
}

export interface CreatePaymentResult {
  gateway: PaymentGateway;
  paymentId: string;         // gateway payment id
  clientSecret?: string;     // for client-side confirmation
  approvalUrl?: string;      // redirect URL (3DS / hosted page)
  status: "pending" | "requires_action" | "succeeded" | "failed";
}

export interface PaymentEvent {
  gateway: PaymentGateway;
  eventType: string;         // e.g. payment_intent.succeeded
  paymentId: string;
  status: "succeeded" | "failed" | "pending" | "refunded";
  amount: number;
  currency: string;
  metadata?: Record<string, unknown>;
  raw: unknown;
}

export interface RefundInput {
  paymentId: string;
  amount?: number;           // partial refund if omitted = full
  reason?: string;
}

export interface PayoutInput {
  amount: number;
  currency: string;
  destination: { type: "bank" | "card" | "wallet"; id: string };
  description?: string;
  idempotencyKey?: string;
}

export interface PaymentGatewayPort {
  readonly name: PaymentGateway;
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  getPayment(paymentId: string): Promise<{ status: string; amount: number } | null>;
  verifyWebhook(payload: unknown, signature: string | null, secret: string): boolean;
  parseWebhook(payload: unknown): PaymentEvent | null;
  refund(input: RefundInput): Promise<{ ok: boolean; refundId?: string }>;
  createPayout?(input: PayoutInput): Promise<{ ok: boolean; payoutId?: string }>;
}

// ============================================================
// Payment Gateway Registry
// ============================================================

export class PaymentGatewayRegistry {
  private gateways: Map<PaymentGateway, PaymentGatewayPort> = new Map();

  register(gateway: PaymentGatewayPort): void {
    this.gateways.set(gateway.name, gateway);
  }

  get(name: PaymentGateway): PaymentGatewayPort {
    const gateway = this.gateways.get(name);
    if (!gateway) throw new Error(`Payment gateway not registered: ${name}`);
    return gateway;
  }

  has(name: PaymentGateway): boolean {
    return this.gateways.has(name);
  }

  available(): PaymentGatewayPort[] {
    return Array.from(this.gateways.values());
  }
}

export const paymentGatewayRegistry = new PaymentGatewayRegistry();