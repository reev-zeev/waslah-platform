/**
 * وُصلة — Subscription Service (خدمة الاشتراكات المتكاملة)
 * ربط نظام الاشتراكات بالفوترة الإلكترونية والدفع المتكرر
 *
 * دورة حياة الاشتراك:
 *   trial → pending (بانتظار الدفع) → active → (تجديد) → active → expired/cancelled
 *
 * التدفق: شراء اشتراك → توليد فاتورة (VAT 15%) → بدء الدفع → نجاح → تفعيل
 * التجديد التلقائي: جولة دورية → فاتورة جديدة → دفع متكرر → تمديد الاشتراك
 */

import { type SubscriptionPlan, getPlanPrice } from "@waslah/domain/subscription/index.js";
import { type Result, failure, success } from "@waslah/shared/result/index.js";
import type { InvoiceService } from "./invoice-service.js";
import type { PaymentService } from "./payment-service.js";

export type BillingCycle = "monthly" | "quarterly" | "yearly";
export type SubscriberType = "driver" | "merchant" | "enterprise";

export interface SubscriptionRepo {
  createSubscription(data: {
    subscriberId: string;
    subscriberType: SubscriberType;
    plan: SubscriptionPlan;
    priceSar: number;
    billingCycle: BillingCycle;
    autoRenew: boolean;
    trialEndsAt?: Date;
  }): Promise<{ id: string }>;

  getSubscription(id: string): Promise<{
    id: string;
    subscriberId: string;
    subscriberType: SubscriberType;
    plan: string;
    priceSar: number;
    billingCycle: string;
    status: string;
    autoRenew: boolean;
    trialEndsAt?: Date;
    endsAt: Date;
  } | null>;

  getActiveBySubscriber(
    subscriberId: string,
    subscriberType: SubscriberType,
  ): Promise<{
    id: string;
    plan: string;
    priceSar: number;
    endsAt: Date;
    status: string;
  } | null>;

  /** Subscriptions expiring within a window (candidates for auto-renew) */
  getExpiring(
    from: Date,
    to: Date,
    limit?: number,
  ): Promise<
    Array<{
      id: string;
      subscriberId: string;
      subscriberType: SubscriberType;
      plan: string;
      priceSar: number;
      autoRenew: boolean;
      endsAt: Date;
    }>
  >;

  /** Stored default payment method for auto-charge */
  getSavedPaymentMethod(subscriberId: string): Promise<{
    gateway: string;
    paymentMethodId: string;
  } | null>;

  activate(id: string, endsAt: Date): Promise<void>;
  renew(id: string, newEndsAt: Date): Promise<void>;
  cancel(id: string): Promise<void>;
  expire(id: string): Promise<void>;
  updatePlan(id: string, plan: SubscriptionPlan, priceSar: number): Promise<void>;
  updateAutoRenew(id: string, autoRenew: boolean): Promise<void>;
}

/** Months per billing cycle */
export function cycleMonths(cycle: BillingCycle): number {
  switch (cycle) {
    case "monthly":
      return 1;
    case "quarterly":
      return 3;
    case "yearly":
      return 12;
  }
}

/** Base monthly price for a plan (من platform_settings إن وُجدت، وإلا القيمة الافتراضية) */
export function planMonthlyPrice(plan: SubscriptionPlan): number {
  return getPlanPrice(plan);
}

export class SubscriptionService {
  constructor(
    private repo: SubscriptionRepo,
    private invoiceService: InvoiceService,
    private paymentService: PaymentService,
  ) {}

  // ============================================================
  // Read active subscription (for bot status display)
  // ============================================================
  async getActive(subscriberId: string, subscriberType: SubscriberType) {
    return this.repo.getActiveBySubscriber(subscriberId, subscriberType);
  }

  // ============================================================
  // Start a free trial (no payment) — one active subscription per subscriber
  // ============================================================
  async startTrial(params: {
    subscriberId: string;
    subscriberType: SubscriberType;
    trialMonths: number;
    trialService?: "ride" | "delivery";
  }): Promise<Result<{ id: string; trialEndsAt: Date; alreadyActive: boolean }>> {
    // لا يُسمح بأكثر من اشتراك نشط واحد
    const existing = await this.repo.getActiveBySubscriber(params.subscriberId, params.subscriberType);
    if (existing) {
      return success({ id: existing.id, trialEndsAt: existing.endsAt, alreadyActive: true });
    }

    const trialEndsAt = new Date();
    trialEndsAt.setMonth(trialEndsAt.getMonth() + Math.max(1, params.trialMonths));

    const sub = await this.repo.createSubscription({
      subscriberId: params.subscriberId,
      subscriberType: params.subscriberType,
      plan: "trial",
      priceSar: 0,
      billingCycle: "monthly",
      autoRenew: false,
      trialEndsAt,
    });
    // فعّل فوراً (التجربة لا تحتاج دفعاً)
    await this.repo.activate(sub.id, trialEndsAt);
    return success({ id: sub.id, trialEndsAt, alreadyActive: false });
  }

