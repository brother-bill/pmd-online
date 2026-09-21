# Handoff — 2026-09-21, dialog text auto-scrolls instead of ellipsing

Ticket: "Dialog text that overflows must auto-scroll, never ellipsize."
Branch `fleet/job-873` in `apps/pmd-online`, one commit, working tree clean.

> "The text is too large and ellipsing in dialogs. We can't ellipse dialog
> text because it would never be entirely readable. If text is overflowing
> the dialog, it should autoscroll to show the rest of the content and then
> reset back to scroll top." — owner, 2026-09-21

## What landed

- `src/app/shared/directives/auto-scroll-overflow.directive.ts` — the
  behaviour, once. Dwell 1.5s at the start → travel at 30px/s → dwell at the
  end → rewind at 240px/s → repeat. Reads/writes `scrollTop`/`scrollLeft` on
  a real scroll container, so a reader who will not wait can scroll it
  themselves.
- `src/app/shared/config/auto-scroll.config.ts` — the tuning numbers, which
  the spec imports rather than restates.
- `src/app/shared/directives/auto-scroll-overflow.directive.spec.ts` — 10
  specs: the full cycle, the three pause routes, manual takeover and its
  resume, the reduced-motion branch, the `x` axis, the edge fades, and the
  disabled case.
- `PmdDialogFrameComponent` binds it to `.frame-body` for `scroll="body"`.
- 48 template elements across 15 components swapped their ellipsis for
  `appAutoScrollLine` (the same directive with `autoScrollAxis` answered).
- `src/styles.scss` gained `.pmd-autoscroll*` — the hidden scrollbar and the
  edge fades for the horizontal case. Nothing else.

### Two spellings, one directive

`[appAutoScrollOverflow]` (axis `y`, for a body or a description pane) and
`appAutoScrollLine` (axis `x`, for a one-line label). The second is the case
that repeats four dozen times; making each of those restate `autoScrollAxis="x"`
was noise.

### Why the labels keep their single line

Doc 29's measured windows divide the container by ONE row stride. A label
that wrapped to a second line would desynchronise the window from the rows
it measured — which is the argument that put `white-space: nowrap` on those
labels in the first place, and it is still true. `nowrap` stays; the
ellipsis goes; the box pans sideways instead. Its scrollbar is suppressed (a
horizontal bar is ~12px on a 26px row, on every row of the list) and an edge
fade is the affordance in its place.

### Why overflow is a host STYLE BINDING, not CSS

Same reason `PmdGridWindowDirective` does it: the literal `overflow-y: auto`
never enters a dialog's source, so `dialog-scroll-ownership.spec.ts`'s regex
audit of who owns the scroll stays honest. It also means
`[appAutoScrollOverflow]="false"` writes nothing at all, which is how the
frame hands `scroll="child"` and `scroll="none"` back their stylesheet
`overflow-y: hidden` instead of burying it under an inline style.

## WCAG

- **2.2.2 Pause, Stop, Hide** — movement stops on hover, on touch, and on
  focus. "Focus" is checked against the host's ANCESTORS too
  (`el.closest(':focus-within')`), because a row label is not focusable and
  `focusin` does not reach a descendant of the focused button: without that,
  a keyboard reader arrowing onto a row would watch its label slide away with
  no way to stop it.
- **2.3.3 Animation from Interactions** — under
  `prefers-reduced-motion: reduce` the machine never leaves `idle`. The box
  is still a scroll container and still shows its affordance (scrollbar
  vertically, edge fade horizontally).
- **1.4.10 / 1.4.4** — nothing added a fixed width or a horizontal scroll to
  a dialog. The only new horizontal scrollers are inside labels that already
  had `min-width: 0` and already clipped.

## Every `text-overflow` in the repo, accounted for

There were 18 declarations (plus one spec asserting one). There are now
**zero** — `grep -r text-overflow src` returns only two prose mentions (this behaviour's own docblock and a
comment in `styles.scss` saying there are none). The built output is clean
too: `grep -r text-overflow dist/apps/pmd-online/browser/` finds nothing in
the global stylesheet or in the component styles inlined into the JS chunks,
so nothing in `@singularity/ngx-ui` or the CDK was adding one either.

