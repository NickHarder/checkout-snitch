/**
 * Google: Ads conversions (`googleadservices.com/pagead/conversion/`, `google.com/pagead/1p-conversion/`,
 * remarketing at `googleads.g.doubleclick.net/pagead/viewthroughconversion/`) and Analytics 4
 * (`google-analytics.com/g/collect`), whose body can hold several events, one per line, that
 * share the address's fields.
 */
import type {
  AdEvent,
  OrderItem,
  PersonalFieldSent,
  SeenRequest,
  ShoppingStep,
} from "../ad-event.ts";
import {
  currencyFrom,
  distinctItems,
  fieldsOfQuery,
  isSha256Hex,
  numberFrom,
  safeUrl,
  textFrom,
} from "./fields.ts";

/** Analytics 4's recommended shopping events, by step; other events are not shopping. */
const ANALYTICS_STEP_BY_EVENT: Readonly<Record<string, ShoppingStep>> = {
  purchase: "purchase",
  add_payment_info: "payment",
  begin_checkout: "checkout",
  add_shipping_info: "checkout",
  add_to_cart: "cart",
  view_cart: "cart",
  view_item: "product",
  page_view: "visit",
};

/** Remarketing page types, by step. */
const REMARKETING_STEP_BY_PAGE_TYPE: Readonly<Record<string, ShoppingStep>> = {
  purchase: "purchase",
  conversion: "purchase",
  cart: "cart",
  product: "product",
  offerdetail: "product",
};

/** The short codes Google's user-provided data uses, by the personal field they carry. */
const USER_DATA_CODES: Readonly<Record<string, PersonalFieldSent["field"]>> = {
  em: "email",
  ph: "phone",
  fn: "name",
  ln: "name",
  sa: "address",
  pc: "postcode",
  ct: "city",
};

/** True when an address is a Google Ads conversion or remarketing ping. */
export function isGoogleAdsAddress(address: string): boolean {
  const url = safeUrl(address);
  if (url === null) {
    return false;
  }
  return (
    (url.hostname === "www.googleadservices.com" || url.hostname === "googleadservices.com"
      ? url.pathname.startsWith("/pagead/conversion/")
      : false) ||
    ((url.hostname === "www.google.com" || url.hostname === "google.com") &&
      url.pathname.startsWith("/pagead/1p-conversion/")) ||
    (url.hostname === "googleads.g.doubleclick.net" &&
      url.pathname.startsWith("/pagead/viewthroughconversion/"))
  );
}

/** True when an address is Google Analytics 4's collection endpoint. */
export function isGoogleAnalyticsAddress(address: string): boolean {
  const url = safeUrl(address);
  return (
    url !== null &&
    (url.hostname.endsWith("google-analytics.com") || url.hostname === "analytics.google.com") &&
    url.pathname === "/g/collect"
  );
}

/**
 * Read Google's user-provided data, `tv.1~em.<hash>~ph.<hash>`, into the personal fields it holds.
 * One field counts once.
 */
export function userDataFields(userDataText: string | undefined): PersonalFieldSent[] {
  if (userDataText === undefined) {
    return [];
  }
  const found = new Map<PersonalFieldSent["field"], PersonalFieldSent>();
  for (const part of userDataText.split("~")) {
    const separatorIndex = part.indexOf(".");
    const code = part.slice(0, separatorIndex);
    const sentText = part.slice(separatorIndex + 1);
    const field = USER_DATA_CODES[code];
    if (separatorIndex > 0 && field !== undefined && sentText !== "" && !found.has(field)) {
      found.set(field, { field, isHashed: isSha256Hex(sentText) });
    }
  }
  return [...found.values()];
}

/** Read the `key=value;key=value` list remarketing tags put in `data`. */
function remarketingData(dataText: string | undefined): Map<string, string> {
  const data = new Map<string, string>();
  for (const pair of (dataText ?? "").split(";")) {
    const separatorIndex = pair.indexOf("=");
    if (separatorIndex > 0) {
      data.set(pair.slice(0, separatorIndex).trim(), pair.slice(separatorIndex + 1).trim());
    }
  }
  return data;
}

