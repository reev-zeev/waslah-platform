/**
 * وُصلة — Financial Container
 *
 * حاوية ربط (Composition Root) للخدمات المالية تجمع:
 * - مستودع Supabase الحقيقي (محافظ، معاملات، فواتير، تسويات)
 * - بوابات الدفع المسجلة (Stripe / Mada / STC Pay / Telegram)
 * - خدمات المحفظة والدفع والفوترة
 *
 * وتنتج: WalletService + PaymentService + InvoiceService جاهزة للاستخدام
 */

import { type InvoiceRepository, InvoiceService } from "@waslah/application/financial/invoice-service.js";
import {
  DEFAULT_RETRY_POLICY,
  DoubleChargeGuard,
  type DoubleChargeRepo,
  RetryEngine,
  type RetryRepo,
  WebhookGuard,
  type WebhookGuardRepo,
  type WebhookReceipt,
} from "@waslah/application/financial/payment-safety.js";
import { type PaymentRepository, PaymentService } from "@waslah/application/financial/payment-service.js";
import { type ReportingRepository, ReportingService } from "@waslah/application/financial/reporting-service.js";
import { type SubscriptionRepo, SubscriptionService } from "@waslah/application/financial/subscription-service.js";
import { type WalletRepository, WalletService } from "@waslah/application/financial/wallet-service.js";
import { type SettingsRepository, SettingsService } from "@waslah/application/settings/index.js";
import { setPlanPrice } from "@waslah/domain/subscription/index.js";
import type { PaymentEvent } from "@waslah/infrastructure/payment/gateway.js";
import { paymentGatewayRegistry } from "@waslah/infrastructure/payment/index.js";
import { MadaGateway, SadadGateway } from "@waslah/infrastructure/payment/mada.js";
import { STCPayGateway } from "@waslah/infrastructure/payment/stcpay.js";
import { StripeGateway } from "@waslah/infrastructure/payment/stripe.js";
import { TelegramPaymentsGateway } from "@waslah/infrastructure/payment/telegram-payments.js";
import { getAdminClient } from "@waslah/infrastructure/supabase/client.js";

// ============================================================
// Supabase repository adapter
// ============================================================

