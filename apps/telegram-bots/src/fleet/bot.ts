/**
 * وُصلة — Fleet Bot (بوت الأسطول)
 * لمديري الأساطيل الداخلية: تتبع السائقين، توزيع المهام، تحليلات الأداء، والمدفوعات
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram";
import type { BotsFinancialAdapter } from "../shared/bots-financials.js";

export class FleetBot {
  private bot: TelegramBot;
  private financials?: BotsFinancialAdapter;

  constructor(token: string, financials?: BotsFinancialAdapter) {
    this.bot = new TelegramBot(token);
    this.financials = financials;
  }

  getMainMenu() {
    return replyKeyboard([
      ["📍 التتبع الحي", "🚗 السائقون"],
      ["📋 المهام", "📊 الأداء"],
      ["📅 المناوبات", "💰 المالية"],
      ["💳 الاشتراك", "💰 محفظتي"],
      ["⚙️ الإدارة"],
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

      if (data === "fleet_wallet") {
        await this.showWallet(chatId, telegramId);
      } else if (data === "fleet_subscription") {
        await this.showSubscriptionPlans(chatId);
      } else if (data.startsWith("fleet_sub_plan:")) {
        await this.chooseSubscriptionPlan(chatId, telegramId, data.slice(15));
      } else if (data.startsWith("fleet_pay:")) {
        await this.payForSubscription(chatId, telegramId, data.slice(10));
      } else if (data === "fleet_topup") {
        await this.handleWalletTopUp(chatId, telegramId, "mada");
      } else if (data === "fleet_withdraw") {
        await this.bot.sendMessage({
          chatId,
          text: "🏦 <b>السحب من المحفظة</b>\n\nسيتم تحويل الأموال خلال 24-48 ساعة إلى حسابك البنكي.",
        });
      }
      return;
    }

    const text = msg.text ?? "";
    if (text === "/start" || text === "ℹ️ المساعدة") {
      await this.handleStart(chatId, "الأسطول");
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
        [{ text: "💳 باقات الاشتراك", callbackData: "fleet_subscription" }],
        [{ text: "💰 محفظة الأسطول", callbackData: "fleet_wallet" }],
        [{ text: "📊 تكاليف التشغيل", callbackData: "fleet_costs" }],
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
      text: `💰 <b>محفظة الأسطول</b>\n\n💵 الرصيد: <b>${bal?.balance ?? 0} ر.س</b>\n⏳ معلق: ${bal?.pendingBalance ?? 0} ر.س`,
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إيداع", callbackData: "fleet_topup" }],
        [{ text: "🏦 سحب", callbackData: "fleet_withdraw" }],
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
      amount: 500,
      gateway,
      idempotencyKey: `fleet_topup_${telegramId}_${Date.now()}`,
    });
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ فشل الإيداع: ${res.error.message}` });
      return;
    }
    await this.bot.sendMessage({
      chatId,
      text: `✅ تمت إضافة 500 ر.س إلى محفظة الأسطول عبر <b>${gateway}</b>.\n💰 رصيدك الآن: <b>${res.value.balance} ر.س</b>`,
    });
  }

  async showSubscriptionPlans(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💳 <b>باقات اشتراك الأسطول</b>\n\nاختر الباقة:",
      replyMarkup: inlineKeyboard([
        [{ text: "🚚 أسطول صغير — 999 ر.س/شهر", callbackData: "fleet_sub_plan:enterprise" }],
      ]),
    });
  }

  private async chooseSubscriptionPlan(chatId: number, telegramId: number, plan: string) {
    await this.bot.sendMessage({
      chatId,
      text: `💳 <b>اشتراك: ${plan}</b>\n\nاختر طريقة الدفع:`,
      replyMarkup: inlineKeyboard([
        [{ text: "💳 مدى / Mada", callbackData: `fleet_pay:${plan}|mada` }],
        [{ text: "📱 STC Pay", callbackData: `fleet_pay:${plan}|stcpay` }],
        [{ text: "🌍 Stripe", callbackData: `fleet_pay:${plan}|stripe` }],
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
      idempotencyKey: `fleet_sub_${telegramId}_${Date.now()}`,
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

  async handleStart(chatId: number, fleetName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `🚚 <b>أهلاً بك في بوت الأسطول!</b>\n\nمرحباً في أسطول ${fleetName} 👋\nإدارة وتتبع أسطولك بالكامل.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleDriverList(
    chatId: number,
    drivers: Array<{
      name: string;
      status: string;
      activeRide: boolean;
      rating: number;
    }>,
  ) {
    const lines = [
      "🚗 <b>قائمة السائقين</b>",
      "",
      ...drivers.map(
        (d) =>
          `• ${d.name} — ${d.status === "online" ? "🟢 متاح" : d.status === "busy" ? "🔴 مشغول" : "⚪ غير متصل"} ${d.activeRide ? "🚗" : ""} ⭐${d.rating.toFixed(1)}`,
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

  async handlePerformanceReport(
    chatId: number,
    report: {
      totalDrivers: number;
      activeNow: number;
      completedToday: number;
      avgRating: number;
      onTimeRate: number;
    },
  ) {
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
