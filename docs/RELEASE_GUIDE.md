# Release Guide

How a Focus Browser release is built, tested and published. (The Chromium-source pipeline that was planned before ADR-001 is kept in `chromium-native/` and TECHNICAL_ASSESSMENT.md.)

## Pipeline

Every push to `main` and every `v*` tag runs `.github/workflows/build.yml` on a clean `windows-latest` runner:

1. `npm ci`, typecheck, unit tests.
2. `npm audit --omit=dev --audit-level=high`: shipped dependencies must have no high or critical advisories.
3. Build the UT1 domain database (CC BY-SA 4.0) from the upstream archive.
4. Build the app and run the in-app end-to-end self-test against the **dev build**.
5. Build the NSIS installer with electron-builder (Electron fuses applied; see SECURITY.md).
6. Upload the installer as the `focus-browser-windows-installer` artifact.
7. Run the same end-to-end self-test against the **packaged** `Focus Browser.exe`, so packaging problems (asar, fuses, unpacked data) fail the build.
8. On a `v*` tag only: publish a GitHub Release with the installer and `docs/RELEASE_NOTES.md`.

Any failing step fails the run; the e2e reports (text and screenshots) are uploaded either way.

## Cutting a release

1. Update `version` in `package.json` and `docs/RELEASE_NOTES.md`.
2. Commit, then tag and push:
   ```bash
   git tag v1.0.0 && git push origin main v1.0.0
   ```
3. Wait for the workflow. The release appears under **Releases** with `Focus Browser Setup <version>.exe`.
4. Do the clean-machine check below before telling anyone about it.

## Clean-machine check (manual)

On a Windows 10 or 11 PC (or VM) **without Smart App Control**:

- [ ] Installer runs (SmartScreen: More info → Run anyway), lets you pick a folder, creates Desktop and Start menu shortcuts, launches the app.
- [ ] The taskbar and window show the Focus Browser icon.
- [ ] First new tab shows the welcome guide; Skip and "Save and start browsing" both work.
- [ ] Sign in to a Google account; YouTube plays; Google Docs opens and edits.
- [ ] Block a site, visit it, see the blocked page; allow 5 minutes; it re-blocks after.
- [ ] Close and reopen: tabs (and tab groups) come back; settings kept.
- [ ] Uninstall from Windows Settings → Apps.

## Code signing

Unsigned builds trigger SmartScreen warnings and are blocked outright by Smart App Control. The build is wired to sign with an **SSL.com** certificate through their **eSigner** cloud service. The pipeline is ready; it needs a certificate and four repository secrets.

**Why SSL.com:** Azure Artifact Signing (formerly Trusted Signing) only accepts individual developers in the US and Canada, so it isn't available from India. Microsoft's guidance for everyone else is an OV/IV certificate from a CA. Since 2023 those keys must live in secure hardware; eSigner keeps the key in SSL.com's cloud HSM, so GitHub Actions can sign without a USB token.

### One-time setup (owner)

1. On ssl.com, buy an **Individual Validation (IV) code signing certificate** (or OV if you have a registered business). Confirm during checkout that they validate applicants from India.
2. Complete identity validation (government ID; possibly a video call). This usually takes a few days.
3. **Enroll the certificate in eSigner** and subscribe to an eSigner plan with enough signatures (each release signs about 9 files: `Focus Browser.exe`, the installer, its uninstaller, `elevate.exe` and Electron's unsigned DLLs; Microsoft's `d3dcompiler_47.dll` is already signed and skipped).
4. In the eSigner enrollment, save the **TOTP secret** (the base32 string behind the QR code). It is shown only once.
5. Add these secrets in GitHub → repository → Settings → Secrets and variables → Actions:
   - `ES_USERNAME`: SSL.com account username
   - `ES_PASSWORD`: SSL.com account password
   - `ES_TOTP_SECRET`: the eSigner TOTP secret
   - `ES_CREDENTIAL_ID`: the certificate's credential ID (optional if the account has only one certificate)
6. Cut the next release (bump the version, push a `v*` tag). The workflow downloads CodeSignTool, signs via `scripts/sign-windows.cjs`, and the **Verify signatures** step fails the release if any exe or DLL isn't validly signed.

### How it behaves

- Signing runs only on `v*` tags with the secrets present; pushes and pull requests stay unsigned (and don't use eSigner quota).
- Files that are already validly signed (Microsoft's own DLLs) are skipped.
- The packaged-app e2e test then runs against the signed build.
- Locally, `npm run dist` builds unsigned (no credentials).

## Updates (not done yet)

No auto-update yet: users install a new version over the old one, and their profile in `%APPDATA%\Focus Browser` is kept. `electron-updater` with GitHub Releases is the planned route once builds are signed (unsigned auto-updates are a security risk).
