/**
 * A tab's receipt: every event its pages sent to an ad network while on one site, and whether each
 * was stopped. Pure: the background worker keeps receipts in `chrome.storage.session`; this file
 * adds to them and says what they mean, in the words the popup, the badge and the order-page note
 * show.
 */
import {
  type AdEvent,
  isBuyingStep,
  isBuyingStepAtCheckout,
  type NetworkId,
  type PersonalField,
  type ShoppingStep,
  STEPS_MOST_REVEALING_FIRST,
} from "./ad-event.ts";
import { NETWORK_IDS_IN_ORDER, NETWORK_NAMES } from "./network-names.ts";

/** What happened to one request: still on its way, stopped by a rule, delivered, or lost. */
export type DeliveryStatus = "sending" | "stopped" | "sent" | "failed";

/** One event of the receipt, with the request that carried it. */
export interface ReceiptEntry {
  readonly requestId: string;
  readonly timeMilliseconds: number;
  readonly event: AdEvent;
  readonly status: DeliveryStatus;
  /** Which of the tab's pages sent it, counting pages that sent something from 1. */
  readonly pageNumber: number;
  /** True when that page was a checkout, payment or confirmation page by its address. */
  readonly isCheckoutPage: boolean;
}

/** A tab's receipt for one site. */
export interface TabReceipt {
  readonly site: string;
  readonly entries: readonly ReceiptEntry[];
  /** The page that last sent something, by the id Chrome gave its document. */
  readonly documentId: string;
  /** That page's number, counting pages on this site that sent something from 1. */
  readonly pageNumber: number;
  /** The past receipt this tab's purchase is saved as, once there is one. */
  readonly pastReceiptId?: string;
}

/** At most this many entries are kept per tab; the oldest go first, browsing before buying. */
export const MOST_ENTRIES_PER_TAB = 200;

/** The words for each step, as the receipt's headline. */
const STEP_LABELS: Readonly<Record<ShoppingStep, string>> = {
  purchase: "Purchase",
  payment: "Added payment details",
  checkout: "Started checkout",
  cart: "Added to cart",
  conversion: "Counted a conversion",
  details: "Matched your details",
  script: "Its script, stopped before it could read this page",
  product: "Viewed a product",
  visit: "Visited a page",
};

/** The words for each personal field. */
const PERSONAL_FIELD_LABELS: Readonly<Record<PersonalField, string>> = {
  email: "email",
  phone: "phone number",
  name: "name",
  address: "street address",
  postcode: "postcode",
  city: "city",
  state: "state",
  birthday: "birthday",
  "customer-id": "visitor number",
};

/** What one network was told, ready to show. */
export interface NetworkSummary {
  readonly networkId: NetworkId;
  readonly displayName: string;
  /** "Stopped", "Sent", "Partly stopped", "Sending" or "Didn't arrive". */
  readonly statusLabel: string;
  readonly isAllStopped: boolean;
  /**
   * Plain lines, the headline first: "Purchase · $41.99", "2 items: Blue mug, Tea towel". When the
   * network was partly stopped, these are the stopped part.
   */
  readonly lines: readonly string[];
  /** What got through, in the same words, when the network was partly stopped. */
  readonly sentLines?: readonly string[];
  /** True when all of what got through came from other pages than a checkout or order page. */
  readonly isSentWhileBrowsing?: boolean;
}

/** The page that sent an event: its site, and the id Chrome gave its document. */
export interface SendingPage {
  readonly site: string;
  readonly documentId: string;
}

/** True when two purchases may be the same order: a page reloaded, or two networks told of one. */
function mayBeSameOrder(first: AdEvent, second: AdEvent): boolean {
  if (first.orderId !== undefined && second.orderId !== undefined) {
    if (first.orderId === second.orderId) {
      return true;
    }
    // Networks can be given different numbers for one order, so only one network's are compared.
    if (first.networkId === second.networkId) {
      return false;
    }
  }
  return first.value === undefined || second.value === undefined || first.value === second.value;
}

