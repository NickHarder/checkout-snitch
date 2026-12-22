/**
 * Pinterest's tag: `ct.pinterest.com/v3/` or `/user/`, with the event in `event`, its details as
 * JSON in `ed` and the person as JSON in `pd` (enhanced match, hashed email). The fields come in the
 * address, in a form, or as one JSON object whose `ed` and `pd` are objects.
 */
import type { AdEvent, OrderItem, PersonalField, SeenRequest, ShoppingStep } from "../ad-event.ts";
import {
  arrayFrom,
  currencyFrom,
  distinctItems,
  nameFrom,
  numberFrom,
  objectFrom,
  personalFieldsFrom,
  requestFields,
  safeJson,
  safeUrl,
  textFrom,
} from "./fields.ts";

/** Pinterest's events, by step; "checkout" is Pinterest's name for a completed purchase. */
const STEP_BY_EVENT: Readonly<Record<string, ShoppingStep>> = {
  checkout: "purchase",
  initiatecheckout: "checkout",
  addtocart: "cart",
  pagevisit: "product",
  init: "visit",
};

/** Enhanced-match fields in `pd`, by what they say about the person. */
const PERSONAL_FIELD_NAMES: ReadonlyArray<readonly [PersonalField, readonly string[]]> = [
  ["email", ["em", "hashed_email"]],
  ["phone", ["ph"]],
  ["name", ["fn", "ln"]],
  ["postcode", ["zp"]],
  ["customer-id", ["external_id"]],
];

/** True when an address is Pinterest's conversion tag. */
export function isPinterestAddress(address: string): boolean {
  const url = safeUrl(address);
  return url !== null && url.hostname === "ct.pinterest.com";
}

/** Read one Pinterest tag request. */
export function readPinterest(request: SeenRequest): AdEvent[] {
  if (!isPinterestAddress(request.url)) {
    return [];
  }
  const fields = requestFields(request);
  const body = objectFrom(safeJson(request.bodyText)) ?? {};
  const eventName = textFrom(fields.get("event")) ?? textFrom(body.event);
  if (eventName === undefined) {
    return [];
  }
  const details = objectFrom(safeJson(fields.get("ed"))) ?? objectFrom(body.ed) ?? {};
  const person = objectFrom(safeJson(fields.get("pd"))) ?? objectFrom(body.pd) ?? {};
  const items = arrayFrom(details.line_items).map((lineItem): OrderItem => {
    const lineObject = objectFrom(lineItem) ?? {};
    return {
      id: textFrom(lineObject.product_id),
      name: nameFrom(lineObject.product_name),
      quantity: numberFrom(lineObject.product_quantity),
    };
  });
  // Shopify's tag reports every page as a visited one, and says which are a product's.
  const isOtherPage = String(details.is_product_page) === "false";
  const step = STEP_BY_EVENT[eventName.toLowerCase()] ?? "visit";
  return [
    {
      networkId: "pinterest",
      eventName,
      step: step === "product" && isOtherPage ? "visit" : step,
      value: numberFrom(details.value),
      currency: currencyFrom(details.currency),
      items: distinctItems(items),
      itemCount: numberFrom(details.order_quantity),
      orderId: textFrom(details.order_id),
      personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => {
        const personValue = person[name];
        return Array.isArray(personValue) ? personValue[0] : personValue;
      }),
    },
  ];
}
