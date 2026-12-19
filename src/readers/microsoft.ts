/**
 * Microsoft Advertising's UET tag: `bat.bing.com/action/0`, event action in `ea` (with `evt=custom`),
 * revenue in `gv` and its currency in `gc`, product ids in `prodid`, the person in `em` (enhanced
 * conversions, hashed).
 */
import type { AdEvent, OrderItem, PersonalField, SeenRequest, ShoppingStep } from "../ad-event.ts";
import {
  currencyFrom,
  numberFrom,
  personalFieldsFrom,
  requestFields,
  safeUrl,
  textFrom,
} from "./fields.ts";

/** UET's recommended event actions, by step. */
const STEP_BY_ACTION: Readonly<Record<string, ShoppingStep>> = {
  purchase: "purchase",
  add_payment_info: "payment",
  begin_checkout: "checkout",
  add_to_cart: "cart",
  view_item: "product",
};

/** UET's fields about the person. */
const PERSONAL_FIELD_NAMES: ReadonlyArray<readonly [PersonalField, readonly string[]]> = [
  ["email", ["em"]],
  ["phone", ["ph"]],
];

/** True when an address is Microsoft's UET endpoint. */
export function isMicrosoftAddress(address: string): boolean {
  const url = safeUrl(address);
  return url !== null && url.hostname === "bat.bing.com" && url.pathname.startsWith("/action/");
}

/** Read one UET request; a page load with revenue counts as a purchase. */
export function readMicrosoft(request: SeenRequest): AdEvent[] {
  if (!isMicrosoftAddress(request.url)) {
    return [];
  }
  const fields = requestFields(request);
  const action = textFrom(fields.get("ea"));
  const value = numberFrom(fields.get("gv"));
  const pageType = textFrom(fields.get("pagetype"))?.toLowerCase();
  const actionStep = action === undefined ? undefined : STEP_BY_ACTION[action.toLowerCase()];
  const step: ShoppingStep =
    actionStep ??
    (pageType === "purchase" || value !== undefined
      ? "purchase"
      : pageType === "cart"
        ? "cart"
        : pageType === "product"
          ? "product"
          : "visit");
  const productIds = (fields.get("prodid") ?? "")
    .split(",")
    .map((productId) => productId.trim())
    .filter((productId) => productId !== "");
  return [
    {
      networkId: "microsoft",
      eventName: action ?? textFrom(fields.get("evt")) ?? "pageLoad",
      step,
      value,
      currency: currencyFrom(fields.get("gc")),
      items: productIds.map((productId): OrderItem => ({ id: productId })),
      orderId: textFrom(fields.get("transaction_id")),
      personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => fields.get(name)),
    },
  ];
}
