/**
 * وُصلة — Driver Bot
 * بوت السائق لإدارة الرحلات والمحفظة والاشتراك
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram";
import type { BotsFinancialAdapter } from "../shared/bots-financials.js";

export class DriverBot {
  private bot: TelegramBot;
  private apiUrl: string;
  private financials?: BotsFinancialAdapter;

  constructor(token: string, apiUrl: string, financials?: BotsFinancialAdapter) {
    this.bot = new TelegramBot(token);
    this.apiUrl = apiUrl;
    this.financials = financials;
  }

  async handleUpdate(update: any): Promise<void> {
    const msg = update.message;
    const cb = update.callback_query;
    const chatId = msg?.chat?.id ?? cb?.message?.chat?.id;
    const telegramId = msg?.from?.id ?? cb?.from?.id;
    if (!chatId || !telegramId) return;

    if (cb) {
      const data = cb.data ?? "";
      await this.bot.answerCallbackQuery(cb.id);

      if (data.startsWith("accept:")) {
        await this.acceptRide(chatId, telegramId, data.slice(7));
      } else if (data.startsWith("decline:")) {
        await this.declineRide(chatId, data.slice(8));
      } else if (data === "toggle_availability") {
        await this.toggleAvailability(chatId, telegramId);
      } else if (data.startsWith("arrived:")) {
        await this.arrivedAtPickup(chatId, data.slice(8));
      } else if (data.startsWith("start:")) {
        await this.startRide(chatId, data.slice(6));
      } else if (data.startsWith("finish:")) {
        await this.finishRide(chatId, data.slice(7));
      } else if (data === "wallet_balance") {
        await this.showWalletBalance(chatId, telegramId);
      } else if (data === "wallet_topup_menu") {
        await this.showTopUpMenu(chatId);
      } else if (data === "wallet_withdraw") {
        await this.showWithdrawMenu(chatId);
      } else if (data.startsWith("topup_gateway:")) {
        await this.handleTopUp(chatId, telegramId, data.slice(14));
      } else if (data.startsWith("sub:")) {
        await this.handleSubscriptionChoose(chatId, telegramId, data.slice(4));
      } else if (data.startsWith("pay_gateway:")) {
        await this.handlePaymentGateway(chatId, telegramId, data.slice(12));
      }
      return;
    }

    const text = msg.text ?? "";

    if (text === "/start") {
      await this.showWelcome(chatId, telegramId);
    } else if (text === "🚗 تسجيل/تحديث بياناتي") {
      await this.startRegistration(chatId);
    } else if (text === "💳 الاشتراك") {
      await this.showSubscription(chatId);
    } else if (text === "📊 أرباحي") {
      await this.showEarnings(chatId, telegramId);
    } else if (text === "📍 تحديث موقعي") {
      await this.requestLocation(chatId);
    } else if (text === "💰 محفظتي") {
      await this.showWalletMenu(chatId);
    }
  }

  private async showWelcome(chatId: number, telegramId: number): Promise<void> {
    const kb = replyKeyboard([
      ["🚗 تسجيل/تحديث بياناتي"],
      ["💳 الاشتراك", "💰 محفظتي"],
      ["📊 أرباحي"],
      ["📍 تحديث موقعي"],
    ]);

    await this.bot.sendMessage({
      chatId,
      text: "🚗 <b>أهلاً بك في بوت سائق وُصلة</b>\n\n✅ اشتراك شهري ثابت — 0% عمولة\n🚀 استقبل المشاوير والتوصيل\n💰 احتفظ بـ 100% من أرباحك",
      replyMarkup: kb,
    });
  }

  private async startRegistration(chatId: number): Promise<void> {
    await this.bot.sendMessage({
      chatId,
      text: "📝 <b>تسجيل سائق جديد</b>\n\nيرجى إرسال البيانات التالية:\n\n1️⃣ الاسم الكامل\n2️⃣ رقم الجوال\n3️⃣ المدينة\n4️⃣ موديل السيارة ورقم اللوحة",
    });
  }

  // ============================================================
  // المحفظة
  // ============================================================

  private async showWalletMenu(chatId: number): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "💰 عرض الرصيد", callbackData: "wallet_balance" }],
      [{ text: "➕ إيداع", callbackData: "wallet_topup_menu" }],
      [{ text: "🏦 سحب", callbackData: "wallet_withdraw" }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: "💰 <b>محفظة السائق</b>\n\nاختر إجراءً:",
      replyMarkup: kb,
    });
  }

  private async showWalletBalance(chatId: number, telegramId: number): Promise<void> {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💰 المحفظة غير متاحة حالياً." });
      return;
    }
    const bal = await this.financials.getBalance(String(telegramId), "driver");
    if (!bal) {
      await this.bot.sendMessage({ chatId, text: "💰 رصيدك: 0 ر.س (لا توجد محفظة بعد)" });
      return;
    }
    await this.bot.sendMessage({
      chatId,
      text: `💰 <b>رصيد محفظتك</b>\n\n💵 الرصيد المتاح: <b>${bal.balance} ر.س</b>\n⏳ رصيد معلق (قيد التسوية): ${bal.pendingBalance} ر.س`,
    });
  }

  private async showTopUpMenu(chatId: number): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "💳 مدى / بطاقة", callbackData: "topup_gateway:mada" }],
      [{ text: "📱 STC Pay", callbackData: "topup_gateway:stcpay" }],
      [{ text: "🌍 Stripe", callbackData: "topup_gateway:stripe" }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: "➕ <b>إيداع في المحفظة</b>\n\nاختر بوابة الدفع. سنطلب المبلغ في الخطوة التالية.",
      replyMarkup: kb,
    });
  }

  private async handleTopUp(chatId: number, telegramId: number, gateway: string): Promise<void> {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💰 المحفظة غير متاحة حالياً." });
      return;
    }
    // مثال إيداع 100 ريال (في الإنتاج: يطلب المبلغ عبر محادثة)
    const res = await this.financials.topUp({
      ownerId: String(telegramId),
      ownerType: "driver",
      amount: 100,
      gateway,
      idempotencyKey: `topup_${telegramId}_${Date.now()}`,
    });
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ فشل الإيداع: ${res.error.message}` });
      return;
    }
    await this.bot.sendMessage({
      chatId,
      text: `✅ تمت إضافة 100 ر.س إلى محفظتك عبر <b>${gateway}</b>.\n\n💰 رصيدك الآن: <b>${res.value.balance} ر.س</b>`,
    });
  }

  private async showWithdrawMenu(chatId: number): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "🏦 إلى حساب بنكي", callbackData: "withdraw:bank" }],
      [{ text: "💳 إلى بطاقة", callbackData: "withdraw:card" }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: "🏦 <b>سحب من المحفظة</b>\n\nسيتم تحويل الأموال خلال 24-48 ساعة.\nأرسل المبلغ المراد سحبه (بعد اختيار الطريقة).",
      replyMarkup: kb,
    });
  }

  // ============================================================
  // الاشتراك مع الدفع
  // ============================================================

  private async showSubscription(chatId: number): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "💳 مشاوير فقط — 250 ريال/شهر", callbackData: "sub:rides" }],
      [{ text: "📦 توصيل فقط — 250 ريال/شهر", callbackData: "sub:delivery" }],
      [{ text: "🔄 مزدوج — 400 ريال/شهر", callbackData: "sub:combined" }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: "💰 <b>باقات الاشتراك</b>\n\n🚗 <b>مشاوير فقط:</b> 250 ريال/شهر\n📦 <b>توصيل فقط:</b> 250 ريال/شهر\n🔄 <b>مزدوج:</b> 400 ريال/شهر\n🎁 <b>أول شهر مجاني!</b>\n\n<i>اشتراك ثابت — لا عمولات على الطلبات</i>",
      replyMarkup: kb,
    });
  }

  private async handleSubscriptionChoose(chatId: number, telegramId: number, plan: string): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "💳 مدى / Mada", callbackData: `pay_gateway:${plan}|mada` }],
      [{ text: "📱 STC Pay", callbackData: `pay_gateway:${plan}|stcpay` }],
      [{ text: "🌍 Stripe", callbackData: `pay_gateway:${plan}|stripe` }],
      [{ text: "💬 الدفع داخل تيليجرام", callbackData: `pay_gateway:${plan}|telegram` }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: `💳 <b>اشتراك: ${plan}</b>\n\nاختر طريقة الدفع:`,
      replyMarkup: kb,
    });
  }

  private async handlePaymentGateway(chatId: number, telegramId: number, data: string): Promise<void> {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💳 الاشتراك غير متاح حالياً." });
      return;
    }
    const [plan, gateway] = data.split("|");
    const idem = `sub_${telegramId}_${Date.now()}`;

    const res = await this.financials.subscribe({
      subscriberId: String(telegramId),
      subscriberType: "driver",
      plan: plan as any,
      gateway,
      idempotencyKey: idem,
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

  private async showEarnings(chatId: number, telegramId: number): Promise<void> {
    await this.bot.sendMessage({
      chatId,
      text: "📊 <b>أرباحك</b>\n\n💰 إجمالي الأرباح: — ريال\n📦 عدد الرحلات: —\n⭐ التقييم: —\n📅 الاشتراك: —",
    });
  }

  private async requestLocation(chatId: number): Promise<void> {
    const kb = replyKeyboard([["📍 إرسال الموقع الحالي"]], true, true);
    await this.bot.sendMessage({
      chatId,
      text: "📍 أرسل موقعك الحالي ليتمكن النظام من العثور عليك للطلبات القريبة.",
      replyMarkup: kb,
    });
  }

  private async acceptRide(chatId: number, telegramId: number, rideId: string): Promise<void> {
    await this.bot.sendMessage({
      chatId,
      text: `✅ <b>تم قبول الرحلة!</b>\n\n📍 توجه إلى موقع الانطلاق.\n🆔 الرحلة: #${rideId.slice(0, 8)}`,
    });
  }

  private async declineRide(chatId: number, rideId: string): Promise<void> {
    await this.bot.sendMessage({ chatId, text: "❌ تم تخطي الطلب." });
  }

  private async toggleAvailability(chatId: number, telegramId: number): Promise<void> {
    await this.bot.sendMessage({ chatId, text: "🔄 تم تبديل حالة التوفر." });
  }

  private async arrivedAtPickup(chatId: number, rideId: string): Promise<void> {
    await this.bot.sendMessage({ chatId, text: "📍 تم تسجيل وصولك. أخبر العميل بوصولك." });
  }

  private async startRide(chatId: number, rideId: string): Promise<void> {
    await this.bot.sendMessage({ chatId, text: "▶️ تم بدء الرحلة. وجهتك: ..." });
  }

  private async finishRide(chatId: number, rideId: string): Promise<void> {
    await this.bot.sendMessage({ chatId, text: "🏁 <b>تم إنهاء الرحلة!</b>\n\nشكراً لك! في انتظار التقييم." });
  }
}
