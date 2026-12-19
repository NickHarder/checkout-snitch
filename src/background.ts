/**
 * The service worker. It reads every request a tab sends to a known ad network (never changing or
 * delaying one), keeps each tab's receipt in session storage, sets the badge, saves purchases to
 * past receipts, draws the order-page note, and keeps Chrome's stop rules in step with the
 * settings and with which tabs are on a checkout page.
 */
import { isCheckoutAddress, siteOf } from "./checkout-address.ts";
import { ALL_MATCH_PATTERNS, readAdRequest } from "./networks.ts";
import { drawOrderNote } from "./order-note.ts";
import {
  PAST_RECEIPTS_KEY,
  pastReceiptOf,
  pastReceiptsFrom,
  pastReceiptsWith,
} from "./past-receipts.ts";
import {
  badgeView,
  type DeliveryStatus,
  hasPurchase,
  orderNoteText,
  receiptWithEntry,
  receiptWithStatus,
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
import { checkoutTabRules, everywhereRules } from "./stop-rules.ts";
import { receiptKey } from "./tab-keys.ts";

/** The family's raspberry, for the badge. */
const BADGE_COLOUR = "#8e1f57";

/** How long after a purchase the note waits for the other networks' requests, in milliseconds. */
const ORDER_NOTE_DELAY_MILLISECONDS = 1500;

/** The most body text read from one request, in characters. */
const MOST_BODY_CHARACTERS = 65_536;

/** Storage work, one change at a time, so two requests never overwrite each other's entries. */
let storageQueue: Promise<void> = Promise.resolve();

/** Run storage work after the work before it, logging rather than dropping a failure. */
function inOrder(work: () => Promise<void>): void {
  storageQueue = storageQueue.then(work).catch((error: unknown) => {
    console.error("Checkout Snitch could not update a receipt:", error);
  });
}

/** The settings as last read, so a navigation's stop rule never waits on storage twice. */
let cachedSettings: Settings | undefined;

/** Read the settings, from memory once they have been read. */
async function readSettings(): Promise<Settings> {
  cachedSettings ??= settingsFrom(await chrome.storage.local.get(null));
  return cachedSettings;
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

/** Save a tab's purchase to past receipts, creating its id on the first purchase. */
async function savePastReceipt(tabId: number, receipt: TabReceipt): Promise<TabReceipt> {
  if (!hasPurchase(receipt)) {
    return receipt;
  }
  const nowMilliseconds = Date.now();
  const receiptId = receipt.pastReceiptId ?? `${tabId}-${nowMilliseconds}`;
  const stored = await chrome.storage.local.get(PAST_RECEIPTS_KEY);
  const pastReceipts = pastReceiptsWith(
    pastReceiptsFrom(stored[PAST_RECEIPTS_KEY]),
    pastReceiptOf(receiptId, receipt, nowMilliseconds),
    nowMilliseconds,
  );
  await chrome.storage.local.set({ [PAST_RECEIPTS_KEY]: pastReceipts });
  return receipt.pastReceiptId === undefined ? { ...receipt, pastReceiptId: receiptId } : receipt;
}

/** Store a tab's receipt, its badge and its past receipt. */
async function storeReceipt(tabId: number, receipt: TabReceipt): Promise<TabReceipt> {
  const savedReceipt = await savePastReceipt(tabId, receipt);
  await chrome.storage.session.set({ [receiptKey(tabId)]: savedReceipt });
  await showBadge(tabId, savedReceipt);
  return savedReceipt;
}

/** Tab-rule changes, one at a time, so two never pick the same new rule id. */
let ruleQueue: Promise<void> = Promise.resolve();

/** Put the stop rules on a tab, or take them off. */
function setCheckoutTabRule(tabId: number, isStopping: boolean): Promise<void> {
  const change = ruleQueue.then(async () => {
    const sessionRules = await chrome.declarativeNetRequest.getSessionRules();
    const tabRuleIds = sessionRules
      .filter((rule) => rule.condition.tabIds?.includes(tabId) === true)
      .map((rule) => rule.id);
    const isAlreadyStopping = tabRuleIds.length > 0;
    if (isAlreadyStopping === isStopping) {
      return;
    }
    const firstFreeId = Math.max(0, ...sessionRules.map((rule) => rule.id)) + 1;
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: tabRuleIds,
      addRules: isStopping ? checkoutTabRules(tabId, firstFreeId) : [],
    });
  });
  ruleQueue = change.catch(() => undefined);
  return change;
}

/** Decide a tab's stop rule from the address it is going to. */
async function followTabAddress(tabId: number, address: string): Promise<void> {
  const settings = await readSettings();
  const isStopping =
    settings.stopIsOn &&
    isCheckoutAddress(address) &&
    !isSiteAllowed(siteOf(address), settings.allowedSites);
  await setCheckoutTabRule(tabId, isStopping);
}

