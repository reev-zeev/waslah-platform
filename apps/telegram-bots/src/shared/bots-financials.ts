/**
 * وُصلة — Bots Financial Adapter
 *
 * طبقة ربط الخدمات المالية ببوتات تيليجرام.
 * تقدم واجهة بسيطة للبوتات دون كشف تعقيد الحاوية:
 * - المحفظة: الرصيد، إيداع عبر بوابة، سحب
 * - الاشتراك: شراء/تجديد/إلغاء، اختيار البوابة
 *
 * تُحقن من registry (app-start) بعد تهيئة Supabase.
 */

import type { InvoiceService } from "@waslah/application/financial/invoice-service.js";
import type { PaymentService } from "@waslah/application/financial/payment-service.js";
import type { ReportingService } from "@waslah/application/financial/reporting-service.js";
import type {
  BillingCycle,
  SubscriberType,
  SubscriptionService,
} from "@waslah/application/financial/subscription-service.js";
import type { WalletService } from "@waslah/application/financial/wallet-service.js";
import type { SettingsCache } from "@waslah/application/settings/index.js";
import type { SubscriptionPlan } from "@waslah/domain/subscription/index.js";
import { getPlanPrice } from "@waslah/domain/subscription/index.js";
import { type Result, failure, success } from "@waslah/shared/result/index.js";

export interface BotsFinancials {
  walletService: WalletService;
  subscriptionService: SubscriptionService;
  invoiceService: InvoiceService;
  paymentService?: PaymentService;
  reportingService?: ReportingService;
  settingsService?: SettingsCache;
}

export type RidePaymentMethod = "cash" | "wallet" | "card" | "stcpay";

export interface WalletBalance {
  balance: number;
  pendingBalance: number;
}

export interface RidePaymentResult {
  method: RidePaymentMethod;
  charged: boolean;
  pending: boolean;
  transactionId?: string;
  approvalUrl?: string;
  message: string;
}

export class BotsFinancialAdapter {
  constructor(private system: BotsFinancials) {}

  /** الوصول لخدمة التقارير (للبوتات الإدارية والتحليلات) */
  get reportingService(): ReportingService | undefined {
    return this.system.reportingService;
  }

  /** سعر الباقة من إعدادات المنصة (محمّلة عند الإقلاع) أو الافتراضي. */
  getPlanPrice(plan: SubscriptionPlan): number {
    // getPlanPrice يُقرأ من overrides المحمّلة من platform_settings
    return getPlanPrice(plan);
  }

  /** مدة التجربة المجانية بالأشهر (من platform_settings، افتراضياً 1). */
  async getTrialMonths(): Promise<number> {
    const s = this.system.settingsService;
    if (s) return s.getNumber("subscription.trial_months", 1);
    return 1;
  }

  /** الاشتراك النشط الحالي لمشترك (لعرض الحالة في البوت). */
  async getActiveSubscription(subscriberId: string, subscriberType: SubscriberType) {
    return this.system.subscriptionService.getActive(subscriberId, subscriberType);
  }

  /** بدء تجربة مجانية (شهر افتراضياً). ذريّ: لا يكرّر إن وُجد نشط. */
  async startTrial(params: {
    subscriberId: string;
    subscriberType: SubscriberType;
    trialMonths: number;
    trialService?: "ride" | "delivery";
  }) {
    return this.system.subscriptionService.startTrial(params);
  }

  /** رصيد المحفظة */
  async getBalance(ownerId: string, ownerType: string) {
    const res = await this.system.walletService.getBalance(ownerId, ownerType);
    if (!res.ok) return null;
    return {
      balance: res.value.balance,
      pendingBalance: res.value.pendingBalance,
    } as WalletBalance;
  }

  /** إيداع عبر بوابة */
  async topUp(params: {
    ownerId: string;
    ownerType: string;
    amount: number;
    gateway: string;
    idempotencyKey: string;
    description?: string;
  }) {
    return this.system.walletService.credit({
      ownerId: params.ownerId,
      ownerType: params.ownerType,
      amount: params.amount,
      gateway: params.gateway,
      idempotencyKey: params.idempotencyKey,
      description: params.description ?? "إيداع محفظة",
    });
  }

