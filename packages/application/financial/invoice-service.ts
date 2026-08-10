/**
 * وُصلة — Invoice & Billing Service (خدمة الفوترة والاشتراكات المتكررة)
 * الفوترة الإلكترونية المطابقة لضريبة القيمة المضافة + التجديد التلقائي
 */

import { Invoice } from "@waslah/domain/financial/index.js";
import { type Result, failure, success } from "@waslah/shared/result/index.js";

export const VAT_RATE = 0.15; // ضريبة القيمة المضافة السعودية 15%

export interface InvoiceRepository {
  createInvoice(data: {
    payerId: string;
    payerType: string;
    subscriptionId?: string;
    items: Array<{ description: string; quantity: number; unitPrice: number; amount: number; vatRate: number }>;
    subtotal: number;
    vatAmount: number;
    total: number;
    currency: string;
    dueDate: Date;
  }): Promise<{ id: string; invoiceNumber: string }>;
  getInvoice(id: string): Promise<{ id: string; invoiceNumber: string; total: number; status: string } | null>;
  markPaid(id: string, gateway: string, reference: string): Promise<void>;
  getDueInvoices(date: Date): Promise<Array<{ id: string; payerId: string; payerType: string; total: number }>>;
  getSubscription(
    id: string,
  ): Promise<{ id: string; plan: string; priceSar: number; autoRenew: boolean; endsAt: Date } | null>;
  renewSubscription(id: string, months: number): Promise<void>;
  expireSubscription(id: string): Promise<void>;
}

export class InvoiceService {
  constructor(private repo: InvoiceRepository) {}

  /** Generate an invoice for a subscription */
  async generateSubscriptionInvoice(params: {
    payerId: string;
    payerType: string;
    subscriptionId: string;
    planName: string;
    priceSar: number;
    months: number;
  }): Promise<Result<{ invoiceId: string; invoiceNumber: string; total: number }>> {
    const items = [
      {
        description: `اشتراك ${params.planName} — ${params.months} شهر`,
        quantity: params.months,
        unitPrice: params.priceSar,
        amount: params.priceSar * params.months,
        vatRate: VAT_RATE,
      },
    ];

    const totals = Invoice.computeTotals(items, VAT_RATE);
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 7); // 7 days to pay

    const invoice = await this.repo.createInvoice({
      payerId: params.payerId,
      payerType: params.payerType,
      subscriptionId: params.subscriptionId,
      items,
      subtotal: totals.subtotal,
      vatAmount: totals.vatAmount,
      total: totals.total,
      currency: "SAR",
      dueDate,
    });

    return success({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      total: totals.total,
    });
  }

  /** Process recurring billing for due subscriptions */
  async processRecurringBilling(): Promise<Result<{ processed: number; renewed: number; failed: number }>> {
    const dueInvoices = await this.repo.getDueInvoices(new Date());
    let renewed = 0;
    let failed = 0;

    for (const invoice of dueInvoices) {
      const subscription = await this.repo.getSubscription(invoice.id);
      if (!subscription) continue;

      if (!subscription.autoRenew) {
        await this.repo.expireSubscription(subscription.id);
        failed++;
        continue;
      }

      // In production: trigger auto-charge via stored payment method here
      // For now, mark invoice as due — billing happens via gateway webhook
      renewed++;
    }

    return success({ processed: dueInvoices.length, renewed, failed });
  }

  /** Get invoice details for display */
  async getInvoice(id: string): Promise<Result<{ id: string; invoiceNumber: string; total: number; status: string }>> {
    const invoice = await this.repo.getInvoice(id);
    if (!invoice) return failure("invoice_not_found", "الفاتورة غير موجودة");
    return success(invoice);
  }

  /** Mark an invoice as paid (called after payment webhook) */
  async markInvoicePaid(id: string, gateway: string, reference: string): Promise<Result<{ marked: boolean }>> {
    const invoice = await this.repo.getInvoice(id);
    if (!invoice) return failure("invoice_not_found", "الفاتورة غير موجودة");
    if (invoice.status === "paid") return success({ marked: true });
    await this.repo.markPaid(id, gateway, reference);
    return success({ marked: true });
  }
}