/** Bring every rule in line with the settings: the everywhere rules, and each open tab's rule. */
async function syncAllRules(): Promise<void> {
  const settings = await readSettings();
  const existingDynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existingDynamicRules.map((rule) => rule.id),
    addRules: settings.stopIsOn ? everywhereRules(settings.allowedSites) : [],
  });
  const existingSessionRules = await chrome.declarativeNetRequest.getSessionRules();
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: existingSessionRules.map((rule) => rule.id),
  });
  for (const tab of await chrome.tabs.query({})) {
    if (tab.id !== undefined && tab.url !== undefined) {
      await followTabAddress(tab.id, tab.url);
    }
  }
}

/** Draw or update the order-page note on a tab, if the shopper wants it. */
async function showOrderNote(tabId: number): Promise<void> {
  const [settings, receipt] = await Promise.all([readSettings(), readReceipt(tabId)]);
  if (!settings.showOrderNote || receipt === undefined || receipt.pastReceiptId === undefined) {
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: drawOrderNote,
      args: [orderNoteText(receipt), receipt.pastReceiptId],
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

/** Return the site a request's page belongs to: its tab's address, else the request's initiator. */
async function siteOfTab(tabId: number, initiator: string | undefined): Promise<string> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.url !== undefined && tab.url !== "") {
      return siteOf(tab.url);
    }
  } catch {
    // The tab is gone; fall back to the request's own initiator.
  }
  return siteOf(initiator ?? "");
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
    if (events.length === 0) {
      return undefined;
    }
    const timeMilliseconds = Date.now();
    inOrder(async () => {
      const site = await siteOfTab(details.tabId, details.initiator);
      const earlierReceipt = await readReceipt(details.tabId);
      const hadPurchase = hasPurchase(earlierReceipt) && earlierReceipt?.site === site;
      let receipt = earlierReceipt;
      for (const [eventIndex, event] of events.entries()) {
        receipt = receiptWithEntry(receipt, site, {
          requestId: details.requestId,
          timeMilliseconds: timeMilliseconds + eventIndex,
          event,
          status: "sending",
        });
      }
      if (receipt === undefined) {
        return;
      }
      await storeReceipt(details.tabId, receipt);
      if (!hadPurchase && hasPurchase(receipt)) {
        const settings = await readSettings();
        if (settings.stopIsOn && !isSiteAllowed(site, settings.allowedSites)) {
          await setCheckoutTabRule(details.tabId, true);
        }
        setTimeout(() => {
          void showOrderNote(details.tabId);
        }, ORDER_NOTE_DELAY_MILLISECONDS);
      }
    });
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
    if (receipt === undefined || !receipt.entries.some((entry) => entry.requestId === requestId)) {
      return;
    }
    await storeReceipt(tabId, receiptWithStatus(receipt, requestId, status));
  });
}

chrome.webRequest.onCompleted.addListener(
  (details) => {
    settle(details.tabId, details.requestId, "sent");
  },
  { urls: [...ALL_MATCH_PATTERNS] },
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    settle(
      details.tabId,
      details.requestId,
      details.error === "net::ERR_BLOCKED_BY_CLIENT" ? "stopped" : "failed",
    );
  },
  { urls: [...ALL_MATCH_PATTERNS] },
);

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  // Not queued behind receipt work: the rule has to be in place before the page sends anything.
  if (details.frameId === 0) {
    followTabAddress(details.tabId, details.url).catch((error: unknown) => {
      console.error("Checkout Snitch could not set a tab's stop rule:", error);
    });
  }
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId === 0) {
    inOrder(() => followTabAddress(details.tabId, details.url));
  }
});

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) {
    return;
  }
  inOrder(async () => {
    const receipt = await readReceipt(details.tabId);
    if (receipt !== undefined && receipt.site !== siteOf(details.url)) {
      await chrome.storage.session.remove(receiptKey(details.tabId));
      await showBadge(details.tabId, undefined);
      return;
    }
    await showBadge(details.tabId, receipt);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  inOrder(async () => {
    await chrome.storage.session.remove(receiptKey(tabId));
    await setCheckoutTabRule(tabId, false);
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === "local" &&
    (STOP_SWITCH_KEY in changes || ALLOWED_SITES_KEY in changes || ORDER_NOTE_KEY in changes)
  ) {
    cachedSettings = undefined;
  }
  if (areaName === "local" && (STOP_SWITCH_KEY in changes || ALLOWED_SITES_KEY in changes)) {
    inOrder(syncAllRules);
  }
});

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

void chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOUR });
void chrome.action.setBadgeTextColor({ color: "#ffffff" });

chrome.runtime.onInstalled.addListener((details) => {
  inOrder(syncAllRules);
  if (details.reason === "install") {
    void chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  }
});

chrome.runtime.onStartup.addListener(() => {
  inOrder(syncAllRules);
});
