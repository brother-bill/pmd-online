# 23 — Chat: bubbles over sprites, a corner log, and the moderation decision

<!-- doc-followups-baseline: 1 -->

_Provenance: **written by the owner** (PR #18, 2026-09-11). Automated jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09. One of the six feature documents under
[doc 19](19-town-features.md), whose §6 (text, children, moderation) is
binding here and is not re-argued. Everything in this document lives on the
**party layer** (doc 19 §4): the Trystero room a player joins by typing a
6-character code. There is no server side to chat at all, and that is a
design property, not a gap. Every string is an i18n key; every tuning number
is a `BALANCE` key in `shared/config/balance.config.ts`._

**The owner's ask:** "chat bubbles over sprites, and also chat log/history in
dungeon chat or hub world chat section in corner (consider mobile)."

---

## §1 The two chats, and the moderation decision

Doc 20 §6 rejected free text on the lantern wall: *"Free text is a moderation
surface, and this project has no moderation system, no reporting flow, and no
staff."* Doc 19 §6 keeps that rejection for everything world-visible and
admits free text in exactly one place. This document builds both halves:

| | **Quick Chat** | **Team Talk** |
|---|---|---|
| What | A closed, keyed vocabulary (~60 phrases, §6) + the existing move-flourish emotes | Free text, ≤ `chatMaxChars` |
| Who sees it | Everyone in the party room | Everyone in the party room who has **not** muted you |
| Default | On, from the moment the Charter badge is earned (§8) | **On whenever you are in a party** — the party code is the consent boundary (§7); a per-profile switch turns it off |
| Persisted | Never | Never — session-only log, no server copy |
| i18n | By construction — a phrase is a key, rendered in the reader's locale | Rendered verbatim |
| Offline face | Works with any reachable party peer; with no party the widget shows the message log alone and the input is absent | Same |

**Why this is admissible where the lantern wall was not.** A party is people
who exchanged a code out of band — friends, a family, a classroom. Nothing a
party member types is ever shown outside the room, stored anywhere, or read
by anyone who did not choose to be there. That is a materially different
surface from a world-visible wall. It is still free text in a children's game,
so it is scoped to the room, mutable in one tap, and switchable off per profile. **Owner decision (2026-09-09): party scoping is the safeguard; no word filter for now.** The filter design is kept below as the step to take if it is ever needed.

**Confirmed by the owner 2026-09-09** (party-scoped Team Talk, no filtering yet). Should it ever be withdrawn, §7 is cut and the document still stands: Quick Chat alone satisfies
"bubbles over sprites" and "a chat log in the corner", and every other
section is unchanged.

**Explicitly not built, and why:**

- **No global or lobby chat.** There is no global room (doc 19 §4); a Trystero
  mesh falls over past ~8 peers and a server relay is the moderation surface
  the project cannot staff.
- **No server relay, no history.** `api-time` never sees a message. A player
  who reloads has an empty log, and that is the promise made to the person who
  typed it. *Zosma (doc 50) is the one relay, and its one exception:* when
  someone reports a line there, the hash of that line (SHA-256 of the
  trimmed, filtered text) goes into the relay's log beside both account ids.
  The words themselves are still never stored (doc 50 §10.4, §11; audit
  WORLD-03).
- **No reporting flow** in a party. There is nobody to report to. Mute is the
  entire remedy, and because the room is code-gated, leaving the room is the
  other. Zosma, which has no code gate, has a Report action on a typed line
  (doc 50 §10.4).

**Channels (doc 84, 2026-12-04).** A player holding a party and a Zosma world
picks where a line goes with the channel button in the log's head: Team keeps it in the
party room, Town sends it to the world room and the party as before. Every
line says its channel. Direct messages to friends are planned there, not
built.

---

## §2 Transport

One new Trystero action, declared beside `emote` in
`features/multiplayer/services/party-session.service.ts` (the `emote` action is at
`:258-262`, its send wrapper at `:373-375`, the callback field at `:199`,
and `leaveParty()` clears the wrappers at `:290-308`):

```ts
// party-session.service.ts, inside joinParty() after `emote`
const chat = this.room.makeAction<ChatPayload>('chat');   // ≤ 12-char name
this.sendChatAction = payload => void chat.send(payload);
chat.receive((payload, peerId) => this.onChat?.(payload, peerId));
```

Trystero payloads must be flat scalars (the `PresencePayload` index signature
at `:71` is the precedent), so:

```ts
export interface ChatPayload {
  [key: string]: string | number;
  /** 'q' = quick chat (p is a phrase key), 't' = team talk (t is text) */
  k: 'q' | 't';
  p?: string;      // `story.quickchat.<group>.<id>` — only the id suffix travels
  t?: string;      // Team Talk text, ≤ chatMaxChars (§7)
  ts: number;      // sender Date.now(); display ordering only
  seq: number;     // per-sender monotonic; de-duplicates a Trystero re-delivery
}
```

Rules, all client-side (bucket 2, doc 10 §2.1 — the sender is the only
writer of its own messages; nothing is contested, nothing is persisted):

- **Caps.** `BALANCE.chatMaxChars = 140`; a payload whose `t` is longer, or
  whose `p` is not in the vocabulary, or whose `k` is neither value, is
  **dropped silently on receive**. `BALANCE.chatRateLimitMs = 1000` throttles
  the local send button; a receiver additionally drops a sender's messages
  arriving faster than `BALANCE.chatReceiveFloodMs = 250` apart, so a
  modified client cannot flood a room.
  _(corrected 2026-10-12: no receive floor was built — `chatReceiveFloodMs`
  is in no file under `src/` and never was. The client's rate limit is the
  local `ChatSendThrottle` only (`features/multiplayer/lib/chat/chat-protocol.ts:119-123`, on
  `BALANCE.chatRateLimitMs`, `balance.config.ts:2906`); in Zosma the relay
  also limits chat per connection (`apps/pmd-world/src/limits.ts:37`, rate 1,
  burst 3), but the P2P party room has nothing like it. On receive, a peer's
  lines are parsed (`parseChatPayload`, `:44`) and de-duplicated by
  (peerId, seq) in `ChatLog`, and the only per-sender bound is the queue of
  lines parked before that sender's presence lands (`PENDING_PER_PEER`,
  `features/multiplayer/services/chat.service.ts:66,478`). The "flood floor" that
  `chat-protocol.ts:11` and `emote.service.ts:39` mention does not exist.)_
- **Ordering** for the log is `(ts, peerId)`. Clocks differ between peers by
  seconds at most; a message that arrives with a `ts` older than the log's
  newest by more than `BALANCE.chatReorderWindowMs = 5000` is appended at the
  end rather than inserted, so nothing ever appears "above" what the reader
  already saw.
  _(corrected 2026-10-12: there is no reorder window — `chatReorderWindowMs`
  was never built. `ChatLog.insert` (`features/multiplayer/lib/chat/chat-log.ts:225-236`)
  always insertion-sorts by `compareChatEntries`, (ts, peerId, seq)
  (`chat-protocol.ts:100-104`), however old the `ts`, then trims to
  `BALANCE.chatLogCap` (200). So a late line CAN land above what the reader
  already saw.)_
- **No ack, no retry.** A lost message is lost; the sender's own bubble and
  log line render optimistically. This matches the `emote` channel and is
  the right choice for chat — a retry queue would be a persistence layer.
