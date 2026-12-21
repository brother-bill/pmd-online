# 60 — Character bible: Act 1 and the square

_Provenance: written 2026-10-13 by automated job #2851 (docs only, no code), from
the owner's brief the same day: "make sure other characters have their own
personality archetypes of quirky traits." Lines were read from
`public/i18n/en.json`, `shared/config/town/hub-chatter.ts`,
`features/story/config/story-quests.ts` and the Act 1 cutscenes at `6b333e6f`. Keys
are named rather than line numbers, because en.json moves._

**Status (2026-11-18): current, partly stale.** The rows are the cast's
contract and stand. Stale and corrected on 2026-11-03: Mewtwo is the Western
Cave Keeper, not the act's end (Lugia is the finale); the Partner's Anthony
grudge (§2) has no shipped line, since the Anthony question now belongs to
the Snubbull neighbor; §6's C4 and C5 are fixed. Closed on 2026-11-18: R1
(the Bidoof gate in `hub-chatter.ts`, plus a `take` entry), and with it all
six §6 collisions, since C1, C2, C3 and C6 were re-voiced in `en.json` (R2,
R3). That pass was English only (the owner's polish rule of 2026-11-18): the
es and ja strings of those keys are stale until a translation pass, and
`bidoof-savings-taken` has no es or ja row yet. Closed on 2026-12-20: R4 to
R10 (§7), in all three packs, with es and ja written beside the English and
recorded current in `i18n/translation-state.json`.

**Update 2026-10-13:** #845 keyed all quest-giver dialogue in the three
i18n packs. The inline-English findings below describe the audited
`6b333e6f` snapshot; R7 now covers only the remaining voice edits.

Boss, Lugia and NPC tickets read this first. Each row is the character's
contract: a new line that breaks it gets rewritten, or the row changes in the
same PR.

## §1 Rules

1. **Doc 20 §4.4 is the gate.** No NPC ships without a **want** and a
   **grudge**. Every row below has both. If a row's grudge is invented here,
   the "Contradicted by / missing" column says that no shipped line lands it
   yet.
2. **Short, silly, witty, never verbose** (owner). One idea per line. Two
   sentences is long. Doc 13 §12, the Bidoof register, is the house style:
   menace played straight, whiplash, a dry witness, sincere bureaucracy, the
   "…" beat. No jokes during a vow, a farewell or a graypatch.
3. **PMD-faithful species flavor.** The quirk comes from the species: what
   it does in the games, the anime or the dex. Nothing gets bolted on.
4. **No two characters share a tic.** The tic is the one phrase or habit that
   identifies the speaker with the portrait hidden. §6 lists the collisions
   shipping today.
5. Sample lines are **proposals in the voice**. They are not keyed, and they
   are written to be stolen.

## §2 The Partner

The Partner is one character with one voice. The species changes, the person
does not. Scripts stay species-agnostic (doc 13 §13). A line-level tic is
**garnish**: a `<key>_species_<slug>` i18n sibling that falls back to the
shared line. (It was written `<key>.species_<slug>` until 2026-12-20, a key
no pack can hold: a line's key is a leaf, and `flattenPack` refuses a key
that is both a string and a node. `speciesVariantKey` in `story-script.ts`
builds it.)

| | |
|---|---|
| **Archetype** | Brash, loyal motormouth with one sore spot they won't explain |
| **Want** | The bell to ring again |
| **Grudge** | **Anthony.** Who Anthony is never gets explained. The spit (AKHTOOP.) is the whole backstory. _(2026-11-03: orphaned. The square's cold open was retired on 2026-10-13 and the Anthony question and AKHTOOP. now belong to the Snubbull neighbor, doc 15 §3; the Partner never says the word. The Partner needs a new grudge or none.)_ |
| **Quirk** | Keeps count of the days since the bell went quiet ("Day nineteen") and pretends it's for no reason |
| **Tic** | **"I've decided."** Stubbornness stated as a fact of nature |
| **Lines** | "We're taking the apple job. I've decided. The apples have decided too." · "You're not Anthony. I checked. Twice. I'll check again tomorrow." |
| **Contradicted by / missing** | Nothing contradicts the voice. (`story.chatter.bidoof-handed-back.3` gave Chansey "I decided." until 2026-11-18, §6 C6.) The first batch of per-line tics is keyed (§7 R9) |

### §2.1 Line-level tics (the 16 starter lines)

These are the lines in `STARTER_HOME_FAMILIES` (`starter-home.config.ts`).
Pick two or three per beat, never all of them, and keep each one tied to a
stage of the line, so a Charizard partner still does the Charmander bit.
That last part is the pipeline's: `partnerVariantKeys` tries the partner's
own species, then the starter its line is named for, so a variant is keyed
by the line's name (`_species_charmander`, `_species_pikachu` for a Pichu or
a Raichu too). The first batch (R9) gives each line two of the three beats,
never all three, and no beat to every line; `partner-garnish.spec.ts` holds
both.

| Line | Tics |
|---|---|
| Bulbasaur | Calls a nap "photosynthesizing" · rates plans as "sunny" or "overcast" · points with a vine, aggressively |
| Charmander | "My tail says yes" (the flame as a mood gauge) · checks the sky for rain before any brag |
| Squirtle | "Cool. Cool cool cool." when it isn't · "I'm in my shell. Keep talking." to end an argument |
| Pikachu | Cheeks crackle *(crackle)* when lying · stores spare jolts "for emergencies, and Anthony" |
| Chikorita | Judges everything by smell: "That plan smells like wet bark" · waves its leaf to get the floor |
| Cyndaquil | Back flares *(fwoomp)* when startled, mid-sentence · apologizes to whatever it singed |
| Totodile | Bites a thing to test it: "Tested it. Bit it. It's real." · celebrates with a little dance |
| Treecko | Chews a twig · "Whatever. …Not whatever. It matters." |
| Torchic | "I'm on fire. Figuratively. Also literally, a bit." · puffs up to look taller |
| Mudkip | "My fin's tingling" before anything bad · would rather be in the mud, and says so |
| Turtwig | "Give it a season." on anything urgent · offers the shrub on its back as shade, unasked |
| Chimchar | "Bet you can't" dares · rear flame flares up when it's showing off |
| Piplup | "Excuse you." · "I am NOT cute. I am dignified." (the anime's Piplup pride) |
| Shinx | "I can see through that." (Luxray's x-ray eyes, aspirational) · sparks its mane to look bigger |
| Riolu | "Your aura says otherwise." · goes quiet and closes its eyes to "listen" to a room |
| Phanpy | "Rolling!" in place of walking anywhere · sprays from its trunk to make a point |

`partner-registry.ts` offers 14 more partner species outside these lines.
Their tics (§7 R10, 2026-12-20) are below. None is keyed yet: they have no
starter line, so a variant would be keyed by the species itself, and the
pipeline already reads that. A Psyduck or Munchlax partner standing beside
the NPC of the same species is fine, but their tics must not match (§4, §5),
so the Psyduck partner never says "Cultivate." or holds its head, and the
Munchlax partner never ups a best-of-N.

| Species | Tics |
|---|---|
| Vulpix | "Warm enough?" fussing over everybody's temperature · tucks its tails around anything it means to keep |
| Meowth | "Pay Day!" whenever something shiny turns up · polishes the coin on its forehead before a hard choice. Never praises itself: that is Persian's |
| Psyduck | "Hold on, it's coming back to me." · blinks slowly, then is suddenly right about everything (the headache's psychic burst, without the headache) |
| Machop | "That's a warm-up." about any hard job · offers to carry things nobody asked to have carried |
| Cubone | "I'm fine under here." about its skull helmet when it isn't, kept light · knocks twice on the helmet for luck. Never leans on or sweeps with its bone: Marowak's |
| Eevee | "Could go either way." about everything (eight evolutions' worth of options) · borrows a friend's habit for a day |
| Skitty | Chases its own tail mid-sentence (the dex's Skitty) · "Ooh, what's that?" derails a plan |
| Munchlax | "Is that edible? Asking for me." · keeps a snack in its fur for emergencies (the dex's Munchlax hides food in its fur) |
| Snivy | "Acceptable." as its highest praise · folds its vines and waits for you to catch up. Unimpressed, never proud: pride is Piplup's |
| Tepig | "Let's charge it!" at any problem, head-first · snorts a little puff of embers when it laughs |
| Oshawott | Draws its scalchop like a sword at every surprise · "I had that." after something saved it (the anime's Oshawott bravado) |
| Axew | "They grow back." about any loss, cheerfully (its tusks regrow, dex) · polishes its tusks on anything flat before a fight |
| Fennekin | "Hot take:" before every opinion · vents warm air from its ears when flustered (dex). No twig: that is Treecko's |
| Froakie | "Relax. I'm relaxed." while plainly on alert (the dex's carefree look over a watchful frog) · flicks a froth bubble at whatever it is ignoring |

## §3 Act 1 story cast

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines | Contradicted by / missing |
|---|---|---|---|---|---|---|---|
| **Bidoof** (gang leader, Tiny Woods boss) | Menacing, ineffective, loyal past reason | To be taken seriously, and to *invest* | Meltan, for copying the bit (Act 6, doc 20 §4.2) | Carries its life savings into battle, just in case | Gives everyone a **business title**: "business associate", "my partner in commerce" | "PREPARE TO— oh. It's my business associate. Hello, associate." · "The fund is up four Poké. I found them. That's growth." | The boss uses the shared `story.guardian.*` template, which has no Bidoof voice before the outro. `bidoof-business-partner` was gated on `take`, though the partnership only exists after `refuse`. Fixed 2026-11-18: it fires on `refuse`, and `bidoof-savings-taken` is the `take` branch (§7 R1). Since 2026-12-20 its first battle says `intro.2`, `snap.4` and `snap.5` its own way ("SILENCE, unsolicited associate!"), so the title is planted before the outro (`BIDOOF_GUARDIAN_VOICE`, §7 R4) |
| **Mewtwo** (Western Cave's Keeper; Lugia is the act finale) | Cold, exact, curious despite itself | To learn whether a summons is ever worth its price | Its makers, every face, and whoever "called" the hero | Hovers just off the floor and never sits | **"Interesting."** as the full reply to anything it didn't predict | "You brought a bag of apples to a duel. …Interesting." · "I counted your steps. You took the scared ones twice." | ~~`story.act1.mewtwo.hook.1` "small one" is Whiscash's (§6 C4).~~ Fixed. "Did it just give us homework?" (`mewtwo.after.1`) is the partner's, and it's good |
| **Lugia** (Refrain-keeper) | Ancient, grieving guardian, half-asleep | The sea to remember it is the sea | Noise: anything that walks loudly over water | Hums under every line, even angry ones | Names things **by their song**: "your song", "the sea's Refrain", "a small song walking" | "Your song is very loud for its size." · "Hush. The water is on the second verse." | ~~`lugia.aftermath.6` "…Listen." is Tyranitar's (§6 C5).~~ Fixed: that line is now the Partner's act-closing line. The rest fits. No jokes in its scene, under doc 13 §12 rule 7 |
| **Alakazam** (Team Alakazam leader) | Cryptic celebrity who leaves mid-scene | To find where the Silence starts | Being asked to explain, and Charizard's volume | Stirs tea with a floating spoon while it talks (it has five more) | **Speaks in haiku** (doc 13 §12, cast voice notes; #5072 R33). **Leaves.** Every scene ends "Time to go." and a flash | "That forest has gone quiet. Quieter than a forest should be. …Time to go." · "Questions are for teams with time. Time to go." | Nothing. `story.act1.alakazam.*` is already in voice |
| **Charizard** (Team Alakazam muscle) | Hothead who wants a real fight | A dungeon worth the flight | Being hauled to "BEGINNER" places, and Tyranitar's shushing | Tail flame flares when it's ignored | Shouts **the scary word back as a question**: "SPREADS?!" | "BEGINNER woods? You flew me here for BEGINNER woods?" · "Hold on, 'silence'?! Silence is a SOUND now?!" | Nothing. `walk.2` and `meet.4` are its two lines and both land |
| **Tyranitar** (Team Alakazam anchor) | The dry witness, built like a cliff | Birdsong. It likes birds. It won't say so | Chatter, Charizard's most of all | Leaves a little sand wherever it stood | **Two-word sentences.** "Quiet. Listen." | "Quiet. Birds." · "No. Walk." | ~~Lugia borrows "Listen." (§6 C5)~~ Fixed |
| **Whismur** (quest giver, band 1) | Timid little sibling-minder with a hidden siren | Its sibling home, and then never to lose them again | The Bidoof gang, for being rowdy near the woods | Whispers, then an UPROAR slips out (PMD's Whismur move) | **Stammer, then a capital-letter burst**: "M-m-my sibling is LOST" | "Th-thank you so much. THANK YOU. Sorry. Thank you." · "I-it fell in the frost. Something SHINY. S-sorry." | At the audit snapshot, quest text was inline English; #845 has since keyed it. Both land since 2026-12-20 (§7 R7): a stammer and a capital burst in every line of `whismur-lost-sibling` and `whismur-frosty-echo` (katakana in ja, the script's shout) |
| **Magnemite** (Officer Magnezone Squad) | Bureaucratic justice robot | Team Rascal's file closed, with signatures | Team Rascal, on paper only. It would take a hit for Nib and deny it | Reports everything as a ratio | **BZZT bookends**: "BZZT. … BZZT." | "BZZT. Outlaw ratio: one. Ideal ratio: zero. BZZT." · "BZZT. The file remains OPEN. BZZT." | Quest text keyed by #845 after the audit; voice follow-up remains (§7 R7) |
| **Torchic** (escort client, band 1) | Eager fledgling, all hype | To stand on Mt. Blaze's summit | Being called "chick" (it is a chick) | Struts when nervous | **Hedges every promise with "…Much."** | "I won't slow you down. …Much." · "I'm not scared of the cinders. …Much." | Since 2026-12-20 every promise in `torchic-blaze-walk` ends "…Much." (§7 R7). Keep the hedge apart from the Torchic **partner's** "figuratively" bit |

## §4 Station NPCs (`HUB_CAST`, `hub-chatter.ts:72`)

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines | Contradicted by / missing |
|---|---|---|---|---|---|---|---|
| **Kecleon, green** (`shop`, provisions) | Loud, cheerful grief-itemizer | His brother to stop underselling Oran Berries | His brother. Daily | Changes color when a customer haggles (PMD's Kecleon tell) | **Says the price twice**: "Eighty. …Eighty." | "That's eighty. Eighty. Not seventy-five, whatever *he* says." · "MARKET DAY! Everything eighty! As usual! But LOUDER!" | Nothing. (`square.post.hint` borrowed Manaphy's "properly" until 2026-11-18, §6 C3; it says the price twice now) |
| **Kecleon, purple** (`tmshop`, TMs) | Dry family intellectual | To be asked a question he can't answer | "Berry populism" | Reads the TM label before he sells it, every time | **"A ___ is a decision."** aphorisms | "A TM is a decision. A berry is a snack." · "Nobody thinks about that. I think about that." | Nothing |
| **Kecleon, stones** (`megashop`) | Strongman of the family | Someone strong enough to carry a stone out | His brothers, who can't lift his stock | Flexes after every sale | **"Very rare, very heavy."** about everything | "Mega Stone. Very rare, very heavy. Lift with the knees." · "A berry? Very rare? No. Very heavy? No. Next." | Nothing. Three lines since 2026-12-20 (`kecleon-stones.3`: "A berry? Very rare? No. Very heavy? No. Next.", §7 R5) |
| **Sudowoodo** (`wareshop`; the Kecleon cousin's counter until the owner's 2026-10-13 call, and on the player's base since 2026-11-21, a map with no chatter, so none of his lines plays today) | A shopkeeper who is very obviously a tree, and insists | To be taken for a real tree | Anybody who tries to water him | Freezes mid-sentence when looked at (the dex's Sudowoodo, holding still as a tree) | **"…Rustle."**, blamed on the wind | "…Rustle. That was the wind." · "…Rustle. Wind again. Please put the watering can down." | Nothing. `sudowoodo-tree` has three lines since 2026-12-20 (§7 R5). The cousin's "I remember Tuesday" left with him; `kecleon-rugs` went with the stall |
| **Kangaskhan** (`storage`) | Warm, absolute, professionally discreet | Nothing. She has everything | Nobody, which unnerves the town | Keeps the thing you need in her pouch before you ask | **"Third shelf."** and the one-syllable **"Mm."** | "Third shelf. It has always been the third shelf." · "Mm." | Her storage notices said "dear", Chansey's tic, until 2026-11-18 (§6 C1): `storage.notice.vaultFull`, `storage.notice.bagFull`, `bag.sticky.cantDeposit` and `square.charter.5` are "Mm."/shelf lines now. As the fallback witness she names Team Alakazam her way since 2026-12-20: "Mm. Team Alakazam. Gold rank. Their file is on the top shelf." (`act1.alakazam.react.storage`, §7 R8) |
| **Chansey** (`team`, the Register) | Bureaucratic sincerity, amplified | Your paperwork. Correct | Teams who renumber their roster mid-week | Hands you a carbon copy of everything, including this | **"Form ___, dear."** Every form has a number, and "dear" is hers alone | "Form 4-B, dear. You did it. I'd like a second one." · "You renumbered. Mid-week. I'm not angry, dear. I'm filing." | `square.plot.soon` ran to six sentences (owner's never-verbose rule) and is two since 2026-12-20 (§7 R5). `bidoof-handed-back.3` said the partner's "I decided." until 2026-11-18; it is "Form 12-C, dear: a credit. Filed." now (§6 C6) |
| **Persian** (`bank`) | Silken contempt, quietly competent | The guild solvent, and credit for it | Ampharos's lamp theology, Chansey's filing | Grooms a paw while you count your coins | **Congratulates himself**: "…Yes. I thought of that myself." | "Interest is the world remembering it lent you something. …Mine." · "The lamps are an expense. A *lovely* expense. Still an expense." | As the last fallback witness he says `act1.alakazam.react.bank` since 2026-12-20: "Gold rank, and they bank with me. …Yes. I arranged that myself." (§7 R8) |
| **Wobbuffet** (`quiz`) | Asks, never answers | To be asked who *he* is | Xatu, professionally: "he *tells* them" | Salutes before every question (PMD's "Wobbuffet!") | **Ends on a question, even when it shouldn't** | "Who are you? …That's not rhetorical. It's the job." · "Xatu tells them? Then what's left to ask?" | Nothing. Every `wobbuffet-job` and `wobbuffet-unasked` line ends on a question since 2026-12-20 (§7 R5) |
| **Chimecho** (`party`, Play Together) | Roll-caller. Chimecho runs the team assembly in Explorers | Every slip handed back by morning | Persian's ledger-for-the-ledger | Chimes softly when it counts heads | **Counts aloud**: "One, two, three, four. Good." | "Four names out. Four names back. Lovely sound, that." · "Three back. …I'll wait." | `bidoof-business-partner.1` puts Bidoof's catchphrase in its mouth (§7 R1, fixed 2026-11-03). It never jokes about bells, and only chimes when nervous. **Story role (doc 68 §1.1): "Chime", the first campaign's betrayer**, bound to Pecharunt by a mochi; the counting and the kindness are both real. Zangoose keeps the post while it is gone in Act 3 |
| **Munchlax** (`yard`) | Delighted, competitive, a terrible liar | A rematch with anyone who has beaten him | Nobody. That is the joke (doc 20 §4.1). For the gate, his stand-in is **the fence**, which "cheats" | Eats the prize mid-ceremony (PMD's Munchlax appetite) | **Escalates best-of-N**: "Best of three. Best of five. Best of *lunch*." | "The fence won again. The fence cheats." · "Best of three? Best of seven. I'm warming up." | `munchlax-fence` lands the fence since 2026-12-20 ("The fence cheats. Best of five, fence.", §7 R5). "No reason." in `munchlax-tell.2` is fine, being his own |
| **Manaphy** (`spring`) | Tiny, imperious, genuinely ancient | To be taken seriously at its height | Being picked up. Croagunk did it once | Stands on a reed to be taller | **"Properly."** Approach properly, fish properly | "You may approach. Properly. That was not properly." · "The pond is mine. Older. Properly older." | Nothing. (Kecleon's `square.post.hint` said "properly" until 2026-11-18, §6 C3) |
| **Ampharos** (`guild`, the Lampkeeper; since 2026-11-22 behind his own counter, `counter-lampkeepers`, at the Ampharos-shaped south-east house v5's art draws for his guild, `guild-ampharos`, (760,479); he stood on the crossroads before. Team Alakazam's scene ends on his desk to point new players at it) | Slow, apologetic, immovable | The founding ledger back (Act 1 gets it) | Persian: "an operating expense" | Tail lamp flickers when he's embarrassed | **"…I'll get there."** Slow ellipsis openers | "…I'll get there. Slowly. Correctly. With lamps." · "Forty a month. It's a list, Persian. It's forty names." | Nothing. (`act1.guild.closed.1` "Mm. New faces." and `square.charter.1` "— mm." borrowed Kangaskhan's "Mm." until 2026-11-18, §6 C1; both open on his ellipsis now) |
| **Sentret, the guild clerk** (`clerk`, the guild hall's floor in front of the left board, `guild-hall-stations.ts`, since 2026-12-13; the induction's clerk, `guild-induction-cutscene.ts`. Runs Sentry Duty at the gate with Loudred, doc 87 §3.2 and §5. Not the west road's Sentret in §5, the self-appointed lookout: this one is paid for it) | Sincere desk clerk who also keeps the gate | Every form back, signed, in ink | Loudred, who shouts each visitor's name before it is written down | Stamps forms with a thump of its tail on the floor (the dex's lookout, warning others by hitting the ground with its tail) | **"The pen comes back."** Every pen always does | "Form R-1, form R-2, and a pen. The pen comes back." · "Loudred shouted it before I wrote it down. Again. The pen comes back." | Forms are shared ground with Chansey, so "dear" stays off Sentret's lines and the pen stays off Chansey's. The induction's `act1.guild.forms.2` plants the pen; the hall's greetings (`story.district.guildHall.clerk.greeting.*`) and Sentry Duty's lines (`story.sentry_duty.sentret.*`) end on it. The grudge lands in `greeting.3` |
| **Pelipper, the postmaster** (`postmaster`, the Pelipper Post Office's left window behind the Guild Grounds' Pelipper door, `post-office-stations.ts`, since 2026-12-16; the Landing's `post` counter before, doc 87 §2. He still flies the sea route) | Postal regulation made flesh | The mail correct, more than delivered | Rascal's unlicensed mailbox, leaves posing as stamps | Stores outgoing mail in its bill | **Cites the regulation**: "Regulation 7-C." | "That is a leaf. Regulation 7-C. A very good leaf." · "Delivered late but correct beats on time and wrong. 7-C." | Nothing. With the sorter he is dry about the job and fond of his coworker, never mean to the player (owner, doc 87 §2.3). His walk-ups are `story.district.postOffice.postmaster.*` and `story.square.post.return.1` |
| **Pelipper, the sorter** (`sorter`, the post office's right window, `post-office-stations.ts`, since 2026-12-16, doc 87 §2.3; new. Opens the Trade Post on the Vault; the postmaster opens it on the Market) | Tired coworker who has made peace with the job, mostly | The end of the shift, and a different straw bed to sit in | The mailbags, which are never empty | Splits the room down the middle with the postmaster so they only have to talk at lunch, and talks anyway | **Counts down to the end of the shift**: "Three hours, forty minutes." The count sometimes goes up | "By one of us. It doesn't say which. It doesn't say awake." · "Guild's down the stairs by Ampharos. Bright. Loud. Inspiring. We're up here. With the bags." | Nothing. A two-line exchange with the postmaster on some walk-ups (`POST_OFFICE_TURNS`), and one line in the post intro (`story.square.post.intro.sorter`). The countdown collides with nobody in §6: Chimecho counts heads, not hours |
| **Marowak** (`dojo`) | Gruff old sensei | Training done slowly, and a full honor wall | Munchlax's yard, for handing out tickets for winning | Leans on his bone and sweeps with it too | **Bows, out loud**: "Come in, bow." | "Come in, bow. Pick somebody. Go out, bow." · "We don't give prizes. The bow is the prize. Bow." | Nothing. (`marowak-bow.2` said "Notice the difference." until 2026-11-18, §6 C2; it ends on a bow now) |
| **Whiscash** (`pond`) | Rambling old storyteller | His six lost lines back | Manaphy: "Water that only glows has never held a secret" | Predicts earthquakes, wrongly, with confidence (Whiscash's dex flavor) | **"Ho ho."** and calls everyone **"small one"** | "Ho ho. The ground will shake Tuesday, small one. It won't. But it might." · "Ho ho. A spring. Cute." | Mewtwo's "small one" (§6 C4) |

## §5 The square townsfolk (`square-pois.ts:84-205`) and the two the owner is adding

The square's eight townsfolk each have three lines of scenery. Most never
landed their want or grudge; since 2026-12-20 one line each does, with its
tic (§7 R6), and Smeargle's two earnest lines are re-voiced.

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines | Contradicted by / missing |
|---|---|---|---|---|---|---|---|
| **Lotad** (river) | Laid-back drifter | Another pie to fall off the bridge | Buizel, whose laps make waves | Wears whatever lands on its lily pad as a hat | **"It's a living."** | "An apple landed on me today. Wearing it. It's a living." · "Buizel did laps again. I went upstream. Without trying. It's a living." | Nothing. `lotad.2` lands the want ("I'm waiting for another. It's a living.") since 2026-12-20. The grudge has no line yet |
| **Sentret** (west road) | Self-appointed lookout | To beat the Kecleon brothers to opening, once | The Kecleon brothers, for getting up earlier | Stands on its tail to see further (Sentret's dex habit) | **"Nothing gets past me! …Except ___."** | "Nothing gets past me! …Except mornings." · "Kecleon was open before me AGAIN. Does he sleep in the shop?" | `sentret.2` lands both since 2026-12-20 ("…Except the Kecleon brothers."). `sentret.3` (the west road) is narration, not character, and stays: it points at the road |
| **Starly** (north fence) | Excitable flock-of-one | To perch in the walled grove | Whoever made the no-perching rule | Counts everybody hurrying, out loud | **"Chirp! Sorry. Habit."** | "Seventeen hurrying, two strolling. Chirp! Sorry. Habit." · "No perching in the grove. I'd like a word with the rule." | `starly.2` lands both since 2026-12-20 ("I'd like a word with the rule."). `starly.1` is scenery |
| **Pachirisu** (north road) | Gossip with a leaky memory | The best gossip, first | The Guild Grounds lot, for being "SO serious" | Buries acorns and forgets them, so they're a present every time | **"Did you hear?"** | "Did you hear? Somebody on the Grounds SMILED. Once." · "Did you hear? I found an acorn. Mine. Surprise!" | Nothing. The best-voiced of the eight |
| **Buizel** (hedge) | Sporty, lazy about it | A race | The town, for liking its moat calm | Inflates its flotation sac when it's bragging | **"I'd ___, but I just ate."** | "I'd race you, but I just ate. Tomorrow. I'll eat less." · "They said no laps in the moat. I did one. Spiritually." | `buizel.2` lands the grudge since 2026-12-20 ("I'd make some waves about it, but I just ate."). `buizel.3` (the Register reminder) is a tutorial, not him |
| **Smeargle** (look studio, owner playtest 2026-11-21: since 2026-11-22 the `studio` counter on the Guild Grounds' stall row, PMDO's swap stall, between Electivire and Voltorb's dome. It was the counter of the Ampharos-shaped house in the square, drawn for the guild: `records/handoffs/2026-11-22-smeargle-building.md`) | Dramatic painter | To paint dusk before it ends | Xatu, who stares back while being painted | Tail tip changes color with its mood | **Signs everything**: "— signed, Smeargle." | "Xatu blinked. Ruined it. Third canvas today. — signed, Smeargle." · "This is you. It's a smudge. Smudges are honest. — signed, Smeargle." | His old three lines are idle chatter now (`story.chatter.smeargle-*`). `dusk` lands the want since 2026-12-20 (eleven minutes of gold; he needs twelve) and `brushstrokes` is re-voiced and signed. `[E]` is his studio greeting (`story.district.north.studio.greeting.*`), then Edit look |
| **Jigglypuff** (south plaza) | Diva who only sings | An audience that stays awake | Everyone who falls asleep (everyone; PMD's Sing) | Draws on sleepers' faces (the anime's marker) | **Only ♪.** `[E]` gets a note emote. It never speaks | ♪ · ♪! *(angrier)* | Nothing. Keep it wordless |
| **Shroomish** (under the hedge) | Damp-loving homebody | Rain, always rain | Sunny days, and anyone who steps without looking | Puffs spores when startled | **"Just don't step on me!"** | "Lovely and damp today. Just don't step on me!" · "Sun again. Rude. Just don't step on me!" | `shroomish.2` lands both since 2026-12-20 ("Sun again. Rude. The forest down south gets all the rain.") |
| **The Anthony-hater** (new, per its ticket) | Petty grudge-holder, the partner's ally in the bit | To meet whoever is Anthony (and then not) | **Anthony.** Never explained, same as the partner | Squints at every new arrival | **"We don't say that name here."** | "You've got an Anthony face. …No offense. Mostly offense." · "Someone said 'Anthony' at the shop. We don't say that name here. I left." | Provisional. Its ticket was not readable from this run (no `gh` access), so species and placement come from that ticket. Rule: nobody ever explains Anthony |
| **Psyduck, the cultivator** (#2010) | Cryptic cultivation teacher with a permanent headache | Patient self-improvement, then a circle of students | Boasting without practice, weeds, and Pachirisu's acorns | Treats seeds, an empty cup and his headache as lessons; students nod before they understand | **“Cultivate.”** An instruction that outlasts the headache | “The patient root can split the boastful stone.” · “The master who stops learning becomes a fence.” | Plain sprite dialogue is authored; detective hat + wine-glass art remains a separate operator deliverable. Two students appear after guild induction; a verified shiny student joins after Act 1. A Psyduck Partner keeps the shared Partner voice |

## §6 Tic collisions shipping today

_Checked 2026-11-03 against `public/i18n/en.json`: C4 and C5 are fixed
(`act1.mewtwo.hook.1` has no "small one"; `act1.lugia.aftermath.6` is the
Partner's line and has no "Listen."). C1, C2, C3 and C6 were fixed on
2026-11-18 (§7 R1–R3), so none of the six ships today; the table is kept
as the record of what each owner keeps._

| | Tic | Owner (keeps it) | Borrowed by (rewrite) |
|---|---|---|---|
| ~~C1~~ fixed | "dear" / "Mm." | Chansey ("dear"), Kangaskhan ("Mm.") | Kangaskhan says "dear" in `storage.notice.vaultFull`, `storage.notice.bagFull`, `bag.sticky.cantDeposit` and `square.charter.5`. Ampharos says "Mm." in `act1.guild.closed.1` and `square.charter.1` |
| ~~C2~~ fixed | "Notice the difference." | Kecleon, wares (`kecleon-rugs.2`) | Marowak (`marowak-bow.2`) |
| ~~C3~~ fixed | "properly" | Manaphy | Kecleon, green (`square.post.hint`) |
| ~~C4~~ fixed | "small one" | Whiscash (`square.pond.closed`, `pond.unlock.1`, `pond.unlock.5`) | Mewtwo (`act1.mewtwo.hook.1`) |
| ~~C5~~ fixed | "Listen." | Tyranitar (`act1.alakazam.walk.3`) | Lugia (`act1.lugia.aftermath.6`) |
| ~~C6~~ fixed | "I decided" | The partner (`act1.bell.close.1`) | Chansey (`chatter.bidoof-handed-back.3`) |

## §7 Lines to rewrite

Each item is one ticket. Every one is i18n-only (en.json, with es and ja kept
in step) unless it says otherwise.

- **R1. Bidoof ripple gating and voice.** _(Done 2026-11-18: the gate is
  `refuse`; `bidoof-savings-taken` (Persian and green Kecleon) is the `take`
  entry; Chimecho's line was fixed on 2026-11-03; `bidoof-handed-back.3` is
  "Form 12-C, dear: a credit. Filed.")_ `bidoof-business-partner` required
  `bidoof-savings = take`, but the Bidoof only becomes a "business associate"
  after `refuse` (`act1.bidoof.outro.refuse.*`). Flip the gate in
  `hub-chatter.ts` and give the `take` branch its own entry (the town
  noticing you robbed a Bidoof). Move "it's the business partner!" out of
  Chimecho's mouth, because it's the Bidoof's own line, and give C6's
  "I decided." in `bidoof-handed-back.3` a Chansey word ("Filed."). Config
  plus i18n.
- **R2. Kangaskhan and Chansey untangled (C1).** _(Done 2026-11-18.)_ Re-voice the four
  Kangaskhan "dear" lines as "Third shelf"/"Mm." Kangaskhan (for example
  `vaultFull`: "Full. Rank up, and I'll find another shelf."), and Ampharos's
  two "Mm."s as "…I'll get there."
- **R3. Small collisions (C2–C5; C4 and C5 done by 2026-11-03, C2 and C3 on 2026-11-18).** `marowak-bow.2` → a bow line,
  `square.post.hint` → a price-twice line, `act1.mewtwo.hook.1` drops "small
  one", and `act1.lugia.aftermath.6` loses "Listen." in favor of a song line.
  Keep Lugia's grief intact (no jokes).
- **R4. Bidoof's own boss voice.** _(Done 2026-12-20: `BIDOOF_GUARDIAN_VOICE`
  in `guardian-voices.config.ts`, three slots, `intro.2`, `snap.4` and
  `snap.5`, on the first battle only. The joke still plays straight: the
  template's catchphrases and the whole outro stay the template's, and the
  revisit is the plain short template.)_ The Tiny Woods boss spoke the
  shared `story.guardian.*` template. Add Bidoof-only siblings for
  `guardian.intro` and `guardian.snap` so the "business associate" tic is
  planted before the outro pays it off. The template stays shared for the
  other 103 bosses (doc 15: "deliberately NOT an act namespace").
- **R5. Station cast pass.** _(Done 2026-12-20. The wares keeper is
  Sudowoodo now, §4, so his `sudowoodo-tree` took the third line; the fence
  line is its own entry, `munchlax-fence`.)_ Wobbuffet ends on a question
  (`wobbuffet-job`, `wobbuffet-unasked`). Munchlax gets one fence line. Add a
  third line each for stones and wares Kecleon. Cut Chansey's
  `square.plot.soon` to two sentences.
- **R6. Square townsfolk land their want and grudge.** _(Done 2026-12-20:
  `lotad.2`, `sentret.2`, `starly.2`, `buizel.2`, `shroomish.2`, and
  Smeargle's `smeargle-dusk` and `smeargle-brushstrokes`. Each rewrite kept
  its line's scenery; the lines that point somewhere stay as they were.)_
  Rewrite one of each
  townsfolk's three lines (Lotad, Sentret, Starly, Buizel, Smeargle,
  Shroomish) so it lands the row's want or grudge with its tic. The scenery
  lines that remain should be re-voiced, not deleted. Smeargle's two earnest
  lines go first.
- **R7. Quest-giver voice follow-up.** _(Done 2026-12-20.)_ The audited inline-English dialogue
  was moved to `story.quest.<id>.*` in all three packs by #845 on
  2026-10-13. Do not repeat that migration. Land the remaining tics in the
  existing keys: Whismur's capital burst and Torchic's "…Much." on every
  promise. Keep all three packs in step and run `validate:story-keys`.
- **R8. Team Alakazam witness fallback.** _(Done 2026-12-20: `react.storage`
  and `react.bank`, picked by `WITNESSES`. `after.1` had gone to the Partner
  on 2026-11-03, so it needed no variant.)_ `act1.alakazam.react.1` (a
  starstruck fan) and `after.1` (the guest book) are written for Chansey, but
  `WITNESSES` falls back to Kangaskhan and then Persian when she isn't
  standing there. The cutscene's comment calls them "a clerk's lines, not
  hers", which was true before the cast had tics. It stops being true once
  "Mm." is all Kangaskhan says. Add `.storage` and `.bank` variants ("Mm." and
  a Persian appraisal of their gold rank) and pick by witness.
- **R9. Partner garnish, first batch.** _(Done 2026-12-20: 32 rows, each
  line on two of the three beats; the Tiny Woods line is the coach's
  `act1.tutorial.tips.enemy-near`, every variant keeping the whole tip. The
  key became `<key>_species_<slug>` (§2), and `partnerVariantKeys` falls back
  from an evolved partner to its line's starter.)_ Add `species_<slug>` overrides for
  the 16 lines in §2.1 on three beats: `act1.guild.board.1`,
  `act1.mewtwo.after.1` and one Tiny Woods line. That's 48 rows at most, and
  the scene plays identically without them (doc 13 §13). Needs the
  per-species fallback lookup if the dialog pipeline doesn't do it yet.
- **R10. Tics for the 14 off-line partner species.** _(Done 2026-12-20, §2.1.)_ Extend §2.1 for Vulpix,
  Meowth, Psyduck, Machop, Cubone, Eevee, Skitty, Munchlax, Snivy, Tepig,
  Oshawott, Axew, Fennekin and Froakie. Docs only. They must not collide with
  §4 and §5 (Psyduck's "…ow", Munchlax's best-of-N).
- **R11. The two new townsfolk.** The Anthony-hater and the cultivator
  Psyduck are built to their §5 rows by their own tickets. Those tickets
  should correct the rows here if they decided differently.

## Open items

R1 to R10 are done (§7), and with them every §6 collision. Checked against
`public/i18n/en.json` on 2026-12-20.

- #2010 done: the cultivator Psyduck's sprite dialogue and students (§5).
- none (proposed as a fleet ticket by job 10667) The cultivator Psyduck's
  detective hat and wine-glass art, which §5 leaves as a separate operator
  deliverable.
- none (owned by the i18n translation-state pass) The es and ja strings of
  the keys re-voiced on 2026-11-18 are stale until a translation pass (status
  note); `pnpm run i18n:state -- --report` counts them.
- none (found by job 10819, not yet a ticket) `story.square.plot.closed` has
  Chansey say "properly", Manaphy's tic (§4, §6 C3), so it wants a Form line
  instead.
- none (found by job 10819, not yet a ticket) Lotad's grudge (Buizel) still
  has no line (§5), and the R10 tics in §2.1 are unkeyed: a second garnish
  batch would key them by species.
