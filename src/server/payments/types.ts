export type InitializeInput = { reference: string; amountMinor: number; currency: string; email: string; callbackUrl: string; metadata?: Record<string, string> };
export type InitializeResult = { authorizationUrl: string; reference: string };
export type VerifyResult = { reference: string; status: "success" | "failed" | "abandoned" | "pending" | "reversed"; amountMinor: number; currency: string; paidAt: string | null; feeMinor?: number; channel?: string | null; sandbox?: boolean };
export type RefundState = "pending" | "processing" | "processed" | "failed" | "needs-attention";
export type RefundResult = { reference: string; state: RefundState; amountMinor: number | null };
export type Bank = { name: string; code: string };
export type Recipient = { code: string; accountName: string; bankName: string };

/** The provider answered and said no. Anything else (timeout, broken connection) means the outcome is unknown. */
export class ProviderRefused extends Error {}

/** Every provider implements this. Business logic never imports a provider directly. */
export interface PaymentProvider {
  readonly id: string;
  readonly isSandbox: boolean;
  initialize(input: InitializeInput): Promise<InitializeResult>;
  /** Server-side verification. The browser's "payment succeeded" is never trusted. */
  verify(reference: string): Promise<VerifyResult>;
  refund(input: { transactionReference: string; reference: string; amountMinor: number; reason: string }): Promise<RefundResult>;
  /** Null when the provider has no refund with this reference. */
  getRefund(reference: string): Promise<RefundResult | null>;
  listBanks(): Promise<Bank[]>;
  createRecipient(input: { name: string; accountNumber: string; bankCode: string }): Promise<Recipient>;
  verifyWebhook(rawBody: string, headers: { get(name: string): string | null }, now?: number): boolean;
  /** Where the customer may be sent to pay. */
  isCheckoutUrl(url: string): boolean;
}
export type ProviderLookup = { available: true; provider: PaymentProvider } | { available: false; reason: string };
