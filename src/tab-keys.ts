/**
 * The keys of each tab's receipt in `chrome.storage.session`, shared by the worker and the popup.
 */

/** Return the session-storage key of a tab's receipt. */
export function receiptKey(tabId: number): string {
  return `receipt:${tabId}`;
}