  /** طلب سحب */
  async requestWithdrawal(params: {
    ownerId: string;
    ownerType: string;
    amount: number;
    method: "bank" | "card" | "wallet";
    destinationId: string;
  }) {
    return this.system.walletService.requestWithdrawal(params);
  }

  /** بدء اشتراك (يولّد فاتورة ويبدأ دفع) */
  async subscribe(params: {
    subscriberId: string;
    subscriberType: SubscriberType;
    plan: SubscriptionPlan;
    gateway: string;
    billingCycle?: BillingCycle;
    idempotencyKey: string;
  }) {
    return this.system.subscriptionService.purchase({
      subscriberId: params.subscriberId,
      subscriberType: params.subscriberType,
      plan: params.plan,
      gateway: params.gateway,
      billingCycle: params.billingCycle,
      idempotencyKey: params.idempotencyKey,
    });
  }

  /** تفعيل اشتراك بعد نجاح دفع */
  async activateSubscription(params: {
    subscriptionId: string;
    invoiceId: string;
    gateway: string;
    paymentId: string;
  }) {
    return this.system.subscriptionService.onPaymentSucceeded(params);
  }

  /** توليد كشف حساب/فاتورة */
  async getInvoice(id: string) {
    return this.system.invoiceService.getInvoice(id);
  }

  /**
   * دفع فوري للرحلة عند الطلب.
   * - cash: لا رسوم (يُدفع للسائق مباشرة)
   * - wallet: خصم من محفظة العميل
   * - card/stcpay: بدء دفع عبر البوابة (قد يتطلب تأكيد/رابط)
   */
  async payRide(params: {
    riderId: string;
    amount: number;
    method: RidePaymentMethod;
    rideId?: string;
    idempotencyKey: string;
  }): Promise<Result<RidePaymentResult>> {
    if (params.amount <= 0) {
      return failure("invalid_amount", "مبلغ غير صالح");
    }

    // 1) نقداً — لا دفع مسبق، يُسدد عند الوصول
    if (params.method === "cash") {
      return success({
        method: "cash",
        charged: false,
        pending: false,
        message: "سيتم الدفع نقداً عند الوصول.",
      });
    }

    // 2) من المحفظة — خصم فوري ذرّي
    if (params.method === "wallet") {
      const res = await this.system.walletService.debit({
        ownerId: params.riderId,
        ownerType: "rider",
        amount: params.amount,
        idempotencyKey: params.idempotencyKey,
        description: `دفع رحلة ${params.rideId ?? ""}`,
      });
      if (!res.ok) {
        return failure(res.error.code, res.error.message, res.error.details);
      }
      return success({
        method: "wallet",
        charged: true,
        pending: false,
        transactionId: res.value.walletId,
        message: `تم خصم ${params.amount} ر.س من محفظتك. الرصيد المتبقي: ${res.value.balance} ر.س`,
      });
    }

    // 3) بطاقة / STC Pay — بدء دفع عبر البوابة
    const paymentService = this.system.paymentService;
    if (!paymentService) {
      return failure("payment_unavailable", "الدفع الإلكتروني غير متاح حالياً");
    }

    const gateway = params.method === "stcpay" ? "stcpay" : "mada";
    const res = await paymentService.initiatePayment({
      purpose: "ride_payment",
      payerId: params.riderId,
      payerType: "rider",
      amount: params.amount,
      currency: "SAR",
      description: `دفع رحلة ${params.rideId ?? ""}`,
      gateway,
      idempotencyKey: params.idempotencyKey,
    });
    if (!res.ok) {
      return failure(res.error.code, res.error.message, res.error.details);
    }

    return success({
      method: params.method,
      charged: res.value.status === "succeeded",
      pending: res.value.status === "requires_action" || res.value.status === "pending",
      transactionId: res.value.transactionId,
      approvalUrl: res.value.approvalUrl,
      message:
        res.value.status === "succeeded" ? `تم دفع ${params.amount} ر.س بنجاح.` : "يُطلب منك إتمام الدفع عبر الرابط.",
    });
  }
}
