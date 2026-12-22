/**
 * The ad networks' names, as a shopper knows them, in the order the popup lists them. Apart from
 * `networks.ts` so the popup and the receipts page do not carry every reader.
 */
import type { NetworkId } from "./ad-event.ts";

/** Each network's name, in the order shown. */
export const NETWORK_NAMES: Readonly<Record<NetworkId, string>> = {
  meta: "Meta",
  tiktok: "TikTok",
  "google-ads": "Google Ads",
  "google-analytics": "Google Analytics",
  pinterest: "Pinterest",
  snapchat: "Snapchat",
  reddit: "Reddit",
  microsoft: "Microsoft Ads",
};

/** Every network's id, in the order shown. */
export const NETWORK_IDS_IN_ORDER = Object.keys(NETWORK_NAMES) as readonly NetworkId[];
