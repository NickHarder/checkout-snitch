/**
 * Past receipts: one per purchase, kept in `chrome.storage.local` for 30 days, the newest 50.
 * Pure: the background worker reads and writes the list; this file builds and prunes it, and the
 * receipts page shows it.
 */
import { isCheckoutStep } from "./ad-event.ts";
import { moneyText, type NetworkSummary, networkSummaries, type TabReceipt } from "./receipt.ts";

/** Storage key of the list. */
export const PAST_RECEIPTS_KEY = "pastReceipts";

/** The newest this many are kept. */
export const MOST_PAST_RECEIPTS = 50;

/** Kept this long, in milliseconds: 30 days. */
export const PAST_RECEIPT_LIFETIME_MILLISECONDS = 30 * 24 * 60 * 60 * 1000;

/** One saved receipt: the shop, when, the total, and what each network was told. */
export interface PastReceipt {
  readonly id: string;
  readonly site: string;
  readonly timeMilliseconds: number;
  /** The order's total as the shop reported it, written out: "$41.99". */
  readonly totalText?: string;
  readonly networks: readonly NetworkSummary[];
}

/** Return a past receipt made from a tab's receipt, keeping only what concerns buying. */
export function pastReceiptOf(
  receiptId: string,
  receipt: TabReceipt,
  timeMilliseconds: number,
): PastReceipt {
  const checkoutEntries = receipt.entries.filter((entry) => isCheckoutStep(entry.event.step));
  const purchaseWithValue = checkoutEntries.find(
    (entry) => entry.event.step === "purchase" && entry.event.value !== undefined,
  )?.event;
  const base: PastReceipt = {
    id: receiptId,
    site: receipt.site,
    timeMilliseconds,
    networks: networkSummaries(checkoutEntries),
  };
  return purchaseWithValue?.value === undefined
    ? base
    : { ...base, totalText: moneyText(purchaseWithValue.value, purchaseWithValue.currency) };
}

/** Read the list from storage, dropping anything malformed. */
export function pastReceiptsFrom(stored: unknown): PastReceipt[] {
  if (!Array.isArray(stored)) {
    return [];
  }
  return stored.filter(
    (candidate): candidate is PastReceipt =>
      typeof candidate === "object" &&
      candidate !== null &&
      typeof (candidate as PastReceipt).id === "string" &&
      typeof (candidate as PastReceipt).site === "string" &&
      typeof (candidate as PastReceipt).timeMilliseconds === "number" &&
      Array.isArray((candidate as PastReceipt).networks),
  );
}

/**
 * Return the list with a receipt put in (replacing one with the same id, keeping its first time),
 * newest first, without receipts older than 30 days, at most 50.
 */
export function pastReceiptsWith(
  pastReceipts: readonly PastReceipt[],
  receipt: PastReceipt,
  nowMilliseconds: number,
): PastReceipt[] {
  const earlier = pastReceipts.find((candidate) => candidate.id === receipt.id);
  const placed =
    earlier === undefined ? receipt : { ...receipt, timeMilliseconds: earlier.timeMilliseconds };
  return [placed, ...pastReceipts.filter((candidate) => candidate.id !== receipt.id)]
    .filter(
      (candidate) =>
        nowMilliseconds - candidate.timeMilliseconds <= PAST_RECEIPT_LIFETIME_MILLISECONDS,
    )
    .sort((first, second) => second.timeMilliseconds - first.timeMilliseconds)
    .slice(0, MOST_PAST_RECEIPTS);
}
