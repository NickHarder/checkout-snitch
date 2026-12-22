/**
 * The service worker. It reads every request a tab sends to a known ad network (never changing or
 * delaying one), keeps each tab's receipt in session storage, sets the badge, saves purchases to
 * past receipts, draws the order-page note, and keeps Chrome's stop rules in step with the
 * settings and with which tabs are on a checkout page.
 */

import type { AdEvent, NetworkId } from "./ad-event.ts";
import {
  type CheckoutTrail,
  isAfterCheckout,
  trailAfterMoveByHand,
  trailAfterPage,
} from "./after-checkout.ts";
import { isCheckoutAddress, siteOf } from "./checkout-address.ts";
import { ALL_MATCH_PATTERNS, networkOfScript, readAdRequest } from "./networks.ts";
import { drawOrderNote } from "./order-note.ts";
import {
  keptPastReceipts,
  PAST_RECEIPTS_KEY,
  type PastReceipt,
  pastReceiptOf,
  pastReceiptsFrom,
  pastReceiptsUpdated,
  pastReceiptsWith,
} from "./past-receipts.ts";
import {
  badgeView,
  type DeliveryStatus,
  hasPurchase,
  hasPurchaseOnLastPage,
  orderNoteText,
  receiptWithEntry,
  receiptWithStatus,
  type SendingPage,
  statusOfError,
  type TabReceipt,
} from "./receipt.ts";
import {
  ALLOWED_SITES_KEY,
  isSiteAllowed,
  ORDER_NOTE_KEY,
  type Settings,
  STOP_SWITCH_KEY,
  settingsFrom,
} from "./settings.ts";
import {
  allowedTabRules,
  checkoutTabRules,
  everywhereRules,
  type TabRule,
  tabRuleOf,
} from "./stop-rules.ts";
import { openedBeforeKey, receiptKey } from "./tab-keys.ts";

/** The family's raspberry, for the badge. */
const BADGE_COLOUR = "#8e1f57";

/** How long the order-page note waits for more requests before it is drawn or updated, in milliseconds. */
const ORDER_NOTE_DELAY_MILLISECONDS = 1200;

/** The most body text read from one request, in characters. */
const MOST_BODY_CHARACTERS = 262_144;

/** Storage work, one change at a time, so two requests never overwrite each other's entries. */
let storageQueue: Promise<void> = Promise.resolve();

/** Run storage work after the work before it, logging rather than dropping a failure. */
function inOrder(work: () => Promise<void>): void {
  storageQueue = storageQueue.then(work).catch((error: unknown) => {
    console.error("Checkout Snitch could not update a receipt:", error);
  });
}

/**
 * The settings as last read, so a navigation's stop rule never waits on storage twice. The reading
 * itself is kept, not its answer, so a change made meanwhile is never overwritten by an old answer.
 */
let settingsReading: Promise<Settings> | undefined;

/** Read the settings, from memory once they have been read. */
function readSettings(): Promise<Settings> {
  settingsReading ??= chrome.storage.local.get(null).then(settingsFrom);
  return settingsReading;
}

/** Read a tab's receipt. */
async function readReceipt(tabId: number): Promise<TabReceipt | undefined> {
  const key = receiptKey(tabId);
  const stored = await chrome.storage.session.get(key);
  return stored[key] as TabReceipt | undefined;
}

/** Show a receipt's badge on its tab. */
async function showBadge(tabId: number, receipt: TabReceipt | undefined): Promise<void> {
  const view = badgeView(receipt);
  try {
    await chrome.action.setBadgeText({ tabId, text: view.text });
    await chrome.action.setTitle({ tabId, title: view.title });
  } catch {
    // The tab closed while the request was settling; there is no badge to set.
  }
}

/** Read the past receipts, the ones past their 30 days left out. */
async function readPastReceipts(): Promise<PastReceipt[]> {
  const stored = await chrome.storage.local.get(PAST_RECEIPTS_KEY);
  return keptPastReceipts(pastReceiptsFrom(stored[PAST_RECEIPTS_KEY]), Date.now());
}

/** Drop past receipts older than 30 days from storage, writing only when there are some. */
async function prunePastReceipts(): Promise<void> {
  const stored = await chrome.storage.local.get(PAST_RECEIPTS_KEY);
  const storedReceipts = pastReceiptsFrom(stored[PAST_RECEIPTS_KEY]);
  const kept = keptPastReceipts(storedReceipts, Date.now());
  if (kept.length < storedReceipts.length) {
    await chrome.storage.local.set({ [PAST_RECEIPTS_KEY]: kept });
  }
}

