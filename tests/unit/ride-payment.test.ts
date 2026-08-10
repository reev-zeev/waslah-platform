/**
 * وُصلة — Unit Tests: تدفق الدفع الفوري للرحلات (payRide)
 *
 * يختبر BotsFinancialAdapter.payRide عبر كل المسارات:
 * - cash: بدون رسوم (يُدفع نقداً عند الوصول)
 * - wallet: خصم فوري ذرّي من المحفظة + عدم تكرار الخصم (idempotency)
 * - card/stcpay: بدء دفع عبر البوابة (requires_action → رابط تأكيد)
 * - أخطاء: رصيد غير كافٍ، محفظة مجمدة، مبلغ غير صالح، دفع غير متاح
 */

import { describe, expect, test } from "bun:test";
import { BotsFinancialAdapter, type BotsFinancials } from "../../apps/telegram-bots/src/shared/bots-financials.js";
import type { InvoiceService } from "../../packages/application/financial/invoice-service.js";
import { type PaymentRepository, PaymentService } from "../../packages/application/financial/payment-service.js";
import type { SubscriptionService } from "../../packages/application/financial/subscription-service.js";
import { type WalletRepository, WalletService } from "../../packages/application/financial/wallet-service.js";
import {
  type CreatePaymentResult,
  type PaymentEvent,
  type PaymentGatewayPort,
  PaymentGatewayRegistry,
} from "../../packages/infrastructure/payment/gateway.js";

// ============================================================
// Fakes (مستودعات في الذاكرة)
// ============================================================

interface FakeWalletRow {
  id: string;
  balance: number;
  pendingBalance: number;
  frozen: boolean;
}

class FakeWalletRepository implements WalletRepository {
  wallets = new Map<string, FakeWalletRow>();
  transactions = new Map<string, { id: string; idempotencyKey?: string }>();
  private seq = 0;

  private walletKey(ownerId: string, ownerType: string) {
    return `${ownerType}:${ownerId}`;
  }

  async getWallet(ownerId: string, ownerType: string) {
    const w = this.wallets.get(this.walletKey(ownerId, ownerType));
    return w ? { ...w } : null;
  }

  async createWallet(ownerId: string, ownerType: string) {
    const id = `wallet-${++this.seq}`;
    this.wallets.set(this.walletKey(ownerId, ownerType), { id, balance: 0, pendingBalance: 0, frozen: false });
    return { id };
  }

  async creditWallet(walletId: string, amount: number) {
    for (const w of this.wallets.values()) {
      if (w.id === walletId) w.balance += amount;
    }
  }

  async debitWallet(walletId: string, amount: number) {
    let ok = false;
    for (const w of this.wallets.values()) {
      if (w.id === walletId) {
        if (w.balance >= amount) {
          w.balance -= amount;
          ok = true;
        }
      }
    }
    return ok;
  }

  async addPending(walletId: string, amount: number) {
    for (const w of this.wallets.values()) {
      if (w.id === walletId) w.pendingBalance += amount;
    }
  }

  async settlePending(walletId: string, amount: number) {
    for (const w of this.wallets.values()) {
      if (w.id === walletId) w.pendingBalance -= amount;
    }
  }

  async createTransaction(tx: { walletId: string; idempotencyKey?: string }) {
    const id = `tx-${++this.seq}`;
    this.transactions.set(tx.idempotencyKey ?? id, { id, idempotencyKey: tx.idempotencyKey });
    return { id };
  }

  async getTransaction(idempotencyKey: string) {
    return this.transactions.get(idempotencyKey) ?? null;
  }

  async completeTransaction(_txId: string) {}
  async failTransaction(_txId: string) {}
}

class FakePaymentRepository implements PaymentRepository {
  records = new Map<string, { id: string; status: string; gateway: string; amount: number }>();
  private seq = 0;

  async createPaymentRecord(record: { idempotencyKey: string; gateway: string; amount: number }) {
    const id = `pr-${++this.seq}`;
    this.records.set(record.idempotencyKey, { id, status: "pending", gateway: record.gateway, amount: record.amount });
    return { id };
  }

  async getPaymentRecord(idempotencyKey: string) {
    const r = this.records.get(idempotencyKey);
    return r ? { id: r.id, status: r.status } : null;
  }

  async updatePaymentStatus(recordId: string, status: string) {
    for (const r of this.records.values()) {
      if (r.id === recordId) r.status = status;
    }
  }

