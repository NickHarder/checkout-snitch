/**
 * Past receipts: one per purchase, kept in `chrome.storage.local` for 30 days, the newest 50.
 * Pure: the background worker reads and writes the list; this file builds and prunes it, and the
 * receipts page shows it.
 */
import {
  moneyText,
  type NetworkSummary,
  networkSummaries,
  orderEntries,
  type ReceiptEntry,
  type TabReceipt,
} from "./receipt.ts";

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

/**
 * Return a past receipt made from a tab's receipt, keeping only what concerns the order. A request
 * not yet settled is saved as sent, so a tab closed too soon never leaves a kinder answer than the
 * truth; settling it saves the receipt again.
 */
export function pastReceiptOf(
  receiptId: string,
  receipt: TabReceipt,
  timeMilliseconds: number,
): PastReceipt {
  const entries = orderEntries(receipt).map(
    (entry): ReceiptEntry => (entry.status === "sending" ? { ...entry, status: "sent" } : entry),
  );
  const purchaseWithValue = entries.find(
    (entry) => entry.event.step === "purchase" && entry.event.value !== undefined,
  )?.event;
  const base: PastReceipt = {
    id: receiptId,
    site: receipt.site,
    timeMilliseconds,
    networks: networkSummaries(entries),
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
 * Return a newest-first list cut to 50, the oldest of the shop with the most going first: one site
 * reporting made-up orders cannot push the others' receipts out.
 */
function cutToMost(receipts: readonly PastReceipt[]): PastReceipt[] {
  const kept = [...receipts];
  while (kept.length > MOST_PAST_RECEIPTS) {
    const countBySite = new Map<string, number>();
    for (const { site } of kept) {
      countBySite.set(site, (countBySite.get(site) ?? 0) + 1);
    }
    const mostPerSite = Math.max(...countBySite.values());
    kept.splice(
      kept.findLastIndex(({ site }) => countBySite.get(site) === mostPerSite),
      1,
    );
  }
  return kept;
}

/** Return the list as it may be kept: newest first, none older than 30 days, at most 50. */
export function keptPastReceipts(
  pastReceipts: readonly PastReceipt[],
  nowMilliseconds: number,
): PastReceipt[] {
  return cutToMost(
    pastReceipts
      .filter(
        (receipt) =>
          nowMilliseconds - receipt.timeMilliseconds <= PAST_RECEIPT_LIFETIME_MILLISECONDS,
      )
      .sort((first, second) => second.timeMilliseconds - first.timeMilliseconds),
  );
}

/** Return the list with a new receipt put in, pruned. */
export function pastReceiptsWith(
  pastReceipts: readonly PastReceipt[],
  receipt: PastReceipt,
  nowMilliseconds: number,
): PastReceipt[] {
  return keptPastReceipts([receipt, ...pastReceipts], nowMilliseconds);
}

/**
 * Return the list with a saved receipt brought up to date, keeping its first time. A receipt no
 * longer in the list was forgotten, and stays forgotten.
 */
export function pastReceiptsUpdated(
  pastReceipts: readonly PastReceipt[],
  receipt: PastReceipt,
): PastReceipt[] {
  return pastReceipts.map((candidate) =>
    candidate.id === receipt.id
      ? { ...receipt, timeMilliseconds: candidate.timeMilliseconds }
      : candidate,
  );
}

/** Return the list with forgotten receipts put back beside any saved since, pruned. */
export function pastReceiptsRestored(
  pastReceipts: readonly PastReceipt[],
  forgottenReceipts: readonly PastReceipt[],
  nowMilliseconds: number,
): PastReceipt[] {
  const presentIds = new Set(pastReceipts.map((receipt) => receipt.id));
  return keptPastReceipts(
    [...pastReceipts, ...forgottenReceipts.filter((receipt) => !presentIds.has(receipt.id))],
    nowMilliseconds,
  );
}
