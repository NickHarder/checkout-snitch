/**
 * TikTok's pixel: JSON posted to `analytics.tiktok.com/api/v2/pixel`, `.../pixel/act`, the Shopify
 * app's `.../shopify_pixel` (one event each) or `.../pixel/batch` (`{"batch": [...]}`). Event in `event`, details in `properties`, the person in
 * `context.user` (hashed email and phone, when the shop turned on advanced matching).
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
  safeJson,
  safeUrl,
  textFrom,
} from "./fields.ts";

/** TikTok's standard events, by the step they report. */
const STEP_BY_EVENT: Readonly<Record<string, ShoppingStep>> = {
  completepayment: "purchase",
  placeanorder: "purchase",
  purchase: "purchase",
  addpaymentinfo: "payment",
  initiatecheckout: "checkout",
  addtocart: "cart",
  viewcontent: "product",
  pageview: "visit",
  landingpageview: "visit",
};

/** `context.user` fields, by what they say about the person. */
const PERSONAL_FIELD_NAMES: ReadonlyArray<readonly [PersonalField, readonly string[]]> = [
  ["email", ["email", "sha256_email", "auto_email"]],
  ["phone", ["phone_number", "phone", "sha256_phone_number", "auto_phone_number"]],
  ["customer-id", ["external_id"]],
];

/** True when an address is TikTok's pixel endpoint. */
export function isTikTokPixelAddress(address: string): boolean {
  const url = safeUrl(address);
  return (
    url !== null &&
    /^analytics(?:-sg)?\.tiktok\.com$|^analytics-ipv6\.tiktokw\.us$/.test(url.hostname) &&
    /^\/api\/v2\/(?:shopify_)?pixel(?:\/(?!inter|perf)|$)/.test(url.pathname)
  );
}

/** Read one event object of TikTok's format. */
function eventFrom(eventValue: unknown): AdEvent | null {
  const eventObject = objectFrom(eventValue);
  const eventName = textFrom(eventObject?.event);
  if (eventObject === undefined || eventName === undefined) {
    return null;
  }
  const properties = objectFrom(eventObject.properties) ?? {};
  const user = objectFrom(objectFrom(eventObject.context)?.user) ?? {};
  const contents = arrayFrom(properties.contents).map((content): OrderItem => {
    const contentObject = objectFrom(content) ?? {};
    return {
      id: textFrom(contentObject.content_id),
      name: nameFrom(contentObject.content_name),
      quantity: numberFrom(contentObject.quantity),
    };
  });
  const singleItem: OrderItem[] =
    textFrom(properties.content_id) !== undefined || textFrom(properties.content_name) !== undefined
      ? [{ id: textFrom(properties.content_id), name: nameFrom(properties.content_name) }]
      : [];
  return {
    networkId: "tiktok",
    eventName,
    step: STEP_BY_EVENT[eventName.toLowerCase()] ?? "visit",
    value: numberFrom(properties.value),
    currency: currencyFrom(properties.currency),
    items: distinctItems([...contents, ...singleItem]),
    itemCount: numberFrom(properties.quantity),
    orderId: textFrom(properties.order_id),
    personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => user[name]),
  };
}

/** Read one TikTok pixel request: one event, or each event of a batch. */
export function readTikTok(request: SeenRequest): AdEvent[] {
  if (!isTikTokPixelAddress(request.url)) {
    return [];
  }
  const body = objectFrom(safeJson(request.bodyText));
  if (body === undefined) {
    return [];
  }
  const eventValues = Array.isArray(body.batch) ? body.batch : [body];
  return eventValues
    .map((eventValue) => eventFrom(eventValue))
    .filter((event): event is AdEvent => event !== null);
}
