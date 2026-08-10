/**
 * وُصلة — Payment Infrastructure Index
 * بوابات الدفع: Stripe, Mada/SADAD, STC Pay, Telegram
 */

export { paymentGatewayRegistry, PaymentGatewayRegistry } from "./gateway.js";
export type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentEvent,
  PaymentGatewayPort,
  RefundInput,
  PayoutInput,
} from "./gateway.js";

export { StripeGateway } from "./stripe.js";
export { MadaGateway, SadadGateway } from "./mada.js";
export { STCPayGateway } from "./stcpay.js";
export { TelegramPaymentsGateway } from "./telegram-payments.js";
