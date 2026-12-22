/**
 * Tell an order page whose address says nothing (`/bestelling-geplaatst`, `/o/8812`) by the way the
 * tab came to it: the first page back on a shop after its checkout, be it straight on or by way of
 * a payment provider. Pure: the background worker keeps one trail per tab and asks here what the
 * tab's next page is.
 */
import { isCheckoutAddress, siteOf } from "./checkout-address.ts";
import { safeUrl } from "./readers/fields.ts";

/** Where a tab has been buying, kept until it goes back to the shop's ordinary pages. */
export interface CheckoutTrail {
  /** The sites whose checkout pages it was on: a shop, and the checkout service it uses. */
  readonly sites: readonly string[];
  /** When it was last on one of them. */
  readonly checkoutMilliseconds: number;
  /** The first page back on a shop, taken for its order page, and when it opened. */
  readonly orderAddress?: string;
  readonly orderMilliseconds?: number;
}

/** How long paying elsewhere, at a bank for one, may take before the way back is forgotten. */
const LONGEST_PAYMENT_MILLISECONDS = 30 * 60 * 1000;

/** How long after the first page back another still counts: a "please wait" page before the order. */
const ORDER_HOPS_MILLISECONDS = 60 * 1000;

/** The most sites kept on one trail. */
const MOST_SITES = 5;

/** Path words of a shop's ordinary pages, where a shopper who gives up on a checkout goes. */
const ORDINARY_PATH_WORDS: ReadonlySet<string> = new Set([
  "account",
  "basket",
  "blog",
  "blogs",
  "brand",
  "brands",
  "cart",
  "categories",
  "category",
  "collection",
  "collections",
  "help",
  "item",
  "login",
  "p",
  "pages",
  "policies",
  "product",
  "products",
  "sale",
  "search",
  "shop",
  "signin",
  "store",
  "wishlist",
]);

/** True when an address is a shop's front page, a product, a cart or another ordinary page. */
function isOrdinaryAddress(address: string): boolean {
  const parts = (safeUrl(address)?.pathname ?? "/")
    .toLowerCase()
    .split("/")
    .filter((part) => part !== "");
  // One short part is a language's front page: /en, /en-gb.
  const isFrontPage =
    parts.length === 0 ||
    (parts.length === 1 && /^[a-z]{2}(?:[-_][a-z]{2})?$/.test(parts[0] ?? ""));
  return isFrontPage || parts.some((part) => ORDINARY_PATH_WORDS.has(part));
}

/** True when two sites are one shop's: the same, or one a subdomain of the other. */
function areSameShop(first: string, second: string): boolean {
  return first === second || first.endsWith(`.${second}`) || second.endsWith(`.${first}`);
}

/** Return an address without its fragment, which does not change the page. */
function pageAddress(address: string): string {
  return address.split("#", 1)[0] ?? address;
}

/** True when an address the tab goes to is, by its trail, the order page of a checkout. */
export function isAfterCheckout(
  trail: CheckoutTrail | undefined,
  address: string,
  nowMilliseconds: number,
): boolean {
  const site = siteOf(address);
  if (
    trail === undefined ||
    site === "" ||
    isOrdinaryAddress(address) ||
    !trail.sites.some((checkoutSite) => areSameShop(checkoutSite, site))
  ) {
    return false;
  }
  if (trail.orderMilliseconds === undefined) {
    return nowMilliseconds - trail.checkoutMilliseconds < LONGEST_PAYMENT_MILLISECONDS;
  }
  return (
    pageAddress(address) === trail.orderAddress ||
    nowMilliseconds - trail.orderMilliseconds < ORDER_HOPS_MILLISECONDS
  );
}

/**
 * Return a tab's trail once the shopper has moved it by hand, with the back button or a typed
 * address: no shop sends anyone to an order page that way, so only the order page already found stays.
 */
export function trailAfterMoveByHand(
  trail: CheckoutTrail | undefined,
  address: string,
): CheckoutTrail | undefined {
  return trail?.orderAddress === pageAddress(address) ? trail : undefined;
}

/** Return a tab's trail once it has opened a page, or undefined when nothing is left to follow. */
export function trailAfterPage(
  trail: CheckoutTrail | undefined,
  address: string,
  nowMilliseconds: number,
): CheckoutTrail | undefined {
  const site = siteOf(address);
  if (isCheckoutAddress(address)) {
    const earlierSites = (trail?.sites ?? []).filter((checkoutSite) => checkoutSite !== site);
    return {
      sites: [site, ...earlierSites].slice(0, MOST_SITES),
      checkoutMilliseconds: nowMilliseconds,
    };
  }
  if (trail === undefined) {
    return undefined;
  }
  if (isAfterCheckout(trail, address, nowMilliseconds)) {
    return {
      ...trail,
      orderAddress: pageAddress(address),
      orderMilliseconds: trail.orderMilliseconds ?? nowMilliseconds,
    };
  }
  const isBackAtShop = trail.sites.some((checkoutSite) => areSameShop(checkoutSite, site));
  return isBackAtShop ? undefined : trail;
}
