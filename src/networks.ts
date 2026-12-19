/**
 * The ad networks Checkout Snitch knows: each one's name as shown, the addresses Chrome is asked
 * to report (`webRequest` match patterns), the Chrome blocking filters that stop it on a checkout
 * tab, the filters that stop its shopping events everywhere, and its reader.
 */
import type { AdEvent, NetworkId, SeenRequest } from "./ad-event.ts";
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
  /** The name a shopper knows it by. */
  readonly displayName: string;
  /** Chrome match patterns for the addresses where it collects. */
  readonly matchPatterns: readonly string[];
  /** Hosts that only collect ad data, every request to which is stopped on a checkout tab. */
  readonly collectionHosts: readonly string[];
  /**
   * Host-and-path beginnings, as regular-expression text, for collection addresses on hosts that
   * also serve other things (Facebook, Google), stopped on a checkout tab.
   */
  readonly collectionPathPatterns: readonly string[];
  /** Chrome `urlFilter`s that stop its shopping events on any page, where the event is in the address. */
  readonly everywhereFilters: readonly string[];
  readonly read: (request: SeenRequest) => AdEvent[];
}

/** Every network, in the order the popup lists them. */
export const AD_NETWORKS: readonly AdNetwork[] = [
  {
    id: "meta",
    displayName: "Meta",
    matchPatterns: ["*://*.facebook.com/tr*"],
    collectionHosts: [],
    collectionPathPatterns: ["facebook\\.com/tr"],
    everywhereFilters: [
      "||facebook.com/tr*ev=Purchase",
      "||facebook.com/tr*ev=InitiateCheckout",
      "||facebook.com/tr*ev=AddPaymentInfo",
    ],
    read: readMeta,
  },
  {
    id: "tiktok",
    displayName: "TikTok",
    matchPatterns: ["*://analytics.tiktok.com/api/v2/pixel*"],
    collectionHosts: ["analytics.tiktok.com"],
    collectionPathPatterns: [],
    everywhereFilters: [],
    read: readTikTok,
  },
  {
    id: "google-ads",
    displayName: "Google Ads",
    matchPatterns: [
      "*://*.googleadservices.com/pagead/conversion/*",
      "*://www.google.com/pagead/1p-conversion/*",
      "*://googleads.g.doubleclick.net/pagead/viewthroughconversion/*",
    ],
    collectionHosts: ["googleadservices.com", "googleads.g.doubleclick.net"],
    collectionPathPatterns: ["google\\.com/pagead/1p-conversion/"],
    everywhereFilters: [
      "||googleadservices.com/pagead/conversion/",
      "||google.com/pagead/1p-conversion/",
    ],
    read: readGoogleAds,
  },
  {
    id: "google-analytics",
    displayName: "Google Analytics",
    matchPatterns: ["*://*.google-analytics.com/g/collect*", "*://analytics.google.com/g/collect*"],
    collectionHosts: ["google-analytics.com"],
    collectionPathPatterns: ["analytics\\.google\\.com/g/collect"],
    everywhereFilters: [
      "||google-analytics.com/g/collect*en=purchase",
      "||analytics.google.com/g/collect*en=purchase",
    ],
    read: readGoogleAnalytics,
  },
  {
    id: "pinterest",
    displayName: "Pinterest",
    matchPatterns: ["*://ct.pinterest.com/*"],
    collectionHosts: ["ct.pinterest.com"],
    collectionPathPatterns: [],
    everywhereFilters: ["||ct.pinterest.com/*event=checkout"],
    read: readPinterest,
  },
  {
    id: "snapchat",
    displayName: "Snapchat",
    matchPatterns: ["*://tr.snapchat.com/*", "*://tr6.snapchat.com/*"],
    collectionHosts: ["tr.snapchat.com", "tr6.snapchat.com"],
    collectionPathPatterns: [],
    everywhereFilters: [],
    read: readSnapchat,
  },
  {
    id: "reddit",
    displayName: "Reddit",
    matchPatterns: ["*://alb.reddit.com/rp.gif*"],
    collectionHosts: ["alb.reddit.com"],
    collectionPathPatterns: [],
    everywhereFilters: ["||alb.reddit.com/rp.gif*event=Purchase"],
    read: readReddit,
  },
  {
    id: "microsoft",
    displayName: "Microsoft Ads",
    matchPatterns: ["*://bat.bing.com/action/*"],
    collectionHosts: ["bat.bing.com"],
    collectionPathPatterns: [],
    everywhereFilters: ["||bat.bing.com/action/*ea=purchase"],
    read: readMicrosoft,
  },
];

/** Thrown when an id names no network, which only a code change can cause. */
export class UnknownNetworkError extends Error {
  override readonly name = "UnknownNetworkError";
}

/** Return a network by its id. */
export function networkById(networkId: NetworkId): AdNetwork {
  const network = AD_NETWORKS.find((candidate) => candidate.id === networkId);
  if (network === undefined) {
    throw new UnknownNetworkError(`No ad network has the id ${networkId}.`);
  }
  return network;
}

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
