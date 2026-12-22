/**
 * Meta's pixel (Facebook and Instagram ads): `facebook.com/tr` or its twin
 * `facebook.com/privacy_sandbox/pixel/register/trigger`, as an image address, a beacon, or a form
 * posted into a hidden frame. Event in `ev`, details in `cd[...]`, the person in `ud[...]` (set by
 * the shop) or `udff[...]` (picked up from the page's form), usually SHA-256 hashed.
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

/** Meta's standard events, by the step they report. */
const STEP_BY_EVENT: Readonly<Record<string, ShoppingStep>> = {
  purchase: "purchase",
  addpaymentinfo: "payment",
  initiatecheckout: "checkout",
  addtocart: "cart",
  viewcontent: "product",
  pageview: "visit",
};

/** Advanced-matching fields, by what they say about the person. */
const PERSONAL_FIELD_NAMES: ReadonlyArray<readonly [PersonalField, readonly string[]]> = (
  [
    ["email", ["em"]],
    ["phone", ["ph"]],
    ["name", ["fn", "ln"]],
    ["birthday", ["db"]],
    ["city", ["ct"]],
    ["state", ["st"]],
    ["postcode", ["zp"]],
    ["customer-id", ["external_id"]],
  ] as const
).map(([field, codes]) => [
  field,
  codes.flatMap((code) => [`ud[${code}]`, `udff[${code}]`, `aud[${code}][0][v]`]),
]);

/** True when an address is Meta's pixel endpoint. */
export function isMetaPixelAddress(address: string): boolean {
  const url = safeUrl(address);
  return (
    url !== null &&
    (url.hostname === "facebook.com" || url.hostname.endsWith(".facebook.com")) &&
    /^\/(?:tr|privacy_sandbox\/pixel\/register\/trigger)\/?$/.test(url.pathname)
  );
}

/** Read the items from `cd[contents]` (a JSON list) or `cd[content_ids]` (a JSON list of ids). */
function itemsFrom(fields: ReadonlyMap<string, string>): OrderItem[] {
  const contentName = textFrom(fields.get("cd[content_name]"));
  const contents = arrayFrom(safeJson(fields.get("cd[contents]"))).map((content): OrderItem => {
    const contentObject = objectFrom(content) ?? {};
    return {
      id: textFrom(contentObject.id),
      name: textFrom(contentObject.title) ?? textFrom(contentObject.name),
      quantity: numberFrom(contentObject.quantity),
    };
  });
  const listedIds = arrayFrom(safeJson(fields.get("cd[content_ids]")))
    .map((contentId) => textFrom(contentId))
    .filter((contentId): contentId is string => contentId !== undefined)
    .map((contentId): OrderItem => ({ id: contentId }));
  const items = distinctItems([...contents, ...listedIds]);
  const onlyItem = items[0];
  if (items.length === 1 && onlyItem !== undefined && contentName !== undefined) {
    return [{ ...onlyItem, name: onlyItem.name ?? contentName }];
  }
  return items.length === 0 && contentName !== undefined ? [{ name: contentName }] : items;
}

/** Read one Meta pixel request, or nothing when it is not a pixel event. */
export function readMeta(request: SeenRequest): AdEvent[] {
  if (!isMetaPixelAddress(request.url)) {
    return [];
  }
  const fields = requestFields(request);
  const eventName = textFrom(fields.get("ev"));
  if (eventName === undefined) {
    return [];
  }
  return [
    {
      networkId: "meta",
      eventName,
      step: STEP_BY_EVENT[eventName.toLowerCase()] ?? "visit",
      value: numberFrom(fields.get("cd[value]")),
      currency: currencyFrom(fields.get("cd[currency]")),
      items: itemsFrom(fields),
      itemCount: numberFrom(fields.get("cd[num_items]")),
      orderId:
        textFrom(fields.get("cd[order_id]")) ??
        textFrom(fields.get("cd[transaction_id]")) ??
        textFrom(fields.get("cd[orderId]")),
      personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => fields.get(name)),
    },
  ];
}
