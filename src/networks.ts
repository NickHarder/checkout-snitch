/**
 * The ad networks Checkout Snitch knows: the addresses Chrome is asked to report for
 * each (`webRequest` match patterns), the Chrome blocking filters that stop it on a checkout tab,
 * the filters that stop its shopping events everywhere, and its reader. The addresses come from
 * EasyPrivacy and DuckDuckGo's Tracker Radar.
 */
import type { AdEvent, NetworkId, SeenRequest } from "./ad-event.ts";
import { safeUrl } from "./readers/fields.ts";
import { readGoogleAds, readGoogleAnalytics } from "./readers/google.ts";
import { readMeta } from "./readers/meta.ts";
import { readMicrosoft } from "./readers/microsoft.ts";
import { readPinterest } from "./readers/pinterest.ts";
import { readReddit } from "./readers/reddit.ts";
import { readSnapchat } from "./readers/snapchat.ts";
import { readTikTok } from "./readers/tiktok.ts";

/** One ad network. */
export interface AdNetwork {
  readonly id: NetworkId;
  /** Chrome match patterns for the addresses where it collects. */
  readonly matchPatterns: readonly string[];
  /** Hosts that only collect ad data, every request to which is stopped on a checkout tab. */
  readonly collectionHosts: readonly string[];
  /**
   * Host-and-path beginnings, as regular-expression text, for collection addresses on hosts that
   * also serve other things (Facebook, Google), stopped on a checkout tab.
   */
  readonly collectionPathPatterns: readonly string[];
  /**
   * Chrome `urlFilter`s for more such addresses, each its own rule on a checkout tab: the one
   * regular expression the patterns share is close to the size Chrome allows.
   */
  readonly collectionFilters?: readonly string[];
  /** Chrome `urlFilter`s that stop its shopping events on any page, where the event is in the address. */
  readonly everywhereFilters: readonly string[];
  readonly read: (request: SeenRequest) => AdEvent[];
}

