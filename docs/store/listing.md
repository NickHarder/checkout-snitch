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
| Screenshots (1280x800) | `store/images/screenshot-1-effect.png` (the order page with the note), `screenshot-2-before-after.png` (stopping off and on), `screenshot-3-popup.png` (the four network cards), `screenshot-4-control.png` (one past receipt, unfolded), `screenshot-5-privacy.png` (four facts) |
| Small promo tile (440x280) | `store/images/promo-tile-440x280.png` |
| Marquee promo tile (1400x560) | `store/images/marquee-tile-1400x560.png` |
| Promo video | `store/promo-trailer.mp4` (30 seconds, 1920x1080, music: one mug, what the shop tells Facebook about it, the cut, the note), uploaded to YouTube by the owner. `store/promo-video.mp4` (15 seconds, 1280x720) for X and LinkedIn, `store/promo-short.mp4` (15 seconds, 1080x1920) for Shorts, Reels and TikTok |
| Support URL | https://nickharder.github.io/plot-armor-site/support.html#checkout-snitch |
| Privacy policy | https://nickharder.github.io/plot-armor-site/checkout-snitch/privacy.html, a copy of `src/privacy.html` |

Every page shown is the made-up shop in `store/demo-order.html` and, for the trailer's note, `store/demo-mug-order.html`: no real shop's name or look, and
no network's logo; the networks are named in plain text, to say what it covers.

## Description

Many shops tell Meta, TikTok and Google what you bought, for how much, and often a scrambled copy of
your email. Checkout Snitch shows you that receipt and stops your browser sending it.

- Shows, network by network, what a checkout tried to send: the total, the items, the order number and which personal details were attached.
- Stops your browser's requests to eight trackers on checkout, payment and order pages. On other pages it stops the purchase and checkout events it can tell by their address.
- Counts on the toolbar icon how many networks the page tried to tell.
- Keeps 30 days of past receipts in your browser. Forget one or all of them, with undo.
- Lets any shop send again with one switch, if its checkout gets stuck.

Covers Meta, TikTok, Google Ads, Google Analytics, Pinterest, Snapchat, Reddit and Microsoft Ads.
A shop can also send your order from its own server, which no extension can see or stop.

Checkout Snitch reads only requests to those ad networks, and keeps receipts in your browser's own
storage. It has no account, no analytics and no server. Nothing leaves your browser.

Checkout Snitch is an extension by Nick Harder: the web, minus the catch.

## Permission justifications

| Permission | Justification |
|---|---|
| Host access to all sites | Shops can be on any address, and Chrome only shows an extension the requests of pages it has access to. Checkout Snitch reads only requests to eight trackers. |
| `webRequest` | Reads requests to the eight trackers, and their bodies, to show the reader what they carry. Also sees where a tab is redirected, so a checkout or order page is known before it arrives. It only watches: it never changes or delays a request. |
| `declarativeNetRequest` | Stops those requests with Chrome's own blocking rules: all of them from a tab on a checkout page, and named purchase and checkout events elsewhere. |
| `webNavigation` | Sees a tab start loading a checkout page, or coming back to the shop from a payment, so the stop rule is in place before the page sends anything. Also tells which page of a tab a request came from, so two orders are never mixed up. |
| `scripting` | Draws one small note on an order page after a purchase event was seen, and nowhere else. The switch "Show a note on order pages" turns it off. |
| `storage` | Keeps the switches, the allowed shops and the past receipts in the browser. |

**Single purpose:** shows and stops what checkout pages send to ad networks.

## Privacy practices tab

Chrome counts data an extension reads as handled even when it never leaves the browser, so tick:

- **Website content:** the ad-network requests a page sends.
- **Web history:** the shop's site on each receipt.
- **Financial and payment information:** the order total on each receipt. Never a card number.
- **Personally identifiable information:** a request may carry an email, phone, name or address,
  usually scrambled. Checkout Snitch notes which kind it was and never stores the detail itself.

None of it is sent anywhere. Then:

- **Certifications:** not sold to third parties; not used or transferred for purposes unrelated to
  the single purpose; not used to determine creditworthiness or for lending.
- **Remote code:** none.
