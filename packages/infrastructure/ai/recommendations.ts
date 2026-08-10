/**
 * وُصلة — AI Recommendation Engine (محرك التوصيات)
 * اقتراح منتجات، متاجر، وسائقين بناءً على السلوك
 */

import { type AIGateway, defaultAI } from "./gateway.js";

export interface RecommendationInput {
  userId: string;
  userType: "rider" | "driver" | "merchant";
  recentActions: Array<{ type: string; targetId?: string; metadata?: Record<string, unknown> }>;
  preferredCategories?: string[];
  preferredDrivers?: string[];
  location?: { lat: number; lng: number };
  timeOfDay: string;
}

export interface ProductRecommendation {
  productId: string;
  name: string;
  price: number;
  merchantName: string;
  reason: string;
  relevanceScore: number;
}

export interface DriverRecommendation {
  driverId: string;
  name: string;
  rating: number;
  etaMinutes: number;
  reason: string;
}

export interface MerchantRecommendation {
  merchantId: string;
  name: string;
  category: string;
  distance: string;
  reason: string;
}

export class RecommendationEngine {
  constructor(private ai: AIGateway = defaultAI) {}

  /** Recommend products based on user behavior */
  async recommendProducts(
    input: RecommendationInput,
    availableProducts: Array<{
      id: string;
      name: string;
      price: number;
      category: string;
      merchantName: string;
      rating: number;
      orderCount: number;
    }>,
  ): Promise<ProductRecommendation[]> {
    if (availableProducts.length === 0) return [];

    const result = await this.ai.askJSON<{
      recommendations: Array<{
        productId: string;
        reason: string;
        score: number;
      }>;
    }>(
      `أنت محرك توصيات لمنتج لوجستي.
بناءً على سلوك المستخدم، اختر أفضل المنتجات الموصى بها من القائمة.
عوامل التوصية: التصنيفات المفضلة، التقييم العالي، عدد الطلبات السابقة، السعر المناسب.
رد بـ JSON: { recommendations: [{ productId, reason, score }] }`,
      JSON.stringify({ user: input, products: availableProducts }),
    );

    if (!result) {
      return availableProducts.slice(0, 5).map((p) => ({
        productId: p.id,
        name: p.name,
        price: p.price,
        merchantName: p.merchantName,
        reason: "منتجات مقترحة",
        relevanceScore: 0.5,
      }));
    }

    return result.recommendations
      .map((r) => {
        const product = availableProducts.find((p) => p.id === r.productId);
        return product
          ? {
              productId: product.id,
              name: product.name,
              price: product.price,
              merchantName: product.merchantName,
              reason: r.reason,
              relevanceScore: r.score,
            }
          : null;
      })
      .filter(Boolean) as ProductRecommendation[];
  }

  /** Recommend nearest merchants with best match */
  async recommendMerchants(
    userLocation: { lat: number; lng: number },
    merchants: Array<{
      id: string;
      name: string;
      category: string;
      rating: number;
      distanceKm: number;
      isOpen: boolean;
    }>,
  ): Promise<MerchantRecommendation[]> {
    const open = merchants.filter((m) => m.isOpen);
    if (open.length === 0) return [];

    const sorted = open.sort((a, b) => {
      const scoreA = a.rating * 10 - a.distanceKm;
      const scoreB = b.rating * 10 - b.distanceKm;
      return scoreB - scoreA;
    });

    return sorted.slice(0, 5).map((m) => ({
      merchantId: m.id,
      name: m.name,
      category: m.category,
      distance: `${m.distanceKm.toFixed(1)} كم`,
      reason: m.rating >= 4.5 ? "ممتاز" : m.rating >= 4 ? "متميز" : "قريب منك",
    }));
  }

  /** Suggest drivers to a rider based on history */
  async suggestDrivers(
    riderId: string,
    availableDrivers: Array<{
      id: string;
      name: string;
      rating: number;
      distanceKm: number;
      totalTrips: number;
      acceptanceRate: number;
    }>,
  ): Promise<DriverRecommendation[]> {
    const sorted = availableDrivers.sort((a, b) => {
      const scoreA = a.rating * 20 + a.acceptanceRate * 30 - a.distanceKm;
      const scoreB = b.rating * 20 + b.acceptanceRate * 30 - b.distanceKm;
      return scoreB - scoreA;
    });

    return sorted.slice(0, 3).map((d) => ({
      driverId: d.id,
      name: d.name,
      rating: d.rating,
      etaMinutes: Math.ceil(d.distanceKm * 2),
      reason: d.totalTrips > 100 ? `سائق متمرس (${d.totalTrips} رحلة)` : `تقييم ${d.rating.toFixed(1)} ⭐`,
    }));
  }

  /** Smart search: find the best match for a fuzzy query */
  async smartSearch(
    query: string,
    items: Array<{ id: string; name: string; description: string; category: string; tags: string[] }>,
  ): Promise<Array<{ itemId: string; relevance: number; matchReason: string }>> {
    if (items.length === 0) return [];

    const result = await this.ai.askJSON<{
      matches: Array<{ itemId: string; relevance: number; reason: string }>;
    }>(
      `أنت محرك بحث ذكي. ابحث في قائمة المنتجات التالية عن أفضل تطابق مع استعلام المستخدم.
قيّم relevance من 0 إلى 1.
رد بـ JSON: { matches: [{ itemId, relevance, reason }] }`,
      JSON.stringify({ query, items }),
    );

    if (result?.matches?.length) {
      return result.matches.map((m) => ({ itemId: m.itemId, relevance: m.relevance, matchReason: m.reason }));
    }
    return items.slice(0, 5).map((i) => ({
      itemId: i.id,
      relevance: 0.5,
      matchReason: "نتيجة بحث",
    }));
  }
}

export const defaultRecommendationEngine = new RecommendationEngine();
