/**
 * وُصلة — Telegram Integration (grammY)
 *
 * طبقة تكامل موحّدة مع Telegram Bot API مبنية على grammY
 * (بدل fetch اليدوي — قرار الخطة التقنية).
 *
 * تحافظ على نفس الواجهة السابقة (TelegramBot, inlineKeyboard, replyKeyboard)
 * كي لا يكسر أي بوت قائم، مع إضافة قدرات grammY:
 * - webhookCallback: معالج Webhook جاهز لخادم HTTP (Hono/Bun.serve)
 * - answerPreCheckoutQuery: الدفع داخل تيليجرام
 * - deleteMessage / editMessageText: تحديث الرسائل
 */

import { Bot, type Context, InlineKeyboard, Keyboard, webhookCallback } from "grammy";

export interface TelegramMessage {
  chatId: number | string;
  text: string;
  parseMode?: "HTML" | "Markdown";
  replyMarkup?: object;
  disableNotification?: boolean;
}

export interface TelegramButton {
  text: string;
  callbackData?: string;
  url?: string;
  requestLocation?: boolean;
  requestContact?: boolean;
}

/** لوحة أزرار سطرية (Inline Keyboard) — تقبل صفوفاً أو صفاً واحداً */
export function inlineKeyboard(buttons: TelegramButton[][] | TelegramButton[]): object {
  const rows: TelegramButton[][] = Array.isArray(buttons[0])
    ? (buttons as TelegramButton[][])
    : [buttons as TelegramButton[]];
  const kb = new InlineKeyboard();
  rows.forEach((row, i) => {
    if (i > 0) kb.row();
    for (const btn of row) {
      if (btn.url) {
        kb.url(btn.text, btn.url);
      } else if (btn.requestLocation) {
        kb.text(btn.text, btn.callbackData ?? `loc_${Date.now()}`);
      } else {
        kb.text(btn.text, btn.callbackData ?? `btn_${Date.now()}`);
      }
    }
  });
  return kb;
}

/** لوحة أزرار سفلية (Reply Keyboard) — تقبل نصوصاً أو أزراراً */
export function replyKeyboard(buttons: Array<Array<string | TelegramButton>>, resize = true, oneTime = false): object {
  const kb = new Keyboard();
  buttons.forEach((row, i) => {
    if (i > 0) kb.row();
    for (const item of row) {
      const text = typeof item === "string" ? item : item.text;
      kb.text(text);
    }
  });
  return kb.resized(resize);
}

/** إزالة لوحة الأزرار */
export function removeKeyboard(): object {
  return { remove_keyboard: true };
}

/**
 * عميل تيليجرام موحّد مبني على grammY.
 * كل الطرق تعيد boolean — متوافق مع الاستخدام الحالي في البوتات.
 */
export class TelegramBot {
  private bot: Bot;

  constructor(token: string) {
    this.bot = new Bot(token);
  }

  /** معالج Webhook جاهز لخادم HTTP (يُمرَّر إلى Hono/Bun.serve) */
  get webhookHandler(): (req: Request) => Promise<Response> {
    return webhookCallback(this.bot, "bun", { timeoutMilliseconds: 30_000 });
  }

  /** الوصول إلى كائن grammY Bot الكامل (للميزات المتقدمة) */
  get raw(): Bot {
    return this.bot;
  }

  /** إرسال رسالة نصية */
  async sendMessage(msg: TelegramMessage): Promise<boolean> {
    try {
      await this.bot.api.sendMessage(msg.chatId, msg.text, {
        parse_mode: msg.parseMode ?? "HTML",
        reply_markup: msg.replyMarkup as any,
        disable_notification: msg.disableNotification,
      });
      return true;
    } catch (e) {
      console.error("[Telegram] sendMessage error:", e);
      return false;
    }
  }

  /** إرسال موقع */
  async sendLocation(chatId: number | string, lat: number, lng: number): Promise<boolean> {
    try {
      await this.bot.api.sendLocation(chatId, lat, lng);
      return true;
    } catch (e) {
      console.error("[Telegram] sendLocation error:", e);
      return false;
    }
  }

