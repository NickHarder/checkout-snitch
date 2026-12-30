# Privacy Policy — Checkout Snitch

**Last updated:** December 2026

**Nothing leaves your browser.** Checkout Snitch runs entirely locally in Chrome to show what a store's checkout sends to ad and analytics networks and block those tracking requests on your device.

## Data Collection, Analytics, and Accounts

- **No accounts:** Checkout Snitch does not require or support user accounts.
- **No analytics or telemetry:** Checkout Snitch collects zero usage analytics, crash reports, or tracking metrics.
- **No network requests or data sharing:** Checkout Snitch makes zero network requests of its own, operates no remote server, and never transmits, shares, or sells your personal data, order details, or browsing history to the developer or any third party.

## Permissions and What Checkout Snitch Reads

- **`webRequest` and `<all_urls>` host permissions:** Checkout Snitch inspects only outgoing requests sent by web pages to the eight supported ad and analytics networks (Meta, TikTok, Google Ads, Google Analytics, Pinterest, Snapchat, Reddit, and Microsoft Ads) so it can summarize in plain language what those requests carried. It never reads what you type, general page content, or requests to any other domains.
- **`webNavigation`:** Reads tab navigation URLs locally to distinguish checkout, payment, and order-confirmation pages from other pages.
- **`declarativeNetRequest`:** Applies Chrome's native blocking rules locally to stop tracking requests to those networks during checkout and purchase events.
- **`scripting`:** Used only to display the small optional confirmation card in a closed shadow root on order-confirmation pages.

## Local Storage (`chrome.storage`)

Everything Checkout Snitch stores remains strictly inside Chrome's extension storage in your browser (never synced off-device):

- **Active tab state (cleared when the tab closes):** Plain-language summary of what that tab attempted to send to each supported network, and which store checkout preceded an order confirmation page.
- **Past receipts (up to the last 50 purchases, retained for 30 days):** The store hostname, timestamp, and plain-language summary (order total, item names, order number, and the *categories* of personal data attached—for example, "email, scrambled"). The underlying personal details or hashed values themselves are **never** stored. Purchases made in incognito windows are **never** saved.
- **Settings:** Your switches and any stores you chose to allow.

## Deleting Your Data

- On the **Past receipts** page, use **"Forget"** to remove an individual receipt or **"Forget all receipts"** to delete all saved receipts.
- Closing a tab clears that tab's live receipt.
- Uninstalling Checkout Snitch from Chrome permanently deletes all locally stored data.

## Contact

If you have privacy questions or want to report an issue, email **me@nickharder.dev** or open an issue at <https://github.com/NickHarder/checkout-snitch/issues>.
