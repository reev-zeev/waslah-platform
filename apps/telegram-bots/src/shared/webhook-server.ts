/**
 * وُصلة — Webhook Server
 * خادم استقبال Webhooks من تيليجرام
 */

import { RiderBot } from "../rider/bot.js";
import { DriverBot } from "../driver/bot.js";
import type { BotsFinancialAdapter } from "./bots-financials.js";

interface BotConfig {
  riderToken: string;
  driverToken: string;
  apiUrl: string;
  financials?: BotsFinancialAdapter;
}

export function startWebhookServer(config: BotConfig) {
  const riderBot = new RiderBot(config.riderToken, config.apiUrl, config.financials);
  const driverBot = new DriverBot(config.driverToken, config.apiUrl, config.financials);

  // In production, this would be an HTTP server (e.g., Express or Hono)
  // handling POST /webhook/rider and POST /webhook/driver
  
  return {
    riderBot,
    driverBot,
    async handleRiderUpdate(update: any) {
      await riderBot.handleUpdate(update);
    },
    async handleDriverUpdate(update: any) {
      await driverBot.handleUpdate(update);
    },
  };
}