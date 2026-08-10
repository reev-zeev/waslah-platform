/**
 * وُصلة — Delegate Bot (بوت المندوبين)
 * للمندوبين الميدانيين: إدارة المهام، تحديث الحالة، المسح الميداني
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram/index.js";

export class DelegateBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📋 مهامي", "📍 تحديث موقعي"],
      ["📸 إثبات التسليم", "📊 إحصائياتي"],
      ["ℹ️ المساعدة", "📞 التواصل"],
    ]);
  }

  async handleStart(chatId: number, delegateName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `📋 <b>مرحباً بك ${delegateName} 👋</b>\nبوت المندوبين — إدارة مهامك الميدانية.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleTaskList(
    chatId: number,
    tasks: Array<{
      id: string;
      type: string;
      pickup: string;
      dropoff: string;
      status: string;
    }>,
  ) {
    const lines = [
      "📋 <b>مهامي اليوم</b>",
      "",
      ...tasks.map(
        (t) =>
          `• #${t.id.slice(0, 8)} [${t.type === "pickup" ? "📦 استلام" : "🚚 توصيل"}] ${t.pickup} → ${t.dropoff} — ${t.status === "pending" ? "⏳ معلق" : t.status === "in_progress" ? "🔄 قيد التنفيذ" : "✅ مكتمل"}`,
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔄 تحديث", callbackData: "delegate_refresh" }],
        [{ text: "🔙 العودة", callbackData: "delegate_back" }],
      ]),
    });
  }

  async handleNewTask(
    chatId: number,
    task: {
      id: string;
      pickup: string;
      dropoff: string;
      contactName: string;
      contactPhone: string;
      note?: string;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "🆕 <b>مهمة جديدة!</b>",
        `📦 #${task.id.slice(0, 8)}`,
        `📍 الاستلام: ${task.pickup}`,
        `🏁 التسليم: ${task.dropoff}`,
        `👤 جهة الاتصال: ${task.contactName}`,
        `📱 الجوال: ${task.contactPhone}`,
        task.note ? `📝 ملاحظة: ${task.note}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      replyMarkup: inlineKeyboard([
        [
          { text: "✅ استلام المهمة", callbackData: `delegate_accept:${task.id}` },
          { text: "❌ رفض", callbackData: `delegate_reject:${task.id}` },
        ],
      ]),
    });
  }

  async handleProofOfDelivery(chatId: number, taskId: string) {
    await this.bot.sendMessage({
      chatId,
      text: `📸 <b>إثبات التسليم</b>\n\nأرسل صورة إثبات التسليم للمهمة #${taskId.slice(0, 8)}:\n• صورة المنتج مع المستلم\n• أو صورة التوقيع\n• أو تأكيد الاستلام`,
      replyMarkup: replyKeyboard([
        [{ text: "📸 التقاط صورة" }],
        [{ text: "✍️ توقيع إلكتروني" }],
        [{ text: "✅ تأكيد بدون صورة", callbackData: `delegate_confirm_no_pic:${taskId}` }],
        [{ text: "🔙 العودة" }],
      ]),
    });
  }

  async handleStatusUpdate(chatId: number, taskId: string) {
    await this.bot.sendMessage({
      chatId,
      text: `🔄 <b>تحديث حالة المهمة</b>\n\nاختر الحالة الجديدة للمهمة #${taskId.slice(0, 8)}:`,
      replyMarkup: inlineKeyboard([
        [{ text: "🚶 في الطريق للاستلام", callbackData: `delegate_status:picking:${taskId}` }],
        [{ text: "📦 تم الاستلام", callbackData: `delegate_status:picked:${taskId}` }],
        [{ text: "🚚 في الطريق للتسليم", callbackData: `delegate_status:delivering:${taskId}` }],
        [{ text: "✅ تم التسليم", callbackData: `delegate_status:delivered:${taskId}` }],
        [{ text: "⚠️ مشكلة", callbackData: `delegate_status:issue:${taskId}` }],
      ]),
    });
  }

  async handleStats(
    chatId: number,
    stats: {
      completedToday: number;
      pending: number;
      rating: number;
      distance: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>إحصائياتي</b>",
        "",
        `✅ مكتمل اليوم: ${stats.completedToday}`,
        `⏳ معلق: ${stats.pending}`,
        `⭐ التقييم: ${stats.rating.toFixed(1)}`,
        `📏 المسافة المقطوعة: ${stats.distance} كم`,
      ].join("\n"),
    });
  }
}
