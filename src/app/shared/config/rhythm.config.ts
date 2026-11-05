/**
 * The Stadium — rhythm minigame tuning, in one place (doc 26 §10).
 *
 * WHY NOT `balance.config.ts`: the CLAUDE.md rule ("ALL tuning numbers go in
 * balance.config.ts") has two standing exceptions already — `fishing.config.ts`
 * and `dojo.config.ts` — for features whose numbers come as a *table* rather
 * than a scalar, and this is the same shape: four judgement windows that only
 * make sense read together, a payout ladder keyed by those same judgements,
 * and a cast list. Splitting them across two files would mean tuning the game
 * in two places and getting the windows out of step with the payouts.
 *
 * Every number here is read by a PURE module (`shared/lib/minigames/rhythm/`)
 * or by the club scene; nothing here touches Phaser or Angular, so the specs
 * can import it in a jsdom worker.
 */

/**
 * The four lanes, in screen order (left → right).
 *
 * This is the render order AND the wire order: a beat map's `lane` field is
 * one of these strings, so a chart is readable by a human and a regenerated
 * chart cannot silently transpose the arrows.
 */
export const RHYTHM_LANES = ['left', 'down', 'up', 'right'] as const;
export type RhythmLane = (typeof RHYTHM_LANES)[number];

/**
 * The non-colour cue (WCAG 2.2 AA, 1.4.1 Use of Colour).
 *
 * A rhythm game that distinguishes its lanes by colour alone is unplayable
 * for a deuteranope, so the lane's identity is carried by THREE things that
 * are not colour — its fixed screen position, this glyph drawn on every note
 * and on the lane's receptor, and the accessible name below. Colour is the
 * fourth, decorative, channel.
 */
export const LANE_GLYPH: Readonly<Record<RhythmLane, string>> = {
    left: '◀',
    down: '▼',
    up: '▲',
    right: '▶',
};

/** `story.rhythm.lane.<lane>` — the lane's accessible name. Spelled once. */
export function laneNameKey(lane: RhythmLane): string {
    return `story.rhythm.lane.${lane}`;
}

/**
 * Judgement windows, milliseconds of absolute error.
 *
 * Deliberately forgiving compared to a dedicated rhythm game (a typical
 * "perfect" there is ±25ms): this is a money-and-fun station in a dungeon
 * crawler, played on a browser audio clock, by players who may be on a
 * gamepad over Bluetooth. `miss` is the retirement boundary — a note not hit
 * by `t + miss` is gone, and a press with no note inside `miss` is a stray.
 */
export interface RhythmWindows {
    perfect: number;
    great: number;
    good: number;
    miss: number;
}

export interface RhythmConfig {
    windows: RhythmWindows;
    /** Score for a hit, before the combo multiplier. */
    hitScore: Readonly<Record<'perfect' | 'great' | 'good', number>>;
    /**
     * Combo multiplier ladder: the multiplier applied once `combo` reaches
     * `at`. Read top-down by `comboMultiplier`, so it must stay ascending.
     */
    comboLadder: readonly { at: number; multiplier: number }[];
    /** Accuracy weight per judgement — the numerator of `accuracy`. */
    accuracyWeight: Readonly<Record<'perfect' | 'great' | 'good', number>>;
    /** Grade thresholds on accuracy, best first. */
    grades: readonly { grade: RhythmGrade; minAccuracy: number }[];
    /** Poké per judgement, plus the bonus for dropping nothing. */
    payout: {
        perfect: number;
        great: number;
        good: number;
        fullComboBonus: number;
        /** Hard ceiling, so a hand-authored 10,000-note chart cannot mint money. */
        max: number;
    };
    /**
     * How long a note is on screen before it reaches the receptor, ms.
     * This is the scroll speed: smaller = faster fall = harder to read.
     */
    approachMs: number;
    /**
     * Grace after the last note before the run is declared over, ms. Long
     * enough that the final note's miss window has closed.
     */
    tailMs: number;
    /**
     * Count-in before the music starts, ms. Must exceed `approachMs`, or a
     * chart whose first note is early (Stadium Rave's is at 0.557s) starts
     * with a note already past the top of the highway.
     */
    leadInMs: number;
    /**
     * THE LENGTH OF A RUN — the hard ceiling on how much of a chart is
     * played, ms (owner playtest 2026-09-20: "it should only be 1 minute
     * rhythm game for now. Currently it just keeps going forever").
     *
     * It "kept going" because the shipped chart is the whole 154s track: the
     * run DID end (`RhythmMachine.finished`), two and a half minutes later.
     * So the fix is length, not an end condition, and it is deliberately
     * DATA rather than logic — `clipBeatmap` drops every note past the cap
     * before the machine ever sees the chart, which is why the tally, the
     * accuracy, the full-combo bonus and the payout are all consistent with
     * the shortened run instead of scoring a minute and missing 147 notes.
     *
     * A chart may ask for LESS with its own `playableSec`; it cannot ask for
     * more, so "one minute for now" stays true whatever lands in
     * `public/beatmaps/`. Lengthening the game is this one number.
     */
    runCapMs: number;
}

