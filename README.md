# HYBRD Social Studio

A mobile-first image editor based on the November 12 HYBRD Figma templates. All editing happens in the browser. Uploaded photos and drafts stay on the device; the server only fetches public Instagram profile information and its public images.

## Run locally

Requires Node.js 22 or newer. No package installation is needed.

```sh
npm run dev
```

Open `http://127.0.0.1:5173/`.

```sh
npm test
npm run build
npm run validate
```

The production build is a self-contained Cloudflare Worker at `dist/server/index.js`. The tracked `.openai/hosting.json` records the Sites deployment identity. `public/` contains the interface and original Figma assets; `src/` contains the editor, renderer, local storage, crop geometry, and public-profile parser. `worker/index.js` handles production routing and response headers. `scripts/build.mjs` embeds the local assets in the generated Worker.

## Editor behavior

- Event layouts: centered wordmark, top wordmark with center monogram, and bottom wordmark with center monogram.
- Archive: one template with text at the top or center.
- Event Shuffle changes layout, monogram style, white/black artwork, and text mode. It excludes Archive and the shelved HYBRD Effect designs, preserves entered text and photo crop, and avoids repeating the visible style.
- The monogram supports the original lined and filled vectors. The centered wordmark remains the original brand artwork.
- Going back from Customize or changing its photo prompts to keep all text and style settings, reset them, or cancel. Choosing a photo and canceling the file picker leaves the existing draft intact.
- Crop supports dragging, pinch or wheel zoom, a zoom slider, reset, and keyboard controls. The image always covers the fixed crop frame. Crop Cancel preserves the last accepted crop.
- Save exports an opaque, high-quality JPEG at **1000 × 1294 px**, preserving the original 612:792 template ratio to the nearest pixel. Supported iPhones use the share sheet for saving the JPEG.
- The latest draft is automatically kept in localStorage and IndexedDB, including the uploaded image, crop, text, styles, and current screen. This storage is local to the current browser and origin; clearing browser data removes it.
- Uploaded photos over 3200 px on their longest edge are downsampled locally to keep browser memory and draft storage manageable.

## Instagram preview

Each time Preview opens, or Refresh / Retry is pressed, `/api/profile` requests the public `@hybrd.studios` page without credentials. It reads public metadata and any account-owned media returned in embedded JSON. Public counts abbreviated by Instagram retain their displayed precision.

**Instagram does not consistently return its entire public profile to unauthenticated requests.** Live verification on December 3, 2026 returned avatar, bio, and account counts, but no website, posts, or pinned order. Those fields are explicitly marked unavailable. The UI does not substitute Figma sample posts or invented values. A complete current grid cannot be guaranteed without a more reliable authorized source.

A failed refresh preserves the latest successfully cached profile and shows its sync time. A first-time failure shows an unavailable state with Retry. Cached public images are stored locally when available so expired CDN links do not invalidate a prior preview.

Main is an approximate Instagram grid crop, with the proposed post in the first slot. The preview labels this limitation because pinned posts and Instagram crop settings can change the actual final placement. Post displays the complete exported image and optional preview-only caption and location. Engagement is never fabricated. This tool does not publish to Instagram.

## Validation

Automated tests cover frame coverage under extreme crop positions and aspect ratios, all Event Shuffle combinations, content retention, state validation, partial metadata responses, embedded account-owned media, login-page rejection, and image proxy URL restrictions.

Browser verification covers mobile and desktop layouts, text/color retention across template changes and reload, crop controls, JPEG export action, and the live public-profile preview. The source has no third-party runtime dependencies.