/** Save a tab's order to past receipts, or bring its saved receipt up to date. */
async function savePastReceipt(tabId: number, receipt: TabReceipt): Promise<TabReceipt> {
  if (!hasPurchase(receipt)) {
    return receipt;
  }
  const nowMilliseconds = Date.now();
  const receiptId = receipt.pastReceiptId ?? `${tabId}-${nowMilliseconds}`;
  const pastReceipt = pastReceiptOf(receiptId, receipt, nowMilliseconds);
  const pastReceipts = await readPastReceipts();
  await chrome.storage.local.set({
    [PAST_RECEIPTS_KEY]:
      receipt.pastReceiptId === undefined
        ? pastReceiptsWith(pastReceipts, pastReceipt, nowMilliseconds)
        : pastReceiptsUpdated(pastReceipts, pastReceipt),
  });
  return { ...receipt, pastReceiptId: receiptId };
}

/** Store a tab's receipt, its badge and, outside incognito, its past receipt. */
async function storeReceipt(
  tab: chrome.tabs.Tab,
  tabId: number,
  receipt: TabReceipt,
): Promise<void> {
  const savedReceipt = tab.incognito ? receipt : await savePastReceipt(tabId, receipt);
  await chrome.storage.session.set({ [receiptKey(tabId)]: savedReceipt });
  await showBadge(tabId, savedReceipt);
}

/** Read a tab, or undefined once it has closed. */
async function readTab(tabId: number): Promise<chrome.tabs.Tab | undefined> {
  try {
    return await chrome.tabs.get(tabId);
  } catch {
    return undefined;
  }
}

/**
 * Tabs on their way to another page, whose stop rules are the next page's to decide, by how many
 * navigations are under way: a second click starts one before the first is given up.
 */
const leavingTabs = new Map<number, number>();

/** Tab-rule changes, one at a time, so two never pick the same new rule id. */
let ruleQueue: Promise<void> = Promise.resolve();

/**
 * Set what a tab's rules do. A tab whose requests are being stopped goes on stopping them rather
 * than take a rule in `stopOutlasts`: its last page may still be sending.
 */
function setTabRule(
  tabId: number,
  wantedRule: TabRule,
  stopOutlasts: readonly TabRule[] = [],
): Promise<void> {
  const change = ruleQueue.then(async () => {
    const sessionRules = await chrome.declarativeNetRequest.getSessionRules();
    const tabRules = sessionRules.filter((rule) => rule.condition.tabIds?.includes(tabId) === true);
    const presentRule = tabRuleOf(tabRules);
    if (
      presentRule === wantedRule ||
      (presentRule === "stop" && stopOutlasts.includes(wantedRule))
    ) {
      return;
    }
    const firstFreeId = Math.max(0, ...sessionRules.map((rule) => rule.id)) + 1;
    const newRules: Record<TabRule, chrome.declarativeNetRequest.Rule[]> = {
      stop: checkoutTabRules(tabId, firstFreeId),
      allow: allowedTabRules(tabId, firstFreeId),
      none: [],
    };
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: tabRules.map((rule) => rule.id),
      addRules: newRules[wantedRule],
    });
  });
  ruleQueue = change.catch(() => undefined);
  return change;
}

/** Where the tabs' checkout trails are kept, so they outlast the worker's sleep. */
const CHECKOUT_TRAILS_KEY = "checkout-trails";

/** Each tab's checkout trail by tab id, read from session storage once and kept in memory. */
let trailsReading: Promise<Map<number, CheckoutTrail>> | undefined;

/** Read the checkout trails, from memory once they have been read. */
function readTrails(): Promise<Map<number, CheckoutTrail>> {
  trailsReading ??= chrome.storage.session
    .get(CHECKOUT_TRAILS_KEY)
    .then(
      (stored) =>
        new Map((stored[CHECKOUT_TRAILS_KEY] ?? []) as Array<readonly [number, CheckoutTrail]>),
    );
  return trailsReading;
}

/** Keep a tab's checkout trail, or forget it. */
async function setTrail(tabId: number, trail: CheckoutTrail | undefined): Promise<void> {
  const trails = await readTrails();
  if (trails.get(tabId) === trail) {
    return;
  }
  if (trail === undefined) {
    trails.delete(tabId);
  } else {
    trails.set(tabId, trail);
  }
  await chrome.storage.session.set({ [CHECKOUT_TRAILS_KEY]: [...trails] });
}

