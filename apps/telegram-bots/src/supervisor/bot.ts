/**
 * وُصلة — Supervisor Bot (بوت المشرفين)
 * للمشرفين التشغيليين: مراقبة السائقين، التدخل في الطلبات، إدارة المناطق
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram/index.js";

export class SupervisorBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📍 المراقبة الحية", "🚗 السائقون"],
      ["📋 الطلبات", "⚠️ التنبيهات"],
      ["🏙️ المناطق", "📊 التقارير"],
    ]);
  }

  async handleStart(chatId: number, supervisorName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `👁️ <b>مرحباً بك ${supervisorName} 👋</b>\nبوت المشرف — مراقبة وإدارة العمليات.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleLiveMonitoring(
    chatId: number,
    zoneStats: {
      total: number;
      available: number;
      busy: number;
      pending: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📍 <b>المراقبة الحية</b>",
        "",
        `🚗 إجمالي السائقين: ${zoneStats.total}`,
        `🟢 متاح: ${zoneStats.available}`,
        `🔴 مشغول: ${zoneStats.busy}`,
        `⏳ طلبات معلقة: ${zoneStats.pending}`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🗺️ فتح الخريطة", callbackData: "supervisor_map" }],
        [{ text: "🔄 تحديث", callbackData: "supervisor_refresh" }],
        [{ text: "🔙 العودة", callbackData: "supervisor_back" }],
      ]),
    });
  }

  async handleZoneManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🏙️ <b>إدارة المناطق</b>\n\nيمكنك إدارة المناطق التشغيلية:",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة منطقة", callbackData: "supervisor_zone_add" }],
        [{ text: "✏️ تعديل منطقة", callbackData: "supervisor_zone_edit" }],
        [{ text: "📋 قائمة المناطق", callbackData: "supervisor_zone_list" }],
        [{ text: "🔥 مناطق الذروة", callbackData: "supervisor_zone_hot" }],
        [{ text: "📊 أداء المناطق", callbackData: "supervisor_zone_performance" }],
        [{ text: "🔙 العودة", callbackData: "supervisor_back" }],
      ]),
    });
  }

  async handleDriverIntervention(
    chatId: number,
    driver: {
      id: string;
      name: string;
      status: string;
      currentRide?: string;
      location?: string;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "🚗 <b>التدخل في حساب سائق</b>",
        `👤 السائق: ${driver.name}`,
        `🆔 ${driver.id}`,
        `📌 الحالة: ${driver.status}`,
        driver.currentRide ? `🚗 الرحلة الحالية: ${driver.currentRide}` : "",
        driver.location ? `📍 الموقع: ${driver.location}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔇 تعليق", callbackData: `supervisor_suspend:${driver.id}` }],
        [{ text: "✅ إلغاء التعليق", callbackData: `supervisor_unsuspend:${driver.id}` }],
        [{ text: "📋 سجل السائق", callbackData: `supervisor_driver_log:${driver.id}` }],
        [{ text: "💬 مراسلة السائق", callbackData: `supervisor_msg_driver:${driver.id}` }],
        [{ text: "🔙 العودة", callbackData: "supervisor_back" }],
      ]),
    });
  }

  async handleRideIntervention(
    chatId: number,
    ride: {
      id: string;
      rider: string;
      driver?: string;
      status: string;
      created: string;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "🚖 <b>التدخل في طلب</b>",
        `🆔 ${ride.id}`,
        `👤 العميل: ${ride.rider}`,
        ride.driver ? `🚗 السائق: ${ride.driver}` : "🚗 لم يعين بعد",
        `📌 الحالة: ${ride.status}`,
        `🕐 الإنشاء: ${ride.created}`,
      ]
        .filter(Boolean)
        .join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 إعادة التوزيع", callbackData: `supervisor_redispatch:${ride.id}` }],
        [{ text: "❌ إلغاء الطلب", callbackData: `supervisor_cancel_ride:${ride.id}` }],
        [{ text: "👤 تعيين سائق يدوي", callbackData: `supervisor_assign:${ride.id}` }],
        [{ text: "📋 سجل الرحلة", callbackData: `supervisor_ride_log:${ride.id}` }],
        [{ text: "🔙 العودة", callbackData: "supervisor_back" }],
      ]),
    });
  }

  async handleAlerts(
    chatId: number,
    alerts: Array<{
      type: string;
      message: string;
      severity: string;
      time: string;
    }>,
  ) {
    const lines = [
      "⚠️ <b>التنبيهات</b>",
      "",
      ...alerts.map(
        (a) =>
          `${a.severity === "critical" ? "🔴" : a.severity === "high" ? "🟠" : "🟡"} [${a.type}] ${a.message} — ${a.time}`,
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 تحديث", callbackData: "supervisor_alerts_refresh" }],
        [{ text: "✅ تصفية المقروء", callbackData: "supervisor_alerts_clear" }],
        [{ text: "🔙 العودة", callbackData: "supervisor_back" }],
      ]),
    });
  }
}
