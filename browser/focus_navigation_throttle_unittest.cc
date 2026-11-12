// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#include "focus/browser/focus_navigation_throttle.h"

#include <memory>
#include <string>

#include "content/public/test/browser_task_environment.h"
#include "content/public/test/mock_navigation_handle.h"
#include "content/public/test/mock_navigation_throttle_registry.h"
#include "focus/browser/static_navigation_policy.h"
#include "net/base/net_errors.h"
#include "testing/gtest/include/gtest/gtest.h"
#include "url/gurl.h"

namespace focus {
namespace {

using ThrottleCheckResult = content::NavigationThrottle::ThrottleCheckResult;
using RegistrationMode =
    content::MockNavigationThrottleRegistry::RegistrationMode;

class FocusNavigationThrottleTest : public testing::Test {
 protected:
  FocusNavigationThrottleTest() : policy_({"instagram.com", "reddit.com"}) {}

  ThrottleCheckResult StartRequest(const GURL& url) {
    handle_.set_url(url);
    content::MockNavigationThrottleRegistry registry(&handle_);
    FocusNavigationThrottle throttle(registry, policy_);
    return throttle.WillStartRequest();
  }

  content::BrowserTaskEnvironment task_environment_;
  content::MockNavigationHandle handle_;
  StaticNavigationPolicy policy_;
};

TEST_F(FocusNavigationThrottleTest, AllowsUnlistedSite) {
  EXPECT_EQ(content::NavigationThrottle::PROCEED,
            StartRequest(GURL("https://github.com/")).action());
}

TEST_F(FocusNavigationThrottleTest, BlocksListedSiteInMainFrameWithPage) {
  ThrottleCheckResult result = StartRequest(GURL("https://instagram.com/"));
  EXPECT_EQ(content::NavigationThrottle::CANCEL, result.action());
  EXPECT_EQ(net::ERR_BLOCKED_BY_CLIENT, result.net_error_code());
  ASSERT_TRUE(result.error_page_content().has_value());
  EXPECT_NE(std::string::npos,
            result.error_page_content()->find("instagram.com"));
}

TEST_F(FocusNavigationThrottleTest, BlocksSubdomainOfListedSite) {
  EXPECT_EQ(content::NavigationThrottle::CANCEL,
            StartRequest(GURL("https://old.reddit.com/r/all")).action());
}

TEST_F(FocusNavigationThrottleTest, DoesNotBlockLookalikeSuffix) {
  // "notreddit.com" ends with "reddit.com" as a string but is unrelated.
  EXPECT_EQ(content::NavigationThrottle::PROCEED,
            StartRequest(GURL("https://notreddit.com/")).action());
}

TEST_F(FocusNavigationThrottleTest, IgnoresNonWebSchemes) {
  EXPECT_EQ(content::NavigationThrottle::PROCEED,
            StartRequest(GURL("chrome://settings/")).action());
  EXPECT_EQ(content::NavigationThrottle::PROCEED,
            StartRequest(GURL("file:///C:/instagram.com")).action());
}

TEST_F(FocusNavigationThrottleTest, RedirectIntoBlockedHostIsBlocked) {
  handle_.set_url(GURL("https://instagram.com/"));
  content::MockNavigationThrottleRegistry registry(&handle_);
  FocusNavigationThrottle throttle(registry, policy_);
  EXPECT_EQ(content::NavigationThrottle::CANCEL,
            throttle.WillRedirectRequest().action());
}

TEST_F(FocusNavigationThrottleTest, MaybeCreateAndAddRespectsInstalledPolicy) {
  handle_.set_url(GURL("https://example.com/"));
  {
    content::MockNavigationThrottleRegistry registry(&handle_,
                                                     RegistrationMode::kHold);
    FocusNavigationThrottle::MaybeCreateAndAdd(registry);
    EXPECT_TRUE(registry.throttles().empty());
  }
  FocusNavigationThrottle::SetPolicyForTesting(&policy_);
  {
    content::MockNavigationThrottleRegistry registry(&handle_,
                                                     RegistrationMode::kHold);
    FocusNavigationThrottle::MaybeCreateAndAdd(registry);
    EXPECT_TRUE(registry.ContainsHeldThrottle("FocusNavigationThrottle"));
  }
  FocusNavigationThrottle::SetPolicyForTesting(nullptr);
}

TEST(FocusBlockedPageTest, EscapesHost) {
  std::string html = FocusNavigationThrottle::BuildBlockedPageHtml(
      NavigationVerdict::Block(BlockReason::kManual, "<script>x</script>"));
  EXPECT_EQ(std::string::npos, html.find("<script>"));
  EXPECT_NE(std::string::npos, html.find("&lt;script&gt;"));
}

}  // namespace
}  // namespace focus
