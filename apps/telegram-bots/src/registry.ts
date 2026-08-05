/**
 * وُصلة — Bots Registry
 * يسجل ويصدر جميع البوتات الـ 14
 */

import { BotWebhookServer } from "./shared/webhook-server.js";
import { BotsFinancialAdapter, type BotsFinancials } from "./shared/bots-financials.js";
import { RiderBot } from "./rider/bot.js";
import { DriverBot } from "./driver/bot.js";
import { MerchantBot } from "./merchant/bot.js";
import { EnterpriseBot } from "./enterprise/bot.js";
import { FleetBot } from "./fleet/bot.js";
import { AdminBot } from "./admin/bot.js";
import { SupportBot } from "./support/bot.js";
import { DelegateBot } from "./delegate/bot.js";
import { SupervisorBot } from "./supervisor/bot.js";
import { OperationsBot } from "./operations/bot.js";
import { DispatcherBot } from "./dispatcher/bot.js";
import { AnalyticsBot } from "./analytics/bot.js";
import { ShippingBot } from "./shipping/bot.js";
import { MarketplaceBot } from "./marketplace/bot.js";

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
  server.registerBot("rider", process.env.TELEGRAM_RIDER_BOT_TOKEN || "", async (update) => {
    await riderBot.handleUpdate(update);
  });

  // 2. 🤖 بوت السائق (Driver Bot)
  const driverBot = new DriverBot(process.env.TELEGRAM_DRIVER_BOT_TOKEN || "", "", fin ?? undefined);
  server.registerBot("driver", process.env.TELEGRAM_DRIVER_BOT_TOKEN || "", async (update) => {
    await driverBot.handleUpdate(update);
  });

  // 3. 🤖 بوت التاجر (Merchant Bot)
  const merchantBot = new MerchantBot(process.env.TELEGRAM_MERCHANT_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("merchant", process.env.TELEGRAM_MERCHANT_BOT_TOKEN || "", async (update) => {
    await merchantBot.handleUpdate(update);
  });

  // 4. 🤖 بوت المؤسسة (Enterprise Bot)
  const enterpriseBot = new EnterpriseBot(process.env.TELEGRAM_ENTERPRISE_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("enterprise", process.env.TELEGRAM_ENTERPRISE_BOT_TOKEN || "", async (update) => {
    await enterpriseBot.handleUpdate(update);
  });

  // 5. 🤖 بوت الأسطول (Fleet Bot)
  const fleetBot = new FleetBot(process.env.TELEGRAM_FLEET_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("fleet", process.env.TELEGRAM_FLEET_BOT_TOKEN || "", async (update) => {
    await fleetBot.handleUpdate(update);
  });

  // 6. 🤖 بوت الإدارة العليا (Admin Bot)
  const adminBot = new AdminBot(process.env.TELEGRAM_ADMIN_BOT_TOKEN || "", adminIds);
  server.registerBot("admin", process.env.TELEGRAM_ADMIN_BOT_TOKEN || "", async (update) => {
    // Handle admin updates
  });

  // 7. 🤖 بوت الدعم (Support Bot)
  const supportBot = new SupportBot(process.env.TELEGRAM_SUPPORT_BOT_TOKEN || "");
  server.registerBot("support", process.env.TELEGRAM_SUPPORT_BOT_TOKEN || "", async (update) => {
    // Handle support updates
  });

  // 8. 🤖 بوت المندوبين (Delegate Bot)
  const delegateBot = new DelegateBot(process.env.TELEGRAM_DELEGATE_BOT_TOKEN || "");
  server.registerBot("delegate", process.env.TELEGRAM_DELEGATE_BOT_TOKEN || "", async (update) => {
    // Handle delegate updates
  });

  // 9. 🤖 بوت المشرفين (Supervisor Bot)
  const supervisorBot = new SupervisorBot(process.env.TELEGRAM_SUPERVISOR_BOT_TOKEN || "");
  server.registerBot("supervisor", process.env.TELEGRAM_SUPERVISOR_BOT_TOKEN || "", async (update) => {
    // Handle supervisor updates
  });

  // 10. 🤖 بوت العمليات (Operations Bot)
  const operationsBot = new OperationsBot(process.env.TELEGRAM_OPERATIONS_BOT_TOKEN || "");
  server.registerBot("operations", process.env.TELEGRAM_OPERATIONS_BOT_TOKEN || "", async (update) => {
    // Handle operations updates
  });

  // 11. 🤖 بوت المرسِل (Dispatcher Bot)
  const dispatcherBot = new DispatcherBot(process.env.TELEGRAM_DISPATCHER_BOT_TOKEN || "");
  server.registerBot("dispatcher", process.env.TELEGRAM_DISPATCHER_BOT_TOKEN || "", async (update) => {
    // Handle dispatcher updates
  });

  // 12. 🤖 بوت التحليلات (Analytics Bot)
  const analyticsBot = new AnalyticsBot(process.env.TELEGRAM_ANALYTICS_BOT_TOKEN || "");
  server.registerBot("analytics", process.env.TELEGRAM_ANALYTICS_BOT_TOKEN || "", async (update) => {
    // Handle analytics updates
  });

  // 13. 🤖 بوت الشحن (Shipping Bot)
  const shippingBot = new ShippingBot(process.env.TELEGRAM_SHIPPING_BOT_TOKEN || "", fin ?? undefined);
  server.registerBot("shipping", process.env.TELEGRAM_SHIPPING_BOT_TOKEN || "", async (update) => {
    await shippingBot.handleUpdate(update);
  });

  // 14. 🤖 بوت السوق المفتوح (Marketplace Bot)
  const marketplaceBot = new MarketplaceBot(process.env.TELEGRAM_MARKETPLACE_BOT_TOKEN || "");
  server.registerBot("marketplace", process.env.TELEGRAM_MARKETPLACE_BOT_TOKEN || "", async (update) => {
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
    setAllWebhooks: (baseUrl: string, secretToken?: string) =>
      server.setAllWebhooks(baseUrl, secretToken),
  };
}

export type BotRegistry = ReturnType<typeof createBotRegistry>;