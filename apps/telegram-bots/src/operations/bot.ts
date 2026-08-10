/**
 * وُصلة — Operations Bot (بوت العمليات)
 * لفريق العمليات: مراقبة حيّة للطلبات، إعادة توجيه، إدارة أوقات الذروة
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram/index.js";

export class OperationsBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📋 الطلبات الحية", "🔥 أوقات الذروة"],
      ["🚗 السائقون", "⚠️ المشاكل"],
      ["📊 مؤشرات لحظية", "⚙️ الإعدادات"],
    ]);
  }

  async handleStart(chatId: number, operatorName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `⚙️ <b>مرحباً بك ${operatorName} 👋</b>\nبوت العمليات — مراقبة وتشغيل المنصة.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleLiveOrders(
    chatId: number,
    orders: Array<{
      id: string;
      type: string;
      status: string;
      driver?: string;
      elapsed: string;
    }>,
  ) {
    const lines = [
      "📋 <b>الطلبات الحية</b>",
      "",
      ...orders.map(
        (o) =>
          `• #${o.id.slice(0, 8)} [${o.type === "ride" ? "🚖 مشوار" : "📦 توصيل"}] ${o.status === "dispatching" ? "🔍 بحث عن سائق" : o.status === "matched" ? "✅ تم التوزيع" : o.status === "in_progress" ? "🔄 قيد التنفيذ" : o.status} ${o.driver ? `— ${o.driver}` : ""} — ${o.elapsed}`,
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 تحديث", callbackData: "ops_refresh" }],
        [{ text: "🔙 العودة", callbackData: "ops_back" }],
      ]),
    });
  }

  async handlePeakTime(
    chatId: number,
    zones: Array<{
      name: string;
      demand: number;
      available: number;
      surge: number;
    }>,
  ) {
    const lines = [
      "🔥 <b>أوقات الذروة</b>",
      "",
      ...zones.map(
        (z) =>
          `• ${z.name}: طلب ${z.demand} | سائقون ${z.available} | ${z.surge > 1 ? `⚡ مضاعف ${z.surge}x` : "عادي"}`,
      ),
      "",
      "⚠️ المناطق ذات الطلب المرتفع تحتاج تدخلاً.",
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🚗 إعادة توزيع السائقين", callbackData: "ops_redistribute" }],
        [{ text: "📊 تحليل الذروة", callbackData: "ops_peak_analysis" }],
        [{ text: "🔔 تفعيل التنبيهات", callbackData: "ops_peak_alerts" }],
        [{ text: "🔄 تحديث", callbackData: "ops_refresh" }],
      ]),
    });
  }

  async handleIssueReport(
    chatId: number,
    issues: Array<{
      type: string;
      count: number;
      trend: "up" | "down" | "stable";
    }>,
  ) {
    const lines = [
      "⚠️ <b>المشاكل والتحديات</b>",
      "",
      ...issues.map((i) => `• ${i.type}: ${i.count} ${i.trend === "up" ? "⬆️" : i.trend === "down" ? "⬇️" : "➡️"}`),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📋 تقرير مفصل", callbackData: "ops_issue_detail" }],
        [{ text: "✅ تصفية المحلولة", callbackData: "ops_issue_clear" }],
        [{ text: "🔄 تحديث", callbackData: "ops_refresh" }],
      ]),
    });
  }

  async handleReRoute(chatId: number, rideId: string) {
    await this.bot.sendMessage({
      chatId,
      text: `🔄 <b>إعادة توجيه الطلب</b>\n\nإعادة توزيع الطلب #${rideId.slice(0, 8)} على سائق آخر:`,
      replyMarkup: inlineKeyboard([
        [{ text: "🚗 أقرب سائق متاح", callbackData: `ops_reroute_nearest:${rideId}` }],
        [{ text: "👤 اختيار سائق يدوي", callbackData: `ops_reroute_manual:${rideId}` }],
        [{ text: "📋 عرض السائقين المقترحين", callbackData: `ops_reroute_list:${rideId}` }],
        [{ text: "🔙 العودة", callbackData: "ops_back" }],
      ]),
    });
  }

  async handleLiveMetrics(
    chatId: number,
    metrics: {
      activeRides: number;
      waiting: number;
      avgEta: number;
      satisfaction: number;
      completedLastHour: number;
      failedLastHour: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>مؤشرات لحظية</b>",
        "",
        `🚗 الرحلات النشطة: ${metrics.activeRides}`,
        `⏳ بانتظار السائق: ${metrics.waiting}`,
        `⏱ متوسط وقت الوصول: ${metrics.avgEta} دقيقة`,
        `✅ مكتمل آخر ساعة: ${metrics.completedLastHour}`,
        `❌ فشل آخر ساعة: ${metrics.failedLastHour}`,
        `⭐ الرضا: ${metrics.satisfaction}%`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 تحديث", callbackData: "ops_refresh" }],
        [{ text: "📊 تقرير موسع", callbackData: "ops_extended_report" }],
      ]),
    });
  }
}
