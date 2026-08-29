/**
 * وُصلة — Bots Registry
 * يسجل ويصدر جميع البوتات الـ 14
 */

import { buildBroadcastService } from "../../api-server/src/lib/broadcast-container.js";
import { AdminBot, type AdminBroadcastDeps } from "./admin/bot.js";
import { AnalyticsBot } from "./analytics/bot.js";
import { DelegateBot } from "./delegate/bot.js";
import { DispatcherBot } from "./dispatcher/bot.js";
import { DriverBot } from "./driver/bot.js";
import { EnterpriseBot } from "./enterprise/bot.js";
import { FleetBot } from "./fleet/bot.js";
import { MarketplaceBot } from "./marketplace/bot.js";
import { MerchantBot } from "./merchant/bot.js";
import { OperationsBot } from "./operations/bot.js";
import { RiderBot } from "./rider/bot.js";
import { BotsFinancialAdapter, type BotsFinancials } from "./shared/bots-financials.js";
import { BotWebhookServer } from "./shared/webhook-server.js";
import { ShippingBot } from "./shipping/bot.js";
import { SupervisorBot } from "./supervisor/bot.js";
import { SupportBot } from "./support/bot.js";

export interface BotConfig {
  token: string;
  name: string;
  description: string;
  handler: (update: any) => Promise<void>;
}