  // ============================================================
  // Purchase a new subscription
  // ============================================================
  async purchase(params: {
    subscriberId: string;
    subscriberType: SubscriberType;
    plan: SubscriptionPlan;
    billingCycle?: BillingCycle;
    autoRenew?: boolean;
    gateway: string;
    returnUrl?: string;
    customer?: { email?: string; phone?: string; name?: string };
    idempotencyKey: string;
  }): Promise<
    Result<{
      subscriptionId: string;
      invoiceId: string;
      invoiceNumber: string;
      total: number;
      payment: { gateway: string; paymentId: string; clientSecret?: string; approvalUrl?: string; status: string };
    }>
  > {
    const cycle = params.billingCycle ?? "monthly";
    const autoRenew = params.autoRenew ?? true;
    const monthlyPrice = planMonthlyPrice(params.plan);
    const periodPrice = Math.round(monthlyPrice * cycleMonths(cycle) * 100) / 100;

    // 1. Create subscription record (pending)
    const sub = await this.repo.createSubscription({
      subscriberId: params.subscriberId,
      subscriberType: params.subscriberType,
      plan: params.plan,
      priceSar: periodPrice,
      billingCycle: cycle,
      autoRenew,
    });

    // 2. Generate invoice (VAT 15%)
    const invoice = await this.invoiceService.generateSubscriptionInvoice({
      payerId: params.subscriberId,
      payerType: params.subscriberType,
      subscriptionId: sub.id,
      planName: params.plan,
      priceSar: monthlyPrice,
      months: cycleMonths(cycle),
    });
    if (!invoice.ok) return failure(invoice.error.code, invoice.error.message);
    const inv = invoice.value;

    // 3. Initiate payment via gateway
    const payment = await this.paymentService.initiatePayment({
      purpose: "subscription",
      payerId: params.subscriberId,
      payerType: params.subscriberType,
      amount: inv.total,
      currency: "SAR",
      description: `اشتراك ${params.plan} — ${cycle}`,
      gateway: params.gateway,
      returnUrl: params.returnUrl,
      subscriptionId: sub.id,
      invoiceId: inv.invoiceId,
      idempotencyKey: params.idempotencyKey,
      customer: params.customer,
    });
    if (!payment.ok) return failure(payment.error.code, payment.error.message);

    return success({
      subscriptionId: sub.id,
      invoiceId: inv.invoiceId,
      invoiceNumber: inv.invoiceNumber,
      total: inv.total,
      payment: payment.value,
    });
  }

  // ============================================================
  // Activate a subscription after confirmed payment
  // (called from the payment webhook when purpose = subscription)
  // ============================================================
  async onPaymentSucceeded(params: {
    subscriptionId: string;
    invoiceId: string;
    gateway: string;
    paymentId: string;
  }): Promise<Result<{ activated: boolean; endsAt: Date }>> {
    const sub = await this.repo.getSubscription(params.subscriptionId);
    if (!sub) return failure("subscription_not_found", "الاشتراك غير موجود");

    // Mark invoice paid
    await this.invoiceService.markInvoicePaid(params.invoiceId, params.gateway, params.paymentId);

    const cycle = (sub.billingCycle ?? "monthly") as BillingCycle;
    const endsAt = new Date();
    endsAt.setMonth(endsAt.getMonth() + cycleMonths(cycle));

    if (sub.status === "active") {
      // renewal — extend from current end
      const base = sub.endsAt > new Date() ? sub.endsAt : new Date();
      const renewedEnd = new Date(base);
      renewedEnd.setMonth(renewedEnd.getMonth() + cycleMonths(cycle));
      await this.repo.renew(params.subscriptionId, renewedEnd);
      return success({ activated: true, endsAt: renewedEnd });
    }

    // new / pending / trial → activate
    await this.repo.activate(params.subscriptionId, endsAt);
    return success({ activated: true, endsAt });
  }