  async onPaymentSucceeded(_event: PaymentEvent) {
    return null;
  }

  async onPaymentFailed(_event: PaymentEvent) {}
}

class FakeGateway implements PaymentGatewayPort {
  constructor(
    readonly name: "stripe" | "mada" | "stcpay" | "telegram",
    private result: CreatePaymentResult,
    private throwOnCreate = false,
  ) {}

  async createPayment(): Promise<CreatePaymentResult> {
    if (this.throwOnCreate) throw new Error("upstream gateway down");
    return this.result;
  }

  async getPayment(paymentId: string) {
    return { status: this.result.status, amount: 100 };
  }

  verifyWebhook() {
    return true;
  }
  parseWebhook(_payload: unknown): PaymentEvent | null {
    return null;
  }
  async refund() {
    return { ok: true, refundId: "ref-1" };
  }
}

// ============================================================
// بناء النظام الوهمي
// ============================================================

function buildAdapter(
  overrides: {
    walletBalance?: number;
    frozen?: boolean;
    gatewayResult?: CreatePaymentResult;
    includePaymentService?: boolean;
  } = {},
): {
  adapter: BotsFinancialAdapter;
  walletRepo: FakeWalletRepository;
  payRide: BotsFinancialAdapter["payRide"];
} {
  const walletRepo = new FakeWalletRepository();
  // إنشاء محفظة للراكب
  const riderId = "rider-1";
  walletRepo.wallets.set("rider:rider-1", {
    id: "wallet-rider-1",
    balance: overrides.walletBalance ?? 500,
    pendingBalance: 0,
    frozen: overrides.frozen ?? false,
  });

  const walletService = new WalletService(walletRepo);
  const paymentRepo = new FakePaymentRepository();

  // بوابة افتراضية: مادا تتطلب تأكيد 3DS
  const registry = new PaymentGatewayRegistry();
  registry.register(
    new FakeGateway(
      "mada",
      overrides.gatewayResult ?? {
        gateway: "mada",
        paymentId: "pay_mada_1",
        approvalUrl: "https://pay.moyasar.com/checkout?ref=abc",
        status: "requires_action",
      },
    ),
  );
  registry.register(
    new FakeGateway("stcpay", {
      gateway: "stcpay",
      paymentId: "pay_stc_1",
      approvalUrl: "https://stcpay.example/approve/xyz",
      status: "requires_action",
    }),
  );

  const paymentService =
    overrides.includePaymentService === false ? undefined : new PaymentService(paymentRepo, walletService, registry);

  const system: BotsFinancials = {
    walletService,
    subscriptionService: {} as SubscriptionService,
    invoiceService: {} as InvoiceService,
    paymentService,
  };

  const adapter = new BotsFinancialAdapter(system);
  return { adapter, walletRepo, payRide: adapter.payRide.bind(adapter) };
}

// ============================================================
// الاختبارات
// ============================================================

describe("payRide — دفع نقداً", () => {
  test("لا يُخصم شيء ويُرسل رسالة الدفع عند الوصول", async () => {
    const { payRide, walletRepo } = buildAdapter({ walletBalance: 500 });
    const res = await payRide({
      riderId: "rider-1",
      amount: 40,
      method: "cash",
      idempotencyKey: "ride-1:cash",
    });

    expect(res.ok).toBe(true);
    expect(res.value.method).toBe("cash");
    expect(res.value.charged).toBe(false);
    expect(res.value.pending).toBe(false);
    expect(res.value.message).toContain("نقداً");
    // الرصيد لم يتغير
    expect(walletRepo.wallets.get("rider:rider-1")?.balance).toBe(500);
  });
});

