/**
 * Snapchat's pixel: a form or address to `tr.snapchat.com` (or `tr6.snapchat.com`), event in `ev`,
 * details in `e_pr` (price), `e_cur`, `e_tid` (order), `e_iids` (items) and `e_ni` (how many), or
 * the longer names a shop's own tag may use, the person in `u_hem` (hashed email), `u_hpn` (hashed
 * phone) and `u_fn`/`u_ln` (hashed names).
 */
import type { AdEvent, OrderItem, PersonalField, SeenRequest, ShoppingStep } from "../ad-event.ts";
import {
  currencyFrom,
  distinctItems,
  itemsFromIds,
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
  ["name", ["u_fn", "u_ln"]],
  ["city", ["l_city"]],
];

/** True when an address is Snapchat's pixel endpoint. */
export function isSnapchatAddress(address: string): boolean {
  const url = safeUrl(address);
  return url !== null && /^tr\d*\.snapchat\.com$/.test(url.hostname);
}

/** Read the item ids, sent as a JSON list or a comma-separated list. */
function itemsFrom(itemIdsText: string | undefined): OrderItem[] {
  const parsedList = safeJson(itemIdsText);
  return Array.isArray(parsedList)
    ? distinctItems(parsedList.map((itemId) => ({ id: textFrom(itemId) })))
    : itemsFromIds(itemIdsText);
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
      value: numberFrom(fields.get("e_pr") ?? fields.get("price")),
      currency: currencyFrom(fields.get("e_cur") ?? fields.get("currency")),
      items: itemsFrom(fields.get("e_iids") ?? fields.get("item_ids")),
      itemCount: numberFrom(fields.get("e_ni") ?? fields.get("number_items")),
      orderId: textFrom(fields.get("e_tid") ?? fields.get("transaction_id")),
      personalFields: personalFieldsFrom(PERSONAL_FIELD_NAMES, (name) => fields.get(name)),
    },
  ];
}
