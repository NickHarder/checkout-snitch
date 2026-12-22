/**
 * The keys `chrome.storage.session` holds for each tab, shared by the worker and the popup.
 */

/** Return the session-storage key of a tab's receipt. */
export function receiptKey(tabId: number): string {
  return `receipt:${tabId}`;
}

/** Return the session-storage key that marks a tab opened before Checkout Snitch was installed. */
export function openedBeforeKey(tabId: number): string {
  return `openedBefore:${tabId}`;
}
