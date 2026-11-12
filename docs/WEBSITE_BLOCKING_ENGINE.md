# Website Blocking Engine

**Status:** design approved; implemented in M3/M5.

## Enforcement point

`focus::FocusNavigationThrottle` is a `content::NavigationThrottle`. It is registered through Chrome's throttle creation path with the `NavigationThrottleRegistry`. Its precedent is `chrome/browser/supervised_user/classify_url_navigation_throttle.*`.

| Hook | Behaviour |
|---|---|
| `WillStartRequest` | Evaluate the target host. Main frames that are blocked get `CANCEL` with `net::ERR_BLOCKED_BY_CLIENT` and our blocked-page HTML as `error_page_content`. Subframes get `BLOCK_REQUEST_AND_COLLAPSE`. |
| `WillRedirectRequest` | Re-evaluate every redirect hop. |
| `WillProcessResponse` | Re-check the final URL. This is a safety net for edge cases that don't go through the request phase. |

## Host matching

1. The host is normalised: lowercased, IDN converted to punycode via `GURL`, trailing dot removed.
2. The candidate keys are the full host, then each parent label up to and including the eTLD+1 (computed with `net::registry_controlled_domains`).
3. A rule with `include_subdomains=1` matches any candidate key. Otherwise it matches only the exact host.
4. Non-HTTP(S) schemes are never blocked: `chrome:`, `devtools:`, `file:`, `data:`, `blob:`. Blob and filesystem URLs inherit their origin's verdict.

## Verdict precedence

Precedence is defined in SCHEDULING_ENGINE.md. The throttle reads only an immutable in-memory `RuleSnapshot`. It never does disk I/O.

## Already-open content

`RuleScheduler` arms a wall-clock timer for the next verdict transition. When it fires, and on time-zone change, resume, limit exhaustion, focus start, or allowance expiry, every tab in every window of the profile is re-evaluated. Tabs whose current main-frame host is now blocked are reloaded so the throttle intercepts them.

## Covered paths

Typed URL, links, redirects, reload, back/forward, session restore, new windows, pop-ups, prerender (which is a navigation), and private windows.

**To verify in M3:** prefetch requests, and service-worker navigation preload.

## Blocked page

- A committed error page. It never shows content from the blocked site.
- It shows the rule that fired and when access reopens.
- Temporary access buttons are available unless the rule is locked or comes from an adult-content safety rule in Strict mode.
- Buttons call a Mojo interface that only this page may bind. The browser validates the request and records the grant.

## Known limitations

- Other browsers on the same machine are outside our control.
- DNS-over-HTTPS has no effect because blocking is host-based in the browser.
