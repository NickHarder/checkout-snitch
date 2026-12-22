/**
 * Google: Ads conversions (`/pagead/conversion/` and `/ccm/conversion/` on `googleadservices.com`,
 * `/pagead/1p-conversion/` and `/measurement/` on `google.com`), Ads events (`/ccm/collect` on
 * `google.com`, `doubleclick.net` and, for a shopper who refused cookies, `googlesyndication.com`),
 * the person's details on their own (`/form-data/`), remarketing (`googleads.g.doubleclick.net`,
 * `google.com/rmkt/`), Floodlight activities (`/ddm/activity/`, `/activity;`, `/activityi;`),
 * and Analytics 4 (`/g/collect`), whose body can hold several events, one per line, that share the
 * address's fields.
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
  isScrambled,
  itemsFromIds,
  numberFrom,
  requestFields,
  safeUrl,
  saysSomething,
  textFrom,
} from "./fields.ts";

/** Google's recommended shopping events, by step; other events are not shopping. */
const STEP_BY_EVENT: Readonly<Record<string, ShoppingStep>> = {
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

/** The short codes Google's user-provided data uses (`pn`, `fn0`), by the personal field they carry. */
const USER_DATA_CODES: Readonly<Record<string, PersonalFieldSent["field"]>> = {
  em: "email",
  pn: "phone",
  ph: "phone",
  fn: "name",
  ln: "name",
  sa: "address",
  pc: "postcode",
  ct: "city",
  rg: "state",
};

/** What a Google Ads address collects: a conversion, a named event, the person's details, a visit. */
type GoogleAdsAddressKind = "conversion" | "event" | "details" | "remarketing" | "floodlight";

/** Return what a Google Ads address collects, or undefined when it is not one that is read. */
export function googleAdsAddressKind(address: string): GoogleAdsAddressKind | undefined {
  const url = safeUrl(address);
  if (url === null) {
    return undefined;
  }
  const { hostname, pathname } = url;
  if (/(?:^|\.)(?:doubleclick\.net|googlesyndication\.com)$/.test(hostname)) {
    if (/^\/(?:ddm\/)?activityi?[/;]/.test(pathname)) {
      return "floodlight";
    }
    if (/^\/ccm\/(?:s\/)?collect$/.test(pathname)) {
      return "event";
    }
  }
  if (hostname === "googleads.g.doubleclick.net") {
    return pathname.startsWith("/pagead/viewthroughconversion/") ? "remarketing" : undefined;
  }
  if (!/^(?:www\.)?(?:google|googleadservices)\.com$/.test(hostname)) {
    return undefined;
  }
  if (/^\/(?:pagead|ccm)\/form-data(?:\/|$)/.test(pathname)) {
    return "details";
  }
  if (pathname === "/ccm/collect") {
    return "event";
  }
  if (pathname.startsWith("/rmkt/collect/")) {
    return "remarketing";
  }
  return /^\/(?:(?:pagead|ccm|measurement)\/(?:1p-)?conversion)(?:\/|$)/.test(pathname)
    ? "conversion"
    : undefined;
}

/** True when an address is Google Analytics 4's collection endpoint. */
export function isGoogleAnalyticsAddress(address: string): boolean {
  const url = safeUrl(address);
  return (
    url !== null &&
    (/(?:^|\.)google-analytics\.com$/.test(url.hostname) ||
      url.hostname === "analytics.google.com" ||
      url.hostname === "stats.g.doubleclick.net" ||
      url.hostname === "www.google.com") &&
    /^\/g\/(?:s\/)?collect$/.test(url.pathname)
  );
}

/**
 * Read Google's user-provided data, `tv.1~em.<hash>~pn.<hash>`, into the personal fields it holds.
 * One field counts once.
 */
export function userDataFields(userDataText: string | undefined): PersonalFieldSent[] {
  if (userDataText === undefined) {
    return [];
  }
  const found = new Map<PersonalFieldSent["field"], PersonalFieldSent>();
  for (const part of userDataText.split("~")) {
    const separatorIndex = part.indexOf(".");
    const code = part.slice(0, Math.max(0, separatorIndex)).replace(/\d+$/, "");
    const sentText = part.slice(separatorIndex + 1);
    const field = USER_DATA_CODES[code];
    if (field !== undefined && saysSomething(sentText) && !found.has(field)) {
      // "e1." marks a value Google's tag encrypted, which is scrambled too.
      found.set(field, { field, isHashed: isScrambled(sentText) || sentText.startsWith("e1.") });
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

/** Read a remarketing ping: the kind of page, and the products on it. */
function remarketingEvent(fields: ReadonlyMap<string, string>): AdEvent {
  const data = remarketingData(fields.get("data"));
  const pageType = (data.get("ecomm_pagetype") ?? data.get("event") ?? "").toLowerCase();
  return {
    networkId: "google-ads",
    eventName: `Remarketing${pageType === "" ? "" : `: ${pageType}`}`,
    step: REMARKETING_STEP_BY_PAGE_TYPE[pageType] ?? STEP_BY_EVENT[pageType] ?? "visit",
    value: numberFrom(fields.get("value")) ?? numberFrom(data.get("ecomm_totalvalue")),
    currency: currencyFrom(fields.get("currency_code")),
    items: itemsFromIds(data.get("ecomm_prodid")),
    personalFields: userDataFields(fields.get("em")),
  };
}

/**
 * Read a conversion ping. Shops count sign-ups and calls as conversions too, so it is a purchase
 * only when it says so: a purchase event, a purchase tag, or an order number.
 */
function conversionEvent(fields: ReadonlyMap<string, string>): AdEvent {
  const eventName = textFrom(fields.get("en")) ?? "Conversion";
  // Google's tag makes up a number, GG_123.456, for an event the shop gave none.
  const isMadeUpNumber = /^GG_[\d.]+$/.test(fields.get("oid") ?? "");
  const orderId =
    (isMadeUpNumber ? undefined : textFrom(fields.get("oid"))) ??
    textFrom(fields.get("transaction_id"));
  const saysPurchase = orderId !== undefined || fields.get("bttype") === "purchase";
  return {
    networkId: "google-ads",
    eventName,
    step: STEP_BY_EVENT[eventName] ?? (saysPurchase ? "purchase" : "conversion"),
    value: numberFrom(fields.get("value")) ?? numberFrom(fields.get("epn.value")),
    currency: currencyFrom(fields.get("currency_code") ?? fields.get("cu")),
    items: [],
    orderId,
    personalFields: userDataFields(fields.get("em")),
  };
}

/**
 * Read a Floodlight activity, whose fields are `;name=value` parts of the path. The shop picks what
 * each one counts, so one with an amount is a conversion, not surely an order.
 */
function floodlightEvent(address: string): AdEvent {
  const fields = remarketingData(safeUrl(address)?.pathname);
  const value = numberFrom(fields.get("cost"));
  return {
    networkId: "google-ads",
    eventName: `Floodlight${fields.has("cat") ? `: ${textFrom(fields.get("cat"))}` : ""}`,
    step: value === undefined ? "visit" : "conversion",
    value,
    items: [],
    personalFields: [],
  };
}

/** Read one Google Ads request. */
export function readGoogleAds(request: SeenRequest): AdEvent[] {
  const kind = googleAdsAddressKind(request.url);
  if (kind === undefined) {
    return [];
  }
  if (kind === "floodlight") {
    return [floodlightEvent(request.url)];
  }
  const fields = requestFields(request);
  if (kind === "remarketing") {
    return [remarketingEvent(fields)];
  }
  if (kind === "conversion") {
    return [conversionEvent(fields)];
  }
  if (kind === "event") {
    const event = shoppingEventFrom("google-ads", fields);
    return event === null ? [] : [event];
  }
  const personalFields = userDataFields(fields.get("em"));
  return personalFields.length === 0
    ? []
    : [
        {
          networkId: "google-ads",
          eventName: "form-data",
          step: "details",
          items: [],
          personalFields,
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

/** Read one named event from its fields, or null when it is not a shopping event. */
function shoppingEventFrom(
  networkId: "google-ads" | "google-analytics",
  fields: ReadonlyMap<string, string>,
): AdEvent | null {
  const eventName = textFrom(fields.get("en"));
  const step = eventName === undefined ? undefined : STEP_BY_EVENT[eventName];
  if (eventName === undefined || step === undefined) {
    return null;
  }
  return {
    networkId,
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
    .map((eventFields) => shoppingEventFrom("google-analytics", eventFields))
    .filter((event): event is AdEvent => event !== null);
}
