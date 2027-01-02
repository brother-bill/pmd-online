# Real recordings for the place sounds

The owner, 2026-12-30: "all the water and wind ambience sounds AI generated
and awful". The beach and its fishing lake already have a real recording.
This is the list for the other 18 loops in
`src/app/core/services/ambience/ambience-registry.ts`: for each place the
recording found, its author and license, what was cut from it, and what it
does not have. Nothing here is in the game or uploaded: the owner listens
first.

The loops, old beside new, are on a page the maintainers keep with the
private records: `records/pmd-online/review/place-sounds/index.html`. The
script that cut them is beside it (`build.py`).

`pond-lake`, named in the request, is no longer in the registry: the lake
plays the beach's waves since 2026-12-30.

## How they were made

- Every layer is a cut of a field recording, filtered, leveled and looped.
  Nothing is generated. Two things are more than a cut: the World Abyss wind
  is played backwards, and six places lay two or three recordings together.
- Each loop runs 63 to 114 seconds and its end is cross-faded into its own
  beginning, so it repeats without a seam.
- All 18 are at -27 LUFS, 2 dB below most of the old ones. The game lowers a
  loop to 0.3 (10.5 dB) under music, and the story's tracks measure -12 to
  -17 LUFS, so in play a loop sits 21 to 26 dB under its track. The beach's
  waves, which the owner set by ear, sit about 23 dB under theirs.
- They were checked by measurement, not by ear: spectrograms, and a sound
  classifier (PANNs CNN14) looking for speech, traffic, music and aircraft.
  The classifier often calls plain wind "vehicle", so a far-off road under
  one of the winds can only be ruled out by listening.

## Licenses

- **CC0 1.0** and **CC BY** (3.0 here): as on the source page. CC BY needs
  the credit line given below, on the Credits screen.
- **Public Domain Mark 1.0**: the public-domain choice on radio aporee, the
  field-recording map whose files the Internet Archive hosts. The
  recordists upload their own recordings there and pick it themselves. It is
  a statement that the work is free of copyright, not a signed waiver like
  CC0. No credit is required; crediting them anyway is the polite thing.
- Left out: anything non-commercial or share-alike, and the BBC archive,
  whose free license is for personal and educational use.
- The Freesound loops are cut from the site's public high-quality preview
  (about 192 kbps), because the original file needs a login.

## The places

### Summit wind (`summit-wind`)

The Vast Ice Mountain summit. Nothing plays it today. Wind at 130 km/h on a bare summit, gusts rising and falling.