  // ============================================================
  // Auto-renewal sweep (recurring billing) — run daily
  // ============================================================
  async processRenewals(now: Date = new Date()): Promise<
    Result<{
      due: number;
      renewed: number;
      charged: number;
      expired: number;
    }>
  > {
    // Window: subscriptions expiring in the next 3 days
    const from = now;
    const to = new Date(now.getTime() + 3 * 24 * 3600_000);
    const due = await this.repo.getExpiring(from, to, 200);

    let renewed = 0;
    let charged = 0;
    let expired = 0;

    for (const sub of due) {
      if (!sub.autoRenew) {
        await this.repo.expire(sub.id);
        expired++;
        continue;
      }

      // Generate new invoice for next cycle
      const cycle = "monthly" as BillingCycle;
      const invoice = await this.invoiceService.generateSubscriptionInvoice({
        payerId: sub.subscriberId,
        payerType: sub.subscriberType,
        subscriptionId: sub.id,
        planName: sub.plan,
        priceSar: sub.priceSar,
        months: cycleMonths(cycle),
      });
      if (!invoice.ok) {
        expired++;
        continue;
      }

      // Auto-charge with saved payment method (if any)
      const saved = await this.repo.getSavedPaymentMethod(sub.subscriberId);
      if (saved) {
        const pay = await this.paymentService.initiatePayment({
          purpose: "subscription",
          payerId: sub.subscriberId,
          payerType: sub.subscriberType,
          amount: invoice.value.total,
          currency: "SAR",
          description: `تجديد اشتراك ${sub.plan}`,
          gateway: saved.gateway,
          subscriptionId: sub.id,
          invoiceId: invoice.value.invoiceId,
          idempotencyKey: `renew_${sub.id}_${now.toISOString().slice(0, 10)}`,
          customer: { name: sub.subscriberId },
        });
        if (pay.ok) {
          charged++;
          renewed++;
        } else {
          expired++;
        }
      } else {
        // No saved payment → invoice issued, remind user (kept active until due)
        renewed++;
      }
    }

    return success({ due: due.length, renewed, charged, expired });
  }

  // ============================================================
  // Cancel / auto-renew toggle
  // ============================================================
  async cancel(subscriptionId: string): Promise<Result<{ cancelled: boolean }>> {
    const sub = await this.repo.getSubscription(subscriptionId);
    if (!sub) return failure("subscription_not_found", "الاشتراك غير موجود");
    await this.repo.cancel(subscriptionId);
    return success({ cancelled: true });
  }

  async setAutoRenew(subscriptionId: string, enabled: boolean): Promise<Result<{ autoRenew: boolean }>> {
    const sub = await this.repo.getSubscription(subscriptionId);
    if (!sub) return failure("subscription_not_found", "الاشتراك غير موجود");
    await this.repo.updateAutoRenew(subscriptionId, enabled);
    return success({ autoRenew: enabled });
  }

  // ============================================================
  // Plan change (upgrade/downgrade) — prorated invoice on upgrade
  // ============================================================
  async changePlan(
    subscriptionId: string,
    newPlan: SubscriptionPlan,
  ): Promise<
    Result<{
      newPrice: number;
      invoiceId?: string;
    }>
  > {
    const sub = await this.repo.getSubscription(subscriptionId);
    if (!sub) return failure("subscription_not_found", "الاشتراك غير موجود");

    const newPrice = planMonthlyPrice(newPlan);
    const cycle = (sub.billingCycle ?? "monthly") as BillingCycle;
    const currentTotal = sub.priceSar;
    const newTotal = Math.round(newPrice * cycleMonths(cycle) * 100) / 100;
    const delta = newTotal - currentTotal;

    if (delta > 0) {
      // Upgrade — invoice the difference
      const invoice = await this.invoiceService.generateSubscriptionInvoice({
        payerId: sub.subscriberId,
        payerType: sub.subscriberType,
        subscriptionId,
        planName: newPlan,
        priceSar: delta,
        months: 1,
      });
      if (invoice.ok) {
        await this.repo.updatePlan(subscriptionId, newPlan, newTotal);
        return success({ newPrice: newTotal, invoiceId: invoice.value.invoiceId });
      }
      return failure("change_failed", "تعذر توليد فاتورة الترقية");
    }

    // Downgrade — apply immediately
    await this.repo.updatePlan(subscriptionId, newPlan, newTotal);
    return success({ newPrice: newTotal });
  }
}
