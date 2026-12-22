/**
 * The past receipts page: each saved purchase, newest first, folded to its shop, date, total and
 * which networks were stopped or sent; unfolded to what each network was told. Forgetting one
 * receipt, or all of them, happens at once and offers one undo instead of asking first.
 */
import {
  keptPastReceipts,
  PAST_RECEIPTS_KEY,
  type PastReceipt,
  pastReceiptsFrom,
  pastReceiptsRestored,
} from "./past-receipts.ts";
import { statusClassName, summaryLineElements } from "./summary-lines.ts";

/** Thrown when the page lacks an element its script draws into. */
class PageElementMissingError extends Error {
  override readonly name = "PageElementMissingError";
}

/** Return the page's element with this id, of the expected kind. */
function pageElement<ElementKind extends HTMLElement>(
  elementId: string,
  elementKind: new () => ElementKind,
): ElementKind {
  const element = document.getElementById(elementId);
  if (!(element instanceof elementKind)) {
    throw new PageElementMissingError(`receipts.html has no #${elementId}: rebuild the extension.`);
  }
  return element;
}

const receiptList = pageElement("receipts", HTMLDivElement);
const emptyLine = pageElement("empty", HTMLParagraphElement);
const forgetRow = pageElement("forget-row", HTMLDivElement);
const forgetButton = pageElement("forget", HTMLButtonElement);
const undoButton = pageElement("undo", HTMLButtonElement);
const saidLine = pageElement("said", HTMLSpanElement);

/** The receipts just forgotten, kept until the page closes so Undo can put them back. */
let forgottenReceipts: readonly PastReceipt[] = [];

/** Read the receipts still within their 30 days. */
async function readPastReceipts(): Promise<PastReceipt[]> {
  const stored = await chrome.storage.local.get(PAST_RECEIPTS_KEY);
  return keptPastReceipts(pastReceiptsFrom(stored[PAST_RECEIPTS_KEY]), Date.now());
}

/** Forget the receipts a test picks, say so, and offer to undo it. */
async function forget(isForgotten: (receipt: PastReceipt) => boolean, said: string): Promise<void> {
  const pastReceipts = await readPastReceipts();
  forgottenReceipts = pastReceipts.filter(isForgotten);
  await chrome.storage.local.set({
    [PAST_RECEIPTS_KEY]: pastReceipts.filter((receipt) => !isForgotten(receipt)),
  });
  saidLine.textContent = said;
  undoButton.hidden = false;
  undoButton.focus();
}

/** Write a time as a shopper reads it: "Dec 19, 2026, 6:40 AM". */
function whenText(timeMilliseconds: number): string {
  return new Date(timeMilliseconds).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Build one receipt's folded element. */
function receiptElement(receipt: PastReceipt): HTMLDetailsElement {
  const details = document.createElement("details");
  details.className = "receipt";
  details.id = `receipt-${receipt.id}`;
  const summary = document.createElement("summary");
  const shop = document.createElement("span");
  shop.className = "shop";
  shop.textContent = receipt.site;
  const when = document.createElement("span");
  when.className = "when";
  when.textContent = whenText(receipt.timeMilliseconds);
  summary.append(shop, when);
  if (receipt.totalText !== undefined) {
    const total = document.createElement("span");
    total.className = "total";
    total.textContent = receipt.totalText;
    summary.append(total);
  }
  const chips = document.createElement("span");
  chips.className = "chips";
  for (const network of receipt.networks) {
    const chip = document.createElement("span");
    chip.className = `chip ${statusClassName(network)}`;
    chip.textContent = `${network.displayName}: ${network.statusLabel}`;
    chips.append(chip);
  }
  summary.append(chips);
  const networkList = document.createElement("ul");
  networkList.className = "networks";
  for (const network of receipt.networks) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "line name";
    name.textContent = `${network.displayName}: ${network.statusLabel}`;
    item.append(name, ...summaryLineElements(network));
    networkList.append(item);
  }
  const forgetOneButton = document.createElement("button");
  forgetOneButton.type = "button";
  forgetOneButton.className = "forget-one";
  forgetOneButton.textContent = "Forget this receipt";
  forgetOneButton.addEventListener("click", () => {
    void forget(
      (candidate) => candidate.id === receipt.id,
      `Receipt from ${receipt.site} forgotten.`,
    );
  });
  details.append(summary, networkList, forgetOneButton);
  return details;
}

/** The receipts as last drawn, so a change that alters nothing shown leaves the page alone. */
let drawnText = "";

/** Read the receipts and draw them, leaving open the ones the reader had opened. */
async function draw(): Promise<void> {
  const pastReceipts = await readPastReceipts();
  const pastReceiptsText = JSON.stringify(pastReceipts);
  if (pastReceiptsText !== drawnText) {
    drawnText = pastReceiptsText;
    const openIds = new Set(
      [...receiptList.querySelectorAll("details[open]")].map((details) => details.id),
    );
    receiptList.replaceChildren(...pastReceipts.map(receiptElement));
    for (const details of receiptList.querySelectorAll("details")) {
      details.open = openIds.has(details.id);
    }
  }
  emptyLine.hidden = pastReceipts.length > 0;
  forgetButton.hidden = pastReceipts.length === 0;
  forgetRow.hidden = pastReceipts.length === 0 && forgottenReceipts.length === 0;
}

/** Open the receipt the address names, which is how the order-page note links here. */
function openNamedReceipt(): void {
  const named = document.getElementById(`receipt-${decodeURIComponent(location.hash.slice(1))}`);
  if (named instanceof HTMLDetailsElement) {
    named.open = true;
    named.scrollIntoView({ block: "center" });
  }
}

/** Say on the page that the receipts could not be read. */
function showReadError(error: unknown): void {
  console.error("Checkout Snitch could not read past receipts:", error);
  emptyLine.hidden = false;
  emptyLine.textContent = "Couldn't read past receipts. Try reloading.";
}

forgetButton.addEventListener("click", () => {
  void forget(() => true, "All receipts forgotten.");
});

undoButton.addEventListener("click", () => {
  void (async () => {
    const restored = pastReceiptsRestored(await readPastReceipts(), forgottenReceipts, Date.now());
    const wordForThem = forgottenReceipts.length === 1 ? "Receipt" : "Receipts";
    await chrome.storage.local.set({ [PAST_RECEIPTS_KEY]: restored });
    forgottenReceipts = [];
    undoButton.hidden = true;
    saidLine.textContent = `${wordForThem} back.`;
    forgetButton.hidden = false;
    forgetButton.focus();
  })();
});

chrome.storage.onChanged.addListener((changes) => {
  if (PAST_RECEIPTS_KEY in changes) {
    draw().catch(showReadError);
  }
});

draw().then(openNamedReceipt).catch(showReadError);
