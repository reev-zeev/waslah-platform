/**
 * وُصلة — Support Bot (بوت الدعم والتذاكر)
 * لفريق الدعم: إدارة التذاكر، الشكاوى، النزاعات، التواصل بين الأطراف
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram/index.js";

export class SupportBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["🎫 التذاكر", "🆕 تذكرة جديدة"],
      ["📊 الإحصائيات", "👤 العملاء"],
      ["📋 التقارير", "⚙️ الإعدادات"],
    ]);
  }

  async handleStart(chatId: number, agentName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `🎫 <b>مرحباً بك في بوت الدعم!</b>\n\nأهلاً ${agentName} 👋\nنظام إدارة التذاكر والشكاوى.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleNewTicket(
    chatId: number,
    ticket: {
      id: string;
      requesterName: string;
      subject: string;
      priority: string;
      rideId?: string;
    },
  ) {
    const priorityEmoji = ticket.priority === "critical" ? "🔴" : ticket.priority === "high" ? "🟠" : "🟡";

    await this.bot.sendMessage({
      chatId,
      text: [
        `${priorityEmoji} <b>تذكرة جديدة #${ticket.id.slice(0, 8)}</b>`,
        `👤 مقدم الطلب: ${ticket.requesterName}`,
        `📋 الموضوع: ${ticket.subject}`,
        `🏷️ الأولوية: ${ticket.priority}`,
        ticket.rideId ? `🚗 معرف الرحلة: ${ticket.rideId}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      replyMarkup: inlineKeyboard([
        [
          { text: "✅ استلام التذكرة", callbackData: `ticket_claim:${ticket.id}` },
          { text: "🔀 تحويل", callbackData: `ticket_forward:${ticket.id}` },
        ],
        [{ text: "🔒 إغلاق", callbackData: `ticket_close:${ticket.id}` }],
      ]),
    });
  }

  async handleTicketList(
    chatId: number,
    tickets: Array<{
      id: string;
      subject: string;
      priority: string;
      status: string;
      createdAt: string;
    }>,
  ) {
    const lines = [
      "🎫 <b>قائمة التذاكر</b>",
      "",
      ...tickets.map(
        (t) =>
          `• #${t.id.slice(0, 8)} [${t.priority === "critical" ? "🔴" : t.priority === "high" ? "🟠" : "🟡"}] ${t.subject} — ${t.status === "open" ? "📂 مفتوحة" : t.status === "in_progress" ? "🔄 قيد المعالجة" : "✅ مغلقة"}`,
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📂 المفتوحة", callbackData: "support_open" }],
        [{ text: "🔄 قيد المعالجة", callbackData: "support_in_progress" }],
        [{ text: "✅ المغلقة", callbackData: "support_closed" }],
        [{ text: "🔙 العودة", callbackData: "support_back" }],
      ]),
    });
  }

  async handleDispute(
    chatId: number,
    dispute: {
      id: string;
      rideId: string;
      parties: string[];
      issue: string;
      amount?: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "⚖️ <b>نزاع مالي</b>",
        `🚗 الرحلة: ${dispute.rideId}`,
        `👥 الأطراف: ${dispute.parties.join(" ↔ ")}`,
        `📝 المشكلة: ${dispute.issue}`,
        dispute.amount ? `💰 المبلغ: ${dispute.amount} ر.س` : "",
        "",
        "الإجراءات المتاحة:",
      ]
        .filter(Boolean)
        .join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "💬 التواصل مع العميل", callbackData: `dispute_contact_rider:${dispute.id}` }],
        [{ text: "💬 التواصل مع السائق", callbackData: `dispute_contact_driver:${dispute.id}` }],
        [{ text: "✅ تسوية لصالح العميل", callbackData: `dispute_resolve_rider:${dispute.id}` }],
        [{ text: "✅ تسوية لصالح السائق", callbackData: `dispute_resolve_driver:${dispute.id}` }],
        [{ text: "📋 رفع للإدارة", callbackData: `dispute_escalate:${dispute.id}` }],
      ]),
    });
  }

  async handleQuickResponse(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💬 <b>الردود السريعة</b>\nاختر رداً جاهزاً:",
      replyMarkup: inlineKeyboard([
        [{ text: "📦 أين طلبي؟", callbackData: "quick_where_order" }],
        [{ text: "💰 مشكلة في الدفع", callbackData: "quick_payment_issue" }],
        [{ text: "⭐ مشكلة في التقييم", callbackData: "quick_rating" }],
        [{ text: "🚗 شكوى على سائق", callbackData: "quick_driver_complaint" }],
        [{ text: "❌ إلغاء واسترداد", callbackData: "quick_cancel_refund" }],
        [{ text: "🔙 العودة", callbackData: "support_back" }],
      ]),
    });
  }

  async handleStatistics(
    chatId: number,
    stats: {
      open: number;
      inProgress: number;
      resolvedToday: number;
      avgResponse: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>إحصائيات الدعم</b>",
        "",
        `📂 تذاكر مفتوحة: ${stats.open}`,
        `🔄 قيد المعالجة: ${stats.inProgress}`,
        `✅ تم الحل اليوم: ${stats.resolvedToday}`,
        `⏱ متوسط وقت الاستجابة: ${stats.avgResponse} دقيقة`,
      ].join("\n"),
    });
  }

  async handleCommunicationRelay(chatId: number, rideId: string, otherParty: string) {
    await this.bot.sendMessage({
      chatId,
      text: `💬 <b>التواصل عبر البوت</b>\n\nأنت تتحدث مع ${otherParty}\nالرحلة: #${rideId.slice(0, 8)}\n\n<i>ملاحظة: الأرقام مخفية — يتم التواصل عبر قناة مؤقتة تنتهي بعد ساعة من انتهاء الرحلة.</i>`,
      replyMarkup: inlineKeyboard([[{ text: "🔇 إنهاء المحادثة", callbackData: `relay_end:${rideId}` }]]),
    });
  }
}
