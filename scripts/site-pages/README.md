# Static site pages

Real, crawlable HTML pages on pmd-online.com, written at build time from the
game's own data beside the app (#5123). nginx serves `<path>/index.html` as a
file, and the service worker leaves those paths alone (`ngsw-config.json`'s
`navigationUrls`, `static-page-paths.ts`), so a page here needs nothing from
the deploy or the app.

```bash
pnpm run build                         # ng build, the build checks, then this generator and its check
pnpm run site:pages -- --dist <dir>    # the generator alone, over a build already on disk
pnpm run test:site-pages               # every spec under this folder (also a step of pnpm run test)
```

`--dist` is a build's output path (`dist/apps/pmd-online`, whose `browser/`
is the served root) or the served root itself. Without it, the production
build's. The e2e and community builds do not run the generator.

## Layout

| Path | What it is |
|---|---|
| `core/build.ts` | The entry: finds the page modules, renders, writes, then checks what it wrote |
| `core/shipped-game.ts` | Switches the art packs on, as the production build does, before the game's tables are built |
| `core/page.ts` | The page contract (`SitePage`, `SiteContext`) |
| `core/html.ts` | The `html` tagged template (escapes every hole) and `raw()` |
| `core/head.ts` | The `<head>` and the JSON-LD builders (`itemListNode`, `articleNode`, `faqPageNode`, …) |
| `core/layout.ts` | Skip link, header nav (from the table of groups) and search form, breadcrumbs, `<main>`, footer |
| `core/discuss-button.ts` | The Discuss button of a move or ability row, to its Discord post, and the form around its table |
| `core/tables.ts` | The box around every table: it scrolls sideways inside it on a phone |
| `core/search-index.ts` | The search index, read from every rendered page and written as `/static/search-index.<hash>.json` |
| `core/sitemap.ts` | `sitemap.xml` |
| `core/check.ts` | The rules the written output must meet. No pmd imports, so it can move to `libs/kit` |
| `core/site.ts` | The site-wide facts: origin, footer notice, default share image, the game's linkable URLs |
| `core/site.css` | The one stylesheet, written as `/static/site.<hash>.css` |
| `pages/story-script/` | The Story script (#5818): every story line by act and scene, read-only; a line is suggested in the game's scene ledger (#6273) |
| `pages/move/` | `/wiki/move/<name>/`, a page for each move somebody learns here (doc 101 §8, ticket 8): 758, worked out from `moveLearners`, never listed by hand. Any other move is a row that says why. `mystery-dungeon.ts` is the hand-written list of how a move differs from Mystery Dungeon (ticket 9): a change to what a move does changes its sentence there |
| `pages/moves/` | `/wiki/moves/<type>/`, a page for each type, and `move-list.ts`: the list of every move that `pages/wiki-sections/` draws first on `/wiki/moves/`. `move-filters.ts` is that list's script (filters kept in the address, `?type=fire&learned-by=charmander&how=tm`), and `move-learners.ts` the file it fetches for "Learned by". On a phone its rows are short blocks (`.site-move-list` in `site.css`), not a table to scroll |
| `pages/open-moves/` | `/wiki/open-moves/` (#7235): the moves and abilities still open, computed from the move and ability audit scripts on every build (never their committed docs); `openTopics()` lists what its rows' Discuss buttons open |
| `pages/search/` | `/wiki/search/`: every page listed, and with its script (`search.ts`) the search results |
| `core/built-site.ts` | `builtSite()`: the whole site built and checked once for every spec that reads it (over a minute, 2 GB). A page's spec asks for this, never `buildSite` |
| `core/spec-fixtures.ts` | What the core's specs share (a valid page, a throwaway build) |
| `data/` | Snapshots the pages read so the build stays offline (`species-portraits.json`, `pnpm run generate:site-portraits`) |
| `pages/contents/` | `/wiki/contents/`, the wiki's start page: tiles for the things to look up, Moves first, then seven short groups, drawn from `src/app/features/wiki/wiki-groups.ts` (doc 101 §4) |
| `pages/<name>/` | One page module each |

## Adding a page

A page ticket owns `pages/<name>/**` and never edits `core/`.

1. Make `pages/<name>/page.ts`, exporting `pages(): SitePage[]`. The build
   reads the `pages/` folder, so there is no list to add it to. Every folder
   there must have a `page.ts`.
2. Each `SitePage` has a `path` (`/wiki/<name>/`, lowercase, with the
   trailing slash), a `title` (10-60 characters), a `description` (70-160),
   an `h1` and a `body`. All three texts are unique on the site. The title is
   used as is, so name the game in it where it reads naturally.
3. Build the body with `html` from `core/html.ts`. Every `${…}` hole is
   escaped; an `Html` value (another `html` template) passes through, arrays
   are joined, and `null`/`false` render nothing. `raw()` is for markup you
   built and vouch for.
   Write a wide table as a plain `<table>` with a `<caption>`: the frame puts
   every table in a box (`core/tables.ts`) named after the caption, so on a
   narrow screen the table scrolls and the page does not. The first column
   stays in view there, so put what names the row in it.
4. Link to another page with `site.link(path, label)`: make `body` a
   function `site => html\`…\``. It renders an `<a>` only when that page
   exists, so your page can name a sibling ticket's page before it lands.
   The game's own URLs a page may link to are `/`, `/wiki` and
   `/wiki#<section id>` (the in-game wiki's `WIKI_SECTIONS`), with a section's inputs after a `?`
   (`/wiki#damage-calculator?m=ember`).
   - A row about a move or an ability has a **Discuss button**,
     `discussButton('move', moveAnchor(name), name)` or
     `discussButton('ability', abilityId(name), name)` from
     `core/discuss-button.ts`, in a last column headed `DISCUSS_HEADING`,
     and `discussForm(...)` once around the whole table. A
     table with no room for one more column puts it under the row's text, as
     the type pages do: from 1024px up a table has no scroll box, so one too
     wide scrolls the page. Never put it in the row's `<th>`: the search reads
     the row's name there. It is a form's POST to api-time (`discussPath`,
     `/api/pmd/wiki/discuss/<kind>/<id>`), which redirects to that topic's
     Discord post and creates it on the first press, so the page needs no
     script. It is never a link: crawlers follow links, and each one followed
     made a post. `check.ts` fails a page with any GET under that prefix
     (`API_POST_PREFIX`), or a form that posts anywhere else, and
     `public/robots.txt` disallows it. The site's Content-Security-Policy has
     to name Discord in `form-action`, or the browser stops the redirect. The
     type pages, `/wiki/open-moves/` and the `/wiki/abilities/` table have
     the button, and so does each move's own page, on its last line.
5. Optional fields:
   - `parent`: the path of the page above, for the breadcrumbs and their
     BreadcrumbList. A parent that does not exist yet just ends the trail.
     Hubs usually sit under `/wiki/contents/`.
   - `hub: { label, order }`: listed on `/wiki/contents/` under that name.
     A page that sits under another hub (`parent`) follows it there, by
     `order`. Any other needs a place in the table of groups,
     `src/app/features/wiki/wiki-groups.ts`, or `pages/contents/page.spec.ts`
     fails. The header is that table's entries marked `header`.
   - `ownSearch: true`: the page has a search form in its body, so its header
     has none. The start page has it.
   - `ogType: 'article'`, `image: { url, alt }` (absolute https; the CDN is
     allowed by the CSP), and `jsonLd` (nodes or `site => nodes`). Use the
     builders in `core/head.ts`. The core already writes the WebPage node
     and, with a parent, the BreadcrumbList.
   - `searchRows: true`: every `<tr id>` that starts with a
     `<th scope="row">` is a search result of its own ("Search" below). The
     move type pages have it.
   - `searchByName: true`: the page is about one move, and is found by its h1
     the way a row is by its name.
   - `script`: the absolute path of a module the page loads, a `.ts` (types
     stripped) or `.js` file in the page's folder that imports nothing. The
     build writes it once as `/static/<name>.<hash>.js` and the head loads
     it with `<script type="module" src>`. Same-origin and external, so the
     site's CSP (`script-src 'self'`, in the superproject's
     `deploy/pages/pmd-online/_headers`) runs it with no hash to keep in
     step; an inline script would need one. The search page has one.
     The page must still read whole without it. The move list's filters are
     the other one (`pages/moves/move-filters.ts`).
   - `data: { name, json }`: data the script fetches when it needs it. The
     build writes `json()`'s answer once as `/static/<name>.<hash>.json` and
     gives the page its path as `site.data` while it renders, for the page to
     put in an attribute the script reads. A name is one page's alone.
6. Data comes from the game's own modules: import them with a relative
   path and the `.ts` extension
   (`../../../../src/app/shared/config/dungeon-registry.ts`). They load in
   plain Node under `ts-extension-resolver.mjs`, which
   `core/data-sources.spec.ts` holds for the modules the page tickets use.
   They read as the shipped game's, art packs on: `core/shipped-game.ts` sets
   the switches from `environment.prod.ts` before any of them loads. Run a
   spec here with `test:site-pages` or `test:dir`, which load it first.
   Never read the network at build time.
7. Add `pages/<name>/page.spec.ts` for what your page decides. Run
   `pnpm run test:site-pages`, then `pnpm run site:pages -- --dist <dir>`
   over a build (`pnpm run build` once) to run the check on real output.

## Search

Every page's header has a search form (`core/layout.ts`), a GET to
`/wiki/search/` with `q`, drawn only while `pages/search/` emits that page.
Nothing for a page module to do: the index is built from the rendered
output, so a new page is searchable the day it lands.

- **The index** (`core/search-index.ts`). After every other page is
  rendered, the build reads each one back: its path, title, h1,
  description, each `<h2 id>` in `<main>` with its text, and the first
  280 characters of `<main>` after the h1 as plain text (no hidden
  element, button or dialog). A page with `searchRows` also gives the id and
  name of each table row, except a row whose name links to a page of its
  own. That is how the search finds all 892 moves, by page or by row
  (`build.spec.ts` searches for every one). It writes them as one
  `/static/search-index.<hash>.json`, hashed like the stylesheet, prints its
  raw and gzip size in the build log, and fails over
  `SEARCH_INDEX_BUDGET` (`build.spec.ts` holds the real site under it). The
  search page then renders last, with the index's path as
  `SiteContext.searchIndex` (its `data-index`), since a page script may
  import nothing.
- **Left out of it:** the search page itself, and every page under `/es/` or
  `/ja/`. The index is English only. No page module emits a translated page
  today; when one does, it stays out of the search until the search page
  can tell the languages apart.
- **The search page** (`pages/search/`). Without its script it lists every
  page, in the groups of `/wiki/contents/`, so it reads whole.
  With it, it reads `?q=`, keeps the query in the field, fetches the index
  (same origin: the CSP's `connect-src 'self'`) and ranks: every term is
  required, at the start of a word, with case and accents folded
  (`pokemon` finds `Pokémon`); a page whose title has every term first,
  then one heading (the result links to `#<id>`), the description, the
  body. A named row is a result too: it is listed by its name, opens the page
  at that row, and says which page it is on. A name typed in full comes
  first, then pages, then the other rows, and spaces and hyphens in it do not
  count (`uturn` finds U-turn, `flame thrower` Flamethrower). A move's own page
  (`searchByName`) matches and ranks as a row does, so `fire` still lists Fire
  moves before Fire Punch. One polite
  status line counts them ("12 results for friend area").
- **lastmod:** the form is in the header, outside what `lastmod.ts` hashes
  (title, description, `<main>`), so it moves no page's date.

## What the check fails

`core/check.ts`, after every build, over the files on disk: a title or
description out of range or repeated; not exactly one h1; no `lang`; a wrong
canonical or `og:url`; JSON-LD that does not parse, lacks `@context` or
`@type`, uses a type off the list (WebPage, Article, VideoGame, FAQPage,
BreadcrumbList, ItemList, CollectionPage) or misses its fields; breadcrumbs
out of order or over pages that do not exist; an internal link or fragment
that resolves to nothing; any link under `API_POST_PREFIX`, where only a form's
button may go, by POST, to a plain path below it; a form that posts anywhere
else; a link that is not https; any script but
ld+json and an empty `<script type="module">` whose src is a page script
the generator wrote (`/static/<name>.<hash>.js`), or an `on*=` handler; an `<img>` without alt, width and height; a
`<th>` without scope; a repeated id; a missing footer notice; a page missing
from the sitemap or a sitemap URL that does not exist; two modules emitting
one path; the generator writing `index.html`, `ngsw.json`, a script other than a page
script, or a file in `ngsw.json`'s hashTable; a page path the built service worker
would answer with the game; and a link in the built `index.html` or
`llms.txt` (the app's own files, #5122) whose path is under a static prefix
(`static-page-paths.ts`: `/about`, `/privacy`, `/guide`, `/es`, `/ja`, and `/wiki/<page>/`
but not the reader at `/wiki`) that is not a generated page, exactly, or names
a fragment the page lacks. `/about` is not `/about/`: link the page itself.

## The look

The game's colors (`src/brand.config.json`'s `game` block and
`ui-colours.config.ts`), one plain system face for everything, headings and
the site's name included (owner, 2026-12-24), so a page downloads no font,
and no scripts but a page's own (`script` above), which may add behavior and
never the look.
`core/site.css.spec.ts` holds every color to its source and every declared
pair to WCAG AA. A new color is a `--site-*` property with a row in that
spec, and a new text or ring color goes on a `contrast:` line in the
stylesheet's header.
