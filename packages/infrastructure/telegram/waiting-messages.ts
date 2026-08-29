/**
 * وُصلة — رسائل الانتظار الحيّة (Live Waiting Messages)
 *
 * بدل رسالة انتظار واحدة مكرّرة في كل مرّة، نختار رسالة مختلفة عند كل انتظار.
 * يُسجَّل آخر مؤشّر لكل محادثة لضمان عدم التكرار المتتابع.
 *
 * الحالات المدعومة:
 * - searching_driver: البحث عن سائق قريب بعد الطلب
 * - awaiting_acceptance: السائق ينتظر قرار العميل / العميل ينتظر قبول السائق
 * - driver_en_route: السائق في الطريق إلى نقطة الانطلاق
 * - payment_pending: في انتظار تأكيد الدفع
 * - trip_in_progress: الرحلة جارية
 * - generic: انتظار عام
 */

export type WaitKind =
  | "searching_driver"
  | "awaiting_acceptance"
  | "driver_en_route"
  | "payment_pending"
  | "trip_in_progress"
  | "generic";

const MESSAGES: Record<WaitKind, string[]> = {
  searching_driver: [
    "🔍 نبحث عن أقرب سائق إليك…",
    "📡 نرسل طلبك للسائقين القريبين…",
    "🚗 نطابقك مع سائق مناسب…",
    "🧭 نبثث طلبك في محيطك الآن…",
    "⏳ أقرب سائق في الطريق للردّ…",
    "🗺️ نمسح المنطقة بحثاً عن سائق متاح…",
  ],
  awaiting_acceptance: [
    "⏳ بانتظار ردّ السائق…",
    "🤞 السائق يراجع طلبك الآن…",
    "📲 أرسلنا التفاصيل، ننتظر القبول…",
    "⌛ لحظات قليلة ونتأكد لك…",
  ],
  driver_en_route: [
    "🚗 سائقك في الطريق إليك…",
    "📍 السائق يقترب من نقطة الانطلاق…",
    "🛣️ على بعد دقائق منك…",
    "⏱️ استعد، السائق يقترب…",
  ],
  payment_pending: ["💳 نؤكّد الدفع مع البوابة…", "⏳ لحظة وتكتمل عملية الدفع…", "🔒 نتحقق من أمان المعاملة…"],
  trip_in_progress: ["🛣️ رحلتك جارية، وصلتك قريباً…", "🚗 متّجهين إلى وجهتك…", "📍 أنت على الطريق، تابع التقدّم…"],
  generic: ["⏳ جارٍ المعالجة…", "🔄 لحظات قليلة…", "⏱️ نُجهّز ما طلبت…"],
};

// مؤشّر لكل محادثة يضمن عدم تكرار نفس الرسالة المتتابعة
const lastPick = new Map<string, number>();

function pick(kind: WaitKind, key: string): string {
  const pool = MESSAGES[kind];
  const idx = lastPick.get(`${kind}:${key}`);
  let next = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && next === idx) {
    next = (next + 1) % pool.length;
  }
  lastPick.set(`${kind}:${key}`, next);
  return pool[next];
}

/** رسالة انتظار حيّة متغيّرة (لا تتكرر مرّتين متتاليتين لنفس المحادثة). */
export function waitMessage(kind: WaitKind, chatKey: string | number): string {
  return pick(kind, String(chatKey));
}

/** صياغة أجمل لرسالة الانتظار مع رأس وذيل ثابتين. */
export function waitBanner(kind: WaitKind, chatKey: string | number): string {
  return `🚦 <b>وُصلة</b>\n\n${waitMessage(kind, chatKey)}`;
}

/** التذييل التحفيزي العشوائي. */
const FOOTERS = ["شكراً لصبرك 🌟", "نقدّر انتظارك 💚", "لحظات وكل شيء جاهز ✨", "أنت مهمّ لدينا 🤝"];

export function waitFooter(chatKey: string | number): string {
  return FOOTERS[Math.floor(Math.random() * FOOTERS.length)];
}

/** رسالة انتظار كاملة (رأس + جوهر + تذييل) — مختلفة كل مرّة. */
export function waitFull(kind: WaitKind, chatKey: string | number): string {
  return `${waitBanner(kind, chatKey)}\n\n<i>${waitFooter(chatKey)}</i>`;
}