describe("payRide — خصم من المحفظة", () => {
  test("خصم فوري ناجح مع تحديث الرصيد", async () => {
    const { payRide, walletRepo } = buildAdapter({ walletBalance: 500 });
    const res = await payRide({
      riderId: "rider-1",
      amount: 40,
      method: "wallet",
      rideId: "ride-9",
      idempotencyKey: "ride-9:wallet",
    });

    expect(res.ok).toBe(true);
    expect(res.value.charged).toBe(true);
    expect(res.value.transactionId).toBeDefined();
    expect(res.value.message).toContain("40");
    expect(walletRepo.wallets.get("rider:rider-1")?.balance).toBe(460);
  });

  test("فشل عند رصيد غير كافٍ — بدون خصم", async () => {
    const { payRide, walletRepo } = buildAdapter({ walletBalance: 10 });
    const res = await payRide({
      riderId: "rider-1",
      amount: 40,
      method: "wallet",
      idempotencyKey: "ride-10:wallet",
    });

    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("insufficient_balance");
    expect(walletRepo.wallets.get("rider:rider-1")?.balance).toBe(10);
  });

  test("فشل عند محفظة مجمدة", async () => {
    const { payRide } = buildAdapter({ walletBalance: 500, frozen: true });
    const res = await payRide({
      riderId: "rider-1",
      amount: 40,
      method: "wallet",
      idempotencyKey: "ride-11:wallet",
    });

    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("wallet_frozen");
  });

  test("idempotency: نفس المفتاح لا يُخصم مرتين", async () => {
    const { payRide, walletRepo } = buildAdapter({ walletBalance: 500 });
    const params = { riderId: "rider-1", amount: 100, method: "wallet" as const, idempotencyKey: "ride-12:wallet" };

    const first = await payRide(params);
    const second = await payRide(params);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    // خصم واحد فقط: 500 - 100 = 400
    expect(walletRepo.wallets.get("rider:rider-1")?.balance).toBe(400);
  });

  test("مبلغ صفري أو سالب → invalid_amount", async () => {
    const { payRide } = buildAdapter({ walletBalance: 500 });
    const res = await payRide({
      riderId: "rider-1",
      amount: 0,
      method: "wallet",
      idempotencyKey: "ride-13:wallet",
    });
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("invalid_amount");
  });
});

describe("payRide — دفع عبر البوابة (بطاقة / STC Pay)", () => {
  test("مادا: requires_action → يقدّم رابط تأكيد (3DS)", async () => {
    const { payRide } = buildAdapter({
      gatewayResult: {
        gateway: "mada",
        paymentId: "pay_mada_2",
        approvalUrl: "https://pay.moyasar.com/checkout?ref=xyz",
        status: "requires_action",
      },
    });
    const res = await payRide({
      riderId: "rider-1",
      amount: 60,
      method: "card",
      idempotencyKey: "ride-20:card",
    });

    expect(res.ok).toBe(true);
    expect(res.value.charged).toBe(false);
    expect(res.value.pending).toBe(true);
    expect(res.value.approvalUrl).toBe("https://pay.moyasar.com/checkout?ref=xyz");
    expect(res.value.message).toContain("الرابط");
  });

  test("مادا: succeeded فوراً → charged = true", async () => {
    const { payRide } = buildAdapter({
      gatewayResult: {
        gateway: "mada",
        paymentId: "pay_mada_3",
        status: "succeeded",
      },
    });
    const res = await payRide({
      riderId: "rider-1",
      amount: 60,
      method: "card",
      idempotencyKey: "ride-21:card",
    });

    expect(res.ok).toBe(true);
    expect(res.value.charged).toBe(true);
    expect(res.value.pending).toBe(false);
    expect(res.value.message).toContain("بنجاح");
  });

  test("STC Pay: يستخدم بوابة stcpay ويقدّم رابط الموافقة", async () => {
    const { payRide } = buildAdapter({});
    const res = await payRide({
      riderId: "rider-1",
      amount: 80,
      method: "stcpay",
      idempotencyKey: "ride-22:stcpay",
    });

    expect(res.ok).toBe(true);
    expect(res.value.pending).toBe(true);
    expect(res.value.approvalUrl).toContain("stcpay");
    expect(res.value.method).toBe("stcpay");
  });

  test("البوابة تعيد failed بدون رمية → نجاح مع charged=false (لا يُحصّل المبلغ)", async () => {
    const { payRide } = buildAdapter({
      gatewayResult: {
        gateway: "mada",
        paymentId: "",
        status: "failed",
      },
    });
    const res = await payRide({
      riderId: "rider-1",
      amount: 60,
      method: "card",
      idempotencyKey: "ride-23:card",
    });

    expect(res.ok).toBe(true);
    expect(res.value.charged).toBe(false);
    expect(res.value.pending).toBe(false);
  });

  test("البوابة ترمي استثناء (عطل علوي) → gateway_error", async () => {
    const walletRepo = new FakeWalletRepository();
    walletRepo.wallets.set("rider:rider-1", { id: "w1", balance: 200, pendingBalance: 0, frozen: false });
    const walletService = new WalletService(walletRepo);
    const registry = new PaymentGatewayRegistry();
    registry.register(
      new FakeGateway(
        "mada",
        {
          gateway: "mada",
          paymentId: "p1",
          status: "succeeded",
        },
        true,
      ),
    ); // يرمي دائماً
    const paymentService = new PaymentService(new FakePaymentRepository(), walletService, registry);

    const system: BotsFinancials = {
      walletService,
      subscriptionService: {} as SubscriptionService,
      invoiceService: {} as InvoiceService,
      paymentService,
    };
    const adapter = new BotsFinancialAdapter(system);

    const res = await adapter.payRide({
      riderId: "rider-1",
      amount: 60,
      method: "card",
      idempotencyKey: "ride-26:card",
    });

    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("gateway_error");
  });

  test("بدون PaymentService → payment_unavailable", async () => {
    const { payRide } = buildAdapter({ includePaymentService: false });
    const res = await payRide({
      riderId: "rider-1",
      amount: 60,
      method: "card",
      idempotencyKey: "ride-24:card",
    });

    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("payment_unavailable");
  });

  test("تكرار نفس idempotencyKey → duplicate_payment (لا عمليتان)", async () => {
    const { payRide } = buildAdapter({});
    const params = { riderId: "rider-1", amount: 60, method: "card" as const, idempotencyKey: "ride-25:card" };

    const first = await payRide(params);
    expect(first.ok).toBe(true);

    const second = await payRide(params);
    expect(second.ok).toBe(false);
    expect(second.error.code).toBe("duplicate_payment");
  });
});

