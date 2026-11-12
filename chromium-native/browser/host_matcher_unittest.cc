// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#include "focus/browser/host_matcher.h"

#include <string>
#include <vector>

#include "testing/gmock/include/gmock/gmock.h"
#include "testing/gtest/include/gtest/gtest.h"
#include "url/gurl.h"

namespace focus {
namespace {

using ::testing::ElementsAre;

TEST(FocusHostMatcherTest, NormalizeHostLowercasesAndStripsTrailingDot) {
  EXPECT_EQ("www.example.com",
            NormalizeHost(GURL("https://WWW.Example.COM./path?q=1")));
}

TEST(FocusHostMatcherTest, NormalizeHostConvertsIdnToPunycode) {
  EXPECT_EQ("xn--bcher-kva.example",
            NormalizeHost(GURL("https://b\xC3\xBC" "cher.example/")));
}

TEST(FocusHostMatcherTest, NormalizeHostEmptyForInvalidOrHostless) {
  EXPECT_EQ("", NormalizeHost(GURL()));
  EXPECT_EQ("", NormalizeHost(GURL("not a url")));
  EXPECT_EQ("", NormalizeHost(GURL("data:text/plain,hi")));
}

TEST(FocusHostMatcherTest, CandidatesWalkUpToRegistrableDomain) {
  EXPECT_THAT(CandidateRuleHosts("a.b.example.co.uk"),
              ElementsAre("a.b.example.co.uk", "b.example.co.uk",
                          "example.co.uk"));
}

TEST(FocusHostMatcherTest, CandidatesForRegistrableDomainIsItself) {
  EXPECT_THAT(CandidateRuleHosts("instagram.com"),
              ElementsAre("instagram.com"));
}

TEST(FocusHostMatcherTest, CandidatesStopAtPrivateRegistry) {
  // blogspot.com is a private registry in the PSL, so each blog is its own
  // registrable domain and a rule on one blog never matches another.
  EXPECT_THAT(CandidateRuleHosts("www.someblog.blogspot.com"),
              ElementsAre("www.someblog.blogspot.com", "someblog.blogspot.com"));
}

TEST(FocusHostMatcherTest, CandidatesForIpAddressIsItself) {
  EXPECT_THAT(CandidateRuleHosts("127.0.0.1"), ElementsAre("127.0.0.1"));
}

TEST(FocusHostMatcherTest, CandidatesEmptyForEmptyHost) {
  EXPECT_TRUE(CandidateRuleHosts("").empty());
}

}  // namespace
}  // namespace focus
