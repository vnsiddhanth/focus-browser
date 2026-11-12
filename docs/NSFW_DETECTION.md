# NSFW and Adult-Content Detection

> **Electron build status (2026-11-12):** Layers L1 (local domain list) and L2 (RTA adult self-label, explicit titles) plus SafeSearch enforcement are implemented and verified in the end-to-end test. **L3 image detection and L4 video sampling are not implemented**; the Content safety page says so. See DECISIONS.md ADR-004.


**Status:** design approved; implemented in M7. **No detection exists yet.** No claims of effectiveness may be made until the evaluation in §5 has been run and published here.

## 1. Layers

| Layer | Signal | Runs in | Default |
|---|---|---|---|
| L1 Domain DB | Signed local list (adult, porn, sexual, dating, gambling, violence, drugs) | Browser, memory-mapped | Adult and porn blocked |
| L2 URL/title heuristics | URL tokens, `<title>`, meta description, RTA self-label | Browser + small renderer observer | On |
| L3 Image classifier | On-device CNN on visible images ≥ 128×128 | Renderer extracts → sandboxed utility infers | Standard |
| L4 Video sampling | One frame every few seconds while a video plays and is visible | Same as L3 | **Off** (opt-in) |
| SafeSearch | Google (`ForceGoogleSafeSearch`), YouTube (`ForceYouTubeRestrict`), Bing, DuckDuckGo | Browser | On in Strict |

## 2. Protection modes

| Mode | Behaviour |
|---|---|
| Off | No checks at all |
| Standard | L1 + L2; images are blurred after a verdict |
| Strict | Standard + SafeSearch forced; images are pre-blurred until verified; lower thresholds; temporary exceptions are disabled for explicit categories |
| Custom | Per-category choices, sensitivity slider, video on/off |

## 3. Privacy

- Pixels never leave the device and are never written to disk.
- `content_safety_event` stores the domain, signal type, score, action and time only. It stores no URL path, no image URL and no thumbnail.
- False-positive reports are opt-in. They send the domain and the claimed category, and only after the user previews the report.

## 4. Known limitations (shown in the product)

- No classifier is perfect. It will misclassify some swimwear, medical, art and anime images.
- DRM-protected video (Widevine/PlayReady) **cannot be inspected**.
- CSS background images, canvas and WebGL content are not covered in the first release.
- A short delay between decode and blur is possible in Standard mode. Strict mode avoids it by blurring first.
- Domain lists lag behind newly registered sites.

## 5. Evaluation (to be filled with measured results)

| Metric | Value | Dataset | Build | Date |
|---|---|---|---|---|
| Precision / recall (explicit) | — | — | — | — |
| False-positive rate on a safe set | — | — | — | — |
| Inference p50/p95 latency (i5-1235U) | — | — | — | — |
| Utility process RSS | — | — | — | — |

**Dataset gate:** no evaluation or training data may be obtained without legal counsel's written approval of its source and handling. Datasets must have documented provenance, must be hash-screened, and are never redistributed.

## 6. Model candidates

See TECHNICAL_ASSESSMENT.md §7.4. A licence review is required before any model file enters this repository.