describe("payRide — تحقق من التفاصيل الممررة للنظام", () => {
  test("الخصم من المحفظة يمر ownerType=rider و rideId في الوصف", async () => {
    let captured: { ownerId: string; ownerType: string; description: string } | null = null;
    const walletRepo = new FakeWalletRepository();
    walletRepo.wallets.set("rider:rider-1", { id: "w1", balance: 200, pendingBalance: 0, frozen: false });
    const walletService = new WalletService(walletRepo);

    // استبدال debit لالتقاط المعاملات
    const originalDebit = walletService.debit.bind(walletService);
    walletService.debit = async (params: any) => {
      captured = params;
      return originalDebit(params);
    };

    const system: BotsFinancials = {
      walletService,
      subscriptionService: {} as SubscriptionService,
      invoiceService: {} as InvoiceService,
    };
    const adapter = new BotsFinancialAdapter(system);

    await adapter.payRide({
      riderId: "rider-1",
      amount: 30,
      method: "wallet",
      rideId: "ride-99",
      idempotencyKey: "ride-99:wallet",
    });

    expect(captured).not.toBeNull();
    expect(captured?.ownerId).toBe("rider-1");
    expect(captured?.ownerType).toBe("rider");
    expect(captured?.description).toContain("ride-99");
  });

  test("الدفع بالبطاقة يمر payerType=rider و purpose=ride_payment", async () => {
    let captured: any = null;
    const walletRepo = new FakeWalletRepository();
    walletRepo.wallets.set("rider:rider-1", { id: "w1", balance: 200, pendingBalance: 0, frozen: false });
    const walletService = new WalletService(walletRepo);
    const paymentRepo = new FakePaymentRepository();
    const registry = new PaymentGatewayRegistry();
    registry.register(new FakeGateway("mada", { gateway: "mada", paymentId: "p1", status: "succeeded" }));

    const paymentService = new PaymentService(paymentRepo, walletService, registry);
    const originalInitiate = paymentService.initiatePayment.bind(paymentService);
    paymentService.initiatePayment = async (params: any) => {
      captured = params;
      return originalInitiate(params);
    };

    const system: BotsFinancials = {
      walletService,
      subscriptionService: {} as SubscriptionService,
      invoiceService: {} as InvoiceService,
      paymentService,
    };
    const adapter = new BotsFinancialAdapter(system);

    await adapter.payRide({
      riderId: "rider-1",
      amount: 70,
      method: "card",
      rideId: "ride-100",
      idempotencyKey: "ride-100:card",
    });

    expect(captured).not.toBeNull();
    expect(captured?.purpose).toBe("ride_payment");
    expect(captured?.payerId).toBe("rider-1");
    expect(captured?.payerType).toBe("rider");
    expect(captured?.gateway).toBe("mada");
  });
});
