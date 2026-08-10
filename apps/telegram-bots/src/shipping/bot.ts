/**
 * وُصلة — Shipping Bot (بوت الشحن والاستلام)
 * لمزوّدي الشحن والمخازن: إدارة الشحنات، التتبع، تسليم/استلام المستودعات، والمدفوعات
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram";
import type { BotsFinancialAdapter } from "../shared/bots-financials.js";

export class ShippingBot {
  private bot: TelegramBot;
  private financials?: BotsFinancialAdapter;

  constructor(token: string, financials?: BotsFinancialAdapter) {
    this.bot = new TelegramBot(token);
    this.financials = financials;
  }

  getMainMenu() {
    return replyKeyboard([
      ["📦 الشحنات", "🏭 المخازن"],
      ["🚚 التوصيل بين المستودعات", "📍 تتبع الشحنة"],
      ["📊 التقارير", "💰 المالية"],
      ["💳 الاشتراك", "💰 محفظتي"],
      ["⚙️ الإعدادات"],
    ]);
  }

  /** معالجة أحداث تيليجرام (رسائل + callback) */
  async handleUpdate(update: any): Promise<void> {
    const cb = update.callback_query;
    const msg = update.message;
    const chatId = msg?.chat?.id ?? cb?.message?.chat?.id;
    const telegramId = msg?.from?.id ?? cb?.from?.id;
    if (!chatId || !telegramId) return;

    if (cb) {
      const data = cb.data ?? "";
      await this.bot.answerCallbackQuery(cb.id);

      if (data === "ship_wallet") {
        await this.showWallet(chatId, telegramId);
      } else if (data === "ship_subscription") {
        await this.showSubscriptionPlans(chatId);
      } else if (data.startsWith("ship_sub_plan:")) {
        await this.chooseSubscriptionPlan(chatId, telegramId, data.slice(14));
      } else if (data.startsWith("ship_pay:")) {
        await this.payForSubscription(chatId, telegramId, data.slice(9));
      } else if (data === "ship_topup") {
        await this.handleWalletTopUp(chatId, telegramId, "mada");
      } else if (data === "ship_withdraw") {
        await this.bot.sendMessage({
          chatId,
          text: "🏦 <b>السحب من المحفظة</b>\n\nسيتم تحويل الأموال خلال 24-48 ساعة إلى حسابك البنكي.",
        });
      }
      return;
    }

    const text = msg.text ?? "";
    if (text === "/start" || text === "ℹ️ المساعدة") {
      await this.handleStart(chatId, "شركة الشحن");
    } else if (text === "💰 المالية") {
      await this.showFinanceMenu(chatId);
    } else if (text === "💳 الاشتراك") {
      await this.showSubscriptionPlans(chatId);
    } else if (text === "💰 محفظتي") {
      await this.showWallet(chatId, telegramId);
    }
  }

  private async showFinanceMenu(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💰 <b>الإدارة المالية</b>",
      replyMarkup: inlineKeyboard([
        [{ text: "💳 باقات الاشتراك", callbackData: "ship_subscription" }],
        [{ text: "💰 محفظة الشحن", callbackData: "ship_wallet" }],
        [{ text: "📊 تكاليف الشحن", callbackData: "ship_costs" }],
      ]),
    });
  }

  private async showWallet(chatId: number, telegramId: number) {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💰 المحفظة غير متاحة حالياً." });
      return;
    }
    const bal = await this.financials.getBalance(String(telegramId), "enterprise");
    await this.bot.sendMessage({
      chatId,
      text: `💰 <b>محفظة الشحن</b>\n\n💵 الرصيد: <b>${bal?.balance ?? 0} ر.س</b>\n⏳ معلق: ${bal?.pendingBalance ?? 0} ر.س`,
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إيداع", callbackData: "ship_topup" }],
        [{ text: "🏦 سحب", callbackData: "ship_withdraw" }],
      ]),
    });
  }

  private async handleWalletTopUp(chatId: number, telegramId: number, gateway: string) {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💰 المحفظة غير متاحة حالياً." });
      return;
    }
    const res = await this.financials.topUp({
      ownerId: String(telegramId),
      ownerType: "enterprise",
      amount: 1000,
      gateway,
      idempotencyKey: `ship_topup_${telegramId}_${Date.now()}`,
    });
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ فشل الإيداع: ${res.error.message}` });
      return;
    }
    await this.bot.sendMessage({
      chatId,
      text: `✅ تمت إضافة 1,000 ر.س إلى محفظة الشحن عبر <b>${gateway}</b>.\n💰 رصيدك الآن: <b>${res.value.balance} ر.س</b>`,
    });
  }

  async showSubscriptionPlans(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💳 <b>باقات اشتراك الشحن</b>\n\nاختر الباقة:",
      replyMarkup: inlineKeyboard([
        [{ text: "📦 شحن احترافي — 999 ر.س/شهر", callbackData: "ship_sub_plan:enterprise" }],
      ]),
    });
  }

  private async chooseSubscriptionPlan(chatId: number, telegramId: number, plan: string) {
    await this.bot.sendMessage({
      chatId,
      text: `💳 <b>اشتراك: ${plan}</b>\n\nاختر طريقة الدفع:`,
      replyMarkup: inlineKeyboard([
        [{ text: "💳 مدى / Mada", callbackData: `ship_pay:${plan}|mada` }],
        [{ text: "📱 STC Pay", callbackData: `ship_pay:${plan}|stcpay` }],
        [{ text: "🌍 Stripe", callbackData: `ship_pay:${plan}|stripe` }],
      ]),
    });
  }

  private async payForSubscription(chatId: number, telegramId: number, data: string) {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💳 الاشتراك غير متاح حالياً." });
      return;
    }
    const [plan, gateway] = data.split("|");
    const res = await this.financials.subscribe({
      subscriberId: String(telegramId),
      subscriberType: "enterprise",
      plan: plan as any,
      gateway,
      idempotencyKey: `ship_sub_${telegramId}_${Date.now()}`,
    });

    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ تعذر بدء الاشتراك: ${res.error.message}` });
      return;
    }

    const payment = res.value.payment;
    let msg = `✅ <b>تم إنشاء فاتورة الاشتراك</b>\n\n📋 رقم الفاتورة: ${res.value.invoiceNumber}\n💰 المبلغ: ${res.value.total} ر.س\n\n`;

    if (payment.approvalUrl) {
      const kb = inlineKeyboard([{ text: "🔗 إتمام الدفع", url: payment.approvalUrl }]);
      await this.bot.sendMessage({ chatId, text: msg, replyMarkup: kb });
    } else {
      msg += "<i>سيتم تأكيد الاشتراك تلقائياً عند اكتمال الدفع.</i>";
      await this.bot.sendMessage({ chatId, text: msg });
    }
  }

  async handleStart(chatId: number, companyName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `📦 <b>مرحباً بك في بوت الشحن!</b>\n\nأهلاً في ${companyName} 👋\nإدارة الشحنات والمخازن.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleNewShipment(
    chatId: number,
    shipment: {
      id: string;
      origin: string;
      destination: string;
      items: string;
      pickupDate: string;
      status: string;
    },
  ) {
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
      ]
        .filter(Boolean)
        .join("\n"),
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

  async handleShippingReport(
    chatId: number,
    report: {
      total: number;
      inTransit: number;
      delivered: number;
      pending: number;
      avgTime: number;
    },
  ) {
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