/** True when a purchase is a new order, not the one the receipt already holds. */
function isNewOrder(receipt: TabReceipt, pageNumber: number, event: AdEvent): boolean {
  const earlierPurchases = purchaseEntries(receipt);
  return (
    event.step === "purchase" &&
    earlierPurchases.length > 0 &&
    earlierPurchases.every(
      (entry) => entry.pageNumber !== pageNumber && !mayBeSameOrder(entry.event, event),
    )
  );
}

/** Return the purchases a receipt holds. */
function purchaseEntries(receipt: TabReceipt | undefined): ReceiptEntry[] {
  return (receipt?.entries ?? []).filter((entry) => entry.event.step === "purchase");
}

/**
 * Return a receipt with an entry added from a page. It starts afresh when the site changed, and
 * when the entry is a second order, keeping only what was sent since the first.
 */
export function receiptWithEntry(
  receipt: TabReceipt | undefined,
  page: SendingPage,
  entry: Omit<ReceiptEntry, "pageNumber">,
): TabReceipt {
  if (receipt === undefined || receipt.site !== page.site) {
    return { ...page, pageNumber: 1, entries: [{ ...entry, pageNumber: 1 }] };
  }
  const pageNumber = receipt.pageNumber + (receipt.documentId === page.documentId ? 0 : 1);
  const placedEntry = { ...entry, pageNumber };
  if (isNewOrder(receipt, pageNumber, entry.event)) {
    const lastOrderPage = Math.max(...purchaseEntries(receipt).map((past) => past.pageNumber));
    const laterEntries = receipt.entries.filter((past) => past.pageNumber > lastOrderPage);
    return { ...page, pageNumber, entries: [...laterEntries, placedEntry] };
  }
  const entries = [...receipt.entries, placedEntry];
  if (entries.length > MOST_ENTRIES_PER_TAB) {
    // A page that goes on sending must not push its own order off the receipt.
    const oldestBrowsingIndex = entries.findIndex((past) => !isAboutBuying(past));
    const oldestLesserIndex = entries.findIndex((past) => past.event.step !== "purchase");
    entries.splice(
      oldestBrowsingIndex >= 0 ? oldestBrowsingIndex : Math.max(0, oldestLesserIndex),
      1,
    );
  }
  return { ...receipt, ...page, pageNumber, entries };
}

/** Return a receipt with one request's status settled; a settled status never changes. */
export function receiptWithStatus(
  receipt: TabReceipt,
  requestId: string,
  status: DeliveryStatus,
): TabReceipt {
  return {
    ...receipt,
    entries: receipt.entries.map((entry) =>
      entry.requestId === requestId && entry.status === "sending" ? { ...entry, status } : entry,
    ),
  };
}

/** Chrome's errors that mean a request never reached the network at all. */
const NEVER_ARRIVED_ERRORS =
  /^net::ERR_(?:NAME_|DNS_|CONNECTION_(?:REFUSED|TIMED_OUT|FAILED)|INTERNET_DISCONNECTED|ADDRESS_|PROXY_|TUNNEL_|BLOCKED_BY_ADMINISTRATOR|CERT_|SSL_)/;

/**
 * Return what an error Chrome reports says about a request. Only a block or a failed connection
 * counts as not sent: a request cut off by leaving the page, or whose answer Chrome refused to hand
 * over, may well have arrived.
 */
export function statusOfError(error: string): DeliveryStatus {
  if (error === "net::ERR_BLOCKED_BY_CLIENT") {
    return "stopped";
  }
  return NEVER_ARRIVED_ERRORS.test(error) ? "failed" : "sent";
}

