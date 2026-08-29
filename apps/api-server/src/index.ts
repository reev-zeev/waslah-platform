/**
 * وُصلة — API Server (الإقلاع المركزي)
 * Composition Root يربط كل المكوّنات: Supabase + الخدمات المالية + بوتات تيليجرام
 */

import { initializeSupabase } from "@waslah/infrastructure/supabase/client.js";
import type { BotsFinancials } from "../../telegram-bots/src/shared/bots-financials.js";
import { buildFinancialSystem } from "./lib/financial-container.js";

console.log("🚀 وُصلة API Server starting...");

/**
 * تهيئة النظام بالكامل:
 * 1. Supabase (مفتاح الخدمة)
 * 2. النظام المالي (محافظ + دفع + اشتراكات)
 * 3. تحميل أسعار الاشتراكات من platform_settings (لا أرقام في الكود)
 * 4. ربط الخدمات المالية بالبوتات (عبر BotsFinancials)
 */
export async function bootstrapFinancials(): Promise<BotsFinancials> {
  initializeSupabase(
    process.env.SUPABASE_URL ?? "",
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    process.env.SUPABASE_ANON_KEY ?? "",
  );

  const financial = buildFinancialSystem({});

  // تحميل أسعار الاشتراكات من platform_settings (لا أرقام في الكود)
  await financial.loadSubscriptionPrices();

  return {
    walletService: financial.walletService,
    subscriptionService: financial.subscriptionService,
    invoiceService: financial.invoiceService,
    paymentService: financial.paymentService,
    reportingService: financial.reportingService,
    settingsService: financial.settingsService,
  };
}

/**
 * بدء الخادم: يهيّئ الخدمات المالية ويعلن الجاهزية.
 * في الإنتاج تُمرَّر BotsFinancials إلى createBotRegistry هنا.
 */
export async function start(): Promise<void> {
  const financials = await bootstrapFinancials();
  console.log("✅ Financial system ready:", {
    wallet: !!financials.walletService,
    payment: !!financials.paymentService,
    subscription: !!financials.subscriptionService,
  });
  console.log("✅ API Server ready.");
}

export const server = {
  start: () => void start(),
};

// عند التشغيل المباشر: بدء الخادم
if (import.meta.main) {
  void start();
}
