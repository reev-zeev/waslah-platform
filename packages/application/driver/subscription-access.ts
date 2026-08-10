/**
 * وُصلة — Driver Subscription Access Policy
 *
 * Centralizes the rule that a driver may receive a service only when an active
 * subscription explicitly covers that service. Transport handlers must not duplicate this rule.
 */

import { failure, success, type Result } from "@waslah/shared/result/index.js";
import { Subscription, type SubscriptionData, type DriverServiceType } from "@waslah/domain/subscription/index.js";

export interface DriverSubscriptionRepository {
  getActiveBySubscriber(subscriberId: string, subscriberType: "driver"): Promise<SubscriptionData | null>;
}

export async function assertDriverCanReceiveService(
  driverId: string,
  serviceType: DriverServiceType,
  deps: { subscriptions: DriverSubscriptionRepository },
): Promise<Result<{ allowed: true }>> {
  const data = await deps.subscriptions.getActiveBySubscriber(driverId, "driver");
  if (!data) {
    return failure("subscription_required", "لا يمكنك استقبال الطلبات دون اشتراك فعال");
  }

  const subscription = new Subscription(data);
  if (!subscription.coversService(serviceType)) {
    return failure(
      "service_not_covered",
      serviceType === "delivery"
        ? "اشتراكك الحالي لا يشمل خدمة التوصيل"
        : "اشتراكك الحالي لا يشمل خدمة المشاوير",
    );
  }

  return success({ allowed: true });
}