/** True when a page is a checkout or order page: by its address, or by the way the tab came to it. */
async function isCheckoutPageOf(tabId: number, address: string): Promise<boolean> {
  return (
    isCheckoutAddress(address) ||
    isAfterCheckout((await readTrails()).get(tabId), address, Date.now())
  );
}

/** Return what the settings ask of a tab at an address. */
async function tabRuleFor(tabId: number, address: string): Promise<TabRule> {
  const settings = await readSettings();
  if (!settings.stopIsOn) {
    return "none";
  }
  if (isSiteAllowed(siteOf(address), settings.allowedSites)) {
    return "allow";
  }
  return (await isCheckoutPageOf(tabId, address)) ? "stop" : "none";
}

/** Ready a tab for the page it is going to, before that page can send anything. */
async function prepareTab(tabId: number, address: string): Promise<void> {
  const wantedRule = await tabRuleFor(tabId, address);
  if (wantedRule !== "none") {
    await setTabRule(tabId, wantedRule, ["allow"]);
  }
}

/** Bring a tab's rules in line with the page now in it. Taking stop rules off waits for the page. */
async function followPage(tabId: number, address: string, isMovedByHand: boolean): Promise<void> {
  const earlierTrail = (await readTrails()).get(tabId);
  const trail = trailAfterPage(
    isMovedByHand ? trailAfterMoveByHand(earlierTrail, address) : earlierTrail,
    address,
    Date.now(),
  );
  await setTrail(tabId, trail);
  await setTabRule(tabId, await tabRuleFor(tabId, address), ["none"]);
}

/**
 * Ready a tab for the page a redirect sends it to. A checkout address that only redirects, a shop's
 * `/checkout` that leads to a checkout service, still marks that shop as one being bought from.
 */
async function followRedirect(tabId: number, address: string, nextAddress: string): Promise<void> {
  if (isCheckoutAddress(address)) {
    await setTrail(tabId, trailAfterPage((await readTrails()).get(tabId), address, Date.now()));
  }
  await prepareTab(tabId, nextAddress);
}

/** Log a stop rule that could not be set; the everywhere rules still hold. */
function logRuleError(error: unknown): void {
  console.error("Checkout Snitch could not set a tab's stop rule:", error);
}

/** Bring every rule in line with the settings: the everywhere rules, and each open tab's rule. */
async function syncAllRules(): Promise<void> {
  const settings = await readSettings();
  const existingDynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existingDynamicRules.map((rule) => rule.id),
    addRules: settings.stopIsOn ? everywhereRules(settings.allowedSites) : [],
  });
  // Each tab's rules are changed in place, by the address it has now: a tab may be loading a page
  // meanwhile, and the rule that page was just given must not be lost.
  for (const { id: tabId } of await chrome.tabs.query({})) {
    const address = tabId === undefined ? undefined : (await readTab(tabId))?.url;
    if (tabId !== undefined && address !== undefined) {
      const isMoving = settings.stopIsOn && leavingTabs.has(tabId);
      await setTabRule(tabId, await tabRuleFor(tabId, address), isMoving ? ["none"] : []);
    }
  }
}

/** Tabs whose note is about to be drawn or updated. */
const tabsAwaitingNote = new Set<number>();

/** Draw or update a tab's order-page note once its requests have had time to settle. */
function showOrderNoteSoon(tabId: number): void {
  if (tabsAwaitingNote.has(tabId)) {
    return;
  }
  tabsAwaitingNote.add(tabId);
  setTimeout(() => {
    tabsAwaitingNote.delete(tabId);
    inOrder(() => showOrderNote(tabId));
  }, ORDER_NOTE_DELAY_MILLISECONDS);
}

/** Draw or update the order-page note on a tab, if the shopper wants it. */
async function showOrderNote(tabId: number): Promise<void> {
  const [settings, receipt] = await Promise.all([readSettings(), readReceipt(tabId)]);
  if (!settings.showOrderNote || receipt === undefined || !hasPurchaseOnLastPage(receipt)) {
    return;
  }
  const isStoppingHere = settings.stopIsOn && !isSiteAllowed(receipt.site, settings.allowedSites);
  try {
    await chrome.scripting.executeScript({
      target: { tabId, documentIds: [receipt.documentId] },
      func: drawOrderNote,
      args: [orderNoteText(receipt, isStoppingHere), receipt.pastReceiptId ?? ""],
    });
  } catch {
    // The page closed, or is one Chrome keeps extensions out of; the popup still has the receipt.
  }
}

