# Checkout Snitch

A Chrome extension that shows what a shop's checkout tells Meta, TikTok, Google and other ad
networks about your order, and stops it. Nothing leaves your browser.

Part of Nick Harder's family with No Sale, Plainlink, Plot Armor, Stand-In, Same Size and Pen Name:
one catch removed, in your browser. The plan, with its features, UI and limits, is the
[Checkout Snitch plan](https://claude.ai/artifact/U4ZSCYet3tPmTeu9whKCWF).

## What it does

- **Receipt.** Reads every request a tab sends to Meta, TikTok, Google Ads, Google Analytics,
  Pinterest, Snapchat, Reddit or Microsoft Ads, and writes what it said in plain words:
  `Purchase · $41.99`, `2 items: Blue mug, Tea towel`, `Order number 10432`, `Your email, scrambled`.
- **Stop.** On by default. On checkout, payment and order-confirmation pages every request to
  those networks is stopped, hidden frames and scripts included; on other pages, purchase, checkout
  and conversion events that name themselves in the address are stopped. Chrome's own rules do the
  stopping, so nothing is ever delayed.
- **Badge.** How many networks this tab tried to tell about your shopping.
- **Order-page note.** After a purchase, a small card in the corner says how many were stopped.
- **Past receipts.** The last 50 purchases, kept 30 days in your browser. Forget one or all, with
  undo. Purchases in an incognito window are never saved.
- **Allow this site.** For a shop whose checkout breaks.

It cannot see what a shop sends from its own server (Meta's Conversions API and the like), and
says so on the welcome page and in the popup.

## Build and try it

```bash
npm ci
npm run build       # dist/: load it at chrome://extensions with Developer mode, "Load unpacked"
npm run typecheck && npm run lint && npm test
npm run e2e         # build, then the extension in Chromium on a made-up shop
npm run package     # checkout-snitch-<version>.zip for the Chrome Web Store
node tools/make-icons.ts   # redraw the PNG icons from src/icons/*.svg
node tools/make-store-images.ts    # store/images/: five screenshots and both promo tiles
node tools/make-promo-videos.ts    # store/promo-*.mp4: the trailer, the wide cut and the short
```

The store images and the trailer's note are drawn from the built extension on the made-up shop
(`store/demo-order.html`, `store/demo-mug-order.html`), in the family's shared frames (`tools/store-frames.ts`,
`tools/promo-stage.ts`, `tools/promo-music.ts`), with Inter pinned in `store/fonts/` (SIL Open Font
License). The listing, permission justifications and privacy answers are in
[`docs/store/listing.md`](docs/store/listing.md).

## Layout

| Path | What it is |
|---|---|
| `src/readers/` | One reader per network: its request format to one `AdEvent` shape (`src/ad-event.ts`). |
| `src/networks.ts` | Every network: name, match patterns, the filters that stop it, its reader. |
| `src/checkout-address.ts` | Tells a checkout, payment or confirmation page by its address. |
| `src/after-checkout.ts` | Tells an order page whose address does not say so, by the way the tab came to it. |
| `src/stop-rules.ts` | Chrome's blocking rules: everywhere rules and a few rules per checkout tab. |
| `src/receipt.ts` | A tab's receipt, its plain-word lines, the badge and the note's sentence. |
| `src/summary-lines.ts` | Draws those lines, for the popup and the past receipts alike. |
| `src/network-names.ts` | The networks' names and order, apart from the readers so pages stay small. |
| `src/past-receipts.ts` | Saved purchases: build, prune to 30 days and 50. |
| `src/background.ts` | The service worker that reads requests, keeps receipts and rules in step. |
| `src/order-note.ts` | The note drawn on an order page, in a closed shadow root. |
| `src/popup.*`, `src/receipts.*`, `src/welcome.html`, `src/privacy.html` | The family's pages. |
| `store/demo-*.html` | A made-up shop for the end-to-end test and the store images. |
