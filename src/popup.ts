/**
 * The toolbar popup: the stop switch, what this tab told each ad network, and the site's own
 * switches. What it says comes from `popup-view.ts`; this file reads storage and draws.
 */
import { siteOf } from "./checkout-address.ts";
import { popupView } from "./popup-view.ts";
import type { NetworkSummary, TabReceipt } from "./receipt.ts";
import {
  ALLOWED_SITES_KEY,
  allowedSitesWith,
  ORDER_NOTE_KEY,
  STOP_SWITCH_KEY,
  settingsFrom,
} from "./settings.ts";
import { statusClassName, summaryLineElements } from "./summary-lines.ts";
import { openedBeforeKey, receiptKey } from "./tab-keys.ts";

/** Thrown when the popup's page lacks an element its script draws into. */
class PopupElementMissingError extends Error {
  override readonly name = "PopupElementMissingError";
}

/** Return the popup's element with this id, of the expected kind. */
function popupElement<ElementKind extends HTMLElement>(
  elementId: string,
  elementKind: new () => ElementKind,
): ElementKind {
  const element = document.getElementById(elementId);
  if (!(element instanceof elementKind)) {
    throw new PopupElementMissingError(`popup.html has no #${elementId}: rebuild the extension.`);
  }
  return element;
}

const stopSwitch = popupElement("stop-switch", HTMLButtonElement);
const switchNote = popupElement("switch-note", HTMLParagraphElement);
const tabHeading = popupElement("tab-heading", HTMLHeadingElement);
const cardList = popupElement("cards", HTMLUListElement);
const emptyLine = popupElement("empty", HTMLParagraphElement);
const allowRow = popupElement("allow-row", HTMLElement);
const allowLabel = popupElement("allow-label", HTMLSpanElement);
const allowNote = popupElement("allow-note", HTMLParagraphElement);
const allowSwitch = popupElement("allow-switch", HTMLButtonElement);
const noteSwitch = popupElement("note-switch", HTMLButtonElement);
const saidLine = popupElement("said", HTMLParagraphElement);

/** Show a switch's state in its words and its `aria-checked`. */
function showSwitch(switchButton: HTMLButtonElement, isOn: boolean): void {
  switchButton.textContent = isOn ? "On" : "Off";
  switchButton.setAttribute("aria-checked", isOn ? "true" : "false");
}

/**
 * Return the tab the popup is about: the active tab, or the one `?tab=<id>` names, which lets the
 * past-receipts tools and the end-to-end test open the popup as a page about a given tab.
 */
async function activeTab(): Promise<{ tabId: number | undefined; site: string }> {
  const namedTabId = Number(new URLSearchParams(location.search).get("tab"));
  const [tab] =
    Number.isInteger(namedTabId) && namedTabId > 0
      ? [await chrome.tabs.get(namedTabId)]
      : await chrome.tabs.query({ active: true, currentWindow: true });
  return { tabId: tab?.id, site: tab?.url === undefined ? "" : siteOf(tab.url) };
}

/** The site the popup was opened on, once read. */
let currentSite = "";

/** Build one network's card. */
function cardElement(card: NetworkSummary): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "card";
  const head = document.createElement("div");
  head.className = "card-head";
  const network = document.createElement("span");
  network.className = "network";
  network.textContent = card.displayName;
  const status = document.createElement("span");
  status.className = `status ${statusClassName(card)}`;
  status.textContent = card.statusLabel;
  head.append(network, status);
  item.append(head, ...summaryLineElements(card));
  return item;
}

/** Read storage and draw the popup. */
async function draw(): Promise<void> {
  const { tabId, site } = await activeTab();
  currentSite = site;
  const settings = settingsFrom(await chrome.storage.local.get(null));
  const receiptAt = receiptKey(tabId ?? -1);
  const openedBeforeAt = openedBeforeKey(tabId ?? -1);
  const storedSession = await chrome.storage.session.get([receiptAt, openedBeforeAt]);
  const view = popupView(
    settings,
    site,
    storedSession[receiptAt] as TabReceipt | undefined,
    storedSession[openedBeforeAt] === true,
  );
  showSwitch(stopSwitch, view.stopIsOn);
  switchNote.textContent = view.switchNote;
  tabHeading.textContent = view.tabHeading;
  cardList.replaceChildren(...view.cards.map(cardElement));
  emptyLine.textContent = view.emptyText;
  emptyLine.hidden = view.cards.length > 0;
  allowRow.hidden = !view.canAllowSite;
  allowLabel.textContent = `Allow ${view.site} to send`;
  allowNote.textContent = view.allowNote;
  showSwitch(allowSwitch, view.isSiteAllowed);
  showSwitch(noteSwitch, view.showOrderNote);
}

stopSwitch.addEventListener("click", () => {
  const turnOn = stopSwitch.getAttribute("aria-checked") !== "true";
  void chrome.storage.local.set({ [STOP_SWITCH_KEY]: turnOn }).then(async () => {
    saidLine.textContent = turnOn
      ? "Stopping is on."
      : "Stopping is off. Checkout Snitch only shows what is sent.";
    await draw();
  });
});

allowSwitch.addEventListener("click", () => {
  const allow = allowSwitch.getAttribute("aria-checked") !== "true";
  void (async () => {
    const settings = settingsFrom(await chrome.storage.local.get(ALLOWED_SITES_KEY));
    await chrome.storage.local.set({
      [ALLOWED_SITES_KEY]: allowedSitesWith(settings.allowedSites, currentSite, allow),
    });
    saidLine.textContent = allow
      ? `${currentSite} can send to ad networks. Reload the page if it was stuck.`
      : `${currentSite} is stopped again.`;
    await draw();
  })();
});

noteSwitch.addEventListener("click", () => {
  const turnOn = noteSwitch.getAttribute("aria-checked") !== "true";
  void chrome.storage.local.set({ [ORDER_NOTE_KEY]: turnOn }).then(async () => {
    saidLine.textContent = turnOn
      ? "The note will show on order pages."
      : "No note on order pages.";
    await draw();
  });
});

draw().catch((error: unknown) => {
  console.error("Checkout Snitch could not read this tab's receipt:", error);
  emptyLine.hidden = false;
  emptyLine.textContent = "Couldn't read this tab's receipt. Try reopening.";
});

chrome.storage.onChanged.addListener(() => {
  void draw().catch((error: unknown) => {
    console.error("Checkout Snitch could not redraw the popup:", error);
  });
});
