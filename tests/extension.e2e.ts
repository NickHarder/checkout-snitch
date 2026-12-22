/**
 * Checkout Snitch end to end: the built extension in Chromium, on a made-up shop served in place
 * of a real one, with the ad networks' addresses answered locally. A product page's events are
 * read and let through; an order-confirmation page's purchase is stopped at all four networks, the
 * badge says 4, the popup shows each receipt, the note appears, and the purchase is saved to past
 * receipts; allowing the site lets the next order through. Small pages then replay what real shops
 * and networks do that once slipped past: a cart that redirects to its checkout, an event posted
 * into a hidden frame, a last request as the page closes, a script stopped before it sends, a page
 * that plants a false note. Every extension page passes axe in light and dark mode.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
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

/** The body of each small page, by its path on the made-up shop. */
const SMALL_PAGES: Readonly<Record<string, string>> = {
  "/plain": "<h1>Shop</h1>",
  "/checkouts/frame": `<iframe name="hidden" hidden></iframe>
    <form method="post" target="hidden" action="https://www.facebook.com/tr/">
      <input name="ev" value="Purchase"><input name="cd[value]" value="12.50">
      <input name="cd[currency]" value="USD"><input name="cd[order_id]" value="F-1">
    </form><script>document.forms[0].submit()</script>`,
  // An order page whose address does not say so, and whose event is only in the request's body.
  "/geplaatst": `<script>fetch("https://analytics.tiktok.com/api/v2/pixel", {
      method: "POST", mode: "no-cors", body: JSON.stringify({
        event: "CompletePayment", properties: { value: 20, currency: "EUR", order_id: "G-1" } }),
    })</script>`,
  "/checkouts/second": `<img src="https://www.facebook.com/tr/?ev=Purchase&cd[value]=9&cd[currency]=USD&cd[order_id]=S-2">`,
  "/sandboxed": `<iframe sandbox="allow-scripts" srcdoc='<img
    src="https://www.facebook.com/tr/?ev=Purchase&cd[value]=7&cd[currency]=USD&cd[order_id]=A-1">'></iframe>`,
  "/checkouts/leaving": `<script>addEventListener("pagehide", () => {
      navigator.sendBeacon("https://www.facebook.com/tr/?ev=PageView&late=1");
    })</script>`,
  "/checkouts/script": `<script src="https://analytics.tiktok.com/i18n/pixel/events.js"></script>
    <checkout-snitch-note>planted</checkout-snitch-note>
    <img src="https://www.facebook.com/tr/?ev=Purchase&cd[value]=5&cd[currency]=USD&cd[order_id]=P-1">`,
};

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
    // Playwright turns off Chrome's instant back button, which shoppers have.
    ignoreDefaultArgs: ["--disable-back-forward-cache"],
    args: [
      `--disable-extensions-except=${BUILT_EXTENSION_FOLDER}`,
      `--load-extension=${BUILT_EXTENSION_FOLDER}`,
      // Playwright does not answer for a sandboxed frame; no test may reach a real network.
      "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
    ],
  });
  await context.route("https://bank.example/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><h1>Bank</h1>" }),
  );
  await context.route("https://shop.example/**", async (route) => {
    // A real shop's page takes a network round trip; a page served instantly would race the rule
    // Chrome sets for the tab as the navigation starts.
    await new Promise((resolve) => setTimeout(resolve, 150));
    const { pathname } = new URL(route.request().url());
    const smallPage = SMALL_PAGES[pathname];
    if (smallPage !== undefined) {
      return route.fulfill({ contentType: "text/html", body: `<!doctype html>${smallPage}` });
    }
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

/** Forget every past receipt and every count of delivered requests. */
async function startAfresh(): Promise<void> {
  await worker.evaluate(() => chrome.storage.local.remove("pastReceipts"));
  deliveredCounts.clear();
}

/** Return the past receipts as stored. */
async function storedReceipts(): Promise<
  Array<{ totalText?: string; networks: Array<{ statusLabel: string; lines: string[] }> }>
> {
  return worker.evaluate(
    async () => ((await chrome.storage.local.get("pastReceipts")).pastReceipts ?? []) as never,
  );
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

  it("has Chrome accept every stop rule, the regular expression included", async () => {
    const page = await context.newPage();
    await page.goto(ORDER_ADDRESS);
    const regexSupport = await worker.evaluate(async () => {
      const rules = await chrome.declarativeNetRequest.getSessionRules();
      const regex = rules.find((rule) => rule.condition.regexFilter !== undefined)?.condition
        .regexFilter;
      return chrome.declarativeNetRequest.isRegexSupported({
        regex: regex ?? "(",
        isCaseSensitive: true,
      });
    });
    expect(regexSupport.isSupported).toBe(true);
    await page.close();
  });

  it("stops an order reached by a redirect from the cart", async () => {
    await startAfresh();
    // A real server, since Playwright cannot answer the second step of a redirect.
    const shop = createServer((request, response) => {
      if (request.url === "/cart") {
        response.writeHead(302, { location: "/checkouts/frame" }).end();
      } else {
        // The page sends its event at once; a real one takes a round trip to arrive.
        response.setHeader("content-type", "text/html");
        const page = SMALL_PAGES[request.url ?? ""] ?? "";
        setTimeout(() => response.end(`<!doctype html>${page}`), 50);
      }
    });
    await new Promise<void>((resolve) => shop.listen(0, "127.0.0.1", resolve));
    const shopAddress = `http://127.0.0.1:${(shop.address() as AddressInfo).port}`;
    const page = await context.newPage();
    await page.goto(`${shopAddress}/cart`);
    const tabId = await tabIdOf(`${shopAddress}/checkouts/frame`);
    const { popup } = await popupCards(tabId, "Stopped", 1);
    expect(deliveredCounts.size).toBe(0);
    await popup.close();
    await page.close();
    shop.close();
  });

  it("stops an order page whose address does not say so, on the way back from a payment", async () => {
    await startAfresh();
    const page = await context.newPage();
    const address = "https://shop.example/geplaatst";
    await page.goto("https://shop.example/checkouts/leaving");
    // The shop and the bank send the tab on, as no typed address would.
    for (const nextAddress of ["https://bank.example/3ds", address]) {
      await page.evaluate((next) => {
        location.href = next;
      }, nextAddress);
      await page.waitForURL(nextAddress);
    }
    const { popup, cards } = await popupCards(await tabIdOf(address), "Stopped", 1);
    expect(cards[0]).toContain("Purchase · €20.00");
    await popup.close();
    await page.reload();
    await page.waitForTimeout(500);
    expect(deliveredCounts.size).toBe(0);
    await page.close();
  });

  it("stops what a shop's background worker sends while a tab is at the checkout", async () => {
    const shop = createServer((request, response) => {
      const isWorker = request.url === "/worker.js";
      response.setHeader("content-type", isWorker ? "text/javascript" : "text/html");
      response.end(
        isWorker
          ? `oninstall = () => skipWaiting(); onactivate = (event) => event.waitUntil(clients.claim());
             onmessage = () => fetch("https://www.google.com/g/collect?v=2&en=begin_checkout",
               { method: "POST", mode: "no-cors" }).catch(() => {});`
          : `<!doctype html><script>navigator.serviceWorker.register("/worker.js");
             navigator.serviceWorker.ready.then((ready) => ready.active.postMessage("send"));</script>`,
      );
    });
    await new Promise<void>((resolve) => shop.listen(0, "127.0.0.1", resolve));
    const shopAddress = `http://127.0.0.1:${(shop.address() as AddressInfo).port}`;
    await worker.evaluate(() => {
      const seen: string[] = [];
      Object.assign(globalThis, { workerErrors: seen });
      chrome.webRequest.onErrorOccurred.addListener(
        ({ tabId, error }) => {
          if (tabId < 0) {
            seen.push(error);
          }
        },
        { urls: ["*://www.google.com/g/*"] },
      );
    });
    const page = await context.newPage();
    await page.goto(`${shopAddress}/checkout`);
    await expect
      .poll(() =>
        worker.evaluate(() => (globalThis as unknown as { workerErrors: string[] }).workerErrors),
      )
      .toEqual(["net::ERR_BLOCKED_BY_CLIENT"]);
    await page.close();
    shop.close();
  });

  it("stops and reads a purchase posted into a hidden frame", async () => {
    await startAfresh();
    const page = await context.newPage();
    const address = "https://shop.example/checkouts/frame";
    await page.goto(address);
    const { popup, cards } = await popupCards(await tabIdOf(address), "Stopped", 1);
    expect(cards[0]).toContain("Purchase · $12.50");
    expect(deliveredCounts.size).toBe(0);
    await popup.close();
    await page.close();
  });

  it("stops a checkout's last request as it closes, then lets the next page send", async () => {
    await startAfresh();
    const page = await context.newPage();
    await page.goto("https://shop.example/checkouts/leaving");
    await page.goto("https://shop.example/plain");
    await expect
      .poll(() =>
        worker.evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).length),
      )
      .toBe(0);
    expect(deliveredCounts.size).toBe(0);
    await page.close();
  });

  it("lets a page send again after the back button brings it back from a checkout", async () => {
    await startAfresh();
    const page = await context.newPage();
    await page.goto("https://shop.example/plain");
    await page.goto("https://shop.example/checkouts/leaving");
    // The page comes back whole, with no load for Playwright to wait for.
    await page.goBack({ waitUntil: "commit" });
    await expect
      .poll(
        () =>
          worker.evaluate(
            async () => (await chrome.declarativeNetRequest.getSessionRules()).length,
          ),
        { timeout: 5_000 },
      )
      .toBe(0);
    await page.close();
  });

  it("stops a checkout whose link was clicked twice, and lets go when a load is given up", async () => {
    await startAfresh();
    const page = await context.newPage();
    await page.goto("https://shop.example/plain");
    await page.evaluate(() => {
      location.href = "/checkouts/frame";
      setTimeout(() => {
        location.href = "/checkouts/frame?again";
      }, 60);
    });
    await page.waitForURL("**/checkouts/frame?again");
    const { popup } = await popupCards(await tabIdOf(page.url()), "Stopped", 1);
    expect(deliveredCounts.size).toBe(0);
    await popup.close();

    await page.goto("https://shop.example/plain");
    await page.evaluate(() => {
      location.href = "/checkouts/frame";
      setTimeout(() => window.stop(), 60);
    });
    await expect
      .poll(() =>
        worker.evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).length),
      )
      .toBe(0);
    await page.close();
  });

  it("lets an allowed shop send from a sandboxed frame too", async () => {
    await startAfresh();
    await worker.evaluate(() => chrome.storage.local.set({ allowedSites: ["shop.example"] }));
    const page = await context.newPage();
    const address = "https://shop.example/sandboxed";
    await page.goto(address);
    // Let through by the rules, then lost, since the test has no real network to reach.
    const { popup } = await popupCards(await tabIdOf(address), "Didn't arrive", 1);
    await popup.close();
    await page.close();
    await worker.evaluate(() => chrome.storage.local.set({ allowedSites: [] }));
  });

  it("saves a second order in one tab as its own receipt", async () => {
    await startAfresh();
    const page = await context.newPage();
    await page.goto("https://shop.example/checkouts/frame");
    await expect.poll(async () => (await storedReceipts()).length).toBe(1);
    await page.goto("https://shop.example/checkouts/second");
    await expect
      .poll(async () => (await storedReceipts()).map((receipt) => receipt.totalText))
      .toEqual(["$9.00", "$12.50"]);
    await page.reload();
    await page.waitForTimeout(500);
    expect(await storedReceipts()).toHaveLength(2);
    await page.close();
  });

  it("names a network whose script it stopped, and draws its note beside a planted one", async () => {
    await startAfresh();
    const page = await context.newPage();
    const address = "https://shop.example/checkouts/script";
    await page.goto(address);
    const { popup, cards } = await popupCards(await tabIdOf(address), "Stopped", 2);
    expect(cards.find((card) => card.startsWith("TikTok"))).toContain("Its script, stopped");
    await expect
      .poll(() => page.locator("checkout-snitch-note").count(), { timeout: 10_000 })
      .toBe(2);
    await popup.close();
    await page.close();
  });

  it("forgets one receipt and puts it back", async () => {
    const receipts = await context.newPage();
    await receipts.goto(`chrome-extension://${extensionId}/receipts.html`);
    await receipts.locator("summary").click();
    await receipts.getByRole("button", { name: "Forget this receipt" }).click();
    await expect.poll(() => receipts.locator(".receipt").count()).toBe(0);
    expect(await receipts.locator("#empty").isVisible()).toBe(true);
    await receipts.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => receipts.locator(".receipt").count()).toBe(1);
    await receipts.locator("summary").click();
    // One column: the shop's line, then each network's card under it at the full width.
    const [summaryBox, cardBox] = await Promise.all([
      receipts.locator("summary").boundingBox(),
      receipts.locator(".receipt li").first().boundingBox(),
    ]);
    expect(cardBox?.y).toBeGreaterThan((summaryBox?.y ?? 0) + (summaryBox?.height ?? 0) - 1);
    expect(cardBox?.width).toBeGreaterThan((summaryBox?.width ?? 0) * 0.8);
    expect(await axeViolations(receipts)).toEqual([]);
    await receipts.close();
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
