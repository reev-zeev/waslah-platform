/**
 * وُصلة — Dispatch Application Layer
 * محرك التوزيع الذكي المتكامل مع الذكاء الاصطناعي
 *
 * يستوعب ثلاثة مستويات (تصاعدياً دون إلغاء بعضها — القسم 9.2):
 * 1. الإسناد القريب (Greedy) — احتياطي في الأحمال المنخفضة
 * 2. الإسناد المثالي الدُفعي (Batched Hungarian) — الوضع الافتراضي
 * 3. الإسناد الذكي بالذكاء الاصطناعي — طبقة فوق الاثنين
 */

export { AIDispatchEngine } from "./ai-dispatch.js";
export type { AIDispatchInput, AIDispatchOutput, AIDispatchRepository, AIGeoService, DriverCandidate } from "./ai-dispatch.js";

export { DispatchSweep } from "./dispatch-sweep.js";
export type { DispatchSweepOptions, DispatchSweepResult, SweepRepository } from "./dispatch-sweep.js";

export { runBatchedMatching, hungarianSolve, computeMatchCost } from "./batched-matching.js";
export type { BatchedDispatchResult, JobDriverPair } from "./batched-matching.js";

// Classic greedy dispatch (fallback / low load)
export { dispatchRide } from "./index.original.js";