/** Read a request's body as text or form fields. */
function bodyOf(requestBody: chrome.webRequest.OnBeforeRequestDetails["requestBody"]): {
  formFields?: Record<string, string[]>;
  bodyText?: string;
} {
  const decoder = new TextDecoder();
  if (requestBody?.formData !== undefined) {
    const formFields: Record<string, string[]> = {};
    for (const [name, values] of Object.entries(requestBody.formData)) {
      formFields[name] = values.map((value) =>
        typeof value === "string" ? value : decoder.decode(value),
      );
    }
    return { formFields };
  }
  const rawParts = requestBody?.raw ?? [];
  if (rawParts.length === 0) {
    return {};
  }
  const bodyText = rawParts
    .map((part) => (part.bytes === undefined ? "" : decoder.decode(part.bytes)))
    .join("")
    .slice(0, MOST_BODY_CHARACTERS);
  return { bodyText };
}

/** What a request tells the receipt: which tab and page sent it, and the events it carried. */
interface SeenEvents {
  readonly tabId: number;
  readonly requestId: string;
  /** The frame that sent it; 0 is the page itself. */
  readonly frameId: number;
  /** The document that sent it, when Chrome says. */
  readonly documentId: string | undefined;
  readonly events: readonly AdEvent[];
  readonly status: DeliveryStatus;
}

/**
 * Return the page a request belongs to, or undefined when that page is gone and has no receipt.
 * Asked of Chrome rather than followed through navigation events, which can arrive after the new
 * page's first requests.
 */
async function sendingPage(
  seen: SeenEvents,
  receipt: TabReceipt | undefined,
): Promise<(SendingPage & { isCheckoutPage: boolean }) | undefined> {
  const openPage = await chrome.webNavigation.getFrame({ tabId: seen.tabId, frameId: 0 });
  const isFromOpenPage =
    seen.frameId !== 0 || seen.documentId === undefined || seen.documentId === openPage?.documentId;
  if (openPage != null && isFromOpenPage) {
    const site = siteOf(openPage.url);
    return site === ""
      ? undefined
      : {
          site,
          documentId: openPage.documentId,
          isCheckoutPage: await isCheckoutPageOf(seen.tabId, openPage.url),
        };
  }
  // A last request from the page just left goes on that page's receipt, if it still has one.
  return receipt !== undefined && receipt.documentId === seen.documentId
    ? {
        site: receipt.site,
        documentId: receipt.documentId,
        isCheckoutPage: receipt.entries.at(-1)?.isCheckoutPage === true,
      }
    : undefined;
}

/** Write a request's events into its tab's receipt, and act on a purchase. */
async function recordEvents(seen: SeenEvents): Promise<void> {
  const { tabId, requestId, status } = seen;
  const earlierReceipt = await readReceipt(tabId);
  const [tab, page] = await Promise.all([readTab(tabId), sendingPage(seen, earlierReceipt)]);
  if (tab === undefined || page === undefined) {
    return;
  }
  const { site, documentId, isCheckoutPage } = page;
  let receipt = earlierReceipt;
  for (const event of seen.events) {
    if (event.step === "script" && !isCheckoutPage) {
      continue;
    }
    receipt = receiptWithEntry(
      receipt,
      { site, documentId },
      { requestId, timeMilliseconds: Date.now(), event, status, isCheckoutPage },
    );
  }
  if (receipt === undefined || receipt === earlierReceipt) {
    return;
  }
  await storeReceipt(tab, tabId, receipt);
  if (hasPurchaseOnLastPage(receipt)) {
    const settings = await readSettings();
    if (settings.stopIsOn && !isSiteAllowed(site, settings.allowedSites)) {
      await setTabRule(tabId, "stop");
    }
    showOrderNoteSoon(tabId);
  }
}

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) {
      return undefined;
    }
    const events = readAdRequest({
      url: details.url,
      method: details.method,
      ...bodyOf(details.requestBody),
    });
    if (events.length > 0) {
      const { tabId, requestId, frameId, documentId } = details;
      inOrder(() =>
        recordEvents({ tabId, requestId, frameId, documentId, events, status: "sending" }),
      );
    }
    return undefined;
  },
  { urls: [...ALL_MATCH_PATTERNS] },
  ["requestBody"],
);

