/**
 * What counts as a checkout address, the settings' defaults, and Chrome's stop rules: the
 * everywhere rules leave allowed sites alone, and the checkout tab's regular expression stops every
 * network's collection address and nothing else.
 */
import { describe, expect, it } from "vitest";

import { isCheckoutAddress, siteOf } from "../src/checkout-address.ts";
import { allowedSitesWith, isSiteAllowed, settingsFrom } from "../src/settings.ts";
import {
  allowedTabRules,
  COLLECTION_HOSTS,
  COLLECTION_PATH_REGEX,
  checkoutTabRules,
  everywhereRules,
  tabRuleOf,
} from "../src/stop-rules.ts";

describe("checkout addresses", () => {
  it.each([
    "https://shop.example/checkouts/cn/abc123",
    "https://shop.example/checkouts/abc/thank_you",
    "https://shop.example/checkout/order-received/551/?key=wc_order",
    "https://shop.example/checkout/onepage/success/",
    "https://shop.example/order-confirmation?id=1",
    "https://shop.example/Thank-You",
    "https://checkout.shop.example/",
    "https://www.shop.example/gp/buy/spc/handlers/display.html",
    "https://shop.example/account/orders/10432",
    "https://shop.example/payment.html",
    "https://shop.example/index.php?route=checkout/success",
    "https://shop.example/index.php?controller=order-confirmation&id_order=5",
    "https://shop.example/onestepcheckout/",
    "https://shop.example/order_complete",
    "https://shop.example/kasse/",
    "https://shop.example/fr/commande/paiement",
  ])("treats %s as a checkout", (address) => {
    expect(isCheckoutAddress(address)).toBe(true);
  });

  it.each([
    "https://shop.example/products/blue-mug",
    "https://shop.example/collections/checkered-shirts",
    "https://shop.example/cart",
    "https://shop.example/orders",
    "https://shop.example/payday-deals",
    "https://shop.example/search?q=checkout",
    "chrome://extensions",
    "not an address",
  ])("does not treat %s as a checkout", (address) => {
    expect(isCheckoutAddress(address)).toBe(false);
  });

  it("names a site without www", () => {
    expect(siteOf("https://www.Shop.example/x")).toBe("shop.example");
    expect(siteOf("nope")).toBe("");
    expect(siteOf("chrome://extensions")).toBe("");
  });
});

describe("settings", () => {
  it("stops and shows the note unless told otherwise", () => {
    expect(settingsFrom({})).toEqual({ stopIsOn: true, showOrderNote: true, allowedSites: [] });
    expect(settingsFrom({ stopIsOn: false, allowedSites: ["a.example", 3] }).allowedSites).toEqual([
      "a.example",
    ]);
  });

  it("allows a site and its subdomains, and adds or removes sites", () => {
    expect(isSiteAllowed("checkout.a.example", ["a.example"])).toBe(true);
    expect(isSiteAllowed("nota.example", ["a.example"])).toBe(false);
    expect(allowedSitesWith(["b.example"], "a.example", true)).toEqual(["a.example", "b.example"]);
    expect(allowedSitesWith(["a.example"], "a.example", false)).toEqual([]);
    // Switched off on the shop's checkout address, the entry that allowed it goes.
    expect(allowedSitesWith(["a.example", "b.example"], "checkout.a.example", false)).toEqual([
      "b.example",
    ]);
  });
});

describe("stop rules", () => {
  it("numbers the everywhere rules from 1 and leaves allowed sites out", () => {
    const rules = everywhereRules(["a.example"]);
    expect(rules.map((rule) => rule.id)).toEqual(rules.map((_, index) => index + 1));
    expect(
      rules.every((rule) => rule.condition.excludedInitiatorDomains?.[0] === "a.example"),
    ).toBe(true);
    expect(everywhereRules([])[0]?.condition.excludedInitiatorDomains).toBeUndefined();
  });

  it("stops each network on a checkout tab, and leaves the networks' other pages alone", () => {
    const pattern = new RegExp(COLLECTION_PATH_REGEX);
    /** True when one of the tab's rules would stop an address. */
    const isStopped = (address: string): boolean => {
      const host = new URL(address).hostname;
      return (
        COLLECTION_HOSTS.some(
          (collectionHost) => host === collectionHost || host.endsWith(`.${collectionHost}`),
        ) ||
        pattern.test(address) ||
        checkoutTabRules(7, 40).some(({ condition }) => {
          // "||host/path" stops that path on the host and its subdomains.
          const [filterHost = "", ...path] = (condition.urlFilter ?? "").slice(2).split("/");
          return (
            filterHost !== "" &&
            `.${host}`.endsWith(`.${filterHost}`) &&
            new URL(address).pathname.startsWith(`/${path.join("/")}`)
          );
        })
      );
    };
    for (const address of [
      "https://www.facebook.com/tr/?id=1&ev=Purchase",
      "https://analytics.tiktok.com/api/v2/pixel",
      "https://www.googleadservices.com/pagead/conversion/1/",
      "https://region1.google-analytics.com/g/collect?v=2",
      "https://ct.pinterest.com/v3/?event=checkout",
      "https://tr.snapchat.com/p",
      "https://alb.reddit.com/rp.gif?event=Purchase",
      "https://bat.bing.com/action/0?evt=custom",
      "https://www.google.com/pagead/1p-conversion/1/",
      "https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/",
      "https://www.facebook.com/privacy_sandbox/pixel/register/trigger/?ev=Purchase",
      "https://www.google.com/ccm/collect?en=purchase",
      "https://www.google.com/g/collect?en=purchase",
      "https://www.google.com/measurement/conversion/?en=purchase",
      "https://www.google.co.uk/pagead/1p-user-list/1/",
      "https://www.google.com/rmkt/collect/1/",
      "https://stats.g.doubleclick.net/g/collect",
      "https://alb.reddit.com/rp?event=Purchase",
      "https://bat.bing.net/actionp/0",
      "https://analytics-ipv6.tiktokw.us/ipv6/enrich_ipv6",
      "https://pagead2.googlesyndication.com/ccm/collect?en=begin_checkout",
      "https://ade.googlesyndication.com/ddm/activity/src=1;type=sale0",
    ]) {
      expect(isStopped(address), address).toBe(true);
    }
    for (const address of [
      "https://www.facebook.com/login",
      "https://www.google.com/search?q=mug",
      "https://www.google.com/recaptcha/api2/anchor",
      "https://pay.google.com/gp/p/js/pay.js",
      "https://www.facebook.com/travel",
      "https://shop.example/tr",
      "https://evilfacebook.com/tr",
      "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
    ]) {
      expect(isStopped(address), address).toBe(false);
    }
    // Networks also post events into hidden frames, so no rule may name resource types.
    for (const rule of [...checkoutTabRules(7, 40), ...everywhereRules([])]) {
      expect(rule.condition.resourceTypes).toBeUndefined();
    }
    expect(checkoutTabRules(7, 40).map((rule) => [rule.id, rule.condition.tabIds])).toEqual([
      [40, [7, -1]],
      [41, [7, -1]],
      [42, [7, -1]],
    ]);
  });

  it("tell a stopping tab from an allowed one, whose rule outranks the rest", () => {
    expect(tabRuleOf([])).toBe("none");
    expect(tabRuleOf(checkoutTabRules(7, 40))).toBe("stop");
    expect(tabRuleOf(allowedTabRules(7, 40))).toBe("allow");
    expect(allowedTabRules(7, 40)[0]?.priority).toBeGreaterThan(
      Math.max(...everywhereRules([]).map((rule) => rule.priority ?? 1)),
    );
  });
});
