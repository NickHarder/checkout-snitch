# Checkout Snitch: Chrome Web Store listing

A draft for the owner's wording, in the family's voice (the Extensions brand guide): one verb-first
summary, then the closing line. The owner approves the words and submits.

| Field | Draft |
|---|---|
| Name | Checkout Snitch |
| Summary (132 characters at most) | Shows what your checkout tells Meta, TikTok and Google, and stops it. Nothing leaves your browser. (98 characters; the manifest's `description`, word for word) |
| Category | Privacy & Security |
| Language | English |
| Icon | `src/icons/icon-128.png`, drawn from `src/icons/icon.svg` |
| Screenshots (1280x800) | `store/images/screenshot-1-effect.png` (the order page with the popup), `screenshot-2-before-after.png` (stopping off and on), `screenshot-3-popup.png` (the four network cards), `screenshot-4-control.png` (past receipts), `screenshot-5-privacy.png` |
| Small promo tile (440x280) | `store/images/promo-tile-440x280.png` |
| Marquee promo tile (1400x560) | `store/images/marquee-tile-1400x560.png` |
| Promo video | `store/promo-trailer.mp4` (40 seconds, 1920x1080, music), uploaded to YouTube by the owner. `store/promo-video.mp4` (15 seconds, 1280x720) for X and LinkedIn, `store/promo-short.mp4` (15 seconds, 1080x1920) for Shorts, Reels and TikTok |
| Support URL | https://nickharder.github.io/plot-armor-site/support.html#checkout-snitch (the section is still to add on the family site) |
| Privacy policy | https://nickharder.github.io/plot-armor-site/checkout-snitch/privacy.html, a copy of `src/privacy.html` (still to publish) |

Every page shown is the made-up shop in `store/demo-order.html`: no real shop's name or look, and
no network's logo; the networks are named in plain text, to say what it covers.

## Description

Most shops tell Meta, TikTok and Google what you bought, for how much, and often a scrambled copy of
your email. Checkout Snitch shows you that receipt and stops your browser sending it.

- Shows, network by network, what a checkout sent: the total, the items, the order number and which personal details were attached.
- Stops every request to eight ad networks on checkout, payment and order-confirmation pages, and purchase events everywhere.
- Counts on the toolbar icon how many networks tried to see your shopping.
- Keeps 30 days of past receipts in your browser, forgotten in one click.
- Allows any shop in one click if its checkout gets stuck.

Covers Meta, TikTok, Google Ads, Google Analytics, Pinterest, Snapchat, Reddit and Microsoft Ads.
A shop can also send your order from its own server, which no extension can see or stop.

Checkout Snitch reads only requests to those ad networks, and keeps receipts in your browser's own
storage. It has no account, no analytics and no server. Nothing leaves your browser.

Checkout Snitch is an extension by Nick Harder: the web, minus the catch.

## Permission justifications

| Permission | Justification |
|---|---|
| Host access to all sites | Shops can be on any address, and Chrome only shows an extension the requests of pages it has access to. Checkout Snitch reads only requests to eight ad networks. |
| `webRequest` | Reads requests to the eight ad networks, and their bodies, to show what they carry. It never changes or delays a request. |
| `declarativeNetRequest` | Stops those requests with Chrome's own blocking rules. |
| `webNavigation` | Sees a tab start loading a checkout page, so the stop rule is in place before the page sends anything. |
| `scripting` | Draws the note on an order page where a purchase event was seen. |
| `storage` | Keeps the switches, the allowed sites and the past receipts in the browser. |

**Single purpose:** shows and stops what checkout pages send to ad networks.

## Privacy practices tab

- **Data collected:** "Website content" (the ad-network requests a page sends) and "Web history"
  (the site of each saved receipt), both handled only in the browser.
- **Certifications:** not sold to third parties; not used or transferred for purposes unrelated to
  the single purpose; not used to determine creditworthiness or for lending.
- **Remote code:** none.
