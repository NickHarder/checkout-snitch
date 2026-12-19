/**
 * Snapchat's pixel: a form or address to `tr.snapchat.com` (or `tr6.snapchat.com`), event in `ev`,
 * details in `price`, `currency`, `transaction_id`, `item_ids`, `number_items`, the person in
 * `u_hem` (hashed email) and `u_hpn` (hashed phone).
 */
import type { AdEvent, OrderItem, PersonalField, SeenRequest, ShoppingStep } from "../ad-event.ts";
import {
  currencyFrom,
  numberFrom,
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
];

/** True when an address is Snapchat's pixel endpoint. */
export function isSnapchatAddress(address: string): boolean {
  const url = safeUrl(address);
  return url !== null && /^tr\d*\.snapchat\.com$/.test(url.hostname);
}

/** Read the item ids, sent as a JSON list or a comma-separated list. */
function itemsFrom(itemIdsText: string | undefined): OrderItem[] {
  const parsedList = safeJson(itemIdsText);
  const itemIds = Array.isArray(parsedList)
    ? parsedList.map((itemId) => textFrom(itemId))
    : (itemIdsText ?? "").split(",").map((itemId) => textFrom(itemId));
  return itemIds
    .filter((itemId): itemId is string => itemId !== undefined)
    .map((itemId): OrderItem => ({ id: itemId }));
}

/** Read one Snapchat pixel request. */
export function readSnapchat(request: SeenRequest): AdEvent[] {
  if (!isSnapchatAddress(request.url)) {
    return [];
  }
  const fields = requestFields(request);
  const eventName = textFrom(fields.get("ev")) ?? textFrom(fields.get("e"));
  if (eventName === undefined) {
    return [];
  }
  return [
    {
      networkId: "snapchat",
      eventName,
      step: STEP_BY_EVENT[eventName.toLowerCase()] ?? "visit",
      value: numberFrom(fields.get("price")),
      currency: currencyFrom(fields.get("currency")),
      items: itemsFrom(fields.get("item_ids")),
      itemCount: numberFrom(fields.get("number_items")),
      orderId: textFrom(fields.get("transaction_id")),
      personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => fields.get(name)),
    },
  ];
}
