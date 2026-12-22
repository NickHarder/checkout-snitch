/**
 * Microsoft Advertising's UET tag: `/action/0` or `/actionp/0` on `bat.bing.com` or `bat.bing.net`,
 * event action in `ea` (with `evt=custom`), revenue in `gv` or `ecomm_totalvalue` and its currency
 * in `gc`, product ids in `prodid`, the person as a query string of its own in `pid` (enhanced
 * conversions, hashed).
 */
import type { AdEvent, PersonalField, SeenRequest, ShoppingStep } from "../ad-event.ts";
import {
  currencyFrom,
  fieldsOfQuery,
  itemsFromIds,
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
  view_cart: "cart",
  view_item: "product",
};

/** UET's fields about the person. */
const PERSONAL_FIELD_NAMES: ReadonlyArray<readonly [PersonalField, readonly string[]]> = [
  ["email", ["em"]],
  ["phone", ["ph"]],
];

/** UET's page types, by step; other page types are plain visits. */
const STEP_BY_PAGE_TYPE: Readonly<Record<string, ShoppingStep>> = {
  purchase: "purchase",
  cart: "cart",
  product: "product",
};

/** The kinds of request that say something; the rest report consent or the page closing. */
const TELLING_EVENT_TYPES: readonly string[] = ["pageload", "custom", "pid"];

/** True when an address is Microsoft's UET endpoint. */
export function isMicrosoftAddress(address: string): boolean {
  const url = safeUrl(address);
  return (
    url !== null &&
    (url.hostname === "bat.bing.com" || url.hostname === "bat.bing.net") &&
    /^\/actionp?\//.test(url.pathname)
  );
}

/** Read one UET request. An action the shop named itself, with a value, is a conversion. */
export function readMicrosoft(request: SeenRequest): AdEvent[] {
  if (!isMicrosoftAddress(request.url)) {
    return [];
  }
  const fields = requestFields(request);
  const eventType = textFrom(fields.get("evt")) ?? "pageLoad";
  if (!TELLING_EVENT_TYPES.includes(eventType.toLowerCase())) {
    return [];
  }
  const action = textFrom(fields.get("ea"));
  const value = numberFrom(fields.get("gv")) ?? numberFrom(fields.get("ecomm_totalvalue"));
  const pageType = textFrom(fields.get("pagetype"))?.toLowerCase() ?? "";
  const person = fieldsOfQuery(fields.get("pid") ?? "");
  const personalFields = personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => person.get(name));
  const otherStep: ShoppingStep =
    value !== undefined ? "conversion" : personalFields.length > 0 ? "details" : "visit";
  return [
    {
      networkId: "microsoft",
      eventName: action ?? eventType,
      step: STEP_BY_ACTION[action?.toLowerCase() ?? ""] ?? STEP_BY_PAGE_TYPE[pageType] ?? otherStep,
      value,
      currency: currencyFrom(fields.get("gc") ?? fields.get("currency")),
      items: itemsFromIds(fields.get("prodid")),
      orderId: textFrom(fields.get("transaction_id")),
      personalFields,
    },
  ];
}
