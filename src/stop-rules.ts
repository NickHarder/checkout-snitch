/**
 * Chrome's blocking rules (`declarativeNetRequest`), built from the networks list. Two kinds:
 * rules that stop shopping events whose details sit in the address, on every page (dynamic rules,
 * ids from 1); and two rules per checkout tab that stop every request to every network from that
 * tab (session rules). Allowed sites are left out of both, and a tab on one has a rule that lets
 * everything through. No rule names resource types, so Chrome
 * applies each to everything but the page itself: networks also post events into hidden frames.
 */
import { AD_NETWORKS } from "./networks.ts";

/** The block action. */
const BLOCK_ACTION: chrome.declarativeNetRequest.RuleAction = {
  type: "block" as chrome.declarativeNetRequest.RuleActionType,
};

/** The action that lets a request through whatever lower rules say. */
const ALLOW_ACTION: chrome.declarativeNetRequest.RuleAction = {
  type: "allow" as chrome.declarativeNetRequest.RuleActionType,
};

/** What a tab's own rules do: stop every network, let every request through, or nothing. */
export type TabRule = "stop" | "allow" | "none";

/** Every filter that stops shopping events on any page. */
export const EVERYWHERE_FILTERS: readonly string[] = AD_NETWORKS.flatMap(
  (network) => network.everywhereFilters,
);

/** Return the rules that stop shopping events everywhere, leaving allowed sites alone. */
export function everywhereRules(
  allowedSites: readonly string[],
): chrome.declarativeNetRequest.Rule[] {
  return EVERYWHERE_FILTERS.map((urlFilter, filterIndex) => ({
    id: filterIndex + 1,
    priority: 1,
    action: BLOCK_ACTION,
    condition: {
      urlFilter,
      isUrlFilterCaseSensitive: false,
      ...(allowedSites.length > 0 ? { excludedInitiatorDomains: [...allowedSites] } : {}),
    },
  }));
}

/** Every host that only collects ad data. */
export const COLLECTION_HOSTS: readonly string[] = AD_NETWORKS.flatMap(
  (network) => network.collectionHosts,
);

/**
 * One small regular expression for the collection addresses on shared hosts (Facebook, Google):
 * an optional run of subdomains, then one of the networks' host-and-path beginnings. Kept short,
 * since Chrome skips a rule whose compiled expression passes 2 KB.
 */
export const COLLECTION_PATH_REGEX = `^https?://([a-z0-9-]+\\.)*(${AD_NETWORKS.flatMap(
  (network) => network.collectionPathPatterns,
).join("|")})`;

/**
 * Return the rule that lets everything through on a tab at an allowed site. The everywhere rules
 * leave an allowed site out by the address a request came from, which a sandboxed frame hides;
 * shops run their ad scripts in such frames.
 */
export function allowedTabRules(
  tabId: number,
  ruleId: number,
): chrome.declarativeNetRequest.Rule[] {
  return [{ id: ruleId, priority: 2, action: ALLOW_ACTION, condition: { tabIds: [tabId] } }];
}

/** Return what a tab's present rules do, given the rules that name it. */
export function tabRuleOf(tabRules: readonly chrome.declarativeNetRequest.Rule[]): TabRule {
  const [firstRule] = tabRules;
  if (firstRule === undefined) {
    return "none";
  }
  return firstRule.action.type === ALLOW_ACTION.type ? "allow" : "stop";
}

/**
 * Return the two rules that stop every request to the networks from one tab: one by host, one by
 * address. Their ids are `firstRuleId` and the next; the worker finds a tab's rules again by
 * their `tabIds`, so the ids only have to be unused.
 */
export function checkoutTabRules(
  tabId: number,
  firstRuleId: number,
): chrome.declarativeNetRequest.Rule[] {
  return [
    {
      id: firstRuleId,
      priority: 1,
      action: BLOCK_ACTION,
      condition: {
        requestDomains: [...COLLECTION_HOSTS],
        tabIds: [tabId],
      },
    },
    {
      id: firstRuleId + 1,
      priority: 1,
      action: BLOCK_ACTION,
      condition: {
        regexFilter: COLLECTION_PATH_REGEX,
        isUrlFilterCaseSensitive: true,
        tabIds: [tabId],
      },
    },
  ];
}
