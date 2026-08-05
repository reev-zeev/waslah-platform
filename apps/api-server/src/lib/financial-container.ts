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

import { WalletService, type WalletRepository } from "@waslah/application/financial/wallet-service.js";
import { PaymentService, type PaymentRepository } from "@waslah/application/financial/payment-service.js";
import { InvoiceService, type InvoiceRepository } from "@waslah/application/financial/invoice-service.js";
import { paymentGatewayRegistry } from "@waslah/infrastructure/payment/index.js";
import { StripeGateway } from "@waslah/infrastructure/payment/stripe.js";
import { MadaGateway, SadadGateway } from "@waslah/infrastructure/payment/mada.js";
import { STCPayGateway } from "@waslah/infrastructure/payment/stcpay.js";
import { TelegramPaymentsGateway } from "@waslah/infrastructure/payment/telegram-payments.js";
import { getAdminClient } from "@waslah/infrastructure/supabase/client.js";
import type { PaymentEvent } from "@waslah/infrastructure/payment/gateway.js";

// ============================================================
// Supabase repository adapter
// ============================================================

export class SupabaseFinancialRepository
  implements WalletRepository, PaymentRepository, InvoiceRepository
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
    await this.db
      .from("transactions")
      .update({ status: "failed", description: reason })
      .eq("id", txId);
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
      return;
    }

    // Update record status
    await this.db
      .from("payment_records")
      .update({ status: "succeeded", updated_at: new Date().toISOString() })
      .eq("id", recordId);

    // Fetch record to determine wallet credit target
    const { data } = await this.db
      .from("payment_records")
      .select("payer_id, payer_type, purpose, amount")
      .eq("id", recordId)
      .single();
    if (!data) return;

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

    // subscription / invoice handled by SubscriptionService in follow-up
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

  async getSubscription(id: string) {
    const { data } = await this.db
      .from("subscriptions")
      .select("id, plan, price_sar, auto_renew, ends_at")
      .eq("id", id)
      .maybeSingle();
    if (!data) return null;
    return {
      id: data.id,
      plan: data.plan,
      priceSar: data.price_sar,
      autoRenew: data.auto_renew,
      endsAt: new Date(data.ends_at),
    };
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
}

// ============================================================
// Composition root
// ============================================================

export function buildFinancialSystem(options?: { gateways?: Array<"stripe" | "mada" | "sadad" | "stcpay" | "telegram"> }) {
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
    paymentGatewayRegistry.register(new SadadGateway(
      process.env.SADAD_MERCHANT_ID!,
      process.env.SADAD_TERMINAL_ID || "",
      process.env.SADAD_API_KEY || ""
    ));
  }
  if (enabled.includes("stcpay") && process.env.STC_PAY_CLIENT_ID) {
    paymentGatewayRegistry.register(new STCPayGateway(
      process.env.STC_PAY_CLIENT_ID!,
      process.env.STC_PAY_CLIENT_SECRET!
    ));
  }
  if (enabled.includes("telegram") && process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN) {
    paymentGatewayRegistry.register(new TelegramPaymentsGateway({
      providerToken: process.env.TELEGRAM_PAYMENT_PROVIDER_TOKEN,
      botToken: process.env.TELEGRAM_RIDER_BOT_TOKEN || "",
    }));
  }

  const walletService = new WalletService(repo);
  const paymentService = new PaymentService(repo, walletService, paymentGatewayRegistry);
  const invoiceService = new InvoiceService(repo);

  return { repo, walletService, paymentService, invoiceService, registry: paymentGatewayRegistry };
}

export type FinancialSystem = ReturnType<typeof buildFinancialSystem>;