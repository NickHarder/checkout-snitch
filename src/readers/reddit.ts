/**
 * Reddit's pixel: a form posted to `alb.reddit.com/rp`, or the older image `/rp.gif`. Event in
 * `event`, details in `m.*` fields (`m.value`, `m.currency`, `m.itemCount`, `m.transactionId`,
 * `m.products`), the person in `em`, `pn` and `external_id` when the shop turned on advanced
 * matching.
 */
import type { AdEvent, OrderItem, PersonalField, SeenRequest, ShoppingStep } from "../ad-event.ts";
import {
  arrayFrom,
  currencyFrom,
  distinctItems,
  isScrambled,
  numberFrom,
  objectFrom,
  personalFieldsFrom,
  requestFields,
  safeJson,
  safeUrl,
  textFrom,
} from "./fields.ts";

/** Reddit's standard events, by step. */
const STEP_BY_EVENT: Readonly<Record<string, ShoppingStep>> = {
  purchase: "purchase",
  addtocart: "cart",
  viewcontent: "product",
  pagevisit: "visit",
};

/** Reddit's fields about the person. */
const PERSONAL_FIELD_NAMES: ReadonlyArray<readonly [PersonalField, readonly string[]]> = [
  ["email", ["em", "m.email"]],
  ["phone", ["pn", "m.phoneNumber"]],
  ["customer-id", ["external_id", "m.externalId"]],
];

/** True when an address is Reddit's pixel endpoint. */
export function isRedditAddress(address: string): boolean {
  const url = safeUrl(address);
  return url !== null && url.hostname === "alb.reddit.com" && /^\/rp(?:\.gif)?$/.test(url.pathname);
}

/** Return the order number: the transaction's, else the conversion's when it is not scrambled. */
function orderIdFrom(fields: ReadonlyMap<string, string>): string | undefined {
  const conversionId = textFrom(fields.get("m.conversionId"));
  return (
    textFrom(fields.get("m.transactionId")) ??
    (conversionId !== undefined && !isScrambled(conversionId) ? conversionId : undefined)
  );
}

/** Read one Reddit pixel request. */
export function readReddit(request: SeenRequest): AdEvent[] {
  if (!isRedditAddress(request.url)) {
    return [];
  }
  const fields = requestFields(request);
  const eventName = textFrom(fields.get("event"));
  if (eventName === undefined) {
    return [];
  }
  const items = arrayFrom(safeJson(fields.get("m.products"))).map((product): OrderItem => {
    const productObject = objectFrom(product) ?? {};
    return { id: textFrom(productObject.id), name: textFrom(productObject.name) };
  });
  return [
    {
      networkId: "reddit",
      eventName,
      step: STEP_BY_EVENT[eventName.toLowerCase()] ?? "visit",
      value: numberFrom(fields.get("m.value")) ?? numberFrom(fields.get("m.valueDecimal")),
      currency: currencyFrom(fields.get("m.currency")),
      items: distinctItems(items),
      itemCount: numberFrom(fields.get("m.itemCount")),
      orderId: orderIdFrom(fields),
      personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => fields.get(name)),
    },
  ];
}
