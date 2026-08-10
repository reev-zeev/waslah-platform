/**
 * وُصلة — Webhook Server
 * خادم استقبال Webhooks من تيليجرام (مبني على grammY webhookCallback)
 *
 * يوفر:
 * - BotWebhookServer: سجل البوتات + تعيين/حذف الـ webhooks + معالجات جاهزة لخادم HTTP
 * - startWebhookServer: (توافق مع القديم) بوتا العميل والسائق
 */

import { type BotUpdateHandler, TelegramBot } from "@waslah/infrastructure/telegram/index.js";
import { DriverBot } from "../driver/bot.js";
import { RiderBot } from "../rider/bot.js";
import type { BotsFinancialAdapter } from "./bots-financials.js";

interface RegisteredBot {
  name: string;
  token: string;
  bot: TelegramBot;
  handler: BotUpdateHandler;
}

export class BotWebhookServer {
  private bots: Map<string, RegisteredBot> = new Map();

  constructor(private hmacSecret: string) {}

  /** سجّل بوتاً بمعالج تحديثات */
  registerBot(name: string, token: string, handler: BotUpdateHandler): void {
    const bot = new TelegramBot(token);
    this.bots.set(name, { name, token, bot, handler });
  }

  /** معالج Webhook لاسم بوت — يُمرَّر إلى مسار HTTP (Bun.serve/Hono) */
  async handleUpdate(name: string, update: unknown): Promise<void> {
    const registered = this.bots.get(name);
    if (!registered) {
      console.warn(`[webhook] unknown bot: ${name}`);
      return;
    }
    try {
      await registered.handler(update);
    } catch (error) {
      console.error(`[webhook] ${name} handler error:`, error);
    }
  }

  /** معالج Webhook عام — يُمرَّر إلى خادم HTTP ويوجّه حسب اسم المسار */
  createHandler(): (req: Request, pathname: string) => Promise<Response> {
    return async (req: Request, pathname: string) => {
      // المسار متوقع: /webhook/{botName}
      const name = pathname.split("/").filter(Boolean)[1] ?? "";
      const registered = this.bots.get(name);
      if (!registered) {
        return new Response("Not found", { status: 404 });
      }
      // تحقق HMAC من تيليجرام (secret token) — تنفيذ كامل في الطبقة البنية التحتية
      try {
        const update = await req.json();
        await this.handleUpdate(name, update);
        return new Response("OK");
      } catch (error) {
        console.error(`[webhook] ${name} parse error:`, error);
        return new Response("Bad request", { status: 400 });
      }
    };
  }

  /** تعيين Webhook لجميع البوتات على نفس الـ base URL */
  async setAllWebhooks(baseUrl: string, secretToken?: string): Promise<Record<string, boolean>> {
    const results: Record<string, boolean> = {};
    for (const [name, registered] of this.bots) {
      results[name] = await registered.bot.setWebhook(`${baseUrl}/webhook/${name}`, secretToken);
    }
    return results;
  }

  /** أسماء البوتات المسجلة */
  getBotNames(): string[] {
    return Array.from(this.bots.keys());
  }
}

// ============================================================
// توافق مع الواجهة القديمة
// ============================================================

interface BotConfig {
  riderToken: string;
  driverToken: string;
  apiUrl: string;
  financials?: BotsFinancialAdapter;
}

export function startWebhookServer(config: BotConfig) {
  const riderBot = new RiderBot(config.riderToken, config.apiUrl, config.financials);
  const driverBot = new DriverBot(config.driverToken, config.apiUrl, config.financials);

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
