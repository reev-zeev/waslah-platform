/**
 * وُصلة — Fleet Bot (بوت الأسطول)
 * لمديري الأساطيل الداخلية: تتبع السائقين، توزيع المهام، تحليلات الأداء
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "../../../packages/infrastructure/telegram/index.js";

export class FleetBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📍 التتبع الحي", "🚗 السائقون"],
      ["📋 المهام", "📊 الأداء"],
      ["📅 المناوبات", "⚙️ الإدارة"],
    ]);
  }

  async handleStart(chatId: number, fleetName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `🚚 <b>أهلاً بك في بوت الأسطول!</b>\n\nمرحباً في أسطول ${fleetName} 👋\nإدارة وتتبع أسطولك بالكامل.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleDriverList(chatId: number, drivers: Array<{
    name: string; status: string; activeRide: boolean; rating: number
  }>) {
    const lines = [
      "🚗 <b>قائمة السائقين</b>",
      "",
      ...drivers.map(d =>
        `• ${d.name} — ${d.status === "online" ? "🟢 متاح" : d.status === "busy" ? "🔴 مشغول" : "⚪ غير متصل"} ${d.activeRide ? "🚗" : ""} ⭐${d.rating.toFixed(1)}`
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة سائق", callbackData: "fleet_driver_add" }],
        [{ text: "📊 أداء السائقين", callbackData: "fleet_driver_performance" }],
        [{ text: "🔙 العودة", callbackData: "fleet_back" }],
      ]),
    });
  }

  async handleTaskDistribution(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📋 <b>توزيع المهام</b>\n\nيمكنك:\n• 🤖 توزيع تلقائي — النظام يوزع المهام على أقرب سائق متاح\n• 👤 توزيع يدوي — اختر السائق المناسب لكل مهمة\n• 🔄 توزيع هجين — تلقائي مع إمكانية التدخل اليدوي",
      replyMarkup: inlineKeyboard([
        [{ text: "🤖 توزيع تلقائي", callbackData: "fleet_auto_assign" }],
        [{ text: "👤 توزيع يدوي", callbackData: "fleet_manual_assign" }],
        [{ text: "📋 قائمة المهام", callbackData: "fleet_tasks" }],
        [{ text: "🔙 العودة", callbackData: "fleet_back" }],
      ]),
    });
  }

  async handleLiveMap(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📍 <b>التتبع الحي</b>\n\nيتم تحديث مواقع السائقين كل 5 ثوانٍ.\n• 🟢 متاح — سائق جاهز لاستقبال المهام\n• 🔴 مشغول — في توصيلة حالياً\n• ⚪ غير متصل — خارج الخدمة",
      replyMarkup: inlineKeyboard([
        [{ text: "🗺️ فتح الخريطة التفاعلية", callbackData: "fleet_open_map" }],
        [{ text: "📊 إحصائيات لحظية", callbackData: "fleet_live_stats" }],
        [{ text: "🔔 تنبيهات", callbackData: "fleet_alerts" }],
        [{ text: "🔙 العودة", callbackData: "fleet_back" }],
      ]),
    });
  }

  async handleShiftSchedule(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📅 <b>جدول المناوبات</b>\n\nإدارة أوقات عمل السائقين:\n• الصباح: 6ص - 2م\n• المساء: 2م - 10م\n• الليل: 10م - 6ص\n• مرن: حسب الاتفاق",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة مناوبة", callbackData: "fleet_shift_add" }],
        [{ text: "📋 جدول اليوم", callbackData: "fleet_shift_today" }],
        [{ text: "📅 جدول الأسبوع", callbackData: "fleet_shift_week" }],
        [{ text: "🔔 تنبيهات المناوبات", callbackData: "fleet_shift_alerts" }],
        [{ text: "🔙 العودة", callbackData: "fleet_back" }],
      ]),
    });
  }

  async handlePerformanceReport(chatId: number, report: {
    totalDrivers: number; activeNow: number; completedToday: number;
    avgRating: number; onTimeRate: number
  }) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>تقرير أداء الأسطول</b>",
        "",
        `🚗 إجمالي السائقين: ${report.totalDrivers}`,
        `🟢 النشطون حالياً: ${report.activeNow}`,
        `✅ مكتمل اليوم: ${report.completedToday}`,
        `⭐ متوسط التقييم: ${report.avgRating.toFixed(1)}`,
        `⏱ نسبة الالتزام بالموعد: ${report.onTimeRate}%`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📥 تصدير التقرير", callbackData: "fleet_report_export" }],
        [{ text: "📊 تقرير مفصل", callbackData: "fleet_report_detailed" }],
        [{ text: "🔙 العودة", callbackData: "fleet_back" }],
      ]),
    });
  }
}