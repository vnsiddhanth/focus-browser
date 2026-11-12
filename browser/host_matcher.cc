// Copyright 2026 The Focus Browser Authors
// Use of this source code is governed by the license in the LICENSE file.

#include "focus/browser/host_matcher.h"

#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "url/gurl.h"

namespace focus {

std::string NormalizeHost(const GURL& url) {
  if (!url.is_valid() || !url.has_host()) {
    return std::string();
  }
  std::string host = url.host();
  while (!host.empty() && host.back() == '.') {
    host.pop_back();
  }
  return host;
}

std::vector<std::string> CandidateRuleHosts(std::string_view normalized_host) {
  std::vector<std::string> candidates;
  if (normalized_host.empty()) {
    return candidates;
  }
  candidates.emplace_back(normalized_host);

  const std::string registrable =
      net::registry_controlled_domains::GetDomainAndRegistry(
          normalized_host,
          net::registry_controlled_domains::INCLUDE_PRIVATE_REGISTRIES);
  // Empty for IP addresses, bare public suffixes and single-label hosts.
  if (registrable.empty() || registrable.size() >= normalized_host.size()) {
    return candidates;
  }

  std::string_view rest = normalized_host;
  while (rest.size() > registrable.size()) {
    size_t dot = rest.find('.');
    if (dot == std::string_view::npos) {
      break;
    }
    rest.remove_prefix(dot + 1);
    candidates.emplace_back(rest);
  }
  return candidates;
}

}  // namespace focus
