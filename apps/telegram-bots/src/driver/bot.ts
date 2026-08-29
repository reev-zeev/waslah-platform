/**
 * وُصلة — Driver Bot
 * بوت السائق لإدارة الرحلات والمحفظة والاشتراك
 */

import { getPlanPrice } from "@waslah/domain/subscription/index.js";
import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram";
import { waitMessage } from "@waslah/infrastructure/telegram/waiting-messages.js";
import type { BotsFinancialAdapter } from "../shared/bots-financials.js";

export class DriverBot {
  private bot: TelegramBot;
  private apiUrl: string;
  private financials?: BotsFinancialAdapter;
  private setBroadcastOptIn?: (telegramId: number, optIn: boolean) => Promise<boolean>;

  constructor(token: string, apiUrl: string, financials?: BotsFinancialAdapter) {
    this.bot = new TelegramBot(token);
    this.apiUrl = apiUrl;
    this.financials = financials;
  }

  /** ربط دالة تفضيل البث (من حاوية البث). */
  attachBroadcastOptIn(fn: (telegramId: number, optIn: boolean) => Promise<boolean>) {
    this.setBroadcastOptIn = fn;
  }

  /** الوصول إلى عميل تيليجرام (للبث الجماعي من بوت السائق). */
  get telegram(): TelegramBot {
    return this.bot;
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
        if (data === "sub:trial") {
          await this.activateTrial(chatId, telegramId);
        } else {
          await this.handleSubscriptionChoose(chatId, telegramId, data.slice(4));
        }
      } else if (data.startsWith("pay_gateway:")) {
        await this.handlePaymentGateway(chatId, telegramId, data.slice(12));
      } else if (data === "notif_opt_out" || data === "notif_opt_in") {
        await this.handleNotifPref(chatId, telegramId, data === "notif_opt_in");
      }
      return;
    }

    const text = msg.text ?? "";

    if (text === "/start") {
      await this.showWelcome(chatId, telegramId);
    } else if (text === "🚗 تسجيل/تحديث بياناتي") {
      await this.startRegistration(chatId);
    } else if (text === "💳 الاشتراك") {
      await this.showSubscription(chatId, telegramId);
    } else if (text === "📊 أرباحي") {
      await this.showEarnings(chatId, telegramId);
    } else if (text === "📍 توفّر وموقعي") {
      await this.requestLocation(chatId);
    } else if (text === "ℹ️ كيف يعمل البوت" || text === "❓ مساعدة") {
      await this.showHelp(chatId);
    } else if (text === "🎁 تفعيل التجربة المجانية") {
      await this.activateTrial(chatId, telegramId);
    } else if (text === "🔔 الإشعارات") {
      await this.showNotificationPrefs(chatId, telegramId);
    }
  }

  private async showWelcome(chatId: number, telegramId: number): Promise<void> {
    const kb = replyKeyboard([
      ["🚗 تسجيل/تحديث بياناتي"],
      ["💳 الاشتراك", "📊 أرباحي"],
      ["📍 توفّر وموقعي", "🔔 الإشعارات"],
      ["ℹ️ كيف يعمل البوت", "❓ مساعدة"],
    ]);

    // حالة الاشتراك/التجربة (إن وُجدت)
    let statusLine = "🎁 جاهز لتفعيل <b>شهر تجربة مجاني</b> عند التسجيل.";
    if (this.financials) {
      try {
        const sub = await this.financials.getActiveSubscription(String(telegramId), "driver");
        if (sub) {
          const days = Math.max(0, Math.ceil((sub.endsAt.getTime() - Date.now()) / 86_400_000));
          const planLabel = sub.plan === "trial" ? "تجربة مجانية" : "اشتراك فعّال";
          statusLine =
            days > 0
              ? `🟢 <b>${planLabel}</b> — متبقّي ${days} يوماً (حتى ${sub.endsAt.toISOString().slice(0, 10)})`
              : `🔴 انتهت صلاحية ${planLabel}. فعّل اشتراكك لاستقبال الطلبات.`;
        }
      } catch {
        // لا تقطع الترحيب
      }
    }

    await this.bot.sendMessage({
      chatId,
      text: [
        "🚗 <b>أهلاً بك في بوت سائق وُصلة</b>",
        "",
        "✅ اشتراك شهري ثابت — <b>0% عمولة</b>",
        "🚀 استقبل المشاوير والتوصيلات القريبة",
        "💰 احتفظ بـ <b>100% من أرباحك</b>",
        "",
        statusLine,
        "",
        "👋 ابدأ بـ <b>تسجيل بياناتك</b>، ثم فعّل <b>التجربة المجانية</b> من قائمة الاشتراك.",
      ].join("\n"),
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

  private async showSubscription(chatId: number, telegramId: number): Promise<void> {
    const rides = getPlanPrice("rides");
    const delivery = getPlanPrice("delivery");
    const combined = getPlanPrice("combined");
    let trialMonths = 1;
    if (this.financials) {
      try {
        trialMonths = await this.financials.getTrialMonths();
      } catch {
        /* افتراضي */
      }
    }
    const kb = inlineKeyboard([
      [{ text: `🚗 مشاوير فقط — ${rides} ر.س/شهر`, callbackData: "sub:rides" }],
      [{ text: `📦 توصيل فقط — ${delivery} ر.س/شهر`, callbackData: "sub:delivery" }],
      [{ text: `🔄 مزدوج — ${combined} ر.س/شهر`, callbackData: "sub:combined" }],
      [{ text: `🎁 تفعيل التجربة المجانية (${trialMonths} شهر)`, callbackData: "sub:trial" }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: [
        "💰 <b>باقات الاشتراك</b>",
        "",
        `🚗 <b>مشاوير فقط:</b> ${rides} ر.س/شهر`,
        `📦 <b>توصيل فقط:</b> ${delivery} ر.س/شهر`,
        `🔄 <b>مزدوج:</b> ${combined} ر.س/شهر`,
        `🎁 <b>تجربة مجانية:</b> ${trialMonths} شهر كامل`,
        "",
        "<i>اشتراك ثابت — لا عمولات على الطلبات. الأسعار قابلة للتعديل من لوحة الإدارة.</i>",
      ].join("\n"),
      replyMarkup: kb,
    });
  }

  /** تفعيل التجربة المجانية (شهر) — ذرّي: لا يكرّر إن وُجد نشط. */
  private async activateTrial(chatId: number, telegramId: number): Promise<void> {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "🎁 خدمة الاشتراك غير متاحة حالياً." });
      return;
    }
    await this.bot.sendChatAction(chatId, "typing");
    let trialMonths = 1;
    try {
      trialMonths = await this.financials.getTrialMonths();
    } catch {
      /* افتراضي */
    }
    const res = await this.financials.startTrial({
      subscriberId: String(telegramId),
      subscriberType: "driver",
      trialMonths,
      trialService: "ride",
    });
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ تعذّر تفعيل التجربة: ${res.error.message}` });
      return;
    }
    const v = res.value;
    const days = Math.max(0, Math.ceil((v.trialEndsAt.getTime() - Date.now()) / 86_400_000));
    await this.bot.sendMessage({
      chatId,
      text: v.alreadyActive
        ? `ℹ️ لديك اشتراك نشط بالفعل حتى ${v.trialEndsAt.toISOString().slice(0, 10)}.`
        : `🎉 <b>تم تفعيل تجربتك المجانية!</b>\n\n🎁 المدة: ${trialMonths} شهر\n📅 تنتهي في: ${v.trialEndsAt.toISOString().slice(0, 10)} (${days} يوماً)\n\nالآن يمكنك استقبال الطلبات. أرسل موقعك وتحقّق من توفّرك.`,
    });
  }

  /** تفضيلات الإشعارات (الانسحاب من البث الجماعي). */
  private async showNotificationPrefs(chatId: number, telegramId: number): Promise<void> {
    await this.bot.sendMessage({
      chatId,
      text: "🔔 <b>إعدادات الإشعارات</b>\n\nيمكنك تحديد ما تريد استلامه. الإعلانات الجماعية من الإدارة يمكن إيقافها دون التأثير على طلباتك.",
      replyMarkup: inlineKeyboard([
        [{ text: "🔕 إيقاف الإعلانات الجماعية", callbackData: "notif_opt_out" }],
        [{ text: "🔔 استئناف الإعلانات الجماعية", callbackData: "notif_opt_in" }],
      ]),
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

  /** معالجة تفضيل الإشعارات (الانسحاب/الاستئناف). */
  private async handleNotifPref(chatId: number, telegramId: number, optIn: boolean): Promise<void> {
    if (!this.setBroadcastOptIn) {
      await this.bot.sendMessage({ chatId, text: "🔔 تفضيلات الإشعارات غير متاحة حالياً." });
      return;
    }
    const ok = await this.setBroadcastOptIn(telegramId, optIn);
    await this.bot.sendMessage({
      chatId,
      text: ok
        ? optIn
          ? "🔔 تم استئناف استلام الإعلانات الجماعية."
          : "🔕 تم إيقاف الإعلانات الجماعية. ستظل تستلم طلباتك والإشعارات الهامة."
        : "⚠️ تعذّر تحديث التفضيل. حاول لاحقاً.",
    });
  }

  /** شرح كيف يعمل البوت وما المتوقع من السائق. */
  private async showHelp(chatId: number): Promise<void> {
    await this.bot.sendMessage({
      chatId,
      text: [
        "ℹ️ <b>كيف يعمل بوت السائق؟</b>",
        "",
        "1️⃣ <b>سجّل بياناتك</b> (الاسم، الجوال، المدينة، السيارة).",
        "2️⃣ <b>فعّل التجربة المجانية</b> — شهر كامل مجاناً، تستقبل فيه الطلبات.",
        "3️⃣ <b>أرسل موقعك</b> وفعّل توفّرك ليصلُك السائقون القريبون.",
        "4️⃣ عند انتهاء التجربة، <b>اشترك</b> (مشاوير/توصيل/مزدوج) لاستقبال الطلبات.",
        "",
        "📌 <b>ما المتوقع منك:</b>",
        "• تحديث موقعك باستمرار أثناء التوفّر.",
        "• الردّ السريع على عروض الطلبات.",
        "• الالتزام بآداب الخدمة وتقييمات العملاء.",
        "",
        "🚫 من لم يفعّل اشتراكاً بعد التجربة، يتوقف استقبال الطلبات تلقائياً (بدون عمولة دائمة).",
      ].join("\n"),
    });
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
      text: `✅ <b>تم قبول الرحلة!</b>\n\n${waitMessage("driver_en_route", chatId)}\n🆔 الرحلة: #${rideId.slice(0, 8)}`,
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
