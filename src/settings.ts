/**
 * What the shopper can set, kept in `chrome.storage.local`: the stop switch (on unless turned off),
 * the order-page note (shown unless turned off), and the sites where Checkout Snitch only reads.
 */

/** Storage key of the stop switch. */
export const STOP_SWITCH_KEY = "stopIsOn";

/** Storage key of the order-page note's switch. */
export const ORDER_NOTE_KEY = "showOrderNote";

/** Storage key of the sites allowed to send. */
export const ALLOWED_SITES_KEY = "allowedSites";

/** The settings, read. */
export interface Settings {
  readonly stopIsOn: boolean;
  readonly showOrderNote: boolean;
  /** Sites without `www.`, such as `shop.example`. */
  readonly allowedSites: readonly string[];
}

/** Read the settings from what storage holds; anything missing or malformed takes its default. */
export function settingsFrom(stored: Readonly<Record<string, unknown>>): Settings {
  const allowedValue = stored[ALLOWED_SITES_KEY];
  return {
    stopIsOn: stored[STOP_SWITCH_KEY] !== false,
    showOrderNote: stored[ORDER_NOTE_KEY] !== false,
    allowedSites: Array.isArray(allowedValue)
      ? allowedValue.filter((site): site is string => typeof site === "string" && site !== "")
      : [],
  };
}

/** True when a site, or a site it is part of, is allowed: allowing `shop.example` covers `checkout.shop.example`. */
export function isSiteAllowed(site: string, allowedSites: readonly string[]): boolean {
  return allowedSites.some(
    (allowedSite) => site === allowedSite || site.endsWith(`.${allowedSite}`),
  );
}

/**
 * Return the allowed sites with one added or removed, sorted, without duplicates. Removing
 * `checkout.shop.example` also removes `shop.example`, whose entry is what allowed it.
 */
export function allowedSitesWith(
  allowedSites: readonly string[],
  site: string,
  isAllowed: boolean,
): string[] {
  return isAllowed
    ? [...new Set([...allowedSites, site])].sort()
    : allowedSites.filter((allowedSite) => !isSiteAllowed(site, [allowedSite])).sort();
}
