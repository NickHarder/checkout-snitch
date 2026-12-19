/**
 * A tab's receipt: every event its pages sent to an ad network while on one site, and whether each
 * was stopped. Pure: the background worker keeps receipts in `chrome.storage.session`; this file
 * adds to them and says what they mean, in the words the popup, the badge and the order-page note
 * show.
 */
import {
  type AdEvent,
  isCheckoutStep,
  type NetworkId,
  type PersonalField,
  type ShoppingStep,
  STEPS_MOST_REVEALING_FIRST,
} from "./ad-event.ts";
import { AD_NETWORKS, networkById } from "./networks.ts";

/** What happened to one request: still on its way, stopped by a rule, delivered, or lost. */
export type DeliveryStatus = "sending" | "stopped" | "sent" | "failed";

/** One event of the receipt, with the request that carried it. */
export interface ReceiptEntry {
  readonly requestId: string;
  readonly timeMilliseconds: number;
  readonly event: AdEvent;
  readonly status: DeliveryStatus;
}

/** A tab's receipt for one site. */
export interface TabReceipt {
  readonly site: string;
  readonly entries: readonly ReceiptEntry[];
  /** The past receipt this tab's purchase is saved as, once there is one. */
  readonly pastReceiptId?: string;
}

/** At most this many entries are kept per tab; the oldest go first. */
export const MOST_ENTRIES_PER_TAB = 200;

/** The words for each step, as the receipt's headline. */
const STEP_LABELS: Readonly<Record<ShoppingStep, string>> = {
  purchase: "Purchase",
  payment: "Added payment details",
  checkout: "Started checkout",
  cart: "Added to cart",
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
  birthday: "birthday",
  "customer-id": "customer number",
};

/** What one network was told, ready to show. */
export interface NetworkSummary {
  readonly networkId: NetworkId;
  readonly displayName: string;
  /** "Stopped", "Sent", "Partly stopped", "Sending" or "Didn't arrive". */
  readonly statusLabel: string;
  readonly isAllStopped: boolean;
  readonly mostRevealingStep: ShoppingStep;
  /** Plain lines, the headline first: "Purchase · $41.99", "2 items: Blue mug, Tea towel". */
  readonly lines: readonly string[];
}

/** Return a receipt with an entry added, starting afresh when the site changed. */
export function receiptWithEntry(
  receipt: TabReceipt | undefined,
  site: string,
  entry: ReceiptEntry,
): TabReceipt {
  const isSameSite = receipt !== undefined && receipt.site === site;
  const earlierEntries = isSameSite ? receipt.entries : [];
  const entries = [...earlierEntries, entry].slice(-MOST_ENTRIES_PER_TAB);
  return isSameSite && receipt.pastReceiptId !== undefined
    ? { site, entries, pastReceiptId: receipt.pastReceiptId }
    : { site, entries };
}

/**
 * Return a receipt with one request's status settled. "sending" never overwrites a settled status,
 * and a stop is never undone by a later report.
 */
export function receiptWithStatus(
  receipt: TabReceipt,
  requestId: string,
  status: DeliveryStatus,
): TabReceipt {
  return {
    ...receipt,
    entries: receipt.entries.map((entry) =>
      entry.requestId === requestId && entry.status !== "stopped" && status !== "sending"
        ? { ...entry, status }
        : entry,
    ),
  };
}

