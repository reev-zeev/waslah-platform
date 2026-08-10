/**
 * وُصلة — Marketplace Bot (بوت السوق المفتوح)
 * للباعة الأفراد: عرض بضائع، استقبال طلبات، إدارة مبيعات فردية
 */

import { TelegramBot, inlineKeyboard, replyKeyboard } from "@waslah/infrastructure/telegram/index.js";

export class MarketplaceBot {
  private bot: TelegramBot;

  constructor(token: string) {
    this.bot = new TelegramBot(token);
  }

  getMainMenu() {
    return replyKeyboard([
      ["🛍️ تصفح المنتجات", "➕ إضافة منتج"],
      ["📋 منتجاتي", "💰 مبيعاتي"],
      ["⭐ تقييماتي", "⚙️ الإعدادات"],
    ]);
  }

  async handleStart(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "🛍️ <b>أهلاً بك في سوق وُصلة!</b>\n\nالسوق المفتوح — اعرض منتجاتك أو تسوق من الآخرين.\nاختر من القائمة:",
      replyMarkup: this.getMainMenu(),
    });
  }

  async handleBrowseProducts(
    chatId: number,
    products: Array<{
      id: string;
      name: string;
      price: number;
      seller: string;
      rating: number;
      image?: string;
    }>,
    category?: string,
  ) {
    const lines = [
      `🛍️ <b>${category || "جميع المنتجات"}</b>`,
      "",
      ...products.map((p) => `• ${p.name} — ${p.price} ر.س — 👤 ${p.seller} ⭐${p.rating.toFixed(1)}`),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🔍 بحث", callbackData: "market_search" }],
        [{ text: "📂 تصفية حسب الفئة", callbackData: "market_filter" }],
        [{ text: "📍 الأقرب إليك", callbackData: "market_nearby" }],
      ]),
    });
  }

  async handleProductDetail(
    chatId: number,
    product: {
      id: string;
      name: string;
      description: string;
      price: number;
      seller: string;
      sellerRating: number;
      category: string;
      available: boolean;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        `🛍️ <b>${product.name}</b>`,
        "",
        `📝 ${product.description || "لا يوجد وصف"}`,
        `💰 ${product.price} ر.س`,
        `📂 ${product.category}`,
        `👤 البائع: ${product.seller} ⭐${product.sellerRating.toFixed(1)}`,
        `📌 ${product.available ? "✅ متوفر" : "❌ غير متوفر"}`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "🛒 طلب المنتج", callbackData: `market_order:${product.id}` }],
        [{ text: "💬 مراسلة البائع", callbackData: `market_chat:${product.id}` }],
        [{ text: "⭐ تقييم البائع", callbackData: `market_rate:${product.id}` }],
        [{ text: "🔙 العودة", callbackData: "market_back" }],
      ]),
    });
  }

  async handleAddProduct(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "➕ <b>إضافة منتج جديد</b>\n\nأرسل بيانات المنتج:\n\n<code>اسم المنتج\nالسعر\nالتصنيف\nالوصف (اختياري)\n</code>\n\nأو أرسل صورة المنتج مع التعليق.",
    });
  }

  async handleMyProducts(
    chatId: number,
    products: Array<{
      id: string;
      name: string;
      price: number;
      views: number;
      orders: number;
      available: boolean;
    }>,
  ) {
    const lines = [
      "📋 <b>منتجاتي</b>",
      "",
      ...products.map(
        (p) => `• ${p.name} — ${p.price} ر.س — 👁️ ${p.views} — 🛒 ${p.orders} طلب — ${p.available ? "✅" : "❌"}`,
      ),
    ];

    await this.bot.sendMessage({
      chatId,
      text: lines.join("\n"),
      replyMarkup: inlineKeyboard([
        [{ text: "➕ إضافة منتج", callbackData: "market_add_product" }],
        [{ text: "✏️ تعديل منتج", callbackData: "market_edit_product" }],
        [{ text: "📊 إحصائيات", callbackData: "market_stats" }],
        [{ text: "🔙 العودة", callbackData: "market_back" }],
      ]),
    });
  }

  async handleNewOrder(
    chatId: number,
    order: {
      id: string;
      product: string;
      quantity: number;
      total: number;
      customer: string;
      deliveryAddress: string;
      paymentMethod: string;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "🆕 <b>طلب جديد!</b>",
        `🛍️ المنتج: ${order.product}`,
        `🔢 الكمية: ${order.quantity}`,
        `💰 المجموع: ${order.total} ر.س`,
        `👤 العميل: ${order.customer}`,
        `📍 العنوان: ${order.deliveryAddress}`,
        `💳 الدفع: ${order.paymentMethod}`,
      ].join("\n"),
      replyMarkup: inlineKeyboard([
        [
          { text: "✅ قبول", callbackData: `market_accept_order:${order.id}` },
          { text: "❌ رفض", callbackData: `market_reject_order:${order.id}` },
        ],
        [{ text: "💬 مراسلة العميل", callbackData: `market_chat_customer:${order.id}` }],
      ]),
    });
  }

  async handleCategories(chatId: number) {
    await this.bot.sendMessage({
      chatId,
      text: "📂 <b>تصنيفات السوق</b>\n\nاختر التصنيف:",
      replyMarkup: inlineKeyboard([
        [{ text: "🍎 أطعمة ومشروبات", callbackData: "market_cat_food" }],
        [{ text: "👗 ملابس وإكسسوارات", callbackData: "market_cat_clothing" }],
        [{ text: "📱 إلكترونيات", callbackData: "market_cat_electronics" }],
        [{ text: "🏠 أدوات منزلية", callbackData: "market_cat_home" }],
        [{ text: "📚 كتب وقرطاسية", callbackData: "market_cat_books" }],
        [{ text: "🎁 هدايا", callbackData: "market_cat_gifts" }],
        [{ text: "🔧 خدمات", callbackData: "market_cat_services" }],
        [{ text: "📦 أخرى", callbackData: "market_cat_other" }],
        [{ text: "🔙 العودة", callbackData: "market_back" }],
      ]),
    });
  }

  async handleSellerRating(
    chatId: number,
    stats: {
      avgRating: number;
      totalRatings: number;
      positivePercent: number;
    },
  ) {
    await this.bot.sendMessage({
      chatId,
      text: [
        "⭐ <b>تقييماتي كبائع</b>",
        "",
        `⭐ متوسط التقييم: ${stats.avgRating.toFixed(1)}`,
        `👥 عدد التقييمات: ${stats.totalRatings}`,
        `👍 نسبة التقييمات الإيجابية: ${stats.positivePercent}%`,
      ].join("\n"),
    });
  }

  async handleSearchResults(
    chatId: number,
    query: string,
    results: Array<{
      id: string;
      name: string;
      price: number;
      seller: string;
    }>,
  ) {
    const lines = [
      `🔍 <b>نتائج البحث: "${query}"</b>`,
      "",
      ...results.map((r) => `• ${r.name} — ${r.price} ر.س — 👤 ${r.seller}`),
    ];

    await this.bot.sendMessage({
      chatId,
      text: results.length > 0 ? lines.join("\n") : `😔 لا توجد نتائج لـ "${query}".`,
      replyMarkup: inlineKeyboard([
        [{ text: "🔍 بحث جديد", callbackData: "market_search" }],
        [{ text: "🔙 العودة", callbackData: "market_back" }],
      ]),
    });
  }
}
