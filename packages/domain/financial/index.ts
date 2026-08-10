/**
 * وُصلة — Financial Domain (المجال المالي)
 * المحافظ، المعاملات، الفواتير، التسويات
 */

import { AggregateRoot, ValueObject } from "../../shared/kernel/index.js";

// --- Value Objects ---

export class Money extends ValueObject<{ amount: number; currency: string }> {
  constructor(amount: number, currency = "SAR") {
    super({ amount: Math.round(amount * 100) / 100, currency });
  }
  get amount(): number {
    return this._value.amount;
  }
  get currency(): string {
    return this._value.currency;
  }
  add(other: Money): Money {
    if (other.currency !== this.currency) throw new Error("Currency mismatch");
    return new Money(this.amount + other.amount, this.currency);
  }
  subtract(other: Money): Money {
    if (other.currency !== this.currency) throw new Error("Currency mismatch");
    return new Money(this.amount - other.amount, this.currency);
  }
}

// --- Types ---

export type WalletType = "driver" | "merchant" | "enterprise" | "platform";

export type TransactionType =
  | "deposit" // إيداع
  | "withdrawal" // سحب
  | "subscription" // اشتراك
  | "refund" // استرداد
  | "commission" // عمولة
  | "settlement" // تسوية
  | "adjustment" // تعديل يدوي
  | "coupon_credit"; // رصيد كوبون

export type TransactionStatus = "pending" | "processing" | "completed" | "failed" | "cancelled";

export type PaymentGateway =
  | "stripe"
  | "mada"
  | "stcpay"
  | "applepay"
  | "googlepay"
  | "sadad"
  | "paytabs"
  | "hyperpay"
  | "moyasar"
  | "wallet"
  | "cash"
  | "telegram";

export type InvoiceStatus = "draft" | "issued" | "paid" | "overdue" | "void";

// --- Wallet ---

export interface WalletData {
  id: string;
  ownerId: string;
  ownerType: WalletType;
  balance: number; // available balance
  pendingBalance: number; // pending settlement
  totalDeposited: number;
  totalWithdrawn: number;
  currency: string;
  frozen: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export class Wallet extends AggregateRoot<string> {
  constructor(private data: WalletData) {
    super(data.id);
  }

  get snapshot(): WalletData {
    return { ...this.data };
  }
  get balance(): number {
    return this.data.balance;
  }
  get ownerId(): string {
    return this.data.ownerId;
  }

  credit(amount: number, reason?: string): void {
    if (amount <= 0) throw new Error("Amount must be positive");
    if (this.data.frozen) throw new Error("Wallet is frozen");
    this.data.balance += amount;
    this.data.totalDeposited += amount;
    this.data.updatedAt = new Date();
  }

  debit(amount: number, reason?: string): boolean {
    if (amount <= 0) throw new Error("Amount must be positive");
    if (this.data.frozen) return false;
    if (this.data.balance < amount) return false;
    this.data.balance -= amount;
    this.data.totalWithdrawn += amount;
    this.data.updatedAt = new Date();
    return true;
  }

  freeze(): void {
    this.data.frozen = true;
    this.data.updatedAt = new Date();
  }

  unfreeze(): void {
    this.data.frozen = false;
    this.data.updatedAt = new Date();
  }

  addPending(amount: number): void {
    this.data.pendingBalance += amount;
    this.data.updatedAt = new Date();
  }

  settlePending(amount: number): void {
    this.data.pendingBalance = Math.max(0, this.data.pendingBalance - amount);
    this.data.updatedAt = new Date();
  }
}

// --- Transaction ---

export interface TransactionData {
  id: string;
  walletId: string;
  type: TransactionType;
  amount: number;
  currency: string;
  status: TransactionStatus;
  gateway?: PaymentGateway;
  referenceId?: string; // external payment reference (e.g. Stripe pi_xxx)
  invoiceId?: string;
  description?: string;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  createdAt: Date;
  completedAt?: Date;
}

export class Transaction extends AggregateRoot<string> {
  constructor(private data: TransactionData) {
    super(data.id);
  }

  get snapshot(): TransactionData {
    return { ...this.data };
  }
  get amount(): number {
    return this.data.amount;
  }
  get status(): TransactionStatus {
    return this.data.status;
  }
  get referenceId(): string | undefined {
    return this.data.referenceId;
  }

  markProcessing(referenceId: string): void {
    this.data.status = "processing";
    this.data.referenceId = referenceId;
  }

