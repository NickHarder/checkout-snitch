/**
 * Each network's reader, on requests shaped the way that network's own tag sends them: the event,
 * the value and currency, the items, the order number and the personal fields, hashed or not.
 */
import { describe, expect, it } from "vitest";

import type { SeenRequest } from "../src/ad-event.ts";
import { readAdRequest } from "../src/networks.ts";

/** A SHA-256 digest, as the networks send a scrambled email. */
const HASHED_EMAIL = "a".repeat(64);

/** Build a GET request for an address with these query fields. */
function getRequest(base: string, fields: Record<string, string>): SeenRequest {
  return { url: `${base}?${new URLSearchParams(fields).toString()}`, method: "GET" };
}

describe("Meta", () => {
  it("reads a purchase sent as an image address", () => {
    const [event] = readAdRequest(
      getRequest("https://www.facebook.com/tr/", {
        id: "123",
        ev: "Purchase",
        "cd[value]": "41.99",
        "cd[currency]": "usd",
        "cd[contents]": JSON.stringify([
          { id: "MUG-1", quantity: 1 },
          { id: "TOWEL-2", quantity: 1 },
        ]),
        "cd[num_items]": "2",
        "cd[order_id]": "10432",
        "ud[em]": HASHED_EMAIL,
        "ud[ph]": "15551234567",
      }),
    );
    expect(event).toEqual({
      networkId: "meta",
      eventName: "Purchase",
      step: "purchase",
      value: 41.99,
      currency: "USD",
      items: [
        { id: "MUG-1", name: undefined, quantity: 1 },
        { id: "TOWEL-2", name: undefined, quantity: 1 },
      ],
      itemCount: 2,
      orderId: "10432",
      personalFields: [
        { field: "email", isHashed: true },
        { field: "phone", isHashed: false },
      ],
    });
  });

  it("reads a form posted by sendBeacon", () => {
    const [event] = readAdRequest({
      url: "https://www.facebook.com/tr/",
      method: "POST",
      formFields: { id: ["1"], ev: ["InitiateCheckout"], "cd[content_ids]": ['["A","B"]'] },
    });
    expect(event?.step).toBe("checkout");
    expect(event?.items.map((item) => item.id)).toEqual(["A", "B"]);
  });

  it("names a single item from content_name", () => {
    const [event] = readAdRequest(
      getRequest("https://www.facebook.com/tr", {
        ev: "AddToCart",
        "cd[content_ids]": '["MUG-1"]',
        "cd[content_name]": "Blue mug",
      }),
    );
    expect(event?.items).toEqual([{ id: "MUG-1", name: "Blue mug" }]);
  });

  it("ignores Facebook addresses that are not the pixel, and a pixel call with no event", () => {
    expect(
      readAdRequest(getRequest("https://www.facebook.com/plugins/like.php", { ev: "Purchase" })),
    ).toEqual([]);
    expect(readAdRequest(getRequest("https://www.facebook.com/tr/", { id: "1" }))).toEqual([]);
  });

  it("survives broken JSON in the contents", () => {
    const [event] = readAdRequest(
      getRequest("https://www.facebook.com/tr/", { ev: "Purchase", "cd[contents]": "[{oops" }),
    );
    expect(event?.items).toEqual([]);
  });
});

describe("TikTok", () => {
  it("reads a completed payment with a hashed email", () => {
    const [event] = readAdRequest({
      url: "https://analytics.tiktok.com/api/v2/pixel",
      method: "POST",
      bodyText: JSON.stringify({
        event: "CompletePayment",
        properties: {
          value: 41.99,
          currency: "USD",
          contents: [{ content_id: "MUG-1", content_name: "Blue mug", quantity: 1 }],
          order_id: "10432",
        },
        context: { user: { email: HASHED_EMAIL } },
      }),
    });
    expect(event).toMatchObject({
      networkId: "tiktok",
      step: "purchase",
      value: 41.99,
      currency: "USD",
      items: [{ id: "MUG-1", name: "Blue mug", quantity: 1 }],
      orderId: "10432",
      personalFields: [{ field: "email", isHashed: true }],
    });
  });

  it("reads every event of a batch", () => {
    const events = readAdRequest({
      url: "https://analytics.tiktok.com/api/v2/pixel/batch",
      method: "POST",
      bodyText: JSON.stringify({ batch: [{ event: "AddToCart" }, { event: "InitiateCheckout" }] }),
    });
    expect(events.map((event) => event.step)).toEqual(["cart", "checkout"]);
  });

  it("gives nothing for a body that is not JSON", () => {
    expect(
      readAdRequest({
        url: "https://analytics.tiktok.com/api/v2/pixel",
        method: "POST",
        bodyText: "x",
      }),
    ).toEqual([]);
  });
});

