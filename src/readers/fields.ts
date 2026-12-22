/**
 * Helpers every network reader shares: one flat list of a request's fields from its address and
 * its body, numbers and JSON read without throwing, and telling a scrambled value from a plain one.
 */
import type { OrderItem, PersonalField, PersonalFieldSent, SeenRequest } from "../ad-event.ts";

/** A request's fields by name, first value wins, from the address, then a form or urlencoded body. */
export type RequestFields = ReadonlyMap<string, string>;

/** True when a body's text looks like `a=1&b=2` rather than JSON or binary. */
function looksUrlEncoded(bodyText: string): boolean {
  const trimmedText = bodyText.trim();
  return trimmedText.length > 0 && !trimmedText.startsWith("{") && !trimmedText.startsWith("[")
    ? /^[^=&\s]+=/.test(trimmedText)
    : false;
}

/** Return the fields of a query string such as `a=1&b=2`, first value of each name. */
export function fieldsOfQuery(queryText: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const [name, value] of new URLSearchParams(queryText)) {
    if (!fields.has(name)) {
      fields.set(name, value);
    }
  }
  return fields;
}

/**
 * Return the fields of a `multipart/form-data` body Chrome handed over as bytes, or none when the
 * text is not one. Meta posts its larger events this way.
 */
export function fieldsOfMultipart(bodyText: string): Map<string, string> {
  const fields = new Map<string, string>();
  const boundary = /^--[^\r\n]+/.exec(bodyText)?.[0];
  if (boundary === undefined) {
    return fields;
  }
  for (const part of bodyText.split(boundary)) {
    const headerEnd = part.indexOf("\r\n\r\n");
    const name = /;\s*name="([^"]*)"/i.exec(part.slice(0, Math.max(0, headerEnd)))?.[1];
    if (name !== undefined && !fields.has(name)) {
      fields.set(name, part.slice(headerEnd + 4).replace(/\r\n$/, ""));
    }
  }
  return fields;
}

/** Return every field of a request, the address's first, then the body's for names not yet seen. */
export function requestFields(request: SeenRequest): RequestFields {
  const fields = fieldsOfQuery(safeUrl(request.url)?.search ?? "");
  for (const [name, values] of Object.entries(request.formFields ?? {})) {
    const firstValue = values[0];
    if (firstValue !== undefined && !fields.has(name)) {
      fields.set(name, firstValue);
    }
  }
  if (request.bodyText !== undefined) {
    const bodyFields = looksUrlEncoded(request.bodyText)
      ? fieldsOfQuery(request.bodyText)
      : fieldsOfMultipart(request.bodyText);
    for (const [name, value] of bodyFields) {
      if (!fields.has(name)) {
        fields.set(name, value);
      }
    }
  }
  return fields;
}

/** Parse an address, or return null when it is not one. */
export function safeUrl(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** Parse JSON, or return undefined when the text is not JSON. */
export function safeJson(text: string | undefined): unknown {
  if (text === undefined || text.trim() === "") {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Read a number from a field's value or a JSON value; anything else gives undefined. A comma before
 * one or two last digits is a decimal comma ("41,99"); any other comma groups thousands.
 */
export function numberFrom(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value !== "string" || value.trim() === "") {
    return undefined;
  }
  const compactText = value.replace(/\s/g, "");
  const parsedNumber = Number(
    /,\d{1,2}$/.test(compactText)
      ? compactText
          .replace(/\./g, "")
          .replace(/,(?=\d{1,2}$)/, ".")
          .replace(/,/g, "")
      : compactText.replace(/,/g, ""),
  );
  return Number.isFinite(parsedNumber) ? parsedNumber : undefined;
}

/** The longest text kept from one field: a page can write anything into a request. */
const MOST_TEXT_CHARACTERS = 200;

/** The most items kept from one event. */
const MOST_ITEMS = 50;

/** Characters that draw nothing or reorder the text around them: controls and direction marks. */
const INVISIBLE_CHARACTERS = /[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu;

/** Read a non-empty, printable string from a JSON or field value, numbers written out. */
export function textFrom(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmedText = value
    .slice(0, MOST_TEXT_CHARACTERS)
    .replace(INVISIBLE_CHARACTERS, " ")
    .trim();
  return trimmedText === "" ? undefined : trimmedText;
}

/**
 * Read a product's name, without the variant shops leave on when there is none: Shopify's
 * "Blue mug - Default Title", or "Blue mug - null".
 */
export function nameFrom(value: unknown): string | undefined {
  return textFrom(textFrom(value)?.replace(/ - (?:Default Title|null|undefined)$/, ""));
}

/** Read a three-letter currency code, upper case, or undefined. */
export function currencyFrom(value: unknown): string | undefined {
  const currencyText = textFrom(value)?.toUpperCase();
  return currencyText !== undefined && /^[A-Z]{3}$/.test(currencyText) ? currencyText : undefined;
}

/**
 * The digests of an empty text: MD5, SHA-1, SHA-256 in hex and in base64. Shops' tags send them for
 * a shopper who has typed nothing, so they say nothing about the person.
 */
const DIGESTS_OF_NOTHING: ReadonlySet<string> = new Set([
  "d41d8cd98f00b204e9800998ecf8427e",
  "da39a3ee5e6b4b0d3255bfef95601890afd80709",
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU",
  "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=",
]);

/** True when a personal field's value says something: it is neither empty nor a digest of nothing. */
export function saysSomething(value: string): boolean {
  return value !== "" && !DIGESTS_OF_NOTHING.has(value);
}

/**
 * True when a value is a digest, how networks scramble: MD5, SHA-1 or SHA-256 in hex, or SHA-256 in
 * base64 (43 characters, how Google's tag writes it).
 */
export function isScrambled(value: string): boolean {
  return /^(?:[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64}|[\w+/-]{43}=?)$/i.test(value.trim());
}

/** Return a JSON value as a plain object, or undefined. */
export function objectFrom(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Return a JSON value as an array, or an empty one. */
export function arrayFrom(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Return the personal fields found, from a list of field names to look for and the values sent.
 * A field counts once, however many names carried it; an empty value does not count.
 */
export function personalFieldsFrom(
  namesByField: ReadonlyArray<readonly [PersonalField, readonly string[]]>,
  sentValueNamed: (name: string) => unknown,
): PersonalFieldSent[] {
  const found: PersonalFieldSent[] = [];
  for (const [field, names] of namesByField) {
    for (const name of names) {
      const sentText = textFrom(sentValueNamed(name));
      if (sentText !== undefined && saysSomething(sentText)) {
        found.push({ field, isHashed: isScrambled(sentText) });
        break;
      }
    }
  }
  return found;
}

/** Keep only items that name something, drop duplicates by id or name, and keep at most 50. */
export function distinctItems(items: readonly OrderItem[]): OrderItem[] {
  const seenKeys = new Set<string>();
  const kept: OrderItem[] = [];
  for (const item of items) {
    const itemKey = item.id ?? item.name;
    if (itemKey === undefined || seenKeys.has(itemKey)) {
      continue;
    }
    seenKeys.add(itemKey);
    kept.push(item);
    if (kept.length === MOST_ITEMS) {
      break;
    }
  }
  return kept;
}

/** Read a comma-separated list of product ids. */
export function itemsFromIds(idsText: string | undefined): OrderItem[] {
  return distinctItems((idsText ?? "").split(",").map((itemId) => ({ id: textFrom(itemId) })));
}
