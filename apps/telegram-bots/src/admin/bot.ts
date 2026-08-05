/**
 * وُصلة — Admin Bot (بوت الإدارة العليا)
 * للمدراء التنفيذيين: مؤشرات أداء، تقارير مالية، قرارات استراتيجية
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "../../../packages/infrastructure/telegram/index.js";

export class AdminBot {
  private bot: TelegramBot;
  private adminIds: number[];

  constructor(token: string, adminIds: number[]) {
    this.bot = new TelegramBot(token);
    this.adminIds = adminIds;
  }

  getMainMenu() {
    return replyKeyboard([
      ["📊 المؤشرات", "💰 المالية"],
      ["🚗 السائقون", "👥 العملاء"],
      ["🏪 المتاجر", "📋 الطلبات"],
      ["⚙️ إدارة النظام", "📈 التقارير"],
    ]);
  }

  async handleStart(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "👑 <b>مرحباً بك في لوحة الإدارة العليا</b>\n\nمرحباً بالمدير 👋\nمن هنا تدير المنصة بالكامل.",
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleDashboard(chatId: number, data: {
    totalUsers: number; totalDrivers: number; totalRides: number; revenue: number;
    activeDrivers: number; pendingKyc: number; openTickets: number; satisfaction: number
  }) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "📊 <b>المؤشرات الرئيسية (KPIs)</b>",
        "",
        `👥 إجمالي المستخدمين: ${data.totalUsers}`,
        `🚗 السائقون: ${data.totalDrivers} (🟢 ${data.activeDrivers} نشط)`,
        `📋 إجمالي الرحلات: ${data.totalRides}`,
        `💰 الإيرادات: ${data.revenue} ر.س`,
        `📝 KYC قيد المراجعة: ${data.pendingKyc}`,
        `🎫 تذاكر مفتوحة: ${data.openTickets}`,
        `⭐ رضا العملاء: ${data.satisfaction}%`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📊 تقرير تفصيلي", callbackData: "admin_detailed_report" }],
        [{ text: "📥 تصدير", callbackData: "admin_export" }],
        [{ text: "🔄 تحديث", callbackData: "admin_refresh" }],
      ]),
    });
  }

  async handleSubscriptionManagement(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "💳 <b>إدارة الاشتراكات والباقات</b>\n\nيمكنك تعديل أسعار الباقات دون تعديل الكود:",
      replyMarkup: inlineKeyboard([
        [{ text: "💰 تعديل أسعار الباقات", callbackData: "admin_sub_prices" }],
        [{ text: "📊 تقارير الاشتراكات", callbackData: "admin_sub_reports" }],
        [{ text: "🎁 إدارة الفترات التجريبية", callbackData: "admin_sub_trials" }],
        [{ text: "🏷️ كوبونات الخصم", callbackData: "admin_sub_coupons" }],
        [{ text: "📋 المشتركون النشطون", callbackData: "admin_sub_active" }],
        [{ text: "⚠️ منتهكون شيك", callbackData: "admin_sub_expiring" }],
        [{ text: "🔙 العودة", callbackData: "admin_back" }],
      ]),
    });
  }

  async handleSystemConfig(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "⚙️ <b>إعدادات النظام</b>\n\nإعدادات قابلة للتعديل دون كود:",
      replyMarkup: inlineKeyboard([
        [{ text: "🏙️ إدارة المدن", callbackData: "admin_config_cities" }],
        [{ text: "💰 التسعير الديناميكي", callbackData: "admin_config_pricing" }],
        [{ text: "📋 حدود التوزيع", callbackData: "admin_config_dispatch" }],
        [{ text: "🔔 الإشعارات العامة", callbackData: "admin_config_notifications" }],
        [{ text: "🔒 إعدادات الأمان", callbackData: "admin_config_security" }],
        [{ text: "🤖 إعدادات الذكاء الاصطناعي", callbackData: "admin_config_ai" }],
        [{ text: "🔙 العودة", callbackData: "admin_back" }],
      ]),
    });
  }

  async handleKycReview(chatId: number, pendingDrivers: number) {
    await this.bot.sendMessage({
      chatId,
      text: `📝 <b>مراجعة KYC</b>\n\n${pendingDrivers} سائقاً بانتظار المراجعة.\nاختر الإجراء:`,
      replyMarkup: inlineKeyboard([
        [{ text: "✅ الموافقة على الكل", callbackData: "admin_kyc_approve_all" }],
        [{ text: "📋 مراجعة واحد تلو الآخر", callbackData: "admin_kyc_review" }],
        [{ text: "🔙 العودة", callbackData: "admin_back" }],
      ]),
    });
  }

  async handleBroadcastMessage(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📢 <b>إرسال رسالة جماعية</b>\n\nاختر الفئة المستهدفة:",
      replyMarkup: inlineKeyboard([
        [{ text: "👥 جميع المستخدمين", callbackData: "admin_broadcast_all" }],
        [{ text: "🚗 جميع السائقين", callbackData: "admin_broadcast_drivers" }],
        [{ text: "🏪 جميع التجار", callbackData: "admin_broadcast_merchants" }],
        [{ text: "🏢 المؤسسات", callbackData: "admin_broadcast_enterprises" }],
        [{ text: "📍 حسب المدينة", callbackData: "admin_broadcast_city" }],
        [{ text: "🔙 العودة", callbackData: "admin_back" }],
      ]),
    });
  }

  async handleDriverVerification(chatId: number, driver: {
    id: string; name: string; phone: string; carModel: string; carPlate: string
  }) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "🚗 <b>طلب توثيق سائق</b>",
        `👤 الاسم: ${driver.name}`,
        `📱 الجوال: ${driver.phone}`,
        `🚘 السيارة: ${driver.carModel}`,
        `🔢 اللوحة: ${driver.carPlate}`,
        "",
        "يرجى مراجعة المستندات المرفقة:",
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "✅ اعتماد", callbackData: `admin_verify_approve:${driver.id}` }],
        [{ text: "❌ رفض", callbackData: `admin_verify_reject:${driver.id}` }],
        [{ text: "📄 عرض المستندات", callbackData: `admin_verify_docs:${driver.id}` }],
      ]),
    });
  }
}