describe("Google Ads", () => {
  it("reads a conversion with its value, order number and enhanced-conversion email", () => {
    const [event] = readAdRequest(
      getRequest("https://www.googleadservices.com/pagead/conversion/987654/", {
        value: "41.99",
        currency_code: "USD",
        oid: "10432",
        em: `tv.1~em.${HASHED_EMAIL}~ph.${HASHED_EMAIL}`,
      }),
    );
    expect(event).toMatchObject({
      networkId: "google-ads",
      eventName: "Conversion",
      step: "purchase",
      value: 41.99,
      currency: "USD",
      orderId: "10432",
      personalFields: [
        { field: "email", isHashed: true },
        { field: "phone", isHashed: true },
      ],
    });
  });

  it("reads a remarketing ping's page type and products", () => {
    const [event] = readAdRequest(
      getRequest("https://googleads.g.doubleclick.net/pagead/viewthroughconversion/987654/", {
        data: "ecomm_pagetype=cart;ecomm_prodid=MUG-1,TOWEL-2;ecomm_totalvalue=41.99",
      }),
    );
    expect(event).toMatchObject({ step: "cart", value: 41.99 });
    expect(event?.items.map((item) => item.id)).toEqual(["MUG-1", "TOWEL-2"]);
  });
});

describe("Google Analytics", () => {
  it("reads a purchase from the address", () => {
    const [event] = readAdRequest(
      getRequest("https://region1.google-analytics.com/g/collect", {
        v: "2",
        en: "purchase",
        cu: "USD",
        "epn.value": "41.99",
        "ep.transaction_id": "10432",
        pr1: "idMUG-1~nmBlue mug~pr20.00~qt1",
        pr2: "idTOWEL-2~nmTea towel~pr21.99~qt1",
      }),
    );
    expect(event).toMatchObject({
      networkId: "google-analytics",
      step: "purchase",
      value: 41.99,
      currency: "USD",
      orderId: "10432",
      items: [
        { id: "MUG-1", name: "Blue mug", quantity: 1 },
        { id: "TOWEL-2", name: "Tea towel", quantity: 1 },
      ],
    });
  });

  it("reads each line of a batched body, sharing the address's fields, and skips non-shopping events", () => {
    const events = readAdRequest({
      url: "https://www.google-analytics.com/g/collect?v=2&tid=G-1&cu=EUR",
      method: "POST",
      bodyText: "en=scroll\r\nen=begin_checkout&epn.value=12\nen=purchase&epn.value=12",
    });
    expect(events.map((event) => [event.step, event.currency, event.value])).toEqual([
      ["checkout", "EUR", 12],
      ["purchase", "EUR", 12],
    ]);
  });
});

describe("Pinterest, Snapchat, Reddit, Microsoft", () => {
  it("reads a Pinterest checkout", () => {
    const [event] = readAdRequest(
      getRequest("https://ct.pinterest.com/v3/", {
        tid: "1",
        event: "checkout",
        ed: JSON.stringify({
          value: 41.99,
          currency: "USD",
          order_id: "10432",
          order_quantity: 2,
          line_items: [{ product_name: "Blue mug", product_id: "MUG-1" }],
        }),
        pd: JSON.stringify({ em: [HASHED_EMAIL] }),
      }),
    );
    expect(event).toMatchObject({
      networkId: "pinterest",
      step: "purchase",
      value: 41.99,
      itemCount: 2,
      orderId: "10432",
      items: [{ id: "MUG-1", name: "Blue mug" }],
      personalFields: [{ field: "email", isHashed: true }],
    });
  });

  it("reads a Snapchat purchase posted as a form", () => {
    const [event] = readAdRequest({
      url: "https://tr.snapchat.com/p",
      method: "POST",
      bodyText: new URLSearchParams({
        ev: "PURCHASE",
        price: "41.99",
        currency: "USD",
        transaction_id: "10432",
        item_ids: "MUG-1,TOWEL-2",
        u_hem: HASHED_EMAIL,
      }).toString(),
    });
    expect(event).toMatchObject({
      networkId: "snapchat",
      step: "purchase",
      value: 41.99,
      orderId: "10432",
      personalFields: [{ field: "email", isHashed: true }],
    });
    expect(event?.items).toHaveLength(2);
  });

  it("reads a Reddit purchase", () => {
    const [event] = readAdRequest(
      getRequest("https://alb.reddit.com/rp.gif", {
        event: "Purchase",
        "m.value": "41.99",
        "m.currency": "USD",
        "m.itemCount": "2",
        "m.conversionId": "10432",
      }),
    );
    expect(event).toMatchObject({
      networkId: "reddit",
      step: "purchase",
      itemCount: 2,
      orderId: "10432",
    });
  });

  it("reads a Microsoft purchase, and a page load as a visit", () => {
    const [purchase] = readAdRequest(
      getRequest("https://bat.bing.com/action/0", {
        evt: "custom",
        ea: "purchase",
        gv: "41.99",
        gc: "USD",
      }),
    );
    expect(purchase).toMatchObject({ networkId: "microsoft", step: "purchase", value: 41.99 });
    const [visit] = readAdRequest(getRequest("https://bat.bing.com/action/0", { evt: "pageLoad" }));
    expect(visit?.step).toBe("visit");
  });

  it("reads nothing from an address no network uses", () => {
    expect(readAdRequest(getRequest("https://shop.example/checkout", { ev: "Purchase" }))).toEqual(
      [],
    );
    expect(readAdRequest({ url: "not an address", method: "GET" })).toEqual([]);
  });
});
