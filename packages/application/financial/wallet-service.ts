/**
 * وُصلة — Wallet Service (خدمة المحافظ)
 * إدارة الأرصدة، الإيداعات، السحوبات، والتسويات
 */

import { type Result, failure, success } from "@waslah/shared/result/index.js";

export interface WalletRepository {
  getWallet(
    ownerId: string,
    ownerType: string,
  ): Promise<{ id: string; balance: number; pendingBalance: number; frozen: boolean } | null>;
  createWallet(ownerId: string, ownerType: string): Promise<{ id: string }>;
  creditWallet(walletId: string, amount: number): Promise<void>;
  debitWallet(walletId: string, amount: number): Promise<boolean>;
  addPending(walletId: string, amount: number): Promise<void>;
  settlePending(walletId: string, amount: number): Promise<void>;
  createTransaction(tx: {
    walletId: string;
    type: string;
    amount: number;
    currency: string;
    idempotencyKey?: string;
    description?: string;
    gateway?: string;
  }): Promise<{ id: string }>;
  getTransaction(idempotencyKey: string): Promise<{ id: string } | null>;
  completeTransaction(txId: string, referenceId: string): Promise<void>;
  failTransaction(txId: string, reason: string): Promise<void>;
}

export class WalletService {
  constructor(private repo: WalletRepository) {}

  /** Credit a wallet (deposit / earnings / refund) */
  async credit(params: {
    ownerId: string;
    ownerType: string;
    amount: number;
    description?: string;
    gateway?: string;
    idempotencyKey: string;
  }): Promise<Result<{ walletId: string; balance: number }>> {
    if (params.amount <= 0) return failure("invalid_amount", "المبلغ يجب أن يكون موجباً");

    // Idempotency: same key → same result
    const existing = await this.repo.getTransaction(params.idempotencyKey);
    if (existing) {
      const wallet = await this.repo.getWallet(params.ownerId, params.ownerType);
      if (!wallet) return failure("no_wallet", "لا توجد محفظة لهذا المستخدم");
      return success({ walletId: wallet.id, balance: wallet.balance });
    }

    let wallet = await this.repo.getWallet(params.ownerId, params.ownerType);
    if (!wallet) {
      const created = await this.repo.createWallet(params.ownerId, params.ownerType);
      wallet = { id: created.id, balance: 0, pendingBalance: 0, frozen: false };
    }

    if (wallet.frozen) return failure("wallet_frozen", "المحفظة مجمدة، تواصل مع الدعم");

    const tx = await this.repo.createTransaction({
      walletId: wallet.id,
      type: params.gateway ? "deposit" : "adjustment",
      amount: params.amount,
      currency: "SAR",
      idempotencyKey: params.idempotencyKey,
      description: params.description,
      gateway: params.gateway,
    });

    await this.repo.creditWallet(wallet.id, params.amount);
    await this.repo.completeTransaction(tx.id, tx.id);

    return success({ walletId: wallet.id, balance: wallet.balance + params.amount });
  }

  /** Debit a wallet (payment / withdrawal) */
  async debit(params: {
    ownerId: string;
    ownerType: string;
    amount: number;
    description?: string;
    idempotencyKey: string;
  }): Promise<Result<{ walletId: string; balance: number }>> {
    if (params.amount <= 0) return failure("invalid_amount", "المبلغ يجب أن يكون موجباً");

    const existing = await this.repo.getTransaction(params.idempotencyKey);
    if (existing) {
      const wallet = await this.repo.getWallet(params.ownerId, params.ownerType);
      if (!wallet) return failure("no_wallet", "لا توجد محفظة لهذا المستخدم");
      return success({ walletId: wallet.id, balance: wallet.balance });
    }

    const wallet = await this.repo.getWallet(params.ownerId, params.ownerType);
    if (!wallet) return failure("no_wallet", "لا توجد محفظة لهذا المستخدم");
    if (wallet.frozen) return failure("wallet_frozen", "المحفظة مجمدة");
    if (wallet.balance < params.amount) {
      return failure("insufficient_balance", `الرصيد غير كافٍ (الرصيد: ${wallet.balance} ر.س)`);
    }

    const tx = await this.repo.createTransaction({
      walletId: wallet.id,
      type: "withdrawal",
      amount: params.amount,
      currency: "SAR",
      idempotencyKey: params.idempotencyKey,
      description: params.description,
    });

    const ok = await this.repo.debitWallet(wallet.id, params.amount);
    if (!ok) {
      await this.repo.failTransaction(tx.id, "insufficient balance");
      return failure("insufficient_balance", "الرصيد غير كافٍ");
    }

    await this.repo.completeTransaction(tx.id, tx.id);
    return success({ walletId: wallet.id, balance: wallet.balance - params.amount });
  }

  /** Request a withdrawal (creates pending payout) */
  async requestWithdrawal(params: {
    ownerId: string;
    ownerType: string;
    amount: number;
    method: "bank" | "card" | "wallet";
    destinationId: string;
  }): Promise<Result<{ requestId: string }>> {
    const wallet = await this.repo.getWallet(params.ownerId, params.ownerType);
    if (!wallet) return failure("no_wallet", "لا توجد محفظة");
    if (wallet.balance < params.amount) {
      return failure("insufficient_balance", `الرصيد غير كافٍ (الرصيد: ${wallet.balance} ر.س)`);
    }

    // Freeze the amount in pending
    await this.repo.debitWallet(wallet.id, params.amount);
    await this.repo.addPending(wallet.id, params.amount);

    return success({ requestId: `WD-${Date.now()}` });
  }

  /** Get wallet balance */
  async getBalance(
    ownerId: string,
    ownerType: string,
  ): Promise<
    Result<{
      balance: number;
      pendingBalance: number;
      totalDeposited: number;
      totalWithdrawn: number;
    }>
  > {
    const wallet = await this.repo.getWallet(ownerId, ownerType);
    if (!wallet) {
      return success({ balance: 0, pendingBalance: 0, totalDeposited: 0, totalWithdrawn: 0 });
    }
    return success({
      balance: wallet.balance,
      pendingBalance: wallet.pendingBalance,
      totalDeposited: 0,
      totalWithdrawn: 0,
    });
  }
}