/** Every network, in the order the popup lists them. */
export const AD_NETWORKS: readonly AdNetwork[] = [
  {
    id: "meta",
    matchPatterns: ["*://*.facebook.com/tr*", "*://*.facebook.com/privacy_sandbox/pixel/*"],
    collectionHosts: [],
    collectionPathPatterns: ["facebook\\.com/(tr[/?]|tr$|privacy_sandbox/)"],
    everywhereFilters: ["Purchase", "InitiateCheckout", "AddPaymentInfo"].flatMap((eventName) => [
      `||facebook.com/tr*^ev=${eventName}^`,
      `||facebook.com/privacy_sandbox/pixel/*^ev=${eventName}^`,
    ]),
    read: readMeta,
  },
  {
    id: "tiktok",
    matchPatterns: [
      "*://analytics.tiktok.com/*",
      "*://analytics-sg.tiktok.com/*",
      "*://analytics-ipv6.tiktokw.us/*",
    ],
    collectionHosts: [
      "analytics.tiktok.com",
      "analytics-sg.tiktok.com",
      "analytics-ipv6.tiktokw.us",
    ],
    collectionPathPatterns: [],
    everywhereFilters: [],
    read: readTikTok,
  },
  {
    id: "google-ads",
    matchPatterns: [
      "*://*.googleadservices.com/*",
      "*://www.google.com/pagead/*",
      "*://www.google.com/ccm/*",
      "*://www.google.com/measurement/*",
      "*://www.google.com/rmkt/*",
      "*://googleads.g.doubleclick.net/pagead/viewthroughconversion/*",
      "*://*.doubleclick.net/ccm/*",
      "*://*.doubleclick.net/ddm/activity/*",
      "*://*.doubleclick.net/activity*",
      "*://*.googlesyndication.com/ccm/*",
      "*://*.googlesyndication.com/ddm/activity/*",
    ],
    collectionHosts: ["googleadservices.com", "doubleclick.net", "ade.googlesyndication.com"],
    collectionFilters: ["||googlesyndication.com/ccm/"],
    collectionPathPatterns: [
      "google\\.[a-z]+(\\.[a-z]+)?/(pagead|ccm|rmkt|measurement|ads|g/s|g/collect)",
    ],
    everywhereFilters: [
      "||googleadservices.com/pagead/conversion/",
      "||googleadservices.com/ccm/conversion/",
      "||google.com/pagead/1p-conversion/",
      "||google.com/measurement/conversion",
      "||google.com/measurement/1p-conversion",
      "||google.com/ccm/*^en=purchase^",
      "||doubleclick.net/ccm/*^en=purchase^",
      "||googlesyndication.com/ccm/*^en=purchase^",
    ],
    read: readGoogleAds,
  },
  {
    id: "google-analytics",
    matchPatterns: [
      "*://*.google-analytics.com/g/*",
      "*://analytics.google.com/g/*",
      "*://www.google.com/g/*",
      "*://stats.g.doubleclick.net/g/*",
    ],
    collectionHosts: ["google-analytics.com", "analytics.google.com"],
    collectionPathPatterns: [],
    everywhereFilters: [
      "||google-analytics.com/g/*^en=purchase^",
      "||analytics.google.com/g/*^en=purchase^",
      "||www.google.com/g/*^en=purchase^",
      "||stats.g.doubleclick.net/g/*^en=purchase^",
    ],
    read: readGoogleAnalytics,
  },
  {
    id: "pinterest",
    matchPatterns: ["*://ct.pinterest.com/*"],
    collectionHosts: ["ct.pinterest.com"],
    collectionPathPatterns: [],
    everywhereFilters: ["||ct.pinterest.com/*^event=checkout^"],
    read: readPinterest,
  },
  {
    id: "snapchat",
    matchPatterns: ["*://tr.snapchat.com/*", "*://tr6.snapchat.com/*"],
    collectionHosts: ["tr.snapchat.com", "tr6.snapchat.com"],
    collectionPathPatterns: [],
    everywhereFilters: ["||tr.snapchat.com/p*^ev=PURCHASE^", "||tr6.snapchat.com/p*^ev=PURCHASE^"],
    read: readSnapchat,
  },
  {
    id: "reddit",
    matchPatterns: ["*://alb.reddit.com/rp*"],
    collectionHosts: ["alb.reddit.com"],
    collectionPathPatterns: [],
    everywhereFilters: ["||alb.reddit.com/rp*^event=Purchase^"],
    read: readReddit,
  },
  {
    id: "microsoft",
    matchPatterns: ["*://bat.bing.com/*", "*://bat.bing.net/*"],
    collectionHosts: ["bat.bing.com", "bat.bing.net"],
    collectionPathPatterns: [],
    everywhereFilters: [
      "||bat.bing.com/action*^ea=purchase^",
      "||bat.bing.net/action*^ea=purchase^",
    ],
    read: readMicrosoft,
  },
];

/** Every match pattern of every network, for the `webRequest` listener's filter. */
export const ALL_MATCH_PATTERNS: readonly string[] = AD_NETWORKS.flatMap(
  (network) => network.matchPatterns,
);

/** Read a request with each network's reader; at most one network's address matches. */
export function readAdRequest(request: SeenRequest): AdEvent[] {
  for (const network of AD_NETWORKS) {
    const events = network.read(request);
    if (events.length > 0) {
      return events;
    }
  }
  return [];
}

/**
 * Return the network whose own script an address is, or undefined. Stopping the script stops every
 * event it would have sent, so the receipt has to name the network from the script alone.
 */
export function networkOfScript(address: string): NetworkId | undefined {
  const url = safeUrl(address);
  return url === null
    ? undefined
    : AD_NETWORKS.find((network) =>
        network.collectionHosts.some(
          (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
        ),
      )?.id;
}