export class SupabaseFinancialRepository
  implements
    WalletRepository,
    PaymentRepository,
    InvoiceRepository,
    SubscriptionRepo,
    WebhookGuardRepo,
    RetryRepo,
    DoubleChargeRepo,
    SettingsRepository,
    ReportingRepository
{
  private db = getAdminClient();

  // ---- WalletRepository ----

  async getWallet(ownerId: string, ownerType: string) {
    const { data, error } = await this.db
      .from("wallets")
      .select("id, balance, pending_balance, frozen")
      .eq("owner_id", ownerId)
      .eq("owner_type", ownerType)
      .maybeSingle();

    if (error) {
      console.error("[financial-repo] getWallet error:", error.message);
      return null;
    }
    if (!data) return null;
    return {
      id: data.id,
      balance: data.balance,
      pendingBalance: data.pending_balance,
      frozen: data.frozen,
    };
  }

  async createWallet(ownerId: string, ownerType: string) {
    const { data, error } = await this.db
      .from("wallets")
      .insert({ owner_id: ownerId, owner_type: ownerType })
      .select("id")
      .maybeSingle();

    if (error) {
      // If duplicate (already exists), fetch it
      const existing = await this.getWallet(ownerId, ownerType);
      if (existing) return { id: existing.id };
      throw new Error(`createWallet failed: ${error.message}`);
    }
    if (!data) throw new Error("createWallet returned no row");
    return { id: data.id };
  }

  async creditWallet(walletId: string, amount: number) {
    const { error } = await this.db.rpc("credit_wallet", {
      _wallet_id: walletId,
      _amount: amount,
      _type: "adjustment",
      _idempotency_key: `manual_${Date.now()}_${walletId}`,
    });
    if (error) console.error("[wallet-repo] creditWallet error:", error.message);
  }

  async debitWallet(walletId: string, amount: number): Promise<boolean> {
    const { data, error } = await this.db.rpc("debit_wallet", {
      _wallet_id: walletId,
      _amount: amount,
      _type: "withdrawal",
      _idempotency_key: `debit_${Date.now()}_${walletId}`,
    });
    if (error) {
      console.error("[wallet-repo] debitWallet error:", error.message);
      return false;
    }
    return data?.[0]?.ok ?? false;
  }

  async addPending(walletId: string, amount: number) {
    await this.incrementWallet(walletId, "pending_balance", amount);
  }

  async settlePending(walletId: string, amount: number) {
    await this.incrementWallet(walletId, "pending_balance", -amount);
  }

  private async incrementWallet(walletId: string, column: string, amount: number) {
    const { error } = await this.db.rpc("increment_wallet_column", {
      _wallet_id: walletId,
      _column: column,
      _delta: amount,
    });
    if (error) console.error("[wallet-repo] increment error:", error.message);
  }

  async createTransaction(tx: {
    walletId: string;
    type: string;
    amount: number;
    currency: string;
    idempotencyKey?: string;
    description?: string;
    gateway?: string;
  }) {
    const { data, error } = await this.db
      .from("transactions")
      .insert({
        wallet_id: tx.walletId,
        type: tx.type,
        amount: tx.amount,
        currency: tx.currency,
        status: "pending",
        idempotency_key: tx.idempotencyKey,
        description: tx.description,
        gateway: tx.gateway,
      })
      .select("id")
      .single();

    if (error) throw new Error(`createTransaction failed: ${error.message}`);
    return { id: data.id };
  }

  async getTransaction(idempotencyKey: string) {
    const { data } = await this.db
      .from("transactions")
      .select("id")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    return data ? { id: data.id } : null;
  }

  async completeTransaction(txId: string, referenceId: string) {
    await this.db
      .from("transactions")
      .update({ status: "completed", completed_at: new Date().toISOString(), reference_id: referenceId })
      .eq("id", txId);
  }

  async failTransaction(txId: string, reason: string) {
    await this.db.from("transactions").update({ status: "failed", description: reason }).eq("id", txId);
  }

  // ---- PaymentRepository ----

  async createPaymentRecord(record: {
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
  }) {
    const { data, error } = await this.db
      .from("payment_records")
      .insert({
        idempotency_key: record.idempotencyKey,
        payer_id: record.payerId,
        payer_type: record.payerType,
        purpose: record.purpose,
        amount: record.amount,
        currency: record.currency,
        gateway: record.gateway,
        status: record.status,
        description: record.description,
        subscription_id: record.subscriptionId,
        invoice_id: record.invoiceId,
      })
      .select("id")
      .single();

    if (error) {
      // Duplicate key → return existing
      const existing = await this.getPaymentRecord(record.idempotencyKey);
      if (existing) return { id: existing.id };
      throw new Error(`createPaymentRecord failed: ${error.message}`);
    }
    return { id: data.id };
  }

  async getPaymentRecord(idempotencyKey: string) {
    const { data } = await this.db
      .from("payment_records")
      .select("id, status")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    return data ? { id: data.id, status: data.status } : null;
  }

  async updatePaymentStatus(recordId: string, status: string, paymentId?: string) {
    await this.db
      .from("payment_records")
      .update({
        status,
        ...(paymentId ? { metadata: { gateway_payment_id: paymentId } } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", recordId);
  }

  async onPaymentSucceeded(event: PaymentEvent) {
    const metadata = (event.metadata ?? {}) as Record<string, unknown>;
    const recordId = metadata.recordId as string | undefined;

    if (!recordId) {
      console.warn("[payment] succeeded webhook without recordId:", event.paymentId);
      return null;
    }

    // Update record status
    await this.db
      .from("payment_records")
      .update({ status: "succeeded", updated_at: new Date().toISOString() })
      .eq("id", recordId);

    // Fetch record to determine wallet credit target
    const { data } = await this.db
      .from("payment_records")
      .select("payer_id, payer_type, purpose, amount, subscription_id, invoice_id")
      .eq("id", recordId)
      .single();
    if (!data) return null;

    // For wallet top-up: credit the payer's wallet
    if (data.purpose === "wallet_topup") {
      const wallet = await this.getWallet(data.payer_id, data.payer_type);
      if (wallet) {
        await this.creditWallet(wallet.id, data.amount);
        await this.db.from("transactions").insert({
          wallet_id: wallet.id,
          type: "deposit",
          amount: data.amount,
          currency: "SAR",
          status: "completed",
          gateway: event.gateway,
          reference_id: event.paymentId,
          completed_at: new Date().toISOString(),
        });
      }
    }

    // Return record data so success hooks (e.g. activate subscription) can run
    return {
      purpose: data.purpose,
      payerId: data.payer_id,
      subscriptionId: data.subscription_id ?? undefined,
      invoiceId: data.invoice_id ?? undefined,
    };
  }

  async onPaymentFailed(event: PaymentEvent) {
    const recordId = (event.metadata?.recordId as string) ?? null;
    if (!recordId) return;
    await this.db
      .from("payment_records")
      .update({ status: "failed", updated_at: new Date().toISOString() })
      .eq("id", recordId);
  }

  // ---- InvoiceRepository ----

  async createInvoice(data: {
    payerId: string;
    payerType: string;
    subscriptionId?: string;
    items: Array<{ description: string; quantity: number; unitPrice: number; amount: number; vatRate: number }>;
    subtotal: number;
    vatAmount: number;
    total: number;
    currency: string;
    dueDate: Date;
  }) {
    const invoiceNumber = `WSL-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const { data: row, error } = await this.db
      .from("invoices")
      .insert({
        invoice_number: invoiceNumber,
        payer_id: data.payerId,
        payer_type: data.payerType,
        subscription_id: data.subscriptionId,
        items: data.items,
        subtotal: data.subtotal,
        vat_amount: data.vatAmount,
        total: data.total,
        currency: data.currency,
        due_date: data.dueDate.toISOString(),
        status: "issued",
      })
      .select("id, invoice_number")
      .single();

    if (error) throw new Error(`createInvoice failed: ${error.message}`);
    return { id: row.id, invoiceNumber: row.invoice_number };
  }

  async getInvoice(id: string) {
    const { data } = await this.db
      .from("invoices")
      .select("id, invoice_number, total, status")
      .eq("id", id)
      .maybeSingle();
    return data ? { id: data.id, invoiceNumber: data.invoice_number, total: data.total, status: data.status } : null;
  }

  async markPaid(id: string, gateway: string, reference: string) {
    await this.db
      .from("invoices")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        payment_gateway: gateway,
        payment_reference: reference,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
  }

  async getDueInvoices(date: Date) {
    const { data } = await this.db
      .from("invoices")
      .select("id, payer_id, payer_type, total")
      .eq("status", "issued")
      .lte("due_date", date.toISOString())
      .limit(200);
    return (data ?? []).map((i: any) => ({
      id: i.id,
      payerId: i.payer_id,
      payerType: i.payer_type,
      total: i.total,
    }));
  }

  async renewSubscription(id: string, months: number) {
    const sub = await this.getSubscription(id);
    if (!sub) return;
    const newEnd = sub.endsAt;
    newEnd.setMonth(newEnd.getMonth() + months);
    await this.db.from("subscriptions").update({ ends_at: newEnd.toISOString() }).eq("id", id);
  }

  async expireSubscription(id: string) {
    await this.db.from("subscriptions").update({ status: "expired" }).eq("id", id);
  }

  // ---- SubscriptionRepo ----

  async createSubscription(data: {
    subscriberId: string;
    subscriberType: string;
    plan: string;
    priceSar: number;
    billingCycle: string;
    autoRenew: boolean;
    trialEndsAt?: Date;
  }) {
    const { data: row, error } = await this.db
      .from("subscriptions")
      .insert({
        owner_id: data.subscriberId,
        owner_type: data.subscriberType,
        plan: data.plan,
        price_sar: data.priceSar,
        billing_cycle: data.billingCycle,
        auto_renew: data.autoRenew,
        status: "pending",
        starts_at: new Date().toISOString(),
        ends_at: data.trialEndsAt?.toISOString() ?? new Date().toISOString(),
        trial_ends_at: data.trialEndsAt?.toISOString(),
      })
      .select("id")
      .single();
    if (error) throw new Error(`createSubscription failed: ${error.message}`);
    return { id: row.id };
  }

  async getSubscription(id: string) {
    const { data } = await this.db
      .from("subscriptions")
      .select("id, owner_id, owner_type, plan, price_sar, billing_cycle, status, auto_renew, trial_ends_at, ends_at")
      .eq("id", id)
      .maybeSingle();
    if (!data) return null;
    return {
      id: data.id,
      subscriberId: data.owner_id,
      subscriberType: data.owner_type,
      plan: data.plan,
      priceSar: data.price_sar,
      billingCycle: data.billing_cycle,
      status: data.status,
      autoRenew: data.auto_renew,
      trialEndsAt: data.trial_ends_at ? new Date(data.trial_ends_at) : undefined,
      endsAt: new Date(data.ends_at),
    };
  }

  async getActiveBySubscriber(subscriberId: string, subscriberType: string) {
    const { data } = await this.db
      .from("subscriptions")
      .select("id, plan, price_sar, ends_at, status")
      .eq("owner_id", subscriberId)
      .eq("owner_type", subscriberType)
      .eq("status", "active")
      .order("ends_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    return {
      id: data.id,
      plan: data.plan,
      priceSar: data.price_sar,
      endsAt: new Date(data.ends_at),
      status: data.status,
    };
  }

  async getExpiring(from: Date, to: Date, limit = 200) {
    const { data } = await this.db
      .from("subscriptions")
      .select("id, owner_id, owner_type, plan, price_sar, auto_renew, ends_at")
      .eq("status", "active")
      .gte("ends_at", from.toISOString())
      .lte("ends_at", to.toISOString())
      .limit(limit);
    return (data ?? []).map((s: any) => ({
      id: s.id,
      subscriberId: s.owner_id,
      subscriberType: s.owner_type,
      plan: s.plan,
      priceSar: s.price_sar,
      autoRenew: s.auto_renew,
      endsAt: new Date(s.ends_at),
    }));
  }

  async getSavedPaymentMethod(subscriberId: string) {
    const { data } = await this.db
      .from("payment_records")
      .select("gateway")
      .eq("payer_id", subscriberId)
      .eq("status", "succeeded")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    return { gateway: data.gateway, paymentMethodId: "" };
  }

  async activate(id: string, endsAt: Date) {
    await this.db
      .from("subscriptions")
      .update({ status: "active", ends_at: endsAt.toISOString(), updated_at: new Date().toISOString() })
      .eq("id", id);
  }

  async renew(id: string, newEndsAt: Date) {
    await this.db
      .from("subscriptions")
      .update({ status: "active", ends_at: newEndsAt.toISOString(), updated_at: new Date().toISOString() })
      .eq("id", id);
  }

  async cancel(id: string) {
    await this.db
      .from("subscriptions")
      .update({ status: "cancelled", auto_renew: false, updated_at: new Date().toISOString() })
      .eq("id", id);
  }

  async expire(id: string) {
    await this.db
      .from("subscriptions")
      .update({ status: "expired", updated_at: new Date().toISOString() })
      .eq("id", id);
  }

  async updatePlan(id: string, plan: string, priceSar: number) {
    await this.db
      .from("subscriptions")
      .update({ plan, price_sar: priceSar, updated_at: new Date().toISOString() })
      .eq("id", id);
  }

  async updateAutoRenew(id: string, autoRenew: boolean) {
    await this.db
      .from("subscriptions")
      .update({ auto_renew: autoRenew, updated_at: new Date().toISOString() })
      .eq("id", id);
  }

  // ============================================================
  // ---- Settings Repository (الإعدادات من DB) ----
  // ============================================================

  async getSetting(key: string) {
    const { data } = await this.db
      .from("platform_settings")
      .select("key, value, value_type")
      .eq("key", key)
      .maybeSingle();
    if (!data) return null;
    return { key: data.key, value: data.value, value_type: data.value_type };
  }

  async setSetting(key: string, value: string, valueType = "string", by?: string) {
    await this.db.from("platform_settings").upsert({
      key,
      value,
      value_type: valueType,
      updated_at: new Date().toISOString(),
      updated_by: by,
    });
  }

  async getAllSettings() {
    const { data } = await this.db.from("platform_settings").select("key, value, value_type");
    return (data ?? []).map((s: any) => ({ key: s.key, value: s.value, value_type: s.value_type }));
  }

  // ============================================================
  // ---- Reporting Repository (تقارير المدفوعات والاشتراكات) ----
  // ============================================================

  async getPaymentSummary(opts?: { from?: Date; to?: Date }) {
    let query = this.db.from("payment_records").select("status, amount, gateway");
    if (opts?.from) query = query.gte("created_at", opts.from.toISOString());
    if (opts?.to) query = query.lte("created_at", opts.to.toISOString());
    const { data } = await query;
    const rows = data ?? [];

    const countBy = (s: string) => rows.filter((r: any) => r.status === s).length;
    const sumBy = (s: string) =>
      rows.filter((r: any) => r.status === s).reduce((a: number, r: any) => a + (r.amount ?? 0), 0);

    const byGatewayMap = new Map<string, { gateway: string; count: number; amount: number }>();
    for (const r of rows) {
      const g = (r as any).gateway ?? "unknown";
      const cur = byGatewayMap.get(g) ?? { gateway: g, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += (r as any).amount ?? 0;
      byGatewayMap.set(g, cur);
    }

    return {
      total: rows.length,
      succeeded: countBy("succeeded"),
      pending: countBy("pending") + countBy("processing"),
      failed: countBy("failed"),
      refunded: countBy("refunded"),
      amountSucceeded: sumBy("succeeded"),
      amountPending: sumBy("pending") + sumBy("processing"),
      byGateway: Array.from(byGatewayMap.values()),
    };
  }

  async getRecentPayments(limit = 10, status?: string) {
    let query = this.db
      .from("payment_records")
      .select("id, payer_id, payer_type, purpose, amount, currency, gateway, status, created_at")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (status) query = query.eq("status", status);
    const { data } = await query;
    return (data ?? []).map((r: any) => ({
      id: r.id,
      payerId: r.payer_id,
      payerType: r.payer_type,
      purpose: r.purpose,
      amount: r.amount,
      currency: r.currency,
      gateway: r.gateway,
      status: r.status,
      createdAt: new Date(r.created_at),
    }));
  }

  async getSubscriptionStats() {
    const { data } = await this.db.from("subscriptions").select("status, plan, price_sar");
    const rows = data ?? [];
    const countBy = (s: string) => rows.filter((r: any) => r.status === s).length;
    const active = rows.filter((r: any) => r.status === "active");
    const mrr = active.reduce((a: number, r: any) => a + (r.price_sar ?? 0), 0);

    const byPlanMap = new Map<string, { plan: string; count: number; amount: number }>();
    for (const r of active) {
      const p = r.plan || "unknown";
      const cur = byPlanMap.get(p) ?? { plan: p, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += r.price_sar ?? 0;
      byPlanMap.set(p, cur);
    }

    return {
      active: countBy("active"),
      trial: countBy("trial"),
      pending: countBy("pending"),
      expired: countBy("expired"),
      cancelled: countBy("cancelled"),
      mrr,
      byPlan: Array.from(byPlanMap.values()),
    };
  }

  async getActiveSubscribers(limit = 10) {
    const { data } = await this.db
      .from("subscriptions")
      .select("id, owner_id, owner_type, plan, price_sar, billing_cycle, ends_at")
      .eq("status", "active")
      .order("ends_at", { ascending: true })
      .limit(limit);
    return (data ?? []).map((r: any) => ({
      id: r.id,
      ownerId: r.owner_id,
      ownerType: r.owner_type,
      plan: r.plan,
      priceSar: r.price_sar,
      billingCycle: r.billing_cycle,
      endsAt: new Date(r.ends_at),
    }));
  }

  async getRevenueByPurpose(opts?: { from?: Date; to?: Date }) {
    let query = this.db.from("payment_records").select("purpose, amount, status");
    if (opts?.from) query = query.gte("created_at", opts.from.toISOString());
    if (opts?.to) query = query.lte("created_at", opts.to.toISOString());
    const { data } = await query;
    const rows = data ?? [];
    const map = new Map<string, { purpose: string; count: number; amount: number }>();
    for (const r of rows) {
      if ((r as any).status !== "succeeded") continue;
      const p = (r as any).purpose || "other";
      const cur = map.get(p) ?? { purpose: p, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += (r as any).amount ?? 0;
      map.set(p, cur);
    }
    return Array.from(map.values());
  }

  // ============================================================
  // ---- Webhook Guard Repository (منع إعادة الاستبدال والازدواج) ----
  // ============================================================

  async recordWebhookReceipt(receipt: WebhookReceipt) {
    const { data, error } = await this.db.rpc("record_webhook_receipt", {
      _event_id: receipt.eventId,
      _gateway: receipt.gateway,
      _event_type: receipt.eventType,
      _payment_id: receipt.paymentId,
      _status: receipt.status,
      _hash: receipt.hash,
    });
    if (error) {
      console.error("[safety-repo] record_webhook_receipt error:", error.message);
      return { isDuplicate: true, id: "" };
    }
    const row = Array.isArray(data) ? data[0] : data;
    return { isDuplicate: row?.is_duplicate ?? false, id: row?.id ?? "" };
  }

  async isReplayed(hash: string) {
    const { data } = await this.db.rpc("is_webhook_replayed", { _hash: hash });
    return data ?? false;
  }

  async recordIgnored(reason: string, eventId: string, gateway: string) {
    await this.db.rpc("log_ignored_webhook", { _reason: reason, _event_id: eventId, _gateway: gateway });
  }

  // (الاسم الآخر recordRejected المستخدم في الحارس)
  async recordRejected(reason: string, eventId: string, gateway: string) {
    await this.recordIgnored(reason, eventId, gateway);
  }

  // ============================================================
  // ---- Double-Charge Guard Repository (منع التحصيل المزدوج) ----
  // ============================================================

  async acquireChargeLock(key: string) {
    const { data, error } = await this.db.rpc("acquire_charge_lock", {
      _idempotency_key: key,
      _payment_record_id: null,
      _ttl_seconds: 300,
    });
    if (error) {
      console.error("[safety-repo] acquire_charge_lock error:", error.message);
      return { acquired: false };
    }
    const r = Array.isArray(data) ? data[0] : data;
    if (!r?.acquired) {
      return {
        acquired: false,
        existing: {
          idempotencyKey: key,
          paymentRecordId: r?.existing_record_id,
          status: r?.existing_status,
          lockedAt: new Date(),
          expiresAt: new Date(),
        },
      };
    }
    return {
      acquired: true,
      existing: {
        idempotencyKey: key,
        paymentRecordId: key,
        status: "claimed",
        lockedAt: new Date(),
        expiresAt: new Date(),
      },
    };
  }

  async releaseChargeLock(key: string) {
    await this.db.rpc("release_charge_lock", { _idempotency_key: key });
  }

  async markSettled(key: string, paymentId: string) {
    await this.db.rpc("mark_charge_settled", { _idempotency_key: key, _payment_id: paymentId });
  }

  async isSettled(key: string) {
    const { data } = await this.db.rpc("is_charge_settled", { _idempotency_key: key });
    return data ?? false;
  }

  // ============================================================
  // ---- Retry Repository (إعادة المحاولة) ----
  // ============================================================

  async createAttempt(record: {
    paymentRecordId: string;
    attemptNumber: number;
    status: string;
    errorCode?: string;
    nextRetryAt?: Date;
    idempotencyKey: string;
  }) {
    const { data, error } = await this.db
      .from("payment_attempts")
      .insert({
        payment_record_id: record.paymentRecordId,
        attempt_number: record.attemptNumber,
        status: record.status,
        error_code: record.errorCode,
        idempotency_key: record.idempotencyKey,
        next_retry_at: record.nextRetryAt?.toISOString(),
      })
      .select("id")
      .single();
    if (error) throw new Error(`createAttempt failed: ${error.message}`);
    return { id: data.id };
  }

  async countAttempts(paymentRecordId: string) {
    const { count } = await this.db
      .from("payment_attempts")
      .select("id", { count: "exact", head: true })
      .eq("payment_record_id", paymentRecordId);
    return count ?? 0;
  }

  async getDueRetries(now: Date, limit = 50) {
    // اربط payment_attempts بـ payment_records للحصول على بيانات الدفع لإعادة المحاولة
    const { data } = await this.db
      .from("payment_attempts")
      .select(`
        id,
        payment_record_id,
        attempt_number,
        idempotency_key,
        payment_record:payment_records(gateway, amount, purpose)
      `)
      .lte("next_retry_at", now.toISOString())
      .is("completed_at", null)
      .order("next_retry_at", { ascending: true })
      .limit(limit);
    return (data ?? [])
      .filter((a: any) => a.payment_record)
      .map((a: any) => ({
        paymentRecordId: a.payment_record_id,
        attemptNumber: a.attempt_number,
        idempotencyKey: a.idempotency_key,
        gateway: a.payment_record.gateway,
        amount: a.payment_record.amount,
        purpose: a.payment_record.purpose,
      }));
  }

  async claimForRetry(paymentRecordId: string, attemptNumber: number) {
    // Atomic claim: only if the attempt is still due and uncompleted
    const { data } = await this.db
      .from("payment_attempts")
      .update({ next_retry_at: new Date(Date.now() + 3600_000).toISOString(), error_code: "claimed" })
      .eq("payment_record_id", paymentRecordId)
      .eq("attempt_number", attemptNumber)
      .eq("completed_at", null)
      .select("id");
    return (data?.length ?? 0) > 0;
  }

  async markAttemptCompleted(paymentRecordId: string, attemptNumber: number) {
    await this.db
      .from("payment_attempts")
      .update({ completed_at: new Date().toISOString(), next_retry_at: null })
      .eq("payment_record_id", paymentRecordId)
      .eq("attempt_number", attemptNumber);
  }
}

// ============================================================
// Composition root
// ============================================================

export function buildFinancialSystem(options?: {
  gateways?: Array<"stripe" | "mada" | "sadad" | "stcpay" | "telegram">;
}) {
  const repo = new SupabaseFinancialRepository();

  // Register payment gateways (only those with credentials available)
  const enabled = options?.gateways ?? ["stripe", "mada", "stcpay", "telegram"];

  if (enabled.includes("stripe") && process.env.STRIPE_SECRET_KEY) {
    paymentGatewayRegistry.register(new StripeGateway(process.env.STRIPE_SECRET_KEY));
  }
  if (enabled.includes("mada") && process.env.MOYASAR_API_KEY) {
    paymentGatewayRegistry.register(new MadaGateway(process.env.MOYASAR_API_KEY));
  }
  if (enabled.includes("sadad") && process.env.SADAD_MERCHANT_ID) {
    const sadadMerchantId = process.env.SADAD_MERCHANT_ID;
    paymentGatewayRegistry.register(
      new SadadGateway(sadadMerchantId, process.env.SADAD_TERMINAL_ID || "", process.env.SADAD_API_KEY || ""),
    );
  }
  if (enabled.includes("stcpay") && process.env.STC_PAY_CLIENT_ID) {
    const stcClientId = process.env.STC_PAY_CLIENT_ID;
    const stcClientSecret = process.env.STC_PAY_CLIENT_SECRET || "";
    paymentGatewayRegistry.register(new STCPayGateway(stcClientId, stcClientSecret));
  }
  if (enabled.includes("telegram") && process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN) {
    paymentGatewayRegistry.register(
      new TelegramPaymentsGateway({
        providerToken: process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN,
        botToken: process.env.TELEGRAM_RIDER_BOT_TOKEN || "",
      }),
    );
  }

  const walletService = new WalletService(repo);

  // ---- Payment safety layer (طبقة الحماية) ----
  const webhookGuard = new WebhookGuard(repo);
  const retryEngine = new RetryEngine(repo, {
    ...DEFAULT_RETRY_POLICY,
    maxAttempts: Number(process.env.PAYMENT_RETRY_MAX ?? DEFAULT_RETRY_POLICY.maxAttempts),
    baseDelayMs: Number(process.env.PAYMENT_RETRY_BASE_MS ?? DEFAULT_RETRY_POLICY.baseDelayMs),
    maxDelayMs: Number(process.env.PAYMENT_RETRY_MAX_MS ?? DEFAULT_RETRY_POLICY.maxDelayMs),
  });
  const doubleChargeGuard = new DoubleChargeGuard(repo);

  const paymentService = new PaymentService(
    repo,
    walletService,
    paymentGatewayRegistry,
    webhookGuard,
    doubleChargeGuard,
  );
  const invoiceService = new InvoiceService(repo);
  const subscriptionService = new SubscriptionService(repo, invoiceService, paymentService);

  // Wire webhook → subscription activation for subscription payments
  paymentService.onPaymentSuccess(async (event, record) => {
    if (record.purpose === "subscription" && record.subscriptionId) {
      const res = await subscriptionService.onPaymentSucceeded({
        subscriptionId: record.subscriptionId,
        invoiceId: record.invoiceId ?? "",
        gateway: event.gateway,
        paymentId: event.paymentId,
      });
      if (!res.ok) {
        console.error("[financial] subscription activation failed:", res.error.message);
      }
    }
  });

  /** معالجة إعادة المحاولات المستحقة للدفع */
  async function processDueRetries(limit = 50) {
    const due = await repo.getDueRetries(new Date(), limit);
    let processed = 0;
    for (const item of due) {
      // قفل ذرّي لمنع التزامن بين العمال
      const claimed = await repo.claimForRetry(item.paymentRecordId, item.attemptNumber);
      if (!claimed) continue;

      try {
        // استرداد البوابة وإعادة المحاولة بنفس المرجعية
        const gateway = paymentGatewayRegistry.get(item.gateway as any);
        const result = await gateway.createPayment({
          amount: Math.round(item.amount * 100),
          currency: "SAR",
          description: "إعادة محاولة دفع",
          idempotencyKey: item.idempotencyKey,
        });

        if (result.status === "succeeded") {
          await repo.markAttemptCompleted(item.paymentRecordId, item.attemptNumber);
          await repo.updatePaymentStatus(item.paymentRecordId, "succeeded", result.paymentId);
          processed++;
        } else if (result.status === "requires_action") {
          // حاجة لتفعيل المستخدم — أوقف إعادة المحاولة التلقائية
          await repo.markAttemptCompleted(item.paymentRecordId, item.attemptNumber);
        } else {
          // جدول المحاولة القادمة بتراجع أسّي
          const next = retryEngine.planNext("processing", item.attemptNumber);
          if (next.ok && next.value !== "give_up") {
            const nextAt = new Date(Date.now() + next.value.delayMs);
            await repo.createAttempt({
              paymentRecordId: item.paymentRecordId,
              attemptNumber: next.value.nextAttempt,
              status: "pending",
              nextRetryAt: nextAt,
              idempotencyKey: item.idempotencyKey,
            });
          }
          await repo.markAttemptCompleted(item.paymentRecordId, item.attemptNumber);
        }
      } catch (error) {
        console.error("[retry] attempt failed:", error);
        await repo.markAttemptCompleted(item.paymentRecordId, item.attemptNumber);
      }
    }
    return { due: due.length, processed };
  }

  // ---- Settings: تحميل الأسعار من DB عند الإقلاع (لا أرقام في الكود) ----
  const settingsService = new SettingsService(repo);

  /** تحميل أسعار الاشتراكات من platform_settings (فشل القراءة لا يوقف التشغيل) */
  async function loadSubscriptionPrices(): Promise<void> {
    try {
      await settingsService.warmUp();
      const plans: Array<{ key: string; plan: import("@waslah/domain/subscription/index.js").SubscriptionPlan }> = [
        { key: "subscription.price.rides", plan: "rides" },
        { key: "subscription.price.delivery", plan: "delivery" },
        { key: "subscription.price.combined", plan: "combined" },
        { key: "subscription.price.merchant_basic", plan: "merchant_basic" },
        { key: "subscription.price.merchant_premium", plan: "merchant_premium" },
        { key: "subscription.price.enterprise", plan: "enterprise" },
      ];
      for (const { key, plan } of plans) {
        const price = await settingsService.getNumber(key, -1);
        if (price >= 0) setPlanPrice(plan, price);
      }
      console.log("[settings] loaded subscription prices from DB");
    } catch (error) {
      console.error("[settings] price load failed (using defaults):", error);
    }
  }

  // ---- Reporting: تقارير المدفوعات والاشتراكات للبوتات الإدارية ----
  const reportingService = new ReportingService(repo);

  return {
    repo,
    walletService,
    paymentService,
    invoiceService,
    subscriptionService,
    webhookGuard,
    retryEngine,
    doubleChargeGuard,
    settingsService,
    loadSubscriptionPrices,
    reportingService,
    processDueRetries,
    registry: paymentGatewayRegistry,
  };
}

export type FinancialSystem = ReturnType<typeof buildFinancialSystem>;
