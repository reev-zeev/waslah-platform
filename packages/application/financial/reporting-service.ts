/**
 * وُصلة — Reporting Service (خدمة التقارير المالية)
 *
 * تقارير المدفوعات والاشتراكات لـ (بوت الإدارة + بوت التحليلات):
 * - ملخص المدفوعات حسب الفترة (إجمالي/ناجحة/معلقة/فاشلة + حسب البوابة)
 * - ملخص الاشتراكات (نشط/منتهي/ملغي + إيرادات متكررة)
 * - أحدث المدفوعات والمشتركون النشطون
 *
 * ملاحظة: لا تُستخدم أرقام مبرمجة — الفترات تمرر كمدخلات.
 */

import { type Result, failure, success } from "@waslah/shared/result/index.js";

export interface ReportingRepository {
  /** إحصائيات المدفوعات خلال نافذة زمنية (اختيارية) */
  getPaymentSummary(opts?: { from?: Date; to?: Date }): Promise<{
    total: number;
    succeeded: number;
    pending: number;
    failed: number;
    refunded: number;
    amountSucceeded: number;
    amountPending: number;
    byGateway: Array<{ gateway: string; count: number; amount: number }>;
  }>;

  /** أحدث N من سجلات المدفوعات */
  getRecentPayments(
    limit: number,
    status?: string,
  ): Promise<
    Array<{
      id: string;
      payerId: string;
      payerType: string;
      purpose: string;
      amount: number;
      currency: string;
      gateway: string;
      status: string;
      createdAt: Date;
    }>
  >;

  /** ملخص الاشتراكات */
  getSubscriptionStats(): Promise<{
    active: number;
    trial: number;
    pending: number;
    expired: number;
    cancelled: number;
    mrr: number; // Monthly Recurring Revenue (مجموع أسعار الاشتراكات النشطة)
    byPlan: Array<{ plan: string; count: number; amount: number }>;
  }>;

  /** أحدث المشتركون النشطون */
  getActiveSubscribers(limit?: number): Promise<
    Array<{
      id: string;
      ownerId: string;
      ownerType: string;
      plan: string;
      priceSar: number;
      billingCycle: string;
      endsAt: Date;
    }>
  >;

  /** إيرادات الفترة حسب الهدف (اشتراك/مدونة/رحلة/فاتورة) */
  getRevenueByPurpose(opts?: { from?: Date; to?: Date }): Promise<
    Array<{
      purpose: string;
      count: number;
      amount: number;
    }>
  >;
}

export class ReportingService {
  constructor(private repo: ReportingRepository) {}

  /** تقرير المدفوعات خلال فترة */
  async paymentsReport(opts?: { from?: Date; to?: Date }): Promise<
    Result<{
      summary: {
        total: number;
        succeeded: number;
        pending: number;
        failed: number;
        refunded: number;
        amountSucceeded: number;
        amountPending: number;
        byGateway: Array<{ gateway: string; count: number; amount: number }>;
      };
      recent: Array<{
        id: string;
        payerType: string;
        purpose: string;
        amount: number;
        currency: string;
        gateway: string;
        status: string;
        createdAt: Date;
      }>;
    }>
  > {
    try {
      const summary = await this.repo.getPaymentSummary(opts);
      const recent = await this.repo.getRecentPayments(10);
      return success({ summary, recent });
    } catch (error) {
      console.error("[reporting] payments report failed:", error);
      return failure("report_failed", "تعذر توليد تقرير المدفوعات");
    }
  }

  /** تقرير الاشتراكات */
  async subscriptionsReport(): Promise<
    Result<{
      active: number;
      trial: number;
      pending: number;
      expired: number;
      cancelled: number;
      mrr: number;
      byPlan: Array<{ plan: string; count: number; amount: number }>;
      recentActive: Array<{
        id: string;
        ownerType: string;
        plan: string;
        priceSar: number;
        billingCycle: string;
        endsAt: Date;
      }>;
    }>
  > {
    try {
      const stats = await this.repo.getSubscriptionStats();
      const recentActive = await this.repo.getActiveSubscribers(10);
      return success({ ...stats, recentActive });
    } catch (error) {
      console.error("[reporting] subscriptions report failed:", error);
      return failure("report_failed", "تعذر توليد تقرير الاشتراكات");
    }
  }

  /** إيرادات حسب الغرض */
  async revenueByPurpose(opts?: { from?: Date; to?: Date }): Promise<
    Result<{
      rows: Array<{ purpose: string; count: number; amount: number }>;
    }>
  > {
    try {
      const rows = await this.repo.getRevenueByPurpose(opts);
      return success({ rows });
    } catch (error) {
      console.error("[reporting] revenue by purpose failed:", error);
      return failure("report_failed", "تعذر توليد تقرير الإيرادات");
    }
  }
}