/** Read one Google Ads conversion or remarketing ping. */
export function readGoogleAds(request: SeenRequest): AdEvent[] {
  if (!isGoogleAdsAddress(request.url)) {
    return [];
  }
  const url = new URL(request.url);
  const fields = fieldsOfQuery(url.search);
  const isRemarketing = url.pathname.startsWith("/pagead/viewthroughconversion/");
  const data = remarketingData(fields.get("data"));
  const pageType = (data.get("ecomm_pagetype") ?? data.get("event") ?? "").toLowerCase();
  const step: ShoppingStep = isRemarketing
    ? (REMARKETING_STEP_BY_PAGE_TYPE[pageType] ?? "visit")
    : "purchase";
  const productIds = (data.get("ecomm_prodid") ?? "")
    .split(",")
    .map((productId) => productId.trim())
    .filter((productId) => productId !== "");
  return [
    {
      networkId: "google-ads",
      eventName: isRemarketing
        ? `Remarketing${pageType === "" ? "" : `: ${pageType}`}`
        : "Conversion",
      step,
      value: numberFrom(fields.get("value")) ?? numberFrom(data.get("ecomm_totalvalue")),
      currency: currencyFrom(fields.get("currency_code")),
      items: productIds.map((productId): OrderItem => ({ id: productId })),
      orderId: textFrom(fields.get("oid")) ?? textFrom(fields.get("transaction_id")),
      personalFields: userDataFields(fields.get("em")),
    },
  ];
}

/** Read Analytics 4's item list, `pr1=id123~nmBlue mug~pr20.00~qt1`, `pr2=...`. */
function analyticsItems(fields: ReadonlyMap<string, string>): OrderItem[] {
  const items: OrderItem[] = [];
  for (const [name, itemText] of fields) {
    if (!/^pr\d+$/.test(name)) {
      continue;
    }
    const parts = new Map<string, string>();
    for (const part of itemText.split("~")) {
      parts.set(part.slice(0, 2), part.slice(2));
    }
    items.push({
      id: textFrom(parts.get("id")),
      name: textFrom(parts.get("nm")),
      quantity: numberFrom(parts.get("qt")),
    });
  }
  return distinctItems(items);
}

/** Read one Analytics 4 event from its fields, or null when it is not a shopping event. */
function analyticsEventFrom(fields: ReadonlyMap<string, string>): AdEvent | null {
  const eventName = textFrom(fields.get("en"));
  const step = eventName === undefined ? undefined : ANALYTICS_STEP_BY_EVENT[eventName];
  if (eventName === undefined || step === undefined) {
    return null;
  }
  return {
    networkId: "google-analytics",
    eventName,
    step,
    value: numberFrom(fields.get("epn.value")) ?? numberFrom(fields.get("ep.value")),
    currency: currencyFrom(fields.get("cu")),
    items: analyticsItems(fields),
    orderId: textFrom(fields.get("ep.transaction_id")),
    personalFields: userDataFields(fields.get("em")),
  };
}

/** Read one Analytics 4 request: the address's event, then each line of the body. */
export function readGoogleAnalytics(request: SeenRequest): AdEvent[] {
  if (!isGoogleAnalyticsAddress(request.url)) {
    return [];
  }
  const sharedFields = fieldsOfQuery(new URL(request.url).search);
  const bodyLines = (request.bodyText ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const eventFieldLists: ReadonlyMap<string, string>[] =
    bodyLines.length === 0
      ? [sharedFields]
      : bodyLines.map((line) => new Map([...sharedFields, ...fieldsOfQuery(line)]));
  return eventFieldLists
    .map((eventFields) => analyticsEventFrom(eventFields))
    .filter((event): event is AdEvent => event !== null);
}