- **Scope.** Party room only — *for the wire*. See §7's "Talking to
  yourself" (owner decision, 2026-09-15): a send with no party skips
  `session.sendChat` entirely and is purely local. The rule this bullet
  originally stated ("Quick Chat and Team Talk both require
  `session.isActive()`; with no party the send path does not exist") was
  changed there, and nothing about the transport moved with it: with no
  Trystero room there is no action to send on and no peer to send to.
- **Guests** work: identity is `profile.teamName` + the rank badge, exactly
  as presence carries them (`:432-434`).
- `onChat` is cleared in `leaveParty()` beside `onEmote`, and every scene
  that registers it (hub, dungeon, and later plot/yard/dojo) re-registers on
  create and nulls it on shutdown, as `hub-world.scene.ts:316` and
  `onShutdown` (`:1599`) do for emotes today.

---

## §3 Bubbles

A `SpeechBubble` factory in `shared/lib/canvas-text/speech-bubble.ts`, next
to `addCrispText` (`canvas-text.ts:26`). It is a small Phaser `Container`:

- a `Graphics` rounded rectangle (`--hud-panel-bg` equivalent, light fill,
  2px dark stroke `#1d1f3e` matching the hub text stroke) with a 6px tail
  centered on the anchor;
- a text object from the ONE world-text factory, `addWorldText`
  (`shared/lib/canvas-text/canvas-text.ts`, re-exported by
  `district-plumbing.ts`). The bubble passes the camera **zoom** and nothing
  else; `worldTextRaster()` resolves the raster from it.

**Crispness (owner playtest 2026-09-15: "the chat bubbles I am seeing are a
little blurry"; W7a).** Each caller used to compute its own
`Math.round(zoom × scale × devicePixelRatio)`, and the dungeon simply asked
for `ceil(5 × dpr)`. Both are wrong, for one reason: **`devicePixelRatio`
never reaches the canvas.** The game's backing store is a fixed
1920×1080 (`phaser-game.component.ts`, `mode: FIT`) and Phaser's ScaleManager
does not read dpr at all, so camera zoom is the entire world-px → canvas-px
conversion. Asking for a denser raster than the canvas can hold does not
buy detail — `pixelArt: true` pins Text to NEAREST, so the surplus is
*dropped*. At the districts' zoom 3 that rounded 1.5 up to 2 and threw away
every fourth texel row; in the dungeon it rasterized 5× over.

The rule is therefore `resolution = zoom × size / 16`, it must come out a
whole number (`Text.updateText()` truncates `canvas.width = w × resolution`
while `frame.setSize()` does not), and `worldTextRaster()` snaps the
requested size to the nearest one that satisfies it rather than leaving it
to the caller: zoom 4 keeps size 8, zoom 3 uses 32/3, zoom 5 uses 9.6. The
invariant a probe checks is `16 × resolution === sizeWorldPx × zoom`,
exposed per bubble through `__pmdTestApi.chatBubbles()`.

Two more things were smearing the frame and are fixed with it: every box
edge is now a whole world pixel (the padding was 2.5 and `-boxW / 2` could
be a half, and with `antialias: false` those edges are snapped rather than
blended, so the border came out 1px on one side and 2px on the other), and
`setPosition` rounds the anchor it is handed, which is a tweened sprite
position. The frame is still drawn with `Graphics`; doc 31 §7 wants it
lifted from `DumpAsset/Content/UI/MenuBorder.png` (15 ready-made nine-patch
frames), and `SpeechBubbleOptions.frame` is the seam — hand it a loaded
texture key and the bubble nine-slices instead, at an integer source scale.
- word-wrap at `BALANCE.chatBubbleMaxWidthPx = 96` world px, max 4 lines,
  overflow ellipsised (the log has the full text, §9).
  _(corrected 2026-10-12: there is no `chatBubbleMaxWidthPx`, line cap or
  ellipsis. The chat bubbles in the hub and the dungeon pass no `maxWidthPx`,
  so they wrap at `DEFAULT_MAX_WIDTH_PX = 110` world px
  (`shared/lib/canvas-text/speech-bubble.ts:255`, read at `:350`), grown by
  the text-size scale and capped at `BALANCE.chatBubbleMaxViewFraction` (0.9,
  `balance.config.ts:2949`) of the visible world width, less the padding, by
  `bubbleWrapWidth` (`shared/lib/canvas-text/screen-text-size.ts:164-174`).
  The town's ambient chatter and the townsfolk emotes pass `maxWidthPx: 130`
  (`hub-world.scene.ts:482`, `district.scene.ts:1390`). Text past the
  width wraps to more lines, never cut off: the 140-character cap is the only
  limit.)_

**Anchoring.** Bubbles are glued to sprites on `postupdate`, never `update`
— the hub's interact prompt (`:345-355`) exists because setting a position
before physics resolves lags one step, and the pmd-hub-visuals memory names
this as a known trap. The anchor is the bubble's TAIL TIP and it is
computed in one place, `chatBubbleAnchor` (`features/multiplayer/lib/chat/bubble-anchor.ts`):
`BALANCE.chatBubbleHeadGapPx` (2) above the topmost pixel the sprite's current
atlas actually draws, measured once per texture. It replaced a fixed `y - 26`
in the square and `0.55 × frame height` in the dungeon, which floated the
bubble about its own height over a small species' head and buried a tall
one's (owner 2026-09-29: "lowered more, like the whole bubble height"). The
box grows UP from the tip, so a four-line message never covers the speaker.
A line holds for `chatBubbleMinMs + chars × chatBubblePerCharMs`
(4500 + 60, raised the same day: "shouldn't disappear so quick").
The bubble depth is **61** in the hub (labels are 60)
and above `ghostSprites` / `waitMarkers` in the dungeon (`dungeon.scene.ts:229`,
`:246`), where wait markers must stay visible beside a bubble, not under it.

**Following.** In the hub, ghosts render 120 ms in the past from a snapshot
buffer (the presence push guarded by `lastHubPresenceSync` /
`SQUARE_PRESENCE_SEND_MS` in `hub-world.scene.ts:243,1309-1311`; the
proposal's `syncHubPresence` name was never used); the bubble reads the ghost's rendered
position each postupdate, so it glides with it. In the dungeon, `updateGhost`
(`:988`) tweens ghosts over 160 ms; same rule, same result.

**Lifetime.** `BALANCE.chatBubbleMinMs = 1800 + chars × chatBubblePerCharMs
(45)`, capped at `chatBubbleMaxMs = 7000`. A second message from the same
sender replaces the bubble immediately; a third arriving inside
`chatBubbleQueueMs = 400` is queued once, then the oldest queued is dropped
— the log keeps everything, the bubble is a hint.
_(corrected 2026-10-12: the numbers are `chatBubbleMinMs: 4500` and
`chatBubblePerCharMs: 60` (`balance.config.ts:2919-2920`, raised on
2026-09-29), with no cap — `chatBubbleMaxMs` and `chatBubbleQueueMs` do not
exist. `ChatBubbleManager.show` (`features/multiplayer/lib/chat/chat-bubbles.ts:60-74`)
replaces a speaker's bubble on every message, with no queue; an emote passes
its own `lifetimeMs`.)_

**Motion.** Pop-in is a 140 ms `Back.easeOut` scale tween and a 120 ms alpha
fade-out, the `emote()` numbers. Under the app-level reduced-motion opt-out
(`--ui-motion-shift`, `styles.scss:132-142`, read through the same signal the
dialogs use) both become instant.

**Quick-chat bubbles** render the phrase text in the reader's locale plus an
optional 1-glyph prefix from the vocabulary row (`↑` for "Stairs here", `!`
for "Help"), so a phrase is readable across a language boundary and at 8px.

**Clean-up.** Bubbles live in a per-scene `Map<peerId, SpeechBubble>` owned
by the scene; `onShutdown` destroys the map (the dungeon already does this
for `ghostSprites` at `:1095-1099` and `waitMarkers` at `:1105-1106`). Scene
event listeners go through `BaseScene.onBus()` / tracked registration; a raw
`EventBus.on` in a scene is a leak (repo rule).

---

## §4 The corner log

**Mount.** `shell/phaser-game/phaser-game.component.html` — a
sibling of `<app-ui-overlay>`, after `<app-dungeon-move-wheel>`, gated by the
same `uiOverlayReady$`. The move wheel's comment there is the argument: the
HUD overlay is design-space and clipped to the canvas box, which on a
portrait phone is a 390×180 strip. A chat widget must be **screen-space**,
present in every scene, and never clipped. `base-ui-overlay.component.html`
(the other candidate, beside `<app-debug-menu>`) would give free scaling but
loses the portrait phone entirely.

**Component:** `features/multiplayer/ui/chat/chat-widget.component.ts`.
`ChatService` owns chat transport, throttling and mutes. `ChatTranscript`
combines its entries with `DungeonTurnStore.messages()` in local arrival order,
without adding timestamps to deterministic combat state. The displayed history
is capped at `BALANCE.chatLogCap`; floor/session resets and mute changes remove
the corresponding lines.

**Desktop.** Outside dungeons, until anything has been said, the closed
affordance is a bottom-right pill with an unread count. Once the session has
a line, a closed hub or district rests as the transcript exactly as the
dungeon does (below) — the owner's 2026-09-29 call: a party standing in the
square should be able to read each other without opening chat. Opening it reveals a shallow bar spanning the screen:
scrollable history above the native input and Quick Chat controls.
The bar uses `--ui-magnification` directly, with lengths in `em` and viewport
caps in real pixels (screen-space sibling of the design-space overlay).
The log shows **~5–6 lines** (`min(10em, 30dvh)`, panel capped at `55dvh`);
3.8em drew two, which is not enough of a combat log to follow a fight.
Its fill is `rgba(10, 10, 18, 0.78)` — you can see the floor you are standing
on through it, and against the worst backdrop there is (a pure white tile) the
composite is `rgb(64,64,70)`: body copy 10.3:1, the 0.85-opacity notices
8.0:1, the gold hint row 6.4:1. Touch landscape goes further (0.7 → 7.6 /
6.0 / 4.8:1) because there it covers live gameplay. Redo that arithmetic
before taking either one lower; the gold is the first thing to fail.

**No help button** (owner, 2026-12-26: the head and the foot had too many
buttons). The chat had a help behind an info icon from 2026-11-14 until then.
What it held is where a player already looks:

| The help's part | Where it is now |
|---|---|
| The key hint (`story.chat.hintToggle*`, `hintTouch*`) | The field: its tooltip and prompt at rest, its `aria-describedby` while composing. Play Together says how to open chat too |
| What is kept, and what a tap on a line does (`story.chat.sessionNotice`) | Settings → Chat, under the Team Talk switch |
| Who hears you, solo (`story.chat.soloHint`) | The field's `aria-describedby`, as before (a hidden line in the panel), with the short form in its tooltip |
| Who hears you, in Zosma or a party | The channel menu (doc 84 §3.1), the field's prompt and tooltip, and the empty log's line |
| Play Together | Its station in Pokémon Square and the Set Out window's footer |
| Reset position and size | Settings → Chat, which already had it |

**Dungeon.** The same bar is the combat log and stays visible during play.
Opening chat adds the composer to it; Escape removes the composer while
leaving the shared transcript visible. There is no separate log preview.
Shut, the affordance is the same compact Chat button the hub shows, not a
full-width row restating the shortcut — the shortcut lives in its title and
its accessible name.

**A folded log does not stay forever; an expanded one does.** Resting,
folded to its newest two lines, off a floor and with nothing new for
`BALANCE.chatIdleFadeMs` (5s), the log fades out and the panel shrinks to
its footer, the chat input, with the corner arrow still standing. Any new
line — combat or chat — brings it straight back, so does the arrow (which
unfolds it), and opening the panel suspends the clock entirely. Folding the
log starts the clock. An **expanded** (unfolded) resting log never fades or
collapses, however long it is quiet: owner, 2026-12-17 (#6941): "While
expanded it must not collapse after inactivity". That replaces the
2026-09-20 rule ("fade away if there was no new output in the last 5
seconds") for the expanded state; it still holds for the folded one. The
desktop starts expanded, so a desktop log no longer fades unless the player
folds it; a phone starts folded and fades as before. A floor's log never
fades. The **way in never fades** (the footer and the arrow): it is the only way
back in on touch, and the 2026-09-12 report ("no chat appears") is what a
hidden entry point costs. The fade uses `visibility`, not `aria-hidden`: the
log is a focusable `role="log"` region, so `aria-hidden` on it would be a
4.1.2 violation and a tab stop into nothing.

**A collapsed panel grows from where it is.** On a desktop the panel has
Move and Resize grips (#6128). A folded or faded panel is moved at its own
height, its foot anchored, and what is saved is the expanded panel standing
on that foot (#6941). Resize grows the collapsed panel in width AND height
from the collapsed height, never snapping to the saved expanded size, and
how the growth ends depends on the input (owner, 2026-12-17: "no abrupt
snapping"):

- **A pointer** (mouse, pen, touch): the height follows the grip. Let go at
  `BALANCE.chatFloat`'s minimum height (4.5em) or past it, the panel ends
  expanded at the dragged size; let go short of it, the panel stays
  collapsed and only the width is kept, so a sideways drag that wobbles up
  never expands it.
- **A step** (an arrow key, the d-pad, the stick): the first step up is a
  deliberate expand, to the minimum height at once, and each step after
  grows it by one step; the drop ends it expanded at that size.

A resize that never makes it taller changes the width only and leaves it
collapsed. The geometry is `collapsedDragRects` (`chat-panel-geometry.ts`).

**And it is not there during a dungeon cutscene.** A boss intro or outro is a
composed shot; a combat log floating over it is a blemish on it. The hub and
the districts deliberately keep chat up through *their* cutscenes — there the
party is standing around watching together and talking over it is the point.
`DungeonTurnStore.cutsceneActive` is the one flag, written only by the
dungeon scene, which already tracked it privately for the round auto-pass.

**Touch.** Portrait docks the bar below the canvas, over the control deck.
Landscape docks it across the top, clear of the bottom corner controls. On a
phone's floor there is no height for that: L and R stood on Quick Chat and the
keyboard button. So the open composer tells the deck its box
(`TouchDeckYieldService.cover`), and what it reaches is hidden until it closes:
L and R, the face buttons too on a screen shorter still, and the whole deck
under the on-screen keyboard. The stick stays wherever it is clear, since a push
of it puts the composer away and walks on.
Where a scene fills the screen above the deck (the café and the town's three
maps on a phone held upright, `PORTRAIT_FILL_SCENES`), the deck keeps only a
band for the chat's 44px icon, so the chat rests as that icon there and opens
over the deck. On a tall phone the icon stands over the L / START / R row. On
a dungeon floor the log has no band there: it rests as two lines on the picture
and opens as a panel over the picture and that row, by one button in the row's
middle (owner 2026-12-27, `docs/reference/dungeon-upright-phone/index.md`). The footer's field never goes under 120px: Quick Chat folds to
its icon first (polish pass 2026-11-22). A log the player makes narrower than
that has a button in the field's place, which opens the composer (doc 69 §3 [F],
owner 2026-12-31).
The input remains native so the platform keyboard can open.

**Announcements.** The labeled, keyboard-focusable transcript uses
`role="log" aria-live="off"`: combat does not queue a stream of speech.
A separate polite status region announces only the latest incoming peer chat.
Players can scroll back without new arrivals pulling them away from history.

**Scroll pinning.** The log follows the newest line unless the player has
deliberately scrolled up, and "at the bottom" is judged with one line's worth
of slack (`LOG_STICK_EPSILON_PX`), not one pixel. The one-pixel test is what
broke it: `scrollTop` is fractional under a fractional device pixel ratio
while `scrollHeight`/`clientHeight` are rounded integers, so a box scrolled
fully to its end could report a gap bigger than the tolerance that was
supposed to turn following back on — and once it latched off, every new line
arrived off screen. The log also sets `overflow-anchor: none`, because scroll
anchoring pins the viewport near the top when content is appended below it.

---

**Over a full view (2026-12-26).** A full view counts as an open dialog, so
the chat stands down under one, unless the view gives it a place
(`HudDockView`, hud-dock.service.ts). Whiscash Pond does, and doc 44 §1.6
says where it stands there. `covered()` in the widget is the one answer to
"does something over the chat hold the keys".

## §5 Input capture

Phaser polls key state, so the shared `ChatService.inputCaptured()` gate
covers the whole open panel and focus anywhere within the transcript, plus
the existing short release grace. The dungeon and shared district input gates
include it. Keydowns inside the bar stop before scene/global menu handlers;
keyup still reaches Phaser to release keys held before focus moved.

- **T toggles** chat: it opens the bar and focuses the native input, and it
  shuts it again. Clicking the pill opens it. **Y** and **/** are aliases of
  the same toggle. Text fields, contenteditable regions, modified shortcuts,
  composition, repeated keys and modal dialogs are excluded — so a T typed
  into the composer is text, never the shortcut.
  The key and its on-screen label come from **one constant**
  (`CHAT_TOGGLE_KEYS` / `CHAT_KEY_LABEL` in the widget). Until 2026-09-20 they
  did not: the binding was T and `aria-keyshortcuts` said T, while every hint
  was built from `choose('Y', 'SELECT')` and taught Y. The owner hit exactly
  that ("I thought it was T but it says Y"). The hint string is
  `story.chat.hintToggle`; `story.chat.hint` (open-only) survives for the
  Play Together dialog, which still names Y and should be moved onto the
  constant the next time that file is open.
- **Enter** sends only when the input owns it. IME confirmation does not send.
  A successful send (Enter or the Send button) clears the draft and keeps the
  composer open with focus in the field, so the next line is typed at once
  (owner 2026-12-17, #6941; it replaces the 2026-09-21 rule that a send
  closed the composer). A press on Send puts focus back in the field. Escape,
  the corner arrow, a click or Tab outside, and pad B or SELECT still rest it.
- **Escape** closes the composer and returns focus to the game canvas, so
  Space/Enter act on gameplay rather than reopening the pill. The release
  grace prevents the closing key from triggering an underlying game action.
- **Gamepad:** SELECT toggles chat with the on-screen character picker. It
  reuses chat's existing binding, leaving RB (Quick Chat), LB (emotes), START
  (menus), triggers (moves) and gameplay face buttons intact. Stick deflections
  or d-pad presses navigate the Angular Aria grid; A selects a character or
  an editing key, B closes. Backspace, space, shift, symbols and send are
  selectable keys. D-pad holds repeat through `LibGamepadService`; SELECT
  repeats are ignored until release. The picker offers Latin letters, digits,
  punctuation and accented characters; native input still supports IME text.
  Touch can open it with the labeled keyboard button beside the input;
  the input is read-only while picking to avoid summoning a native keyboard.
  Drafts survive switching input methods, Quick Chat and closing/reopening.
  Successful sends clear the draft; throttled/rejected sends preserve it.
  `LibGameMenuComponent` still provides Quick Chat's keyboard and pad navigation.
- **Dialogs win:** opening and deferred focus both check `hasOpenDialogs()`.
  When Team Talk is disabled in settings, opening focuses the named panel
  instead; Quick Chat remains available.

---

## §6 Quick Chat

**Vocabulary.** `story.quickchat.<group>.<id>` in `public/i18n/{en,es,ja}.json`
(English values in all three at launch, doc 13 §14). The `id` suffix is what
travels on the wire. Starter set of 60:

| Group | ids (en value) |
|---|---|
| `nav` | `follow` Follow me · `wait` Wait here · `stairs` Stairs here! · `this-way` This way · `go-back` Let's go back · `split` Let's split up · `regroup` Regroup · `almost` Almost there |
| `combat` | `help` Help! · `attack` Attack! · `run` Run! · `heal` I need healing · `low-pp` Low on PP · `boss` Boss ahead · `trap` Trap! · `careful` Careful · `got-it` I've got this · `revive` Revive me? |
| `items` | `take` You take it · `mine` Mine? · `drop` Dropping this · `throw` Throwing! · `need-orb` Need an orb · `share` Share? · `full` Bag's full |
| `social` | `hi` Hi! · `bye` Bye! · `thanks` Thanks! · `sorry` Sorry! · `gg` Good game · `nice` Nice! · `lol` Ha! · `ok` OK · `no` No · `yes` Yes · `brb` One moment · `ready` Ready! · `not-ready` Not yet · `wow` Wow! · `oops` Oops · `cheer` You can do it! |
| `pond` | `bite` I've got a bite! · `catch` Nice catch! · `big-one` It's a big one · `got-away` It got away… |
| `dojo` | `spar` Spar? · `rematch` Rematch! · `well-fought` Well fought · `yield` I yield |
| `yard` | `game` Play a game? · `your-move` Your move · `check` Check! · `draw` Draw? |
| `plot` | `visit` Come see my place · `nice-place` Nice place! · `where` Where'd you get that? · `trade` Want to trade? |

**Context-sensitive top row.** The menu's first three entries depend on the
scene: dungeon → `stairs`, `wait`, `follow`; hub → `hi`, `ready`, `visit`;
pond/dojo/yard/plot scenes → their group's first three. Everything else is
grouped below.

**UI.** Shipped as `features/multiplayer/ui/chat/chat-widget.component.ts`
over `features/multiplayer/config/quick-chat.config.ts` — there is no
`quick-chat-menu.component.ts`. It wraps `LibGameMenuComponent` the way
`menu-overlay.component.ts` does (retro cursor, `--lib-game-menu-*` tokens):
d-pad/arrows + A/Enter, **number keys 1–9** select the top rows on desktop,
touch taps. It opens *inside* the expanded widget (no CDK dialog, so it never
trips `hasOpenDialogs` and never stops a teammate's turn from being watched).

**Collection.** The Charter (§8) unlocks `nav`, `combat`, `items` and the
first ten `social` phrases. The rest are collected:

- `rank.config.ts` gains a data-only column `unlocksPhrases?: string[]` on
  `RankTier` (doc 04: "tuning must be data-only") — Bronze adds the rest of
  `social`, Silver adds `cheer`/`wow`/`oops`.
- Feature unlocks add their group: the pond adds `pond`, and so on (doc 19
  §3, `TownFeatureDef.keyBase` families).
- NPC gifts and prize walls (doc 25–27) add single phrases as rewards — a
  phrase is the cheapest reward in the game and costs one i18n key.

Unlocked ids live in `pmdTownRecords.quickChatUnlocked: string[]` (doc 19
§8). A phrase received from a peer that the reader has not unlocked still
renders — collection gates *sending*, never reading.

---

## §7 Team Talk

**On in a party.** Team Talk is available the moment a player is in a party
room and holds the Charter badge; the first time the free-text input is
focused a one-line keyed notice says, in plain words, that text goes to the
current party only and is not saved (`story.chat.notice.*`). A per-profile
switch `profile.settings.teamTalk` (default `true`; the `settings` map
already exists, `database.service.ts:47`, no schema bump) lives in the
audio-settings dialog under a new "Chat" heading — reachable by Esc in every
scene, so it is never more than one key away. Off: the input row is replaced
by the Quick Chat button; incoming Team Talk from others still renders.

**Talking to yourself (owner decision, 2026-09-15 — this supersedes "party
room only" for the LOCAL half of §2).** The owner's playtest: *"you should be
able to create chat bubbles even if you are alone and not in a party. Team
Talk can just include talking to yourself. Makes the world feel more lively
when playing alone."* So:

- The input exists solo. Sending puts the bubble over your own Pokémon and
  the line in the session log, exactly as a party send does.
- **Nothing goes on the wire.** No party → no Trystero room → no peers → no
  `session.sendChat` call at all (`chat.service.ts` guards both send paths on
  `session.isActive()` for the transport line only). The party code remains
  the consent boundary for everything that leaves the machine, which is what
  §1's argument for admitting free text actually rested on; a line nobody
  else can receive does not touch it.
- Quick Chat is solo on the same terms.
- The copy changes with it. A4/#256's solo one-liner "Team Talk needs a
  party" becomes **"You are talking to yourself — start a party to be
  heard."** (`story.chat.solo`, with `story.chat.soloHint` adding how anyone
  else gets in, `story.chat.teamtalk.placeholderSolo` on the field and
  `story.chat.emptySolo` on the empty log). The keys it replaces —
  `needsParty`, `noParty`, `noPartyHint` — are gone. The way out, Play
  Together, was in the chat's help until 2026-12-26 (§4) and is in the
  square and the Set Out window.
- Everything else still holds solo: the per-profile Team Talk switch, the
  `chatRateLimitMs` throttle, the `chatMaxChars` cap and the filter pass.

**No filter, for now (owner decision 2026-09-09).** The party code is the
consent boundary: nothing typed leaves the room, nothing is stored, and mute
plus leaving the room are the remedies. *(Since built: `chat-filter.ts` runs
on send and receive, and is pmd-contracts' `filterChatText`, the one list
the Zosma relay also runs. In Zosma, "nothing is stored" has one exception:
the hash of a REPORTED line goes into the relay's log, never the line, doc
50 §11.)* If a wordlist is ever wanted, the
shape is a `shared/lib/chat-filter/chat-filter.ts` module (per-locale lists as data,
normalized matching, replacement with `▯` glyphs, applied on send and on
receive so a modified client cannot bypass it for others). It is a content
file and a two-call insertion; nothing else in this document changes.

**Mute.** One tap on a log line's secondary action, or on a peer in the party
sidebar (`party-sidebar.component.ts:50-53` lists peers by `peerId`). Stored
as `pmdTownRecords.mutedPeers: string[]` of `hash(teamName)` — Trystero
`selfId` is per page load, so the team name is the only stable handle, and a
hash keeps the local record from being a list of names. Muted senders'
Team Talk is dropped on receive; their Quick Chat still renders as glyphs
only (the phrase text is suppressed), so a muted teammate can still say
"Stairs here". The muted peer sees nothing different — telling them is an
escalation with no upside.

**No report flow** in a party, stated in the opt-in dialog: there is nobody
to report to, the room is people you invited, and leaving it is always one
dialog away. In Zosma a typed line has a Report beside it (doc 50 §10.4), and
Settings → Chat says what a report records.

**Team names** are the only free text that reaches the server today, and
they are left as they are (owner decision, no filtering yet).

---

## §8 Story integration

Chat is the first thing the Charter beat gives (doc 19 §3.1 row 0/1): the
Lampkeeper badge. Before `square.charter` the widget exists but holds only
the message log — no input, no Quick Chat, and a one-line explanation from
the closed-state pattern. After it, both open, and the scene that grants it
says why:

| key | speaker | en |
|---|---|---|
| `story.square.charter.badge.1` | Ampharos | "…The badge. Right. It does one thing. Lampkeepers talk to each other. That's the whole trick." |
| `story.square.charter.badge.2` | Ampharos | "Persian says it's a 'communication asset'. It's a badge, Persian. You pin it on." |
| `story.square.charter.badge.3` | Partner | "Can I have one?" *(species variants via `.species_<slug>`)* |
| `story.chat.locked.1` | — | "The badge would let you talk to your team. You don't have one yet." |
| `story.chat.nopartner.1` | — | "Nobody's on the badge right now." |
| `story.chatter.pelipper-badge.1` | Pelipper | "A badge is not a *stamp*. People keep assuming." |
| `story.chatter.pelipper-badge.2` | Chansey | "Is there a form for a badge?" |
| `story.chatter.pelipper-badge.3` | Pelipper | "…There is now." |
| `story.chatter.munchlax-badge.1` | Munchlax | "If you say 'rematch' on the badge, I can hear it. I can *always* hear it." |

Chatter entries follow doc 20 §5's `ChatterDef` shape (`requires.beats:
['square.charter']`) and are content in `hub-chatter.ts`, not code.

---

## §9 Accessibility (WCAG 2.2 AA)

- **The log is the accessible channel.** Bubbles are canvas decoration and
  carry `aria-hidden` by nature; every bubble has a log line, so nothing is
  conveyed by the bubble alone (1.1.1, 1.3.1). Emotes are the exception
  since 2026-12-03: they write no line, and the scene that performs one
  announces it instead (§11.5).
- Live region politeness: `polite`, one line per message; quick-chat lines
  read as their phrase text, not the glyph (4.1.3).
- **No time limit on reading**: bubbles expire, the log does not (2.2.1).
- Focus order: pill → log → input → quick-chat button; Esc returns focus to
  the pill; focus never leaves an open CDK dialog (2.4.3, 2.1.2).
- Touch targets ≥ 44×44 CSS px for the pill, tab, send and mute (2.5.8).
- Contrast from `--hud-panel-bg` / `--hud-panel-border` (`styles.scss:43-44`)
  and `--pmd-gold` for focus rings; bubble fill/stroke pairs checked at 4.5:1
  (1.4.3).
- Reduced motion honored for pop/fade (§3) and for the widget's expand
  animation, via `--ui-motion-shift` (2.3.3).
- Keyboard, gamepad and touch each complete the whole loop: open, pick a
  phrase, send, mute, close (2.1.1 + repo rule).
- Text scales through `--ui-scale` and the platform zoom; the panel reflows
  rather than clipping at 200% (1.4.4, 1.4.10).
- Unread count is text, not a red dot alone (1.4.1).

---

## §10 Tests

**Unit (vitest, `pnpm run test`):**

- `chat-protocol.spec.ts` (the proposal called it `chat-payload.spec.ts`) —
  accepts valid `q`/`t`, drops oversize `t`, unknown
  `p`, bad `k`; flood floor drops the second of two 100 ms-apart messages.
- `chat.service.spec.ts` — send throttle (1000 ms), `(ts, peerId)` ordering,
  reorder window appends rather than inserts, log cap 200, mute drops `t`
  and glyph-only renders `q`.
- ~~`chat-sim.spec.ts`~~ — never created under that name; the two-peer
  exchange is covered by `features/multiplayer/services/party-chat-roundtrip.spec.ts`
  plus `chat-log.spec.ts` / `chat-transcript.spec.ts`. Two in-memory peers
  exchanging via a fake action,
  modeled on `floor-sim.spec.ts:28-40`'s seeded-state helpers: both logs
  converge to the same order under clock skew of ±3 s.
- `speech-bubble.spec.ts` — stub scene with synchronous tweens/timers, as
  `graypatch-room.spec.ts:4-5` does: lifetime formula, replace-then-queue,
  reduced-motion path creates no tween, destroy on shutdown leaves no
  children.
- `emote-registry.spec.ts` (§11) — ids unique and `<kind>.<slug>`-shaped;
  every `anim` chain's LAST entry is in `UNIVERSAL_ANIMATIONS` and every
  name in it is a real AnimData name; every `portrait` row names one of the
  sixteen near-universal emotions; every PMD `emoji` row names one of the
  nine probed `Emote_*` sheets AND carries a glyph; the starter set is
  exactly six and fits the eight slots; every source resolves (a `dojo` row
  names a real belt, a `fishing` row round-trips its prize id, a `ledger`
  row a real flower species).
- `emote-slots.spec.ts` (§11) — the pure slot model: an unowned id is
  refused, a duplicate assignment MOVES rather than clones, the stored
  string round-trips with empty slots keeping their index, a stored id this
  build dropped reads as empty, and `deriveOwnedEmotes` is idempotent and
  ignores an unknown purchase.
- `emote-wheel.component.spec.ts` (§11) — the keyboard loop with no pointer
  at all: arrows/Home/End move `aria-activedescendant` over the eight
  options, Enter plays the focused slot, Esc closes and plays nothing, and
  an empty slot is labeled rather than silent.

**e2e (deploy-time only, never in automated jobs):** a two-context Playwright
probe on the mp-probe recipe (memory: create party in A, join in B, wait
~6 s for WebRTC). New `__pmdTestApi` hooks: `sendChat(kind, value)`,
`chatLog()` (returns `[{peerName, kind, text}]`), `chatBubbles()` (peerId →
text) — registered beside `hubGhosts()` at `test-api.service.ts:344`.
Assert: B's log holds A's line, B shows a bubble over A's ghost, muting A in
B clears both, A's own log is unchanged.

**Emote hooks (§11), registered beside `chatBubbles()`:** `playEmote(idOrSlot)`
(through `EmoteService`, so the probe exercises the ownership check too),
`emoteWheel()` → `{ open, slots, owned }`, `setEmoteSlot(index, id)`,
`refreshEmotes()`. The probe: open the wheel with the pad-button emulation,
pick Happy, assert the bubble; then in the two-context recipe, assert the
peer's log line and bubble. Deploy-time only — an automated job runs the unit
specs and skips the suite.

---

## §11 Emotes: the wheel, the three kinds, and where they come from

_Owner, 2026-09-15: "Adding an emote wheel where you unlock/purchase emotes
would be great too. Could be available pokemon animations, or their portrait
icons appearing as a reaction. emojis and animation emotes." (W7b.)_

An emote is **a chat entry**. That is the whole architectural claim of this
section, and every other decision falls out of it: the log already orders,
de-duplicates, throttles and mutes; the bubble path already anchors to a
speaker and dies on a timer; the transport already carries a closed, keyed
vocabulary that a peer can never mint a new member of. A third `k` on
`ChatPayload` buys all of that for the cost of one character on the wire.

### §11.1 Three kinds, one registry

`shared/config/emotes/emote-registry.ts`, data-only, the `swatch-registry.ts` shape:

| kind | what the player sees | art source |
|---|---|---|
| `anim` | their own Pokémon plays a SpriteCollab animation in place | the species' `AnimData.xml` (already loaded) |
| `portrait` | a 40×40 portrait pops in the bubble frame as a reaction | `portraits/<dex>/<variant>/<Emotion>.png` |
| `emoji` | a glyph in the bubble frame, and — for the nine PMD-native ones — the `Emote_*` particle over the speaker's head | text, plus `particle/Emote_*.png` |

**`anim`, and the degrade rule.** A row names one animation and a **degrade
chain** ending in an animation every sprite has. This is not defensive
padding; it is measured. Sampling 55 species' `sprites/<dex>/manifest.json`
on the live CDN, 2026-09-15:

- **55/55** — `Idle`, `Walk`, `Hop`, `Sleep`, `Hurt`, `Swing`, `Rotate`,
  `Attack`, `Charge`, `Double`.
- **~37–40/55** — `Pose`, `Nod`, `Sit`, `Eat`, `Laying`, `LookUp`,
  `DeepBreath`, `Cringe`, `Trip`, `Faint`, `Pain`, `Head`, `Float`.
- **3–4/55** — `Dance`, `Shake`, `Appeal`, `Twirl`, `Shock`.

So the owner's "Pose, Sleep, Laugh, Cry, Dance, Nod, Shake" is a partly-empty
shelf: there is no `Laugh` and no `Cry` anywhere in the dump, `Dance` exists
for three species in fifty-five, and `Nod` for thirty-eight. A registry that
named them flat would be a wheel that does nothing for most of the roster.
The chain is what makes the shelf honest — **Dance → Twirl → Rotate → Idle**
means a Bellossom really dances and a Geodude really spins, and neither is a
blank sprite. `PMDAnimationDriver` already degrades and self-repairs (the
sprite-load rule in `CLAUDE.md`), so the chain is a *choice of what it
degrades to*, not a new safety net.

`UNIVERSAL_ANIMATIONS` (the 55/55 list) is committed next to the rows and
`emote-registry.spec.ts` holds every chain's last entry to it. That is the
VERIFY line "every anim emote names an animation the sprite set has or a
degrade", made checkable offline.

**`portrait`.** The same sample over `portraits/<dex>/manifest.json` says the
sixteen standard SpriteCollab emotions are near-universal (53–55/55:
`Normal` 55, `Happy`/`Inspired`/`Pain`/`Surprised` 54, the rest 53);
`Special0–3` are 5–11/55 and are not used. Every portrait row degrades to
`Normal`, and a species with no portrait manifest at all falls back to the
row's glyph — `PortraitLoaderService` already returns `null` rather than
throwing for a missing manifest. The bubble goes up once: the portrait if
it lands within `BALANCE.emotePortraitGraceMs` (200 ms; a cached one
lands at once), else the glyph, which then stands for that emote rather
than be swapped for a late face (owner 2026-12-02: the glyph-then-portrait
swap on a first use read as two emotes).

**`emoji`.** Two flavors in one kind, because they are one thing to the
player. A curated set of text glyphs, and the **nine** `Emote_*` particle
sheets the dump actually carries — probed on the live CDN 2026-09-15:
`Emote_Angry`, `Emote_Exclaim`, `Emote_Glowing`, `Emote_Happy`,
`Emote_Notice`, `Emote_Question`, `Emote_Shock`, `Emote_Sweatdrop`,
`Emote_Sweating`. A PMD row carries *both* a sheet key and a glyph: the
sheet plays over the speaker's head where a particle loader exists, and the
glyph is what the log line and the wheel slot read, so the emote is never
mute on a surface that has no particle layer.

The glyph bubble and the particle go up **together**, glyph first. The
sheets are authored centered on the head and reach up to 26 px above it, so
with the bubble sitting on the head (§3) they would overlap; instead
`placeEmoteParticle` (`features/multiplayer/lib/emote/emote-particle-placement.ts`) draws
the particle **above the bubble**, still centered over the speaker, its center
`BALANCE.emoteParticleOverBubblePx` (12, the furthest any sheet draws below
its center) over the bubble's top edge — and **beside** it, level with the
bubble, only when above would put the particle's top off the camera's view
(right side, or left when the right is off screen too). The owner's call,
2026-09-29: "If the particle is appearing while a chat bubble appears, just
put the particle above the bubble or to the side." With no bubble to clear,
the particle plays on the head.

### §11.2 The wheel

`features/multiplayer/ui/emote-wheel/` — a sibling of
`<app-chat-widget>` in `phaser-game.component.html`, screen space, for §4's
reasons (a portrait phone's canvas box is a 390×180 strip and a radial menu
clipped to it is not a radial menu). `dungeon-move-wheel.component.ts` is
the geometry precedent and the reason this is a second component rather than
a fourth mode of the chat widget: the widget is a panel with a log in it, and
the wheel is a hold-and-release gesture over the world.

- **Eight slots**, filled by the player from what they own. Slot assignments
  live in `profile.settings.emoteSlots`.
- **Hold `V`** (free in every scene — the hub owns Enter and Tab, the dungeon
  `Q`, chat `T`, `Y` and `/`), release on a slot to play it. **Hold LB**
  on a pad; d-pad/stick/face buttons pick, as the move wheel's diamond does.
  Touch taps a spoke, and taps the backdrop to cancel.
- **Never over a dialog, with one exception.** Whiscash Pond's full view
  counts as an open dialog, and says when the wheel may open over it
  (`HudDockView.emotes`, doc 108 §4): with `BALANCE.sharedPier` on, no side
  panel up and no fish on the reel. The wheel then claims the pad and holds
  focus, closes without sending when a reel starts, and gives focus back to the
  lake's action button.
- **It is a listbox, not a pointer toy** (the ask is explicit). `role="listbox"`
  with `aria-activedescendant` roving focus over eight `role="option"`
  children, arrows/Home/End move, Enter/Space commit, Esc cancels. The radial
  arrangement is *presentation*; the reading order is slot 1→8 and a screen
  reader gets a list. Every slot has a name (`story.emote.<id>`) whether or
  not it is filled, and an empty slot says it is empty rather than being an
  unlabeled hole.
- **No color-only meaning.** Owned/unowned in the picker is a word plus the
  price, never a dim tint alone; the active slot is a ring *and* the
  `aria-activedescendant`.
- **Reduced motion** (`--ui-motion-shift`, as §3) drops the fan-out tween and
  clamps an `anim` emote's hold to one loop.

Filling the slots is a small panel off the wheel itself — the same
`LibGameMenu` idiom the Quick Chat drill-down uses (§6), so it is one
navigation model and not a second one.

### §11.3 The wire

```ts
k: 'q' | 't' | 'e'     // 'e' = emote; `p` carries the emote id
```

That is the entire transport change. An `'e'` payload is validated exactly
as `'q'` is — the id must be in the registry or the payload is **dropped on
receive** — so a modified client can no more mint an emote than it can mint
a phrase. MP-1 is untouched: an emote is cosmetic, owner-authoritative
(you may only *send* what you own; you always *render* what a peer sends,
the same read/send split §6 draws for phrases), and nothing about it is
persisted or contested. The throttle and flood floor are the chat ones,
unchanged — an emote spammer is a chat spammer.

A muted sender's emote is **dropped entirely**, unlike their Quick Chat.
§7's glyph-only compromise exists so a muted teammate can still say "Stairs
here"; an emote has nothing of that kind to say.

Receiving is the existing `CHAT_BUBBLE` bus event, which gains an optional
`emoteId` (and, since 2026-12-03, `announce`, below). Scenes that have a
bubble layer perform it; a scene with no body for the speaker shows nothing,
which is what it already does for a speaker it is not mirroring.

**An emote is not a chat line** (owner 2026-12-03: "emotes from the emote
wheel don't need to show up in chat if it's the portrait ones or action ones
like napping, sitting, etc."). Every kind shows on the speaker's body: an
`anim` plays on it, a `portrait` pops over it, an `emoji` bubbles its glyph
over it with its particle. So no kind keeps a line, ours or a peer's.
`ChatLog` still builds, checks, mutes and de-duplicates the entry, then hands
it back without logging it; `ChatService.onEmote` only emits the bubble
event, and the scene that performs it announces it (§11.5). Quick Chat is
not an emote and keeps its line.

**An `anim` emote holds the body** (`PMDAnimationDriver.playEmote`). Before
2026-12-03 no `anim` row was ever seen on the player's own body: the town
walker and the dungeon leader call `setIdle` on every frame they stand
still, and that put Idle back the frame after the emote started. The driver
now leaves a held emote alone until `endEmote`, a walk, another play, or a
one-shot's own end, and `EmoteStage` fetches the animation's sheet before
playing it (a walker's narrowed load holds none of them, so the first use
used to play the Idle stand-in). A gesture (a nod, a flinch) holds
`BALANCE.emoteAnimHoldMs` and rests. A row that animates the body
(`EmoteDef.anim.loop`: nap, bounce, spin, sit, stargaze, snack, dance)
plays on repeat with no timer, until the player moves or acts: a walk or
any other play (a swing, a move, a Hurt, the next emote) ends the hold
(owner 2026-12-06, "stay asleep until you move"). Play dead stays a
gesture, since Faint on repeat is a body falling over and over. Under
reduced motion every row holds `emoteAnimReducedMs` and rests. A chain that
reaches only Idle for a species (Azumarill has no Nod, Sit, Laying, LookUp,
Eat or DeepBreath) bubbles the glyph instead, since a body at rest shows
nothing. **Known gap, stated rather than hidden:**
`DistrictScene` has no `ChatBubbleManager` at all (W7a wired the hub and the
dungeon), so emotes on the landing, the guild grounds and the west road are
log-only until that is fixed. It is a W7a-shaped hole, not a W7b one.

### §11.4 Owning them — three existing ladders, no fifth economy

**Ownership is derived and then stored**, which is `ChatService.refreshUnlocks()`'s
proven shape (§6, "Base set + everything the rank ladder has granted so far,
unioned into the stored list"). `EmoteService.refresh()` unions:

| source | read from | why it needs no new plumbing |
|---|---|---|
| starter | the registry | six rows, free, see below |
| Wares purchase | `profile.settings.emotesOwned` | the counter writes it |
| dojo belt | `pmdTownRecords.dojo.belts` | belts already persist; the registry names the belt |
| fishing prize | the fishing record's `prizesOwned` | `FISHING_PRIZES` gains emote rows; `buyPrize` already stores them |
| ledger first | `pmdTownRecords.garden.wild` | a completed species already unlocks its Wild row |

Nothing is *granted* at the award site. Every one of those is a fact already
on disk, so the union is idempotent, survives a reload, cannot be missed by a
code path that forgot to call a grant, and — the point — adds no new record
anywhere. **No RxDB version bump:** `profile.settings` is
`Record<string, string | number | boolean>` and already carries
the mute list (`database.service.ts:60`); the two new
keys are `emotesOwned` and `emoteSlots`, both comma-joined strings.

**The starter set** (free, from the first time chat exists): three text
emoji (`emoji.heart`, `emoji.sparkle`, `emoji.note`), the two PMD reactions
the owner named (`emoji.happy`, `emoji.question`), and **your own species'
`Pose`** (`anim.pose`). Six of eight slots filled on day one, two to earn:
the wheel is useful immediately and visibly incomplete, which is the shape a
collection wants.

**The Wares counter** gains an eleventh tab, `Emotes` (`WaresCategory`), and
it is not a daily roll — for the swatch shelf's reasons (`shop.config.ts`'s
`swatchShelf`): the catalog is the same for everyone, what varies is what
you have bought, and a cosmetic you might have to wait a week for is a
cosmetic you stop looking for. An owned row leaves the shelf, as the
Watering Can does. Prices are `BALANCE.emotePrice.*`, three tiers, because
an animation is a bigger thing than a glyph.

An emote is **not a bag item** — it is not in `ITEM_REGISTRY`, does not take
a bag slot and cannot be sold back. That is why the counter's buy path forks
for it: `EmoteService.grantPurchase()` instead of `addToBag`, after the same
`spendMoney`. The Emotes tab has no Sell side, and says so.

### §11.5 Accessibility (WCAG 2.2 AA), on top of §9

- The **live region is the accessible channel** for an emote (since
  2026-12-03, when emotes left the log, §11.3): the scene that performs it
  announces `{teamName}: {emote name}` politely through the CDK
  `LiveAnnouncer` (`chatLineSpeech`, the words the log line used to say), so
  an `anim` emote nobody can see as a sprite is still read out (1.1.1,
  4.1.3). That is the player's own emotes and those of anyone standing in
  the same room; a peer elsewhere is no more heard than seen.
- The wheel is operable by keyboard, pad and touch alone, and each completes
  the whole loop: open, move, play, cancel (2.1.1). No drag-only gesture and
  no timing requirement — the hold is a convenience, and a
  press-then-arrow-then-Enter path always exists (2.5.1, 2.5.7).
- `anim` emotes do not move the player and cannot be triggered by a peer:
  nothing a remote client sends animates *your* body (2.2.2 and MP-1 at once).
- Slot targets are ≥ 44×44 CSS px on touch (2.5.8), names are text (1.4.1),
  and the picker's owned/unowned state is a word (1.4.1).

---

## Definition of done

- [x] `chat` action + `ChatPayload` + `onChat`, cleared in `leaveParty()` — shipped (`features/multiplayer/lib/chat/chat-protocol.ts`, `parseChatPayload`)
- [x] `ChatService` (log, throttle, flood floor, ordering, mute) — shipped (`features/multiplayer/services/chat.service.ts`, `chat-log.ts`, `chat-filter.ts`)
- [x] `SpeechBubble` factory; hub and dungeon scenes glue bubbles on `postupdate` and destroy on shutdown — shipped (`shared/lib/canvas-text/speech-bubble.ts`, `chat-bubbles.ts`; the ambient-NPC layer reuses it on a second `ChatBubbleManager`)
- [x] Corner widget mounted in `phaser-game.component.html`; desktop pill/panel; portrait deck tab; landscape panel — shipped as `features/multiplayer/ui/chat/chat-widget.component.ts` (+ #201: a resting transparent state, Enter to compose, a parkable panel)
- [x] Dungeon/district `isUiCaptured` gates include `chat.inputCaptured()`; `T` / `Y` / `/` open; Esc returns to gameplay — shipped: `dungeon.scene.ts:2419`, `district.scene.ts:787`, `guild-grounds.scene.ts:176` (plus `landing.scene.ts:105`, `hub-world.scene.ts:331`); `CHAT_TOGGLE_KEYS = ['t', 'y', '/']` (`chat-widget.component.ts:92`, a toggle, handled at `:1580`); Esc in the field or the open panel calls `closePanel()`, which hands focus back to the canvas (`chat-widget.component.ts:1561,1704,1720`)
- [ ] Gamepad action set with overlay-prefixed ids; touch button; native `<input>`
- [x] Quick Chat: 60 keys × 3 locales, context top row, collection via `rank.config.ts` + `pmdTownRecords.quickChatUnlocked` — shipped (`features/multiplayer/config/quick-chat.config.ts`)
- [x] Team Talk on in a party + settings switch; first-focus notice; mute by team-name hash — shipped: `teamTalk` defaults on (`chat.service.ts:39,155`; it works solo too, see §7), the switch is `settings-dialog.component.ts:148` (`setTeamTalkOn`), the send path `chat-widget.component.ts:1750` → `chat.service.ts:293` `sendTeamTalk`; mutes are `hashTeamName` sets in `profile.settings.chatMutedNameHashes` (`chat.service.ts:40,456`) rather than §7's `pmdTownRecords.mutedPeers`. The notice shipped as a standing line, not a first-focus one-shot: `story.chat.sessionNotice` under the panel's Help disclosure (`chat-widget.component.ts:350`), and no `story.chat.notice.*` keys exist
- [ ] Charter gating + the §8 keys; `validate:story-keys` green
- [ ] §9 checklist verified on keyboard, pad and touch
- [ ] Specs in §10; lint/tsc/test green

### …and for W7b (§11) — landed 2026-09-15

- [x] `emote-registry.ts`: three kinds, degrade chains, sources, `UNIVERSAL_ANIMATIONS`
- [x] `k: 'e'` on the wire, validated on receive against the registry; `CHAT_BUBBLE` carries `emoteId`
- [x] `EmoteService`: derived-then-stored ownership, eight slots in `profile.settings.emoteSlots`
- [x] The wheel: hold `V` / LB, listbox semantics with roving focus, touch spokes, arranging panel
- [x] Hub and dungeon perform all three kinds; districts log-only (stated gap, §11.3)
- [x] Wares `Emotes` shelf, `FISHING_PRIZES` emote rows, belt and ledger derivations
- [x] `story.emote.*` in en/es/ja; `validate:story-keys` green — and the family is
      GUARDED there, since `emoteNameKey()` builds its keys at runtime and the
      string scanner sees no literal for any of them
- [x] §11.5 checklist covered by `emote-wheel.component.spec.ts` (keyboard and
      pad with no pointer at all) and `emote-wheel.spec.ts` (7 green in a real
      browser)

**Not done, and named rather than hidden:**

- The two-client half of §10's emote probe — it needs the mp-probe recipe and
  a second browser context, which is a deploy-time run, not an automated job. The
  transport side of it is covered by `chat-protocol`'s receive validation and
  `chat-log`'s mute/drop rules, both unit-tested.
- Emotes on `DistrictScene` (the landing, the guild grounds, the west road)
  are log-only, because that scene has no `ChatBubbleManager` at all. That is
  a W7a-shaped hole and fixing it is a W7a-shaped change.
- Reduced motion shortens an `anim` emote's hold (`BALANCE.emoteAnimReducedMs`)
  but the wheel's fan-out is a CSS-free layout today, so there is no open
  tween for it to drop.

---

## Ticket decomposition

### T1 — Chat (one software-engineer ticket, size M)

**Lands:** everything in the Definition of done. Ships behind `FeatureGateService.isRemembered('chat')` when T0 has
landed, else behind a `BALANCE.chatEnabled` flag defaulting to `true` in dev
and gated on the Charter once T0 merges (say so in the PR).

> **As shipped (2026-09-28):** T0 landed first and the interim flag has
> been deleted. `ChatService.chatEnabled` is the Charter's `chat` row
> (`FeatureGateService.remembered().chat` — guild induction, or Bronze rank),
> so a fresh save has no chat until the induction; every surface, the send
> guards and `EmoteService.enabled` follow it. Quick Chat unlocks are read
> from and written to `pmdTownRecords.quickChatUnlocked`, with the old
> `profile.settings.quickChatUnlocked` string still read (never written) so a
> save from before the move keeps its phrases.
>
> **As changed (2026-12-04):** the dungeon log no longer waits for chat. The
> log is this widget, so the gate above left every solo player without a
> combat log on the tutorial floor and in Tiny Woods (the induction comes
> after both), and a player who never walked into the guild without one in
> every dungeon (player reports, 2026-12-03 and 2026-12-04). On a floor the
> widget is now always up (still hidden for a dungeon cutscene). While chat
> is locked it is log-only (`ChatWidgetComponent.logOnly`): combat and event
> lines only, with no footer (field, Quick Chat, keyboard, send), no help, no
> T, Enter or SELECT into a composer, and no chat lines. Town and the
> districts keep the Charter gate, so the induction still gives chat. A
> party opens chat as before, so a party floor is never log-only.
>
> **As changed (2026-12-22):** alone on a floor, played by touch, the panel is
> log-only too, with chat unlocked (player report: "Delete chat option in
> single player, too often misclick"). Where the footer stood there is one
> button, "Open the log", which folds and unfolds the log as the corner arrow
> does. The composer is one step away: the dungeon Menu lists a Chat row under
> Team (`FLOOR_CHAT`), which opens the whole widget until it is closed. Lines
> from friends and the town still land in the log, and the row carries the
> unread count. A key or a pad button on the same device brings the footer
> back (`InputDeviceService`), and mouse, keyboard and pad players and party
> runs are unchanged (`ChatWidgetComponent.soloLog`).

**Touches (narrow, so it serializes only where it must):**
`src/app/features/multiplayer/services/party-session.service.ts`,
`src/app/features/multiplayer/services/**`,
`src/app/features/multiplayer/ui/chat/**`,
`src/app/features/multiplayer/lib/chat/**`,
`src/app/shared/lib/canvas-text/speech-bubble.ts`,
`src/app/shell/phaser-game/phaser-game.component.html`,
`src/app/features/town/scenes/hub-world/hub-world.scene.ts`,
`src/app/features/dungeon/scenes/dungeon.scene.ts`,
`src/app/shared/config/balance.config.ts`,
`src/app/shared/config/rank.config.ts`,
`apps/pmd-online/public/i18n/**`.

**Acceptance criteria:**

- Two peers in one party see each other's Quick Chat as bubbles and log
  lines; Team Talk only after opt-in; mute hides a peer's text on the muting
  client only.
- Typing in the input never moves the player in hub or dungeon; Esc closes
  the input without opening audio settings.
- Portrait phone: the widget is a deck tab and the canvas is never covered.
- All §10 unit specs present and green; `combat-replay.golden.spec.ts`
  untouched and green.
- Every new string is a `story.*` key in en/es/ja; `pnpm run
  validate:story-keys` green.
- `pnpm exec eslint .`, `pnpm exec tsc --noEmit -p tsconfig.app.json`,
  `pnpm run test` green. Skip Playwright (automated job).
- Report `git status --porcelain` in the handoff.

### T2 — The emote wheel (W7b, size M)

**Lands:** the §11 half of the Definition of done. Depends on T1 (W7a):
the emote rides the bubble/event path T1 built and adds one character to
its wire format.

**Touches:**
`src/app/shared/config/emotes/emote-registry.ts` (new),
`src/app/features/multiplayer/lib/emote/**` (new),
`src/app/features/multiplayer/ui/emote-wheel/**` (new),
`src/app/features/multiplayer/services/**` (new),
`src/app/features/multiplayer/lib/chat/{chat-protocol,chat-log}.ts`,
`src/app/features/multiplayer/services/chat.service.ts`,
`src/app/shared/events/event-types.ts`,
`src/app/core/scenes/{hub-world,dungeon}/*.scene.ts`,
`src/app/shared/config/{balance,shop,fishing}.config.ts`,
`src/app/features/town/ui/dialog/kecleon-shop-dialog/**`,
`apps/pmd-online/public/i18n/**`.

**Acceptance criteria:**

- The wheel opens and plays an emote with the keyboard alone, the pad alone
  and touch alone; every slot is named; Esc/B cancels without sending.
- A peer's emote renders on their ghost, and a peer can never cause an
  animation on YOUR sprite.
- An emote id not in this build's registry is dropped on receive.
- Ownership survives a reload with no new record: belts, prizes and ledger
  firsts re-derive, purchases come back from `profile.settings`.
- All §10 emote specs present and green; `combat-replay.golden.spec.ts`
  untouched and green; `validate:story-keys` green.

### T1-api — deferred

A server-side team-name check on `PUT /pmd/save` was drafted here and is
**not filed**: the owner decided on 2026-09-09 that party scoping is the
safeguard and no filtering is needed yet. If it is ever wanted it is an
S-sized api-time ticket with the wordlist published from `libs/pmd-shared/pmd-contracts`.

## Open items

- none (owner's call 2026-09-09: party scoping is the safeguard, no filter
  yet) T1-api, the server-side team-name check on `PUT /pmd/save`: drafted
  here and not filed (§1, T1-api).
- none (owned by doc 84) Direct messages to friends, planned beside the
  Team and Town channels (§1, Channels).
- none (bookkeeping, no build work found) The Definition of done's
  unticked rows (pad set, touch button and native input; Charter gating;
  the §9 checklist; the §10 specs). The Charter gate shipped (T1, "As
  shipped"), and the W7b "Not done" list is stale: `DistrictScene` now
  carries chat bubbles and emotes, and two-browser e2e specs
  (`zosma-party`, `boss-scene-party`) draw a remote player's bubble.
