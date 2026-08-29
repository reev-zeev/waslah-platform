/**
 * وُصلة — Unit Tests: التجربة المجانية (SubscriptionService.getActive / startTrial)
 *
 * يغطّي:
 * - getActive يُرجع الاشتراك النشط من المستودع
 * - startTrial يُنشئ تجربة نشطة ويُفعّلها فوراً
 * - startTrial لا يُكرّر إن وُجد اشتراك نشط (alreadyActive = true)
 * - مدة التجربة تُحسب بالأشهر
 */

import { describe, expect, test } from "bun:test";
import type { InvoiceService } from "../../packages/application/financial/invoice-service.js";
import type { PaymentService } from "../../packages/application/financial/payment-service.js";
import {
  type BillingCycle,
  type SubscriberType,
  type SubscriptionRepo,
  SubscriptionService,
} from "../../packages/application/financial/subscription-service.js";

// مستودع في الذاكرة
class FakeRepo implements SubscriptionRepo {
  active: {
    id: string;
    plan: string;
    priceSar: number;
    endsAt: Date;
    status: string;
  } | null = null;
  created: Array<{ id: string; plan: string; priceSar: number; trialEndsAt?: Date }> = [];
  activated: Array<{ id: string; endsAt: Date }> = [];
  private seq = 0;

  async createSubscription(data: {
    subscriberId: string;
    subscriberType: SubscriberType;
    plan: any;
    priceSar: number;
    billingCycle: BillingCycle;
    autoRenew: boolean;
    trialEndsAt?: Date;
  }) {
    const id = `sub-${++this.seq}`;
    this.created.push({ id, plan: data.plan, priceSar: data.priceSar, trialEndsAt: data.trialEndsAt });
    return { id };
  }
  async getSubscription(_id: string) {
    return null;
  }
  async getActiveBySubscriber(_subscriberId: string, _subscriberType: SubscriberType) {
    return this.active ? { ...this.active, endsAt: new Date(this.active.endsAt) } : null;
  }
  async getExpiring() {
    return [];
  }
  async getSavedPaymentMethod() {
    return null;
  }
  async activate(id: string, endsAt: Date) {
    this.activated.push({ id, endsAt: new Date(endsAt) });
  }
  async renew() {}
  async cancel() {}
  async expire() {}
  async updatePlan() {}
  async updateAutoRenew() {}
}

// خدمات فارغة (لا تُستخدم في getActive/startTrial)
const noopInvoice = {} as InvoiceService;
const noopPayment = {} as PaymentService;

describe("SubscriptionService trial", () => {
  test("getActive returns the active subscription from repo", async () => {
    const repo = new FakeRepo();
    const ends = new Date(Date.now() + 10 * 86_400_000);
    repo.active = { id: "x1", plan: "trial", priceSar: 0, endsAt: ends, status: "active" };
    const svc = new SubscriptionService(repo, noopInvoice, noopPayment);

    const res = await svc.getActive("driver-1", "driver");
    expect(res).not.toBeNull();
    expect(res?.id).toBe("x1");
    expect(res?.plan).toBe("trial");
  });

  test("getActive returns null when none active", async () => {
    const repo = new FakeRepo();
    const svc = new SubscriptionService(repo, noopInvoice, noopPayment);
    const res = await svc.getActive("driver-2", "driver");
    expect(res).toBeNull();
  });

  test("startTrial creates and activates a trial when none active", async () => {
    const repo = new FakeRepo();
    const svc = new SubscriptionService(repo, noopInvoice, noopPayment);

    const res = await svc.startTrial({
      subscriberId: "driver-3",
      subscriberType: "driver",
      trialMonths: 1,
      trialService: "ride",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.alreadyActive).toBe(false);
      expect(res.value.id).toBeTruthy();
      // مدة شهر تقريباً (~28-31 يوماً)
      const days = Math.round((res.value.trialEndsAt.getTime() - Date.now()) / 86_400_000);
      expect(days).toBeGreaterThanOrEqual(28);
      expect(days).toBeLessThanOrEqual(31);
    }
    expect(repo.created).toHaveLength(1);
    expect(repo.created[0].plan).toBe("trial");
    expect(repo.created[0].priceSar).toBe(0);
    expect(repo.activated).toHaveLength(1);
    expect(repo.activated[0].id).toBe(res.ok ? res.value.id : "");
  });

  test("startTrial does not duplicate when an active subscription exists", async () => {
    const repo = new FakeRepo();
    const ends = new Date(Date.now() + 5 * 86_400_000);
    repo.active = { id: "existing", plan: "trial", priceSar: 0, endsAt: ends, status: "active" };
    const svc = new SubscriptionService(repo, noopInvoice, noopPayment);

    const res = await svc.startTrial({
      subscriberId: "driver-4",
      subscriberType: "driver",
      trialMonths: 1,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.alreadyActive).toBe(true);
      expect(res.value.id).toBe("existing");
    }
    // لم يُنشئ ولم يُفعّل شيئاً جديداً
    expect(repo.created).toHaveLength(0);
    expect(repo.activated).toHaveLength(0);
  });

  test("startTrial respects custom trial months (3)", async () => {
    const repo = new FakeRepo();
    const svc = new SubscriptionService(repo, noopInvoice, noopPayment);

    const res = await svc.startTrial({
      subscriberId: "driver-5",
      subscriberType: "driver",
      trialMonths: 3,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      const days = Math.round((res.value.trialEndsAt.getTime() - Date.now()) / 86_400_000);
      expect(days).toBeGreaterThanOrEqual(88);
      expect(days).toBeLessThanOrEqual(93);
    }
  });
});
