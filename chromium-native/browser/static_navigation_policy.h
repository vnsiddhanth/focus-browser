// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#ifndef FOCUS_BROWSER_STATIC_NAVIGATION_POLICY_H_
#define FOCUS_BROWSER_STATIC_NAVIGATION_POLICY_H_

#include <string>

#include "base/containers/flat_set.h"
#include "focus/browser/navigation_policy.h"

namespace focus {

// A fixed set of always-blocked hosts, each matching itself and all of its
// subdomains. Used by tests in M1. In M3 it becomes the "manual block" layer
// beneath the scheduling RuleEngine.
class StaticNavigationPolicy : public NavigationPolicy {
 public:
  explicit StaticNavigationPolicy(base::flat_set<std::string> blocked_hosts);
  StaticNavigationPolicy(const StaticNavigationPolicy&) = delete;
  StaticNavigationPolicy& operator=(const StaticNavigationPolicy&) = delete;
  ~StaticNavigationPolicy() override;

  // NavigationPolicy:
  NavigationVerdict Evaluate(const GURL& url) const override;

 private:
  const base::flat_set<std::string> blocked_hosts_;
};

}  // namespace focus

#endif  // FOCUS_BROWSER_STATIC_NAVIGATION_POLICY_H_
