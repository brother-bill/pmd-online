# Dev tools: wider hub, minimize, map preview stepper (handoff)

Fleet job 6615, 2026-11-22. Owner playtest 2026-11-21:

> "should be easier to travel to next/previous base camps when using the dev
> tools map browser … its annoying opening up the map browser and finding my
> spot in the list repeatedly." "dev tools is so tiny width wise … should be
> wider, with option to minimize/close." "The Return to where you were
> button in the map browser is also cut off half way."

## What changed

1. **The hub** (`debug-menu.component.ts`, `debug-tools.service.ts`)
   - A **Panel width** row: Narrow, Wide (default) or Wider, which is 26, 38
     or 54 of the hub's `em` (351, 513 or 729 px at 1080p; it was 19em,
     256 px). It is capped at the viewport less its margins, so a phone gets
     the full width. Remembered in `localStorage` (`pmd.devTools.hubWidth.v1`).
   - **Minimize** (`DebugToolsService.minimizeHub`, `hubMinimized`) folds the
     hub to a **Dev tools** tab and gives the keys and the pad back to the
     game. The tab or F3 opens it again. **Close** removes the tab too.
2. **The map preview banner** (`map-preview-banner.component.ts`) is a
   stepper now. It shows the map's name and its place in its kind ("Base
   camps 7 of 31"), and has these controls:
   - **Previous** / **Next**, also the `[` / `]` keys. They wrap within the
     kind and skip rows that cannot be previewed.
   - **Category**: a disclosure listing every kind that has a previewable
     map.
   - **Maps**: opens the map browser.
   - **Return to where you were**.

   The service side is `MapPreviewService.step`, `switchGroup`,
   `entryForGroup`, `position` and `lastEntryId`. The registry side is
   `previewableInGroup`, `mapPreviewPosition`, `mapPreviewStep` and
   `MAP_PREVIEW_STEP_GROUPS`.
3. **The map browser** (`map-browser-dialog.component.ts`)
   - It opens scrolled to the map on screen, with focus on it
     (`cdkFocusInitial` plus a `scrollIntoView` at the center). After a
     Return it opens on the map last previewed.
   - **Return to where you were** moved to the dialog's footer. It had been
     the last item in the header, and the frame caps the header at 30dvh with
     `overflow: clip`, so the title, hint, search box and a wrapped row of
     eight kinds pushed the button half out of view. The kinds are now one
     `lib-game-scroll-strip` line, and the hint moved to the body.
   - Its strings are i18n keys now (`devTools.mapBrowser.*`).
4. **Friend Areas** became a kind of their own in the registry (`friend`,
   ids `friend:<slug>`). They were listed under `other`.

## Behavior (decided)

| # | Decision | Alternative |
|---|---|---|
| D1 | Width uses three presets, not a drag handle. Buttons work the same for keyboard, pad and touch, and the em-based width follows magnification. | CSS `resize`: mouse only, and a stored pixel width would not follow the UI scale. |
| D2 | The minimized hub releases its input claim. The point of minimizing is to play with the tools one press away. F3 on the tab opens the hub rather than closing it. | Keep the claim: the game would stay frozen behind a tab. |
| D3 | The tab sits on the left edge, halfway down. On a phone held upright it sits in the top-right corner, because the middle of the screen there is the touch deck. | The top-left corner belongs to the story-dev banner. |
| D4 | The step keys are `[` and `]`. Comma and full stop turn the camp camera, PageUp/PageDown page dialog lists, and letters belong to the walker and the menus. Steps ignore auto-repeat (each step is a scene load), text fields, open dialogs and the open hub. | PageUp/PageDown: these also drive the 3D camp's inputs. |
| D5 | The pad gets no step buttons. Every shoulder, trigger, face button and stick click already means something on the plot or in the 3D camp (`input-bindings.config.ts`). The pad reaches stepping through L3, which opens the browser on the current map, then the d-pad and A. | Taking LB/RB would also open the emote ring and Quick Chat outdoors. |
| D6 | Previous/Next wrap at the ends, and the count covers only maps that can be previewed. A step never lands on a disabled row. | Stopping at the ends: you would need a second control to go back to the start. |
| D7 | Switching category goes to the map last previewed in that kind on this page, or to its first map. | Always its first: you would lose your place in each kind. |
| D8 | Friend Areas became a group of their own (`friend:` ids), because the owner named them as a kind. The non-walkable zone paintings stay under Other. | Leave them in Other: the stepper would mix walkable zones with paintings. |
| D9 | Dungeons are not added to the browser. A dungeon preview would start a run and its save state, which breaks the no-save guarantee (doc in `MapPreviewService`). The owner's "dungeons…" was one example in a list of kinds. | A dungeon preview: needs a run-less floor scene, which is its own ticket. |
| D10 | New strings go in `en.json` under `devTools.mapPreview.*`, `devTools.mapBrowser.*` and `devTools.width.*`, as the hub's do. Map and kind names stay registry data, like species names in the log. No es/ja strings: the `devTools` block has none. | Inline English like the old banner: the house rule says keys. |

## Verification

- `pnpm run lint` passes, and `pnpm exec eslint . --no-cache` passes
  (`eslint-rules/lib-allowlist.mjs` changed: the dialog's last component
  `[aria-pressed]` rule is gone, so its entry is gone too).
- `pnpm run typecheck` passes.
- `pnpm run e2e:build` passes.
- `pnpm run test` (the whole suite, AOT): 1570 files, 28,672 tests passed,
  17 skipped. Its first run caught three things, now fixed: an em dash in
  a new en.json string, the translation manifest not yet reconciled
  (`pnpm run i18n:state`, `i18n/translation-state.json`), and the hub's
  `font-size` written through a variable, which
  `ui-scale.config.spec.ts` cannot read as magnified.
- `pnpm run i18n:state -- --check` passes.
- Unit specs:
  - `map-preview-registry.spec.ts`: stepping, wrap, groups, Friend Areas.
  - `map-preview.service.spec.ts`: step, switch, last map, first origin
    kept.
  - `map-preview-banner.component.spec.ts` (new): stepper, keys and their
    guards, category, Return.
  - `map-browser-dialog.component.spec.ts` (new): opens focused on the
    current or last map, Return in the footer, kinds strip.
  - `debug-menu.component.spec.ts`: width presets, remembered, minimize,
    tab, F3, Close.
  - `debug-tools.service.spec.ts`: minimize state.
- e2e: `map-browser.spec.ts` has a second test (the hub widens and
  minimizes; the banner steps by button and key; category; the browser
  reopens focused; Return is whole at the default viewport and 390x844).
  **Not run here**: fleet jobs cannot run Playwright
  (`config/fleet-e2e-guard.mjs`). CI's nightly suite runs it.
- Screenshots: not captured, for the same reason.
  `docs/review/dev-tools-wide-hub-map-stepper/README.md` lists what to
  capture and how.
