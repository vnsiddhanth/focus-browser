# Release Guide

**Status:** to be written in M10. Decisions still open are listed below.

## Planned pipeline

1. Rebase onto the latest Stable tag. Baseline and Focus tests must pass.
2. Make an official build with `is_official_build=true` and the final branding.
3. Generate the installer with the `mini_installer` target.
4. Code-sign with an EV certificate (the certificate still has to be procured).
5. Run a clean-VM installation test on Windows 10 22H2 and Windows 11.
6. Publish to the update channel. Options are `chrome/updater` (Omaha 4) with our own server, or an alternative to be decided in M10.

## Open decisions (owner needed)

| Decision | Impact |
|---|---|
| Proprietary codecs (H.264/AAC) licensing | Media compatibility |
| Widevine CDM agreement and VMP signing | Netflix, Prime and other DRM services |
| Safe Browsing: commercial Web Risk API vs alternative | Malware and phishing protection |
| Update infrastructure and hosting | Security patch delivery |
| Product name and branding | Installer identity, user-data directory |
