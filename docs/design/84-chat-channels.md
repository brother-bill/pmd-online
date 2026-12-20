# 84. Chat channels: Team, Town, and later Friends

<!-- doc-followups-baseline: 2 -->

_Provenance: **a plan written by an automated job** (fleet job 7985,
2026-12-04), from player feedback on Discord ("let me DM friends in chat",
"or at least let me message my party specifically") and the owner's
direction the same day: "a great idea, but be careful (moderation, abuse,
scope)", with a channel toggle in the chat widget (Team / Lobby / Friends or
DM). The only owner decision in it is that direction. The plan's own choices
are marked **Behavior (decided)**, and the calls left to the owner are in §8.
Step 1 (§3) is built in the same pull request, and **its merge waits for the
owner's sign-off** (owner, 2026-12-04: the Discord discussion is still
open)._

## §0 In one screen

- **What players asked for already half-exists.** In a party, Team Talk
  reaches only the party. But in Zosma, a player holding a party AND a world
  says every typed line to both rooms: since the owner opened world free
  text on 2026-10-21 (doc 50 §10.4 B), a line meant for the party reaches
  every stranger standing in the same town room too. "Let me message my
  party specifically" is exactly that gap.
- **Step 1 (built): a Team / Town toggle.** It shows only while the player
  holds both rooms. Town is today's behavior (the world room and the party).
  Team sends the line on the P2P party room only. It adds no server, no new
  audience and no new moderation surface: it can only make a line reach
  fewer people. Every chat line now says its channel, as a word on screen
  and in its spoken name.
- **Step 2 (planned, not built): Friends.** A direct message to a mutual
  friend, carried by the Zosma relay (`apps/pmd-world`), the one server
  already allowed in the live loop. It reuses the relay's word filter, rate
  limits, Report and ban list, and needs a block list and a per-player
  setting. Its open questions are in §8.
- **Not planned: a lobby wider than the room.** Town stays scoped to the
  world room you stand in (50 players at most). A world-wide or global chat
  is the moderation surface doc 23 §1 refused, and nothing here reopens it.

## §1 What exists today, and where each message travels

Three transports carry chat. Nothing else does.

| Transport | What it is | Server in the loop? |
|---|---|---|
| **Party room** | A Trystero WebRTC mesh, joined by a 6-character code or an invite; `PartySessionService`'s `chat` action | None. Nostr relays only for signaling, TURN for a relay path; neither reads a message |
| **World room** | Zosma, `apps/pmd-world`, one WebSocket per signed-in player; a room is a presence location (square, north, south, club, restaurant) | pmd-world, a relay that fans out and never simulates (doc 50 §3) |
| **Local** | Nothing leaves the machine (solo, doc 23 §7) | None |

What each kind of line is, and who hears it, in each state a player can be
in. "Party" means the P2P party room, "world" the room of Zosma the player
stands in.

| Kind | Solo | Party only | World only | Party and world (before doc 84) |
|---|---|---|---|---|
| **Quick Chat** (`k: 'q'`, a closed, keyed phrase) | Local | Party | World | World and party |
| **Team Talk** (`k: 't'`, free text, 140 characters) | Local | Party | World (`BALANCE.worldTeamTalk` on; with it off there is no field) | World and party (party only with the flag off) |
| **Emote** (`k: 'e'`, a closed registry id) | Local | Party | World | World and party |

- **The send path.** `ChatService.sendQuickChat` / `sendTeamTalk` /
  `sendEmote` build a `ChatPayload` and call `PartySessionService.sendChat`,
  which puts it on the world room when `worldCarriesChatKind(k)` and on the
  party room when one is held (held for up to 15 s while the mesh forms).
- **The receive path.** Each room tags its lines `via: 'world' | 'party'`.
  `ChatService` parses (`parseChatPayload`), drops free text the world must
  not carry, deduplicates a party-mate heard through both rooms (by `wid`,
  the world id their party presence carries), applies mute and the Team Talk
  switch, and logs the line. The log is session-only: a world change wipes
  it, a party change drops the lines only the party heard (doc 50 §7a.4).
- **In a dungeon** the world room is `away` (no room, doc 50 §7a.5), so a
  line said there reaches the party alone.
- **Names.** A party shows team names (a code was swapped). The world shows
  server-stamped pseudonyms (`Brave Charizard #4821`, doc 50 §9).
