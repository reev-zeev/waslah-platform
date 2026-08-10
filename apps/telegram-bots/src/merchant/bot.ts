/**
 * وُصلة — Merchant Bot (بوت التاجر)
 * للمتاجر والمطاعم والبائعين الفرديين: إدارة الكتالوج، الطلبات، الفروع، العروض، والدفع
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram";
import type { BotsFinancialAdapter } from "../shared/bots-financials.js";

export class MerchantBot {
  private bot: TelegramBot;
  private financials?: BotsFinancialAdapter;

  constructor(token: string, financials?: BotsFinancialAdapter) {
    this.bot = new TelegramBot(token);
    this.financials = financials;
  }

  getMainMenu() {
    return replyKeyboard([
      ["📋 الطلبات", "📦 الكتالوج"],
      ["💰 المبيعات", "📊 التقارير"],
      ["👥 الفروع", "🎯 العروض"],
      ["💳 الاشتراك", "💰 محفظتي"],
      ["⚙️ الإعدادات", "ℹ️ المساعدة"],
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

      if (data.startsWith("merchant_accept:")) return;
      if (data.startsWith("merchant_reject:")) return;
      if (data === "sub_renew" || data === "sub_payment") {
        await this.showSubscriptionPlans(chatId);
      } else if (data.startsWith("sub_plan:")) {
        await this.chooseSubscriptionPlan(chatId, telegramId, data.slice(9));
      } else if (data.startsWith("merchant_pay:")) {
        await this.payForSubscription(chatId, telegramId, data.slice(13));
      } else if (data === "merchant_wallet" || data === "wallet_balance") {
        await this.showWallet(chatId, telegramId);
      } else if (data === "merchant_topup") {
        await this.showTopUpMenu(chatId);
      } else if (data.startsWith("merchant_topup:")) {
        await this.handleWalletTopUp(chatId, telegramId, data.slice(16));
      } else if (data === "merchant_withdraw") {
        await this.bot.sendMessage({
          chatId,
          text: "🏦 <b>السحب من المحفظة</b>\n\nسيتم تحويل الأموال خلال 24-48 ساعة إلى حسابك البنكي.",
        });
      }
      return;
    }

    const text = msg.text ?? "";
    if (text === "/start" || text === "ℹ️ المساعدة") {
      await this.handleStart(chatId, "التاجر");
    } else if (text === "💳 الاشتراك") {
      await this.showMerchantMenu(chatId);
    } else if (text === "💰 محفظتي") {
      await this.showWallet(chatId, telegramId);
    }
  }

  private async showMerchantMenu(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💳 <b>الاشتراك والفواتير</b>\nاختر إجراءً:",
      replyMarkup: inlineKeyboard([
        [{ text: "📋 باقات الاشتراك", callbackData: "sub_payment" }],
        [{ text: "💰 محفظتي", callbackData: "wallet_balance" }],
        [{ text: "🧾 فاتورة حالية", callbackData: "sub_renew" }],
      ]),
    });
  }

  private async showWallet(chatId: number, telegramId: number) {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💰 المحفظة غير متاحة حالياً." });
      return;
    }
    const bal = await this.financials.getBalance(String(telegramId), "merchant");
    await this.bot.sendMessage({
      chatId,
      text: `💰 <b>محفظة التاجر</b>\n\n💵 الرصيد: <b>${bal?.balance ?? 0} ر.س</b>\n⏳ معلق: ${bal?.pendingBalance ?? 0} ر.س`,
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إيداع", callbackData: "merchant_topup" }],
        [{ text: "🏦 سحب", callbackData: "merchant_withdraw" }],
      ]),
    });
  }

  private async showTopUpMenu(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "➕ <b>إيداع في المحفظة</b>\n\nاختر بوابة الدفع:",
      replyMarkup: inlineKeyboard([
        [{ text: "💳 مدى / بطاقة", callbackData: "merchant_topup:mada" }],
        [{ text: "📱 STC Pay", callbackData: "merchant_topup:stcpay" }],
        [{ text: "🌍 Stripe", callbackData: "merchant_topup:stripe" }],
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
      ownerType: "merchant",
      amount: 500,
      gateway,
      idempotencyKey: `merch_topup_${telegramId}_${Date.now()}`,
    });
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ فشل الإيداع: ${res.error.message}` });
      return;
    }
    await this.bot.sendMessage({
      chatId,
      text: `✅ تمت إضافة 500 ر.س إلى محفظتك عبر <b>${gateway}</b>.\n💰 رصيدك الآن: <b>${res.value.balance} ر.س</b>`,
    });
  }

  async handleStart(chatId: number, merchantName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `🏪 <b>أهلاً بك في وُصلة للتجار!</b>\n\nمرحباً ${merchantName} 👋\nمن هنا تدير متجرك/مطعمك بالكامل.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleNewOrder(
    chatId: number,
    order: {
      id: string;
      customerName: string;
      items: string[];
      total: number;
      note?: string;
    },
  ) {
    const lines = [
      "🆕 <b>طلب جديد!</b>",
      `👤 العميل: ${order.customerName}`,
      `📦 المنتجات:\n${order.items.map((i) => `  • ${i}`).join("\n")}`,
      `💰 المجموع: ${order.total} ر.س`,
    ];
    if (order.note) lines.push(`📝 ملاحظة: ${order.note}`);

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [
          { text: "✅ قبول", callbackData: `merchant_accept:${order.id}` },
          { text: "❌ رفض", callbackData: `merchant_reject:${order.id}` },
        ],
      ]),
    });
  }

  async handleCatalogManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📦 <b>إدارة الكتالوج</b>\nاختر ما تريد فعله:",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة منتج", callbackData: "catalog_add" }],
        [{ text: "✏️ تعديل منتج", callbackData: "catalog_edit" }],
        [{ text: "📋 عرض المنتجات", callbackData: "catalog_list" }],
        [{ text: "🏷️ إضافة تصنيف", callbackData: "catalog_category" }],
        [{ text: "📥 استيراد (CSV/Excel)", callbackData: "catalog_import" }],
        [{ text: "🔙 العودة", callbackData: "merchant_back" }],
      ]),
    });
  }

  async handleBranchManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🏪 <b>إدارة الفروع</b>\nاختر الفرع:",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة فرع", callbackData: "branch_add" }],
        [{ text: "✏️ تعديل فرع", callbackData: "branch_edit" }],
        [{ text: "📋 قائمة الفروع", callbackData: "branch_list" }],
        [{ text: "📊 أداء الفروع", callbackData: "branch_performance" }],
        [{ text: "🔙 العودة", callbackData: "merchant_back" }],
      ]),
    });
  }

  async handleSalesReport(
    chatId: number,
    report: {
      today: number;
      week: number;
      month: number;
      orders: number;
      avgOrder: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "💰 <b>تقرير المبيعات</b>",
        "",
        `📅 اليوم: ${report.today} ر.س`,
        `📅 هذا الأسبوع: ${report.week} ر.س`,
        `📅 هذا الشهر: ${report.month} ر.س`,
        `📋 عدد الطلبات: ${report.orders}`,
        `📊 متوسط الطلب: ${report.avgOrder} ر.س`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📊 تقرير مفصل", callbackData: "report_detailed" }],
        [{ text: "📥 تصدير", callbackData: "report_export" }],
      ]),
    });
  }

  async handleOfferManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🎯 <b>إدارة العروض والخصومات</b>",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة عرض", callbackData: "offer_add" }],
        [{ text: "🏷️ كوبون خصم", callbackData: "offer_coupon" }],
        [{ text: "📋 العروض الحالية", callbackData: "offer_list" }],
        [{ text: "📊 أداء العروض", callbackData: "offer_performance" }],
        [{ text: "🔙 العودة", callbackData: "merchant_back" }],
      ]),
    });
  }

  async handleSettings(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "⚙️ <b>الإعدادات</b>",
      replyMarkup: inlineKeyboard([
        [{ text: "🕐 أوقات العمل", callbackData: "settings_hours" }],
        [{ text: "📍 تغطية التوصيل", callbackData: "settings_coverage" }],
        [{ text: "💳 طرق الدفع", callbackData: "settings_payment" }],
        [{ text: "🔔 الإشعارات", callbackData: "settings_notifications" }],
        [{ text: "👥 صلاحيات الموظفين", callbackData: "settings_staff" }],
        [{ text: "🔗 API Token", callbackData: "settings_api" }],
        [{ text: "🔙 العودة", callbackData: "merchant_back" }],
      ]),
    });
  }

  /** عرض باقات الاشتراك للتاجر */
  async showSubscriptionPlans(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💳 <b>باقات اشتراك التجار</b>\n\nاختر الباقة المناسبة:",
      replyMarkup: inlineKeyboard([
        [{ text: "🏪 متجر صغير — 249 ر.س/شهر", callbackData: "sub_plan:merchant_basic" }],
        [{ text: "🍽️ مطعم — 399 ر.س/شهر", callbackData: "sub_plan:merchant_premium" }],
        [{ text: "🏢 مؤسسة — 999 ر.س/شهر", callbackData: "sub_plan:enterprise" }],
      ]),
    });
  }

  /** بعد اختيار الباقة: عرض بوابات الدفع */
  private async chooseSubscriptionPlan(chatId: number, telegramId: number, plan: string) {
    await this.bot.sendMessage({
      chatId,
      text: `💳 <b>اشتراك: ${plan}</b>\n\nاختر طريقة الدفع:`,
      replyMarkup: inlineKeyboard([
        [{ text: "💳 مدى / Mada", callbackData: `merchant_pay:${plan}|mada` }],
        [{ text: "📱 STC Pay", callbackData: `merchant_pay:${plan}|stcpay` }],
        [{ text: "🌍 Stripe", callbackData: `merchant_pay:${plan}|stripe` }],
      ]),
    });
  }

  /** بدء الاشتراك مع البوابة المختارة */
  private async payForSubscription(chatId: number, telegramId: number, data: string) {
    if (!this.financials) {
      await this.bot.sendMessage({ chatId, text: "💳 الاشتراك غير متاح حالياً." });
      return;
    }
    const [plan, gateway] = data.split("|");
    const res = await this.financials.subscribe({
      subscriberId: String(telegramId),
      subscriberType: "merchant",
      plan: plan as any,
      gateway,
      idempotencyKey: `merch_sub_${telegramId}_${Date.now()}`,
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

  async handleSubscriptionInfo(chatId: number, plan: string, endDate: string) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "💳 <b>باقة الاشتراك</b>",
        `📋 الباقة: ${plan}`,
        `📅 تنتهي في: ${endDate}`,
        "",
        "اختر الباقة المناسبة لك:",
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🏪 متجر صغير — 249 ر.س/شهر", callbackData: "sub_plan:merchant_basic" }],
        [{ text: "🍽️ مطعم — 399 ر.س/شهر", callbackData: "sub_plan:merchant_premium" }],
        [{ text: "🏢 مؤسسة — 999 ر.س/شهر", callbackData: "sub_plan:enterprise" }],
        [{ text: "🔄 تجديد الاشتراك", callbackData: "sub_renew" }],
      ]),
    });
  }

  async handleProductAddForm(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "➕ <b>إضافة منتج جديد</b>\n\nأرسل بيانات المنتج بالتنسيق التالي:\n\n<code>الاسم\nالسعر\nالتصنيف (اختياري)\nالوصف (اختياري)</code>\n\nأو أرسل صورة المنتج مع الوصف في التعليق.",
    });
  }

  async handleStaffPermissions(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "👥 <b>إدارة صلاحيات الموظفين</b>\n\nيمكنك إضافة موظفين بصلاحيات مختلفة:\n• 📋 مدير — صلاحية كاملة\n• 📦 مشرف طلبات — إدارة الطلبات فقط\n• 🚚 مسؤول توصيل — إدارة التوصيل فقط\n• 📊 محاسب — التقارير المالية فقط",
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة موظف", callbackData: "staff_add" }],
        [{ text: "✏️ تعديل صلاحية", callbackData: "staff_edit" }],
        [{ text: "❌ حذف موظف", callbackData: "staff_remove" }],
        [{ text: "🔙 العودة", callbackData: "merchant_back" }],
      ]),
    });
  }
}