export type RhythmGrade = 's' | 'a' | 'b' | 'c' | 'd';

export const RHYTHM: RhythmConfig = {
    windows: { perfect: 45, great: 90, good: 140, miss: 185 },
    hitScore: { perfect: 300, great: 200, good: 100 },
    comboLadder: [
        { at: 0, multiplier: 1 },
        { at: 10, multiplier: 1.25 },
        { at: 25, multiplier: 1.5 },
        { at: 50, multiplier: 1.75 },
        { at: 100, multiplier: 2 },
    ],
    accuracyWeight: { perfect: 1, great: 0.75, good: 0.4 },
    grades: [
        { grade: 's', minAccuracy: 0.95 },
        { grade: 'a', minAccuracy: 0.88 },
        { grade: 'b', minAccuracy: 0.78 },
        { grade: 'c', minAccuracy: 0.65 },
        { grade: 'd', minAccuracy: 0 },
    ],
    // The shipped one-minute cut of Stadium Rave is 135 notes: a flawless run
    // pays 135*3 + 150 = 555, between a pearl (140) and a big pearl (700) for
    // a minute of play. (It was 98 notes and 444 before the chart was
    // regenerated on the song's measured 125 BPM grid — the old one charted a
    // 3:2 alias at 83 BPM, so a note every 1.5 beats — and 885 over 245 notes
    // before the one-minute cap. The rate has never moved, only the count.)
    payout: { perfect: 3, great: 2, good: 1, fullComboBonus: 150, max: 2000 },
    approachMs: 1800,
    tailMs: 1500,
    leadInMs: 2600,
    runCapMs: 60_000,
};

/**
 * The judging rules a synchronized run is played under, as a wire number
 * (`RhythmRunIdentity.rulesVersion`). Two Stadium clients only share a run
 * when they agree on it, so bump it whenever a change to `RHYTHM` would make
 * the same presses score differently — windows, approach, lead-in, the run
 * cap. Payout-only changes do not need it: nobody's money crosses the wire.
 */
export const RHYTHM_RULES_VERSION = 1;

/** `story.rhythm.grade.<grade>` — spelled once. */
export function gradeKey(grade: RhythmGrade): string {
    return `story.rhythm.grade.${grade}`;
}

/**
 * THE SONG REGISTRY (doc 72). Every song the Stadium can play is one row here
 * plus one file, `public/beatmaps/<id>.json`, written by
 * `scripts/rhythm-chart/build_chart.py`. The id is the file name.
 *
 * - `titleKey`: the song's name as players read it (title card and HUD), in
 *   en/es/ja. A song title is a proper noun and usually stays as it is in
 *   every pack, but it is still a key so a pack CAN say it its own way.
 * - `difficulty`: which of the chart's difficulties a run plays. Every chart
 *   carries `normal`; `easy` and `hard` are there for a picker later.
 */
