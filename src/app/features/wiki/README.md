# Player wiki

`/wiki` is a public, English reference page. It renders typed plain content
from `wiki.content.ts`, with no Markdown parser or trusted HTML. Add a
`WikiSection` to that array to get a section and table-of-contents link.
Use stable kebab-case IDs so shared `/wiki#section` links keep working.

Each section cites repository-relative implementation paths. Read the runtime
call sites, not only comments or design proposals, when changing the prose.
Keep uncertainty visible in a topic's `note`. Upstream links belong beside the
relevant credits. Never treat an upstream repository's code license as blanket
permission for its art.

The type chart, accuracy stages, recovery item amounts and flower collections
read the game data directly. The remaining prose is a reviewed snapshot: when
changing mechanics, update the relevant section and the review date in the
page header. The immunity test deliberately detects when the documented
minimum-damage caveat stops matching combat.

The wiki is outside the game's transformed overlay. Its own scrolling host
restores text selection and native touch gestures without changing the game
viewport. Semantic links, headings, native details and tables provide browser
keyboard and assistive-technology navigation. Wide tables have named,
keyboard-focusable scroll regions. No custom widget needs an ARIA imitation.

Checks: app lint, all app/editor/spec typechecks, the full unit suite, and an
Angular build (template compilation). Fleet runs leave browser/e2e and manual
screen-reader testing to CI/review.
