# Wiki pictures

The pictures on the wiki (the in-game Journal and the static pages under
`/wiki/`) are shot from the game itself by this folder's script. They are
never drawn or edited by hand, so when the game changes, they are shot again.

## Remaking them

```bash
pnpm run e2e:build      # once, and after any change to src/
pnpm run wiki:media     # every picture → public/wiki-media/
```

- `--only <session|shot>[,…]` remakes some of them. A shot runs its whole
  session, because the shots in a session lean on each other. Only the named
  ones are written.
- `--raw <dir>` also keeps each shot's PNG and clip, so you can look at them.
- `--out <dir>` writes somewhere other than `public/wiki-media/`.
- `--build <dir>` uses another built app. `--headed` shows the browser.

The script serves the e2e build, boots it headless in Chromium and drives it
through `window.__pmdTestApi`, the same hooks the e2e suite uses. Each
session starts from a fresh save with the entry beats spent. The dungeon
session plays Tiny Woods B1F on a fixed seed (`DUNGEON` in `shots.mjs`), so
the same floor comes back each time. If a change to the floor generator moves
a tile a shot depends on, the capture fails and names that tile (`FLOOR`).
ffmpeg is found the same way the title capture finds it: `$FFMPEG`, then
`local-assets/tools/ffmpeg`, then `PATH`.

## The rules the files follow

| Rule | Where it is held |
|---|---|
| At most 12 pictures (`WIKI_MEDIA_MAX`) | `capture.mjs`, `wiki-media.spec.ts` |
| Each file under 400 KB (`WIKI_MEDIA_MAX_BYTES`) | `encode.mjs` lowers a loop's quality, then fails; `wiki-media.spec.ts` |
| 2D scenes only: software rendering is slow, and both base views start in 2D | `shots.mjs` (`TWO_D`) |
| Every picture is WebP at a fixed 960×540 | `encode.mjs`, `wiki-media.spec.ts` |
| A loop is an animated WebP with a still poster, never GIF, WebM or Ogg | `encode.mjs`, `wiki-media.spec.ts` |
| Alt text in en, es and ja (`story.wiki.media.*`) | `wiki-media.spec.ts`, `i18n-keys.spec.ts` |
| The table here and the app's `WIKI_MEDIA` list the same pictures | `shots.test.mjs` |

Animated WebP plays in every browser the game supports, Safari on iOS 14
and later included, with no script, so no MP4 copy is needed. At 12 frames a
second the two loops are 218 KB and 238 KB.

## How a page shows them

`<picture>`: the loop is a `<source>` with
`media="(prefers-reduced-motion: no-preference)"`, and the `<img>` under it
is the still. A reader who asked for less motion, or whose browser does not
say, sees the still. Every image has `width`, `height`, `loading="lazy"` and
`decoding="async"`.

The files ship with the site from `public/wiki-media/`, not from the asset
CDN, so a page looks right the moment it deploys and nothing waits on an
upload. No service-worker group lists them and the boot never fetches them,
so the boot JS cap and the prefetched shell do not change.

## Adding a picture

1. Add a row to `WIKI_MEDIA` in `src/app/features/wiki/wiki-media.ts`, and an
   alt text key `story.wiki.media.<id>` to `public/i18n/en.json`, `es.json`
   and `ja.json`. Then run `pnpm run i18n:state`.
2. Add the shot to a session in `shots.mjs`: what to stage and when to take
   the picture.
3. Run `pnpm run wiki:media -- --only <id>` and look at the result.
4. Point a wiki topic at it: `figure: { kind: 'capture', media: '<id>', caption }`.
