---
name: verify
description: Build, serve, and drive pmd-online headlessly to verify UI changes at runtime.
---

# Verifying pmd-online UI changes

## Build + serve

```bash
pnpm run build:pmd-online                      # from repo root (turborepo)
cd dist/apps/pmd-online/browser && python3 -m http.server 4373 --bind 127.0.0.1 &
```

The app loads game assets from the R2 CDN (assets.tahatime.com), so the
main menu boots fine from a static file server — no API needed for
menu/dialog-level verification. Google Sign-In logs an origin error on
localhost; expected, ignore.

## Drive headlessly

Playwright is a root workspace dep but pnpm hides it from ad-hoc node
scripts — require it by absolute path:

```js
const { chromium } = require('<repo>/node_modules/.pnpm/playwright@<version>/node_modules/playwright');
```

Useful flows without gameplay:
- Main menu overlay: `page.waitForSelector('lib-game-menu')` (DOM UI over canvas).
- Open a CDK dialog: `page.getByText('Account').first().click()` → sign-in
  dialog appears in `.cdk-overlay-pane.pmd-dialog-pane`.
- Hub-world/dungeon dialogs need gameplay + auth — verify their shared
  mechanics (pane zoom, vars) on the sign-in dialog instead.

## UI scaling ruleset (what to assert)

- `base-ui-overlay.component.ts` keeps `--ui-scale`, `--ui-dialog-zoom`
  (= 3 × scale) and `--ui-dialog-zoom-inv` on `document.documentElement`,
  where scale = min(container/1920, container/1080).
- Design-space UI (inside `.overlay-wrapper`): 1920×1080 box,
  `transform: scale(--ui-scale)`, local `--ui-font-scale: 3`.
- Screen-space UI (CDK dialogs): `.pmd-dialog-pane { zoom: var(--ui-dialog-zoom) }`
  (class added by DialogService). CSS `zoom` multiplies vh/vw too, so any
  viewport-relative length inside a dialog must be written
  `calc(Nvh * var(--ui-dialog-zoom-inv, 0.3333))`.
- Assert with `getComputedStyle(pane).zoom` and `getBoundingClientRect()`
  (rects are in real screen px, post-zoom).
