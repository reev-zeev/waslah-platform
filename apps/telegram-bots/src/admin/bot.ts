/**
 * وُصلة — Admin Bot (بوت الإدارة العليا)
 * للمدراء التنفيذيين: مؤشرات أداء، تقارير مالية، قرارات استراتيجية
 */

import type { BroadcastAudience, BroadcastService } from "@waslah/application/broadcast/index.js";
import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram/index.js";

interface BroadcastSession {
  stage: "audience" | "scope" | "city_choice" | "awaiting_text" | "confirm";
  audience?: BroadcastAudience;
  city?: string | null;
  message?: string;
}

export interface AdminBroadcastDeps {
  drivers: BroadcastService;
  riders: BroadcastService;
  /** جلب قائمة المدن (اختياري — إن غاب يُعرض خيار المدينة لكل المدن فقط). */
  listCities?: () => Promise<Array<{ city: string; usersCount: number }>>;
}

export class AdminBot {
  private bot: TelegramBot;
  private adminIds: number[];
  private broadcast?: AdminBroadcastDeps;
  private sessions = new Map<number, BroadcastSession>();

  constructor(token: string, adminIds: number[], broadcast?: AdminBroadcastDeps) {
    this.bot = new TelegramBot(token);
    this.adminIds = adminIds;
    this.broadcast = broadcast;
  }

  getMainMenu() {
    return replyKeyboard([
      ["📊 المؤشرات", "💰 المالية"],
      ["🚗 السائقون", "👥 العملاء"],
      ["🏪 المتاجر", "📋 الطلبات"],
      ["⚙️ إدارة النظام", "📈 التقارير"],
      ["📢 إرسال إعلان"],
    ]);
  }

