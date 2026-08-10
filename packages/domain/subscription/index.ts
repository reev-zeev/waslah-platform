/**
 * وُصلة — Subscription Domain
 * نظام الاشتراكات والتسعير
 *
 * القاعدة: الاشتراك هو مصدر صلاحية استقبال الخدمة، وليس مجرد سجل دفع.
 */

import { AggregateRoot } from "../../shared/kernel/index.js";

export type SubscriptionPlan =
  | "trial"
  | "rides"
  | "delivery"
  | "combined"
  | "merchant_basic"
  | "merchant_premium"
  | "enterprise";

export type SubscriptionStatus = "active" | "expired" | "cancelled" | "pending";
export type DriverServiceType = "ride" | "delivery";

export interface SubscriptionData {
  id: string;
  subscriberId: string;
  subscriberType: "driver" | "merchant" | "enterprise";
  plan: SubscriptionPlan;
  priceSar: number;
  status: SubscriptionStatus;
  trialStartedAt?: Date;
  trialEndsAt?: Date;
  /** Only meaningful for trial subscriptions. */
  trialService?: DriverServiceType;
  startsAt: Date;
  endsAt: Date;
  autoRenew: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const SUBSCRIPTION_PRICES: Record<SubscriptionPlan, number> = {
  trial: 0,
  rides: 250,
  delivery: 250,
  combined: 400,
  merchant_basic: 249,
  merchant_premium: 399,
  enterprise: 999,
};

/** Pricing overrides loaded from platform_settings at application startup. */
const priceOverrides = new Map<SubscriptionPlan, number>();

export function setPlanPrice(plan: SubscriptionPlan, priceSar: number): void {
  if (!Number.isFinite(priceSar) || priceSar < 0) throw new Error("Invalid subscription price");
  priceOverrides.set(plan, priceSar);
}

export function getPlanPrice(plan: SubscriptionPlan): number {
  return priceOverrides.get(plan) ?? SUBSCRIPTION_PRICES[plan] ?? 0;
}

export class Subscription extends AggregateRoot<string> {
  constructor(private data: SubscriptionData) {
    super(data.id);
  }

  get snapshot(): SubscriptionData {
    return { ...this.data };
  }

  get isActive(): boolean {
    return this.data.status === "active" && new Date() < this.data.endsAt;
  }

  get isTrial(): boolean {
    return this.data.plan === "trial";
  }

  get plan(): SubscriptionPlan {
    return this.data.plan;
  }

  /**
   * Determines whether this subscription authorizes the driver to receive a service.
   * A trial is deliberately scoped to exactly one service.
   */
  coversService(serviceType: DriverServiceType): boolean {
    if (!this.isActive) return false;
    if (this.data.plan === "combined") return true;
    if (this.data.plan === "rides") return serviceType === "ride";
    if (this.data.plan === "delivery") return serviceType === "delivery";
    if (this.data.plan === "trial") return this.data.trialService === serviceType;
    return false;
  }

  renew(months: number = 1): void {
    if (!Number.isInteger(months) || months <= 0) throw new Error("Invalid renewal period");
    const newEnd = new Date(this.data.endsAt);
    newEnd.setMonth(newEnd.getMonth() + months);
    this.data.endsAt = newEnd;
    this.data.status = "active";
    this.data.updatedAt = new Date();
  }

  cancel(): void {
    this.data.status = "cancelled";
    this.data.updatedAt = new Date();
  }

  expire(): void {
    this.data.status = "expired";
    this.data.updatedAt = new Date();
  }
}
