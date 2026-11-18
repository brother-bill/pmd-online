# Player wiki

`/wiki` is a public, English reference page. It renders typed plain content
from `wiki.content.ts`, with no Markdown parser or trusted HTML. Add a
`WikiSection` to that array to get a section and table-of-contents link.
Use stable kebab-case IDs so shared `/wiki#section` links keep working.

## The three states, and why they are separate fields

`WikiTopic` distinguishes what a sentence can mean, because a player who
cannot tell a gap from a bug has no way to act on either:

- plain `paragraphs` / `bullets` — it works today;
- `difference` — it works, and deliberately not the way the main series
  taught you (PMD type factors, 0–20 stat stages, grid ranges, held-stone
  Mega Evolution). Rendered as "Different from the main Pokémon games";
- `note` — missing, partial, or unwired. Rendered as "Current limitation".

A gap documented as a gap is worth more than a gap left out. The `gaps`
section collects them in one place. The page header does not explain the
boxes (owner, 2026-11-18): each one is labeled where it appears.

## Derived tables, and the two things that keep them honest

Most reference tables are **generated from the registry the game runs on**,
not written here: the type chart, accuracy stages, statuses (`STATUS_META`),
the Wonder Tile cure rule (`wonderTileCureLists`), traps (`TRAP_TABLE`),
abilities (`PMD_ABILITY_EFFECTS`), IQ skills (`IQ_SKILLS`), items
(`ITEM_REGISTRY` + `describeItem`), the rank ladder (`RANK_TIERS`), town
features (`TOWN_FEATURES`), dungeon scale (`dungeon-registry`) and the
implemented/blocked move split (`isMoveImplemented` over the gen-9 dex),
the crafting stations and recipes (`CRAFT_STATIONS`, `CRAFT_RECIPES`), the
biome haul (`BALANCE.crafting.haul`), the furniture sets (`FURNITURE_SETS`),
what a party trade may carry (`TRADE_CATEGORY_RULES`), what the Trade Post
lists (`isVaultEligible`, the contracts' rule — not `ItemDef.vaultEligible`),
which rank badges have art, and where the first-clear level cap starts
(`firstClearLevelCap` asked of every dungeon).
A hand-kept list of 900 moves is wrong within a week and nothing tells you;
a derived one cannot be.

Five things a registry genuinely cannot state are curated here and **fenced
by `wiki.content.spec.ts`**, which fails the moment the registry moves:

| Constant | Fence |
|---|---|
| `TRAP_EFFECTS` | keys must equal `TRAP_DEFS` exactly |
| `ABILITY_HANDLED_ELSEWHERE` | each name must still have `mechanic.kind === 'none'` |
| `IQ_SKILLS_INERT` | each name must be a real `IQ_SKILLS` entry |
| `IQ_SKILLS_ADAPTED` | each name must be a real `IQ_SKILLS` entry, on no other IQ list, and its text is the table's Effect cell |
| `UNMODELLED_STATUSES` | no name may appear as a `STATUS_META` label |

The Specs are found by the `held` flags the engine itself gates on
(`revealsOnMap`, `dungeonZoom`) rather than by id, so the catalog lane may
rename or reprice them freely; the spec fails if a flag disappears, if a
reveal family other than items/foes appears, or if `canZoomDungeon(null)`
stops agreeing with `BALANCE.dungeonZoomRequiresSpecs`.

So a mechanic that ships turns a test red rather than leaving the page
quietly lying. When that happens, move the row out — do not loosen the test.

A few English names cannot be imported without dragging Angular or a 400 KB
language pack into this chunk, so they are copied and fenced against the
source instead: the town menu's rows (`HUB_MENU_ROWS`, against hub-menu's
`MAIN_ROWS` and en.json), the crafting stations (`CRAFT_STATION_NAMES`) and
the furniture sets (`FURNITURE_SET_NAMES` / `_EFFECTS`), both against
en.json.

