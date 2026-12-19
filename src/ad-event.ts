/**
 * What one request to an ad network said about your shopping, in one shape for every network.
 * The readers in `src/readers/` turn each network's own format into this; everything after them
 * (the receipt, the badge, past receipts) reads only this shape.
 */

/** The ad networks Checkout Snitch reads, by a stable id used in storage and rules. */
export type NetworkId =
  | "meta"
  | "tiktok"
  | "google-ads"
  | "google-analytics"
  | "pinterest"
  | "snapchat"
  | "reddit"
  | "microsoft";

/**
 * What kind of shopping moment the event reports, from the most to the least revealing. "visit" is
 * a page view with no shopping detail.
 */
export type ShoppingStep = "purchase" | "payment" | "checkout" | "cart" | "product" | "visit";

/** A detail about the person (not the order) that the event carried. */
export type PersonalField =
  | "email"
  | "phone"
  | "name"
  | "address"
  | "postcode"
  | "city"
  | "birthday"
  | "customer-id";

/** One personal field, and whether it was sent scrambled (hashed) or as written. */
export interface PersonalFieldSent {
  readonly field: PersonalField;
  readonly isHashed: boolean;
}

/** One item of the order, as far as the event named it. */
export interface OrderItem {
  readonly id?: string;
  readonly name?: string;
  readonly quantity?: number;
}

/** One event sent to one ad network. */
export interface AdEvent {
  readonly networkId: NetworkId;
  /** The network's own name for the event, as sent: "Purchase", "CompletePayment", "purchase". */
  readonly eventName: string;
  readonly step: ShoppingStep;
  /** The order's or the item's value, in `currency`'s units. */
  readonly value?: number;
  /** An ISO 4217 code, upper case. */
  readonly currency?: string;
  readonly items: readonly OrderItem[];
  /** How many items the event said, when it said so apart from the list. */
  readonly itemCount?: number;
  readonly orderId?: string;
  readonly personalFields: readonly PersonalFieldSent[];
}

/** A request as the background worker sees it, reduced to what the readers need. */
export interface SeenRequest {
  readonly url: string;
  readonly method: string;
  /** Form fields, when the body was a form (Chrome parses those). */
  readonly formFields?: Readonly<Record<string, readonly string[]>>;
  /** The body as text, when it was not a form. */
  readonly bodyText?: string;
}

/** The order of steps from the most revealing, for sorting and for a network's headline step. */
export const STEPS_MOST_REVEALING_FIRST: readonly ShoppingStep[] = [
  "purchase",
  "payment",
  "checkout",
  "cart",
  "product",
  "visit",
];

/** True when a step is part of buying, which is what the badge counts. */
export function isCheckoutStep(step: ShoppingStep): boolean {
  return step === "purchase" || step === "payment" || step === "checkout" || step === "cart";
}
