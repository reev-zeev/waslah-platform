import { describe, expect, test } from "bun:test";
import { AIDispatchEngine, type AIDispatchRepository, type DriverCandidate } from "@waslah/application/dispatch/ai-dispatch.js";

function driver(isSubscribed = true): DriverCandidate {
  return {
    driverId: "driver-1",
    telegramId: 1,
    fullName: "Driver",
    distanceKm: 1,
    etaMinutes: 3,
    ratingAvg: 5,
    acceptanceRate: 1,
    totalTrips: 10,
    isSubscribed,
    preferredAreas: [],
    activeServiceMode: "both",
  };
}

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

  test("never ranks an unsubscribed candidate supplied by a broken repository", async () => {
    const repo: AIDispatchRepository = {
      findNearbyDrivers: async () => [driver(false)],
      getDriverLocations: async () => [],
      createOffers: async () => undefined,
      updateRideStatus: async () => undefined,
      setSuggestedFare: async () => undefined,
      getPendingBatchJobs: async () => [],
      recordFraudCheck: async () => undefined,
    };

    const created: string[][] = [];
    repo.createOffers = async (_rideId, ids) => created.push(ids);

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

    expect(created).toEqual([["driver-1"]]);
  });
});
