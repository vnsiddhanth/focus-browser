// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#include "focus/browser/focus_navigation_throttle.h"

#include <memory>
#include <string>

#include "base/check_deref.h"
#include "base/strings/escape.h"
#include "base/strings/strcat.h"
#include "content/public/browser/browser_thread.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/navigation_throttle_registry.h"
#include "net/base/net_errors.h"
#include "url/gurl.h"

namespace focus {

namespace {

const NavigationPolicy*& GlobalPolicy() {
  static const NavigationPolicy* policy = nullptr;
  return policy;
}

const char* ReasonText(BlockReason reason) {
  switch (reason) {
    case BlockReason::kSiteSchedule:
      return "This site is blocked by its schedule right now.";
    case BlockReason::kCategorySchedule:
      return "Sites in this category are blocked by your schedule right now.";
    case BlockReason::kUsageLimit:
      return "You have reached your time limit for this site.";
    case BlockReason::kFocusSession:
      return "This site is blocked during your focus session.";
    case BlockReason::kContentSafety:
      return "This site is restricted by your content-safety settings.";
    case BlockReason::kManual:
      return "This site is blocked.";
  }
  return "This site is blocked.";
}

}  // namespace

// static
void FocusNavigationThrottle::MaybeCreateAndAdd(
    content::NavigationThrottleRegistry& registry) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  const NavigationPolicy* policy = GlobalPolicy();
  if (!policy) {
    return;
  }
  registry.AddThrottle(
      std::make_unique<FocusNavigationThrottle>(registry, *policy));
}

// static
void FocusNavigationThrottle::SetPolicyForTesting(
    const NavigationPolicy* policy) {
  DCHECK_CURRENTLY_ON(content::BrowserThread::UI);
  GlobalPolicy() = policy;
}

FocusNavigationThrottle::FocusNavigationThrottle(
    content::NavigationThrottleRegistry& registry,
    const NavigationPolicy& policy)
    : content::NavigationThrottle(registry), policy_(policy) {}

FocusNavigationThrottle::~FocusNavigationThrottle() = default;

content::NavigationThrottle::ThrottleCheckResult
FocusNavigationThrottle::WillStartRequest() {
  return Evaluate();
}

content::NavigationThrottle::ThrottleCheckResult
FocusNavigationThrottle::WillRedirectRequest() {
  // Every redirect hop is re-evaluated so a redirect into a blocked host is
  // stopped before its request is sent.
  return Evaluate();
}

content::NavigationThrottle::ThrottleCheckResult
FocusNavigationThrottle::WillProcessResponse() {
  // Safety net for navigations whose final URL was not seen in the request
  // phase. BLOCK_REQUEST* actions are not valid here.
  ThrottleCheckResult result = Evaluate();
  if (result.action() == BLOCK_REQUEST_AND_COLLAPSE) {
    return ThrottleCheckResult(BLOCK_RESPONSE, net::ERR_BLOCKED_BY_CLIENT);
  }
  return result;
}

const char* FocusNavigationThrottle::GetNameForLogging() {
  return "FocusNavigationThrottle";
}

content::NavigationThrottle::ThrottleCheckResult
FocusNavigationThrottle::Evaluate() {
  content::NavigationHandle& handle = CHECK_DEREF(navigation_handle());
  const GURL& url = handle.GetURL();
  // Only web content is policed. chrome://, devtools://, file:, data: and
  // similar schemes are never blocked.
  if (!url.SchemeIsHTTPOrHTTPS()) {
    return PROCEED;
  }

  NavigationVerdict verdict = policy_->Evaluate(url);
  if (!verdict.blocked) {
    return PROCEED;
  }

  if (!handle.IsInMainFrame()) {
    // Embedded blocked content (e.g. a video iframe) is removed from layout.
    return ThrottleCheckResult(BLOCK_REQUEST_AND_COLLAPSE,
                               net::ERR_BLOCKED_BY_CLIENT);
  }
  return ThrottleCheckResult(CANCEL, net::ERR_BLOCKED_BY_CLIENT,
                             BuildBlockedPageHtml(verdict));
}

// static
std::string FocusNavigationThrottle::BuildBlockedPageHtml(
    const NavigationVerdict& verdict) {
  // M1 page: static, script-free, no external resources. The full blocked
  // page (reopen time, temporary access via a validated Mojo interface) is an
  // M3 deliverable.
  return base::StrCat(
      {"<!doctype html><html><head><meta charset=\"utf-8\">"
       "<meta name=\"color-scheme\" content=\"light dark\">"
       "<title>Blocked</title>"
       "<style>body{font:16px system-ui,sans-serif;max-width:560px;"
       "margin:15vh auto;padding:0 16px}h1{font-size:22px}"
       ".host{opacity:.7}</style></head><body>"
       "<h1>Blocked by Focus Browser</h1><p class=\"host\">",
       base::EscapeForHTML(verdict.matched_host), "</p><p>",
       ReasonText(verdict.reason), "</p></body></html>"});
}

}  // namespace focus
