/**
 * وُصلة — Settings Service (خدمة الإعدادات)
 *
 * قراءة الإعدادات القابلة للتغيير من platform_settings (PostgreSQL).
 * وفق الخطة: أي سعر أو سياسة (250/400، مدة التجربة، نصف قطر البحث)
 * قيمة في قاعدة البيانات، لا رقم داخل الكود.
 *
 * يُستدعى عند بدء التشغيل لتحميل الإعدادات في الذاكرة،
 * مع إعادة قراءة دورية (TTL) لالتقاط تغييرات لوحة الإدارة.
 */

import { type Result, failure, success } from "@waslah/shared/result/index.js";

export interface SettingsRepository {
  getSetting(key: string): Promise<{ key: string; value: string; value_type: string } | null>;
  setSetting(key: string, value: string, valueType?: string, by?: string): Promise<void>;
  getAllSettings(): Promise<Array<{ key: string; value: string; value_type: string }>>;
}

export interface SettingsCache {
  /** قراءة من الذاكرة أولاً، ثم DB مع TTL */
  get(key: string): Promise<string | undefined>;
  getNumber(key: string, fallback: number): Promise<number>;
  getBoolean(key: string, fallback: boolean): Promise<boolean>;
  getAll(): Promise<Record<string, string>>;
}

const DEFAULT_TTL_MS = 60_000; // إعادة قراءة كل دقيقة

export class SettingsService implements SettingsCache {
  private cache = new Map<string, { value: string; fetchedAt: number }>();
  private ttlMs: number;

  constructor(
    private repo: SettingsRepository,
    ttlMs: number = DEFAULT_TTL_MS,
  ) {
    this.ttlMs = ttlMs;
  }

  /** تحميل كل الإعدادات في الذاكرة (يُستدعى عند الإقلاع) */
  async warmUp(): Promise<void> {
    const all = await this.repo.getAllSettings();
    const now = Date.now();
    for (const s of all) {
      this.cache.set(s.key, { value: s.value, fetchedAt: now });
    }
  }

  async get(key: string): Promise<string | undefined> {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.fetchedAt < this.ttlMs) {
      return cached.value;
    }
    const row = await this.repo.getSetting(key);
    if (row) {
      this.cache.set(key, { value: row.value, fetchedAt: Date.now() });
      return row.value;
    }
    return undefined;
  }

  async getNumber(key: string, fallback: number): Promise<number> {
    const raw = await this.get(key);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  async getBoolean(key: string, fallback: boolean): Promise<boolean> {
    const raw = await this.get(key);
    if (raw === undefined) return fallback;
    return raw === "true" || raw === "1";
  }

  async getAll(): Promise<Record<string, string>> {
    await this.warmUp();
    const out: Record<string, string> = {};
    for (const [k, v] of this.cache) out[k] = v.value;
    return out;
  }

  /** تعيين إعداد (لوحة الإدارة) مع إبطال الذاكرة */
  async set(
    key: string,
    value: string,
    valueType = "string",
    by?: string,
  ): Promise<Result<{ key: string; value: string }>> {
    try {
      await this.repo.setSetting(key, value, valueType, by);
      this.cache.set(key, { value, fetchedAt: Date.now() });
      return success({ key, value });
    } catch (error) {
      console.error("[settings] set failed:", error);
      return failure("settings_write_failed", "تعذر حفظ الإعداد");
    }
  }
}