  complete(): void {
    this.data.status = "completed";
    this.data.completedAt = new Date();
  }

  fail(reason: string): void {
    this.data.status = "failed";
    this.data.description = (this.data.description ? `${this.data.description}. ` : "") + reason;
  }

  cancel(): void {
    this.data.status = "cancelled";
  }
}

// --- Invoice ---

export interface InvoiceData {
  id: string;
  invoiceNumber: string; // e.g. WSL-2026-000123
  payerId: string;
  payerType: "driver" | "merchant" | "enterprise" | "rider";
  subscriptionId?: string;
  items: Array<{ description: string; quantity: number; unitPrice: number; amount: number; vatRate: number }>;
  subtotal: number;
  vatAmount: number;
  total: number;
  currency: string;
  status: InvoiceStatus;
  dueDate: Date;
  paidAt?: Date;
  paymentGateway?: PaymentGateway;
  paymentReference?: string;
  createdAt: Date;
  updatedAt: Date;
}

export class Invoice extends AggregateRoot<string> {
  constructor(private data: InvoiceData) {
    super(data.id);
  }

  get snapshot(): InvoiceData {
    return { ...this.data };
  }
  get total(): number {
    return this.data.total;
  }
  get status(): InvoiceStatus {
    return this.data.status;
  }

  markPaid(gateway: PaymentGateway, reference: string): void {
    this.data.status = "paid";
    this.data.paidAt = new Date();
    this.data.paymentGateway = gateway;
    this.data.paymentReference = reference;
    this.data.updatedAt = new Date();
  }

  markVoid(): void {
    this.data.status = "void";
    this.data.updatedAt = new Date();
  }

  /** Compute invoice totals with VAT (15% Saudi default) */
  static computeTotals(
    items: InvoiceData["items"],
    vatRate = 0.15,
  ): {
    subtotal: number;
    vatAmount: number;
    total: number;
  } {
    const subtotal = items.reduce((sum, i) => sum + i.amount, 0);
    const vatAmount = Math.round(subtotal * vatRate * 100) / 100;
    return { subtotal, vatAmount, total: subtotal + vatAmount };
  }
}

// --- Settlement (تسوية مالية) ---

export interface SettlementData {
  id: string;
  driverId: string;
  periodStart: Date;
  periodEnd: Date;
  totalEarnings: number;
  totalFares: number;
  commissionAmount: number; // 0 by default (no commission model)
  adjustmentAmount: number;
  netAmount: number;
  status: "pending" | "approved" | "paid";
  payoutMethod?: PaymentGateway;
  payoutReference?: string;
  createdAt: Date;
  paidAt?: Date;
}

export class Settlement extends AggregateRoot<string> {
  constructor(private data: SettlementData) {
    super(data.id);
  }

  get snapshot(): SettlementData {
    return { ...this.data };
  }
  get netAmount(): number {
    return this.data.netAmount;
  }

  approve(): void {
    this.data.status = "approved";
  }

  markPaid(method: PaymentGateway, reference: string): void {
    this.data.status = "paid";
    this.data.payoutMethod = method;
    this.data.payoutReference = reference;
    this.data.paidAt = new Date();
  }

  static computeNet(earnings: number, commission: number, adjustment = 0): number {
    return Math.round((earnings - commission + adjustment) * 100) / 100;
  }
}

// --- Coupon ---

export interface CouponData {
  id: string;
  code: string;
  discountType: "fixed" | "percent";
  discountValue: number;
  maxUses: number;
  usedCount: number;
  maxUsesPerUser: number;
  startsAt: Date;
  endsAt: Date;
  isActive: boolean;
  applicableTo: Array<"driver" | "merchant" | "enterprise" | "rider">;
  createdAt: Date;
}

export class Coupon extends AggregateRoot<string> {
  constructor(private data: CouponData) {
    super(data.id);
  }

  get code(): string {
    return this.data.code;
  }

  isValid(now: Date = new Date()): boolean {
    return (
      this.data.isActive &&
      this.data.usedCount < this.data.maxUses &&
      now >= this.data.startsAt &&
      now <= this.data.endsAt
    );
  }

  applyDiscount(amount: number): number {
    if (!this.isValid()) return amount;
    if (this.data.discountType === "percent") {
      return Math.round(amount * (1 - this.data.discountValue / 100) * 100) / 100;
    }
    return Math.max(0, amount - this.data.discountValue);
  }

  use(): void {
    this.data.usedCount += 1;
  }

  deactivate(): void {
    this.data.isActive = false;
  }
}