  async handleStart(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "👑 <b>مرحباً بك في لوحة الإدارة العليا</b>\n\nمرحباً بالمدير 👋\nمن هنا تدير المنصة بالكامل.\n\n📢 <b>إرسال إعلان:</b> بثّ رسالة جماعية للسائقين أو العملاء، لمدينة محددة أو لكل المدن.",
      replyMarkup: this.getMainMenu(),
    });
  }

  /** عرض تقرير المدفوعات (إجمالي / ناجحة / معلقة / فاشلة + حسب البوابة) */
  async handlePaymentsReport(
    chatId: number,
    data: {
      summary: {
        total: number;
        succeeded: number;
        pending: number;
        failed: number;
        refunded: number;
        amountSucceeded: number;
        amountPending: number;
        byGateway: Array<{ gateway: string; count: number; amount: number }>;
      };
      recent: Array<{
        id: string;
        payerType: string;
        purpose: string;
        amount: number;
        currency: string;
        gateway: string;
        status: string;
        createdAt: Date;
      }>;
    },
  ) {
    const gatewayLines = data.summary.byGateway.length
      ? data.summary.byGateway.map((g) => `• ${g.gateway}: ${g.count} عملية — ${g.amount.toFixed(2)} ر.س`)
      : "• لا توجد مدفوعات بعد";
    const recentLines = data.recent.length
      ? data.recent
          .slice(0, 5)
          .map((p) => `• ${p.purpose} | ${p.payerType} | ${p.amount} ر.س | ${p.gateway} | ${p.status}`)
      : "• لا مدفوعات حديثة";

    await this.bot.sendMessage({
      chatId,
      text: [
        "💰 <b>تقرير المدفوعات</b>",
        "",
        `📦 إجمالي العمليات: ${data.summary.total}`,
        `✅ ناجحة: ${data.summary.succeeded} (${data.summary.amountSucceeded.toFixed(2)} ر.س)`,
        `⏳ معلقة: ${data.summary.pending} (${data.summary.amountPending.toFixed(2)} ر.س)`,
        `❌ فاشلة: ${data.summary.failed}`,
        `↩️ مستردة: ${data.summary.refunded}`,
        "",
        "🏦 <b>حسب البوابة:</b>",
        ...gatewayLines,
        "",
        "🕒 <b>أحدث المدفوعات:</b>",
        ...recentLines,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📥 تصدير تقرير", callbackData: "admin_export_payments" }],
        [{ text: "🔄 تحديث", callbackData: "admin_refresh_payments" }],
        [{ text: "🔙 العودة", callbackData: "admin_back" }],
      ]),
    });
  }

  /** عرض تقرير الاشتراكات (نشط / تجريبي / إيرادات متكررة / حسب الباقة) */
  async handleSubscriptionsReport(
    chatId: number,
    data: {
      active: number;
      trial: number;
      pending: number;
      expired: number;
      cancelled: number;
      mrr: number;
      byPlan: Array<{ plan: string; count: number; amount: number }>;
      recentActive: Array<{
        id: string;
        ownerType: string;
        plan: string;
        priceSar: number;
        billingCycle: string;
        endsAt: Date;
      }>;
    },
  ) {
    const planLines = data.byPlan.length
      ? data.byPlan.map((p) => `• ${p.plan}: ${p.count} اشتراك — ${p.amount.toFixed(2)} ر.س`)
      : "• لا اشتراكات نشطة";
    const activeLines = data.recentActive.length
      ? data.recentActive
          .slice(0, 5)
          .map(
            (s) =>
              `• ${s.ownerType} | ${s.plan} | ${s.priceSar} ر.س/${s.billingCycle} | حتى ${s.endsAt.toISOString().slice(0, 10)}`,
          )
      : "• لا مشتركين نشطين";

    await this.bot.sendMessage({
      chatId,
      text: [
        "💳 <b>تقرير الاشتراكات</b>",
        "",
        `🟢 نشط: ${data.active}`,
        `🧪 تجريبي: ${data.trial}`,
        `⏳ بانتظار الدفع: ${data.pending}`,
        `📅 منتهي: ${data.expired}`,
        `🚫 ملغي: ${data.cancelled}`,
        `💰 الإيرادات المتكررة (MRR): ${data.mrr.toFixed(2)} ر.س/شهر`,
        "",
        "📦 <b>حسب الباقة:</b>",
        ...planLines,
        "",
        "👥 <b>أحدث المشتركين النشطين:</b>",
        ...activeLines,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "📊 تفصيل الباقات", callbackData: "admin_sub_report_detail" }],
        [{ text: "📥 تصدير", callbackData: "admin_export_subs" }],
        [{ text: "🔄 تحديث", callbackData: "admin_refresh_subs" }],
        [{ text: "🔙 العودة", callbackData: "admin_back" }],
      ]),
    });
  }

  async handleDashboard(
    chatId: number,
    data: {
      totalUsers: number;
      totalDrivers: number;
      totalRides: number;
      revenue: number;
      activeDrivers: number;
      pendingKyc: number;
      openTickets: number;
      satisfaction: number;
    },
  ) {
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

  // ============================================================
  // البث الجماعي (Broadcast) — محادثة مراحل
  // ============================================================

  /** هل المحادثة في مرحلة انتظار نصّ الرسالة؟ (يستخدمه موجّه الإدارة) */
  isAwaitingBroadcastText(chatId: number): boolean {
    return this.sessions.get(chatId)?.stage === "awaiting_text";
  }

  /** بدء مسار البث: اختيار الفئة. */
  async handleBroadcastMenu(chatId: number) {
    if (!this.broadcast) {
      await this.bot.sendMessage({
        chatId,
        text: "📢 البث الجماعي غير مُهيّأ حالياً. تأكّد من ربط خدمة البث.",
      });
      return;
    }
    this.sessions.set(chatId, { stage: "audience" });
    await this.bot.sendMessage({
      chatId,
      text: "📢 <b>إرسال إعلان جماعي</b>\n\nاختر الفئة المستهدفة:",
      replyMarkup: inlineKeyboard([
        [{ text: "🚗 السائقون", callbackData: "bc_aud:drivers" }],
        [{ text: "👥 العملاء", callbackData: "bc_aud:riders" }],
        [{ text: "❌ إلغاء", callbackData: "bc_cancel" }],
      ]),
    });
  }

  /** توجيه ضغطات أزرار البث (bc_*). يعيد true إن جرت المعالجة. */
  async handleBroadcastCallback(chatId: number, data: string, actorId?: number): Promise<boolean> {
    if (!data.startsWith("bc_")) return false;
    if (!this.broadcast) return true; // لا شيء للمعالجة

    if (data === "bc_cancel") {
      this.sessions.delete(chatId);
      await this.bot.sendMessage({ chatId, text: "❌ تم إلغاء الإعلان." });
      return true;
    }

    if (data.startsWith("bc_aud:")) {
      const audience = data.slice(7) as BroadcastAudience;
      this.sessions.set(chatId, { stage: "scope", audience });
      await this.bot.sendMessage({
        chatId,
        text: `📍 <b>نطاق الإرسال</b>\n\nالفئة: ${audience === "drivers" ? "🚗 السائقون" : "👥 العملاء"}\n\nاختر النطاق:`,
        replyMarkup: inlineKeyboard([
          [{ text: "🌍 كل المدن", callbackData: "bc_scope:all" }],
          [{ text: "📍 مدينة محددة", callbackData: "bc_scope:city" }],
          [{ text: "🔙 رجوع", callbackData: "bc_back_aud" }],
        ]),
      });
      return true;
    }

    if (data === "bc_back_aud") {
      return this.handleBroadcastMenu(chatId).then(() => true);
    }

    if (data === "bc_scope:all") {
      const s = this.sessions.get(chatId);
      if (s) {
        s.city = null;
        s.stage = "awaiting_text";
      }
      await this.promptForText(chatId, null);
      return true;
    }

    if (data === "bc_scope:city") {
      const s = this.sessions.get(chatId);
      if (s) s.stage = "city_choice";
      await this.showCityList(chatId);
      return true;
    }

    if (data.startsWith("bc_city:")) {
      const city = data.slice(8);
      const s = this.sessions.get(chatId);
      if (s) {
        s.city = city;
        s.stage = "awaiting_text";
      }
      await this.promptForText(chatId, city);
      return true;
    }

    if (data === "bc_confirm") {
      await this.executeBroadcast(chatId, actorId);
      return true;
    }

    return true;
  }

  private async promptForText(chatId: number, city: string | null) {
    const scope = city ? `مدينة <b>${city}</b>` : "<b>كل المدن</b>";
    await this.bot.sendMessage({
      chatId,
      text: `✍️ أرسل الآن <b>نصّ الإعلان</b>\n\nالنطاق: ${scope}\n\nاكتب الرسالة كما تريد أن تصلك للمستلمين (تدعم الرموز والإيموجي).`,
    });
  }

  private async showCityList(chatId: number) {
    const rows: Array<Array<{ text: string; callbackData?: string }>> = [];
    let cities: Array<{ city: string; usersCount: number }> = [];
    if (this.broadcast?.listCities) {
      try {
        cities = await this.broadcast.listCities();
      } catch {
        cities = [];
      }
    }
    if (cities.length === 0) {
      await this.bot.sendMessage({
        chatId,
        text: "📍 لا توجد مدن مُهيّأة بالبيانات بعد. استخدم <b>كل المدن</b>.",
        replyMarkup: inlineKeyboard([
          [{ text: "🌍 كل المدن", callbackData: "bc_scope:all" }],
          [{ text: "🔙 رجوع", callbackData: "bc_back_aud" }],
        ]),
      });
      return;
    }
    for (const c of cities.slice(0, 16)) {
      rows.push([{ text: `📍 ${c.city} (${c.usersCount})`, callbackData: `bc_city:${c.city}` }]);
    }
    rows.push([{ text: "🔙 رجوع", callbackData: "bc_back_aud" }]);
    await this.bot.sendMessage({
      chatId,
      text: "📍 اختر المدينة:",
      replyMarkup: inlineKeyboard(rows),
    });
  }

  /** استقبال نص الرسالة عند مرحلة awaiting_text. */
  async handleBroadcastText(chatId: number, text: string) {
    const s = this.sessions.get(chatId);
    if (!s || s.stage !== "awaiting_text") return;
    const trimmed = text.trim();
    if (!trimmed) {
      await this.bot.sendMessage({ chatId, text: "⚠️ النص فارغ. أرسل نص الإعلان أو اضغط إلغاء." });
      return;
    }
    s.message = trimmed;
    s.stage = "confirm";
    const scope = s.city ? `مدينة <b>${s.city}</b>` : "<b>كل المدن</b>";
    const aud = s.audience === "drivers" ? "🚗 السائقون" : "👥 العملاء";
    await this.bot.sendMessage({
      chatId,
      text: `🔎 <b>مراجعة الإعلان</b>\n\nالفئة: ${aud}\nالنطاق: ${scope}\n\n<b>النص:</b>\n${trimmed}\n\nهل تريد الإرسال الآن؟`,
      replyMarkup: inlineKeyboard([
        [{ text: "✅ إرسال الآن", callbackData: "bc_confirm" }],
        [{ text: "❌ إلغاء", callbackData: "bc_cancel" }],
      ]),
    });
  }

  private async executeBroadcast(chatId: number, actorId?: number) {
    const s = this.sessions.get(chatId);
    if (!s || !s.audience || !s.message) {
      await this.bot.sendMessage({ chatId, text: "⚠️ جلسة البث غير مكتملة. ابدأ من جديد." });
      this.sessions.delete(chatId);
      return;
    }
    if (!this.broadcast) {
      await this.bot.sendMessage({ chatId, text: "⚠️ خدمة البث غير متاحة حالياً." });
      this.sessions.delete(chatId);
      return;
    }
    const svc = s.audience === "drivers" ? this.broadcast.drivers : this.broadcast.riders;
    await this.bot.sendChatAction(chatId, "typing");
    const res = await svc.send({
      actorTelegramId: actorId ?? chatId,
      audience: s.audience,
      city: s.city ?? null,
      message: s.message,
    });
    this.sessions.delete(chatId);
    if (!res.ok) {
      await this.bot.sendMessage({ chatId, text: `❌ تعذّر الإرسال: ${res.error.message}` });
      return;
    }
    const v = res.value;
    await this.bot.sendMessage({
      chatId,
      text: [
        "✅ <b>تم إرسال الإعلان</b>",
        "",
        `👥 المستلمون: ${v.totalRecipients}`,
        `✅ وصل: ${v.delivered}`,
        `❌ فشل: ${v.failed}`,
      ].join("\n"),
    });
  }

  async handleDriverVerification(
    chatId: number,
    driver: {
      id: string;
      name: string;
      phone: string;
      carModel: string;
      carPlate: string;
    },
  ) {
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