/** Settle a request's status in its tab's receipt. */
function settle(tabId: number, requestId: string, status: DeliveryStatus): void {
  if (tabId < 0) {
    return;
  }
  inOrder(async () => {
    const receipt = await readReceipt(tabId);
    const isWaiting = receipt?.entries.some(
      (entry) => entry.requestId === requestId && entry.status === "sending",
    );
    const tab = isWaiting === true ? await readTab(tabId) : undefined;
    if (receipt !== undefined && tab !== undefined) {
      await storeReceipt(tab, tabId, receiptWithStatus(receipt, requestId, status));
      if (hasPurchaseOnLastPage(receipt)) {
        showOrderNoteSoon(tabId);
      }
    }
  });
}

chrome.webRequest.onCompleted.addListener(
  (details) => {
    settle(details.tabId, details.requestId, "sent");
  },
  { urls: [...ALL_MATCH_PATTERNS] },
);

chrome.webRequest.onBeforeRedirect.addListener(
  (details) => {
    // Chrome's own step from http to https is a redirect too, but nothing has been sent yet.
    if (!details.statusLine.includes("Internal Redirect")) {
      settle(details.tabId, details.requestId, "sent");
    }
  },
  { urls: [...ALL_MATCH_PATTERNS] },
);

/** The event a network's own script stands for when it was stopped before it could send any. */
function stoppedScriptEvent(networkId: NetworkId): AdEvent {
  return { networkId, eventName: "script", step: "script", items: [], personalFields: [] };
}

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    const { tabId, requestId, frameId, documentId, url } = details;
    const status = statusOfError(details.error);
    settle(tabId, requestId, status);
    const isScript = details.type === "script" || /\.js(?:$|\?)/.test(url);
    const networkId = isScript && status === "stopped" ? networkOfScript(url) : undefined;
    if (
      tabId >= 0 &&
      networkId !== undefined &&
      readAdRequest({ url, method: "GET" }).length === 0
    ) {
      const events = [stoppedScriptEvent(networkId)];
      inOrder(() => recordEvents({ tabId, requestId, frameId, documentId, events, status }));
    }
  },
  { urls: [...ALL_MATCH_PATTERNS] },
);

/** Tabs loading a checkout page ahead of a click, which already sends while the page before shows. */
const tabsPreparingCheckout = new Set<number>();

/** Chrome's names for the ways a shopper, not a page, sends a tab somewhere. */
const HAND_MADE_TRANSITIONS: ReadonlySet<string> = new Set([
  "auto_bookmark",
  "generated",
  "keyword",
  "typed",
]);

/** How long after the back or forward button a tab's stop rules are looked at, in milliseconds. */
const BACK_BUTTON_DELAY_MILLISECONDS = 1000;

/** Take a tab's stop rules off once its page has loaded and nothing calls for them. */
async function settleTabRule(tabId: number, documentId: string): Promise<void> {
  // Read the address now: a page may have moved to its checkout without loading a new page.
  const address = (await readTab(tabId))?.url;
  const receipt = await readReceipt(tabId);
  const isOrderPage = receipt?.documentId === documentId && hasPurchaseOnLastPage(receipt);
  const isStopNeeded = isOrderPage || leavingTabs.has(tabId) || tabsPreparingCheckout.has(tabId);
  if (address !== undefined) {
    await setTabRule(tabId, await tabRuleFor(tabId, address), isStopNeeded ? ["none"] : []);
  }
}

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  const { tabId, url } = details;
  // Not queued behind receipt work: the rule has to be in place before the page sends anything.
  // The page being left keeps its rule until the next one has loaded, for its last requests.
  if (details.frameId === 0) {
    leavingTabs.set(tabId, (leavingTabs.get(tabId) ?? 0) + 1);
    prepareTab(tabId, url).catch(logRuleError);
  } else if (details.documentLifecycle === "prerender" && details.parentFrameId === -1) {
    if (isCheckoutAddress(url)) {
      tabsPreparingCheckout.add(tabId);
    }
    prepareTab(tabId, url).catch(logRuleError);
  }
});

