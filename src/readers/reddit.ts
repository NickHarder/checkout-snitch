/**
 * Reddit's pixel: `alb.reddit.com/rp.gif`, event in `event`, details in `m.*` fields
 * (`m.value`, `m.currency`, `m.itemCount`, `m.conversionId`, `m.products`), the person in `em`
 * or `m.email` when the shop turned on advanced matching.
 */
import type { AdEvent, OrderItem, PersonalField, SeenRequest, ShoppingStep } from "../ad-event.ts";
import {
  arrayFrom,
  currencyFrom,
  distinctItems,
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
  ["email", ["em", "m.email", "email"]],
  ["phone", ["m.phoneNumber", "phoneNumber"]],
  ["customer-id", ["m.externalId", "externalId"]],
];

/** True when an address is Reddit's pixel endpoint. */
export function isRedditAddress(address: string): boolean {
  const url = safeUrl(address);
  return url !== null && url.hostname === "alb.reddit.com" && url.pathname.startsWith("/rp.gif");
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
      orderId: textFrom(fields.get("m.conversionId")),
      personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => fields.get(name)),
    },
  ];
}