  /** تعديل نص رسالة */
  async editMessageText(
    chatId: number | string,
    messageId: number,
    text: string,
    parseMode: "HTML" | "Markdown" = "HTML",
  ): Promise<boolean> {
    try {
      await this.bot.api.editMessageText(chatId, messageId, text, { parse_mode: parseMode });
      return true;
    } catch (e) {
      console.error("[Telegram] editMessageText error:", e);
      return false;
    }
  }

  /** حذف رسالة */
  async deleteMessage(chatId: number | string, messageId: number): Promise<boolean> {
    try {
      await this.bot.api.deleteMessage(chatId, messageId);
      return true;
    } catch (e) {
      console.error("[Telegram] deleteMessage error:", e);
      return false;
    }
  }

  /** إظهار حالة «يكتب الآن…» أو حالة أخرى أثناء الانتظار */
  async sendChatAction(
    chatId: number | string,
    action: "typing" | "upload_photo" | "find_location" = "typing",
  ): Promise<boolean> {
    try {
      await this.bot.api.sendChatAction(chatId, action);
      return true;
    } catch (e) {
      // حالة عرضية لا تستدعي الفشل
      return false;
    }
  }

  /** الرد على استعلام زر (callback query) */
  async answerCallbackQuery(callbackQueryId: string, text?: string, showAlert = false): Promise<boolean> {
    try {
      await this.bot.api.answerCallbackQuery(callbackQueryId, { text, show_alert: showAlert });
      return true;
    } catch (e) {
      console.error("[Telegram] answerCallbackQuery error:", e);
      return false;
    }
  }

  /** الرد على استعلام ما قبل الدفع (Telegram Payments) */
  async answerPreCheckoutQuery(preCheckoutQueryId: string, ok: boolean, errorMessage?: string): Promise<boolean> {
    try {
      await this.bot.api.answerPreCheckoutQuery(preCheckoutQueryId, ok, {
        error_message: ok ? undefined : (errorMessage ?? "تم رفض الدفع"),
      });
      return true;
    } catch (e) {
      console.error("[Telegram] answerPreCheckoutQuery error:", e);
      return false;
    }
  }

  /** تعيين الـ Webhook */
  async setWebhook(url: string, secretToken?: string): Promise<boolean> {
    try {
      await this.bot.api.setWebhook(url, {
        secret_token: secretToken,
        max_connections: 40,
        allowed_updates: ["message", "callback_query", "pre_checkout_query"],
      });
      return true;
    } catch (e) {
      console.error("[Telegram] setWebhook error:", e);
      return false;
    }
  }

  /** حذف الـ Webhook */
  async deleteWebhook(): Promise<boolean> {
    try {
      await this.bot.api.deleteWebhook();
      return true;
    } catch (e) {
      console.error("[Telegram] deleteWebhook error:", e);
      return false;
    }
  }

  /** جلب معلومات البوت (للتسجيل/التحقق) */
  async getMe(): Promise<{ id: number; username?: string } | null> {
    try {
      const me = await this.bot.api.getMe();
      return { id: me.id, username: me.username };
    } catch {
      return null;
    }
  }
}

// ============================================================
// GrammYBot — غلاف مباشر فوق grammY لاستخدام محولات البوت
// ============================================================

export type BotUpdateHandler = (update: unknown) => Promise<void> | void;

/**
 * بوت grammY مع معالج تحديثات بسيط — يستقبل Webhook
 * ويوجّه التحديث إلى أي handler (compatibility مع بوتاتنا).
 */
export class GrammYBot {
  private bot: Bot;
  private handler: BotUpdateHandler | null = null;

  constructor(token: string, handler?: BotUpdateHandler) {
    this.bot = new Bot(token);
    this.handler = handler ?? null;

    if (this.handler) {
      this.bot.on(":text", (ctx: Context) => this.handler?.(ctx.update));
      this.bot.on("callback_query:data", (ctx: Context) => this.handler?.(ctx.update));
      this.bot.on(":location", (ctx: Context) => this.handler?.(ctx.update));
    }
  }

  get webhookHandler(): (req: Request) => Promise<Response> {
    return webhookCallback(this.bot, "bun", { timeoutMilliseconds: 30_000 });
  }

  async setWebhook(url: string, secretToken?: string): Promise<boolean> {
    try {
      await this.bot.api.setWebhook(url, { secret_token: secretToken });
      return true;
    } catch (e) {
      console.error("[Telegram] setWebhook error:", e);
      return false;
    }
  }
}
