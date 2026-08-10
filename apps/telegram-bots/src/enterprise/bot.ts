/**
 * وُصلة — Enterprise Bot (بوت المؤسسة/الشركة)
 * للشركات والسلاسل التجارية: إدارة فروع، موظفين، أسطول، تقارير، تكامل API، والمدفوعات
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram";
import type { BotsFinancialAdapter } from "../shared/bots-financials.js";

export class EnterpriseBot {
  private bot: TelegramBot;
  private financials?: BotsFinancialAdapter;

  constructor(token: string, financials?: BotsFinancialAdapter) {
    this.bot = new TelegramBot(token);
    this.financials = financials;
  }

  getMainMenu() {
    return replyKeyboard([
      ["📋 الطلبات", "🚚 الأسطول"],
      ["🏪 الفروع", "👥 الموظفين"],
      ["📊 التقارير", "💰 المالية"],
      ["💳 الاشتراك", "💰 محفظتي"],
      ["🔗 التكاملات", "⚙️ الإعدادات"],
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

      if (data === "ent_finance") {
        await this.showFinanceMenu(chatId);
      } else if (data === "ent_subscription") {
        await this.showSubscriptionPlans(chatId);
      } else if (data.startsWith("ent_sub_plan:")) {
        await this.chooseSubscriptionPlan(chatId, telegramId, data.slice(13));
      } else if (data.startsWith("ent_pay:")) {
        await this.payForSubscription(chatId, telegramId, data.slice(8));
      } else if (data === "ent_wallet") {
        await this.showWallet(chatId, telegramId);
      } else if (data === "ent_topup") {
        await this.showTopUpMenu(chatId);
      } else if (data.startsWith("ent_topup:")) {
        await this.handleWalletTopUp(chatId, telegramId, data.slice(10));
      } else if (data === "ent_withdraw") {
        await this.bot.sendMessage({
          chatId,
          text: "🏦 <b>السحب من المحفظة</b>\n\nسيتم تحويل الأموال خلال 24-48 ساعة إلى حسابك البنكي المؤسسي.",
        });
      }
      return;
    }

    const text = msg.text ?? "";
    if (text === "/start" || text === "ℹ️ المساعدة") {
      await this.handleStart(chatId, "المؤسسة");
    } else if (text === "💰 المالية") {
      await this.showFinanceMenu(chatId);
    } else if (text === "💳 الاشتراك") {
      await this.showSubscriptionPlans(chatId);
    } else if (text === "💰 محفظتي") {
      await this.showWallet(chatId, telegramId);
    }
  }

  // ============================================================
  // المالية
  // ============================================================

  private async showFinanceMenu(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💰 <b>الإدارة المالية</b>\n\nاختر إجراءً:",
      replyMarkup: inlineKeyboard([
        [{ text: "💳 باقات الاشتراك", callbackData: "ent_subscription" }],
        [{ text: "💰 محفظة المؤسسة", callbackData: "ent_wallet" }],
        [{ text: "🧾 الفواتير", callbackData: "ent_invoices" }],
        [{ text: "📊 تقارير مالية", callbackData: "ent_fin_reports" }],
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
      text: `💰 <b>محفظة المؤسسة</b>\n\n💵 الرصيد: <b>${bal?.balance ?? 0} ر.س</b>\n⏳ معلق: ${bal?.pendingBalance ?? 0} ر.س`,
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إيداع", callbackData: "ent_topup" }],
        [{ text: "🏦 سحب", callbackData: "ent_withdraw" }],
      ]),
    });
  }

  private async showTopUpMenu(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "➕ <b>إيداع في محفظة المؤسسة</b>\n\nاختر بوابة الدفع:",
      replyMarkup: inlineKeyboard([
        [{ text: "💳 مدى / بطاقة", callbackData: "ent_topup:mada" }],
        [{ text: "📱 STC Pay", callbackData: "ent_topup:stcpay" }],
        [{ text: "🌍 Stripe", callbackData: "ent_topup:stripe" }],
        [{ text: "💬 دفع داخل تيليجرام", callbackData: "ent_topup:telegram" }],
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
      idempotencyKey: `ent_topup_${telegramId}_${Date.now()}`,
    });
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ فشل الإيداع: ${res.error.message}` });
      return;
    }
    await this.bot.sendMessage({
      chatId,
      text: `✅ تمت إضافة 1,000 ر.س إلى محفظة المؤسسة عبر <b>${gateway}</b>.\n💰 رصيدك الآن: <b>${res.value.balance} ر.س</b>`,
    });
  }

  // ============================================================
  // الاشتراك
  // ============================================================

  async showSubscriptionPlans(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💳 <b>باقات المؤسسات</b>\n\nاختر الباقة:",
      replyMarkup: inlineKeyboard([[{ text: "🏢 مؤسسة — 999 ر.س/شهر", callbackData: "ent_sub_plan:enterprise" }]]),
    });
  }

  private async chooseSubscriptionPlan(chatId: number, telegramId: number, plan: string) {
    await this.bot.sendMessage({
      chatId,
      text: `💳 <b>اشتراك: ${plan}</b>\n\nاختر طريقة الدفع:`,
      replyMarkup: inlineKeyboard([
        [{ text: "💳 مدى / Mada", callbackData: `ent_pay:${plan}|mada` }],
        [{ text: "📱 STC Pay", callbackData: `ent_pay:${plan}|stcpay` }],
        [{ text: "🌍 Stripe", callbackData: `ent_pay:${plan}|stripe` }],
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
      idempotencyKey: `ent_sub_${telegramId}_${Date.now()}`,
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
      text: `🏢 <b>أهلاً بك في وُصلة للمؤسسات!</b>\n\nمرحباً في ${companyName} 👋\nمنصة إدارة لوجستية متكاملة لمؤسستك.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleBranchOverview(chatId: number, branches: Array<{ name: string; orders: number; active: boolean }>) {
    const lines = [
      "🏪 <b>نظرة عامة على الفروع</b>",
      "",
      ...branches.map((b) => `• ${b.name}: ${b.orders} طلب ${b.active ? "✅" : "❌"}`),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة فرع", callbackData: "ent_branch_add" }],
        [{ text: "📊 أداء الفروع", callbackData: "ent_branch_performance" }],
        [{ text: "📥 تصدير تقرير", callbackData: "ent_branch_export" }],
      ]),
    });
  }

  async handleFleetManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🚚 <b>إدارة الأسطول</b>\nالأسطول الخاص بمؤسستك:",
      replyMarkup: inlineKeyboard([
        [{ text: "🚗 السائقون", callbackData: "ent_fleet_drivers" }],
        [{ text: "📍 التتبع الحي", callbackData: "ent_fleet_live" }],
        [{ text: "📊 أداء الأسطول", callbackData: "ent_fleet_performance" }],
        [{ text: "➕ إضافة سائق", callbackData: "ent_fleet_add_driver" }],
        [{ text: "🔄 هجين (أسطول + سائقو المنصة)", callbackData: "ent_fleet_hybrid" }],
        [{ text: "📋 جدول المناوبات", callbackData: "ent_fleet_schedule" }],
        [{ text: "🔙 العودة", callbackData: "ent_back" }],
      ]),
    });
  }

  async handleHybridFleetConfig(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🔄 <b>الأسطول الهجين</b>\n\nيمكنك تشغيل مزيج من:\n• 🚛 سائقيك الخاصين (أسطول داخلي)\n• 🚗 سائقي المنصة (عند الحاجة)\n\nيوزع النظام الطلبات تلقائياً على السائق المتاح الأقرب — سواء كان من أسطولك أو من المنصة.",
      replyMarkup: inlineKeyboard([
        [{ text: "✅ تفعيل الوضع الهجين", callbackData: "ent_hybrid_enable" }],
        [{ text: "📊 إحصائيات الأسطول الهجين", callbackData: "ent_hybrid_stats" }],
        [{ text: "🔙 العودة", callbackData: "ent_fleet" }],
      ]),
    });
  }

  async handleStaffManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "👥 <b>إدارة الموظفين</b>\n\nالصلاحيات المتاحة:\n• 👑 مدير عام — صلاحية كاملة\n• 🏪 مدير فرع — إدارة فرع واحد\n• 🚗 مشرف أسطول — إدارة السائقين\n• 📊 محاسب — التقارير المالية\n• 📋 مندوب طلبات — إدارة الطلبات فقط",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة موظف", callbackData: "ent_staff_add" }],
        [{ text: "✏️ تعديل صلاحية", callbackData: "ent_staff_edit" }],
        [{ text: "📋 قائمة الموظفين", callbackData: "ent_staff_list" }],
        [{ text: "🔙 العودة", callbackData: "ent_back" }],
      ]),
    });
  }

  async handleIntegrations(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🔗 <b>التكاملات</b>\nاربط وُصلة مع أنظمتك الحالية:",
      replyMarkup: inlineKeyboard([
        [{ text: "📦 WMS (إدارة المخازن)", callbackData: "ent_integration_wms" }],
        [{ text: "🏪 POS (نقاط البيع)", callbackData: "ent_integration_pos" }],
        [{ text: "📊 ERP (تخطيط الموارد)", callbackData: "ent_integration_erp" }],
        [{ text: "👥 CRM (إدارة العملاء)", callbackData: "ent_integration_crm" }],
        [{ text: "🔑 API Token", callbackData: "ent_integration_api" }],
        [{ text: "📖 توثيق API", callbackData: "ent_integration_docs" }],
        [{ text: "🔙 العودة", callbackData: "ent_back" }],
      ]),
    });
  }

  async handleExecutiveReport(
    chatId: number,
    report: {
      totalOrders: number;
      completedOrders: number;
      revenue: number;
      activeDrivers: number;
      avgDeliveryTime: number;
      satisfactionRate: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>التقرير التنفيذي</b>",
        "",
        `📋 إجمالي الطلبات: ${report.totalOrders}`,
        `✅ المنجزة: ${report.completedOrders}`,
        `💰 الإيرادات: ${report.revenue} ر.س`,
        `🚗 السائقون النشطون: ${report.activeDrivers}`,
        `⏱ متوسط وقت التوصيل: ${report.avgDeliveryTime} دقيقة`,
        `⭐ معدل الرضا: ${report.satisfactionRate}%`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📥 تصدير PDF", callbackData: "ent_report_export" }],
        [{ text: "📅 تقارير سابقة", callbackData: "ent_report_history" }],
      ]),
    });
  }

  async handleSubscriptionTiers(chatId: number) {
    await this.showSubscriptionPlans(chatId);
  }

  async handleLiveTracking(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📍 <b>التتبع الحي للأسطول</b>\n\nيتم تحديث مواقع السائقين كل 5-10 ثوانٍ.\nيمكنك رؤية جميع سائقيك على الخريطة التفاعلية.",
      replyMarkup: inlineKeyboard([
        [{ text: "🗺️ فتح الخريطة", callbackData: "ent_live_map" }],
        [{ text: "📊 إحصائيات لحظية", callbackData: "ent_live_stats" }],
        [{ text: "🔔 تنبيهات", callbackData: "ent_live_alerts" }],
        [{ text: "🔙 العودة", callbackData: "ent_fleet" }],
      ]),
    });
  }

  async handleSLAConfig(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📋 <b>اتفاقية مستوى الخدمة (SLA)</b>\n\nتخصيص SLA حسب الباقة:\n• ⏱ زمن التوصيل المستهدف\n• 📊 نسبة الإنجاز المطلوبة\n• 🔄 وقت الاستجابة للدعم\n• 💰 تعويضات عند الإخفاق",
      replyMarkup: inlineKeyboard([
        [{ text: "⚙️ تخصيص SLA", callbackData: "ent_sla_customize" }],
        [{ text: "📊 أداء SLA", callbackData: "ent_sla_performance" }],
        [{ text: "🔙 العودة", callbackData: "ent_back" }],
      ]),
    });
  }
}
