# Legacy Synthesis Report — تقرير استخلاص المشاريع السابقة

> هذا التقرير يوثّق تحليل 7 مشاريع سابقة واستخلاص أفضل ما فيها لبناء منصة **وُصلة**.

---

## المشاريع المحللة

### 1. ODD_a-trip (حجازي) — Python
- **الإسهام:** ❤️ **نموذج العمل الأساسي** — اشتراك شهري، 0% عمولة، خصوصية القناة
- **ما أُخذ منه:** نموذج الاشتراك، خيار الخصوصية (رقم ظاهر/مخفي)، زر SOS، المفضلة
- **ما لم يُعتمد:** Python (استُبدل بـ TypeScript)، الهيكل الإجرائي

### 2. tooru (طورو) — TypeScript
- **الإسهام:** ⚡ **Atomic RPCs + OpenAPI Codegen**
- **ما أُخذ منه:** `accept_request` atomic RPC مع row-level locking، OpenAPI spec، هيكل monorepo
- **ما لم يُعتمد:** Express (استُبدل بـ TanStack Start)

### 3. Nona-main (نونة) — TypeScript ⭐
- **الإسهام:** 🏗️ **الأساس المعماري والتنفيذي** — Clean Architecture كاملة
- **ما أُخذ منه:** State Machine، Dispatcher مع ETA حقيقي، Admin Dashboard، SQL migrations مع RLS، Idempotency، Audit Log، AI Gateway، Scheduler
- **ما لم يُعتمد:** الـ monorepo الكبير جداً (565+ ملف)، بعض الـ apps غير المكتملة

### 4. product-genesis — TypeScript
- **الإسهام:** 🧼 **أنقى هيكل DDD** — Domain خالص بدون تبعيات بنية تحتية
- **ما أُخذ منه:** FSM النظيف، Result Type، Audit system، Dispatch Sweep مع SKIP LOCKED
- **ما لم يُعتمد:** اعتماد كامل على Lovable Cloud

### 5. vees-main-1 — TypeScript
- **الإسهام:** 📚 **أفضل توثيق معماري** — 15 ADR + Bounded Context Map + API Design
- **ما أُخذ منه:** ADRs، Bounded Contexts، Delivery module design، Active Request Lock، Derived Availability
- **ما لم يُعتمد:** PHP kernel (vees-main-2)، Engine-based architecture (over-engineering للمرحلة الأولى)

### 6. vees-main-2 — PHP 8.3
- **الإسهام:** 🧠 **مفاهيم DDD + CQRS** — Command Bus, Unit of Work, Domain Events
- **ما أُخذ منه:** المفاهيم المعمارية (ليس الكود)
- **ما لم يُعتمد:** PHP (لغة مختلفة)، معظم الملفات قوالب فارغة

### 7. swift-telegram-ride — TypeScript
- **الإسهام:** 🔒 **أفضل تنفيذ أمني** — HMAC, Rate Limiting, IP Allowlist, OTP Policy
- **ما أُخذ منه:** HMAC verification، Rate Limiter (sliding window)، OTP Policy constants، Field encryption
- **ما لم يُعتمد:** المشروع غير مكتمل (لا يحتوي نظام طلبات)

---

## خريطة المعرفة المستخلصة

```
┌─────────────────────────────────────────────────────────────┐
│                    وُصلة — Waslah Platform                    │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  📱 واجهة تيليجرام (14 بوتاً) ← من ODD + Nona               │
│  💰 نموذج الاشتراك (0% عمولة) ← من ODD + tooru              │
│  🏗️ Clean Architecture ← من Nona + product-genesis          │
│  ⚡ Atomic RPCs ← من tooru                                  │
│  📚 ADRs + Bounded Contexts ← من vees-1                     │
│  🔒 HMAC + Rate Limiting ← من swift                         │
│  🗄️ SQL Schema + RLS ← من Nona                              │
│  🤖 AI Gateway ← من Nona                                    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## المكونات المعتمدة من المشاريع السابقة

| المكون | المصدر | التعديل |
|--------|--------|---------|
| نموذج الاشتراك | ODD + tooru | توسيع إلى 6 باقات للمتاجر والمؤسسات |
| آلة الحالة (FSM) | Nona + product-genesis | توحيد الأنواع (ride/delivery/courier/...) |
| Atomic claim RPC | tooru | إضافة validation + audit |
| محرك التوزيع | Nona | إضافة Batched Bipartite Matching |
| لوحة الإدارة | Nona | إضافة صفحات للمتاجر والمؤسسات |
| HMAC + Security | swift | دمج مع Telegram IP verification |
| Idempotency | Nona | توحيد عبر جميع webhooks |
| Audit Log | Nona | توسيع ليشمل جميع العمليات |
| AI Gateway | Nona | إضافة Fraud Detection |

---

## ما أُعيدت كتابته بالكامل

1. **بوتات تيليجرام** — من Python (ODD) إلى TypeScript مع Clean Architecture
2. **نظام التوزيع** — من Greedy (ODD) إلى Batched + Wave-based (مستلهَم من Nona)
3. **نظام الاشتراكات** — من 3 خطط (tooru) إلى 6 خطط + عوامل تسعير ديناميكي
4. **قاعدة البيانات** — من جداول متفرقة إلى 17 جدولاً مع RLS + Indexes + Functions
5. **التوثيق** — من ADRs متفرقة (vees-1) إلى 15 ADR موحدة

---

## ما لم يُعتمد من أي مشروع

1. **Python bots** (ODD) — استُبدلت بالكامل بـ TypeScript
2. **PHP kernel** (vees-main-2) — لغة مختلفة، لا يمكن دمجه
3. **Over-engineered engines** (Manus concepts) — مؤجلة لمراحل لاحقة
4. **أكواد غير مكتملة** — من جميع المشاريع
5. **Secrets/Credentials** — محذوفة بالكامل، متغيرات بيئة فقط

---

## إسهام كل مشروع في المنتج النهائي

| المشروع | الإسهام الرئيسي | القيمة |
|---------|----------------|--------|
| ODD_a-trip | نموذج العمل (اشتراك، 0% عمولة، خصوصية) | 🟢 30% |
| tooru | Atomic RPCs + Monorepo structure | 🟢 15% |
| Nona-main | Clean Architecture + Admin + SQL + AI | 🟢 35% |
| product-genesis | FSM نظيف + Result Type + Audit | 🟢 10% |
| vees-main-1 | ADRs + Bounded Contexts + Delivery Design | 🟢 7% |
| swift-telegram-ride | HMAC + Rate Limiting + OTP | 🟢 3% |

**الإجمالي:** 100% من المعرفة المستخلصة تمثلت في المنتج النهائي.