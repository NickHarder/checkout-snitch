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

describe("requests as the networks' tags send them now", () => {
  it("reads a Meta purchase posted as multipart, with details picked up from the form", () => {
    const boundary = "----WebKitFormBoundaryabc";
    const fields = {
      ev: "Purchase",
      "cd[value]": "41,99",
      "udff[em]": HASHED_EMAIL,
      "ud[st]": "or",
    };
    const bodyText = `${Object.entries(fields)
      .map(
        ([name, value]) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      )
      .join("")}--${boundary}--\r\n`;
    const [event] = readAdRequest({
      url: "https://www.facebook.com/tr/",
      method: "POST",
      bodyText,
    });
    expect(event).toMatchObject({
      step: "purchase",
      value: 41.99,
      personalFields: [
        { field: "email", isHashed: true },
        { field: "state", isHashed: false },
      ],
    });
  });

  it("reads Meta's second address", () => {
    const address = "https://www.facebook.com/privacy_sandbox/pixel/register/trigger/";
    expect(readAdRequest(getRequest(address, { ev: "Purchase" }))[0]?.step).toBe("purchase");
  });

  it("reads Google's base64 hashes and numbered name fields as scrambled", () => {
    const hash = `${"Ab1-_".repeat(8)}xyz`;
    const [event] = readAdRequest(
      getRequest("https://www.googleadservices.com/pagead/conversion/1/", {
        oid: "1",
        em: `tv.1~em.${hash}~pn.${hash}~fn0.${hash}~ln0.${hash}~pc0.97201`,
      }),
    );
    expect(event?.personalFields).toEqual([
      { field: "email", isHashed: true },
      { field: "phone", isHashed: true },
      { field: "name", isHashed: true },
      { field: "postcode", isHashed: false },
    ]);
  });

  it("does not call a sign-up conversion a purchase", () => {
    for (const path of ["pagead/conversion/1/", "ccm/conversion/1"]) {
      const [event] = readAdRequest(
        getRequest(`https://www.googleadservices.com/${path}`, { en: "conversion", value: "1" }),
      );
      expect(event?.step).toBe("conversion");
    }
    const [named] = readAdRequest(
      getRequest("https://www.google.com/measurement/conversion/", { en: "purchase" }),
    );
    expect(named?.step).toBe("purchase");
    const [action] = readAdRequest(
      getRequest("https://bat.bing.com/action/0", { evt: "custom", ea: "newsletter", gv: "5" }),
    );
    expect(action?.step).toBe("conversion");
  });

  it("reads Google Ads events and details sent on their own, and Analytics on google.com", () => {
    const [cart] = readAdRequest(
      getRequest("https://www.google.com/ccm/collect", { en: "add_to_cart", "epn.value": "99.95" }),
    );
    expect(cart).toMatchObject({ networkId: "google-ads", step: "cart", value: 99.95 });
    const [details] = readAdRequest(
      getRequest("https://www.google.com/ccm/form-data/1", { em: `tv.1~em.${HASHED_EMAIL}` }),
    );
    expect(details).toMatchObject({ networkId: "google-ads", step: "details" });
    const [order] = readAdRequest(
      getRequest("https://www.google.com/g/collect", { en: "purchase", "ep.transaction_id": "7" }),
    );
    expect(order).toMatchObject({ networkId: "google-analytics", step: "purchase", orderId: "7" });
  });

  it("reads Snapchat's short names", () => {
    const [event] = readAdRequest(
      getRequest("https://tr.snapchat.com/p", {
        ev: "PURCHASE",
        e_pr: "42.22",
        e_cur: "EUR",
        e_tid: "TRANS-1",
        e_ni: "2",
        e_iids: "A12,B20",
        u_hem: HASHED_EMAIL,
        u_fn: HASHED_EMAIL,
      }),
    );
    expect(event).toMatchObject({
      value: 42.22,
      currency: "EUR",
      orderId: "TRANS-1",
      itemCount: 2,
      items: [{ id: "A12" }, { id: "B20" }],
      personalFields: [{ field: "email" }, { field: "name" }],
    });
  });

  it("reads Reddit's form post, its decimal comma and its transaction number", () => {
    const [event] = readAdRequest({
      url: "https://alb.reddit.com/rp?id=a2_x&event=Purchase",
      method: "POST",
      formFields: {
        "m.valueDecimal": ["41,99"],
        "m.transactionId": ["10432"],
        "m.conversionId": [HASHED_EMAIL],
        em: [HASHED_EMAIL],
        pn: ["+15551234567"],
      },
    });
    expect(event).toMatchObject({
      step: "purchase",
      value: 41.99,
      orderId: "10432",
      personalFields: [
        { field: "email", isHashed: true },
        { field: "phone", isHashed: false },
      ],
    });
  });

  it("reads Microsoft's other addresses and nested details, and skips consent and page-close pings", () => {
    const [event] = readAdRequest(
      getRequest("https://bat.bing.net/actionp/0", {
        evt: "custom",
        ea: "purchase",
        ecomm_totalvalue: "99.95",
        pid: `em=${HASHED_EMAIL}&ph=${HASHED_EMAIL}`,
      }),
    );
    expect(event).toMatchObject({
      step: "purchase",
      value: 99.95,
      personalFields: [{ field: "email" }, { field: "phone" }],
    });
    for (const evt of ["pageHide", "consent"]) {
      expect(readAdRequest(getRequest("https://bat.bing.com/actionp/0", { evt }))).toEqual([]);
    }
  });

  it("reads TikTok's Shopify address and skips its heartbeats", () => {
    const bodyText = JSON.stringify({
      event: "Purchase",
      context: { user: { auto_email: HASHED_EMAIL } },
    });
    for (const [path, count] of [
      ["shopify_pixel/act", 1],
      ["pixel/act", 1],
      ["pixel/inter", 0],
    ]) {
      const events = readAdRequest({
        url: `https://analytics.tiktok.com/api/v2/${path}`,
        method: "POST",
        bodyText,
      });
      expect(events, String(path)).toHaveLength(Number(count));
    }
  });

  it("cuts a page's endless text short and drops characters that hide or reorder it", () => {
    const [event] = readAdRequest(
      getRequest("https://www.facebook.com/tr/", {
        ev: "Purchase",
        "cd[order_id]": "9".repeat(5000),
        "cd[contents]": JSON.stringify(
          Array.from({ length: 400 }, (_, index) => ({ id: `\u202e${index}` })),
        ),
      }),
    );
    expect(event?.orderId).toHaveLength(200);
    expect(event?.items).toHaveLength(50);
    expect(event?.items[0]?.id).toBe("0");
  });
});