export interface RhythmSong {
    id: string;
    titleKey: string;
    difficulty: 'easy' | 'normal' | 'hard';
}

export const RHYTHM_SONGS: readonly RhythmSong[] = [
    { id: 'stadium-rave', titleKey: 'story.rhythm.chart.stadiumRave', difficulty: 'normal' },
];

/** The registry row for a chart id, or null for one this build does not know. */
export function rhythmSong(id: string): RhythmSong | null {
    return RHYTHM_SONGS.find(song => song.id === id) ?? null;
}

/** The chart the Stadium plays when nobody picked one: the registry's first row. */
export const DEFAULT_CHART_ID = RHYTHM_SONGS[0]!.id;

/** One body on the club's floor. No species appears twice — see `CLUB_CAST`. */
export interface ClubCastMember {
    dexNo: string;
    name: string;
}

/**
 * The club floor (doc 26 §10.4).
 *
 * `star` is the dancer you talk to. Bellossom is the series' dancer — she is
 * the one species whose sprite sheet has a real `Dance` animation rather than
 * degrading to `Twirl`/`Rotate` (see `emote-registry.ts`'s sample), which is
 * the whole reason she has the job.
 *
 * `crowd` is who is out on the floor. Chosen for two properties and nothing
 * else: they are small enough not to occlude the highway, and every one of
 * them resolves the `dance` emote chain to something that reads as dancing.
 * The chain degrades on its own (`resolveEmoteAnimation`), so a species whose
 * sheet lacks `Dance` still moves — it spins instead.
 *
 * ## Every body is a different species
 *
 * The floor once repeated Plusle, Minun and Pikachu (a second body on an
 * already-loaded sheet is free: `PokemonLoaderService.loadPokemon` memoizes
 * per species+animation-set), and Skitty both danced and sat at the bar. The
 * owner's verdict on 2026-10-21 was "too many duplicate sprites in the
 * stadium dance floor", so every body in the room is now its own species.
 * The three that replaced the repeats were picked for the floor: Buneary's
 * sheet carries a real `Dance`, and Smoochum and Hitmontop a `Twirl`. That
 * is three more sheets on the narrow dancer set (no `Walk`), and the second
 * barfly is Delcatty, whose sheet has `Sit`. `club-stage.spec.ts` holds the
 * no-repeat rule.
 */
export const CLUB_CAST: {
    star: ClubCastMember;
    dj: ClubCastMember;
    barkeep: ClubCastMember;
    crowd: readonly ClubCastMember[];
    barflies: readonly ClubCastMember[];
} = {
    star: { dexNo: '0182', name: 'Bellossom' },
    /** Up on the booth. Ludicolo dances for a living in every game he is in. */
    dj: { dexNo: '0272', name: 'Ludicolo' },
    /**
     * Behind the bar. Shuckle is not a whim: the north map's `juice` anchor
     * is painted with a Shuckle owner (`Juice_Owner`), and Shuckle is the
     * series' juice-maker. The Stadium's bar is his second pitch.
     */
    barkeep: { dexNo: '0213', name: 'Shuckle' },
    crowd: [
        { dexNo: '0311', name: 'Plusle' },
        { dexNo: '0312', name: 'Minun' },
        { dexNo: '0025', name: 'Pikachu' },
        { dexNo: '0300', name: 'Skitty' },
        { dexNo: '0175', name: 'Togepi' },
        { dexNo: '0039', name: 'Jigglypuff' },
        { dexNo: '0192', name: 'Sunflora' },
        { dexNo: '0427', name: 'Buneary' },
        { dexNo: '0238', name: 'Smoochum' },
        { dexNo: '0237', name: 'Hitmontop' },
    ],
    /**
     * On the stools, facing the bar. Sit, not dance. The Psyduck is the one
     * at the Dream Bar who talks (`CLUB_BARFLY_TALK`).
     */
    barflies: [
        { dexNo: '0054', name: 'Psyduck' },
        { dexNo: '0301', name: 'Delcatty' },
    ],
};