- [Gargo mount](https://archive.org/details/aporee_31814_36541) by Vincent Duseigne, CC BY 3.0. Used: 5.5 to 82 s.
- Credit line: "Gargo mount" by Vincent Duseigne, <https://archive.org/details/aporee_31814_36541>, licensed under CC BY 3.0 (<https://creativecommons.org/licenses/by/3.0/>). Cut, filtered and looped for this game.
- Missing: No snow hiss in it: a wind recording only.

### Clocks out of step (`clocks-out-of-step`)

The square skipping (Act 3) and Temporal Tower. The ticking of two clock shops, one laid faintly under the other, with no chimes.

- [Antique Clock Shop (The Sunken Hum Broadcast 345)](https://archive.org/details/aporee_23777_27628) by Natalia Beylis, Public Domain Mark 1.0. Used: 2.5 to 17.5 s, 26 to 41.5 s and 49.5 to 84 s, joined, between its chimes and beeps.
- [Uhrmacher Wunderlich, Three o'clock](https://archive.org/details/aporee_34264_39391) by LIGNA, Public Domain Mark 1.0. Used: 18 to 83.5 s, 12 dB lower.
- Missing: nothing the place needs.

### Halfturn river (`halfturn-river`)

Halfturn, where the ferry arrives before it leaves (Act 3). A shallow river gurgling, wide and steady.

- [River Lowther, water gurgling in shallow river](https://archive.org/details/aporee_57001_65198) by Justin Bennett, Public Domain Mark 1.0. Used: 4 to 120 s.
- Missing: No ferry bell, and no second stream running the other way: one river, one direction.

### Spacial Rift (`spacial-rift`)

Palkia (Act 3). Wind singing one low, hollow note in an old ski-lift tube on a Bolivian mountain.

- [Chacaltaya, wind singing in an old tube on the top of the mountain](https://archive.org/details/aporee_41780_47631) by Felix Blume, Public Domain Mark 1.0. Used: 130 to 212 s.
- Missing: No tearing cloth. This is the most note-like loop of the set, so check it against the music.

### World Abyss, backwards wind (`abyss-backwards-wind`)

Giratina (Act 3). Wind moaning through an empty entrance hall, played backwards.

- [Wind blowing in a resonant space](https://archive.org/details/aporee_26500_30591) by Carlos Santos, Public Domain Mark 1.0. Used: 4 to 112 s, reversed.
- Missing: nothing the place needs.

### The Nightmare, sleepers (`nightmare-sleepers`)

Cresselia (Act 3). Three sleepers breathing and lightly snoring out of time, one left, one right, one farther off.

- [snoreing.mp3](https://freesound.org/people/milton./sounds/244459/) by milton., CC0 1.0. Used: 3 to 103 s, left.
- [Friend Snoring in Tent after Vino](https://archive.org/details/aporee_30106_34621) by Sylvia Shale, CC BY 3.0. Used: 100 to 200 s, right, 7 dB lower.
- [snoring gently](https://archive.org/details/aporee_41749_47600) by zvukac, Public Domain Mark 1.0. Used: 168 to 268 s, 4 dB lower.
- Credit line: "Friend Snoring in Tent after Vino" by Sylvia Shale, <https://archive.org/details/aporee_30106_34621>, licensed under CC BY 3.0 (<https://creativecommons.org/licenses/by/3.0/>). Cut, filtered and looped for this game.
- Missing: Snoring, not silent breath, and three people, not a dozen. No dream murmur.

### Crater rumble (`crater-rumble`)

Darkrai, Dark Crater (Act 3). A live volcano from the edge of its crater at night: rumble and soft bursts.

- [Volcano Mount Yasur, Tanna Island](https://archive.org/details/aporee_58757_67414) by Felix Blume, Public Domain Mark 1.0. Used: 80 to 172 s, the bursts evened out.
- Missing: The bursts come when they come: no slow heartbeat.

### Plateau wind (`plateau-wind`)

Arceus, Hidden Land (Act 3). Soft wind on a bare mountainside, with a slow gust now and then.

- [Soft mountain winds](https://archive.org/details/aporee_65130_75224) by anguscarlyle, Public Domain Mark 1.0. Used: 2 to 108 s.
- Missing: nothing the place needs.

### Observatory at dawn (`observatory-snow`)

The Observatory (Act 3). A fire hissing and crackling, a kettle coming up to heat behind it. No whistle.

- [944 fireplace hiss and crackling](https://archive.org/details/aporee_60408_69385) by Piotrek Zyla, Public Domain Mark 1.0. Used: 4 to 81 s.
- [kettle warm up/cool down](https://archive.org/details/aporee_40341_46074) by maciej janasik, Public Domain Mark 1.0. Used: 62 to 139 s, 9 dB lower.
- Missing: No snow on canvas: no free recording of it was found.

### Evensong evening (`evensong-evening`)

The Partner’s town at dusk (epilogue). Swifts over a town on a summer evening, a blackbird, people far off.

- [Ambience, City, Summer Evening, Swift Calls](https://freesound.org/people/Kinoton/sounds/611708/) by Kinoton, CC0 1.0. Used: 2 to 115 s.
- Missing: No shop shutter and no closing door.

### Barley wind (`barley-wind`)

Harrowfield (Act 4). Wind moving through ripe wheat ears.

- [Longsdorf, wheat field in the wind](https://archive.org/details/aporee_14377_16731) by Frank Schulte, Public Domain Mark 1.0. Used: 3 to 121 s.
- Missing: Wheat, not barley. No cart and no cows.

### Orchard hooves (`orchard-hooves`)

Calyrex and the steeds, Apple Woods (Act 4). Three horses in an old orchard: slow steps, tearing and chewing grass, a few birds.

- [horses pen](https://archive.org/details/aporee_23858_27719) by maciej janasik, Public Domain Mark 1.0. Used: 138 to 234 s.
- Missing: The steps are faint and there is no clear snort.

### Lastlight cliff (`lastlight-cliff`)

The farthest lamp (Act 4). The open Pacific from a viewpoint on top of a cliff: a far, steady roar.

- [Punta Curiñanco, mirador, ocean roar](https://archive.org/details/aporee_58047_66548) by henry.yohann, Public Domain Mark 1.0. Used: 150 to 246 s.
- Missing: No lamp flame.

### Loyal Three, chains (`loyal-chains`)

The Loyal Three’s paths (Act 4). Heavy chains dragged over wood, then shifting on concrete.

- [chains dragging and rattling](https://freesound.org/people/smjosephrn/sounds/663920/) by smjosephrn, CC0 1.0. Used: 7.5 to 73 s, the loud drags evened out.
- Missing: No toll gate. Somebody moved these chains by hand for the recording.

### Hiding forest (`hiding-forest`)

Ogerpon, Uproar Forest (Act 4). An animal stepping through dry leaves, now on the left, now on the right, while leaves fall.

- [Animal footsteps on dry leaves](https://freesound.org/people/melle_teich/sounds/628400/) by melle_teich, CC0 1.0. Used: 0.5 to 53.5 s, used twice, once on each side.
- [falling sycamore leaves](https://archive.org/details/aporee_47516_53992) by david m, CC BY 3.0. Used: 5 to 114 s, 4 dB lower.
- Credit line: "falling sycamore leaves" by david m, <https://archive.org/details/aporee_47516_53992>, licensed under CC BY 3.0 (<https://creativecommons.org/licenses/by/3.0/>). Cut, filtered and looped for this game.
- Missing: No giggling chirp.

### Crowd walking (`crowd-cobbles`)

The town walking to the Chasm’s gate (Act 4). Many feet walking, close and far, with no talking.

- [CROWD FOOTSTEP](https://freesound.org/people/hadescolossus/sounds/719572/) by hadescolossus, CC0 1.0. Used: 1.2 to 56.2 s, used twice, the second time with left and right swapped.
- Missing: The ground is earth and concrete. Every crowd on cobbles or stone that was found is talking.

### Silent chimes (`silent-chimes`)

Pecharunt’s hoard (Act 4). Old wood creaking in gusts of wind, with hanging chains touching softly behind it.

- [Creaking wooden gate in strong wind](https://archive.org/details/aporee_55554_63501) by Peter Cusack, Public Domain Mark 1.0. Used: 160 to 238 s.
- [Industrial sheep](https://archive.org/details/aporee_31609_36315) by Vincent Duseigne, CC BY 3.0. Used: 42 to 92 s, 12 dB lower.
- Credit line: "Industrial sheep" by Vincent Duseigne, <https://archive.org/details/aporee_31609_36315>, licensed under CC BY 3.0 (<https://creativecommons.org/licenses/by/3.0/>). Cut, filtered and looped for this game.
- Missing: No chimes: a real chime rings, and these must not. The wood is a gate, not chime strings.

### Well voices (`well-voices`)

The Old Well at the Return (Act 4). Voices walking away into a huge underground mine until the echo swallows the words, and water dripping.

- [Valbonnais mine](https://archive.org/details/aporee_33342_38349) by Vincent Duseigne, CC BY 3.0. Used: 52 to 136 s.
- [Levada do Norte, cave](https://archive.org/details/aporee_28106_32385) by maciej janasik, Public Domain Mark 1.0. Used: 10 to 94 s, 14 dB lower.
- Credit line: "Valbonnais mine" by Vincent Duseigne, <https://archive.org/details/aporee_33342_38349>, licensed under CC BY 3.0 (<https://creativecommons.org/licenses/by/3.0/>). Cut, filtered and looped for this game.
- Missing: A few friends, not a crowd. They speak French: listen for any word that stands out.

## Places with no true recording

- **Chimes that do not ring** (`silent-chimes`): none. The best bamboo chime
  recording found rings like a marimba, which is the opposite of the scene.
  The stand-in is creaking wood and hanging chains.
- **A silent crowd on cobbles** (`crowd-cobbles`): none without talking. The
  stand-in is a crowd on earth and concrete.
- **Snow on canvas** (`observatory-snow`): none. The loop is the fire and the
  kettle alone.
- **Many voices in a well** (`well-voices`): none. The stand-in is a few
  people in an underground mine.
- **Hooves** (`orchard-hooves`): a real recording exists, with faint steps.

## Before an upload

- The game plays mp3. Encode it from the source recordings with `build.py`
  and the settings in `scripts/audio/encode-mp3.ts`, not from the review's
  ogg files.
- For the Freesound sounds, download the originals with an account first.
- Each new file needs its row in `public/asset-attribution/audio.json`, its
  CC BY line on the Credits screen, and the registry's comment on that loop
  rewritten.

## Open items

- none (waits for the owner's ear) Upload the loops the owner picks and
  switch the registry to them, as its own job, by the steps above.
- none (waits for the owner's ear) Look again for any place the owner turns
  down; the four without a true recording are the likeliest.