/** Write an amount in its currency, or the number alone when the currency is unknown. */
export function moneyText(value: number, currency: string | undefined): string {
  if (currency === undefined) {
    return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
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

/** Return the status label for a network's entries. */
function statusLabelOf(entries: readonly ReceiptEntry[]): string {
  const statuses = new Set(entries.map((entry) => entry.status));
  if (statuses.has("sent")) {
    return statuses.has("stopped") ? "Partly stopped" : "Sent";
  }
  if (statuses.has("stopped")) {
    return "Stopped";
  }
  return statuses.has("sending") ? "Sending" : "Didn't arrive";
}

/** Return the items line: names when the events named them, else a count of product codes. */
function itemsLine(events: readonly AdEvent[]): string | undefined {
  const names = new Set<string>();
  const ids = new Set<string>();
  let largestCount = 0;
  for (const event of events) {
    for (const item of event.items) {
      if (item.name !== undefined) {
        names.add(item.name);
      } else if (item.id !== undefined) {
        ids.add(item.id);
      }
    }
    largestCount = Math.max(largestCount, event.itemCount ?? 0);
  }
  const itemCount = Math.max(largestCount, names.size + ids.size);
  if (itemCount === 0) {
    return undefined;
  }
  const countWords = `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
  if (names.size > 0) {
    const shownNames = [...names].slice(0, 3);
    const moreText = names.size > 3 ? ` and ${names.size - 3} more` : "";
    return `${countWords}: ${shownNames.join(", ")}${moreText}`;
  }
  return ids.size > 0 ? `${countWords}, by product code` : countWords;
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
  const topEvent =
    events.find((event) => event.step === topStep && event.value !== undefined) ??
    events.find((event) => event.step === topStep);
  const headline =
    topEvent?.value === undefined
      ? STEP_LABELS[topStep]
      : `${STEP_LABELS[topStep]} · ${moneyText(topEvent.value, topEvent.currency)}`;
  const otherSteps = STEPS_MOST_REVEALING_FIRST.filter(
    (step) => step !== topStep && step !== "visit" && events.some((event) => event.step === step),
  );
  const orderId = events.find((event) => event.orderId !== undefined)?.orderId;
  const lines = [
    headline,
    otherSteps.length > 0
      ? `Also: ${joinedWords(otherSteps.map((step) => STEP_LABELS[step].toLowerCase()))}`
      : undefined,
    itemsLine(events),
    orderId === undefined ? undefined : `Order number ${orderId}`,
    personalLine(events),
  ];
  return lines.filter((line): line is string => line !== undefined);
}

/** Return what each network was told, in the networks list's order, most revealing first within ties. */
export function networkSummaries(entries: readonly ReceiptEntry[]): NetworkSummary[] {
  const summaries: NetworkSummary[] = [];
  for (const network of AD_NETWORKS) {
    const networkEntries = entries.filter((entry) => entry.event.networkId === network.id);
    if (networkEntries.length === 0) {
      continue;
    }
    const events = networkEntries.map((entry) => entry.event);
    summaries.push({
      networkId: network.id,
      displayName: networkById(network.id).displayName,
      statusLabel: statusLabelOf(networkEntries),
      isAllStopped: networkEntries.every((entry) => entry.status === "stopped"),
      mostRevealingStep: mostRevealingStep(events.map((event) => event.step)),
      lines: linesOfEvents(events),
    });
  }
  return summaries.sort(
    (first, second) =>
      STEPS_MOST_REVEALING_FIRST.indexOf(first.mostRevealingStep) -
      STEPS_MOST_REVEALING_FIRST.indexOf(second.mostRevealingStep),
  );
}

/** The badge's number and tooltip for a tab. */
export interface BadgeView {
  /** The number of networks told about this checkout, or "" for none. */
  readonly text: string;
  readonly title: string;
}

/** Return the badge for a receipt: networks told about buying, not about browsing. */
export function badgeView(receipt: TabReceipt | undefined): BadgeView {
  const checkoutEntries = (receipt?.entries ?? []).filter((entry) =>
    isCheckoutStep(entry.event.step),
  );
  const summaries = networkSummaries(checkoutEntries);
  if (summaries.length === 0) {
    return {
      text: "",
      title: "Checkout Snitch: no ad network was told about your shopping on this tab.",
    };
  }
  const stoppedCount = summaries.filter((summary) => summary.isAllStopped).length;
  const networkWords = summaries.length === 1 ? "1 ad network" : `${summaries.length} ad networks`;
  const stoppedWords =
    stoppedCount === summaries.length
      ? "All stopped."
      : `${stoppedCount} stopped, ${summaries.length - stoppedCount} not.`;
  return {
    text: String(summaries.length),
    title: `Checkout Snitch: ${networkWords} tried to see your shopping on this tab. ${stoppedWords}`,
  };
}

/** True when a receipt holds a purchase. */
export function hasPurchase(receipt: TabReceipt | undefined): boolean {
  return (receipt?.entries ?? []).some((entry) => entry.event.step === "purchase");
}

/** The order-page note's sentence, from the purchase's networks. */
export function orderNoteText(receipt: TabReceipt): string {
  const summaries = networkSummaries(
    receipt.entries.filter((entry) => isCheckoutStep(entry.event.step)),
  );
  const stoppedCount = summaries.filter((summary) => summary.isAllStopped).length;
  const sentCount = summaries.length - stoppedCount;
  const networkWords = (count: number): string =>
    count === 1 ? "1 ad network" : `${count} ad networks`;
  if (sentCount === 0) {
    return `Checkout Snitch stopped ${networkWords(stoppedCount)} from seeing this order.`;
  }
  if (stoppedCount === 0) {
    return `This order was sent to ${networkWords(sentCount)}.`;
  }
  return `Checkout Snitch stopped ${networkWords(stoppedCount)}; ${sentCount} still saw this order.`;
}
