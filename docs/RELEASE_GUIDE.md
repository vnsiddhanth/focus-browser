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

## Code signing (not done yet)

Unsigned builds trigger SmartScreen warnings and are blocked outright by Smart App Control. To sign:

- **Azure Trusted Signing** (cheapest; needs identity validation, which can take a few days) or an **OV/EV certificate** from a CA.
- Add the signing configuration to `build.win` in `package.json` (`azureSignOptions` for Trusted Signing, or `certificateFile`/`certificatePassword` from CI secrets) and the secrets to the repository.

## Updates (not done yet)

No auto-update yet: users install a new version over the old one, and their profile in `%APPDATA%\Focus Browser` is kept. `electron-updater` with GitHub Releases is the planned route once builds are signed (unsigned auto-updates are a security risk).
