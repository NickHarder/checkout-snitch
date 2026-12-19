/**
 * Checkout Snitch end to end: the built extension in Chromium, on a made-up shop served in place
 * of a real one, with the ad networks' addresses answered locally. A product page's events are
 * read and let through; an order-confirmation page's purchase is stopped at all four networks, the
 * badge says 4, the popup shows each receipt, the note appears, and the purchase is saved to past
 * receipts; allowing the site lets the next order through. Every extension page passes axe in
 * light and dark mode.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, chromium, type Page, type Worker } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** axe-core's script, run in each extension page for the accessibility checks. */
const AXE_SOURCE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** The built extension. */
const BUILT_EXTENSION_FOLDER = join(import.meta.dirname, "..", "dist");

/** The made-up shop's pages. */
const STORE_FOLDER = join(import.meta.dirname, "..", "store");

/** The order-confirmation address, in Shopify's shape. */
const ORDER_ADDRESS = "https://shop.example/checkouts/cn/abc123/thank_you";

/** A product page's address. */
const PRODUCT_ADDRESS = "https://shop.example/products/blue-mug";

/** Every network collection host the made-up pages send to, answered with an empty 204. */
const NETWORK_ADDRESSES = [
  "https://www.facebook.com/**",
  "https://analytics.tiktok.com/**",
  "https://www.googleadservices.com/**",
  "https://ct.pinterest.com/**",
];

/** How many requests reached each network's (local) server. */
const deliveredCounts = new Map<string, number>();

let context: BrowserContext;
let worker: Worker;
let extensionId: string;

beforeAll(async () => {
  const profileFolder = mkdtempSync(join(tmpdir(), "checkout-snitch-profile-"));
  context = await chromium.launchPersistentContext(profileFolder, {
    channel: "chromium",
    locale: "en-US",
    args: [
      `--disable-extensions-except=${BUILT_EXTENSION_FOLDER}`,
      `--load-extension=${BUILT_EXTENSION_FOLDER}`,
    ],
  });
  await context.route("https://shop.example/**", async (route) => {
    // A real shop's page takes a network round trip; a page served instantly would race the rule
    // Chrome sets for the tab as the navigation starts.
    await new Promise((resolve) => setTimeout(resolve, 150));
    const pageFile = route.request().url().includes("/products/")
      ? "demo-product.html"
      : "demo-order.html";
    return route.fulfill({
      contentType: "text/html",
      body: readFileSync(join(STORE_FOLDER, pageFile), "utf8"),
    });
  });
  for (const address of NETWORK_ADDRESSES) {
    await context.route(address, (route) => {
      const host = new URL(route.request().url()).hostname;
      deliveredCounts.set(host, (deliveredCounts.get(host) ?? 0) + 1);
      return route.fulfill({ status: 204, body: "" });
    });
  }
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  extensionId = new URL(worker.url()).host;
  // The welcome page opens on install; wait for it, then close it.
  const welcome =
    context.pages().find((page) => page.url().endsWith("welcome.html")) ??
    (await context.waitForEvent("page"));
  await welcome.close();
});

afterAll(async () => {
  await context.close();
});

/** Return the tab id Chrome gave a page, found by its address. */
async function tabIdOf(address: string): Promise<number> {
  return worker.evaluate(async (wantedAddress) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((candidate) => candidate.url === wantedAddress);
    return tab?.id ?? -1;
  }, address);
}

/** Wait until a tab's badge reads some text, and return it. */
async function badgeOnceSettled(tabId: number, expectedText: string): Promise<string> {
  await expect
    .poll(() => worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId), {
      timeout: 10_000,
    })
    .toBe(expectedText);
  return expectedText;
}

/** Open the popup as a page about a tab, and return its cards' words once settled. */
async function popupCards(
  tabId: number,
  settledWord: string,
  cardCount: number,
): Promise<{ popup: Page; cards: string[] }> {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
  await expect
    .poll(() => popup.locator(".card .status").allTextContents(), { timeout: 10_000 })
    .toEqual(Array.from({ length: cardCount }, () => settledWord));
  const cards = (await popup.locator(".card").allInnerTexts()).map((text) =>
    text.replace(/\s+/g, " ").trim(),
  );
  return { popup, cards };
}

