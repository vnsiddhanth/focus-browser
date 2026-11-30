# Focus Browser 1.1.0

A privacy-first desktop browser for Windows. It shows where your time online goes and lets you decide which sites you use, when, and for how long. Everything stays on your computer: no account, no cloud.

## New in 1.1.0

- **Simpler, quieter design:** an icon toolbar, a lighter sidebar, and one main action on the Today page.
- **Ads and trackers blocked:** about 65 common ad and tracking networks are skipped, so pages load faster and use less data. Sites themselves are never blocked by this. Turn it off in **Settings → Speed & data**.
- **Data Saver:** asks sites for lighter pages and skips web fonts. On **Automatic** it switches on by itself on 2G and 3G connections. In our simulated-2G test page, ad blocking plus Data Saver cut the download from 569 KB to 6 KB. A slow connection is still slower than a fast one, but pages become usable much sooner.
- **Mixed sites judged by page:** on sites like YouTube, a lecture counts as Education while a vlog counts as Entertainment, so category blocks and limits apply to what you're actually watching.
- A new download page: https://vnsiddhanth.github.io/focus-browser/

## Install

1. Download **FocusBrowserSetup.exe** below and run it.
2. The installer isn't code-signed yet, so Windows may warn you:
   - **"Windows protected your PC" (SmartScreen):** click **More info → Run anyway**.
   - **"Smart App Control blocked an app":** Smart App Control only allows signed apps, and there's no way to allow this one. Install on a PC where Smart App Control is off, or wait for a signed release.
3. Choose where to install. Focus Browser starts when the installer finishes, with Desktop and Start menu shortcuts.

## First run

The first new tab shows a two-step welcome: **how it works** (the toolbar's Today, Block and Focus buttons) and **choose your setup** (block social media at work, a daily limit, a focus profile, adult-content protection). You can skip it, and bring it back from **Settings → Help**. Press **F1** any time for the full how-to.

## What's in it

- **A full browser:** tabs, tab groups, private windows, session restore, history, bookmarks, downloads, site permissions, pop-up blocking, find, zoom, print.
- **Screen time:** per site and category, only for the tab you're looking at, idle time excluded. Daily, weekly, monthly and custom reports.
- **Blocking:** block a site or a whole category always, during work hours, evenings or weekends only, or on your own schedule for each day. Daily or weekly time limits. Short temporary passes that end on their own.
- **Focus sessions:** 25–90 minutes or custom, with focus profiles that block distractions, breaks, and recurring schedules.
- **Content safety:** a local list of about 4.8 million categorized domains (UT1 lists, CC BY-SA 4.0), adult self-label detection and enforced SafeSearch. Nothing you browse is sent anywhere to be checked.

## Known limitations

- Not code-signed: SmartScreen warns, and Smart App Control blocks it (see Install).
- No image-based adult-content detection; the filter checks sites and page labels, not pictures.
- No browser extensions, Google Safe Browsing or DRM video (Netflix and similar won't play).
- No automatic updates yet: install new versions over the old one. Your data is kept.
