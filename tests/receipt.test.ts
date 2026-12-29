/**
 * The receipt's words, the badge, the order-page note, past receipts and the popup's view, from
 * events as the readers return them.
 */
import { describe, expect, it } from "vitest";

import type { AdEvent } from "../src/ad-event.ts";
import {
  keptPastReceipts,
  pastReceiptOf,
  pastReceiptsFrom,
  pastReceiptsRestored,
  pastReceiptsUpdated,
  pastReceiptsWith,
} from "../src/past-receipts.ts";
import { popupView } from "../src/popup-view.ts";
import {
  badgeView,
  type DeliveryStatus,
  hasPurchase,
  joinedWords,
  linesOfEvents,
  MOST_ENTRIES_PER_TAB,
  moneyText,
  networkSummaries,
  openReceiptIdFrom,
  orderNoteText,
  type ReceiptEntry,
  receiptWithEntry,
  receiptWithStatus,
  type SendingPage,
  statusOfError,
  type TabReceipt,
} from "../src/receipt.ts";
import { settingsFrom } from "../src/settings.ts";

/** A Meta purchase of two named items with a hashed email. */
const META_PURCHASE: AdEvent = {
  networkId: "meta",
  eventName: "Purchase",
  step: "purchase",
  value: 41.99,
  currency: "USD",
  items: [{ name: "Blue mug" }, { name: "Tea towel" }],
  orderId: "10432",
  personalFields: [{ field: "email", isHashed: true }],
};

/** Build an entry. */
function entry(
  event: AdEvent,
  status: DeliveryStatus,
  requestId = `${event.networkId}-${event.step}`,
): ReceiptEntry {
  return {
    requestId,
    timeMilliseconds: 1,
    event,
    status,
    pageNumber: 1,
    isCheckoutPage: false,
  };
}

/** Return the shop's page with this number. */
function shopPage(pageNumber: number): SendingPage {
  return { site: "shop.example", documentId: `page-${pageNumber}` };
}

/** Build a bare event of a network and step. */
function bareEvent(networkId: AdEvent["networkId"], step: AdEvent["step"]): AdEvent {
  return { networkId, eventName: step, step, items: [], personalFields: [] };
}

describe("a page that never stops sending", () => {
  it("cannot push its own order off the receipt", () => {
    const page = { site: "shop.example", documentId: "a" };
    let receipt = receiptWithEntry(undefined, page, entry(META_PURCHASE, "stopped"));
    for (let visit = 0; visit < MOST_ENTRIES_PER_TAB + 20; visit += 1) {
      const event: AdEvent = { ...META_PURCHASE, eventName: "PageView", step: "visit" };
      receipt = receiptWithEntry(receipt, page, entry(event, "sent", `visit-${visit}`));
    }
    expect(receipt.entries).toHaveLength(MOST_ENTRIES_PER_TAB);
    expect(hasPurchase(receipt)).toBe(true);
  });
});