/** Run axe on a page and return its violations. */
async function axeViolations(page: Page): Promise<string[]> {
  await page.evaluate(AXE_SOURCE);
  return (await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } })
      .axe;
    const result = await axe.run();
    return result.violations.map((violation) => {
      const { id, nodes } = violation as { id: string; nodes: Array<{ target: string[] }> };
      return `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`;
    });
  })) as string[];
}

describe("Checkout Snitch, end to end", () => {
  it("reads a product page's events and lets them through", async () => {
    const page = await context.newPage();
    await page.goto(PRODUCT_ADDRESS);
    const tabId = await tabIdOf(PRODUCT_ADDRESS);
    await badgeOnceSettled(tabId, "1");
    const { popup, cards } = await popupCards(tabId, "Sent", 1);
    expect(cards[0]).toContain("Meta");
    expect(cards[0]).toContain("Added to cart · $18.00");
    expect(cards[0]).toContain("Also: viewed a product");
    expect(cards[0]).toContain("1 item: Blue mug");
    await popup.close();
    await page.close();
  });

  it("stops an order's purchase at every network, and says what each was told", async () => {
    deliveredCounts.clear();
    const page = await context.newPage();
    await page.goto(ORDER_ADDRESS);
    const tabId = await tabIdOf(ORDER_ADDRESS);
    await badgeOnceSettled(tabId, "4");
    const { popup, cards } = await popupCards(tabId, "Stopped", 4);
    const metaCard = cards.find((card) => card.startsWith("Meta"));
    expect(metaCard).toBe(
      "Meta Stopped Purchase · $41.99 2 items: Blue mug, Tea towel Order number 10432 Your email, scrambled",
    );
    expect(cards.map((card) => card.split(" Stopped")[0]).sort()).toEqual([
      "Google Ads",
      "Meta",
      "Pinterest",
      "TikTok",
    ]);
    expect([...deliveredCounts.values()].reduce((sum, count) => sum + count, 0)).toBe(0);
    await popup.close();

    const note = page.locator("checkout-snitch-note");
    await expect.poll(() => note.count(), { timeout: 10_000 }).toBe(1);

    const receipts = await context.newPage();
    await receipts.goto(`chrome-extension://${extensionId}/receipts.html`);
    await expect.poll(() => receipts.locator(".receipt").count(), { timeout: 10_000 }).toBe(1);
    const summary =
      (await receipts.locator(".receipt summary").innerText())?.replace(/\s+/g, " ") ?? "";
    expect(summary).toContain("shop.example");
    expect(summary).toContain("$41.99");
    expect(summary).toContain("Meta: Stopped");
    await receipts.close();
    await page.close();
  });

  it("lets an allowed site's order through, and says so", async () => {
    await worker.evaluate(() => chrome.storage.local.set({ allowedSites: ["shop.example"] }));
    await expect
      .poll(() =>
        worker.evaluate(
          async () =>
            (await chrome.declarativeNetRequest.getDynamicRules())[0]?.condition
              .excludedInitiatorDomains,
        ),
      )
      .toEqual(["shop.example"]);
    deliveredCounts.clear();
    const page = await context.newPage();
    await page.goto(ORDER_ADDRESS);
    const tabId = await tabIdOf(ORDER_ADDRESS);
    await badgeOnceSettled(tabId, "4");
    const { popup } = await popupCards(tabId, "Sent", 4);
    expect(await popup.locator("#allow-switch").getAttribute("aria-checked")).toBe("true");
    expect(deliveredCounts.size).toBe(4);
    await popup.close();
    await page.close();
    await worker.evaluate(() => chrome.storage.local.set({ allowedSites: [] }));
  });

  for (const pageName of ["popup", "receipts", "welcome", "privacy"]) {
    it(`has no accessibility violations axe can find on the ${pageName} page, light and dark`, async () => {
      for (const colorScheme of ["light", "dark"] as const) {
        const page = await context.newPage();
        await page.emulateMedia({ colorScheme });
        await page.goto(`chrome-extension://${extensionId}/${pageName}.html`);
        await page.waitForLoadState("load");
        const violations = await axeViolations(page);
        expect(violations, `${pageName} (${colorScheme}): ${violations.join("; ")}`).toEqual([]);
        await page.close();
      }
    });
  }
});