export function createBotRegistry(hmacSecret: string, adminIds: number[], financials?: BotsFinancials) {
  const server = new BotWebhookServer(hmacSecret);
  const fin = financials ? new BotsFinancialAdapter(financials) : null;

  // 1. 🤖 بوت العميل (Rider Bot)
  const riderBot = new RiderBot(process.env.TELEGRAM_RIDER_BOT_TOKEN || "", "", fin ?? undefined);
  server.registerBot("rider", process.env.TELEGRAM_RIDER_BOT_TOKEN || "", async (update: any) => {
    await riderBot.handleUpdate(update);
  });

  // 2. 🤖 بوت السائق (Driver Bot)
  const driverBot = new DriverBot(process.env.TELEGRAM_DRIVER_BOT_TOKEN || "", "", fin ?? undefined);
  server.registerBot("driver", process.env.TELEGRAM_DRIVER_BOT_TOKEN || "", async (update: any) => {
    await driverBot.handleUpdate(update);
  });

  // 3. 🤖 بوت التاجر (Merchant Bot)
  const merchantBot = new MerchantBot(process.env.TELEGRAM_MERCHANT_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("merchant", process.env.TELEGRAM_MERCHANT_BOT_TOKEN || "", async (update: any) => {
    await merchantBot.handleUpdate(update);
  });

  // 4. 🤖 بوت المؤسسة (Enterprise Bot)
  const enterpriseBot = new EnterpriseBot(process.env.TELEGRAM_ENTERPRISE_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("enterprise", process.env.TELEGRAM_ENTERPRISE_BOT_TOKEN || "", async (update: any) => {
    await enterpriseBot.handleUpdate(update);
  });

  // 5. 🤖 بوت الأسطول (Fleet Bot)
  const fleetBot = new FleetBot(process.env.TELEGRAM_FLEET_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("fleet", process.env.TELEGRAM_FLEET_BOT_TOKEN || "", async (update: any) => {
    await fleetBot.handleUpdate(update);
  });

  // 6. 🤖 بوت الإدارة العليا (Admin Bot) — مع خدمة البث الجماعي
  let broadcastDeps: AdminBroadcastDeps | undefined;
  try {
    // يُبنى فقط إذا كانت Supabase مهيّأة؛ وإلّا يعمل بوت الإدارة بلا بث.
    const bs = buildBroadcastService(driverBot.telegram, riderBot.telegram);
    // اربط تفضيل البث (الانسحاب/الاستئناف) لبوتَي السائق والراكب
    driverBot.attachBroadcastOptIn((id, optIn) => bs.repo.setOptIn(id, optIn));
    riderBot.attachBroadcastOptIn((id, optIn) => bs.repo.setOptIn(id, optIn));
    broadcastDeps = {
      drivers: bs.drivers,
      riders: bs.riders,
      listCities: () => bs.repo.listCities(),
    };
  } catch (e) {
    console.warn("[registry] broadcast service unavailable:", (e as Error).message);
  }
  const adminBot = new AdminBot(process.env.TELEGRAM_ADMIN_BOT_TOKEN || "", adminIds, broadcastDeps);
  server.registerBot("admin", process.env.TELEGRAM_ADMIN_BOT_TOKEN || "", async (update: any) => {
    await handleAdminUpdate(adminBot, fin, update);
  });

  // 7. 🤖 بوت الدعم (Support Bot)
  const supportBot = new SupportBot(process.env.TELEGRAM_SUPPORT_BOT_TOKEN || "");
  server.registerBot("support", process.env.TELEGRAM_SUPPORT_BOT_TOKEN || "", async (update: any) => {
    // Handle support updates
  });

  // 8. 🤖 بوت المندوبين (Delegate Bot)
  const delegateBot = new DelegateBot(process.env.TELEGRAM_DELEGATE_BOT_TOKEN || "");
  server.registerBot("delegate", process.env.TELEGRAM_DELEGATE_BOT_TOKEN || "", async (update: any) => {
    // Handle delegate updates
  });

  // 9. 🤖 بوت المشرفين (Supervisor Bot)
  const supervisorBot = new SupervisorBot(process.env.TELEGRAM_SUPERVISOR_BOT_TOKEN || "");
  server.registerBot("supervisor", process.env.TELEGRAM_SUPERVISOR_BOT_TOKEN || "", async (update: any) => {
    // Handle supervisor updates
  });

  // 10. 🤖 بوت العمليات (Operations Bot)
  const operationsBot = new OperationsBot(process.env.TELEGRAM_OPERATIONS_BOT_TOKEN || "");
  server.registerBot("operations", process.env.TELEGRAM_OPERATIONS_BOT_TOKEN || "", async (update: any) => {
    // Handle operations updates
  });

  // 11. 🤖 بوت المرسِل (Dispatcher Bot)
  const dispatcherBot = new DispatcherBot(process.env.TELEGRAM_DISPATCHER_BOT_TOKEN || "");
  server.registerBot("dispatcher", process.env.TELEGRAM_DISPATCHER_BOT_TOKEN || "", async (update: any) => {
    // Handle dispatcher updates
  });

  // 12. 🤖 بوت التحليلات (Analytics Bot)
  const analyticsBot = new AnalyticsBot(process.env.TELEGRAM_ANALYTICS_BOT_TOKEN || "");
  server.registerBot("analytics", process.env.TELEGRAM_ANALYTICS_BOT_TOKEN || "", async (update: any) => {
    await handleAnalyticsUpdate(analyticsBot, fin, update);
  });

  // 13. 🤖 بوت الشحن (Shipping Bot)
  const shippingBot = new ShippingBot(process.env.TELEGRAM_SHIPPING_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("shipping", process.env.TELEGRAM_SHIPPING_BOT_TOKEN || "", async (update: any) => {
    await shippingBot.handleUpdate(update);
  });

  // 14. 🤖 بوت السوق المفتوح (Marketplace Bot)
  const marketplaceBot = new MarketplaceBot(process.env.TELEGRAM_MARKETPLACE_BOT_TOKEN || "");
  server.registerBot("marketplace", process.env.TELEGRAM_MARKETPLACE_BOT_TOKEN || "", async (update: any) => {
    // Handle marketplace updates
  });

  return {
    server,
    bots: {
      riderBot,
      driverBot,
      merchantBot,
      enterpriseBot,
      fleetBot,
      adminBot,
      supportBot,
      delegateBot,
      supervisorBot,
      operationsBot,
      dispatcherBot,
      analyticsBot,
      shippingBot,
      marketplaceBot,
    },
    botNames: server.getBotNames(),
    setAllWebhooks: (baseUrl: string, secretToken?: string) => server.setAllWebhooks(baseUrl, secretToken),
  };
}

/**
 * معالجة تحديثات بوت الإدارة: تقارير المدفوعات والاشتراكات.
 * عند غياب البيانات المالية أو وجود خطأ، تُرسل رسالة فشل أنيقة.
 */
async function handleAdminUpdate(adminBot: AdminBot, fin: BotsFinancialAdapter | null, update: any): Promise<void> {
  const msg = update?.message;
  const cb = update?.callback_query;
  const chatId = msg?.chat?.id ?? cb?.message?.chat?.id ?? update?.callback_query?.from?.id;
  if (!chatId) return;

  // ضغطات أزرار البث (bc_*) تُعالَج أولًا وقبل المسارات الأخرى
  if (cb?.data?.startsWith("bc_")) {
    await adminBot.handleBroadcastCallback(Number(chatId), cb.data, cb.from?.id);
    return;
  }

  // نص حرّ أثناء مرحلة انتظار نصّ الإعلان
  if (msg?.text && adminBot.isAwaitingBroadcastText(Number(chatId))) {
    await adminBot.handleBroadcastText(Number(chatId), msg.text);
    return;
  }

  const text = msg?.text ?? cb?.data ?? "";

  // مسارات لا تحتاج البيانات المالية
  if (text === "/start") return adminBot.handleStart(chatId);
  if (text.includes("📢") || text === "📢 إرسال إعلان") return adminBot.handleBroadcastMenu(chatId);

  if (!fin) return;

  try {
    // تقرير المدفوعات
    if (text.includes("المدفوعات") || text === "admin_refresh_payments" || text.includes("admin_report_payments")) {
      const res = await fin.reportingService?.paymentsReport();
      if (res?.ok) await adminBot.handlePaymentsReport(chatId, res.value);
      return;
    }

    // تقرير الاشتراكات
    if (
      text.includes("الاشتراكات") ||
      text === "admin_refresh_subs" ||
      text.includes("admin_sub_reports") ||
      text.includes("admin_sub_report_detail")
    ) {
      const res = await fin.reportingService?.subscriptionsReport();
      if (res?.ok) await adminBot.handleSubscriptionsReport(chatId, res.value);
      return;
    }

    if (text.includes("إدارة الاشتراكات") || text.includes("الاشتراكات والباقات"))
      return adminBot.handleSubscriptionManagement(chatId);
  } catch (error) {
    console.error("[admin-bot] error:", error);
  }
}

/**
 * معالجة تحديثات بوت التحليلات: التقرير المالي التفصيلي.
 */
async function handleAnalyticsUpdate(analyticsBot: AnalyticsBot, fin: any, update: any): Promise<void> {
  if (!fin) return;
  const chatId = update?.message?.chat?.id ?? update?.callback_query?.from?.id;
  if (!chatId) return;

  try {
    const text = update?.message?.text ?? update?.callback_query?.data ?? "";

    // التقرير المالي: مدفوعات + إيرادات حسب الغرض
    if (text.includes("تقرير مالي") || text === "analytics_report_financial" || text === "analytics_chart_financial") {
      const reporting = fin.reportingService;
      if (!reporting) {
        return; // خدمة التقارير غير متاحة — تجاهل بأمان
      }
      const [pay, revenue] = await Promise.all([reporting.paymentsReport(), reporting.revenueByPurpose()]);
      if (pay.ok && revenue.ok) {
        await analyticsBot.handleFinancialReport(chatId, {
          summary: pay.value.summary,
          byGateway: pay.value.summary.byGateway,
          recent: pay.value.recent,
          revenueByPurpose: revenue.value.rows,
        });
      }
      return;
    }

    if (text === "/start") return analyticsBot.handleStart(chatId);
    if (text.includes("التقارير")) return analyticsBot.handleReportsMenu(chatId);
  } catch (error) {
    console.error("[Analytics-bot] error:", error);
  }
}

export type BotRegistry = ReturnType<typeof createBotRegistry>;