// A cart or a payment provider that sends the tab on to a checkout or order page: the redirect names
// that page a round trip before it arrives, where waiting for the page itself could be too late.
chrome.webRequest.onBeforeRedirect.addListener(
  ({ tabId, url, redirectUrl }) => {
    if (tabId >= 0) {
      followRedirect(tabId, url, redirectUrl).catch(logRuleError);
    }
  },
  { urls: ["<all_urls>"], types: ["main_frame"] },
);

chrome.webNavigation.onErrorOccurred.addListener((details) => {
  if (details.frameId === 0) {
    const { tabId } = details;
    const navigationsLeft = (leavingTabs.get(tabId) ?? 1) - 1;
    if (navigationsLeft > 0) {
      leavingTabs.set(tabId, navigationsLeft);
      return;
    }
    leavingTabs.delete(tabId);
    // The tab stays where it was, a download for one, so the page it is on decides again.
    inOrder(async () => {
      const page = await chrome.webNavigation.getFrame({ tabId, frameId: 0 });
      if (page != null && !leavingTabs.has(tabId)) {
        await settleTabRule(tabId, page.documentId);
      }
    });
  }
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId === 0) {
    followPage(details.tabId, details.url, false).catch(logRuleError);
  }
});

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) {
    return;
  }
  const { tabId, url, documentId } = details;
  leavingTabs.delete(tabId);
  tabsPreparingCheckout.delete(tabId);
  // The address asked for may have led elsewhere: a cart that redirects to its checkout.
  const isMovedByHand =
    details.transitionQualifiers.includes("forward_back") ||
    HAND_MADE_TRANSITIONS.has(details.transitionType);
  followPage(tabId, url, isMovedByHand).catch(logRuleError);
  if (details.transitionQualifiers.includes("forward_back")) {
    // A page brought back whole does not load again, so nothing else would take the rules off.
    setTimeout(() => {
      inOrder(() => settleTabRule(tabId, documentId));
    }, BACK_BUTTON_DELAY_MILLISECONDS);
  }
  inOrder(async () => {
    const receipt = await readReceipt(tabId);
    await chrome.storage.session.remove(openedBeforeKey(tabId));
    if (receipt === undefined) {
      return;
    }
    if (receipt.site === siteOf(url)) {
      // Chrome clears a tab's badge as its page changes.
      await showBadge(tabId, receipt);
    } else {
      await chrome.storage.session.remove(receiptKey(tabId));
      await showBadge(tabId, undefined);
    }
  });
});

chrome.webNavigation.onDOMContentLoaded.addListener((details) => {
  if (details.frameId === 0) {
    inOrder(() => settleTabRule(details.tabId, details.documentId));
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  leavingTabs.delete(tabId);
  tabsPreparingCheckout.delete(tabId);
  inOrder(async () => {
    await chrome.storage.session.remove([receiptKey(tabId), openedBeforeKey(tabId)]);
    await setTabRule(tabId, "none");
    await setTrail(tabId, undefined);
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === "local" &&
    (STOP_SWITCH_KEY in changes || ALLOWED_SITES_KEY in changes || ORDER_NOTE_KEY in changes)
  ) {
    settingsReading = undefined;
  }
  if (areaName === "local" && (STOP_SWITCH_KEY in changes || ALLOWED_SITES_KEY in changes)) {
    inOrder(syncAllRules);
  }
});

/**
 * Mark the tabs open before the extension was installed: what they sent was not seen, so the popup
 * asks for a reload in place of saying that nothing was sent.
 */
async function markTabsOpenedBefore(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  await chrome.storage.session.set(
    Object.fromEntries(
      tabs.flatMap((tab) => (tab.id === undefined ? [] : [[openedBeforeKey(tab.id), true]])),
    ),
  );
}

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  const request = message as { kind?: unknown; receiptId?: unknown };
  if (
    request.kind === "open-receipt" &&
    typeof request.receiptId === "string" &&
    sender.tab !== undefined
  ) {
    void chrome.tabs.create({
      url: chrome.runtime.getURL(`receipts.html#${encodeURIComponent(request.receiptId)}`),
      index: (sender.tab.index ?? 0) + 1,
    });
  }
  return undefined;
});

inOrder(prunePastReceipts);
void chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOUR });
void chrome.action.setBadgeTextColor({ color: "#ffffff" });

chrome.runtime.onInstalled.addListener((details) => {
  inOrder(syncAllRules);
  if (details.reason === "install") {
    inOrder(markTabsOpenedBefore);
    void chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  }
});

chrome.runtime.onStartup.addListener(() => {
  inOrder(syncAllRules);
});