describe("requests as real shops sent them in December 2026", () => {
  /** SHA-256 of an empty text, sent for a shopper who has typed nothing. */
  const DIGEST_OF_NOTHING = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

  it("reads every event of Snapchat's JSON, items by name", () => {
    const events = readAdRequest({
      url: "https://tr.snapchat.com/p",
      method: "POST",
      bodyText: JSON.stringify({
        ctx: { url: "https://shop.example/checkouts/cn/1" },
        req: [
          { t: { pid: "p-1", ev: "PAGE_VIEW", intg: "shopify-wpe" }, del: 94 },
          {
            t: {
              ev: "PURCHASE",
              e_iids: ["429"],
              e_ni: 1,
              e_pr: 49,
              e_cur: "USD",
              e_tid: "10432",
              e_desc: JSON.stringify([{ title: "Blue mug", quantity: 1, variant_id: "429" }]),
              u_hem: HASHED_EMAIL,
            },
          },
          { log: { name: "HPXHRR" } },
        ],
      }),
    });
    expect(events.map((event) => event.step)).toEqual(["visit", "purchase"]);
    expect(events[1]).toMatchObject({
      value: 49,
      currency: "USD",
      orderId: "10432",
      items: [{ id: "429", name: "Blue mug", quantity: 1 }],
      personalFields: [{ field: "email", isHashed: true }],
    });
  });

  it("does not take the digest of nothing for a shopper's email", () => {
    const send = (email: string) =>
      readAdRequest({
        url: "https://tr.snapchat.com/scs/shopify",
        method: "POST",
        bodyText: JSON.stringify({ pid: ["p-1"], u_hem: [email], u_hpn: [DIGEST_OF_NOTHING] }),
      });
    expect(send(DIGEST_OF_NOTHING)).toEqual([]);
    expect(send(HASHED_EMAIL)).toMatchObject([
      { step: "details", personalFields: [{ field: "email", isHashed: true }] },
    ]);
  });

  it("does not take Google's made-up number for an order", () => {
    const conversion = (orderId: string) =>
      readAdRequest(
        getRequest("https://www.googleadservices.com/pagead/conversion/1/", {
          oid: orderId,
          label: "abc",
        }),
      )[0];
    expect(conversion("GG_273149658.1797963336")).toMatchObject({ step: "conversion" });
    expect(conversion("GG_273149658.1797963336")?.orderId).toBeUndefined();
    expect(conversion("10432")).toMatchObject({ step: "purchase", orderId: "10432" });
  });

  it("reads Pinterest's JSON body, its started checkout, and names without a variant", () => {
    const send = (event: string, details: object) =>
      readAdRequest({
        url: "https://ct.pinterest.com/v3/",
        method: "POST",
        bodyText: JSON.stringify({ event, ed: details, pd: { external_id: HASHED_EMAIL } }),
      })[0];
    expect(
      send("InitiateCheckout", {
        value: 49,
        currency: "USD",
        line_items: [{ product_id: "7", product_name: "Blue mug - null", product_quantity: 1 }],
      }),
    ).toMatchObject({
      step: "checkout",
      value: 49,
      items: [{ name: "Blue mug" }],
      personalFields: [{ field: "customer-id", isHashed: true }],
    });
    expect(send("PageVisit", { is_product_page: "false" })?.step).toBe("visit");
    expect(send("PageVisit", { is_product_page: "true" })?.step).toBe("product");
  });

  it("reads what Google sends for a shopper who refused cookies", () => {
    expect(
      readAdRequest(
        getRequest("https://pagead2.googlesyndication.com/ccm/collect", {
          en: "add_to_cart",
          "ep.value": "41.40",
        }),
      ),
    ).toMatchObject([{ networkId: "google-ads", step: "cart", value: 41.4 }]);
    const floodlight = (host: string, path: string) =>
      readAdRequest({ url: `https://${host}${path}`, method: "GET" })[0];
    expect(
      floodlight(
        "ade.googlesyndication.com",
        "/ddm/activity/src=1;type=non-s0;cat=addto0;qty=1;cost=41.40;ord=15?",
      ),
    ).toMatchObject({ networkId: "google-ads", step: "conversion", value: 41.4 });
    expect(
      floodlight("1.fls.doubleclick.net", "/activityi;src=1;type=visit;cat=homep0;ord=1?")?.step,
    ).toBe("visit");
  });
});
