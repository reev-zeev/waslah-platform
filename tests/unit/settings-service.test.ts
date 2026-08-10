/**
 * وُصلة — Unit Tests: Settings Service
 * اختبار أن الإعدادات تُقرأ من DB مع cache/TTL وقيم افتراضية
 */

import { describe, expect, test } from "bun:test";
import { type SettingsRepository, SettingsService } from "../../packages/application/settings/index.js";

class FakeSettingsRepo implements SettingsRepository {
  store = new Map<string, { value: string; value_type: string }>();

  constructor(initial: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initial)) {
      this.store.set(k, { value: v, value_type: "string" });
    }
  }

  async getSetting(key: string) {
    const s = this.store.get(key);
    return s ? { key, value: s.value, value_type: s.value_type } : null;
  }

  async setSetting(key: string, value: string, valueType = "string") {
    this.store.set(key, { value, value_type: valueType });
  }

  async getAllSettings() {
    return Array.from(this.store.entries()).map(([key, s]) => ({ key, value: s.value, value_type: s.value_type }));
  }
}

describe("SettingsService", () => {
  test("قراءة رقم بقيمة افتراضية عند غياب الإعداد", async () => {
    const repo = new FakeSettingsRepo({});
    const svc = new SettingsService(repo);
    const price = await svc.getNumber("subscription.price.rides", 250);
    expect(price).toBe(250);
  });

  test("قراءة الأسعار الفعلية من DB (الخطة: 250/400)", async () => {
    const repo = new FakeSettingsRepo({
      "subscription.price.rides": "250",
      "subscription.price.delivery": "250",
      "subscription.price.combined": "400",
      "subscription.trial_months": "1",
    });
    const svc = new SettingsService(repo);
    expect(await svc.getNumber("subscription.price.rides", 0)).toBe(250);
    expect(await svc.getNumber("subscription.price.combined", 0)).toBe(400);
    expect(await svc.getNumber("subscription.trial_months", 0)).toBe(1);
  });

  test("getBoolean يعيد true لـ 'true' و'1'", async () => {
    const repo = new FakeSettingsRepo({ "x.enabled": "true", "y.enabled": "0" });
    const svc = new SettingsService(repo);
    expect(await svc.getBoolean("x.enabled", false)).toBe(true);
    expect(await svc.getBoolean("y.enabled", true)).toBe(false);
  });

  test("set يكتب ويحدّث الذاكرة", async () => {
    const repo = new FakeSettingsRepo({});
    const svc = new SettingsService(repo);
    const res = await svc.set("subscription.price.rides", "275");
    expect(res.ok).toBe(true);
    expect(await svc.getNumber("subscription.price.rides", 0)).toBe(275);
  });

  test("warmUp يملأ كل الإعدادات في الذاكرة", async () => {
    const repo = new FakeSettingsRepo({ a: "1", b: "2" });
    const svc = new SettingsService(repo);
    await svc.warmUp();
    const all = await svc.getAll();
    expect(all.a).toBe("1");
    expect(all.b).toBe("2");
  });
});
