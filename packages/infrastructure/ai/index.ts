/**
 * وُصلة — AI Layer Index
 * طبقة الذكاء الاصطناعي الشاملة للمنصة
 */

export { AIGateway, defaultAI } from "./gateway.js";
export type { AIConfig, AIMessage, AICompletionOptions, AICompletionResult } from "./gateway.js";

export { NLPParser, defaultNLP } from "./nlp.js";
export type { ParsedRequest } from "./nlp.js";

export { AIMatchingEngine, defaultAIMatching } from "./matching.js";
export type { AIMatchInput, AIMatchResult } from "./matching.js";

export { FraudDetectionSystem, defaultFraudDetection } from "./fraud.js";
export type { FraudCheckInput, FraudCheckResult } from "./fraud.js";

export { RecommendationEngine, defaultRecommendationEngine } from "./recommendations.js";
export type { ProductRecommendation, DriverRecommendation, MerchantRecommendation } from "./recommendations.js";

export { SmartSupport, defaultSmartSupport } from "./support.js";
export type { AutoReplyResult, SupportTicket } from "./support.js";

export { AIPredictions, defaultAIPredictions } from "./predictions.js";
export type { DemandPrediction, BusinessReport, DemandPredictionInput } from "./predictions.js";
