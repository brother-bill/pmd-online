# 84. Chat channels: Team, Town, and Friends

_Provenance: **a plan written by an automated job** (fleet job 7985,
2026-12-04), from player feedback on Discord ("let me DM friends in chat",
"or at least let me message my party specifically") and the owner's
direction the same day: "a great idea, but be careful (moderation, abuse,
scope)", with a channel toggle in the chat widget (Team / Lobby / Friends or
DM). The plan's own choices are marked **Behavior (decided)**, and the calls
left to the owner are in §8. Step 1 (§3) was built in the same pull request
(#2275) and merged. **Step 2, Friends, is decided** (owner, 2026-12-19, on
#7144, "option B", §8 questions 3 to 5): Friends DMs between mutual friends,
live through the relay with no server history, plus a local history on the
player's own device, off until the player turns it on, and online shown only
to mutual friends. §4 is the design that answer settles, rewritten by fleet
job 10880 on 2026-12-20; its build is split into the tickets in §6._

## §0 In one screen

- **What players asked for already half-exists.** In a party, Team Talk
  reaches only the party. But in Zosma, a player holding a party AND a world
  says every typed line to both rooms: since the owner opened world free
  text on 2026-10-21 (doc 50 §10.4 B), a line meant for the party reaches
  every stranger standing in the same town room too. "Let me message my
  party specifically" is exactly that gap.
- **Step 1 (built): a choice of Team or Town.** It shows only while the player
  holds both rooms. (A toggle at first; since 2026-12-26 one button that
  names the channel in use and opens a menu of them, §3.1.) Town is today's behavior (the world room and the party).
  Team sends the line on the P2P party room only. It adds no server, no new
  audience and no new moderation surface: it can only make a line reach
  fewer people. Every chat line now says its channel, as a word on screen
  and in its spoken name.
- **Step 2 (decided, being built): Friends.** A direct message to a mutual
  friend, carried by the Zosma relay (`apps/pmd-world`), the one server
  already allowed in the live loop. It reuses the relay's word filter, rate
  limits, Report and ban list, and adds a block list, a friends token that
  api-time signs for the relay, and a "Friends can message me" setting that
  is off by default. The relay stores nothing. The player's own device keeps
  a short history of each conversation, and says plainly that it is lost on
  another device or a cleared browser (§4.4). The owner's answers are in §8.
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
| **Friends** (direct message) | One mutual friend | World relay, routed by account across worlds | pmd-world | Decided, being built (§4, §6) |
| **Guild** | Every guildmate in Zosma who has the channel on | World relay, routed by Guild across worlds | pmd-world | Game half built ([doc 102 §4, idea 3](102-guild-fun.md#3-a-guild-channel-and-who-is-around)) |

**Behavior (decided): the "Lobby" is named Town.** The game already calls
the world "the town" in the chat's own notices ("everyone standing here"),
and Lobby reads as a menu screen.

**Two sets of words** (owner, 2026-12-26: the bare words read as places, not
as chats). The button and its menu use a channel's NAME, `CHAT_CHANNEL_NAME_KEYS`:
**Team chat**, **Town chat**, **Friends**, **Guild chat**. A line in the log
keeps its one-word TAG, `CHAT_CHANNEL_KEYS`: Team, Town, Friends, Guild. The
tag stands before every speaker's name, where a second word would cost each
line its room and say nothing new.

## §3 Step 1: Team / Town (built)

### §3.1 What the player sees

- The chat log's head carries ONE button beside the fold arrow, with the name
  of the channel in use. It is there only while there are two channels or
  more: a party and a world, or a world with Friends (§4.3) or the Guild
  channel on. With one (solo, a party alone, the world alone) there is
  nothing to choose and no button.
- The button is the channel's name and nothing else. The fold arrow next to
  it is the head's one chevron: two side by side read as the same control.
- A press opens a short menu over it (under it on a phone held upright, whose
  game is above the panel): a row per channel there is right now, its name
  over the one line that says who hears it, the one in use checked and under
  the cursor.
- A pick switches the channel and shuts the menu. The text field's placeholder follows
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
  world-line rule already treats it. The fix, listed under Open items, is
  to expose the session's private `inTownRoom()` as a signal and read it in
  place of `inWorld()` for the choice and the tag.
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
- **The button sits in the log's head, not in the footer.** The footer has
  no width left: its field keeps a 120 px floor that Quick Chat already folds
  to an icon to protect (polish pass 2026-11-22).
- **One button, not a row of toggles** (owner, 2026-12-26). Four toggles took
  the head's whole width, pushed the log's name off a phone held upright, and
  said who hears a line only in a tooltip, which touch does not have. The
  menu has room to say it in words, on every device.
- **The menu lists, it does not explain what is missing.** A channel that is
  off or out of reach is not a grayed row: Settings → Chat is where Friends
  and the Guild channel are turned on.

### §3.3 Moderation

None new, and none needed: Team can only shrink a line's audience to people
who swapped a code with the speaker, which is the boundary doc 23 §1 already
accepted for free text. Town keeps every protection it has (§1). A Team line
cannot be reported, as no party line can be: the relay never saw it, so it
has nothing to compare a report against. Mute applies to both channels.

### §3.4 Accessibility (WCAG 2.2 AA)

- The button is ngx-ui's `libGameBtn` (`aria-haspopup="listbox"`,
  `aria-expanded`, `aria-controls`), and the menu its `lib-game-menu` in a
  `createLibOverlay` pane (`ChatChannelMenuComponent`): the arrows, W and S,
  Home, End and typing a name move in it, Enter, Space, A, a click or a tap
  picks, Escape, B, the button again or a press anywhere else leaves it.
  Tab leaves it for the control after the button. The button is a tab stop
  while the panel rests as well, like every other control there (owner
  2026-12-09).
- A pad reaches the same menu through the Quick Chat menu (RB), whose last
  row, "Channel: Town chat", opens it, since the composer's d-pad is the
  on-screen keyboard's. On a floor, HUD focus mode (R3) steps to the button
  too.
- The button's name is its visible text (2.5.3 Label in Name) and its
  tooltip, which is also its description, is who hears the next line. In the
  menu each row's name is its two lines, and the one in use is
  `aria-selected` and wears a check, never color alone (1.4.1).
- A pick is announced through the widget's polite live region (4.1.3): "Only
  your party hears what you say."
- While the menu is up it holds the game's keys, at rest too
  (`ChatService.wheelOpen`, as Quick Chat's menu does), and the key that shuts
  it reaches nothing behind it.
- Each line's tag is text, in the row and in its spoken name ("Team chat,
  Team Rascal: on my way"), and the live announcement of a peer's line opens
  with it too. Color repeats the word and never carries it alone (1.4.1).
  The tag colors are `--pmd-ok` and `--pmd-info`, the two accents the log
  already draws text in (an ally's name and a peer's).
- The button's hit area keeps the 24 CSS px floor (2.5.8), and 44 on a touch
  screen, as each row's does.
- Focus goes back to where it was when the menu opened: the field, with its
  half-typed line, for a mouse or a finger, the button for the keyboard, and
  the on-screen keyboard for a pad.

### §3.5 Where it lives

- `features/multiplayer/lib/chat/chat-protocol.ts`: `ChatPayload.c`,
  `ChatChannel`, `CHAT_CHANNEL_KEYS` (a line's tag),
  `CHAT_CHANNEL_NAME_KEYS` (the button and the menu), and `parseChatPayload`
  keeping the mark.
- `features/multiplayer/services/party-session.service.ts`: `sendChat` keeps
  `c: 'p'` off the world.
- `features/multiplayer/services/chat.service.ts`: `channel`,
  `channelChoice`, `setChannel`, `channelOf`, the outgoing mark and the
  receive rules.
- `features/multiplayer/ui/chat/chat-channel-menu.component.ts`: the menu.
- `features/multiplayer/ui/chat/chat-widget.component.ts`: the button, where
  focus goes, the line tag, the placeholder, the empty line and the spoken names.
- i18n: `story.chat.channel.*` and `story.chat.emptyTeamChannel`, in all
  three packs.

## §4 Step 2: Friends (decided, being built)

A direct message to a mutual friend. It is the riskier half: free text from
one account to one other, where no code was swapped in that moment. The
owner decided it on 2026-12-19 (§8, "option B"), and this section is the
design that answer settles. The wire is in `@singularity/pmd-contracts`
(`world.ts`, "Friends chat"); the rest is split into the tickets in §6.
What is not the owner's answer or the wire's rule (the words a player
reads, what the picker lists, which lines offer Report, the history's
storage and bounds) is this plan's own call: **Behavior (decided)**.

### §4.1 Where it goes: the Zosma relay

Three routes were weighed:

| Route | How | Verdict |
|---|---|---|
| **A. The world relay (chosen)** | A new `dm` frame. The client addresses a friend by account id (a `Friend` card already carries `userId`), and the relay, which knows every connection's account (`sub`), delivers it to that account's connection, in any world it holds | Inside the owner's rule (pmd-world is the one live server). Reuses the filter, rate limits, strikes, bans and Report. Needs both players signed in and in Zosma |
| B. A P2P room per friend pair | A Trystero room named from a pair secret api-time hands out | No server reads the line, so no Report and no ban can reach it. It also needs friend presence from api-time to know whom to ring. Weaker moderation for a children's game |
| C. Store and forward in api-time | A mailbox of messages | A server in the live chat loop (against the rule), and stored words: a persistence and review surface (doc 50 §10.4's C). Better shaped as a later "letter" feature in the Post, not as chat |

**Chosen: A** (owner, 2026-12-19). It keeps one server in the loop, and it
is the only route where every protection the town already has applies on
the first day. Its limit is that both players must be signed in and
connected to Zosma. Guests have no account and so no friends.

- **A frame of its own, not a `msg` action.** A targeted action
  (`WORLD_ACTIONS`, `targeted`) only ever reaches the sender's own world, and
  a friend may stand in another one, or be away in a dungeon. `dm` is routed
  by account id through the relay's index of connections by `sub`, across
  every world it holds, away included.
- **Who knows who is whose friend: a friends token.** The relay has no HTTP
  client and no api-time credential, and it should not grow either: a relay
  that calls api-time puts api-time's health in the live loop. So api-time
  states the friendship and the client carries it, as the world ticket
  already works:
  - api-time signs `{ sub, fr, bl, iat, exp }`: `fr` the caller's mutual
    friend ids, `bl` the accounts the caller blocked. HS256 with the world
    ticket's secret (`PMD_WORLD_TICKET_SECRET`), under its own audience,
    `aud: 'pmd-world-friends'`, valid 15 minutes
    (`WORLD_FRIENDS_TOKEN_TTL_S`, 900 s). The audience is what keeps a world
    ticket from passing as a friends token, and the other way round.
  - The route is `POST /pmd/world/friends-token`. It refuses as the world
    ticket's route does (signed out, banned, out of standing, no consent),
    and has its own throttle bucket (`world-friends-token`, 120 an hour).
  - The client sends the token in a `friends` frame, with its own `open`
    flag (§4.2). It sends one once it is seated, again with each new token,
    and again whenever its friends or its setting change. Each frame
    replaces the last. It fetches a new token on world join, after each
    change to its friends list, and about two minutes before the last one
    expires.
  - The relay verifies the token beside `verifyTicket`, with the same secret
    and the friends audience, and holds `{ fr, bl, open, exp }` on the
    account, in memory only, with a reverse index (who lists whom) so an
    update is cheap. A token whose `sub` is not the session's own, or that
    does not verify, is a strike. A held set past its `exp` counts as no
    friends at all.
  - A full token (`FRIEND_LIMITS.maxFriends` friends plus
    `BLOCK_LIMITS.maxBlocked` blocks) does not fit `WORLD_MAX_FRAME_BYTES`,
    so a `friends` frame alone may be up to
    `WORLD_FRIENDS_FRAME_MAX_BYTES` (32 KiB and 256 bytes).
  - A friendship one side ends stops at that side's next token, within
    15 minutes at the latest, and at once when the client that ended it
    resends (it fetches a new token after every change it makes).

### §4.2 What it needs

- **Mutual friends only, checked by the relay** against the tokens (§4.1),
  never on a client's word. A `dm` whose `to` is not in the sender's own
  `fr` is a strike: only a modified client sends one.
- **A setting: "Friends can message me"**, the player's own, in
  `profile.settings` beside `chatMutedNameHashes`, **off by default**
  (owner). The client asserts it to the relay as the `friends` frame's
  `open` bit, and api-time never stores it.
  - Why the client's word is enough here: the setting only ever affects the
    player who sets it. A modified client that claims `open: 1` opens only
    its own inbox, and one that claims `open: 0` only hides itself. Nobody
    else's privacy rides on it, so there is nothing for a server to enforce
    and no reason to give api-time a second copy that could disagree with
    the save. The block list is the opposite case (it protects someone else
    from the sender), which is why blocks are api-time's (below).
  - It is saved with the rest of the profile, so it follows the player's
    save to another device.
- **The opt-in is symmetric.** A `dm` from A reaches B only while both are
  connected, both have sent a live token with `open: 1`, each lists the
  other in `fr`, and neither lists the other in `bl`. A player with messages
  off can neither send nor receive one: the Friends channel is not offered
  to them, and the relay holds them to it.
- **One answer for every failure: `unreachable`.** Anything short of
  delivery is `dmRe { to, r: 'unreachable' }` to the sender: B offline, B
  with messages off, a block either way, B's token expired, a friendship B
  ended. A never learns which, so turning messages off or blocking someone
  cannot be told from being offline. (An unknown `r` from a newer relay
  reads as `unreachable` too.) The client says "{name} can't get messages
  right now." under the line, which stays in A's log marked as not
  delivered.
- **Who is online: mutual friends only** (owner). The relay pushes
  `friendsOnline { ids }`, the friends a `dm` would reach right now, by the
  same rule. So a player with messages off sees no friend online and is seen
  online by nobody, and a blocked player never sees the blocker online. The
  list is pushed in full to everyone it changes for, whenever someone
  connects, disconnects, sends `friends`, or lets a token expire. After a
  lease handoff the client resends `friends`, so nothing has to cross it.
- **A block list held by api-time, not a local mute.** A mute is a local
  name hash (§1), and a DM addresses an account, so blocking is an account
  relation (`pmd_player_block`: blocker, blocked, since; at most
  `BLOCK_LIMITS.maxBlocked`, 200):
  - Blocking ends the friendship in the same transaction, as Remove friend
    does (the friend-plot deeds are evicted and refunded), and deletes the
    pending friend requests both ways.
  - A friend request from a blocked player to the blocker is **answered as
    an ordinary request (204) and silently dropped**, so the block is never
    revealed. A request the other way (from the blocker) is refused
    `blocked`, and so is accepting an old request across a block.
  - A blocked pair is therefore never friends, so the friends list and the
    friend-plot deeds never see one.
  - A world stranger can be blocked from their player card, by the card
    token (`PUT /pmd/friends/blocks/world`), as Add friend works there.
  - On the relay: a block either way makes a `dm` unreachable and keeps both
    out of each other's `friendsOnline`, and a party invite (`pInvite`)
    whose target's `bl` holds the sender is dropped.
  - Unblocking deletes the caller's own row and nothing else: it does not
    restore the friendship.
  - Mute stays as it is for Team and Town.
  - **Behavior (decided, #7271): a block mutes too.** The relay drops a
    blocked player's party invite only while it holds the blocker's friends
    token, and it holds none with "Friends can message me" off, the default.
    So a block, from the friends list or a card, also puts the existing mute
    on the pseudonym they carry in Zosma, which hides their ghost and
    declines their invites whatever the setting. An unblock leaves that mute
    on and says so: Who's here is where it comes off.
- **Rate limits.** A `dm` bucket on the relay (1/s, burst 3, a strike on
  overrun, like `chat`), sharing the client's one send throttle, plus at
  most 10 distinct recipients a minute, so an account cannot spray every
  friend.
- **What a DM carries:** Quick Chat or free text (`WORLD_DM_KINDS`, `q` and
  `t`), never an emote: an emote is performed on a body, and a DM has none.
  Free text is capped at `WORLD_CHAT_TEXT_MAX_CHARS` (140).
- **The filter** on send, on the relay (`filterChatText`, as a room's `t`
  line) and on receive, as Town has.
- **Report** on a DM line: the same `report` frame naming `from` (the
  sender's account id) instead of `peer`. The relay matches it among the
  lines that account sent the reporter in the last `WORLD_REPORT_WINDOW_MS`
  (10 minutes) and logs the two account ids, the line's hash and
  `origin: 'dm'`, never the words, with `WORLD_BANNED_USER_IDS` as the
  remedy. A line older than that window, or one read back from the local
  history (§4.4), offers no Report, since the relay has nothing left to
  match it against; Block is always offered.
- **Nothing stored on any server.** The relay keeps a line only as a hash,
  for the report window, and api-time never sees a DM. A friend who is not
  reachable is told so (above), never queued.
- **A kill switch: `WORLD_DM`** on the relay (default `true`). `false`
  drops `friends` and `dm` frames with no strike and sends no
  `friendsOnline`, so every client sees no friend online and offers no
  Friends channel, while Team and Town carry on. It is one relay
  environment variable, documented in the relay README's table, so Friends
  chat can be shut without a client deploy.
- **Account ids on the wire only between mutual friends**, who already see
  each other's `userId` on their player card. A stranger's account id is
  never on it, and the relay keeps account ids out of its logs except in a
  `report`, as today.

### §4.3 The widget with three channels

- _Since 2026-12-26 the choice is one button and a menu (§3.1), not this
  toggle group. The friend picker below is unchanged. On a phone, the button
  leaves the log's name its place in the head._
- The two-state button becomes a three-way choice, Team / Town / Friends,
  plus a friend picker for Friends. ngx-ui already has the primitive:
  `lib-button-toggle-group` with `lib-button-toggle`, a `role="radiogroup"`
  of native buttons with arrow keys and Home/End, right-to-left aware. So
  step 2c is not a new primitive. It gives that group two things the chat
  head needs:
  - **A game look** (`variant="game"`), drawn from the `--lib-game-*`
    tokens, the selected option drawn as an `aria-pressed` `libGameBtn` is,
    the app's global focus ring left to draw, and the 24 CSS px hit-area
    floor kept (2.5.8).
  - **A `tabindex` input** applied to every option, so a host can
    take the group out of the tab order. The chat does not use it (§3.4).
- The picker lists only the friends in `friendsOnline` (the ones a line
  would reach), in a `lib-game-menu` (`ChatFriendPickerComponent`) that
  stands where the log was. With nobody reachable the Friends option still
  shows, and the picker says so: "None of your friends are online to message
  right now." A picked friend stays picked when they go offline, and a
  button over the log ("To Team Ana") opens the picker again. It also counts
  the new lines from other friends.
- The Friends option shows only to a signed-in player in Zosma with
  "Friends can message me" on. With it off, the option is not there, and
  Settings is where it is turned on.
- A DM line reads "Friends chat, Brave Charizard #4821 to you: …", and the
  log shows it with its own tag. The DM's other party is named by the name
  the friends list shows. It floats no bubble over anybody: words over a
  Pokémon in the square read as said to the square.
- **With a friend picked the log is that conversation**, resting or
  composing. The one exception is a floor's resting log, which stays the
  battle log with a friend's new lines tagged in it.
- **Friends going away never redirects a line.** If the channel closes under
  the player (the world drops, a sign-out, the setting turned off), the pick
  stays on Friends and nothing is sent. The panel says so. The first refused
  press moves to the channel that is left and says who hears it, with the
  line still in the field.
- **Mute applies here too.** A muted friend's typed lines show neither live
  nor read back, and their Quick Chat keeps its glyph, as in the rooms.
- Block sits in the player card and in the friends list, with a confirm
  that says it also removes the friend.
- **Behavior (decided, #7271):**
  - A friend a message would reach reads "Online" in words, first on their
    row's detail line, and gets a Message button. Message closes the list or
    the card and opens the chat on them (`ChatService.openFriendChat`). A
    player who hid the chat in Settings gets no Message button.
  - "Blocked players" is a toggle under the friends list that swaps the one
    list for the blocked players, each with Unblock. It is not a second list
    under the first: there may be 200, and a windowed-list dialog owns no
    scroller (doc 29 §7b).
  - The player card offers Block wherever it offers Report. api-time's card
    names no account, so a friend's card finds the friend on the friends list
    by pseudonym and portrait, and offers no Message unless exactly one fits.

### §4.4 Local history

The owner's "option B" adds one thing route A alone lacks: the player can
read back what was said. It is kept on the player's own device and nowhere
else.

**Behavior (decided):**

- **Per account, on this device only.** The history is stored in the
  browser's localStorage under the signed-in account's id
  (`pmd.dm.<userId>`, `lib/dm/dm-history.ts`, #7269). It is never pushed
  by `SyncService`, never part of the cloud save, and never sent to
  api-time or the relay. Another account signed in on the same browser
  never sees it, and a guest has none. It is not a save collection (the
  13-collection cap, doc 74) nor a `pmdLocal` kind, which would put it in
  the save. At its bounds (below), every line a full 140 characters, one
  account's history is at most about 650 thousand characters of JSON, well
  inside localStorage's quota; a write the quota refuses costs that line
  and nothing else.
- **What is kept:** the lines of each conversation, both directions,
  each with its time, the sender, and whether it was delivered. A line
  answered `unreachable` is kept marked as not delivered. Quick Chat is kept
  as its key, so it reads in the player's language when read back.
- **Bounds: 100 lines per friend, 30 conversations.** Past 100 lines a
  conversation drops its oldest line. A 31st conversation drops the one
  least recently active, whole.
- **Deleted on unfriend or block.** Removing a friend or blocking them
  deletes that conversation's history at once, on this device. A friend who
  leaves the friends list some other way (they removed the player) loses
  theirs here the next time the friends list is read without them.
- **Clear in Settings.** A Clear button under the Friends chat setting
  deletes every conversation kept for this account on this device, after a
  confirm.
- **Turning the setting off keeps the history**, adds nothing new, and
  hides the Friends channel; Clear is the one way to delete everything at
  once. Turning it back on shows what was kept.
- **Read back in the Friends channel.** Picking a friend shows that
  conversation's kept lines under an "Earlier on this device" heading,
  without Report (§4.2), then the live ones under "This session".
- **The warning**, in all three packs, one key
  (`story.chat.friends.historyNotice`), in the words #7270 set: "Messages
  are saved on this device only. You won't see them on another device, or
  after clearing your browser's data." It shows:
  - under the "Friends can message me" switch in Settings, always, with the
    Clear button under it;
  - as the first line of a friend's conversation.

  There is no confirm on first turning the switch on: #7270's Settings row
  has none, and the warning is already on screen beside the switch.

  It is text, never an icon alone, and it is part of the switch's
  accessible description (`aria-describedby`).

## §5 Not planned

- **A lobby wider than the room** (world-wide or global chat). Fifty players
  in a room is already the largest audience the game has, and a wider one is
  the moderation surface doc 23 §1 refused.
- **Server history.** No server stores a line, on any channel, Friends
  included: the relay keeps a hash for the report window and nothing else,
  and api-time never sees a DM. A message to a friend who is not reachable
  is refused, not queued. **Local history is planned** for Friends only
  (§4.4), on the player's own device; Team and Town keep their session-only
  log.
- **Team Talk to a party you are not in.** A party is the consent boundary;
  a party's channel is for its members.

## §6 Phases

The owner's answer on #7144 split step 2 into tickets under it: the
contract #7263, then one ticket per row below.

| Step | Ticket | What | Needs |
|---|---|---|---|
| **1** | #2275 (pull request) | Team / Town toggle, every line tagged (§3) | Built and merged |
| 2 (wire) | #7263 | pmd-shared: the `friends`, `dm`, `dmRe` and `friendsOnline` frames, `report`'s `from`, the friends token's claims and route, the block routes and `BLOCK_LIMITS` | Built as pmd-shared pull request #117; it merges together with 2a, since api-time's route parity spec refuses a route it does not serve |
| 2a | #7266 (the block relation), #7267 (the friends token) | api-time: `pmd_player_block` and its four routes (block, block a world stranger, unblock, list), the silent drop, and `POST /pmd/world/friends-token` | #7263. Built in one api-time change for both, not merged yet; its migration needs the owner before it deploys |
| 2b | #7268 | pmd-world: the `friends` frame and the held sets, `friendsOnline`, cross-world `dm` with its bucket and recipient cap, `dmRe`, DM reports, the `pInvite` block, `WORLD_DM`, `mint-dev-ticket.mjs --friends/--blocked` | #7263 |
| 2c | #7265 | ngx-ui: a game look and a `tabindex` input for `lib-button-toggle-group` (§4.3) | Nothing |
| 2d | #7269 (the service and transport), #7270 (the channel and picker), #7271 (block, online, Message) | pmd-online: the setting, the token fetch and `friends` frame, the Friends channel and picker, local history (§4.4), Block in the player card and the friends list | 2a, 2b, 2c |
| docs | #7264 | This document: the owner's answer and the decided design | Nothing |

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
- `chat-widget.component.spec.ts`: no button with one room; the button's
  tab stop and name, the menu's rows, announcement, placeholder and empty
  line; "the channel menu": focus and the half-typed line, Escape, B, the
  button and a press elsewhere, the walker held, a channel going away under
  it; a Team line sent
  from the field carries the mark; a line's tag in the row and its name.
- The Friends channel (#7270): `friend-messages.service.spec.ts` (when it is
  available, what was cleared, Team Talk off), `chat.service.spec.ts` ("the
  Friends channel": what is offered, routing, the conversation, mute,
  unreachable, Report), `chat-widget.component.spec.ts` ("the Friends
  channel": the picker, the warning, focus, what is announced, the pad's
  way) and `settings-dialog.component.spec.ts` ("Settings Friends chat").
- Block, Online and Message (#7271): `friends.service.spec.ts` ("blocks"),
  `friend-messages.service.spec.ts` (what an unfriend, a block and an unblock
  do to the history and the token), `home-visit-dialog.component.spec.ts`
  ("who is online, and Message", "Block and the Blocked list") and
  `player-card.component.spec.ts` ("Message and Block").
- No e2e: the routing is the engine's, and the browser adds nothing a unit
  spec does not see (the app's rule, "a browser test has to need a browser").

## §8 Questions for the owner

1. **Merge step 1?** Recommended: yes. It only narrows who hears a line,
   and town chat is unchanged unless a player picks Team. **Merged
   (#2275).**
2. **Name: Town, Lobby or Zosma?** Recommended: Town (§2).
3. **Friends: build it, and over the relay (§4.1 A)?** Recommended: yes,
   after step 1 has been in players' hands for a while. The alternative is to
   stop at step 1. **Answered 2026-12-19 (owner, #7144, option B): yes.**
   "Build Friends DMs between mutual friends, live through the relay, no
   server history. Plus a local, on-device history with a clear warning that
   it is lost on another device or a cleared browser." §4.1 and §4.4.
4. **"Friends can message me": on or off by default?** Recommended: on, for
   mutual friends only, since a friendship is already two players' consent;
   off is the safer choice for younger players. **Answered 2026-12-19
   (owner, #7144): off.** "Off by default, turned on in Settings." §4.2.
5. **May friends see that you are online?** Recommended: yes, mutual
   friends only, with the same setting turning it off. **Answered
   2026-12-19 (owner, #7144): yes, mutual friends only.** "Online shown
   only to mutual friends." §4.2.

## §9 Open items

- none (proposed as a fleet ticket by job 10667) the known limit of step 1
  (§3.2): a player who holds a world but stands in none of its rooms (a
  dungeon, home) still sees the Team and Town choice, and a Town line there
  reaches only the party while it is tagged Town. Expose the session's
  `inTownRoom()` as a signal and read it in place of `inWorld()` for the
  choice and the tag.
- #7263 The wire (§6, "2 (wire)"): pmd-shared pull request #117, built,
  merging together with api-time's half (2a).
- #7266 api-time, the block relation (§4.2, §6 2a): `pmd_player_block`, the
  four block routes, unfriend on block and the silent drop of a blocked
  player's request. Built with the friends token in one api-time change,
  waiting on #7263's merge and the owner's go for its migration.
- #7267 api-time, the friends token (§4.1, §6 2a):
  `POST /pmd/world/friends-token`, HS256 under `aud: 'pmd-world-friends'`,
  15 minutes. Built in the same api-time change.
- #7268 pmd-world, the relay half (§4.1, §4.2, §6 2b): the `friends` frame,
  `friendsOnline`, cross-world `dm`, `dmRe`, the `dm` bucket and recipient
  cap, DM reports, the `pInvite` block and the `WORLD_DM` kill switch.
- #7265 ngx-ui, the toggle group's game look and `tabindex` input (§4.3,
  §6 2c).
- #7270 done: the Friends channel (§4.3, §4.4, §6 2d): the setting and its
  warning, Clear, the channel and picker, the conversation in the log and
  Report. It ships after the relay and api-time halves (2a, 2b).
- #7271 done: Block and Unblock, in the player card and the friends list, who
  is online, and Message on a friend's row and card (§4.2, §4.3). It ships
  after the relay and api-time halves (2a, 2b), as #7270 does.