/**
 * The Psyduck on the first stool at the Dream Bar, and what he says.
 *
 * Owner 2026-10-21: "the psyduck by the dream bar, is the perfect candidate
 * for cultivation quotes" — the xianxia-novel sayings ("Playing the pig to
 * eat the tiger", "Those with eyes but cannot see Mount Tai"). The first
 * pass gave him a dazed, tipsy punchline on every line; the owner's verdict
 * the same day was that he "shouldn't sound so drunk/say Psy" and should be
 * "a more stern silly gentleman ... Just saying Playing the pig to eat the
 * tiger without much extra fluff is fine". Then, on the PR: "it should be
 * more questioning the player ... Provoking the player a little bit. 'Do you
 * know the difference between heaven and earth?' ... Let the player judge
 * for themselves in a thought provoking philosophical way." So he is a stern
 * old mentor who takes himself entirely seriously and ASKS: the stock phrase
 * turned into a question at the player, no moral, no instruction, never a
 * "Psy". One line per talk, never the one
 * he said last (`pickBarflyLine`). The square's cultivator Psyduck
 * (`square-pois.ts`) keeps his own, original aphorisms.
 */
export const CLUB_BARFLY_TALK = {
    /** Which barfly talks: an index into `CLUB_CAST.barflies`. */
    seat: 0,
    /** His portrait: CDN 0054 carries `Determined`, the sternest face it has. */
    emotion: 'Determined',
    lines: [
        'story.rhythm.club.psyduck.1',
        'story.rhythm.club.psyduck.2',
        'story.rhythm.club.psyduck.3',
        'story.rhythm.club.psyduck.4',
        'story.rhythm.club.psyduck.5',
        'story.rhythm.club.psyduck.6',
        'story.rhythm.club.psyduck.7',
        'story.rhythm.club.psyduck.8',
        'story.rhythm.club.psyduck.9',
        'story.rhythm.club.psyduck.10',
        'story.rhythm.club.psyduck.11',
        'story.rhythm.club.psyduck.12',
        'story.rhythm.club.psyduck.13',
        'story.rhythm.club.psyduck.14',
        'story.rhythm.club.psyduck.15',
        'story.rhythm.club.psyduck.16',
    ] as readonly string[],
} as const;

/**
 * Animations the club loads per dancer — the `dance` emote chain plus idle.
 * Never a FULL variant (the sprite-load rule in CLAUDE.md): a club with
 * fourteen dancers on full sheets is ~2,500 requests.
 *
 * `Walk` was dropped on 2026-09-20: nothing in this room walks, and the
 * saving is what paid for the three extra species.
 */
export const CLUB_DANCER_ANIMATIONS: readonly string[] = ['Idle', 'Dance', 'Twirl', 'Rotate'];

/**
 * Animations for the ones who are not dancing — the barkeep and the two on
 * the stools. `Sit` is on ~37/55 sheets and degrades to `Idle` by itself.
 */
export const CLUB_SITTER_ANIMATIONS: readonly string[] = ['Idle', 'Sit'];

/**
 * The ceiling rig: one cone per entry, coloured, sweeping between `fromDeg`
 * and `toDeg` over `periodMs`.
 *
 * Colours are decorative only — nothing in the game reads them, and the
 * reduced-motion path parks every cone at `fromDeg` rather than removing it,
 * so the room still looks lit when the sweep is off.
 */
export interface SpotlightDef {
    /** Where the cone hangs, as a fraction of the stage width (0..1). */
    anchorX: number;
    colour: number;
    fromDeg: number;
    toDeg: number;
    periodMs: number;
}

export const CLUB_SPOTLIGHTS: readonly SpotlightDef[] = [
    { anchorX: 0.1, colour: 0xff3d7f, fromDeg: -38, toDeg: 18, periodMs: 5200 },
    { anchorX: 0.28, colour: 0x3ddcff, fromDeg: 26, toDeg: -18, periodMs: 4100 },
    { anchorX: 0.44, colour: 0x5cff9b, fromDeg: -16, toDeg: 24, periodMs: 7300 },
    { anchorX: 0.58, colour: 0xffd23d, fromDeg: -22, toDeg: 30, periodMs: 6100 },
    { anchorX: 0.74, colour: 0x9b5cff, fromDeg: 18, toDeg: -30, periodMs: 4700 },
    { anchorX: 0.92, colour: 0xff8a3d, fromDeg: 34, toDeg: -14, periodMs: 5900 },
];

