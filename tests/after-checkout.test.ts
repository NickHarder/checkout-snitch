/** The way back from a checkout: which page is the order's, when its address does not say. */
import { describe, expect, it } from "vitest";

import {
  type CheckoutTrail,
  isAfterCheckout,
  trailAfterMoveByHand,
  trailAfterPage,
} from "../src/after-checkout.ts";

/** One minute, in milliseconds. */
const MINUTE = 60_000;

/** Follow a tab through pages, each opened at a minute, and return its trail. */
function trailOf(...pages: Array<readonly [minute: number, address: string]>) {
  let trail: CheckoutTrail | undefined;
  for (const [minute, address] of pages) {
    trail = trailAfterPage(trail, address, minute * MINUTE);
  }
  return trail;
}

describe("the first page back after a checkout", () => {
  it("is the order page, straight on or by way of a payment provider", () => {
    const atCheckout = trailOf([0, "https://www.shop.example/checkout"]);
    expect(isAfterCheckout(atCheckout, "https://www.shop.example/o/8812", MINUTE)).toBe(true);
    const atBank = trailOf(
      [0, "https://checkout.shop.example/step"],
      [1, "https://bank.example/3ds"],
    );
    expect(isAfterCheckout(atBank, "https://shop.example/geplaatst", 5 * MINUTE)).toBe(true);
    expect(isAfterCheckout(atBank, "https://bank.example/again", 5 * MINUTE)).toBe(false);
    expect(isAfterCheckout(atBank, "https://other.example/geplaatst", 5 * MINUTE)).toBe(false);
    expect(isAfterCheckout(atBank, "https://shop.example/geplaatst", 31 * MINUTE)).toBe(false);
  });

  it("is not a page a shopper goes back to, and that page ends the trail", () => {
    const trail = trailOf([0, "https://shop.example/checkout"]);
    for (const address of [
      "https://shop.example/",
      "https://shop.example/en-gb",
      "https://shop.example/cart",
      "https://shop.example/products/blue-mug",
      "chrome://newtab/",
    ]) {
      expect(isAfterCheckout(trail, address, MINUTE), address).toBe(false);
    }
    expect(trailAfterPage(trail, "https://shop.example/cart", MINUTE)).toBeUndefined();
    expect(isAfterCheckout(undefined, "https://shop.example/o/8812", MINUTE)).toBe(false);
  });

  it("stays the order page when reloaded, and hands on through a waiting page", () => {
    const trail = trailOf(
      [0, "https://shop.example/checkout"],
      [1, "https://shop.example/please-wait"],
    );
    expect(isAfterCheckout(trail, "https://shop.example/o/8812", 1.5 * MINUTE)).toBe(true);
    const atOrder = trailAfterPage(trail, "https://shop.example/o/8812", 1.5 * MINUTE);
    expect(isAfterCheckout(atOrder, "https://shop.example/o/8812#top", 90 * MINUTE)).toBe(true);
    expect(isAfterCheckout(atOrder, "https://shop.example/about-us", 3 * MINUTE)).toBe(false);
    expect(trailAfterMoveByHand(atOrder, "https://shop.example/o/8812")).toBe(atOrder);
    expect(trailAfterMoveByHand(atOrder, "https://shop.example/about-us")).toBeUndefined();
  });
});
