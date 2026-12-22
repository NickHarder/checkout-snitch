/**
 * The pictures Checkout Snitch's store images and promo videos are made of, taken from the real,
 * built extension in Chromium on the made-up shop `store/demo-order.html` (no real shop's name or
 * look), with the ad networks' addresses answered locally: the order page before the extension
 * says anything, the order page with its note, the popup with every network stopped, the popup
 * with stopping off, and the order unfolded on the past receipts page.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, chromium, type Page, type Worker } from "playwright";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** The made-up shop's order-confirmation address. */
const ORDER_ADDRESS = "https://fernhill.example/checkouts/cn/abc123/thank_you";

/** How much larger than on the page the note's own picture is drawn. */
export const NOTE_ZOOM = 2;

/** Every picture the store images and videos use, each taken at twice its CSS pixels. */
export interface Shots {
  readonly orderPage: Buffer;
  readonly orderPageWithNote: Buffer;
  /** The note alone, drawn at `NOTE_ZOOM` times its size, to be shown large and stay sharp. */
  readonly note: Buffer;
  readonly popupStopped: Buffer;
  readonly popupSent: Buffer;
  readonly pastReceipt: Buffer;
}

/**
 * Where the popup's four network cards are in its picture, two and two, in CSS pixels, so a frame
 * can show them side by side at a size that reads. TikTok and Google Ads each leave out one line of
 * the made-up order, so the two pairs are the same height.
 */
export const POPUP_CARD_PAIRS = [
  { x: 6, y: 158, width: 308, height: 235 },
  { x: 6, y: 388, width: 308, height: 235 },
] as const;

/** Return the tab id of the open order page. */
async function orderTabId(worker: Worker): Promise<number> {
  return worker.evaluate(async (address) => {
    const [tab] = await chrome.tabs.query({ url: address });
    if (tab?.id === undefined) {
      throw new Error("no order tab");
    }
    return tab.id;
  }, ORDER_ADDRESS);
}

/** Open the order page in a tab sized for the frames, and wait for the receipt to settle. */
async function openOrder(
  context: BrowserContext,
  worker: Worker,
  settledWord: string,
): Promise<{ page: Page; tabId: number }> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1060, height: 640 });
  await page.goto(ORDER_ADDRESS);
  const tabId = await orderTabId(worker);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const popupStatuses = await worker.evaluate(async (id) => {
      const key = `receipt:${id}`;
      const stored = await chrome.storage.session.get(key);
      const receipt = stored[key] as { entries: { status: string }[] } | undefined;
      return receipt?.entries.map((entry) => entry.status) ?? [];
    }, tabId);
    if (popupStatuses.length >= 4 && popupStatuses.every((status) => status === settledWord)) {
      break;
    }
    await page.waitForTimeout(200);
  }
  return { page, tabId };
}

/** Take the popup about a tab, as Chrome draws it under the toolbar button. */
async function popupShot(
  context: BrowserContext,
  extensionId: string,
  tabId: number,
): Promise<Buffer> {
  const popupPage = await context.newPage();
  // Tall enough to need no scrolling, so the switch at the foot sits below the last card.
  await popupPage.setViewportSize({ width: 320, height: 1000 });
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
  await popupPage.locator(".card").first().waitFor();
  await popupPage.waitForTimeout(200);
  const shot = await popupPage.locator("body").screenshot();
  await popupPage.close();
  return shot;
}

/** Take every picture from the built extension. */
export async function takeShots(): Promise<Shots> {
  const extensionFolder = join(REPOSITORY_ROOT, "dist");
  const orderHtml = readFileSync(join(REPOSITORY_ROOT, "store/demo-order.html"), "utf8");
  const context = await chromium.launchPersistentContext(
    mkdtempSync(join(tmpdir(), "checkout-snitch-shots-")),
    {
      channel: "chromium",
      deviceScaleFactor: 2,
      colorScheme: "light",
      locale: "en-US",
      args: [
        `--disable-extensions-except=${extensionFolder}`,
        `--load-extension=${extensionFolder}`,
      ],
    },
  );
  try {
    await context.route("**/*", async (route) => {
      const address = route.request().url();
      if (address.startsWith("https://fernhill.example/")) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return route.fulfill({ contentType: "text/html", body: orderHtml });
      }
      return address.startsWith("chrome-extension://")
        ? route.continue()
        : route.fulfill({ status: 204, body: "" });
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    for (const page of context.pages()) {
      if (page.url().includes("welcome")) {
        await page.close();
      }
    }

    // Stopping off first: the page as a shopper sees it, and the popup saying every network was told.
    await worker.evaluate(() =>
      chrome.storage.local.set({ stopIsOn: false, showOrderNote: false }),
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    const sentOrder = await openOrder(context, worker, "sent");
    // As a narrow window, so the order fills the videos' opening and reads on a phone.
    await sentOrder.page.setViewportSize({ width: 600, height: 640 });
    const orderPage = await sentOrder.page.screenshot();
    const popupSent = await popupShot(context, extensionId, sentOrder.tabId);
    await sentOrder.page.close();

    // Stopping on: the note, and every network stopped.
    await worker.evaluate(() =>
      Promise.all([
        chrome.storage.local.set({ stopIsOn: true, showOrderNote: true }),
        chrome.storage.local.remove("pastReceipts"),
      ]),
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    const stoppedOrder = await openOrder(context, worker, "stopped");
    await stoppedOrder.page.locator("checkout-snitch-note").waitFor();
    await stoppedOrder.page.waitForTimeout(600);
    const orderPageWithNote = await stoppedOrder.page.screenshot();
    const popupStopped = await popupShot(context, extensionId, stoppedOrder.tabId);
    await stoppedOrder.page.evaluate((zoom) => {
      document.documentElement.style.setProperty("zoom", String(zoom));
    }, NOTE_ZOOM);
    await stoppedOrder.page.bringToFront();
    const note = await stoppedOrder.page.locator("checkout-snitch-note").screenshot();

    const receiptsPage = await context.newPage();
    await receiptsPage.setViewportSize({ width: 640, height: 1000 });
    await receiptsPage.goto(`chrome-extension://${extensionId}/receipts.html`);
    await receiptsPage.locator(".receipt summary").first().click();
    await receiptsPage.waitForTimeout(200);
    const pastReceipt = await receiptsPage.locator(".receipt").first().screenshot();
    return { orderPage, orderPageWithNote, note, popupStopped, popupSent, pastReceipt };
  } finally {
    await context.close();
  }
}
