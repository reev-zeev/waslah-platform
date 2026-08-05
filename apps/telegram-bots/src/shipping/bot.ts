/**
 * وُصلة — Shipping Bot (بوت الشحن والاستلام)
 * لمزوّدي الشحن والمخازن: إدارة الشحنات، التتبع، تسليم/استلام المستودعات
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "../../../packages/infrastructure/telegram/index.js";

export class ShippingBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📦 الشحنات", "🏭 المخازن"],
      ["🚚 التوصيل بين المستودعات", "📍 تتبع الشحنة"],
      ["📊 التقارير", "⚙️ الإعدادات"],
    ]);
  }

  async handleStart(chatId: number, companyName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `📦 <b>مرحباً بك في بوت الشحن!</b>\n\nأهلاً في ${companyName} 👋\nإدارة الشحنات والمخازن.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleNewShipment(chatId: number, shipment: {
    id: string; origin: string; destination: string; items: string;
    pickupDate: string; status: string
  }) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📦 <b>شحنة جديدة</b>",
        `🆔 #${shipment.id.slice(0, 8)}`,
        `📍 من: ${shipment.origin}`,
        `🎯 إلى: ${shipment.destination}`,
        `📋 المحتويات: ${shipment.items}`,
        `📅 موعد الاستلام: ${shipment.pickupDate}`,
        `📌 الحالة: ${shipment.status}`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "✅ تأكيد الاستلام", callbackData: `ship_confirm:${shipment.id}` }],
        [{ text: "📍 تتبع", callbackData: `ship_track:${shipment.id}` }],
        [{ text: "✏️ تعديل", callbackData: `ship_edit:${shipment.id}` }],
      ]),
    });
  }

  async handleWarehouseManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🏭 <b>إدارة المخازن</b>",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة مخزن", callbackData: "ship_wh_add" }],
        [{ text: "📋 قائمة المخازن", callbackData: "ship_wh_list" }],
        [{ text: "📦 المخزون", callbackData: "ship_wh_inventory" }],
        [{ text: "🔄 نقل بين المخازن", callbackData: "ship_wh_transfer" }],
        [{ text: "📊 تقرير المخازن", callbackData: "ship_wh_report" }],
        [{ text: "🔙 العودة", callbackData: "ship_back" }],
      ]),
    });
  }

  async handleInterWarehouseTransfer(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🔄 <b>نقل بين المستودعات</b>\n\nإنشاء طلب نقل مخزون بين المستودعات:",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ طلب نقل جديد", callbackData: "ship_transfer_new" }],
        [{ text: "📋 طلبات النقل الحالية", callbackData: "ship_transfer_list" }],
        [{ text: "🚚 تعيين سائق للنقل", callbackData: "ship_transfer_assign" }],
        [{ text: "✅ تأكيد الاستلام", callbackData: "ship_transfer_confirm" }],
        [{ text: "🔙 العودة", callbackData: "ship_back" }],
      ]),
    });
  }

  async handleTracking(chatId: number, shipmentId: string, status: string, location?: string) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📍 <b>تتبع الشحنة</b>",
        `📦 #${shipmentId.slice(0, 8)}`,
        `📌 الحالة: ${status}`,
        location ? `📍 الموقع الحالي: ${location}` : "",
        "",
        "آخر التحديثات:",
      ].filter(Boolean).join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 تحديث", callbackData: `ship_track_refresh:${shipmentId}` }],
        [{ text: "📋 سجل كامل", callbackData: `ship_track_log:${shipmentId}` }],
        [{ text: "🔙 العودة", callbackData: "ship_back" }],
      ]),
    });
  }

  async handleProofOfDelivery(chatId: number, shipmentId: string) {
    await this.bot.sendMessage({
      chatId,
      text: `📸 <b>إثبات التسليم</b>\n\nأرسل صورة إثبات التسليم للشحنة #${shipmentId.slice(0, 8)}:\n• صورة المستندات\n• صورة المنتج مع المستلم\n• توقيع إلكتروني`,
      replyMarkup: inlineKeyboard([
        [{ text: "📸 التقاط صورة", callbackData: `ship_pod_photo:${shipmentId}` }],
        [{ text: "✍️ توقيع إلكتروني", callbackData: `ship_pod_sign:${shipmentId}` }],
        [{ text: "✅ تأكيد الاستلام", callbackData: `ship_pod_confirm:${shipmentId}` }],
        [{ text: "🔙 العودة", callbackData: "ship_back" }],
      ]),
    });
  }

  async handleShippingReport(chatId: number, report: {
    total: number; inTransit: number; delivered: number; pending: number; avgTime: number
  }) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>تقرير الشحن</b>",
        "",
        `📦 إجمالي الشحنات: ${report.total}`,
        `🚚 قيد النقل: ${report.inTransit}`,
        `✅ تم التسليم: ${report.delivered}`,
        `⏳ معلق: ${report.pending}`,
        `⏱ متوسط وقت الشحن: ${report.avgTime} ساعة`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📥 تصدير", callbackData: "ship_report_export" }],
        [{ text: "📊 تقرير مفصل", callbackData: "ship_report_detailed" }],
      ]),
    });
  }
}