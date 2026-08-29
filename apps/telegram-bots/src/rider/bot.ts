/**
 * وُصلة — Rider Bot
 * بوت العميل لطلب المشاوير والتوصيل + الدفع الفوري
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram";
import { waitMessage } from "@waslah/infrastructure/telegram/waiting-messages.js";
import type { BotsFinancialAdapter } from "../shared/bots-financials.js";

export class RiderBot {
  private bot: TelegramBot;
  private apiUrl: string;
  private financials?: BotsFinancialAdapter;
  private setBroadcastOptIn?: (telegramId: number, optIn: boolean) => Promise<boolean>;

  constructor(token: string, apiUrl: string, financials?: BotsFinancialAdapter) {
    this.bot = new TelegramBot(token);
    this.apiUrl = apiUrl;
    this.financials = financials;
  }

  /** ربط دالة تفضيل البث (الانسحاب/الاستئناف) من حاوية البث. */
  attachBroadcastOptIn(fn: (telegramId: number, optIn: boolean) => Promise<boolean>) {
    this.setBroadcastOptIn = fn;
  }

  /** الوصول إلى عميل تيليجرام (للبث الجماعي من بوت العميل). */
  get telegram(): TelegramBot {
    return this.bot;
  }

  async handleUpdate(update: any): Promise<void> {
    const msg = update.message;
    const cb = update.callback_query;
    const chatId = msg?.chat?.id ?? cb?.message?.chat?.id;
    const telegramId = msg?.from?.id ?? cb?.from?.id;
    if (!chatId || !telegramId) return;

    // Handle callback queries
    if (cb) {
      const data = cb.data ?? "";
      await this.bot.answerCallbackQuery(cb.id);

      if (data === "new_ride") {
        await this.showRequestMenu(chatId);
      } else if (data.startsWith("service:")) {
        await this.choosePaymentMethod(chatId, data.slice(8));
      } else if (data.startsWith("pay_method:")) {
        await this.handlePaymentMethod(chatId, telegramId, data.slice(11));
      } else if (data.startsWith("confirm:")) {
        const [service, method, fare] = data.slice(8).split("|");
        await this.completeBooking(chatId, telegramId, service, method, Number(fare));
      } else if (data.startsWith("cancel:")) {
        const rideId = data.slice(7);
        await this.cancelRide(chatId, telegramId, rideId);
      } else if (data.startsWith("sos:")) {
        const rideId = data.slice(4);
        await this.triggerSOS(chatId, rideId);
      } else if (data === "wallet_topup") {
        await this.handleWalletTopUp(chatId, telegramId);
      } else if (data.startsWith("wallet_topup:")) {
        await this.handleWalletTopUpGateway(chatId, telegramId, data.slice(13));
      } else if (data === "notif_opt_out" || data === "notif_opt_in") {
        await this.handleNotifPref(chatId, telegramId, data === "notif_opt_in");
      }
      return;
    }

    // Handle text commands
    const text = msg.text ?? "";

    if (text === "/start") {
      await this.showWelcome(chatId, telegramId);
    } else if (text === "🚖 طلب مشوار") {
      await this.showRequestMenu(chatId);
    } else if (text === "📜 رحلاتي") {
      await this.showMyRides(chatId, telegramId);
    } else if (text === "🛟 الدعم الفني") {
      await this.showSupport(chatId);
    } else if (text === "📍 مشاركة موقعي") {
      await this.requestLocation(chatId);
    } else if (text === "ℹ️ كيف يعمل البوت" || text === "ℹ️ المساعدة") {
      await this.showHelp(chatId);
    } else if (text === "🔔 الإشعارات") {
      await this.showNotificationPrefs(chatId, telegramId);
    }
  }

  private async showWelcome(chatId: number, telegramId: number): Promise<void> {
    const kb = replyKeyboard([
      ["🚖 طلب مشوار"],
      ["📜 رحلاتي", "📍 مشاركة موقعي"],
      ["🔔 الإشعارات", "🛟 الدعم الفني"],
      ["ℹ️ كيف يعمل البوت"],
    ]);

    await this.bot.sendMessage({
      chatId,
      text: [
        "👋 أهلاً بك في <b>وُصلة</b> 🚀",
        "",
        "🚖 اطلب مشواراً أو توصيلاً في ثوانٍ.",
        "🚗 سائقون قريبون ومرخّصون يصلونك بسرعة.",
        "💳 ادفع نقداً أو ببطاقة أو STC Pay.",
        "🛟 دعم على مدار الساعة.",
        "",
        "📌 اضغط <b>طلب مشوار</b> لبدء أول رحلة، أو <b>كيف يعمل البوت</b> للتفاصيل.",
      ].join("\n"),
      replyMarkup: kb,
    });
  }

  private async showRequestMenu(chatId: number): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "🚗 مشوار", callbackData: "service:ride" }],
      [{ text: "📦 توصيل", callbackData: "service:delivery" }],
      [{ text: "🔙 رجوع", callbackData: "back_main" }],
    ]);

    await this.bot.sendMessage({
      chatId,
      text: "🚀 <b>ما نوع الخدمة؟</b>",
      replyMarkup: kb,
    });
  }

  // ============================================================
  // اختيار طريقة الدفع الفوري
  // ============================================================

  private async choosePaymentMethod(chatId: number, service: string): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "💵 نقداً", callbackData: `pay_method:${service}|cash` }],
      [{ text: "💰 من محفظتي", callbackData: `pay_method:${service}|wallet` }],
      [{ text: "💳 بطاقة (مدى)", callbackData: `pay_method:${service}|card` }],
      [{ text: "📱 STC Pay", callbackData: `pay_method:${service}|stcpay` }],
      [{ text: "🔙 رجوع", callbackData: "new_ride" }],
    ]);

    await this.bot.sendMessage({
      chatId,
      text: `💳 <b>طريقة الدفع</b>\n\nالخدمة: ${service === "ride" ? "🚗 مشوار" : "📦 توصيل"}\n\nاختر طريقة الدفع:`,
      replyMarkup: kb,
    });
  }

  private async handlePaymentMethod(chatId: number, telegramId: number, data: string): Promise<void> {
    const [service, method] = data.split("|");
    // في الإنتاج: تقدير الأجرة ثم إنشاء الرحلة هنا
    const estimatedFare = service === "ride" ? 25 : 18;

    // إذا اختار الدفع من المحفظة، أتحقق من الرصيد أولاً
    if (method === "wallet" && this.financials) {
      const bal = await this.financials.getBalance(String(telegramId), "rider");
      if (bal && bal.balance < estimatedFare) {
        const kb = inlineKeyboard([[{ text: "➕ شحن المحفظة", callbackData: "wallet_topup" }]]);
        await this.bot.sendMessage({
          chatId,
          text: `❌ <b>الرصيد غير كافٍ</b>\n\nأجرة الرحلة التقديرية: ${estimatedFare} ر.س\nرصيدك الحالي: ${bal.balance} ر.س\n\nيرجى شحن محفظتك أو اختيار طريقة دفع أخرى.`,
          replyMarkup: kb,
        });
        return;
      }
    }

    // تأكيد الطلب مع الدفع
    await this.confirmRide(chatId, telegramId, service, method, estimatedFare);
  }

  private async confirmRide(
    chatId: number,
    telegramId: number,
    service: string,
    method: string,
    fare: number,
  ): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "✅ تأكيد الطلب", callbackData: `confirm:${service}|${method}|${fare}` }],
      [{ text: "🔙 تغيير طريقة الدفع", callbackData: "service:ride" }],
    ]);

    await this.bot.sendMessage({
      chatId,
      text: `📋 <b>تأكيد الرحلة</b>\n\n${service === "ride" ? "🚗" : "📦"} ${service === "ride" ? "مشوار" : "توصيل"}\n💰 الأجرة التقديرية: <b>${fare} ر.س</b>\n💳 الدفع: <b>${this.methodLabel(method)}</b>\n\nإرسال موقعك والوجهة لتأكيد الطلب.`,
      replyMarkup: kb,
    });
  }

  /** عند تأكيد الطلب: الدفع الفوري */
  private async completeBooking(
    chatId: number,
    telegramId: number,
    service: string,
    method: string,
    fare: number,
  ): Promise<void> {
    if (!this.financials) {
      await this.bot.sendMessage({
        chatId,
        text: `✅ <b>تم إرسال طلبك!</b>\n\nبحثاً عن السائق الأقرب إليك...\n\n💵 الدفع: ${this.methodLabel(method)}\n💰 الأجرة: ${fare} ر.س`,
      });
      return;
    }

    const pay = await this.financials.payRide({
      riderId: String(telegramId),
      amount: fare,
      method: method as any,
      idempotencyKey: `ride_${telegramId}_${Date.now()}`,
    });

    if (!pay.ok) {
      await this.bot.sendMessage({
        chatId,
        text: `❌ <b>تعذر إتمام الدفع</b>\n\n${pay.error.message}\n\nيمكنك إعادة المحاولة أو اختيار الدفع النقدي.`,
        replyMarkup: inlineKeyboard([[{ text: "💵 الدفع نقداً", callbackData: "service:ride" }]]),
      });
      return;
    }

    let text = "🏁 <b>تم تأكيد طلبك!</b>\n\n";
    if (service === "ride") text += "🚗 مشوار\n";
    else text += "📦 توصيل\n";
    text += `💳 الدفع: ${this.methodLabel(method)}\n💰 المبلغ: ${fare} ر.س\n\n`;

    if (pay.value.approvalUrl) {
      const kb = inlineKeyboard([
        [{ text: "🔗 إتمام الدفع", url: pay.value.approvalUrl }],
        [{ text: "🏠 القائمة", callbackData: "back_main" }],
      ]);
      await this.bot.sendMessage({
        chatId,
        text: `${text}<i>أكمل الدفع عبر الرابط أدناه لتأكيد الرحلة.</i>`,
        replyMarkup: kb,
      });
      return;
    }

    text += waitMessage("searching_driver", chatId);
    await this.bot.sendChatAction(chatId, "typing");
    await this.bot.sendMessage({ chatId, text });
  }

  // ============================================================
  // المحفظة
  // ============================================================

  private async showWalletMenu(chatId: number, telegramId: number): Promise<void> {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💰 المحفظة غير متاحة حالياً." });
      return;
    }
    const bal = await this.financials.getBalance(String(telegramId), "rider");
    const kb = inlineKeyboard([
      [{ text: "➕ شحن المحفظة", callbackData: "wallet_topup" }],
      [{ text: "📜 كشف المعاملات", callbackData: "wallet_statement" }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: `💰 <b>محفظتي</b>\n\n💵 الرصيد: <b>${bal?.balance ?? 0} ر.س</b>\n⏳ معلق: ${bal?.pendingBalance ?? 0} ر.س`,
      replyMarkup: kb,
    });
  }

  private async handleWalletTopUp(chatId: number, telegramId: number): Promise<void> {
    const kb = inlineKeyboard([
      [{ text: "💳 مدى / بطاقة", callbackData: "wallet_topup:mada" }],
      [{ text: "📱 STC Pay", callbackData: "wallet_topup:stcpay" }],
      [{ text: "🌍 Stripe", callbackData: "wallet_topup:stripe" }],
    ]);
    await this.bot.sendMessage({
      chatId,
      text: "➕ <b>شحن المحفظة</b>\n\nاختر بوابة الدفع:",
      replyMarkup: kb,
    });
  }

  private async handleWalletTopUpGateway(chatId: number, telegramId: number, gateway: string): Promise<void> {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💰 المحفظة غير متاحة حالياً." });
      return;
    }
    const res = await this.financials.topUp({
      ownerId: String(telegramId),
      ownerType: "rider",
      amount: 100,
      gateway,
      idempotencyKey: `rider_topup_${telegramId}_${Date.now()}`,
    });
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ فشل الشحن: ${res.error.message}` });
      return;
    }
    await this.bot.sendMessage({
      chatId,
      text: `✅ تم شحن 100 ر.س إلى محفظتك عبر <b>${gateway}</b>.\n💰 رصيدك الآن: <b>${res.value.balance} ر.س</b>`,
    });
  }

  // ============================================================
  // أدوات مساعدة
  // ============================================================

  private methodLabel(method: string): string {
    switch (method) {
      case "cash":
        return "💵 نقداً";
      case "wallet":
        return "💰 محفظة";
      case "card":
        return "💳 بطاقة (مدى)";
      case "stcpay":
        return "📱 STC Pay";
      default:
        return method;
    }
  }

  private async showMyRides(chatId: number, telegramId: number): Promise<void> {
    // In production, fetch from API
    await this.bot.sendMessage({
      chatId,
      text: "📜 <b>رحلاتك السابقة</b>\n\n(سيتم عرض آخر 10 رحلات)",
    });
  }

  private async showSupport(chatId: number): Promise<void> {
    const kb = inlineKeyboard([[{ text: "💬 مراسلة الدعم", url: "https://t.me/waslah_support" }]]);

    await this.bot.sendMessage({
      chatId,
      text: "🛟 <b>الدعم الفني</b>\n\nللتواصل مع فريق الدعم:\n• أرسل استفسارك هنا\n• أو تواصل عبر البوت المخصص",
      replyMarkup: kb,
    });
  }

  private async requestLocation(chatId: number): Promise<void> {
    const kb = replyKeyboard([["📍 إرسال الموقع الحالي"]], true, true);

    await this.bot.sendMessage({
      chatId,
      text: "📍 أرسل موقعك الحالي للعثور على السائقين القريبين منك.",
      replyMarkup: kb,
    });
  }

  private async showHelp(chatId: number): Promise<void> {
    await this.bot.sendMessage({
      chatId,
      text: [
        "ℹ️ <b>كيف يعمل بوت العميل؟</b>",
        "",
        "1️⃣ اضغط <b>طلب مشوار</b> واختر الخدمة (مشوار/توصيل).",
        "2️⃣ اختر طريقة الدفع (نقداً، بطاقة، STC Pay).",
        "3️⃣ شارك موقعك والوجهة، وأكّد الطلب.",
        "4️⃣ نبحث عن أقرب سائق متاح ونرسل لك التفاصيل.",
        "5️⃣ بعد الرحلة، قيّم السائق لتحسين الخدمة.",
        "",
        "🆘 <b>طوارئ:</b> اضغط زر SOS أثناء الرحلة.",
        "📞 <b>الدعم:</b> راسل @waslah_support",
      ].join("\n"),
    });
  }

  /** تفضيلات الإشعارات (الانسحاب من البث الجماعي). */
  private async showNotificationPrefs(chatId: number, telegramId: number): Promise<void> {
    await this.bot.sendMessage({
      chatId,
      text: "🔔 <b>إعدادات الإشعارات</b>\n\nيمكنك إيقاف الإعلانات الجماعية من الإدارة دون التأثير على رحلاتك وتحديثاتها.",
      replyMarkup: inlineKeyboard([
        [{ text: "🔕 إيقاف الإعلانات الجماعية", callbackData: "notif_opt_out" }],
        [{ text: "🔔 استئناف الإعلانات الجماعية", callbackData: "notif_opt_in" }],
      ]),
    });
  }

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
          : "🔕 تم إيقاف الإعلانات الجماعية. ستظل تستلم تحديثات رحلاتك."
        : "⚠️ تعذّر تحديث التفضيل. حاول لاحقاً.",
    });
  }

  private async cancelRide(chatId: number, telegramId: number, rideId: string): Promise<void> {
    // In production, call API to cancel
    await this.bot.sendMessage({
      chatId,
      text: "❌ تم إلغاء الرحلة.",
    });
  }

  private async triggerSOS(chatId: number, rideId: string): Promise<void> {
    // In production, trigger emergency protocol
    await this.bot.sendMessage({
      chatId,
      text: `🚨 <b>تم إرسال تنبيه الطوارئ!</b>\nفريق الدعم في طريقه إليك.\n\nالرحلة: #${rideId.slice(0, 8)}`,
    });
  }
}