/**
 * The RGB dance floor (owner playtest 2026-09-20: "changing rgb tiled
 * flooring").
 *
 * A trapezoid of tiles under the crowd, each one a hue on a shared ring, the
 * ring rotating. It is deliberately a *rotation* and not a strobe.
 *
 * ## WCAG 2.3.1, which is exactly what an RGB floor is for
 *
 * A large area of screen changing colour is the textbook way to fail the
 * three-flashes rule, so the floor is built so the rule cannot be reached
 * rather than tuned until it happens to pass:
 *
 * - **It never flashes — it rotates.** A tile advances ONE step of a
 *   `ringSize`-step hue ring at a time. A general flash needs a pair of
 *   opposing relative-luminance changes of 10% or more; one step of a 64-step
 *   ring is ~1.5% of a full sweep, and the whole sweep takes `cyclePeriodMs`.
 *   Inside the 1/3 second the rule measures, the floor moves ~2.7 steps.
 * - **The swing is scaled down again by `alpha`.** The tiles are a wash over
 *   a near-black floor, not the floor itself.
 * - **Reduced motion parks it**, the same way the spotlights park: the floor
 *   keeps its rainbow (every tile a different hue) and stops advancing. A
 *   dark rectangle would be a different, worse room.
 */
export interface ClubFloorDef {
    cols: number;
    rows: number;
    /** Scene-pixel band the floor occupies, back edge to front edge. */
    backY: number;
    frontY: number;
    /** Fraction of the stage width the floor spans at each edge (perspective). */
    backSpan: number;
    frontSpan: number;
    /** Grout between tiles, px. */
    gapPx: number;
    alpha: number;
    reducedAlpha: number;
    /** How long one full hue rotation takes, ms. */
    cyclePeriodMs: number;
    /** Hue offset added per (col + row), as a fraction of the ring. */
    tileHueStep: number;
    /** Steps in the hue ring. Bigger = smaller change per step. */
    ringSize: number;
    saturation: number;
    value: number;
}

export const CLUB_FLOOR: ClubFloorDef = {
    cols: 12,
    rows: 5,
    backY: 706,
    frontY: 1030,
    backSpan: 0.58,
    frontSpan: 1.04,
    gapPx: 6,
    alpha: 0.34,
    reducedAlpha: 0.22,
    cyclePeriodMs: 8000,
    tileHueStep: 0.06,
    ringSize: 64,
    saturation: 0.85,
    value: 0.92,
};

/**
 * The beat the room moves to.
 *
 * Stadium Rave's own grid: the chart's `timing.bpm`/`timing.offsetMs`, as
 * `scripts/rhythm-chart/build_chart.py` measured them with librosa (125.0267
 * BPM, first beat 338.4 ms — doc 72). `club-stage.spec.ts` fails when the chart is
 * regenerated and these are not. The room pulses on it whenever the track is
 * playing — and the club's ambience IS that track, so the pulse is on the
 * beat on the floor as well as in a run. When the audio has no clock to give
 * (muted tab, autoplay parked) the scene clock stands in and the room pulses
 * at the same rate, just not in phase.
 *
 * The beat is kept to the microsecond on purpose: rounded to 480 it would
 * slide 33 ms off the kick by the end of the song.
 *
 * 479.9 ms is 2.08 pulses a second — under the three-a-second ceiling — and
 * the pulse is an alpha swell of a few percent, not a flash.
 */
export const CLUB_PULSE = {
    beatMs: 479.8975,
    offsetMs: 338.4,
    /** Peak extra alpha added to the rig and the floor on the beat. */
    amplitude: 0.09,
};

