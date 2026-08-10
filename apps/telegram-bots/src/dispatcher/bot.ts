/**
 * وُصلة — Dispatcher Bot (بوت المرسِل)
 * لموظفي التوزيع: توزيع يدوي أو شبه آلي للطلبات عند الحاجة
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram/index.js";

export class DispatcherBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📋 طلبات بانتظار التوزيع", "🚗 السائقون المتاحون"],
      ["📍 التوزيع اليدوي", "🤖 التوزيع التلقائي"],
      ["📊 إحصائيات التوزيع", "⚙️ الإعدادات"],
    ]);
  }

  async handleStart(chatId: number, dispatcherName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `📡 <b>مرحباً بك ${dispatcherName} 👋</b>\nبوت المرسل — توزيع الطلبات يدوياً وشبه آلي.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handlePendingOrders(
    chatId: number,
    orders: Array<{
      id: string;
      type: string;
      pickup: string;
      dropoff: string;
      waitTime: string;
    }>,
  ) {
    const lines = [
      "📋 <b>طلبات بانتظار التوزيع</b>",
      "",
      ...orders.map(
        (o) =>
          `• #${o.id.slice(0, 8)} [${o.type === "ride" ? "🚖" : "📦"}] ${o.pickup} → ${o.dropoff} — ⏱ ${o.waitTime}`,
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.length > 2 ? lines.join("\n") : "🎉 لا توجد طلبات بانتظار التوزيع.",
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 تحديث", callbackData: "disp_refresh" }],
        [{ text: "🤖 توزيع تلقائي للكل", callbackData: "disp_auto_all" }],
        [{ text: "👤 توزيع يدوي", callbackData: "disp_manual" }],
      ]),
    });
  }

  async handleManualAssign(chatId: number, orderId: string, orderDetail: string) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "👤 <b>توزيع يدوي</b>",
        `📋 الطلب: #${orderId.slice(0, 8)}`,
        `📍 ${orderDetail}`,
        "",
        "اختر سائقاً من القائمة أو اكتب اسمه:",
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🚗 أقرب سائق متاح", callbackData: `disp_assign_nearest:${orderId}` }],
        [{ text: "📋 قائمة السائقين المتاحين", callbackData: `disp_assign_list:${orderId}` }],
        [{ text: "🔙 العودة", callbackData: "disp_back" }],
      ]),
    });
  }

  async handleAvailableDrivers(
    chatId: number,
    drivers: Array<{
      id: string;
      name: string;
      distance: number;
      rating: number;
      mode: string;
    }>,
  ) {
    const lines = [
      "🚗 <b>السائقون المتاحون</b>",
      "",
      ...drivers.map(
        (d) =>
          `• ${d.name} — 📏 ${d.distance.toFixed(1)} كم — ⭐${d.rating.toFixed(1)} — ${d.mode === "ride" ? "🚖" : d.mode === "delivery" ? "📦" : "🔄"}`,
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 تحديث", callbackData: "disp_refresh" }],
        [{ text: "📍 عرض على الخريطة", callbackData: "disp_driver_map" }],
      ]),
    });
  }

  async handleDispatchStats(
    chatId: number,
    stats: {
      autoAssigned: number;
      manualAssigned: number;
      pending: number;
      avgTime: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>إحصائيات التوزيع</b>",
        "",
        `🤖 توزيع تلقائي: ${stats.autoAssigned}`,
        `👤 توزيع يدوي: ${stats.manualAssigned}`,
        `⏳ بانتظار التوزيع: ${stats.pending}`,
        `⏱ متوسط وقت التوزيع: ${stats.avgTime} ثانية`,
      ].join("\n"),
    });
  }

  async handleBatchDispatch(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🤖 <b>التوزيع التلقائي الدُفعي</b>\n\nيقوم النظام بتجميع الطلبات والسائقين ضمن نافذة زمنية (2-5 ثوانٍ) وإيجاد الإسناد الأمثل باستخدام خوارزمية Hungarian.",
      replyMarkup: inlineKeyboard([
        [{ text: "▶️ تشغيل التوزيع الدُفعي", callbackData: "disp_batch_run" }],
        [{ text: "⏱ ضبط النافذة الزمنية", callbackData: "disp_batch_window" }],
        [{ text: "📊 نتائج التوزيع الأخير", callbackData: "disp_batch_results" }],
        [{ text: "🔙 العودة", callbackData: "disp_back" }],
      ]),
    });
  }
}
