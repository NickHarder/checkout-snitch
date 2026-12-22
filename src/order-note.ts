/**
 * The order-page note: a small card in the page's bottom corner, drawn only on a page where a
 * purchase event was seen. `chrome.scripting.executeScript` runs `drawOrderNote` in the page's
 * isolated world, so the function must stand alone: no imports, no names from outside it. It builds
 * its DOM node by node (pages may enforce Trusted Types) inside a closed shadow root, so the shop's
 * styles cannot reach it, and never takes focus.
 */

/**
 * Draw or update the note. `receiptId` is passed back when the shopper asks to see the receipt; it
 * is "" when none was saved (incognito), and the note then has no such button. Once closed, the
 * note stays closed for that page.
 * Runs in the page: everything it uses is defined inside it.
 */
export function drawOrderNote(noteText: string, receiptId: string): void {
  // Kept in the extension's own world, where the page can neither read nor plant it.
  const world = globalThis as { checkoutSnitchNoteText?: HTMLElement };
  if (world.checkoutSnitchNoteText !== undefined) {
    if (world.checkoutSnitchNoteText.textContent !== noteText) {
      world.checkoutSnitchNoteText.textContent = noteText;
    }
    return;
  }
  const host = document.createElement("checkout-snitch-note");
  host.style.setProperty("all", "initial");
  host.style.setProperty("position", "fixed");
  host.style.setProperty("inset-block-end", "16px");
  host.style.setProperty("inset-inline-end", "16px");
  host.style.setProperty("z-index", "2147483647");
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host { color-scheme: light dark; }
    .card {
      --ground: #ffffff; --ink: #1f2430; --muted: #666a76; --hairline: #e4ded1;
      --accent: #8e1f57; --on-accent: #ffffff;
      box-sizing: border-box; max-width: 340px; padding: 14px 16px 12px;
      overflow-wrap: anywhere; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif;
      color: var(--ink); background: var(--ground);
      border: 1px solid var(--hairline); border-inline-start: 4px solid var(--accent);
      border-radius: 10px; box-shadow: 0 6px 24px rgba(31, 36, 48, 0.18);
      animation: rise 180ms ease-out;
    }
    @media (prefers-color-scheme: dark) {
      .card { --ground: #141a28; --ink: #f5f1e8; --muted: #a9adb8; --hairline: #2a3142;
        --accent: #f6a6c9; --on-accent: #141a28; }
    }
    @media (prefers-reduced-motion: reduce) { .card { animation: none; } }
    @keyframes rise { from { transform: translateY(8px); opacity: 0; } to { transform: none; opacity: 1; } }
    .name { margin: 0 0 2px; font-size: 12px; font-weight: 700; color: var(--accent); letter-spacing: 0.01em; }
    .text { margin: 0 0 10px; }
    .actions { display: flex; gap: 8px; justify-content: flex-end; }
    button {
      font: inherit; font-size: 13px; padding: 5px 12px; border-radius: 999px; cursor: pointer;
      border: 1px solid var(--accent); background: transparent; color: var(--ink);
    }
    button.primary { background: var(--accent); color: var(--on-accent); font-weight: 600; }
    button:focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; }
  `;
  const card = document.createElement("div");
  card.className = "card";
  card.setAttribute("role", "region");
  card.setAttribute("aria-label", "Checkout Snitch");
  const name = document.createElement("p");
  name.className = "name";
  name.textContent = "Checkout Snitch";
  const text = document.createElement("p");
  text.className = "text";
  text.setAttribute("role", "status");
  world.checkoutSnitchNoteText = text;
  const actions = document.createElement("div");
  actions.className = "actions";
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.textContent = "Close";
  closeButton.addEventListener("click", () => {
    host.remove();
  });
  const receiptButton = document.createElement("button");
  receiptButton.type = "button";
  receiptButton.className = "primary";
  receiptButton.textContent = "See receipt";
  receiptButton.addEventListener("click", () => {
    void chrome.runtime.sendMessage({ kind: "open-receipt", receiptId });
  });
  actions.append(closeButton);
  if (receiptId !== "") {
    actions.append(receiptButton);
  }
  card.append(name, text, actions);
  shadow.append(style, card);
  (document.body ?? document.documentElement).append(host);
  // Written after the status line is on the page, so a screen reader announces it.
  text.textContent = noteText;
}
