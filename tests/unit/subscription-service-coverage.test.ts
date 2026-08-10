import { describe, expect, test } from "bun:test";
import { Subscription, type SubscriptionData } from "@waslah/domain/subscription/index.js";

function makeSubscription(plan: SubscriptionData["plan"], trialService?: "ride" | "delivery") {
  const now = new Date();
  return new Subscription({
    id: "sub-1",
    subscriberId: "driver-1",
    subscriberType: "driver",
    plan,
    priceSar: 0,
    status: "active",
    trialService,
    startsAt: new Date(now.getTime() - 60_000),
    endsAt: new Date(now.getTime() + 60_000),
    autoRenew: false,
    createdAt: now,
    updatedAt: now,
  });
}

describe("driver subscription service coverage", () => {
  test("trial covers exactly its configured service", () => {
    const subscription = makeSubscription("trial", "delivery");

    expect(subscription.coversService("delivery")).toBe(true);
    expect(subscription.coversService("ride")).toBe(false);
  });

  test("single-service plans do not leak into the other service", () => {
    expect(makeSubscription("rides").coversService("ride")).toBe(true);
    expect(makeSubscription("rides").coversService("delivery")).toBe(false);
    expect(makeSubscription("delivery").coversService("delivery")).toBe(true);
    expect(makeSubscription("delivery").coversService("ride")).toBe(false);
  });

  test("combined covers both services", () => {
    const subscription = makeSubscription("combined");
    expect(subscription.coversService("ride")).toBe(true);
    expect(subscription.coversService("delivery")).toBe(true);
  });

  test("expired subscription cannot receive either service", () => {
    const subscription = makeSubscription("combined");
    subscription.expire();

    expect(subscription.coversService("ride")).toBe(false);
    expect(subscription.coversService("delivery")).toBe(false);
  });
});
