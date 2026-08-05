/**
 * وُصلة — Analytics Bot (بوت التحليلات)
 * لمدراء البيانات: استعلامات ذكية، تنبؤات، تقارير مخصّصة عند الطلب
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "../../../packages/infrastructure/telegram/index.js";

export class AnalyticsBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📊 التقارير", "🔮 التنبؤات"],
      ["📈 الأداء", "👥 السلوك"],
      ["🤖 استعلام ذكي", "⚙️ الإعدادات"],
    ]);
  }

  async handleStart(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📊 <b>بوت التحليلات</b>\n\nاستعلامات ذكية، تنبؤات، وتقارير مخصصة.\nاكتب سؤالك بالعربي وسأحلله لك!",
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleQueryResult(chatId: number, query: string, result: string) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "🤖 <b>نتيجة الاستعلام</b>",
        `📝 سؤالك: "${query}"`,
        "",
        result,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📥 تصدير", callbackData: "analytics_export" }],
        [{ text: "📊 رسم بياني", callbackData: "analytics_chart" }],
        [{ text: "🔍 استعلام جديد", callbackData: "analytics_new_query" }],
      ]),
    });
  }

  async handlePrediction(chatId: number, prediction: {
    metric: string; value: number; confidence: number; trend: "up" | "down" | "stable"
  }) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "🔮 <b>التنبؤ الذكي</b>",
        `📊 ${prediction.metric}`,
        `📈 القيمة المتوقعة: ${prediction.value}`,
        `🎯 نسبة الثقة: ${(prediction.confidence * 100).toFixed(0)}%`,
        `📉 الاتجاه: ${prediction.trend === "up" ? "⬆️ صاعد" : prediction.trend === "down" ? "⬇️ هابط" : "➡️ مستقر"}`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📊 تفاصيل التنبؤ", callbackData: "analytics_pred_detail" }],
        [{ text: "📥 تصدير", callbackData: "analytics_export" }],
      ]),
    });
  }

  async handleReportsMenu(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📊 <b>التقارير المتاحة</b>",
      replyMarkup: inlineKeyboard([
        [{ text: "📅 تقرير يومي", callbackData: "analytics_report_daily" }],
        [{ text: "📅 تقرير أسبوعي", callbackData: "analytics_report_weekly" }],
        [{ text: "📅 تقرير شهري", callbackData: "analytics_report_monthly" }],
        [{ text: "🚗 أداء السائقين", callbackData: "analytics_report_drivers" }],
        [{ text: "💰 تقرير مالي", callbackData: "analytics_report_financial" }],
        [{ text: "🏙️ تحليل المناطق", callbackData: "analytics_report_zones" }],
        [{ text: "🔥 تحليل أوقات الذروة", callbackData: "analytics_report_peak" }],
        [{ text: "🤖 تقرير مخصص", callbackData: "analytics_report_custom" }],
        [{ text: "🔙 العودة", callbackData: "analytics_back" }],
      ]),
    });
  }

  async handleDemandForecast(chatId: number, forecast: Array<{
    hour: string; demand: number; driversNeeded: number
  }>) {
    const lines = [
      "🔮 <b>توقعات الطلب (الـ 24 ساعة القادمة)</b>",
      "",
      ...forecast.map(f =>
        `• ${f.hour}: طلب ${f.demand} 🚗 يحتاج ${f.driversNeeded} سائق`
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📊 رسم بياني", callbackData: "analytics_forecast_chart" }],
        [{ text: "📥 تصدير", callbackData: "analytics_export" }],
        [{ text: "🔄 تحديث", callbackData: "analytics_forecast_refresh" }],
      ]),
    });
  }

  async handleFraudInsights(chatId: number, alerts: Array<{
    type: string; count: number; riskLevel: string; action: string
  }>) {
    const lines = [
      "🚨 <b>مؤشرات الاحتيال</b>",
      "",
      ...alerts.map(a =>
        `• ${a.type}: ${a.count} حالة [${a.riskLevel === "high" ? "🔴 عالي" : a.riskLevel === "medium" ? "🟡 متوسط" : "🟢 منخفض"}] → ${a.action}`
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📋 تفاصيل", callbackData: "analytics_fraud_detail" }],
        [{ text: "✅ اتخاذ إجراء", callbackData: "analytics_fraud_action" }],
      ]),
    });
  }

  async handleNLQuery(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🤖 <b>استعلام ذكي</b>\n\nاكتب سؤالك بالعربية مباشرة:\n\nمثال:\n• \"كم طلب مكتمل اليوم؟\"\n• \"أعلى 5 سائقين تقييماً\"\n• \"متوسط وقت التوصيل هذا الأسبوع\"\n• \"المناطق الأكثر طلباً\"",
    });
  }
}