describe("the receipt's lines", () => {
  it("says what a purchase told a network, in plain words", () => {
    expect(
      linesOfEvents([META_PURCHASE, bareEvent("meta", "checkout"), bareEvent("meta", "cart")]),
    ).toEqual([
      "Purchase · $41.99",
      "Also: started checkout and added to cart",
      "2 items: Blue mug, Tea towel",
      "Order number 10432",
      "Your email, scrambled",
    ]);
  });

  it("counts product codes when no names were sent, and names fields sent as written", () => {
    const event: AdEvent = {
      ...bareEvent("tiktok", "cart"),
      items: [{ id: "A" }, { id: "B" }, { id: "C" }],
      personalFields: [
        { field: "email", isHashed: false },
        { field: "phone", isHashed: true },
      ],
    };
    expect(linesOfEvents([event])).toEqual([
      "Added to cart",
      "3 items, by product code",
      "Your phone number, scrambled. Your email, as written",
    ]);
  });

  it("writes money in its currency, or bare when the currency is unknown or invalid", () => {
    expect(moneyText(1234.5, "EUR")).toBe("€1,234.50");
    expect(moneyText(12, undefined)).toBe("12");
    expect(moneyText(12, "ZZZ").replace(/\s/g, " ")).toBe("ZZZ 12.00");
  });

  it("joins words as a shopper would", () => {
    expect(joinedWords([])).toBe("");
    expect(joinedWords(["a"])).toBe("a");
    expect(joinedWords(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("statuses and summaries", () => {
  it("never lets a later report undo a stop", () => {
    const receipt: TabReceipt = {
      site: "shop.example",
      documentId: "page-1",
      pageNumber: 1,
      entries: [entry(META_PURCHASE, "sending", "r1")],
    };
    const stopped = receiptWithStatus(receipt, "r1", "stopped");
    expect(receiptWithStatus(stopped, "r1", "sent").entries[0]?.status).toBe("stopped");
  });

  it("starts a new receipt when the site changes", () => {
    const first = receiptWithEntry(
      undefined,
      { site: "a.example", documentId: "page-1" },
      entry(META_PURCHASE, "sent"),
    );
    const withPast: TabReceipt = { ...first, pastReceiptId: "p1" };
    expect(
      receiptWithEntry(
        withPast,
        { site: "a.example", documentId: "page-1" },
        entry(META_PURCHASE, "sent"),
      ).pastReceiptId,
    ).toBe("p1");
    const second = receiptWithEntry(
      withPast,
      { site: "b.example", documentId: "page-1" },
      entry(META_PURCHASE, "sent"),
    );
    expect(second.entries).toHaveLength(1);
    expect(second.pastReceiptId).toBeUndefined();
  });

  it("labels a network by what happened to all its requests, most revealing networks first", () => {
    const summaries = networkSummaries([
      entry(bareEvent("tiktok", "cart"), "sent"),
      entry(META_PURCHASE, "stopped", "a"),
      entry(bareEvent("meta", "visit"), "sent", "b"),
      entry(bareEvent("reddit", "purchase"), "sending"),
    ]);
    expect(summaries.map((summary) => [summary.displayName, summary.statusLabel])).toEqual([
      ["Meta", "Partly stopped"],
      ["Reddit", "Sending"],
      ["TikTok", "Sent"],
    ]);
  });
});

describe("badge and note", () => {
  it("counts networks told about buying, not about browsing", () => {
    const receipt: TabReceipt = {
      site: "shop.example",
      documentId: "page-1",
      pageNumber: 1,
      entries: [
        entry(META_PURCHASE, "stopped"),
        entry(bareEvent("tiktok", "checkout"), "sent"),
        entry(bareEvent("pinterest", "visit"), "sent"),
      ],
    };
    expect(badgeView(receipt)).toEqual({
      text: "2",
      title:
        "Checkout Snitch: 2 ad networks tried to see your shopping on this tab. 1 stopped, 1 not stopped.",
    });
    expect(badgeView(undefined).text).toBe("");
    expect(orderNoteText(receipt)).toBe("Stopped 1 ad network. 1 still saw this order.");
    expect(hasPurchase(receipt)).toBe(true);
  });

  it("says all were stopped, or all were sent", () => {
    const stopped: TabReceipt = {
      site: "s",
      documentId: "page-1",
      pageNumber: 1,
      entries: [
        entry(META_PURCHASE, "stopped"),
        entry(bareEvent("google-ads", "purchase"), "stopped"),
      ],
    };
    expect(orderNoteText(stopped)).toBe(
      "Stopped your browser telling 2 ad networks about this order.",
    );
    expect(orderNoteText(stopped, false)).toBe(
      "Another blocker stopped your browser telling 2 ad networks about this order.",
    );
    const sent: TabReceipt = {
      site: "s",
      documentId: "page-1",
      pageNumber: 1,
      entries: [entry(META_PURCHASE, "sent")],
    };
    expect(orderNoteText(sent)).toBe("Your browser sent this order to 1 ad network.");
    // Google Analytics measures visits; it is a tracker, not an ad network.
    const measured = receiptWithEntry(
      undefined,
      { site: "shop.example", documentId: "a" },
      entry({ ...META_PURCHASE, networkId: "google-analytics" }, "stopped"),
    );
    expect(orderNoteText(measured)).toBe(
      "Stopped your browser telling 1 tracker about this order.",
    );
  });
});

describe("past receipts", () => {
  const receipt: TabReceipt = {
    site: "shop.example",
    documentId: "page-1",
    pageNumber: 1,
    entries: [entry(META_PURCHASE, "stopped")],
  };
  const dayMilliseconds = 24 * 60 * 60 * 1000;

  it("keeps the total and each network's lines", () => {
    const past = pastReceiptOf("p1", receipt, 1000);
    expect(past.totalText).toBe("$41.99");
    expect(past.networks[0]?.lines[0]).toBe("Purchase · $41.99");
  });

  it("updates by id keeping the first time, drops ones older than 30 days, keeps 50", () => {
    const old = pastReceiptOf("old", receipt, 0);
    const first = pastReceiptOf("p1", receipt, 40 * dayMilliseconds);
    const listed = keptPastReceipts(
      pastReceiptsUpdated([first, old], pastReceiptOf("p1", receipt, 41 * dayMilliseconds)),
      41 * dayMilliseconds,
    );
    expect(listed.map((past) => [past.id, past.timeMilliseconds])).toEqual([
      ["p1", 40 * dayMilliseconds],
    ]);
    let many: ReturnType<typeof pastReceiptsWith> = [];
    for (let index = 0; index < 60; index += 1) {
      many = pastReceiptsWith(many, pastReceiptOf(`r${index}`, receipt, index), 60);
    }
    expect(many).toHaveLength(50);
    expect(many[0]?.id).toBe("r59");
  });

  it("drops malformed stored receipts", () => {
    expect(pastReceiptsFrom("nope")).toEqual([]);
    expect(
      pastReceiptsFrom([{ id: 1 }, pastReceiptOf("ok", receipt, 1)]).map((past) => past.id),
    ).toEqual(["ok"]);
  });
});

describe("the popup's view", () => {
  const receipt: TabReceipt = {
    site: "shop.example",
    documentId: "page-1",
    pageNumber: 1,
    entries: [entry(META_PURCHASE, "stopped")],
  };

  it("shows this site's cards and says what the switch does", () => {
    const view = popupView(settingsFrom({}), "shop.example", receipt);
    expect(view.tabHeading).toBe("On shop.example");
    expect(view.cards).toHaveLength(1);
    expect(view.switchNote).toBe("Stops them on checkout and order pages.");
  });

  it("shows no cards from another site's receipt, and says when the site is allowed or stopping is off", () => {
    expect(popupView(settingsFrom({}), "other.example", receipt).cards).toEqual([]);
    const allowed = popupView(
      settingsFrom({ allowedSites: ["shop.example"] }),
      "checkout.shop.example",
      receipt,
    );
    expect(allowed.isSiteAllowed).toBe(true);
    expect(allowed.canAllowSite).toBe(true);
    expect(popupView(settingsFrom({ stopIsOn: false }), "shop.example", receipt).canAllowSite).toBe(
      false,
    );
    expect(allowed.switchNote).toBe(
      "checkout.shop.example is allowed to send. Other shops are stopped.",
    );
    expect(popupView(settingsFrom({ stopIsOn: false }), "", undefined).switchNote).toBe(
      "Off: Checkout Snitch only shows what is sent.",
    );
  });
});

describe("one shop, several pages", () => {
  /** Build a receipt by replaying pages, each a list of events with what happened to them. */
  function receiptOfPages(
    pages: ReadonlyArray<ReadonlyArray<[AdEvent, DeliveryStatus]>>,
  ): TabReceipt {
    let receipt: TabReceipt | undefined;
    for (const [pageIndex, pageEvents] of pages.entries()) {
      for (const [event, status] of pageEvents) {
        receipt = receiptWithEntry(receipt, shopPage(pageIndex + 1), {
          ...entry(event, status, `${pageIndex}-${event.networkId}-${event.step}`),
          isCheckoutPage: pageIndex > 0,
        });
      }
    }
    return receipt ?? { site: "shop.example", documentId: "page-1", pageNumber: 1, entries: [] };
  }

  it("says the order was stopped, though the cart before it was sent", () => {
    const receipt = receiptOfPages([
      [[bareEvent("meta", "cart"), "sent"]],
      [[META_PURCHASE, "stopped"]],
    ]);
    expect(orderNoteText(receipt)).toBe(
      "Stopped your browser telling 1 ad network about this order.",
    );
    expect(pastReceiptOf("p", receipt, 1).networks[0]?.statusLabel).toBe("Stopped");
    const [card] = networkSummaries(receipt.entries);
    expect(card?.statusLabel).toBe("Partly stopped");
    expect(card?.lines[0]).toBe("Purchase · $41.99");
    expect(card?.sentLines).toEqual(["Added to cart"]);
  });

  it("starts a second receipt for a second order, and keeps what led up to it", () => {
    const first = { ...receiptOfPages([[[META_PURCHASE, "stopped"]]]), pastReceiptId: "p1" };
    const browsing = receiptWithEntry(first, shopPage(2), entry(bareEvent("meta", "cart"), "sent"));
    expect(browsing.pastReceiptId).toBe("p1");
    expect(pastReceiptOf("p1", browsing, 1).networks[0]?.lines).not.toContain("Added to cart");
    const second = receiptWithEntry(
      browsing,
      shopPage(3),
      entry({ ...META_PURCHASE, orderId: "10433" }, "stopped"),
    );
    expect(second.pastReceiptId).toBeUndefined();
    expect(second.entries.map((kept) => [kept.event.step, kept.event.orderId])).toEqual([
      ["cart", undefined],
      ["purchase", "10433"],
    ]);
  });

  it("keeps one receipt when the order page is reloaded or a network numbers the order its own way", () => {
    const first = { ...receiptOfPages([[[META_PURCHASE, "stopped"]]]), pastReceiptId: "p1" };
    for (const again of [
      META_PURCHASE,
      { ...META_PURCHASE, networkId: "tiktok" as const, orderId: "gid-77" },
      bareEvent("google-ads", "purchase"),
    ]) {
      expect(receiptWithEntry(first, shopPage(2), entry(again, "stopped")).pastReceiptId).toBe(
        "p1",
      );
    }
  });

  it("counts a stopped script and an unnamed conversion only on a checkout page", () => {
    const events: Array<[AdEvent, DeliveryStatus]> = [
      [bareEvent("tiktok", "script"), "stopped"],
      [bareEvent("google-ads", "conversion"), "stopped"],
    ];
    expect(badgeView(receiptOfPages([events])).text).toBe("");
    expect(badgeView(receiptOfPages([[[META_PURCHASE, "stopped"]], events])).text).toBe("3");
  });
});

describe("honest answers", () => {
  it("counts the items of the headline moment only, once, by their quantity", () => {
    expect(
      linesOfEvents([
        { ...bareEvent("meta", "cart"), items: [{ id: "MUG-1", name: "Blue mug" }] },
        { ...bareEvent("meta", "purchase"), items: [{ id: "MUG-1", quantity: 2 }, { id: "T-2" }] },
        { ...bareEvent("meta", "purchase"), items: [{ id: "MUG-1" }, { id: "T-2" }] },
      ]),
    ).toEqual(["Purchase", "Also: added to cart", "3 items, by product code"]);
  });

  it("calls a request sent unless it was blocked or could not connect", () => {
    expect(statusOfError("net::ERR_BLOCKED_BY_CLIENT")).toBe("stopped");
    expect(statusOfError("net::ERR_NAME_NOT_RESOLVED")).toBe("failed");
    expect(statusOfError("net::ERR_ABORTED")).toBe("sent");
    expect(statusOfError("net::ERR_BLOCKED_BY_ORB")).toBe("sent");
  });

  it("does not say a request that never arrived saw the order", () => {
    const receipt: TabReceipt = {
      site: "s",
      documentId: "page-1",
      pageNumber: 1,
      entries: [entry(META_PURCHASE, "stopped"), entry(bareEvent("reddit", "purchase"), "failed")],
    };
    expect(orderNoteText(receipt)).toBe(
      "Stopped your browser telling 1 ad network about this order.",
    );
  });

  it("keeps a forgotten receipt forgotten, and undo beside a newer receipt", () => {
    const receipt: TabReceipt = {
      site: "s",
      documentId: "page-1",
      pageNumber: 1,
      entries: [entry(META_PURCHASE, "sending")],
    };
    const past = pastReceiptOf("p1", receipt, 1);
    expect(past.networks[0]?.statusLabel).toBe("Sent");
    expect(pastReceiptsUpdated([], past)).toEqual([]);
    const newer = pastReceiptOf("p2", receipt, 2);
    expect(pastReceiptsRestored([newer], [past], 3).map((kept) => kept.id)).toEqual(["p2", "p1"]);
  });

  it("asks for a reload on a tab opened before the install, and for a shop where there is none", () => {
    expect(popupView(settingsFrom({}), "shop.example", undefined, true).emptyText).toBe(
      "Reload this page to see what it tells ad networks.",
    );
    expect(popupView(settingsFrom({}), "", undefined).emptyText).toBe(
      "Open a shop's page to see what it tells ad networks.",
    );
  });
});

describe("what never arrived", () => {
  it("is not listed as sent beside what was stopped", () => {
    const stopped = entry(META_PURCHASE, "stopped");
    const lost = entry(bareEvent("meta", "visit"), "failed");
    const [summary] = networkSummaries([stopped, lost]);
    expect(summary).toMatchObject({ statusLabel: "Stopped", isAllStopped: true });
    expect(summary?.sentLines).toBeUndefined();
    expect(networkSummaries([lost])[0]?.statusLabel).toBe("Didn't arrive");
  });
});

describe("a site that reports order after order", () => {
  it("pushes out its own past receipts, not another shop's", () => {
    const now = 1_000_000;
    const saved = (id: string, site: string, timeMilliseconds: number) => ({
      id,
      site,
      timeMilliseconds,
      networks: [],
    });
    const kept = keptPastReceipts(
      [
        saved("mine", "shop.example", 1),
        ...Array.from({ length: 60 }, (_, index) => saved(`${index}`, "loud.example", 100 + index)),
      ],
      now,
    );
    expect(kept).toHaveLength(50);
    expect(kept.at(-1)?.id).toBe("mine");
    expect(kept.at(-2)?.id).toBe("11");
  });
});

describe("what got through before the checkout", () => {
  it("is told apart from what a checkout page sent", () => {
    const stopped = { ...entry(META_PURCHASE, "stopped"), isCheckoutPage: true };
    const cart = entry(bareEvent("meta", "cart"), "sent");
    expect(networkSummaries([stopped, cart])[0]?.isSentWhileBrowsing).toBe(true);
    for (const atCheckout of [
      { ...entry(bareEvent("meta", "visit"), "sent"), isCheckoutPage: true },
      entry(bareEvent("meta", "purchase"), "sent"),
    ]) {
      expect(networkSummaries([stopped, cart, atCheckout])[0]?.isSentWhileBrowsing).toBe(false);
    }
  });
});

describe("open-receipt message validation", () => {
  const runtimeId = "checkout-snitch-extension-id";

  it("returns undefined without throwing on null, undefined, primitive, or malformed messages", () => {
    for (const badMessage of [
      null,
      undefined,
      "open-receipt",
      42,
      true,
      ["open-receipt", "42-1735432100000"],
      {},
      { kind: "other", receiptId: "42-1735432100000" },
      { kind: "open-receipt" },
      { kind: "open-receipt", receiptId: 123 },
      { kind: "open-receipt", receiptId: null },
    ]) {
      expect(openReceiptIdFrom(badMessage, runtimeId, runtimeId)).toBeUndefined();
    }
  });

  it("rejects messages whose sender id does not match this extension's runtime id", () => {
    const validMessage = { kind: "open-receipt", receiptId: "42-1735432100000" };
    expect(openReceiptIdFrom(validMessage, undefined, runtimeId)).toBeUndefined();
    expect(openReceiptIdFrom(validMessage, "other-extension-id", runtimeId)).toBeUndefined();
    expect(openReceiptIdFrom(validMessage, "", "")).toBeUndefined();
  });

  it("rejects empty, oversized, or unsafe receipt ids", () => {
    for (const badId of [
      "",
      "a".repeat(129),
      "../settings",
      "42/1735432100000",
      "42?tab=1",
      "42#extra",
      "42 1735432100000",
      "42\n1735432100000",
      "42\u00001735432100000",
      "42\t1735432100000",
      "<script>",
    ]) {
      expect(
        openReceiptIdFrom({ kind: "open-receipt", receiptId: badId }, runtimeId, runtimeId),
      ).toBeUndefined();
    }
  });

  it("accepts valid open-receipt messages from this extension", () => {
    const boundaryId = "a".repeat(128);
    expect(
      openReceiptIdFrom(
        { kind: "open-receipt", receiptId: "42-1735432100000" },
        runtimeId,
        runtimeId,
      ),
    ).toBe("42-1735432100000");
    expect(
      openReceiptIdFrom({ kind: "open-receipt", receiptId: "p1_a.b-9" }, runtimeId, runtimeId),
    ).toBe("p1_a.b-9");
    expect(
      openReceiptIdFrom({ kind: "open-receipt", receiptId: boundaryId }, runtimeId, runtimeId),
    ).toBe(boundaryId);
  });
});
