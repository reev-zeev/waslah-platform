/**
 * وُصلة — Unit Tests: Reporting Service
 * اختبار تقارير المدفوعات والاشتراكات (يستدعيها بوت الإدارة والتحليلات)
 */

import { describe, expect, test } from "bun:test";
import { type ReportingRepository, ReportingService } from "../../packages/application/financial/reporting-service.js";

class FakeReportingRepo implements ReportingRepository {
  payments: Array<{ status: string; amount: number; gateway: string; purpose: string; created_at: string }> = [];
  subscriptions: Array<{
    status: string;
    plan: string;
    price_sar: number;
    billing_cycle: string;
    ends_at: string;
    owner_type: string;
    owner_id: string;
  }> = [];

  async getPaymentSummary() {
    const rows = this.payments;
    const countBy = (s: string) => rows.filter((r) => r.status === s).length;
    const sumBy = (s: string) => rows.filter((r) => r.status === s).reduce((a, r) => a + r.amount, 0);
    const map = new Map<string, { gateway: string; count: number; amount: number }>();
    for (const r of rows) {
      const cur = map.get(r.gateway) ?? { gateway: r.gateway, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += r.amount;
      map.set(r.gateway, cur);
    }
    return {
      total: rows.length,
      succeeded: countBy("succeeded"),
      pending: countBy("pending") + countBy("processing"),
      failed: countBy("failed"),
      refunded: countBy("refunded"),
      amountSucceeded: sumBy("succeeded"),
      amountPending: sumBy("pending") + sumBy("processing"),
      byGateway: Array.from(map.values()),
    };
  }

  async getRecentPayments(limit: number) {
    return this.payments.slice(0, limit).map((p, i) => ({
      id: `p${i}`,
      payerId: "u1",
      payerType: "rider",
      purpose: p.purpose,
      amount: p.amount,
      currency: "SAR",
      gateway: p.gateway,
      status: p.status,
      createdAt: new Date(p.created_at),
    }));
  }

  async getSubscriptionStats() {
    const rows = this.subscriptions;
    const countBy = (s: string) => rows.filter((r) => r.status === s).length;
    const active = rows.filter((r) => r.status === "active");
    const mrr = active.reduce((a, r) => a + r.price_sar, 0);
    const byPlan = Array.from(
      active
        .reduce((m, r) => {
          const cur = m.get(r.plan) ?? { plan: r.plan, count: 0, amount: 0 };
          cur.count += 1;
          cur.amount += r.price_sar;
          m.set(r.plan, cur);
          return m;
        }, new Map<string, { plan: string; count: number; amount: number }>())
        .values(),
    );
    return {
      active: countBy("active"),
      trial: countBy("trial"),
      pending: countBy("pending"),
      expired: countBy("expired"),
      cancelled: countBy("cancelled"),
      mrr,
      byPlan,
    };
  }

  async getActiveSubscribers(limit = 10) {
    return this.subscriptions
      .filter((r) => r.status === "active")
      .slice(0, limit)
      .map((s, i) => ({
        id: `s${i}`,
        ownerId: s.owner_id,
        ownerType: s.owner_type,
        plan: s.plan,
        priceSar: s.price_sar,
        billingCycle: s.billing_cycle,
        endsAt: new Date(s.ends_at),
      }));
  }

  async getRevenueByPurpose() {
    const map = new Map<string, { purpose: string; count: number; amount: number }>();
    for (const r of this.payments) {
      if (r.status !== "succeeded") continue;
      const cur = map.get(r.purpose) ?? { purpose: r.purpose, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += r.amount;
      map.set(r.purpose, cur);
    }
    return Array.from(map.values());
  }
}

describe("ReportingService — paymentsReport", () => {
  test("يلخّص المدفوعات حسب الحالة والبوابة", async () => {
    const repo = new FakeReportingRepo();
    repo.payments = [
      { status: "succeeded", amount: 100, gateway: "mada", purpose: "subscription", created_at: "2026-08-01" },
      { status: "succeeded", amount: 200, gateway: "stcpay", purpose: "ride_payment", created_at: "2026-08-02" },
      { status: "pending", amount: 50, gateway: "mada", purpose: "wallet_topup", created_at: "2026-08-03" },
      { status: "failed", amount: 30, gateway: "stripe", purpose: "subscription", created_at: "2026-08-04" },
    ];
    const svc = new ReportingService(repo);
    const res = await svc.paymentsReport();

    expect(res.ok).toBe(true);
    const s = res.value.summary;
    expect(s.total).toBe(4);
    expect(s.succeeded).toBe(2);
    expect(s.amountSucceeded).toBe(300);
    expect(s.pending).toBe(1);
    expect(s.failed).toBe(1);
    // حسب البوابة
    const mada = s.byGateway.find((g) => g.gateway === "mada");
    expect(mada).toBeDefined();
    expect(mada?.count).toBe(2);
  });
});

describe("ReportingService — subscriptionsReport", () => {
  test("يحسب الإيرادات المتكررة (MRR) والعدد حسب الباقة", async () => {
    const repo = new FakeReportingRepo();
    repo.subscriptions = [
      {
        status: "active",
        plan: "rides",
        price_sar: 250,
        billing_cycle: "monthly",
        ends_at: "2026-09-01",
        owner_type: "driver",
        owner_id: "d1",
      },
      {
        status: "active",
        plan: "combined",
        price_sar: 400,
        billing_cycle: "monthly",
        ends_at: "2026-09-01",
        owner_type: "merchant",
        owner_id: "m1",
      },
      {
        status: "trial",
        plan: "rides",
        price_sar: 0,
        billing_cycle: "monthly",
        ends_at: "2026-08-15",
        owner_type: "driver",
        owner_id: "d2",
      },
      {
        status: "expired",
        plan: "delivery",
        price_sar: 250,
        billing_cycle: "monthly",
        ends_at: "2026-07-01",
        owner_type: "driver",
        owner_id: "d3",
      },
    ];
    const svc = new ReportingService(repo);
    const res = await svc.subscriptionsReport();

    expect(res.ok).toBe(true);
    expect(res.value.active).toBe(2);
    expect(res.value.trial).toBe(1);
    expect(res.value.expired).toBe(1);
    expect(res.value.mrr).toBe(650); // 250 + 400
    const rides = res.value.byPlan.find((p) => p.plan === "rides");
    expect(rides?.count).toBe(1);
  });
});

describe("ReportingService — revenueByPurpose", () => {
  test("يجمّع الإيرادات الناجحة فقط حسب الغرض", async () => {
    const repo = new FakeReportingRepo();
    repo.payments = [
      { status: "succeeded", amount: 100, gateway: "mada", purpose: "subscription", created_at: "2026-08-01" },
      { status: "succeeded", amount: 50, gateway: "mada", purpose: "subscription", created_at: "2026-08-02" },
      { status: "pending", amount: 999, gateway: "stripe", purpose: "subscription", created_at: "2026-08-03" },
      { status: "succeeded", amount: 40, gateway: "stcpay", purpose: "ride_payment", created_at: "2026-08-04" },
    ];
    const svc = new ReportingService(repo);
    const res = await svc.revenueByPurpose();

    expect(res.ok).toBe(true);
    const sub = res.value.rows.find((r) => r.purpose === "subscription");
    expect(sub?.count).toBe(2);
    expect(sub?.amount).toBe(150); // المعلقة لا تُحتسب
    const ride = res.value.rows.find((r) => r.purpose === "ride_payment");
    expect(ride?.amount).toBe(40);
  });
});
