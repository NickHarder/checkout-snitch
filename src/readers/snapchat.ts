/**
 * Snapchat's pixel at `tr.snapchat.com` (or `tr6.snapchat.com`): a form or address with one event,
 * or JSON with several, `{"req": [{"t": {"ev": "PURCHASE", ...}}]}`. Event in `ev`,
 * details in `e_pr` (price), `e_cur`, `e_tid` (order), `e_iids` (items) and `e_ni` (how many), or
 * the longer names a shop's own tag may use, the person in `u_hem` (hashed email), `u_hpn` (hashed
 * phone) and `u_fn`/`u_ln` (hashed names). Shopify's version lists the items as JSON in `e_desc`, and
 * posts the person's details on their own to `/scs/`.
 */
import type {
  AdEvent,
  OrderItem,
  PersonalField,
  PersonalFieldSent,
  SeenRequest,
  ShoppingStep,
} from "../ad-event.ts";
import {
  arrayFrom,
  currencyFrom,
  distinctItems,
  itemsFromIds,
  nameFrom,
  numberFrom,
  objectFrom,
  personalFieldsFrom,
  requestFields,
  safeJson,
  safeUrl,
  textFrom,
} from "./fields.ts";

/** Snapchat's standard events, by step. */
const STEP_BY_EVENT: Readonly<Record<string, ShoppingStep>> = {
  purchase: "purchase",
  add_billing: "payment",
  start_checkout: "checkout",
  add_cart: "cart",
  view_content: "product",
  page_view: "visit",
};

/** Snapchat's fields about the person. */
const PERSONAL_FIELD_NAMES: ReadonlyArray<readonly [PersonalField, readonly string[]]> = [
  ["email", ["u_hem", "u_em", "user_hashed_email", "user_email"]],
  ["phone", ["u_hpn", "u_pn", "user_hashed_phone_number", "user_phone_number"]],
  ["name", ["u_fn", "u_ln"]],
  ["city", ["l_city"]],
];

/** True when an address is Snapchat's pixel endpoint. */
export function isSnapchatAddress(address: string): boolean {
  const url = safeUrl(address);
  return url !== null && /^tr\d*\.snapchat\.com$/.test(url.hostname);
}

/** One event's fields by name, as the address, a form or JSON gave them. */
type SentValue = (name: string) => unknown;

/** Read the items a shop described by name, as Shopify's tag does. */
function describedItems(description: unknown): OrderItem[] {
  const parsedList = typeof description === "string" ? safeJson(description) : undefined;
  return distinctItems(
    arrayFrom(parsedList).map((described): OrderItem => {
      const item = objectFrom(described) ?? {};
      return {
        id: textFrom(item.variant_id) ?? textFrom(item.product_id),
        name: nameFrom(item.title),
        quantity: numberFrom(item.quantity),
      };
    }),
  );
}

/** Read the item ids, sent as a list, as a JSON list in text, or as a comma-separated list. */
function itemsFrom(itemIds: unknown): OrderItem[] {
  const list = typeof itemIds === "string" ? safeJson(itemIds) : itemIds;
  return Array.isArray(list)
    ? distinctItems(list.map((itemId) => ({ id: textFrom(itemId) })))
    : itemsFromIds(textFrom(itemIds));
}

/** Read the personal fields; a field sent as a list counts by its first value. */
function personalFields(sentValue: SentValue): PersonalFieldSent[] {
  return personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => {
    const value = sentValue(name);
    return Array.isArray(value) ? value[0] : value;
  });
}

/** Read one event from its fields, or null when it names none. */
function eventFrom(sentValue: SentValue): AdEvent | null {
  const eventName = textFrom(sentValue("ev")) ?? textFrom(sentValue("e"));
  if (eventName === undefined) {
    return null;
  }
  const namedItems = describedItems(sentValue("e_desc"));
  return {
    networkId: "snapchat",
    eventName,
    step: STEP_BY_EVENT[eventName.toLowerCase()] ?? "visit",
    value: numberFrom(sentValue("e_pr") ?? sentValue("price")),
    currency: currencyFrom(sentValue("e_cur") ?? sentValue("currency")),
    items:
      namedItems.length > 0 ? namedItems : itemsFrom(sentValue("e_iids") ?? sentValue("item_ids")),
    itemCount: numberFrom(sentValue("e_ni") ?? sentValue("number_items")),
    orderId: textFrom(sentValue("e_tid") ?? sentValue("transaction_id")),
    personalFields: personalFields(sentValue),
  };
}

/** Read one Snapchat pixel request: each event of a JSON body, or the one of an address or form. */
export function readSnapchat(request: SeenRequest): AdEvent[] {
  if (!isSnapchatAddress(request.url)) {
    return [];
  }
  const body = objectFrom(safeJson(request.bodyText)) ?? {};
  if (Array.isArray(body.req)) {
    return body.req
      .map((sent) => {
        const fields = objectFrom(objectFrom(sent)?.t) ?? {};
        return eventFrom((name) => fields[name]);
      })
      .filter((event): event is AdEvent => event !== null);
  }
  if (safeUrl(request.url)?.pathname.startsWith("/scs/") === true) {
    const sentFields = personalFields((name) => body[name]);
    return sentFields.length === 0
      ? []
      : [
          {
            networkId: "snapchat",
            eventName: "details",
            step: "details",
            items: [],
            personalFields: sentFields,
          },
        ];
  }
  const fields = requestFields(request);
  const event = eventFrom((name) => fields.get(name));
  return event === null ? [] : [event];
}
