/**
 * وُصلة — Unit Tests: Ride FSM
 * اختبارات آلة الحالة للرحلات (المطلب الإلزامي في الخطة)
 */

import { describe, expect, test } from "bun:test";
import {
  Ride,
  RIDE_TRANSITIONS,
  TERMINAL_STATUSES,
  canTransition,
  isActive,
  isTerminal,
  type RideData,
} from "../../packages/domain/ride/index.js";

function makeRide(overrides: Partial<RideData> = {}): Ride {
  return new Ride({
    id: "ride-1",
    riderId: "rider-1",
    serviceType: "ride",
    status: "requested",
    pickup: { lat: 24.7, lng: 46.7, label: "الرياض" },
    cityId: "city-1",
    version: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

describe("Ride FSM", () => {
  test("canTransition: المسارات الصحيحة مسموحة", () => {
    expect(canTransition("requested", "dispatching")).toBe(true);
    expect(canTransition("requested", "cancelled")).toBe(true);
    expect(canTransition("requested", "expired")).toBe(true);
    expect(canTransition("dispatching", "matched")).toBe(true);
    expect(canTransition("matched", "arrived")).toBe(true);
    expect(canTransition("arrived", "started")).toBe(true);
    expect(canTransition("started", "finished")).toBe(true);
  });

  test("canTransition: الانتقالات غير الصحيحة مرفوضة", () => {
    expect(canTransition("requested", "matched")).toBe(false); // قفزة غير مسموحة
    expect(canTransition("requested", "started")).toBe(false);
    expect(canTransition("started", "cancelled")).toBe(false); // لا إلغاء بعد البدء
    expect(canTransition("finished", "started")).toBe(false); // نهائي
  });

  test("transition: الانتقال الصالح يحدّث الحالة ورقم الإصدار", () => {
    const ride = makeRide();
    const err = ride.transition("dispatching");
    expect(err).toBeNull();
    expect(ride.status).toBe("dispatching");
    expect(ride.snapshot.version).toBe(1);
  });

  test("transition: الانتقال غير الصالح يُرجع رسالة ولا يغيّر الحالة", () => {
    const ride = makeRide();
    const err = ride.transition("matched");
    expect(err).not.toBeNull();
    expect(ride.status).toBe("requested");
    expect(ride.snapshot.version).toBe(0);
  });

  test("الحالات النهائية ترفض أي انتقال", () => {
    for (const terminal of TERMINAL_STATUSES) {
      const ride = makeRide({ status: terminal });
      expect(ride.transition("started")).not.toBeNull();
      expect(ride.status).toBe(terminal);
    }
  });

  test("assignDriver: التعيين من dispatching → matched", () => {
    const ride = makeRide({ status: "dispatching" });
    const err = ride.assignDriver("driver-1");
    expect(err).toBeNull();
    expect(ride.status).toBe("matched");
    expect(ride.driverId).toBe("driver-1");
  });

  test("assignDriver: لا يمكن تعيين سائق مرتين", () => {
    const ride = makeRide({ status: "dispatching" });
    ride.assignDriver("driver-1");
    const err = ride.assignDriver("driver-2");
    expect(err).not.toBeNull();
    expect(ride.driverId).toBe("driver-1");
  });

  test("assignDriver: لا تعيين من حالة نهائية", () => {
    const ride = makeRide({ status: "finished" });
    const err = ride.assignDriver("driver-1");
    expect(err).not.toBeNull();
  });

  test("isActive / isTerminal", () => {
    expect(isActive("matched")).toBe(true);
    expect(isActive("started")).toBe(true);
    expect(isActive("requested")).toBe(false);
    expect(isTerminal("finished")).toBe(true);
    expect(isTerminal("cancelled")).toBe(true);
    expect(isTerminal("dispatching")).toBe(false);
  });

  test("كل حالة لها انتقالات معرّفة في الجدول", () => {
    for (const status of Object.keys(RIDE_TRANSITIONS) as Array<keyof typeof RIDE_TRANSITIONS>) {
      expect(Array.isArray(RIDE_TRANSITIONS[status])).toBe(true);
    }
  });
});