The Colosseum section (`colosseum`, doc 64 §10.6) is the arena's manual.
Its card table, end table and every number in its prose read
`BALANCE.colosseum` and the run core (`ladderRowFor`, the hop-in bell's
chance per bout), its keys read `DEFAULT_INPUT_BINDINGS`, and its token
table reads `CONSUMABLE_IDS` and the item registry. Two things are copied
and fenced: the kit pieces' names and texts (`COLOSSEUM_KIT_PIECES`, keyed
to `KIT_TEMPLATES`, names against en.json) and the short pad-button names
(`COLOSSEUM_PAD_NAMES`, against `story.controls.pad.*`). The run ceiling,
the break-even bout and the turn limit are checked against `runCeiling`,
`prizeFor` and `colosseumTurnLimit`, and the section may never say "odds"
or "multiplier" (the v2.1 Final bet is a flat double or nothing). While
`playerOpen` is off, the section carries a note saying the arena is not
open yet. The HUD's How to play button opens it in the Journal. The refresh of 2026-10-13 also pinned the claims it retired — "no
game server in the middle", "no acknowledgment", "local calendar day" and
the rest — so a revert of the prose fails the spec rather than shipping.

## Sources and accuracy

Each section cites repository-relative implementation paths, checked on disk
by the spec. Read the runtime call sites, not only comments or design
proposals, when changing the prose: several `docs/design/` documents are
stale about their own subject, and the code wins. Keep uncertainty visible
in a topic's `note`. Upstream links belong beside the relevant credits.
Never treat an upstream repository's code license as blanket permission for
its art.

The remaining prose is a reviewed snapshot: when changing mechanics, update
the relevant section and the review date in the page header. The immunity
test deliberately detects when the documented minimum-damage caveat stops
matching combat.

## Player comments (`wiki-comments/`)

The bottom of the page is the one part of it players write (owner,
2026-09-21). `WikiCommentsComponent` + `WikiCommentsService` talk to
`/pmd/wiki/comments` in api-time; every wire shape, the 2,000-character body
rule, the 100-comment lifetime cap and the refusal codes come from
`@singularity/pmd-contracts` (`wiki.ts`) — nothing about them is restated
here, because a client copy of a server rule is a promise this app cannot
keep. The local numbers are `WIKI_COMMENTS.requestTimeoutMs` and
`WIKI_COMMENTS.releaseFilterMaxPages` in `balance.config.ts`.

- **Reading is public, writing needs the Google account.** Both `GET`s are
  `@Public()`, so a visitor reads the whole list; a token is still attached
  when there is one, because `isMine` — what the Edit/Delete affordances
  render from — is computed per viewer. Signed out, the section shows the
  list plus one button that opens the app's existing sign-in dialog. There is
  no second login and no "sign in to read" wall.
- **Paging is keyset both ways.** Roots newest-first, a thread oldest-first,
  each with its own cursor, and every "load more" appends. A posted comment
  is spliced in from the write's own answer rather than by refetching page
  one, which with a keyset cursor would show it twice.
- **A deleted comment is a tombstone**, not an absence: it keeps its place so
  the replies under it still answer something, and renders as `[deleted]`.
- **The cap is learned, not fetched.** There is no "comments remaining" on the
  wire; the composer retires itself when a write comes back
  `comment_cap_reached`. Every other refusal leaves the box and its text
  alone — a throttle is a "try later", not a dead end.
- **Gamepad is deliberately not wired**, and that is not an omission: `/wiki`
  is a plain web page outside the game's transformed overlay, so what it owes
  WCAG 2.2 AA it pays with the platform — native `button`/`textarea`/`form`,
  list and `article` structure, labels that wrap their control, `aria-expanded`
  on both disclosures, Escape out of either composer, focus returned to the
  control that opened a box, and one polite live region for "posted" and every
  refusal. A pad walk here would be a weaker copy of the browser's own order.