/**
 * The bar (owner playtest 2026-09-20: "a bar with stools, you can drink dream
 * juice").
 *
 * Geometry is in scene pixels on the 1920×1080 stage; the drink is an
 * ordinary registry item, bought the way Kecleon sells one.
 */
export const CLUB_BAR = {
    /** Counter's left edge and width, scene px (stage is 1920x1080). */
    x: 1460,
    width: 420,
    /** Top of the counter surface, and how deep the counter box is. */
    y: 690,
    height: 92,
    /** Back-shelf bottle count. */
    bottles: 8,
    stools: 3,
    /** Gap between stools, px. */
    stoolStepPx: 118,
    /** First stool's centre, px from the counter's left edge. */
    stoolInsetPx: 78,
    /** What it sells, and for how much. */
    itemId: 'dream_juice',
    price: 80,
} as const;

/**
 * The player walks in here (owner playtest 2026-09-20: "I can't see myself
 * moving around the room at all").
 *
 * The club shipped with no avatar at all and a left/right SELECTOR over two
 * fixed targets, on the reasoning that a walkable interior would need
 * `DistrictScene`'s whole apparatus for a room with one conversation in it.
 * That reasoning expired the moment the room grew a bar with three stools, a
 * DJ, a plinth, speaker stacks and fifteen Pokémon: a bar you cannot walk to
 * is strange, and the owner expects to see himself standing in the room.
 *
 * What it did NOT need was the apparatus. This room is a painting at camera
 * zoom 1, not a tilemap, so there is no map to mount, no exit zones, no
 * presence and no ghosts — the walker is a `HubWorldPlayer` (the same class
 * the square and every district builds), a world-bounds rectangle, and one
 * static collider. Everything else is the district IDIOM rather than the
 * district CODE: nearest-within-radius `[E]` prompts and a feet-sorted depth.
 *
 * ## The box
 *
 * Scene pixels on the 1920×1080 stage, and they are the SPRITE's own x/y —
 * the Arcade body is 16×16 at offset (8,16) on a 32² frame (`HubWorldPlayer`),
 * so at `scale` its feet are `16 * scale` below `y` and it is `24 * scale`
 * wide. `clubWalkBounds` does that arithmetic once.
 *
 * Every edge is a decision about the painting, not a round number:
 *
 * - `minY` sits just under the dance floor's back edge (`CLUB_FLOOR.backY`),
 *   so the walker can never stand on the back wall, in the DJ booth (which
 *   ends at y=660) or on the star's plinth (which ends at y=710). Those three
 *   need no colliders at all — the box already excludes them.
 * - `maxY` is the floor's front edge: walk to the bottom and you are at the
 *   lip of the stage, not in the letterbox below it.
 * - `minX`/`maxX` keep a body's width inside the painted room.
 *
 * The ONE thing the box cannot express is the bar, because the counter hangs
 * down INTO the walkable band (y 690→782). That is the single collider the
 * room owns — see `ClubScene.buildPlayer`.
 */
export const CLUB_WALK = {
    /** Sprite scale — the crowd's, so the player is the same size as a dancer. */
    scale: 3,
    minX: 150,
    maxX: 1800,
    minY: 716,
    maxY: 984,
    /** Where you are standing when the room opens: on the floor, facing in. */
    spawnX: 700,
    spawnY: 930,
} as const;

