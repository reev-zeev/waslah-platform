import { describe, expect, test } from "bun:test";
import { AIDispatchEngine, type AIDispatchRepository } from "@waslah/application/dispatch/ai-dispatch.js";

describe("dispatch subscription boundary", () => {
  test("does not fall back to unsubscribed drivers", async () => {
    const calls: boolean[] = [];
    const repo: AIDispatchRepository = {
      findNearbyDrivers: async (input) => {
        calls.push(input.requireSubscription);
        return [];
      },
      getDriverLocations: async () => [],
      createOffers: async () => undefined,
      updateRideStatus: async () => undefined,
      setSuggestedFare: async () => undefined,
      getPendingBatchJobs: async () => [],
      recordFraudCheck: async () => undefined,
    };

    const engine = new AIDispatchEngine({ repo });
    const result = await engine.dispatch({
      rideId: "ride-1",
      riderTelegramId: 2,
      riderId: "rider-1",
      cityId: "city-1",
      cityName: "Riyadh",
      pickup: { lat: 24.7, lng: 46.7 },
      serviceType: "ride",
      useAI: false,
    });

    expect(result.ok).toBe(true);
    expect(calls).toEqual([true]);
  });

  test("trusts the repository eligibility boundary and does not request an unsubscribed fallback", async () => {
    const created: string[][] = [];
    const repo: AIDispatchRepository = {
      findNearbyDrivers: async () => [],
      getDriverLocations: async () => [],
      createOffers: async (_rideId, ids) => created.push(ids),
      updateRideStatus: async () => undefined,
      setSuggestedFare: async () => undefined,
      getPendingBatchJobs: async () => [],
      recordFraudCheck: async () => undefined,
    };

    const engine = new AIDispatchEngine({ repo });
    await engine.dispatch({
      rideId: "ride-2",
      riderTelegramId: 2,
      riderId: "rider-1",
      cityId: "city-1",
      cityName: "Riyadh",
      pickup: { lat: 24.7, lng: 46.7 },
      serviceType: "delivery",
      useAI: false,
    });

    expect(created).toEqual([]);
  });
});
