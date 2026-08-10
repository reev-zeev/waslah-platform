import { describe, expect, test } from "bun:test";
import { assertDriverCanReceiveService } from "@waslah/application/driver/subscription-access.js";
import type { SubscriptionData } from "@waslah/domain/subscription/index.js";

function subscription(plan: SubscriptionData["plan"], trialService?: "ride" | "delivery"): SubscriptionData {
  const now = new Date();
  return {
    id: "sub-1",
    subscriberId: "driver-1",
    subscriberType: "driver",
    plan,
    priceSar: plan === "trial" ? 0 : 250,
    status: "active",
    trialStartedAt: plan === "trial" ? now : undefined,
    trialEndsAt: plan === "trial" ? new Date(now.getTime() + 30 * 24 * 3600_000) : undefined,
    trialService,
    startsAt: now,
    endsAt: new Date(now.getTime() + 30 * 24 * 3600_000),
    autoRenew: false,
    createdAt: now,
    updatedAt: now,
  };
}

describe("driver subscription access", () => {
  test("trial allows only its configured service", async () => {
    const repo = { getActiveBySubscriber: async () => subscription("trial", "ride") };

    expect((await assertDriverCanReceiveService("driver-1", "ride", { subscriptions: repo })).ok).toBe(true);
    expect((await assertDriverCanReceiveService("driver-1", "delivery", { subscriptions: repo })).ok).toBe(false);
  });

  test("combined subscription allows both services", async () => {
    const repo = { getActiveBySubscriber: async () => subscription("combined") };

    expect((await assertDriverCanReceiveService("driver-1", "ride", { subscriptions: repo })).ok).toBe(true);
    expect((await assertDriverCanReceiveService("driver-1", "delivery", { subscriptions: repo })).ok).toBe(true);
  });

  test("no active subscription blocks receiving", async () => {
    const repo = { getActiveBySubscriber: async () => null };
    const result = await assertDriverCanReceiveService("driver-1", "ride", { subscriptions: repo });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("subscription_required");
  });
});
