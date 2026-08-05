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

import type { WalletService } from "@waslah/application/financial/wallet-service.js";
import type { SubscriptionService, SubscriberType, BillingCycle } from "@waslah/application/financial/subscription-service.js";
import type { InvoiceService } from "@waslah/application/financial/invoice-service.js";
import type { SubscriptionPlan } from "@waslah/domain/subscription/index.js";

export interface BotsFinancials {
  walletService: WalletService;
  subscriptionService: SubscriptionService;
  invoiceService: InvoiceService;
}

export interface WalletBalance {
  balance: number;
  pendingBalance: number;
}


export class BotsFinancialAdapter {
  constructor(private system: BotsFinancials) {}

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
}
