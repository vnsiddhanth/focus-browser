// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#ifndef FOCUS_BROWSER_NAVIGATION_POLICY_H_
#define FOCUS_BROWSER_NAVIGATION_POLICY_H_

#include <string>
#include <utility>

class GURL;

namespace focus {

// Why a navigation was blocked. Shown on the blocked page and (from M3) stored
// in the blocked_attempt table. Values are persisted: never renumber.
enum class BlockReason : int {
  kSiteSchedule = 0,
  kCategorySchedule = 1,
  kUsageLimit = 2,
  kFocusSession = 3,
  kContentSafety = 4,
  kManual = 5,
};

struct NavigationVerdict {
  bool blocked = false;
  BlockReason reason = BlockReason::kManual;
  // Host as matched by the policy (normalized), for display only.
  std::string matched_host;

  static NavigationVerdict Allow() { return NavigationVerdict(); }
  static NavigationVerdict Block(BlockReason reason, std::string host) {
    NavigationVerdict v;
    v.blocked = true;
    v.reason = reason;
    v.matched_host = std::move(host);
    return v;
  }
};

// Decides whether a top-level or subframe navigation to `url` is allowed.
//
// Implementations are called on the browser UI thread on the navigation path,
// so Evaluate() must be fast and must never block on disk or network I/O.
// In M3 the production implementation is backed by an immutable in-memory
// RuleSnapshot owned by a per-profile KeyedService.
class NavigationPolicy {
 public:
  virtual ~NavigationPolicy() = default;
  virtual NavigationVerdict Evaluate(const GURL& url) const = 0;
};

}  // namespace focus

#endif  // FOCUS_BROWSER_NAVIGATION_POLICY_H_
