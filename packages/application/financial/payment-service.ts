/**
 * وُصلة — Payment Service (خدمة الدفع)
 * معالجة المدفوعات عبر البوابات: Stripe, Mada, STC Pay, Telegram
 * + الفوترة الإلكترونية + معالجة الـ Webhooks
 */

import { success, failure, type Result } from "@waslah/shared/result/index.js";
import {
  PaymentGatewayRegistry,
  type PaymentEvent,
} from "@waslah/infrastructure/payment/gateway.js";
import { WalletService } from "./wallet-service.js";

export type PaymentPurpose = "subscription" | "wallet_topup" | "invoice" | "ride_payment";

export interface PaymentRequest {
  purpose: PaymentPurpose;
  payerId: string;
  payerType: "driver" | "merchant" | "enterprise" | "rider";
  amount: number;           // SAR (converted to smallest unit in gateway)
  currency?: string;
  description: string;
  gateway: string;          // "stripe" | "mada" | "stcpay" | "telegram"
  returnUrl?: string;
  subscriptionId?: string;
  invoiceId?: string;
  idempotencyKey: string;
  customer?: { email?: string; phone?: string; name?: string };
}

export interface PaymentResult {
  transactionId: string;
  gateway: string;
  paymentId: string;
  clientSecret?: string;
  approvalUrl?: string;
  status: "pending" | "requires_action" | "succeeded";
}

export interface PaymentRepository {
  createPaymentRecord(record: {
    idempotencyKey: string;
    payerId: string;
    payerType: string;
    purpose: string;
    amount: number;
    currency: string;
    gateway: string;
    status: string;
    description: string;
    subscriptionId?: string;
    invoiceId?: string;
  }): Promise<{ id: string }>;
  getPaymentRecord(idempotencyKey: string): Promise<{ id: string; status: string } | null>;
  updatePaymentStatus(recordId: string, status: string, paymentId?: string): Promise<void>;
  onPaymentSucceeded(event: PaymentEvent): Promise<{
    purpose: string;
    payerId: string;
    subscriptionId?: string;
    invoiceId?: string;
  } | null>;
  onPaymentFailed(event: PaymentEvent): Promise<void>;
}

export interface PaymentSuccessHook {
  (event: PaymentEvent, record: {
    purpose: string;
    payerId: string;
    subscriptionId?: string;
    invoiceId?: string;
  }): Promise<void>;
}

export class PaymentService {
  private successHooks: PaymentSuccessHook[] = [];

  constructor(
    private repo: PaymentRepository,
    private walletService: WalletService,
    private registry: PaymentGatewayRegistry
  ) {}

  /** Register a callback fired on successful payment (e.g. activate subscription) */
  onPaymentSuccess(hook: PaymentSuccessHook): void {
    this.successHooks.push(hook);
  }

  /** Initiate a payment via the selected gateway */
  async initiatePayment(request: PaymentRequest): Promise<Result<PaymentResult>> {
    // Idempotency check
    const existing = await this.repo.getPaymentRecord(request.idempotencyKey);
    if (existing) {
      return failure("duplicate_payment", "هذه العملية تمت معالجتها مسبقاً", { recordId: existing.id });
    }

    const gateway = this.registry.get(request.gateway as any);

    const record = await this.repo.createPaymentRecord({
      idempotencyKey: request.idempotencyKey,
      payerId: request.payerId,
      payerType: request.payerType,
      purpose: request.purpose,
      amount: request.amount,
      currency: request.currency ?? "SAR",
      gateway: request.gateway,
      status: "pending",
      description: request.description,
      subscriptionId: request.subscriptionId,
      invoiceId: request.invoiceId,
    });

    try {
      const result = await gateway.createPayment({
        amount: Math.round(request.amount * 100), // SAR → halalas
        currency: request.currency ?? "SAR",
        description: request.description,
        returnUrl: request.returnUrl,
        idempotencyKey: request.idempotencyKey,
        customer: request.customer,
        metadata: {
          purpose: request.purpose,
          payerId: request.payerId,
          payerType: request.payerType,
          subscriptionId: request.subscriptionId,
          invoiceId: request.invoiceId,
          recordId: record.id,
        },
      });

      await this.repo.updatePaymentStatus(record.id, "processing", result.paymentId);

      return success({
        transactionId: record.id,
        gateway: result.gateway,
        paymentId: result.paymentId,
        clientSecret: result.clientSecret,
        approvalUrl: result.approvalUrl,
        status: result.status,
      });
    } catch (error) {
      console.error("[PaymentService] initiate failed:", error);
      await this.repo.updatePaymentStatus(record.id, "failed");
      return failure("gateway_error", "تعذر بدء الدفع، حاول مرة أخرى");
    }
  }

  /** Handle incoming webhook from any gateway */
  async handleWebhook(gatewayName: string, payload: unknown, signature?: string): Promise<Result<{ handled: boolean }>> {
    const gateway = this.registry.get(gatewayName as any);
    const secret = this.getGatewaySecret(gatewayName);

    if (!gateway.verifyWebhook(payload, signature ?? null, secret)) {
      return failure("invalid_signature", "توقيع غير صالح");
    }

    const event = gateway.parseWebhook(payload);
    if (!event) {
      return success({ handled: false });
    }

    switch (event.status) {
      case "succeeded":
        const record = await this.repo.onPaymentSucceeded(event);
        if (record) {
          for (const hook of this.successHooks) {
            try { await hook(event, record); }
            catch (error) { console.error("[PaymentService] success hook failed:", error); }
          }
        }
        break;
      case "failed":
        await this.repo.onPaymentFailed(event);
        break;
      case "refunded":
        // handle refund → wallet credit
        break;
      default:
        // pending — ignore
        break;
    }

    return success({ handled: true });
  }

  /** Refund a payment */
  async refund(paymentId: string, gatewayName: string, amount?: number): Promise<Result<{ ok: boolean; refundId?: string }>> {
    const gateway = this.registry.get(gatewayName as any);
    const result = await gateway.refund({ paymentId, amount });
    return result.ok
      ? success({ ok: true, refundId: result.refundId })
      : failure("refund_failed", "تعذر إجراء الاسترداد");
  }

  private getGatewaySecret(gatewayName: string): string {
    switch (gatewayName) {
      case "stripe": return process.env.STRIPE_WEBHOOK_SECRET || "";
      case "mada": return process.env.MOYASAR_WEBHOOK_SECRET || "";
      case "stcpay": return process.env.STC_PAY_WEBHOOK_SECRET || "";
      default: return process.env.PAYMENT_WEBHOOK_SECRET || "";
    }
  }
}