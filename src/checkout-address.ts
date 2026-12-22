/**
 * Tell a checkout, payment or order-confirmation page from any other page by its address alone,
 * so Chrome's stop rule for the tab is in place before the page sends anything. The words are the
 * ones shop platforms use: Shopify's `/checkouts/` and `/thank_you`, WooCommerce's
 * `/checkout/order-received/`, Magento's `/checkout/onepage/success/`, BigCommerce's
 * `/checkout/order-confirmation`, and the many shops that write `/thank-you` or `/confirmation`.
 */
import { safeUrl } from "./readers/fields.ts";

/**
 * Path words that mark a checkout, payment or confirmation page, matched as whole path parts with
 * underscores read as hyphens. The shop platforms' translated pages follow the English ones.
 */
const CHECKOUT_PATH_WORDS: readonly string[] = [
  "checkouts",
  "payment",
  "payments",
  "pay",
  "billing",
  "order-confirmation",
  "orderconfirmation",
  "order-confirmed",
  "order-complete",
  "ordercomplete",
  "order-success",
  "order-summary",
  "order-received",
  "confirmation",
  "thank-you",
  "thankyou",
  "thanks",
  "success",
  "place-order",
  "placeorder",
  "review-order",
  "purchase",
  "buy",
  // German, French, Spanish, Italian, Dutch, Portuguese, Polish.
  "kasse",
  "zahlung",
  "bestellung",
  "danke",
  "commande",
  "paiement",
  "merci",
  "finalizar-compra",
  "pago",
  "pedido",
  "gracias",
  "cassa",
  "pagamento",
  "ordine",
  "grazie",
  "afrekenen",
  "bestelling",
  "bedankt",
  "obrigado",
  "zamowienie",
];

/** Query fields that hold the page's path on shops that route by query (OpenCart, PrestaShop). */
const ROUTE_FIELD_NAMES: readonly string[] = ["route", "controller"];

/** Host names that start with one of these are a shop's checkout (checkout.shop.com, pay.shop.com). */
const CHECKOUT_HOST_PREFIXES: readonly string[] = [
  "checkout.",
  "secure-checkout.",
  "securecheckout.",
  "pay.",
  "payment.",
  "payments.",
];

/** Return the lower-cased parts of a path, `/Checkout/Step_2` giving `checkout`, `step-2`. */
function pathParts(pathname: string): string[] {
  return pathname
    .toLowerCase()
    .replaceAll("_", "-")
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
  const routes = ROUTE_FIELD_NAMES.map((fieldName) => url.searchParams.get(fieldName) ?? "");
  const parts = pathParts([url.pathname, ...routes].join("/"));
  // "checkout" also ends a part: one-page-checkout, onestepcheckout, guest-checkout.
  const hasCheckoutWord = parts.some(
    (part) =>
      /checkout(?:$|[.-])/.test(part) ||
      CHECKOUT_PATH_WORDS.some(
        (word) => part === word || part.startsWith(`${word}.`) || part.startsWith(`${word}-`),
      ),
  );
  const isOrderPage = parts.some(
    (part, index) => (part === "order" || part === "orders") && parts[index + 1] !== undefined,
  );
  return hasCheckoutWord || isOrderPage;
}

/** Return the website an address belongs to, without a leading `www.`, or "" when it is not one. */
export function siteOf(address: string): string {
  const url = safeUrl(address);
  const isWebsite = url?.protocol === "https:" || url?.protocol === "http:";
  const hostname = isWebsite ? url.hostname.toLowerCase() : "";
  return hostname.startsWith("www.") ? hostname.slice(4) : hostname;
}
