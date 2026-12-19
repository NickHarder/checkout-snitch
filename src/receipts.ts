/**
 * The past receipts page: each saved purchase, newest first, folded to its shop, date, total and
 * which networks were stopped or sent; unfolded to what each network was told. "Forget all
 * receipts" deletes them at once and offers one undo instead of asking first.
 */
import { PAST_RECEIPTS_KEY, type PastReceipt, pastReceiptsFrom } from "./past-receipts.ts";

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
let forgottenReceipts: PastReceipt[] = [];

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
    chip.className = `chip ${network.isAllStopped ? "stopped" : network.statusLabel === "Sent" ? "sent" : ""}`;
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
    name.textContent = `${network.displayName} was told (${network.statusLabel.toLowerCase()})`;
    item.append(name);
    for (const line of network.lines) {
      const lineElement = document.createElement("span");
      lineElement.className = "line";
      lineElement.textContent = line;
      item.append(lineElement);
    }
    networkList.append(item);
  }
  details.append(summary, networkList);
  return details;
}

/** Read the receipts and draw them, opening the one the address names. */
async function draw(): Promise<void> {
  const stored = await chrome.storage.local.get(PAST_RECEIPTS_KEY);
  const pastReceipts = pastReceiptsFrom(stored[PAST_RECEIPTS_KEY]);
  receiptList.replaceChildren(...pastReceipts.map(receiptElement));
  emptyLine.hidden = pastReceipts.length > 0;
  forgetButton.hidden = pastReceipts.length === 0;
  forgetRow.hidden = pastReceipts.length === 0 && forgottenReceipts.length === 0;
  const namedId = decodeURIComponent(location.hash.slice(1));
  const named = namedId === "" ? null : document.getElementById(`receipt-${namedId}`);
  if (named instanceof HTMLDetailsElement) {
    named.open = true;
    named.scrollIntoView({ block: "center" });
  }
}

forgetButton.addEventListener("click", () => {
  void (async () => {
    const stored = await chrome.storage.local.get(PAST_RECEIPTS_KEY);
    forgottenReceipts = pastReceiptsFrom(stored[PAST_RECEIPTS_KEY]);
    await chrome.storage.local.remove(PAST_RECEIPTS_KEY);
    saidLine.textContent = "All receipts forgotten.";
    undoButton.hidden = false;
    await draw();
  })();
});

undoButton.addEventListener("click", () => {
  void (async () => {
    await chrome.storage.local.set({ [PAST_RECEIPTS_KEY]: forgottenReceipts });
    forgottenReceipts = [];
    undoButton.hidden = true;
    saidLine.textContent = "Receipts back.";
    await draw();
  })();
});

draw().catch((error: unknown) => {
  console.error("Checkout Snitch could not read past receipts:", error);
  emptyLine.hidden = false;
  emptyLine.textContent = "Couldn't read past receipts. Try reloading.";
});