| file | selector(s) | what it is | now |
|---|---|---|---|
| `dialog/trade-post-dialog` | `.pane .good`, `.pane .detail` | listing rows on four counters | `appAutoScrollLine` |
| `dialog/team-management-dialog` | `.name`, `.stats` | roster member's two lines | `appAutoScrollLine` |
| `dialog/dungeon-select-dialog` | `.gate-status` | "a Pit is open" caption | `appAutoScrollLine` |
| `dialog/dungeon-select-dialog` | `.label`, `.boss`, `.band`, `.level` | every dungeon row line | `appAutoScrollLine` |
| `dialog/bulletin-board-dialog` | `.mission-title`, `.mission-detail` | a posting | `appAutoScrollLine` |
| `dialog/dojo-dialog` | `.rows.ladder .row-title`, `.row-detail` | ladder bouts (belts/prizes lists were never truncating — they wrap) | `appAutoScrollLine` |
| `dialog/home-visit-dialog` | `.card-name`, `.card-detail`, `.card-blurb` | a neighbour's card | `appAutoScrollLine` |
| `dialog/rescue-reward-dialog` | `.name`, `.source` | the item you are offering | `appAutoScrollLine` |
| `dialog/make-room-dialog` | `.name` | the item you are choosing to drop | `appAutoScrollLine` |
| `dialog/pokemon-selector-dialog` | `.pokemon-id`, `.pokemon-name` | species rows | `appAutoScrollLine` |
| `dialog/pokemon-selector-dialog` | `.trait-label` | portrait variant name, 72px box | `appAutoScrollLine` |
| `cursor-list/pmd-cursor-rail` | `.list-label` | which list the cursor is in | `appAutoScrollLine` |
| `overlays/home-editor` | `.row-name` | furniture name (had a SPEC asserting the ellipsis — updated) | `appAutoScrollLine` |
| `overlays/hub-menu` | `.item-name` | station / bag / move rows | `appAutoScrollLine` |
| `overlays/debug-menu/debug-asset-gallery` | `.key` | asset path — the TAIL is the identifying half, so the ellipsis ate exactly the useful part | `appAutoScrollLine` |
| `overlays/dungeon-hud-overlay/dungeon-damage-trace` | `.trace-row` | `?debug` damage trace; the numbers are at the end of the line | `appAutoScrollLine` |
| `overlays/rhythm/rhythm-overlay` | `.song` | song title | `appAutoScrollLine` |
| `overlays/rhythm/rhythm-overlay` | `.clock` | the countdown, which yields its cell to the Leave button | `appAutoScrollLine` |

Four of those are outside a dialog (hub menu, home-editor palette, rhythm
overlay, damage trace). They were converted anyway: the owner's rule is about
readability, not about which container the text is in, and leaving four
survivors would make the next grep ambiguous.

One deliberate non-conversion: `pmd-cursor-rail`'s `.counter` keeps
`overflow: hidden` with no ellipsis and no auto-scroll. It is
`aria-hidden` decoration ("Page 1 / 9") in a reserved 8em box whose
information is carried properly by `aria-posinset` on the rows and repeated
in the rail's `aria-describedby` line. Its own comment already argues for
clipping it in preference to overflowing the palette. It never showed a "…".

## Verified

Run from `apps/pmd-online/`:

- `eslint .` — clean.
- `tsc --noEmit -p tsconfig.app.json` — clean.
- `ng test --watch=false` — **320 files, 4400 tests, all green**, including
  `dialog-scroll-ownership.spec.ts`, `ui-scale.config.spec.ts` and the combat
  goldens.
- `ng build` — succeeds; built CSS grepped as above.

`git status --porcelain` in the submodule: empty.

## NOT verified here, and why

**No browser probe.** `~/.cache/ms-playwright` is empty in this sandbox, so
the 390x844 "read the whole description by waiting" check is unproven at
runtime; jsdom has no layout engine, so the spec stubs the box and tests the
machine, not the measurement. Everything that depends on real layout was
checked statically instead: every element that got the directive is either
block-level (`<p>`, `<div>`), carries `display: block`, or is a flex item —
`overflow` does not apply to a non-replaced inline box, and a `<span>` left
inline would have ignored the whole thing silently.

**Worth a look on the first run of the app:**

1. A dialog body that overflows now creeps on its own 1.5s after it opens
   (hovering it stops it). That is what the ticket asks for, but it is the
   most visible change and the one most likely to draw a "was that meant to
   happen?".
2. A long list where several row labels overflow at once will have several
   labels panning at once. Each pauses under the pointer and under focus, but
   if it reads as busy, the lever is `AUTO_SCROLL.speedPxPerSecond` /
   `dwellMs` in one file.

**Follow-up, small:** a `scroll="child"` consumer (`pond-dialog`,
`level-sync-dialog`, `make-room-dialog`) does not get the body behaviour —
content projection means the frame cannot see its scroller. Those three each
need one `appAutoScrollOverflow` on their own scrolling element if their
content ever outgrows it. None of them ellipsed, so this is not a regression,
just the boundary of what the frame can reach.
