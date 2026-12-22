/**
 * What the popup says, from the settings, the current tab's site and its receipt: the stop switch,
 * one card per network told something on this tab, the empty state, and whether this site is
 * allowed to send.
 */
import { type NetworkSummary, networkSummaries, type TabReceipt } from "./receipt.ts";
import { isSiteAllowed, type Settings } from "./settings.ts";

/** The popup, as its script draws it. */
export interface PopupView {
  readonly stopIsOn: boolean;
  readonly showOrderNote: boolean;
  /** The tab's site, or "" on a page that is not a website (a new tab, settings). */
  readonly site: string;
  readonly isSiteAllowed: boolean;
  /** False where the site's own switch would change nothing: off a website, or with stopping off. */
  readonly canAllowSite: boolean;
  /** One line under the site's own switch: when to use it, or what to do once it is on. */
  readonly allowNote: string;
  /** "On shop.example" or "On this page". */
  readonly tabHeading: string;
  readonly cards: readonly NetworkSummary[];
  /** Said when there are no cards. */
  readonly emptyText: string;
  /** One line under the switch, about what it does right now. */
  readonly switchNote: string;
}

/** Say why there are no cards. */
function emptyTextFor(site: string, wasOpenBefore: boolean): string {
  if (site === "") {
    return "Open a shop's page to see what it tells ad networks.";
  }
  return wasOpenBefore
    ? "Reload this page to see what it tells ad networks."
    : "Nothing sent from this tab to the eight trackers Checkout Snitch knows.";
}

/**
 * Say what the popup shows. `wasOpenBefore` is true for a tab opened before Checkout Snitch was
 * installed and not reloaded since.
 */
export function popupView(
  settings: Settings,
  site: string,
  receipt: TabReceipt | undefined,
  wasOpenBefore = false,
): PopupView {
  const siteIsAllowed = site !== "" && isSiteAllowed(site, settings.allowedSites);
  const entries = receipt !== undefined && receipt.site === site ? receipt.entries : [];
  const switchNote = !settings.stopIsOn
    ? "Off: Checkout Snitch only shows what is sent."
    : siteIsAllowed
      ? `${site} is allowed to send. Other shops are stopped.`
      : "Stops them on checkout and order pages.";
  return {
    stopIsOn: settings.stopIsOn,
    showOrderNote: settings.showOrderNote,
    site,
    isSiteAllowed: siteIsAllowed,
    canAllowSite: site !== "" && settings.stopIsOn,
    allowNote: siteIsAllowed
      ? "Reload the page if its checkout was stuck."
      : "Checkout stuck? Switch this on, then reload.",
    tabHeading: site === "" ? "On this page" : `On ${site}`,
    cards: networkSummaries(entries),
    emptyText: emptyTextFor(site, wasOpenBefore),
    switchNote,
  };
}