- **Moderation today**, per transport:
  - Both: the word filter (`filterChatText` from pmd-contracts) on send and
    on receive; mute by name hash (`profile.settings.chatMutedNameHashes`),
    which in the world also hides the ghost and declines that player's
    invites; the Team Talk switch, which turns off sending AND receiving free
    text; one send throttle (`BALANCE.chatRateLimitMs`, 1 s) for all three
    kinds.
  - World only: the relay filters every `t` line again, caps it at 140
    characters, rate-limits per connection (`chat` 1/s, burst 3), strikes
    abuse (20 strikes a minute end the connection), bans by account
    (`WORLD_BANNED_USER_IDS`), and takes a Report on a typed line, logging the
    two account ids and the line's SHA-256, never the words (audit WORLD-03).
  - Party only: nothing beyond the client. There is nobody to report to; the
    code is the consent, and mute or leaving is the remedy (doc 23 §1, §7).
- **Friends** are api-time's (`GET /api/pmd/friends`, `FriendsService`): a
  list of mutual friends by account, with requests by account id or by a
  world card token (doc 50 §8). No chat touches them today, and the client
  does not know whether a friend is online.

## §2 The channels, and where each goes

The owner's rule holds throughout: no backend in the live session loop except
pmd-world.

| Channel | Who hears a line | Transport | Server in the loop | Status |
|---|---|---|---|---|
| **Team** | The party | Party room only | None | Built (§3) |
| **Town** (the owner's "Lobby") | Everyone in your Zosma room, and the party | World room and party room, as every line went before | pmd-world | Built: today's behavior, now named |
| **Friends** (direct message) | One mutual friend | World relay, targeted | pmd-world | Planned (§4) |

**Behavior (decided): the "Lobby" is named Town.** The game already calls
the world "the town" in the chat's own notices ("everyone standing here"),
and Lobby reads as a menu screen. The label is one i18n key
(`story.chat.channel.town`) if the owner prefers another word.

## §3 Step 1: Team / Town (built)

### §3.1 What the player sees

- The chat log's head carries a small button beside the fold arrow, **Team**
  or **Town**, only while the player holds a party and a world. With one
  room (solo, a party alone, the world alone) there is nothing to choose and
  no button.
- A press switches the channel. The text field's placeholder follows
  ("Message your party…" on Team, "Say something to everyone here…" on Town),
  and so does the empty log's line.
- **Every line says its channel.** A word before the speaker's name, Team or
  Town, colored (Team green, Town blue) but never by color alone. A line said
  with nobody to hear it (solo) has no tag.

### §3.2 Routing

- **On the wire, one optional key.** `ChatPayload.c = 'p'` marks a line said
  to the party only. It is set only on the Team channel with a world held,
  which is the only case where it changes anything.
  `PartySessionService.sendChat` never puts a `c: 'p'` line on the world
  room, so the relay never sees the key at all: no relay change, no contract
  change.
- **A receiver drops a `c: 'p'` line that arrives through the world.** An
  honest client cannot send one there, so it comes from a modified client.
- **A line's channel** is fixed when it lands:
  - A line the world room carried: Town.
  - A party line marked `c: 'p'`: Team.
  - A party line without the mark: Town if its sender's party presence
    carries a `wid` (they hold a world, so their room heard it, even when
    they stand in another room), otherwise Team.
  - Our own line: Town if the world heard it, Team if only the party did,
    no channel if nobody did.

  This is also how a peer on a build before doc 84 reads: its lines went to
  the world whenever it held one, which its `wid` says.
- **Known limit: a world held with no town room.** Away in a dungeon or at
  home a player still holds the world, but stands in none of its rooms
  (doc 50 §7a.5), so a Town line there reaches only the party. The toggle
  still shows and such a line is still tagged Town, as the log's existing
  world-line rule already treats it. The fix is a follow-up: expose the
  session's private `inTownRoom()` as a signal and read it in place of
  `inWorld()` for the choice and the tag.
- **A party change takes the Team lines** with the party. They are party
  lines, so doc 23's rule (nothing said to one party reaches the next)
  applies to them as it does to Team Talk with world talk off.

**Behavior (decided):**

- **Town is the default, and the choice lasts the session.** Nothing changes
  for a player who never touches the button. The choice is not saved: a
  channel that silently survived a reload would be a line said to the wrong
  room. `resetSession` (the e2e reset) puts it back on Town.
- **Emotes ignore the channel.** An emote is performed on the body that
  everyone in the room can see, so it is not a line said to anyone. It still
  goes to both rooms.
- **Quick Chat follows the channel** like Team Talk. "Stairs here" said to
  the party should not reach strangers either.
- **The toggle sits in the log's head, not in the footer.** The footer has
  no width left: its field keeps a 120 px floor that Quick Chat already folds
  to an icon to protect (polish pass 2026-11-22).

### §3.3 Moderation

None new, and none needed: Team can only shrink a line's audience to people
who swapped a code with the speaker, which is the boundary doc 23 §1 already
accepted for free text. Town keeps every protection it has (§1). A Team line
cannot be reported, as no party line can be: the relay never saw it, so it
has nothing to compare a report against. Mute applies to both channels.

### §3.4 Accessibility (WCAG 2.2 AA)

- The toggle is ngx-ui's `libGameBtn` (a native button): Enter and Space
  press it, the pad focuses it like the other footer and head buttons, and
  the game focus ring draws on it. While the panel rests it is out of the tab
  order (`tabindex="-1"`), as every other control of the resting panel is.
- Its accessible name starts with its visible word (2.5.3 Label in Name),
  then says who hears the next line and what a press does: "Team: only your
  party hears what you say. Switch to Town."
- A switch is announced through the widget's polite live region (4.1.3),
  because the name changes under focus.
- Each line's tag is text, in the row and in its spoken name ("Team chat,
  Team Rascal: on my way"), and the live announcement of a peer's line opens
  with it too. Color repeats the word and never carries it alone (1.4.1).
  The tag colors are `--pmd-ok` and `--pmd-info`, the two accents the log
  already draws text in (an ally's name and a peer's).
- Its hit area keeps the 24 CSS px floor (2.5.8).
- A press keeps focus where it was (as the fold arrow does), so a half-typed
  line survives a switch.

### §3.5 Where it lives

- `features/multiplayer/lib/chat/chat-protocol.ts`: `ChatPayload.c`,
  `ChatChannel`, `CHAT_CHANNEL_KEYS`, and `parseChatPayload` keeping the
  mark.
- `features/multiplayer/services/party-session.service.ts`: `sendChat` keeps
  `c: 'p'` off the world.
- `features/multiplayer/services/chat.service.ts`: `channel`,
  `channelChoice`, `setChannel`, `channelOf`, the outgoing mark and the
  receive rules.
- `features/multiplayer/ui/chat/chat-widget.component.ts`: the toggle, the
  line tag, the placeholder, the empty line and the spoken names.
- i18n: `story.chat.channel.*` and `story.chat.emptyTeamChannel`, in all
  three packs.

## §4 Step 2: Friends (planned, not built)

A direct message to a mutual friend. It is the riskier half: free text from
one account to one other, where no code was swapped in that moment, and it
needs things that do not exist yet. Nothing below is built.

### §4.1 Where it goes: the Zosma relay

Three routes were weighed:

| Route | How | Verdict |
|---|---|---|
| **A. The world relay (recommended)** | A new targeted `dm` action. The client addresses a friend by account id (a `Friend` card already carries `userId`), and the relay, which knows every connection's account (`sub`), delivers it to that account's connection, in any world it holds | Inside the owner's rule (pmd-world is the one live server). Reuses the filter, rate limits, strikes, bans and Report. Needs both players signed in and in Zosma |
| B. A P2P room per friend pair | A Trystero room named from a pair secret api-time hands out | No server reads the line, so no Report and no ban can reach it. It also needs friend presence from api-time to know whom to ring. Weaker moderation for a children's game |
| C. Store and forward in api-time | A mailbox of messages | A server in the live chat loop (against the rule), and stored words: a persistence and review surface (doc 50 §10.4's C). Better shaped as a later "letter" feature in the Post, not as chat |

**Recommended: A.** It keeps one server in the loop, and it is the only
route where every protection the town already has applies on the first day.
Its limit is that both players must be signed in and connected to Zosma.
Guests have no account and so no friends.

### §4.2 What it needs

- **Mutual friends only, checked by the relay.** The relay cannot trust a
  client's word that two accounts are friends. It asks api-time once per
  connection for the account's friend ids (a new service-to-service read,
  signed like the world ticket), and again when a friend change is pushed or
  on the next `hello`. A `dm` to a non-friend is dropped with a strike.
- **A setting: "Friends can message me"**, per account, with "off" refused
  by the relay rather than hidden by the client. Its default is an owner call
  (§8).
- **A block list held by api-time, not a local mute.** A mute is a local
  name hash (§1), and a DM addresses an account, so blocking must be an
  account relation the relay reads: block = unfriend and refuse every `dm`,
  invite and friend request from that account. Mute stays as it is for Team
  and Town.
- **Rate limits.** A `dm` bucket on the relay (proposed 1/s, burst 3, like
  `chat`), sharing the client's one send throttle, plus a cap on distinct
  recipients per minute so an account cannot spray every friend.
- **The filter** on send, on the relay and on receive, as Town has.
- **Report** on a DM line, the same frame and the same hash log as a Town
  line (`WorldReportFrameSchema` gains a `dm` origin), with
  `WORLD_BANNED_USER_IDS` as the remedy.
- **Nothing stored.** A DM lives in the session log like every other line.
  A friend who is not online is shown as unreachable rather than queued.
- **Who is online.** To offer the channel, the client must know which
  friends the relay can reach. The relay answers `friends-online` with the
  connected subset of the caller's own friend ids, never anyone else's.
  Showing friends as online is itself a privacy choice (§8).

### §4.3 The widget with three channels

- The two-state button becomes a three-way choice, Team / Town / Friends,
  plus a friend picker for Friends. ngx-ui has no segmented control or
  radio group primitive, so it is added to `libs/ngx-ui` first (a singularity
  PR with a spec and a story), per the app's accessibility rule; the
  picker can be a `lib-game-menu`.
- A DM line reads "Friends chat, Brave Charizard #4821 to you: …", and the
  log shows it with its own tag. The DM's other party is named by the name
  the friends list shows.

## §5 Not planned

- **A lobby wider than the room** (world-wide or global chat). Fifty players
  in a room is already the largest audience the game has, and a wider one is
  the moderation surface doc 23 §1 refused.
- **History.** No channel stores a line, and Friends is no exception.
- **Team Talk to a party you are not in.** A party is the consent boundary;
  a party's channel is for its members.

## §6 Phases

| Step | What | Needs |
|---|---|---|
| **1** | Team / Town toggle, every line tagged (§3) | Nothing beyond this PR. Built, merge held for the owner |
| 2a | api-time: a block relation, a "Friends can message me" setting, and a friend-id read for the relay | An api-time change, and the owner's answers in §8 |
| 2b | pmd-world: the `dm` and `friends-online` actions, the friend check, the `dm` bucket, Report with a `dm` origin | 2a |
| 2c | ngx-ui: a segmented control (radio group) primitive | Nothing |
| 2d | pmd-online: the Friends channel, the picker, block in the player card and friends list | 2b, 2c |

## §7 Tests

- `chat-protocol.spec.ts`: the mark survives parsing, and an unknown mark
  leaves a plain line.
- `party-session-world.spec.ts`: a `c: 'p'` line never reaches the world
  frames, and the party still gets it.
- `chat.service.spec.ts` ("Team and Town channels"): the choice exists only
  with two rooms; Team marks Quick Chat and Team Talk but never an emote;
  each line's channel by where it went, including a peer on an older build
  and a party copy settled by the world's; a party-only line through the
  world is not heard; a party change takes the Team lines; the reset.
- `chat-widget.component.spec.ts`: no toggle with one room; the toggle's
  tab stop, name, announcement, placeholder and empty line; a Team line sent
  from the field carries the mark; a line's tag in the row and its name.
- No e2e: the routing is the engine's, and the browser adds nothing a unit
  spec does not see (the app's rule, "a browser test has to need a browser").

## §8 Questions for the owner

1. **Merge step 1?** Recommended: yes. It only narrows who hears a line,
   and town chat is unchanged unless a player picks Team.
2. **Name: Town, Lobby or Zosma?** Recommended: Town (§2).
3. **Friends: build it, and over the relay (§4.1 A)?** Recommended: yes,
   after step 1 has been in players' hands for a while. The alternative is to
   stop at step 1.
4. **"Friends can message me": on or off by default?** Recommended: on, for
   mutual friends only, since a friendship is already two players' consent;
   off is the safer choice for younger players.
5. **May friends see that you are online?** Recommended: yes, mutual
   friends only, with the same setting turning it off.

## §9 Open items

- none (proposed as a fleet ticket by job 10667) the known limit of step 1
  (§3.2): a player who holds a world but stands in none of its rooms (a
  dungeon, home) still sees the Team / Town toggle, and a Town line there
  reaches only the party while it is tagged Town. Expose the session's
  `inTownRoom()` as a signal and read it in place of `inWorld()` for the
  choice and the tag.
- none (waits for the owner's answers to §8 questions 3 to 5; not approved)
  step 2, Friends (§4, §6 rows 2a to 2d): the api-time block relation,
  setting and friend-id read, the relay's `dm` and `friends-online`
  actions, an ngx-ui segmented control, and the Friends channel in the game.