- Strings are `story.wiki.comments.*` in all three packs. Refusal → key is a
  literal table (`REFUSAL_KEYS`) rather than an interpolated key, so
  `validate:story-keys` can see every one of them.

## Thumbs up / down (`wiki-votes/`)

Votes on comments and on patch notes (#4263, complaint 3), against
`wiki-votes.ts` in `@singularity/pmd-contracts`: `PUT …/vote` casts or changes
the viewer's vote, `DELETE …/vote` takes it back, and both answer the target's
tally (`WikiVoteTallySchema`, the viewer's own vote counted in, `mine` for
which).

- **`WikiVotesService` is the transport**, on the generated client
  (`PmdWikiService` for a comment, `PmdPatchNotesService` for a note) through
  `pmdCall`, with `WIKI_COMMENTS.requestTimeoutMs`. So are
  `WikiCommentsService` and `PatchNotesService`: the comment reads carry the
  session only when there is one, the patch notes reads never do. It takes a `WikiVoteTarget`,
  `{ kind: 'comment', id }` or `{ kind: 'patch_note', tag }`, so a patch note
  wires the same control in with its own target and nothing else. Every way a
  write ends is a `WikiVoteWrite`: the tally, or a named refusal (the
  contract's codes, plus `signed_out`, `throttled`, `offline`, `failed`),
  each turned into a line by the literal table `WIKI_VOTE_REFUSAL_KEYS` so
  `validate:story-keys` sees every key.
- **`WikiVoteComponent` is the control.** Two `libGameBtn variant="secondary"`
  toggles in a `role="group"` named for whose comment it is
  (`story.wiki.votes.commentGroup`) or which note (`noteGroup`, the note's
  title). Pressed is `aria-pressed` (ngx-ui's selected look) and a glyph that
  fills, never color alone; each button's name carries its count ("Thumbs up:
  3"). Pressing the pressed thumb removes the vote, the other one switches it.
- **Server-authoritative.** No count is predicted. A press waits for the
  tally, which `tallyChange` writes into the row's `votes` (root, reply, or a
  reply standing in for a deleted opener); a refusal changes nothing, so
  there is nothing to roll back. While a write is out the group is
  `aria-busy` and presses are ignored, but no button is `disabled`, because a
  disabled button drops the focus of the player who pressed it. The outcome or
  the refusal goes out through `announce` into the section's one polite
  notice.
- **Who can press.** A guest, and the author on their own comment, see the
  counts as text with the same names and no buttons. A row with no `votes`
  (a server older than the contract) shows no votes at all, not zeros.
- **On a patch note** the control sits under the note's meta line, before
  its body, on `{ kind: 'patch_note', tag }`, with the same rules, less the
  "own" case: nobody here wrote a patch note, so every signed-in player can
  press. The panel keeps the server's tallies beside its notes (a vote does
  not re-render every note's markdown) and hands each one to
  `PatchNotesService.recordVotes`, which writes it into the kept first page
  (below), so the next visit to the tab draws the count the server has now.
  Outcomes and refusals go into the panel's own status line once nothing is
  loading. Signing in or out on the page reads the notes again, as the
  comments do, since every note's `mine` changes.
- Strings are `story.wiki.votes.*` in all three packs.

## Comments | Patch notes (`wiki-discussion/`, `wiki-patch-notes/`)

The foot of the page is two tabs, **Comments** and **Patch notes**
(`WikiDiscussionComponent`, owner 2026-09-23): Angular Aria's `ngTabList`, so
roles, `aria-selected`, roving tabindex and Left/Right/Home/End come from the
library, with selection following focus and each panel deferred until first
shown. The URL hash follows the selection (`history.replaceState`, so tab
switches do not fill Back), and `/wiki#patch-notes` opens that tab — a tab's
value is its element id, so the page's own direct-load focus-and-scroll lands
on it with no special case. Nothing animates, so reduced motion has nothing to
turn off. The Patch notes tab pages `GET /pmd/patch-notes` newest first; a
note's body is the owner's markdown, unsanitized by contract, and reaches the
page through `patch-note-markdown.ts` (escape everything, then write only
headings, paragraphs, lists, emphasis, code and `rel="noopener"` links) and
then Angular's `DomSanitizer` — no markdown dependency. In the Comments tab a
native "Patch" select lists every release plus "All"; choosing one re-reads
the roots with `?patch=<tag>` (the release's time window, not the comments'
`gameVersion`), and a root whose author sent a `gameVersion` wears it as a
chip. Posting sends `gameVersion` from `BuildVersionService`, omitted for
`dev` and for any stamp `GameVersionSchema` would refuse. Strings are
`story.wiki.discussion.*`, `story.wiki.patchNotes.*` and the `filter` /
`version*` keys under `story.wiki.comments`.

**No flicker on a switch** (#4263). Each panel is built the first time it is
shown and then kept (`preserveContent` on both `ngTabPanel`s), so switching
back neither rebuilds it nor re-reads it. `PatchNotesService` keeps the first
page of notes for the life of the page (a failed read is not kept, the same
rule as `listReleases`) and for ONE viewer: the tally on each note carries the
viewer's `mine`, so a kept page is answered only while the same player is
reading (guest, or the same account; a page kept before the profile answered
takes the account's id once it does), and anyone else reads it again. Once the
Comments filter's release walk has read its own first page, that page — at the
contract's ceiling, with the server's real cursor after it — is the first
page, and a walk still in flight is shared rather than asked twice. The
discussion warms that read on mount, and the Patch notes panel draws a page
already in hand (`firstPageInHand`) in its first render. When it cannot, the
panels' container holds the outgoing panel's height as a `min-height` until
the incoming panel has settled — notes, the empty line or the unreachable line
— so the section never shrinks under the reader; the hold is let go in one
step, with no transition. In the Comments tab a patch-filter change keeps the
old rows on screen with `aria-busy="true"` until the new page replaces them
(the read serial still lets only the last choice land); if that read fails the
old rows go, since they belong to another patch, and the retry line takes
their place.

## Rendering and accessibility

The wiki is outside the game's transformed overlay. Its own scrolling host
restores text selection and native touch gestures without changing the game
viewport. Semantic links, headings (h1 → section h2 → topic h3), native
details and tables provide browser keyboard and assistive-technology
navigation. The "On this page" nav is never a scroll box of its own: it is
sticky only while all of it fits the screen (`navPinned`, measured with a
`ResizeObserver`), and otherwise stays in the page's flow, as it always does
on narrow screens and in the Journal. Wide tables have named, keyboard-focusable scroll regions and
render through one `ng-template`, so a topic's second table cannot drift
from its first. No custom widget needs an ARIA imitation, and no roving
model is introduced — `docs/design/29-retro-lists.md` §7a allows exactly two
and this page needs neither. The one composite widget, the Comments | Patch
notes tab list, is Angular Aria's own rather than a hand-rolled one.

The route is lazy, so the content weight lands in its own chunk and never in
the initial bundle.

Checks: app lint, all app/editor/spec typechecks, the full unit suite, and an
Angular build (template compilation). Fleet runs leave browser/e2e and manual
screen-reader testing to CI/review.


### In-game Journal

`JournalService.openJournal(section)` embeds this component in an ordinary
CDK game dialog. Embedded chapter links retain their canonical `/wiki#id`
hrefs but scroll locally without changing the game route. It hides the
standalone Play link and discussion (no comments/patch-note network reads),
and opens source links in a separate tab. The dialog keeps Close pinned and
uses the existing pad/keyboard bridge. The public route remains unchanged.
The handbook is still English; the new co-op rules and Journal chrome are
translated. Scene replacement retires both pending loads and open dialogs.
