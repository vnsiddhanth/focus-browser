// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#include "focus/browser/static_navigation_policy.h"

#include <utility>

#include "focus/browser/host_matcher.h"
#include "url/gurl.h"

namespace focus {

StaticNavigationPolicy::StaticNavigationPolicy(
    base::flat_set<std::string> blocked_hosts)
    : blocked_hosts_(std::move(blocked_hosts)) {}

StaticNavigationPolicy::~StaticNavigationPolicy() = default;

NavigationVerdict StaticNavigationPolicy::Evaluate(const GURL& url) const {
  for (const std::string& candidate : CandidateRuleHosts(NormalizeHost(url))) {
    if (blocked_hosts_.contains(candidate)) {
      return NavigationVerdict::Block(BlockReason::kManual, candidate);
    }
  }
  return NavigationVerdict::Allow();
}

}  // namespace focus
