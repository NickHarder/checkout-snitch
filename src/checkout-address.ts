/**
 * Tell a checkout, payment or order-confirmation page from any other page by its address alone,
 * so Chrome's stop rule for the tab is in place before the page sends anything. The words are the
 * ones shop platforms use: Shopify's `/checkouts/` and `/thank_you`, WooCommerce's
 * `/checkout/order-received/`, Magento's `/checkout/onepage/success/`, BigCommerce's
 * `/checkout/order-confirmation`, and the many shops that write `/thank-you` or `/confirmation`.
 */
import { safeUrl } from "./readers/fields.ts";

/** Path words that mark a checkout, payment or confirmation page, matched as whole path parts. */
const CHECKOUT_PATH_WORDS: readonly string[] = [
  "checkout",
  "checkouts",
  "payment",
  "payments",
  "pay",
  "billing",
  "order-confirmation",
  "orderconfirmation",
  "order-confirmed",
  "confirmation",
  "order-received",
  "thank-you",
  "thankyou",
  "thank_you",
  "thanks",
  "success",
  "place-order",
  "placeorder",
  "review-order",
  "purchase",
  "buy",
];

/** Host names that start with one of these are a shop's checkout (checkout.shop.com, pay.shop.com). */
const CHECKOUT_HOST_PREFIXES: readonly string[] = [
  "checkout.",
  "secure-checkout.",
  "securecheckout.",
  "pay.",
  "payment.",
  "payments.",
];

/** Return the lower-cased parts of a path, `/Checkout/Step-2` giving `checkout`, `step-2`. */
function pathParts(pathname: string): string[] {
  return pathname
    .toLowerCase()
    .split("/")
    .filter((part) => part !== "");
}

/** True when an address is a checkout, payment or order-confirmation page. */
export function isCheckoutAddress(address: string): boolean {
  const url = safeUrl(address);
  if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return false;
  }
  const hostname = url.hostname.toLowerCase();
  if (CHECKOUT_HOST_PREFIXES.some((prefix) => hostname.startsWith(prefix))) {
    return true;
  }
  const parts = pathParts(url.pathname);
  const hasCheckoutWord = parts.some((part) =>
    CHECKOUT_PATH_WORDS.some(
      (word) => part === word || part.startsWith(`${word}.`) || part.startsWith(`${word}-`),
    ),
  );
  const isOrderPage = parts.some(
    (part, index) => (part === "order" || part === "orders") && parts[index + 1] !== undefined,
  );
  return hasCheckoutWord || isOrderPage;
}

/** Return the site an address belongs to, without a leading `www.`, or "" for none. */
export function siteOf(address: string): string {
  const hostname = safeUrl(address)?.hostname.toLowerCase() ?? "";
  return hostname.startsWith("www.") ? hostname.slice(4) : hostname;
}
