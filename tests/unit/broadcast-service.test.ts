/**
 * وُصلة — Unit Tests: خدمة البث الجماعي (BroadcastService)
 *
 * يغطّي:
 * - رفض الرسالة الفارغة والفئة غير الصحيحة
 * - الإرسال بدفعات وتسليم كامل عند نجاح المرسِل
 * - تسجيل الحملة (التدقيق) بعد الإرسال
 * - الفشل الجزئي يُحتسب ولا يرمي استثناء
 * - listCities يمرّر عبر المستودع
 */

import { describe, expect, test } from "bun:test";
import {
  type BroadcastAudience,
  type BroadcastRepository,
  type BroadcastSender,
  BroadcastService,
} from "../../packages/application/broadcast/index.js";

// مستودع في الذاكرة + متتبّع للاستدعاءات
class FakeRepo implements BroadcastRepository {
  recipients: number[] = [];
  logged: Array<{
    actorTelegramId: number;
    audience: BroadcastAudience;
    city: string | null;
    message: string;
    totalRecipients: number;
    delivered: number;
    failed: number;
  }> = [];
  cities: Array<{ city: string; usersCount: number }> = [];

  async getRecipients(audience: BroadcastAudience, _city: string | null) {
    return this.recipients;
  }
  async logBroadcast(params: {
    actorTelegramId: number;
    audience: BroadcastAudience;
    city: string | null;
    message: string;
    totalRecipients: number;
    delivered: number;
    failed: number;
  }) {
    this.logged.push(params);
  }
  async listCities() {
    return this.cities;
  }
}

class FakeSender implements BroadcastSender {
  sent: number[] = [];
  shouldFail = new Set<number>();
  async send(chatId: number, _text: string) {
    this.sent.push(chatId);
    return !this.shouldFail.has(chatId);
  }
}

describe("BroadcastService", () => {
  test("rejects empty message", async () => {
    const repo = new FakeRepo();
    const svc = new BroadcastService(repo, new FakeSender(), { batchDelayMs: 0 });
    const res = await svc.send({
      actorTelegramId: 1,
      audience: "drivers",
      city: null,
      message: "   ",
    });
    expect(res.ok).toBe(false);
  });

  test("rejects invalid audience", async () => {
    const repo = new FakeRepo();
    const svc = new BroadcastService(repo, new FakeSender(), { batchDelayMs: 0 });
    const res = await svc.send({
      actorTelegramId: 1,
      audience: "aliens" as BroadcastAudience,
      city: null,
      message: "hi",
    });
    expect(res.ok).toBe(false);
  });

  test("delivers to all recipients and logs the campaign", async () => {
    const repo = new FakeRepo();
    repo.recipients = [10, 20, 30];
    const sender = new FakeSender();
    const svc = new BroadcastService(repo, sender, { batchDelayMs: 0, batchSize: 2 });

    const res = await svc.send({
      actorTelegramId: 99,
      audience: "drivers",
      city: "الرياض",
      message: "مرحباً",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.totalRecipients).toBe(3);
      expect(res.value.delivered).toBe(3);
      expect(res.value.failed).toBe(0);
    }
    expect(sender.sent.sort()).toEqual([10, 20, 30]);
    expect(repo.logged).toHaveLength(1);
    expect(repo.logged[0]).toMatchObject({
      actorTelegramId: 99,
      audience: "drivers",
      city: "الرياض",
      delivered: 3,
      failed: 0,
    });
  });

  test("counts partial failures without throwing", async () => {
    const repo = new FakeRepo();
    repo.recipients = [1, 2, 3];
    const sender = new FakeSender();
    sender.shouldFail = new Set([2]);
    const svc = new BroadcastService(repo, sender, { batchDelayMs: 0 });

    const res = await svc.send({
      actorTelegramId: 7,
      audience: "riders",
      city: null,
      message: "إعلان",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.delivered).toBe(2);
      expect(res.value.failed).toBe(1);
    }
    expect(repo.logged[0].failed).toBe(1);
  });

  test("handles zero recipients gracefully", async () => {
    const repo = new FakeRepo();
    repo.recipients = [];
    const svc = new BroadcastService(repo, new FakeSender(), { batchDelayMs: 0 });
    const res = await svc.send({
      actorTelegramId: 1,
      audience: "drivers",
      city: null,
      message: "x",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.totalRecipients).toBe(0);
      expect(res.value.delivered).toBe(0);
    }
  });

  test("listCities passes through from repo", async () => {
    const repo = new FakeRepo();
    repo.cities = [{ city: "جدة", usersCount: 12 }];
    const svc = new BroadcastService(repo, new FakeSender(), { batchDelayMs: 0 });
    const cities = await svc.listCities();
    expect(cities).toEqual([{ city: "جدة", usersCount: 12 }]);
  });
});
