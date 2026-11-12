// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#ifndef FOCUS_BROWSER_FOCUS_NAVIGATION_THROTTLE_H_
#define FOCUS_BROWSER_FOCUS_NAVIGATION_THROTTLE_H_

#include <string>

#include "base/memory/raw_ref.h"
#include "content/public/browser/navigation_throttle.h"
#include "focus/browser/navigation_policy.h"

namespace content {
class NavigationThrottleRegistry;
}

namespace focus {

// Enforces Focus Browser navigation policy (schedules, limits, focus sessions,
// content-safety domain blocks). See docs/WEBSITE_BLOCKING_ENGINE.md.
//
// Registered for every navigation from
// chrome/browser/chrome_content_browser_client_navigation_throttles.cc
// (upstream patch 0001). Every request and every redirect hop is evaluated.
class FocusNavigationThrottle : public content::NavigationThrottle {
 public:
  // Adds a throttle when a NavigationPolicy is installed. With no policy the
  // throttle is not created, so there is zero cost on the navigation path.
  static void MaybeCreateAndAdd(content::NavigationThrottleRegistry& registry);

  // Installs the process-wide policy used by MaybeCreateAndAdd(). Not owned;
  // must outlive all navigations. Pass nullptr to remove.
  // M1: used by tests only. M3 replaces this with a per-profile lookup through
  // FocusPolicyServiceFactory.
  static void SetPolicyForTesting(const NavigationPolicy* policy);

  FocusNavigationThrottle(content::NavigationThrottleRegistry& registry,
                          const NavigationPolicy& policy);
  FocusNavigationThrottle(const FocusNavigationThrottle&) = delete;
  FocusNavigationThrottle& operator=(const FocusNavigationThrottle&) = delete;
  ~FocusNavigationThrottle() override;

  // content::NavigationThrottle:
  ThrottleCheckResult WillStartRequest() override;
  ThrottleCheckResult WillRedirectRequest() override;
  ThrottleCheckResult WillProcessResponse() override;
  const char* GetNameForLogging() override;

  // Builds the self-contained blocked-page HTML. It never includes content
  // from the blocked site. Exposed for tests.
  static std::string BuildBlockedPageHtml(const NavigationVerdict& verdict);

 private:
  ThrottleCheckResult Evaluate();

  const raw_ref<const NavigationPolicy> policy_;
};

}  // namespace focus

#endif  // FOCUS_BROWSER_FOCUS_NAVIGATION_THROTTLE_H_
