// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#ifndef FOCUS_BROWSER_HOST_MATCHER_H_
#define FOCUS_BROWSER_HOST_MATCHER_H_

#include <string>
#include <string_view>
#include <vector>

class GURL;

namespace focus {

// Returns the canonical host used for rule matching: GURL's canonical
// (lowercase, punycode) host with any trailing dot removed. Returns an empty
// string for URLs without a host.
std::string NormalizeHost(const GURL& url);

// Returns the hosts a rule may be keyed on for `normalized_host`, from most to
// least specific, stopping at the registrable domain (eTLD+1, private
// registries included). For "a.b.example.co.uk" this returns
// {"a.b.example.co.uk", "b.example.co.uk", "example.co.uk"}.
// IP addresses and hosts without a registrable domain return only themselves.
std::vector<std::string> CandidateRuleHosts(std::string_view normalized_host);

}  // namespace focus

#endif  // FOCUS_BROWSER_HOST_MATCHER_H_
