/**
 * وُصلة — Merchant Bot (بوت التاجر)
 * للمتاجر والمطاعم والبائعين الفرديين: إدارة الكتالوج، الطلبات، الفروع، العروض
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "../../../packages/infrastructure/telegram/index.js";

export class MerchantBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["📋 الطلبات", "📦 الكتالوج"],
      ["💰 المبيعات", "📊 التقارير"],
      ["👥 الفروع", "🎯 العروض"],
      ["⚙️ الإعدادات", "ℹ️ المساعدة"],
    ]);
  }

  async handleStart(chatId: number, merchantName: string) {
    await this.bot.sendMessage({
      chatId,
      text: `🏪 <b>أهلاً بك في وُصلة للتجار!</b>\n\nمرحباً ${merchantName} 👋\nمن هنا تدير متجرك/مطعمك بالكامل.`,
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleNewOrder(chatId: number, order: {
    id: string; customerName: string; items: string[]; total: number; note?: string
  }) {
    const lines = [
      "🆕 <b>طلب جديد!</b>",
      `👤 العميل: ${order.customerName}`,
      `📦 المنتجات:\n${order.items.map(i => `  • ${i}`).join("\n")}`,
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

  async handleSalesReport(chatId: number, report: {
    today: number; week: number; month: number; orders: number; avgOrder: number
  }) {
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
        [{ text: "🏪 متجر صغير — 249 ر.س/شهر", callbackData: "sub_merchant_basic" }],
        [{ text: "🍽️ مطعم — 399 ر.س/شهر", callbackData: "sub_merchant_premium" }],
        [{ text: "🏢 مؤسسة — 999 ر.س/شهر", callbackData: "sub_enterprise" }],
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