/** Write an amount in its currency, or the number alone when the currency is unknown. */
export function moneyText(value: number, currency: string | undefined): string {
  if (currency === undefined) {
    const leastDecimals = Number.isInteger(value) ? 0 : 2;
    return value.toLocaleString("en-US", {
      minimumFractionDigits: leastDecimals,
      maximumFractionDigits: 2,
    });
  }
  try {
    return value.toLocaleString("en-US", { style: "currency", currency });
  } catch {
    return `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency}`;
  }
}

/** Join words as a shopper would: "a", "a and b", "a, b and c". */
export function joinedWords(words: readonly string[]): string {
  if (words.length <= 1) {
    return words[0] ?? "";
  }
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Return the most revealing of some steps. */
function mostRevealingStep(steps: readonly ShoppingStep[]): ShoppingStep {
  return STEPS_MOST_REVEALING_FIRST.find((step) => steps.includes(step)) ?? "visit";
}

/** The label of a request that failed on its way. */
const NEVER_ARRIVED_LABEL = "Didn't arrive";

/** Return the status label for a network's entries. */
function statusLabelOf(entries: readonly ReceiptEntry[]): string {
  const statuses = new Set(entries.map((entry) => entry.status));
  if (statuses.has("sent")) {
    return statuses.has("stopped") ? "Partly stopped" : "Sent";
  }
  if (statuses.has("stopped")) {
    return "Stopped";
  }
  return statuses.has("sending") ? "Sending" : NEVER_ARRIVED_LABEL;
}

/**
 * Return the items line of some events of one moment: names when a network was given them, else a
 * count of product codes. Tags often report one moment twice, so the fullest report counts.
 */
function itemsLine(events: readonly AdEvent[]): string | undefined {
  const names = new Set<string>();
  let itemCount = 0;
  let hasCodes = false;
  for (const event of events) {
    let quantitySum = 0;
    for (const item of event.items) {
      quantitySum += Math.max(1, Math.round(item.quantity ?? 1));
      if (item.name !== undefined) {
        names.add(item.name);
      } else {
        hasCodes = true;
      }
    }
    itemCount = Math.max(itemCount, event.itemCount ?? quantitySum);
  }
  itemCount = Math.max(itemCount, names.size);
  if (itemCount === 0) {
    return undefined;
  }
  const countWords = `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
  if (names.size > 0) {
    const shownNames = [...names].slice(0, 3);
    const moreText = names.size > 3 ? ` and ${names.size - 3} more` : "";
    return `${countWords}: ${shownNames.join(", ")}${moreText}`;
  }
  return hasCodes ? `${countWords}, by product code` : countWords;
}

/** Return the personal-details line: "Your email and phone number, scrambled". */
function personalLine(events: readonly AdEvent[]): string | undefined {
  const hashedFields = new Set<PersonalField>();
  const plainFields = new Set<PersonalField>();
  for (const event of events) {
    for (const sent of event.personalFields) {
      (sent.isHashed ? hashedFields : plainFields).add(sent.field);
    }
  }
  for (const field of plainFields) {
    hashedFields.delete(field);
  }
  const parts: string[] = [];
  if (hashedFields.size > 0) {
    parts.push(
      `Your ${joinedWords([...hashedFields].map((field) => PERSONAL_FIELD_LABELS[field]))}, scrambled`,
    );
  }
  if (plainFields.size > 0) {
    parts.push(
      `Your ${joinedWords([...plainFields].map((field) => PERSONAL_FIELD_LABELS[field]))}, as written`,
    );
  }
  return parts.length === 0 ? undefined : parts.join(". ");
}

/** Return the lines of what a list of events told one network. */
export function linesOfEvents(events: readonly AdEvent[]): string[] {
  const topStep = mostRevealingStep(events.map((event) => event.step));
  const topEvents = events.filter((event) => event.step === topStep);
  const topEvent = topEvents.find((event) => event.value !== undefined);
  const headline =
    topEvent?.value === undefined
      ? STEP_LABELS[topStep]
      : `${STEP_LABELS[topStep]} · ${moneyText(topEvent.value, topEvent.currency)}`;
  const otherSteps = STEPS_MOST_REVEALING_FIRST.filter(
    (step) =>
      step !== topStep &&
      step !== "visit" &&
      step !== "script" &&
      events.some((event) => event.step === step),
  );
  const orderId = events.find((event) => event.orderId !== undefined)?.orderId;
  const lines = [
    headline,
    otherSteps.length > 0
      ? `Also: ${joinedWords(otherSteps.map((step) => STEP_LABELS[step].toLowerCase()))}`
      : undefined,
    itemsLine(topEvents),
    orderId === undefined ? undefined : `Order number ${orderId}`,
    personalLine(events),
  ];
  return lines.filter((line): line is string => line !== undefined);
}

/** True when an entry is no part of an order: neither its page nor its event is past the cart. */
function isFromBrowsing(entry: ReceiptEntry): boolean {
  return !entry.isCheckoutPage && (!isBuyingStep(entry.event.step) || entry.event.step === "cart");
}

/** Return what each network was told, the most revealing first, then in the networks' own order. */
export function networkSummaries(entries: readonly ReceiptEntry[]): NetworkSummary[] {
  const summaries: Array<{ stepRank: number; summary: NetworkSummary }> = [];
  for (const networkId of NETWORK_IDS_IN_ORDER) {
    const allEntries = entries.filter((entry) => entry.event.networkId === networkId);
    if (allEntries.length === 0) {
      continue;
    }
    // What never arrived is told only when it is all there is: the network did not get it.
    const settledEntries = allEntries.filter((entry) => entry.status !== "failed");
    const networkEntries = settledEntries.length > 0 ? settledEntries : allEntries;
    const stopped = networkEntries.filter((entry) => entry.status === "stopped");
    const notStopped = networkEntries.filter((entry) => entry.status !== "stopped");
    const isPartlyStopped = stopped.length > 0 && notStopped.length > 0;
    const topStep = mostRevealingStep(networkEntries.map((entry) => entry.event.step));
    summaries.push({
      stepRank: STEPS_MOST_REVEALING_FIRST.indexOf(topStep),
      summary: {
        networkId,
        displayName: NETWORK_NAMES[networkId],
        statusLabel: statusLabelOf(networkEntries),
        isAllStopped: notStopped.length === 0,
        lines: linesOfEvents(
          (isPartlyStopped ? stopped : networkEntries).map((entry) => entry.event),
        ),
        ...(isPartlyStopped
          ? {
              sentLines: linesOfEvents(notStopped.map((entry) => entry.event)),
              isSentWhileBrowsing: notStopped.every(isFromBrowsing),
            }
          : {}),
      },
    });
  }
  return summaries
    .sort((first, second) => first.stepRank - second.stepRank)
    .map(({ summary }) => summary);
}

/** True when an entry says something about buying: by itself, or by the page it was sent from. */
function isAboutBuying(entry: ReceiptEntry): boolean {
  return (
    isBuyingStep(entry.event.step) ||
    (entry.isCheckoutPage && isBuyingStepAtCheckout(entry.event.step))
  );
}

/** Return "1 ad network" or "4 ad networks", or trackers when Google Analytics, no ad network, is one. */
function networkCountWords(summaries: readonly NetworkSummary[]): string {
  const hasAnalytics = summaries.some((summary) => summary.networkId === "google-analytics");
  const noun = hasAnalytics ? "tracker" : "ad network";
  return summaries.length === 1 ? `1 ${noun}` : `${summaries.length} ${noun}s`;
}

/** The badge's number and tooltip for a tab. */
export interface BadgeView {
  /** The number of networks told about this checkout, or "" for none. */
  readonly text: string;
  readonly title: string;
}

/** Return the badge for a receipt: networks told about buying, not about browsing. */
export function badgeView(receipt: TabReceipt | undefined): BadgeView {
  const summaries = networkSummaries((receipt?.entries ?? []).filter(isAboutBuying));
  if (summaries.length === 0) {
    return { text: "", title: "Checkout Snitch" };
  }
  const stoppedCount = summaries.filter((summary) => summary.isAllStopped).length;
  const partlyCount = summaries.filter((summary) => summary.sentLines !== undefined).length;
  const otherCount = summaries.length - stoppedCount - partlyCount;
  const outcomes = [
    stoppedCount > 0 ? `${stoppedCount} stopped` : undefined,
    partlyCount > 0 ? `${partlyCount} partly stopped` : undefined,
    otherCount > 0 ? `${otherCount} not stopped` : undefined,
  ].filter((outcome) => outcome !== undefined);
  return {
    text: String(summaries.length),
    title: `Checkout Snitch: ${networkCountWords(summaries)} tried to see your shopping on this tab. ${
      stoppedCount === summaries.length ? "All stopped" : outcomes.join(", ")
    }.`,
  };
}

/** True when a receipt holds a purchase. */
export function hasPurchase(receipt: TabReceipt | undefined): boolean {
  return purchaseEntries(receipt).length > 0;
}

/** True when the page that last sent something reported a purchase. */
export function hasPurchaseOnLastPage(receipt: TabReceipt | undefined): boolean {
  return purchaseEntries(receipt).some((entry) => entry.pageNumber === receipt?.pageNumber);
}

/**
 * Return the entries of the receipt's order: from its checkout up to the last page that reported
 * the purchase, without the browsing before it or after it.
 */
export function orderEntries(receipt: TabReceipt): ReceiptEntry[] {
  const lastOrderPage = Math.max(0, ...purchaseEntries(receipt).map((entry) => entry.pageNumber));
  return receipt.entries.filter(
    (entry) =>
      entry.pageNumber <= lastOrderPage && entry.event.step !== "cart" && isAboutBuying(entry),
  );
}

/**
 * Return the order-page note's sentence, about what the order page itself sent. `isStoppingHere` is
 * false with stopping off or the shop allowed: what was stopped then was another blocker's doing.
 */
export function orderNoteText(receipt: TabReceipt, isStoppingHere = true): string {
  const orderPages = new Set(purchaseEntries(receipt).map((entry) => entry.pageNumber));
  const summaries = networkSummaries(
    orderEntries(receipt).filter((entry) => orderPages.has(entry.pageNumber)),
  );
  const stopped = summaries.filter((summary) => summary.isAllStopped);
  const sent = summaries.filter(
    (summary) => !summary.isAllStopped && summary.statusLabel !== NEVER_ARRIVED_LABEL,
  );
  const stopper = isStoppingHere ? "Stopped" : "Another blocker stopped";
  if (sent.length === 0) {
    return stopped.length === 0
      ? "This page tried to tell ad networks about this order, but nothing arrived."
      : `${stopper} your browser telling ${networkCountWords(stopped)} about this order.`;
  }
  return stopped.length === 0
    ? `Your browser sent this order to ${networkCountWords(sent)}.`
    : `${stopper} ${networkCountWords(stopped)}. ${sent.length} still saw this order.`;
}

/** A saved receipt id: ASCII letters, digits, dots, underscores, or hyphens, 1 to 128 characters. */
const SAFE_RECEIPT_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Return the receipt id from a runtime message asking to open a receipt, or undefined when the
 * sender is not this extension or the message or receipt id is malformed.
 */
export function openReceiptIdFrom(
  message: unknown,
  senderId: string | undefined,
  runtimeId: string,
): string | undefined {
  if (runtimeId === "" || senderId !== runtimeId) {
    return undefined;
  }
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return undefined;
  }
  const candidate = message as { kind?: unknown; receiptId?: unknown };
  if (candidate.kind !== "open-receipt" || typeof candidate.receiptId !== "string") {
    return undefined;
  }
  return SAFE_RECEIPT_ID.test(candidate.receiptId) ? candidate.receiptId : undefined;
}
