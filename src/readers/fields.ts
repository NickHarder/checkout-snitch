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

/** Return every field of a request, the address's first, then the body's for names not yet seen. */
export function requestFields(request: SeenRequest): RequestFields {
  const fields = fieldsOfQuery(safeUrl(request.url)?.search ?? "");
  for (const [name, values] of Object.entries(request.formFields ?? {})) {
    const firstValue = values[0];
    if (firstValue !== undefined && !fields.has(name)) {
      fields.set(name, firstValue);
    }
  }
  if (request.bodyText !== undefined && looksUrlEncoded(request.bodyText)) {
    for (const [name, value] of fieldsOfQuery(request.bodyText)) {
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

/** Read a number from a field's value or a JSON value; anything else gives undefined. */
export function numberFrom(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value !== "string" || value.trim() === "") {
    return undefined;
  }
  const parsedNumber = Number(value.replace(/[,\s]/g, ""));
  return Number.isFinite(parsedNumber) ? parsedNumber : undefined;
}

/** Read a non-empty string from a JSON or field value, numbers written out. */
export function textFrom(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmedText = value.trim();
  return trimmedText === "" ? undefined : trimmedText;
}

/** Read a three-letter currency code, upper case, or undefined. */
export function currencyFrom(value: unknown): string | undefined {
  const currencyText = textFrom(value)?.toUpperCase();
  return currencyText !== undefined && /^[A-Z]{3}$/.test(currencyText) ? currencyText : undefined;
}

/** True when a value is a lowercase or uppercase SHA-256 hex digest, how networks scramble. */
export function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value.trim());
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
      if (sentText !== undefined) {
        found.push({ field, isHashed: isSha256Hex(sentText) });
        break;
      }
    }
  }
  return found;
}

/** Keep only items that name something, and drop duplicates by id or name. */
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
  }
  return kept;
}
