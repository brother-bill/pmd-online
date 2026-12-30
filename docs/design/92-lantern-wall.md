# 92. The lantern wall: a closed vocabulary, where it stands, and its server shape

_Provenance: **a design, for the owner to approve by merging its pull
request** (fleet job 9719, 2026-12-14). It designs doc 71 §15 item 8 and
doc 20 §6's "The lantern wall": the Lantern Festival made multiplayer, with a
closed keyed vocabulary and never free text, an offline face (your own
lantern kept locally and queued for sync, plus the authored townsfolk
lanterns), and a festival beat that completes regardless (MP-1 to MP-3).
Doc 20 and doc 21 §4 proposed `POST/GET pmd/lanterns`; this doc keeps the
read and makes the write a `PUT` (§5.1 says why). Everything here was read
against the code on 2026-12-14: the two festival scenes in the client, and
api-time's `src/app-modules/pmd/` at api-time `main` `fd296ed6`, read from
api-time's own checkout. Choices the briefs left open are marked
**(decided)** and the owner can overrule any of them. **Nothing is built:
no client, no pmd-contracts schema, no api-time endpoint.** Blocks 12 to 14
build it (#6713, #6714, #6715; §9)._

## §0 In one screen

- **Where (the owner's decision, 2026-12-27).** A wall of hung paper lanterns
  at the Landing, on the shore west of the pier, over the pond the festival's
  own lanterns go out on. It goes up the night of the first festival (A2-4b,
  beat `act2.jirachi-day-4`) and stays up all year.
- **When a player writes (decided): both.** Once after each festival scene,
  at the pond (Whiscash offers it after the beat is already recorded), and
  at the wall on any later game day, once a game day.
- **What a lantern says.** One word from a closed list of 40 keyed "names of
  forgotten things", drawn from the game's own nouns, in en, es and ja
  (§3). One of them is `blank`, Jirachi's lantern. Never free text, never a
  composed phrase.
- **How many (decided): one per account.** Writing again replaces it.
- **Who wrote it: nobody can tell.** Other players' lanterns carry no name,
  portrait or card. Only your own is marked, by your own client.
- **Server.** `GET /pmd/lanterns` (public) answers today's sample of up to
  16 other players' lanterns from the last 60 days, the same sample for
  every caller on that game day, minus the caller's own.
  `PUT /pmd/lanterns/mine` (signed in) keeps one row per account. One
  table, `pmd_lantern`, rows swept 90 days after they were last written,
  and gone with the account (§5, §6).
- **Offline, a guest, a peer.** The wall always shows the authored
  townsfolk lanterns and your own; the server only adds others. A guest
  reads the wall and writes locally, and nothing is sent. Nothing about
  lanterns crosses the P2P link (§7, §8).
- **The festival beats complete regardless.** Neither festival scene reads
  or waits on any of this (§2.3).

## §1 What already exists to build on

- **The two festivals are story scenes at the Landing's pond.** A2-4b
  (`act2-festival-cutscene.ts`, beat `act2.jirachi-day-4`, Jirachi's day 4)
  and A4-4a (`act4-festival-cutscene.ts`, beat `act4.festival`), both
  dispatched from `LandingScene` and both staged with `setLanterns`
  (`features/story/scenes/story-lanterns.ts`). Each beat happens once per
  save. Their lanterns stay on the water for the rest of that game day
  (`FestivalAfterglowService`, `festival-afterglow.ts`).
- **The authored set is already written, as lines.** Act 2's crowd says
  what each lantern holds ("the old sign", "the last rice ball", "acorn,
  somewhere"), and Act 4's narrator reads each townsperson's lantern (THE
  NICE ONE, BOSS. CHARIZARD., MUM'S SHOP, THE THREE, an M). All three packs
  carry them. The wall's townsfolk set (§4) is those words, not new ones.
- **The Old Well** stands at the plaza's bottom-right corner
  (`OLD_WELL_POINT`, `act2-well-cutscene.ts`); the town walks past it on
  the way to the gate (A4-4b). It is a Charter row (`TOWN_FEATURES`'
  `oldwell`).
- **A seasonal Lantern Festival** is doc 43's E1, waiting on its decision
  C-6 (a fixed 14-day window). Doc 43 already rules the wall out of E1. The
  wall needs nothing from it; §2.4 says what it could add.
- **api-time's patterns, from `src/app-modules/pmd/`:**
  - Routes are defined once in pmd-contracts (`src/http/pmd-*/routes.ts`,
    `defineRoute`), registered in `libs/contracts`' `httpRoutes`, and
    bound in a controller with `@ContractRoute` (the seeded runs'
    `PmdSeededController` is the newest model).
  - Rate limits are named buckets in `src/app/throttlers.ts`, read through
    `throttle('<name>')` and counted per account, or per IP for a guest on a
    `@Public()` route, by `UserThrottlerGuard`.
  - Tables are MikroORM entities under `src/entities/pmd/` with a
    `ManyToOne(() => User, { deleteRule: 'cascade' })` owner; one row per
    account is a unique constraint and an `INSERT … ON CONFLICT … DO UPDATE`
    (`PmdWikiVote`).
  - Retention is a worker `@Cron` under `runOnce` on New York time
    (`AcquisitionSweepService`, 03:15).
- **The client's queue pattern.** The unlock ledger's flush rides a
  successful save PUT (`SyncService`: `void this.unlocks.flush()` after the
  push lands), because that PUT proves a live session, a reachable server and
  a save this account may push for (`mayPushAs`). Doc 20's "queued for the
  next successful sync" is exactly that.

## §2 Where the wall stands and when a player writes

### §2.1 The wall (decided)

The town's paper lanterns, hung on the Landing's west shore. One walk-up
prompt at `BALANCE.walkUpPromptRadiusPx`, like every other station.

- **It goes up with the first festival.** Before `act2.jirachi-day-4` there
  is no wall. From that night it is on the shore for good, lit at dusk and
  night and dark by day.
- **Its place** (the owner's decision, 2026-12-27, replacing the square):
  `LANTERN_WALL_POINT`, feet at (126, 428) on `south.json`, at the water's
  edge on the free grass between the hedge and the Wingull who watches the
  tide. It is in nobody's way: `landing-lantern-wall-reach.spec.ts` walks the
  shore, the pier and the ground behind it with its foot down, and asks every
  prompt on the map. Two spots moved to make room: the Tide Line a little
  toward Wingull, and the west Empty Plinth's prompt to the plinth's open
  north side.
- **Its look** (the owner, 2026-12-22: "something more like a ramadan moon,
  and lanterns hanging off its crescent"): a gilded crescent moon on a stone
  foot, with three paper lanterns on cords from its upper horn, which sway
  slightly (`landing-lantern-wall-looks.ts`, `docs/reference/lantern-wall/`).
  It is painted in the Landing's own colors, and its foot stands in worn
  grass with a contact shadow. While its sheet is not on the CDN, a wall
  drawn in code stands on the same spot, walked up to and lit the same way.
- **Its light.** The Landing's night is a light map, as the square's is
  (`landing-night.ts`), and the wall hands it its lights: a pool on the
  ground, one on the moon, and a small one a lantern. So the moon, the grass,
  the shore, the water and whoever stands there are lit in their own colors.
  What gives light (the lit papers, their halos, a glimmer on the water) is
  drawn over the night. By day, and with Always daytime on, there is none of
  it.
- **The rest of the Landing's night.** `landing-lights.ts` is the one table of
  its light sources, to move when the map's picture changes: five of the
  square's street lamps (the road, the two corners of the camp, the pier's
  two outer posts) and the moon on the sea. The dark is `lightMapAmbient`,
  the square's own, so both maps look alike at the same minute. The lamps'
  light is rosier and runs out further than the square's
  (`BALANCE.landingNight`): this map's grass is far yellower, and the square's
  orange made hard yellow-green discs of it.
- **The two festivals.** Both are told in the map's own night whatever the
  hour (`nightfall`), its lamps lit, and each lantern on the water lights what
  is near it. A2-4b is told without the wall, also when it is told
  again: it is the night before it. A4-4a is told with it, lit, and its bank
  stands clear of it: Bidoof, Sableye, Zangoose and Nib gather behind it
  (`ACT4_FESTIVAL_MARKS`).
- **Two releases in one town.** A wall is each player's own drawing and
  nothing about it is sent (§8). A player still on the release before the move
  has it in their square and none on their Landing, so for them a newer
  player walks across the spot where it stands, and may stand by a
  bare shore; the newer player sees them stop at a bare corner of the square.
  Nobody is blocked, and both read and write the same lanterns. It ends when
  the older game updates.
- **It is not a Charter row** (decided). A Charter feature has a keeper, an
  unlock scene and a gray state; the wall has none of those. The festival
  beat is its only gate.
- **The fiction**, said once by Whiscash in the festival offer (§2.2):
  the water carries a lantern for one night; the town hangs a copy on the
  shore so it can be read for the rest of the year.

### §2.2 Writing at the festival

After each festival scene ends, and after its beat is recorded, Whiscash
speaks one line at the pier ("One name. Yours?") and the lantern picker
opens (§2.5). Picking writes your lantern; it goes on the pond with the
afterglow's lanterns for the rest of that game day, and onto the wall.
Closing the picker writes nothing and changes nothing else. The offer comes
once per festival; after that the wall is where you write.

The hero's and the Partner's lanterns in A4-4a stay what the story says
they are (a little dance; the `blank-lantern` choice). The player's wall
lantern is the team's own and is never drawn as either of them.

### §2.3 What the festival beats read: nothing

Both scenes are spine beats, so MP-2 applies at full force. The offer is
shown only after the festival's beat is recorded. No scene, gate, quest or ripple reads
`story.lantern` or the server. A player who closes the picker, plays
offline or never signs in finishes both festivals exactly as today.

### §2.4 Writing at the wall

Walking up to the wall and pressing the prompt (E, the pad's A, or a tap)
opens the wall panel (§2.5). It lists the lanterns, yours first, and offers
**Write your lantern** (or **Write a new lantern** once you have one).

- **Once a game day** (decided). The festival offer counts as that day's.
  The game day is `gameDayKey` from pmd-contracts, on the server clock, or
  the device's clock offline (doc 21 §6). On a day you have already written,
  the button is disabled and its text says so ("Your lantern is lit for
  tonight. Write another tomorrow."). The server does not enforce this: one
  row per account makes a second write harmless, and the throttle bounds
  a loop (§5.4).
- **A seasonal festival**, if doc 43's E1 is built, may dress the wall
  during its window. Nothing here depends on it, and the wall's rules do not
  change in the window.

### §2.5 The picker and the panel

Both are dialogs in `features/town/ui/dialog/`, in `PmdDialogFrameComponent`,
with ngx-ui's `lib-game-menu` for the word list and `libGameBtn` for
the actions: keyboard, pad and touch alike, Enter and Space on every
control.

- **The picker** lists the 40 words in §3's order, grouped under six
  headings, the current one marked. Each row is the word in the reader's
  language. `blank` reads "(left blank)".
- **The panel** lists what the wall shows, as text: the townsfolk's lanterns
  with their owner's name ("Munchlax: the last rice ball"), yours ("Yours:
  the blue step"), and everyone else's with no name ("A lantern: a warm
  kitchen"). Below it, the count line when the server answered ("214
  lanterns lit this season").
- **The canvas** draws the lanterns as lit paper (glow, a few brush
  strokes) and draws **no words on them**. The words are read in the panel,
  where text size, a screen reader and every language work for free. Your
  own lantern carries a tied ribbon on the canvas and "Yours" in the panel,
  so it is never marked by color alone (WCAG 1.4.1).

## §3 The vocabulary

**Rules (decided):**

- **One word per lantern**, chosen from `LANTERN_WORDS`. Never two words
  composed into a phrase: a composition is a sentence, and a sentence needs
  a grammar per language (gender, order, particles) that a key list cannot
  carry.
- **Names of forgotten things**, drawn from the game's own nouns: the
  festival's lantern lines, Act 3's lane behind the bakery and its blue
  step, the Old Well, the evening song, Saltlight's lighthouse, the Lamp
  oath. No person's or Pokémon's name. Where the packs already translate a
  noun, the word uses that translation.
- **The ids are a closed, append-only list in pmd-contracts.** A word is
  never removed, renamed or reordered. One that should stop being written
  is marked `retired`: the picker drops it and the server refuses it, but a
  lantern already written still reads.
- **The text is the client's alone.** The server stores and answers ids and
  never sees a string. The key is `story.lanterns.word.<id>`, a family the
  i18n spec registers from `LANTERN_WORDS` itself.
- **Lengths:** at most 28 characters in en and es, 14 in ja, held by a spec.

**The list** (decided), keyed `story.lanterns.word.<id>`, in the picker's
order:

| Group | id | en | es | ja |
|---|---|---|---|---|
| Things kept | `old-sign` | the old sign | el letrero viejo | むかしの看板 |
| Things kept | `acorn` | an acorn, somewhere | una bellota, en algún sitio | どこかのドングリ |
| Things kept | `old-map` | an old map | un mapa viejo | ふるい地図 |
| Things kept | `unsent-letter` | a letter never sent | una carta sin enviar | 出さなかった手紙 |
| Things kept | `lost-scarf` | a lost scarf | una bufanda perdida | なくしたマフラー |
| Things kept | `feather` | a feather | una pluma | 一まいの羽根 |
| Things kept | `shell` | a shell from the shore | una concha de la orilla | 浜辺の貝がら |
| Things kept | `team-badge` | an old team badge | una vieja insignia de equipo | ふるいチームバッジ |
| Things kept | `treasure-box` | a treasure box nobody opened | un cofre que nadie abrió | だれも開けなかった宝箱 |
| Food | `last-rice-ball` | the last rice ball | la última bola de arroz | 最後のおにぎり |
| Food | `oran-berry` | the first Oran Berry | la primera Baya Aranja | 最初のオレンのみ |
| Food | `apple` | a perfect apple | una manzana perfecta | かんぺきなリンゴ |
| Food | `warm-bread` | warm bread | pan recién hecho | 焼きたてのパン |
| Places | `good-street` | a good street | una buena calle | いい通り |
| Places | `blue-step` | the blue step | el escalón azul | 青い段 |
| Places | `bakery` | the bakery | la panadería | パン屋 |
| Places | `old-well` | the Old Well | el Viejo Pozo | ふるい いど |
| Places | `home-door` | the door of home | la puerta de casa | 家のとびら |
| Places | `warm-kitchen` | a warm kitchen | una cocina calentita | あたたかい台所 |
| Places | `hometown` | where I came from | de dónde vengo | わたしのふるさと |
| Places | `lighthouse` | a lighthouse, lit | un faro encendido | 灯りのともった灯台 |
| Sounds and light | `the-sea` | the sound of the sea | el sonido del mar | 海の音 |
| Sounds and light | `evening-song` | the evening song | el canto de la tarde | 夕べの歌 |
| Sounds and light | `lullaby` | a lullaby | una nana | 子守歌 |
| Sounds and light | `bell` | a bell that rang once | una campana que sonó una vez | 一度だけ鳴った鐘 |
| Sounds and light | `lamp-left-lit` | a lamp left lit | una lámpara encendida | ともしたままのランプ |
| Sounds and light | `campfire` | a campfire | una hoguera | たき火 |
| Sounds and light | `dusk` | dusk | el atardecer | 夕暮れ |
| Days | `rainy-afternoon` | a rainy afternoon | una tarde de lluvia | 雨の午後 |
| Days | `first-snow` | the first snow | la primera nevada | 初雪 |
| Days | `birthday` | a birthday | un cumpleaños | たんじょう日 |
| Days | `good-day` | a good day | un buen día | いい日 |
| Days | `dream` | a dream I had | un sueño que tuve | 見た夢 |
| Days | `wish` | a wish on a star | un deseo a una estrella | 星へのねがいごと |
| Bonds | `one-name` | one name | un nombre | ひとつの名前 |
| Bonds | `first-friend` | a first friend | la primera amistad | はじめての友だち |
| Bonds | `promise` | a promise | una promesa | 約束 |
| Bonds | `someone-kind` | someone kind | alguien amable | やさしいだれか |
| Bonds | `old-team` | the old team | el equipo de antes | むかしのチーム |
| Bonds | `blank` | (left blank) | (en blanco) | （白いまま） |

`blank` draws a lantern with nothing on it, Jirachi's from A2-4b; its row
text is what the picker and the panel read out. The six group headings are
UI keys (§9, block 14). The Spanish follows the packs' Spain usage
(`farolillo` for lantern, `nana`); the Japanese follows the packs' plain,
kana-leaning style for a young reader.

## §4 The authored townsfolk set

The wall always carries the town's own lanterns, from the latest festival
this save has seen. They are authored, so they may hold names the player's
list never offers. Words a townsperson shares with the list use the list's
key; the rest are `story.lanterns.town.<id>`, their text taken from the
festival lines already in all three packs.

**After A2-4b** (`act2.jirachi-day-4`), nine lanterns:

| Owner | Lantern | Source line |
|---|---|---|
| Kecleon | word `old-sign` | `story.act2.festival.crowd.kecleon.1` |
| the TM shop's Kecleon | word `old-sign` ("I wrote the same thing he did") | `…crowd.tmshop.1` |
| Munchlax | word `last-rice-ball` | `…crowd.munchlax.1` |
| Kangaskhan | word `good-street` | `…crowd.kangaskhan.1` |
| Pachirisu | word `acorn` | `…crowd.pachirisu.1` |
| Smeargle | word `dusk` (painted, not written) | `…crowd.smeargle.1` |
| Ampharos | word `one-name` | `…crowd.ampharos.1` |
| Manaphy | town `manaphy`: MANAPHY / MANAPHY / マナフィ | `story.act2.festival.manaphy.1` |
| Jirachi | word `blank` | `story.act2.festival.jirachi.2` |

**After A4-4a** (`act4.festival`) the Act 4 lanterns replace the Kecleon
brothers' and Jirachi's, and join the rest:

| Owner | Lantern | Shown when |
|---|---|---|
| Bidoof and the gang | town `bidoof-refuse`: THE NICE ONE / EL MAJO / やさしい おかた | `bidoof-savings` is `refuse` |
| Bidoof | town `bidoof-take`: MY BUSINESS PARTNER / MI SOCIO COMERCIAL / わたしの ビジネスパートナー | `bidoof-savings` is `take` |
| Tyranitar | town `tyranitar`: BOSS. CHARIZARD. / JEFE. CHARIZARD. / ボス。リザードン。 | always |
| Zangoose | town `zangoose`: CHIME / CHIME / チャイム | always |
| Nib | word `blank` | always |
| Whiscash | town `whiscash`: M / M / M | always |
| The Kecleon brothers | town `kecleon-dinner`: MUM'S SHOP / LA TIENDA DE MAMÁ / おかあさんの店 (one lantern) | `act2.epilogue.kecleon-dinner` played |
| The Kecleon brothers | word `old-sign`, twice, hung apart | it did not |
| Ogerpon | town `ogerpon`: THE THREE / LOS TRES / さんにん | always |
| the Partner, for Jirachi | word `blank` | always |

Latias and Latios float lanterns in A4-4a with no words given, so they are
not on the wall. The hero's and the Partner's own lanterns are not on it
either (§2.2). The table lives in the client's config (`LANTERN_TOWNSFOLK`),
read against the save's beats and choices; the server never knows it.

## §5 The server

### §5.1 Routes

Defined in pmd-contracts as `src/http/pmd-lanterns/routes.ts`, registered in
`httpRoutes`, and bound in a new `PmdLanternsController`.

**`GET /pmd/lanterns`**: `@Public()`, throttle `lantern-read`,
`Cache-Control: no-store`.

```ts
LanternWallResponse = {
    dayKey: string;                // the game day the sample is for (gameDayKey)
    lanterns: { word: LanternWord }[]; // ≤ LANTERN_WALL.sampleSize, no id, no owner
    lit: number;                   // lanterns written in the window, all accounts
    nextRollAt: string;            // ISO, the next 02:00 New York rollover
}
```

- **The sample is the same for every caller on a game day** (decided): the
  rows written in the last `sampleWindowDays`, ordered by a hash of
  (account id, day key), the first `sampleSize + 1` kept. A signed-in
  caller's own row is dropped from it, and the rest trimmed to
  `sampleSize`. Two players standing at the wall in Zosma read the same
  lanterns, each with their own added by their own client.
- **Retired words are left out** of the sample and the count.
- **Cached in process for five minutes** per day key, so a busy square is
  one query per process per five minutes. A lantern written today can
  enter today's sample at the next refresh.
- **No caller is told whose a lantern is.** No row id, no account, no
  write time.

**`PUT /pmd/lanterns/mine`**: signed in, throttle `lantern-write`.

```ts
PutMyLanternRequest = {
    word: LanternWord;      // in LANTERN_WORDS and not retired
    writtenAt: string;      // ISO, when the player wrote it (the client's clock)
    saveSlot: SaveSlotId;   // the slot it was written from
}
// 200: { lantern: { word, writtenAt, saveSlot } }, the row as stored
```

- **One row per account, upserted.** The stored row keeps the later
  `writtenAt` of the two (decided): a lantern queued on an offline device
  never overwrites a newer one written elsewhere, and the 200 answers what
  is stored. `writtenAt` is clamped to no later than the server's now, so a
  future date cannot pin a row.
- **Why `PUT`, not doc 20's `POST`.** The body is the whole of the
  account's one lantern, so a retry through a dropped response is the same
  request with the same result and needs no `Idempotency-Key`. `homes/mine`
  is the same shape.
- **Refusals** are keyed codes in `LANTERN_ERRORS`, as the seeded routes'
  are: 400 `lanterns.unknown-word`, 400 `lanterns.word-retired`, 401 with no
  session, 429 from the throttle.
- **No `DELETE` route** (decided). `blank` is how a player says nothing; the
  row leaves with the account, the save reset (§5.3) or the sweep.

### §5.2 Storage

One table, `pmd_lantern` (entity `PmdLantern`, `src/entities/pmd/`, with its
migration):

| Column | Type | Note |
|---|---|---|
| `id` | serial | |
| `user_id` | FK to `user`, **unique**, `on delete cascade` | one lantern per account; gone with the account |
| `word` | varchar(32) | a `LANTERN_WORDS` id |
| `save_slot` | smallint | 1 or 2 |
| `written_at` | timestamptz | the clamped client time |
| `created_at`, `updated_at` | timestamptz | `TimestampedEntity` |

An index on `written_at` serves the sample's window and the sweep. A row is
about 60 bytes, so the table is bounded by the account count.

### §5.3 Retention

- **The sweep** (decided): a worker `@Cron` at 03:25 New York time
  (`LanternSweepService`, under `runOnce`, as `AcquisitionSweepService`),
  deletes rows whose `written_at` is older than
  `LANTERN_WALL.retentionDays` (90). Nothing reads a row past the 60-day
  sample window, and the margin keeps a missed tick harmless.
- **The account's deletion** takes its row (cascade).
- **"Reset this save"** (`resetSaveSlot`, `account-reset.ts`) deletes the
  account's row when its `save_slot` is the slot being reset, so a reset
  save does not leave a lantern lit that its player can no longer see.

### §5.4 Rate limits

Two buckets in `src/app/throttlers.ts`, each with the note every bucket
there carries:

| Bucket | Limit | Why |
|---|---|---|
| `lantern-read` | 30 a minute, per account or IP | A client reads once when the wall panel first opens on a game day and again after a rollover; thirty only stops a loop. A guest behind a shared NAT meets it later than a loop does. |
| `lantern-write` | 10 an hour, per account | An honest player writes once a game day. The queued flush sends only when a lantern is pending, so a failure retried on each save PUT is a few requests; ten an hour stops a loop and costs an honest player nothing, because a refused flush stays queued. |

### §5.5 What the server does not do

No moderation queue, no report route, no admin view: the closed list is the
whole of the moderation (doc 20 §6), and retiring a word is a contract
change. The routes are not behind the online-play consent gate (decided):
nobody can say anything to anyone through a wall of anonymous keyed words,
which is the line `OnlineConsentService` exists to guard. Nothing about
lanterns reaches the Zosma relay or a party room.

## §6 The contract shape

`libs/pmd-shared/pmd-contracts/src/lanterns.ts`, exported from the index:

```ts
export const LANTERN_WORDS = [
    { id: 'old-sign', group: 'things' },
    // … §3's forty, in order; a retired one gains `retired: true`
] as const satisfies readonly LanternWordDef[];
export type LanternWord = (typeof LANTERN_WORDS)[number]['id'];
export const LanternWordSchema: z.ZodType<LanternWord>;
export const LANTERN_WORD_GROUPS = ['things', 'food', 'places', 'light', 'days', 'bonds'] as const;
export function isWritableLanternWord(id: string): id is LanternWord; // listed and not retired

export const LANTERN_WALL = {
    sampleSize: 16,
    sampleWindowDays: 60,
    retentionDays: 90,
} as const;

export const LANTERN_ERRORS = {
    unknownWord: 'lanterns.unknown-word',
    retiredWord: 'lanterns.word-retired',
} as const;

export const PutMyLanternRequestSchema;   // §5.1
export const MyLanternResponseSchema;     // §5.1
export const LanternWallResponseSchema;   // §5.1, `lanterns[].word` parsed leniently:
                                          // an id this client does not know is dropped, not an error
```

The save side is one optional field on the story record, declared in
`save-schema.ts`'s `StoryRecordShape`:

```ts
lantern?: {
    word: LanternWord;
    writtenAt: string;  // stamp
    dayKey: string;     // the game day it was written, for "once a game day"
    sentAt?: string;    // stamp of the server's last 200; pending while absent or older than writtenAt
}
```

The story record is a loose object (`z.looseObject`) and its RxDB column is
`type: 'object'`, so this needs no save-schema version bump and no
migration, and it rides the cloud save like every other story field. Each
save slot holds its own.

## §7 The offline face, a guest, and the queue

**The wall always draws the authored townsfolk set (§4) and the save's own
lantern.** The server's sample is added on top when it answers, and the
count line with it. With no answer, the wall is the town's and yours: it
never spins, never says it could not connect, and shows no empty slots.

- **Offline.** Writing works and is kept in `story.lantern`, pending. The
  once-a-game-day rule uses the device's day.
- **The queue.** `LanternWallService.flush()` runs after every save PUT that
  lands, beside the unlock ledger's flush: that PUT has already proved the
  session, the server and `mayPushAs`. It sends only a pending lantern, at
  most one request, never awaited, never throws. A 200 stamps `sentAt`. No
  answer, a 5xx or a 429 leaves it pending for the next landed PUT. A 400
  (a word this server has retired) clears the pending mark, since sending
  it again would only be refused again; the lantern stays on this player's
  own wall.
- **A guest** reads the public wall, writes a lantern into their guest save,
  and sees it as theirs. Nothing is sent: a guest save is never pushed as
  anyone's. If an account later takes the guest save through the one-time
  guest offer (`ForeignSaveOffer.guest`), its lantern comes with it,
  still pending, and the account's first landed PUT sends it.
- **Two save slots.** Each slot keeps its own lantern; the server keeps the
  account's last-written one from either. A slot with no lantern of its own
  shows none as yours, and the other slot's is not shown back to you (the
  server drops your row from the sample).
- **A newer lantern from another device.** The 200 answers the stored row;
  the client stamps `sentAt` and leaves its own record alone. The save's own
  reconcile decides which save wins, as it does for everything else.

## §8 What a peer sees

- **In a P2P party** (the square, a home visit, a table): nothing about
  lanterns goes over the link. No presence field, no channel, so no new
  `parse*` validator (MP-1: a peer may not write into your save, and here a
  peer cannot even inform). Each player's wall is their own read.
- **In Zosma**: the same. Players at the wall on the same game day read the
  same sample (§5.1), so they can point at the same lantern, but nobody can
  tell whose it is, their friends' included.
- **Your lantern on other players' walls** appears only when the day's
  sample draws it, with no name. Over a 60-day window the hash order gives
  every account a fair turn as the population changes.

## §9 Build blocks

**Block 12 (#6713), the contract (pmd-contracts):** `lanterns.ts` (§6), the routes
file, `httpRoutes`' registration, the `StoryRecordShape` field, and the
specs: the list is append-only against a committed snapshot of its ids, the
schemas' round trips, and the lenient parse of an unknown word.

**Block 13 (#6714), api-time:** the entity and migration, `PmdLanternsController`
and service (§5.1), the in-process sample cache, the two throttle buckets,
`LanternSweepService` in the worker, the save reset's delete, and an
integration spec over Postgres (one row per account, the later `writtenAt`
wins, the clamp, the caller's own row left out, retired words left out, the
sweep, the cascade, the reset).

**Block 14 (#6715), the client:** the wall's art and spot, its gate on
`act2.jirachi-day-4`, the canvas lanterns, the picker and panel dialogs, the
post-festival offer in `LandingScene` after each festival's beat, the
writer's lantern on the pond afterglow, `LANTERN_TOWNSFOLK`,
`LanternWallService` (read, write, flush on a landed save PUT), all three
packs' `story.lanterns.*` keys (§3's words, §4's town words, and the UI
lines: the panel's title, its buttons, "Yours", the count line, the
once-a-day text, Whiscash's offer, the group headings) with
`pnpm run i18n:state`, the `FAMILIES` row, and unit specs. The e2e suite
gains no test unless the wall needs a browser to prove it: a walk-up and a
write belong in an existing square journey.

## §10 Behavior (decided)

Each of these is this doc's choice; merging the pull request approves them,
and any one can be overruled:

1. The wall stands on the Landing's shore (§2.1 has its place), from the first
   festival on, all year; it is not a Charter row.
2. A player writes both at the festival (once per festival, after the beat)
   and at the wall (once a game day).
3. One lantern per account, one word from a closed list of 40, one of them
   `blank`; no composed phrases.
4. Other players' lanterns are anonymous everywhere; yours is marked by your
   own client only.
5. The canvas draws lanterns without words; the panel reads them.
6. `PUT /pmd/lanterns/mine` rather than `POST`; no `DELETE`.
7. A daily sample of 16 from the last 60 days, the same for every caller on
   a game day; rows swept after 90 days.
8. Not behind the online-play consent gate; nothing over P2P or the relay.
9. The townsfolk set follows the latest festival the save has seen, and
   leaves out Latias and Latios, the hero and the Partner.

## Open items

- #6713 **Block 12, the contract**: `LANTERN_WORDS`, `LANTERN_WALL`,
  `LANTERN_ERRORS`, the three schemas, the routes, the `StoryRecordShape`
  field and their specs (§6, §9).
- #6714 **Block 13, api-time**: the `pmd_lantern` table and migration, the
  two routes, the sample cache, the `lantern-read` and `lantern-write`
  buckets, the 03:25 sweep, the save reset's delete and the integration spec
  (§5, §9).
- #6715 **Block 14, the client**: the wall's art, spot and gate, the picker
  and panel, the festival offer, the pond afterglow lantern, the townsfolk
  set, the queue and its flush, and every `story.lanterns.*` key in en, es
  and ja (§2, §4, §7, §9).
- #6497 **Pecharunt at the lantern wall** (A4-7e): the ambient epilogue's
  line needs the wall to stand first; it stays with the epilogue's ticket.