/**
 * Hold-to-zoom (owner playtest 2026-09-20).
 *
 * *"while you hold the 'Z' key or controller / mobile zoom, it smoothly and
 * quickly zooms into your player sprite pokemon, letting go of 'Z' or
 * equivalent would zoom back out to normal. it would be fun to press Z to the
 * beat in the room and it looks like camera zooming in smoothly."*
 *
 * The ask is **rhythmic, not utilitarian** — it is meant to be TAPPED on the
 * beat, so the numbers here are chosen for what repeated fast presses feel
 * like, not for what one slow press looks like.
 *
 * `rateHz` is the constant of an exponential approach, not a tween duration,
 * and that is the whole design. A tween has a start, an end and a queue: tap
 * it twice inside its own duration and the second press either restarts it
 * (a visible snap back to the beginning) or waits for the first (mush at
 * 140 BPM). An exponential approach has no state beyond the current zoom, so
 * a release mid-way-in simply reverses from wherever it got to, and the
 * feature cannot be driven into a backlog however fast it is hit. It is also
 * frame-rate independent, which this room needs — it renders at ~12 fps under
 * a software rasteriser and the zoom must not be slower there.
 *
 * At 14 Hz the camera covers ~90% of the distance in 165 ms, so a tap-and-
 * release inside one 430 ms beat completes both halves with room to spare.
 *
 * `max` is deliberately modest. This is a flourish over a room you can see
 * all of; 1.6 is enough for the avatar to read as the subject and small
 * enough that the room does not become a keyhole.
 */
export const CLUB_ZOOM = {
    max: 1.6,
    rateHz: 14,
    /** Closer than this to the target and it simply lands — no crawl. */
    epsilon: 0.002,
} as const;

/**
 * The controls card, and the `[?] Controls` chip it leaves behind: what is
 * particular to this room (dance at the star, hold Z to zoom), in the
 * top-left corner. Its clock and its lines are `club-controls-card.ts`;
 * the timings are `BALANCE.stadiumControls*`.
 *
 * ## Where it sits (owner 2026-10-21)
 *
 * It was three lines centred on the room's bottom edge, which is the dance
 * floor: "the dance stadium dialog controls takes up a lot of the
 * screen/dance floor. Can't see everyone." The top-left corner is the
 * ceiling truss and the DJ's spotlight, with no body under it on any screen
 * (the chat button owns the top-right, the touch deck the two bottom
 * corners), so the card lives there now and fades out on its own.
 *
 * ## How big
 *
 * Earlier the same day it was three bare lines at 18 world px, which a
 * 1280-wide window drew at ~12 CSS px and a landscape phone at ~8 ("The info
 * help button text in the stadium is way too small"). It is sized by
 * `screenTextSize` like the speech bubbles: `sizeWorldPx` where the screen
 * shows that big enough, raised to `minCssPx` where it does not, and both
 * multiplied by the player's Settings → Interface text size.
 *
 * Text is rastered in 16-device-px steps (`worldTextRaster`), so on screen
 * the card comes out in coarse steps, never in between. 48 world px is
 * chosen for where it lands, measured on screen: the large step in a
 * 1280-wide window (requests of 28, 32 and 36 all came out at the small one,
 * no bigger than the old lines), and 16 CSS px on a landscape phone, where
 * the stage is FIT into ~390 CSS px of height. `minCssPx` keeps the phone at
 * that step: a floor over 16 jumps to 32.
 */
export const CLUB_CONTROLS_CARD = {
    sizeWorldPx: 48,
    minCssPx: 14,
    /** The card's top-left corner, world px: clear of the truss, above the DJ's nameplate. */
    left: 24,
    top: 64,
    padX: 16,
    padY: 8,
    /** Extra space between lines, as a share of the text size. */
    lineSpacing: 0.35,
    textColour: '#e4ddff',
    panelColour: 0x0b0620,
    panelAlpha: 0.92,
    borderColour: 0x6a58c0,
} as const;

/**
 * What the player's own walker loads here.
 *
 * `HUB_PLAYER_ANIMATIONS` plus nothing: the club never plays a move flourish
 * (there is no Tab-menu move list in this room) but SPACE/Ⓐ still plays the
 * attack animation, exactly as it does in the square, and `Shoot`/`Charge`
 * are what `resolveAttackAnim` falls back through. Spelled here rather than
 * taking `HubWorldPlayer`'s own default, because that default is a FULL
 * variant load — ~35 atlases for one Pokémon (CLAUDE.md's sprite-load rule).
 */
export const CLUB_PLAYER_ANIMATIONS: readonly string[] = [
    'Idle',
    'Walk',
    'Attack',
    'Shoot',
    'Charge',
];
