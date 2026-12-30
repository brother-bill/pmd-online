// stage-audit: features/town/scenes/district/landing-cutscene-ground.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { quietOnCancel } from '../../../../core/scenes/base/scene-load-cancelled';
import type { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, lightScene, sceneChorus, sceneLine, type SceneCastMember, type SceneLine, type SceneSpeaker } from '../../../story/scenes/story-staging';
import { LANTERN, setLanterns, type LanternLaunch, type LanternWater } from '../../../story/scenes/story-lanterns';
import { ACT2_FESTIVAL_MARKS, FESTIVAL_HOP, bankLantern, festivalLantern, festivalPondLight } from './act2-festival-cutscene';
import { LANDING_FESTIVAL_POINT, LANDING_FESTIVAL_WHISCASH } from './landing-stations';
import type { Act2LandingContext } from './act2-landing-cutscenes';
import { TM_KECLEON_CAST, TM_KECLEON_COAT } from '../../../../shared/config/shops/kecleon-shop.config';
import { cueLines } from '../hub-world/line-cues';

/**
 * A4-4a "Lantern Festival #2" (doc 71 §7): the last night, at Whiscash's
 * pond on the Landing, where Act 2's festival was. Every lantern pays
 * something off (`bidoof-savings`, the Kecleon dinner, `latias-home`,
 * Celebi, Enamorus's ribbon), the Partner's lantern is full this time
 * (`blank-lantern`), the hero's has a little dance drawn on it, and the town
 * says the Lamp oath together for the first time since Act 1.
 *
 * Staged on the pond as A2-4b is (`act2-festival-cutscene.ts`): the screen
 * dips to black and the scene is set at the pier, the hero standing in for
 * the walker on the pier's boards with the Partner beside them. Every
 * remembered choice is someone on the bank (`ACT4_FESTIVAL_BANK`, on A2-4b's
 * proven marks): the narrator describes a lantern and its owner sets it on
 * the water below where they stand (`bankLantern`), turning and reacting as
 * it goes. Bidoof stands with the gang only when `bidoof-savings` was
 * answered, Latias and Latios only when `latias-home` was; the Kecleon
 * brothers carry one lantern between them or float two that bump. Whiscash
 * is the Landing's own keeper at the pier's end: he is turned and emoted
 * over, never staged twice, and his M lantern goes in off the pier's end.
 * Celebi, when met, giggles from nowhere, then shows at the pond's far edge
 * (`'air'`) and is gone before the scene moves on. The Partner's two
 * lanterns go in off the pier's end in front of where the Partner stands:
 * the blank one for Jirachi, then the full one, which comes to rest nearer
 * the pier and lights brightest on the water (`bright`). The hero's goes in
 * in front of the hero. For the oath the whole cast turns to the pond and a
 * glyph runs along the row, and everyone on stage says it in one box, every
 * face in a row (`StoryLine.chorus`, `act4OathChorus`).
 *
 * Every speaker gets a glyph where their block opens: the bank's and
 * Whiscash's are the beat's reactions, Celebi's comes as it shows, and the
 * Partner's and the hero's in the close as they turn to each other
 * (`ACT4_CLOSE_GLYPHS`).
 *
 * At the bun stall (R61) the pair turn to each other, and each does the
 * little dance on the line that says so (`CutsceneDirector.dance`): the hero
 * once, and the Partner "badly", two rounds and a stumble
 * (`ACT4_PARTNER_DANCE`).
 *
 * Nobody walks. Under reduced motion there is no dip, pan or hop, the
 * glyphs come all at once, every lantern appears lit where it rests, and
 * each dance is its two-step alone.
 *
 * The lantern wall stands on the west bank, lit for the scene's night
 * (`LandingLanternWall`), and nobody stands in front of it.
 *
 * Staging gap (doc 71 §15 item 8, recorded in item 20): the lantern wall's
 * closed vocabulary is not used (the lanterns are the authored set, said by
 * the narrator).
 *
 * The descent opens the game day after (`ACT4_WALK_CLOCK`, doc 71 §16.3).
 */

export const ACT4_FESTIVAL_CAST = {
    whiscash: { species: 'Whiscash', dexNo: 340 },
    bidoof: { species: 'Bidoof', dexNo: 399 },
    sableye: { species: 'Sableye', dexNo: 302 },
    ogerpon: { species: 'Ogerpon', dexNo: 1017 },
    celebi: { species: 'Celebi', dexNo: 251 },
    ampharos: { species: 'Ampharos', dexNo: 181 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT4_FESTIVAL_DEX_NOS = Object.values(ACT4_FESTIVAL_CAST).map(member => member.dexNo);

/**
 * Who stands on the bank, each the owner of a lantern the narrator describes
 * (Ampharos stands at the water's edge with the guild's lamp instead).
 * Celebi is not here: it comes and goes in its own beat.
 */
export const ACT4_FESTIVAL_BANK = {
    bidoof: ACT4_FESTIVAL_CAST.bidoof,
    sableye: ACT4_FESTIVAL_CAST.sableye,
    zangoose: { species: 'Zangoose', dexNo: 335 },
    // Named as the story browser names Nib everywhere (the box's chorus says "Everyone", never a name).
    nib: { species: 'Shuppet', dexNo: 353, name: 'Nib' },
    tyranitar: { species: 'Tyranitar', dexNo: 248 },
    ogerpon: ACT4_FESTIVAL_CAST.ogerpon,
    ampharos: ACT4_FESTIVAL_CAST.ampharos,
    tmshop: TM_KECLEON_CAST,
    kecleon: { species: 'Kecleon', dexNo: 352 },
    latios: { species: 'Latios', dexNo: 381 },
    latias: { species: 'Latias', dexNo: 380 },
} as const satisfies Record<string, SceneCastMember>;
export type Act4BankId = keyof typeof ACT4_FESTIVAL_BANK;

/** Everyone the scene's lines name, the bank included: the table `castLines` resolves them through. */
export const ACT4_FESTIVAL_SPEAKERS: Readonly<Record<string, SceneCastMember>> = { ...ACT4_FESTIVAL_CAST, ...ACT4_FESTIVAL_BANK };

/**
 * Who says the Lamp oath (doc 71 §7: "Everyone (one box, every portrait in
 * a row …)"), every face this scene could stage: the pair, Whiscash at the
 * pier's end, then the bank in its order. `act4FestivalBeats` narrows it to
 * who is on stage for the save; Celebi has gone by then.
 */
export const ACT4_OATH_CHORUS: readonly SceneSpeaker[] = ['hero', 'partner', 'whiscash', ...(Object.keys(ACT4_FESTIVAL_BANK) as Act4BankId[])];

/** Off the ground on purpose (`StageFooting` 'air'): Nib floats over the gang, as it does in the square. */
export const ACT4_FESTIVAL_FLOATERS: readonly Act4BankId[] = ['nib'];

const A2 = ACT2_FESTIVAL_MARKS;
/**
 * Where everyone stands, as offsets from the festival's point beside the
 * pier (`LANDING_FESTIVAL_POINT`). Tyranitar on the west bank, Ampharos at the pier's foot, the
 * Kecleon brothers and the two Lati on the east bank and the pair on the pier
 * take A2-4b's marks. The gang does not: the lantern wall stands on that
 * stretch of the bank since the first festival (`LANTERN_WALL_POINT`), so
 * they gather west of it, clear of its art.
 * `landing-cutscene-ground.spec.ts` proves every mark is ground from every
 * arrival, with the wall standing.
 */
export const ACT4_FESTIVAL_MARKS: Readonly<Record<Act4BankId | 'hero' | 'partner' | 'celebi', StagePoint>> = {
    sableye: { x: -220, y: -92 },
    bidoof: { x: -200, y: -84 },
    zangoose: { x: -180, y: -94 },
    // Over the gang, between Bidoof and Zangoose.
    nib: { x: -196, y: -118 },
    tyranitar: A2.kangaskhan,
    ogerpon: A2.persian,
    ampharos: A2.marowak,
    tmshop: A2.tmshop,
    kecleon: A2.pachirisu,
    latios: A2.wobbuffet,
    latias: A2.munchlax,
    hero: A2.hero,
    partner: A2.partner,
    celebi: A2.celebi,
};

/** Who can be turned and reacted over: the bank, the pair, and Whiscash (his station keeper). */
export type Act4Actor = Act4BankId | 'whiscash' | 'hero' | 'partner';

/**
 * One lantern the narrator describes, and who sets it on the water. With
 * two or more holders it is ONE lantern carried between them, unless its
 * `kind` is `tied` (one each, side by side, drifting together) or `bump`
 * (one each, drifting into each other). `blank` is white paper; `bright`
 * the brightest on the water (the Partner's full lantern).
 */
export interface Act4Lantern {
    by: readonly Act4Actor[];
    kind?: 'blank' | 'bright' | 'tied' | 'bump';
}

/** A reaction as a beat plays: a turn (to the pond, the hero or the Partner), a glyph, and a hop. */
export interface Act4Reaction {
    who: Act4Actor;
    glyph: string;
    face?: 'pond' | 'hero' | 'partner';
    hop?: true;
}

/**
 * The little dance on one of the pair as a line of the beat shows (`line`,
 * an index into its lines): once, or `badly` (`ACT4_PARTNER_DANCE`).
 */
export interface Act4Dance {
    who: 'hero' | 'partner';
    line: number;
    badly?: true;
}

/**
 * How the Partner dances at the bun stall, "Badly. Very badly." (R61; doc 71
 * §22): two rounds of the little dance and a stumble, a third round that
 * breaks off after its first step (`halfway`). Chosen by the builder over
 * the plain dance, so the line is seen and not only read.
 */
export const ACT4_PARTNER_DANCE = { rounds: 2, stumble: true } as const;

/** One stretch of the scene: its lines, the lanterns set as it begins, who reacts, who dances, and where the camera looks. */
export interface Act4FestivalBeat {
    id: string;
    lines: readonly SceneLine[];
    lanterns?: readonly Act4Lantern[];
    react?: readonly Act4Reaction[];
    dances?: readonly Act4Dance[];
    view?: 'bank' | 'pier';
}

const whiscash = sceneLine('whiscash');
const bidoof = sceneLine('bidoof');
const sableye = sceneLine('sableye');
const ogerpon = sceneLine('ogerpon');
const celebi = sceneLine('celebi');
const ampharos = sceneLine('ampharos');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

export const ACT4_FESTIVAL_LINES = {
    open: [narrator('story.act4.festival.open.1'), whiscash('story.act4.festival.whiscash.1', 'Happy')],
    // `bidoof-savings` (A1-2): the gang's lantern.
    bidoofRefuse: [narrator('story.act4.festival.bidoof.refuse.0'), bidoof('story.act4.festival.bidoof.refuse.1', 'Joyous')],
    bidoofTake: [narrator('story.act4.festival.bidoof.take.0'), bidoof('story.act4.festival.bidoof.take.1', 'Happy')],
    town: [
        narrator('story.act4.festival.tyranitar.1'),
        narrator('story.act4.festival.zangoose.1'),
        narrator('story.act4.festival.rascal.0'),
        sableye('story.act4.festival.rascal.1'),
        narrator('story.act4.festival.whiscash.2'),
    ],
    // The Kecleon dinner (`act2.epilogue.kecleon-dinner`, doc 71 §19 item 4).
    kecleonDinner: [narrator('story.act4.festival.kecleon.dinner')],
    kecleonApart: [narrator('story.act4.festival.kecleon.apart')],
    // `latias-home` (A2-2b).
    latiasStay: [narrator('story.act4.festival.latias.stay')],
    latiasCome: [narrator('story.act4.festival.latias.come')],
    guests: [narrator('story.act4.festival.ogerpon.0'), ogerpon('story.act4.festival.ogerpon.1', 'Joyous'), narrator('story.act4.festival.lanturn.1')],
    celebi: [
        narrator('story.act4.festival.celebi.0'),
        celebi('story.act4.festival.celebi.1', 'Happy'),
        partner('story.act4.festival.celebi.2', 'Happy'),
        celebi('story.act4.festival.celebi.3'),
    ],
    jirachi: [narrator('story.act4.festival.jirachi.0'), partner('story.act4.festival.jirachi.1', 'Sad')],
    // The Partner's lantern is full (`blank-lantern`, written as promised).
    name: [narrator('story.act4.festival.lantern.name.0'), partner('story.act4.festival.lantern.name.1', 'Happy')],
    song: [narrator('story.act4.festival.lantern.song.0'), partner('story.act4.festival.lantern.song.1', 'Happy')],
    fit: [narrator('story.act4.festival.lantern.fit.0'), partner('story.act4.festival.lantern.fit.1', 'Happy')],
    ribbon: [narrator('story.act4.festival.ribbon.0')],
    // R61: the little dance (Calyrex's meal, A4-1b) made the night's plot: the hero does it at a bun,
    // and the Partner learns it to keep doing after the hero is gone (the farewell and the Return read it).
    dance: [
        narrator('story.act4.festival.dance.0'),
        partner('story.act4.festival.dance.1', 'Happy'),
        narrator('story.act4.festival.dance.2'),
        partner('story.act4.festival.dance.3', 'Joyous'),
        partner('story.act4.festival.dance.4', 'Sad'),
        partner('story.act4.festival.dance.5', 'Determined'),
        narrator('story.act4.festival.dance.6'),
        partner('story.act4.festival.dance.7', 'Teary-Eyed'),
        hero('story.act4.festival.dance.8', 'Teary-Eyed'),
    ],
    hero: [narrator('story.act4.festival.hero.0'), partner('story.act4.festival.hero.1', 'Teary-Eyed')],
    // The Lamp oath, the town together, the first time since Act 1: one box, every face in a row.
    oath: [ampharos('story.act4.festival.ampharos.1', 'Happy'), sceneChorus(ACT4_OATH_CHORUS)('story.act4.festival.oath.1', 'Happy')],
    // R60: what tomorrow is.
    close: [
        narrator('story.act4.festival.close.0'),
        partner('story.act4.festival.close.1'),
        hero('story.act4.festival.close.2'),
        narrator('story.act4.festival.close.3'),
    ],
} as const satisfies Record<string, readonly SceneLine[]>;

/**
 * Where in `ACT4_FESTIVAL_LINES.dance` each of the pair does the little
 * dance: the hero on "Your feet do the little dance before you can stop
 * them", the Partner on "…does the little dance. Badly. Very badly."
 */
export const ACT4_FESTIVAL_DANCE_LINES = {
    hero: ACT4_FESTIVAL_LINES.dance.findIndex(line => line.key === 'story.act4.festival.dance.2'),
    partner: ACT4_FESTIVAL_LINES.dance.findIndex(line => line.key === 'story.act4.festival.dance.6'),
} as const;

/** What the festival reads from the save. Each null when the choice was never made. */
export interface Act4FestivalMemory {
    savings: 'take' | 'refuse' | null;
    kecleonDinner: boolean;
    latias: 'stay' | 'come' | null;
    celebiMet: boolean;
    lantern: 'name' | 'song' | 'fit' | null;
    ribbon: boolean;
}

/** Celebi's glyph as it shows at the pond's far edge (it giggled from nowhere). */
export const ACT4_CELEBI_GLYPH = '♪';
/** The close's two glyphs, as the pair turn to each other before "Tomorrow, then." */
export const ACT4_CLOSE_GLYPHS = { partner: '…', hero: '!' } as const;

/** The glyph the oath runs along the row. */
export const ACT4_OATH_GLYPH = '♪';
/** How far apart, along the row, each glyph of the oath pops (0 under reduced motion: all at once). */
const OATH_STAGGER_MS = 90;

/** The camera's two looks, as in A2-4b: the bank's crowd, and the pier's end. */
const BANK_VIEW_DY = -48;
const PIER_VIEW_DY = -16;

/** Who is on the bank for this save: Bidoof and the two Lati only when their choice was made. */
export function act4FestivalBank(memory: Act4FestivalMemory): Act4BankId[] {
    return (Object.keys(ACT4_FESTIVAL_BANK) as Act4BankId[]).filter(id =>
        id === 'bidoof' ? memory.savings !== null : id === 'latias' || id === 'latios' ? memory.latias !== null : true,
    );
}

/**
 * The scene, beat by beat, for this save (pure: the scene and the spec read
 * the same list). Celebi's beat (`celebi`) is played by its own code: it
 * comes and goes. The oath and the close are the last two.
 */
export function act4FestivalBeats(memory: Act4FestivalMemory): Act4FestivalBeat[] {
    const L = ACT4_FESTIVAL_LINES;
    const beats: (Act4FestivalBeat | null)[] = [
        { id: 'open', lines: L.open, react: [{ who: 'whiscash', glyph: '♪', face: 'hero' }] },
        memory.savings === 'take'
            ? { id: 'bidoof', lines: L.bidoofTake, lanterns: [{ by: ['bidoof'] }], react: [{ who: 'bidoof', glyph: '♪', face: 'hero', hop: true }] }
            : memory.savings === 'refuse'
              ? {
                    id: 'bidoof',
                    lines: L.bidoofRefuse,
                    lanterns: [{ by: ['bidoof', 'sableye', 'zangoose', 'nib'] }],
                    react: [
                        { who: 'bidoof', glyph: '!', face: 'hero', hop: true },
                        { who: 'sableye', glyph: '♪', face: 'pond' },
                    ],
                }
              : null,
        { id: 'tyranitar', lines: [L.town[0]], lanterns: [{ by: ['tyranitar'] }], react: [{ who: 'tyranitar', glyph: '…', face: 'pond' }] },
        { id: 'zangoose', lines: [L.town[1]], lanterns: [{ by: ['zangoose'] }], react: [{ who: 'zangoose', glyph: '♪', face: 'pond' }] },
        {
            id: 'rascal',
            lines: [L.town[2], L.town[3]],
            lanterns: [{ by: ['nib'], kind: 'blank' }],
            react: [
                { who: 'nib', glyph: '…', face: 'pond' },
                { who: 'sableye', glyph: '…', face: 'hero' },
            ],
        },
        { id: 'whiscash', lines: [L.town[4]], lanterns: [{ by: ['whiscash'] }], react: [{ who: 'whiscash', glyph: '♪', face: 'pond' }] },
        memory.kecleonDinner
            ? {
                  id: 'kecleon',
                  lines: L.kecleonDinner,
                  lanterns: [{ by: ['tmshop', 'kecleon'] }],
                  react: [
                      { who: 'tmshop', glyph: '♪', face: 'pond' },
                      { who: 'kecleon', glyph: '♪', face: 'pond' },
                  ],
              }
            : {
                  id: 'kecleon',
                  lines: L.kecleonApart,
                  lanterns: [{ by: ['tmshop', 'kecleon'], kind: 'bump' }],
                  react: [
                      { who: 'tmshop', glyph: '…', face: 'pond' },
                      { who: 'kecleon', glyph: '…', face: 'pond' },
                  ],
              },
        memory.latias === null
            ? null
            : {
                  id: 'latias',
                  lines: memory.latias === 'stay' ? L.latiasStay : L.latiasCome,
                  lanterns: [{ by: ['latios', 'latias'], ...(memory.latias === 'stay' ? { kind: 'tied' as const } : {}) }],
                  react: [
                      { who: 'latios', glyph: '♪', face: 'pond' },
                      { who: 'latias', glyph: '♪', face: 'pond' },
                  ],
              },
        {
            id: 'ogerpon',
            lines: [L.guests[0], L.guests[1]],
            lanterns: [{ by: ['ogerpon'] }],
            react: [{ who: 'ogerpon', glyph: '!', face: 'hero', hop: true }],
        },
        { id: 'lanturn', lines: [L.guests[2]] },
        memory.celebiMet ? { id: 'celebi', lines: L.celebi } : null,
        {
            id: 'jirachi',
            view: 'pier',
            lines: L.jirachi,
            lanterns: [{ by: ['partner'], kind: 'blank' }],
            react: [{ who: 'partner', glyph: '…', face: 'pond' }],
        },
        {
            id: 'lantern',
            lines: memory.lantern ? L[memory.lantern] : L.fit,
            lanterns: [{ by: ['partner'], kind: 'bright' }],
            react: [{ who: 'partner', glyph: '♪', face: 'hero' }],
        },
        memory.ribbon ? { id: 'ribbon', lines: L.ribbon } : null,
        {
            // Both of them dance: the hero without meaning to, the Partner on purpose.
            id: 'dance',
            lines: L.dance,
            react: [
                { who: 'partner', glyph: '♪', face: 'hero' },
                { who: 'hero', glyph: '♪', face: 'partner' },
            ],
            dances: [
                { who: 'hero', line: ACT4_FESTIVAL_DANCE_LINES.hero },
                { who: 'partner', line: ACT4_FESTIVAL_DANCE_LINES.partner, badly: true },
            ],
        },
        {
            id: 'hero',
            lines: L.hero,
            lanterns: [{ by: ['hero'] }],
            react: [{ who: 'partner', glyph: '…', face: 'hero' }],
        },
        { id: 'oath', view: 'bank', lines: act4OathLines(memory), react: [{ who: 'ampharos', glyph: '…', face: 'hero' }] },
        { id: 'close', lines: L.close },
    ];
    return beats.filter((beat): beat is Act4FestivalBeat => beat !== null);
}


/**
 * The little dance as the festival plays it (`Act4Dance`): once, or the
 * Partner's bad one (`ACT4_PARTNER_DANCE`), facing the way the body faces.
 * Under reduced motion each round is the two-step alone. A cancelled scene
 * stops it where it is (`CutsceneDirector.dance` rejects, pre-handled).
 */
export async function act4Dance(
    director: Pick<CutsceneDirector, 'dance'>,
    actor: StageActor,
    opts: { badly?: boolean; reducedMotion: boolean },
): Promise<void> {
    const once = (halfway: boolean) =>
        director.dance(actor, { facing: actor.direction, reducedMotion: opts.reducedMotion, ...(halfway ? { halfway: true } : {}) });
    if (!opts.badly) {
        await once(false);
        return;
    }
    for (let round = 0; round < ACT4_PARTNER_DANCE.rounds; round++) await once(false);
    if (ACT4_PARTNER_DANCE.stumble) await once(true);
}

/** Who is on stage for this save and says the oath: `ACT4_OATH_CHORUS` without the bank this save left off. */
export function act4OathChorus(memory: Act4FestivalMemory): SceneSpeaker[] {
    const bank = new Set<string>(act4FestivalBank(memory));
    return ACT4_OATH_CHORUS.filter(who => who === 'hero' || who === 'partner' || who === 'whiscash' || bank.has(who));
}

/** The oath's lines for this save: Ampharos, then the chorus of everyone on stage. */
function act4OathLines(memory: Act4FestivalMemory): SceneLine[] {
    const chorus = act4OathChorus(memory);
    return ACT4_FESTIVAL_LINES.oath.map(line => (line.chorus ? { ...line, chorus } : line));
}

/** The lines this save hears, in order. */
export function act4FestivalScript(memory: Act4FestivalMemory): (readonly SceneLine[])[] {
    return act4FestivalBeats(memory).map(beat => beat.lines);
}

/** How many lanterns this save sets on the water (the light reaches its level at the last). */
export function act4LanternCount(memory: Act4FestivalMemory): number {
    return act4FestivalBeats(memory)
        .flatMap(beat => beat.lanterns ?? [])
        .reduce((sum, lantern) => sum + (lantern.kind === 'tied' || lantern.kind === 'bump' ? lantern.by.length : 1), 0);
}

/**
 * Where a lantern goes on the water. The bank's are set below their
 * holders (`bankLantern`; one carried between several from below their
 * middle). Whiscash's goes in at Whiscash's side. The hero's goes off the
 * pier's west side, and the
 * Partner's two off its east one (`festivalLantern`, as the Partner's blank
 * one did in A2-4b): `at` is the actor where it stands, so a sprite the
 * ground moved off its mark still floats its own. The Partner's full one
 * goes in where the blank one did and comes to rest nearer the pier
 * (`FULL_LANTERN_REST_DY`), so the two never sit on each other.
 */
/** How much nearer the pier the Partner's full lantern rests than the blank one set from the same spot (two papers and a gap). */
const FULL_LANTERN_REST_DY = LANTERN.radius * 4 + 2;

export function act4Lantern(lantern: Act4Lantern, at: (who: Act4Actor) => StagePoint, pond: StagePoint, index = 0): LanternLaunch[] {
    const [first] = lantern.by;
    if (first === 'whiscash') return [{ x: LANDING_FESTIVAL_WHISCASH.x + 22, y: LANDING_FESTIVAL_WHISCASH.y + 18, drift: { x: 8, y: 26 } }];
    if (first === 'hero') return [{ ...festivalLantern('jirachi', at('hero'), pond), blank: false }];
    if (first === 'partner') {
        const set = festivalLantern('partner', at('partner'), pond);
        if (lantern.kind === 'blank') return [set];
        const drift = set.drift ?? { x: 0, y: 0 };
        return [{ ...set, blank: false, bright: lantern.kind === 'bright', drift: { x: drift.x, y: drift.y - FULL_LANTERN_REST_DY } }];
    }
    const points = lantern.by.map(at);
    const middle = { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
    const width = LANTERN.radius * 2;
    switch (lantern.kind) {
        case 'tied': {
            // Side by side, a paper's width apart, drifting as one.
            const base = bankLantern(middle, pond, index);
            return points.map((_, i) => ({ ...base, x: base.x + (i - (points.length - 1) / 2) * (width + 1) }));
        }
        case 'bump':
            // One each, from below each holder, drifting until their paper touches.
            return points.map((point, i) => {
                const set = bankLantern(point, pond, index + i);
                const restX = middle.x + (i - (points.length - 1) / 2) * width;
                const restY = bankLantern(middle, pond).y + 28;
                return { ...set, drift: { x: restX - set.x, y: restY - set.y } };
            });
        default:
            return [{ ...bankLantern(middle, pond, index), ...(lantern.kind === 'blank' ? { blank: true } : {}) }];
    }
}

/**
 * A4-4a's lanterns after the scene, for the rest of the festival day
 * (`festival-afterglow.ts`): this save's, set as the scene sets them
 * (`act4Lantern`, in the scene's order, Celebi's beat floating none) but
 * from each holder's mark, so `settled` puts each where the scene's drift
 * ended.
 */
export function act4AfterglowLanterns(pond: StagePoint, memory: Act4FestivalMemory): LanternLaunch[] {
    const at = (who: Act4Actor): StagePoint => (who === 'whiscash' ? LANDING_FESTIVAL_WHISCASH : mark(pond, ACT4_FESTIVAL_MARKS[who]));
    let launched = 0;
    return act4FestivalBeats(memory)
        .filter(beat => beat.id !== 'celebi')
        .flatMap(beat =>
            (beat.lanterns ?? []).flatMap(lantern => {
                const set = act4Lantern(lantern, at, pond, launched);
                launched += set.length;
                return set;
            }),
        );
}

/**
 * What the festival asks of its cast (`CutsceneStage.ensureLoaded`): Idle,
 * with Walk as `setIdle`'s fallback, for everyone on stage this save; `Hop`
 * for those who hop (its fallback, Idle, is already in);
 * `LITTLE_DANCE_ANIMATIONS` for the pair, who dance; Celebi only when it
 * will appear.
 */
export function act4FestivalAnimations(script: StoryScript, memory: Act4FestivalMemory): CutsceneAnimationDecl {
    const bank = act4FestivalBank(memory);
    const hoppers = new Set<string>(
        act4FestivalBeats(memory)
            .flatMap(beat => beat.react ?? [])
            .filter(reaction => reaction.hop)
            .flatMap(reaction =>
                reaction.who === 'hero' || reaction.who === 'partner'
                    ? [script.cast[reaction.who].species]
                    : (bank as string[]).includes(reaction.who)
                      ? [ACT4_FESTIVAL_BANK[reaction.who as Act4BankId].species]
                      : [],
            ),
    );
    const dancers = new Set<string>(
        act4FestivalBeats(memory)
            .flatMap(beat => beat.dances ?? [])
            .map(dance => script.cast[dance.who].species),
    );
    const species = new Set<string>([
        ...bank.map(id => ACT4_FESTIVAL_BANK[id].species),
        script.cast.hero.species,
        script.cast.partner.species,
        ...(memory.celebiMet ? [ACT4_FESTIVAL_CAST.celebi.species] : []),
    ]);
    return [...species].map(name => ({
        species: name,
        animations: [
            ...new Set([
                ...CUTSCENE_WALK_ANIMATIONS,
                ...(hoppers.has(name) ? [FESTIVAL_HOP] : []),
                ...(dancers.has(name) ? LITTLE_DANCE_ANIMATIONS : []),
            ]),
        ],
    }));
}

const mark = (pond: StagePoint, offset: StagePoint): StagePoint => ({ x: pond.x + offset.x, y: pond.y + offset.y });

/** Who is on stage, by id. */
type Staged = Map<Act4BankId | 'hero' | 'partner', StageActor>;

/** The scene, at the pond, at night. */
export async function playAct4Festival(ctx: Act2LandingContext, memory: Act4FestivalMemory): Promise<void> {
    const say = castLines(ctx.script, ACT4_FESTIVAL_SPEAKERS, ctx.speciesName);
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    const pond = LANDING_FESTIVAL_POINT;
    const { stage, director } = ctx;
    const staged: Staged = new Map();

    /** Camera moves are 0ms under reduced motion: a cut. */
    const look = async (point: StagePoint, ms: number): Promise<void> => {
        if (still) {
            camera.stopFollow();
            camera.centerOn(point.x, point.y);
            return;
        }
        await bounded(director.panTo(point, ms));
    };
    const pointOf = (who: Act4Actor): StagePoint =>
        who === 'whiscash' ? LANDING_FESTIVAL_WHISCASH : (staged.get(who)?.sprite ?? mark(pond, ACT4_FESTIVAL_MARKS[who]));
    const turn = (who: Act4Actor, toward: StagePoint): void => {
        if (who === 'whiscash') ctx.faceStation?.('pond', toward);
        else staged.get(who)?.faceToward(toward);
    };
    const emote = (who: Act4Actor, glyph: string): void => {
        const target = who === 'whiscash' ? LANDING_FESTIVAL_WHISCASH : staged.get(who)?.sprite;
        if (target) void bounded(director.emote(target, glyph));
    };
    const hop = (actor: StageActor | undefined): void => {
        if (!actor || still) return;
        actor.driver.playNamed(FESTIVAL_HOP, actor.direction);
        actor.sprite.once?.('animationcomplete', () => {
            if (actor.sprite.active) actor.driver.setIdle(actor.direction);
        });
    };
    const react = (reaction: Act4Reaction): void => {
        if (reaction.face) {
            const toward = reaction.face === 'pond' ? pond : pointOf(reaction.face);
            turn(reaction.who, toward);
        }
        emote(reaction.who, reaction.glyph);
        if (reaction.hop && reaction.who !== 'whiscash') hop(staged.get(reaction.who));
    };

    let faded = false;
    let light: { destroy(): void } | null = null;
    let water: LanternWater | null = null;
    ctx.playScoreCue?.();
    try {
        // Dip to black, and set the scene at the pier.
        if (!still && ctx.fadeOut) {
            await bounded(ctx.fadeOut(500));
            faded = true;
        }
        light = ctx.nightfall?.() ?? lightScene(ctx.scene, 'night', { reducedMotion: still });
        ctx.setPlayerVisible?.(false);
        ctx.placeStation?.('pond', LANDING_FESTIVAL_WHISCASH);
        await bounded(stageCast(ctx, pond, act4FestivalBank(memory), staged));
        const bank = mark(pond, { x: 0, y: BANK_VIEW_DY });
        camera.stopFollow();
        camera.centerOn(bank.x, bank.y);
        if (faded) camera.fadeIn(700, 0, 0, 0);
        water = setLanterns(ctx.scene, {
            pond: festivalPondLight(pond),
            expected: act4LanternCount(memory),
            reducedMotion: still,
            // The bands brighten a night tint; a night of the map's own has none.
            sky: !ctx.nightfall,
            ...ctx.floatingLanterns,
        });
        ctx.lanternLight?.(water);

        let launched = 0;
        for (const beat of act4FestivalBeats(memory)) {
            if (beat.view === 'pier') await look(mark(pond, { x: 0, y: PIER_VIEW_DY }), 900);
            if (beat.view === 'bank') await look(bank, 900);
            if (beat.id === 'celebi') {
                await playCelebi(ctx, pond, staged, still, say, beat.lines);
                continue;
            }
            const lanterns = (beat.lanterns ?? []).flatMap(lantern => {
                const set = act4Lantern(lantern, pointOf, pond, launched);
                launched += set.length;
                return set;
            });
            if (lanterns.length > 0) void bounded(water.launch(lanterns, { staggerMs: 300 }));
            for (const reaction of beat.react ?? []) react(reaction);
            if (beat.id === 'oath') {
                // Ampharos at the water's edge with the guild's lamp, then the town together, in one box.
                await ctx.say(say([beat.lines[0]]));
                oathRow(ctx, pond, staged, still);
                await ctx.say(say(beat.lines.slice(1)));
            } else if (beat.id === 'close') {
                await ctx.say(say([beat.lines[0]]));
                const partnerActor = staged.get('partner');
                const heroActor = staged.get('hero');
                if (partnerActor && heroActor) {
                    partnerActor.faceToward(heroActor.sprite);
                    heroActor.faceToward(partnerActor.sprite);
                }
                emote('partner', ACT4_CLOSE_GLYPHS.partner);
                emote('hero', ACT4_CLOSE_GLYPHS.hero);
                await ctx.say(say(beat.lines.slice(1)));
            } else if (beat.dances?.length) {
                const cues = Object.fromEntries(
                    beat.dances.map(dance => [
                        dance.line,
                        () => {
                            const actor = staged.get(dance.who);
                            // Pre-handled: a dance its scene cancelled stops where it is (`quietOnCancel`).
                            if (actor) void quietOnCancel(act4Dance(director, actor, { reducedMotion: still, ...(dance.badly ? { badly: true } : {}) }));
                        },
                    ]),
                );
                await ctx.say(cueLines(say(beat.lines), cues));
            } else {
                await ctx.say(say(beat.lines));
            }
        }
        if (faded) await bounded(ctx.fadeOut!(900));
    } finally {
        water?.destroy();
        light?.destroy();
        stage.destroyAll();
        ctx.placeStation?.('pond', null);
        ctx.faceStation?.('pond', null);
        ctx.setPlayerVisible?.(true);
        ctx.restoreTheme?.();
        ctx.restoreCamera();
        if (faded) camera.fadeIn(700, 0, 0, 0);
    }
}

/** The Lamp oath: everyone on stage turns to the pond, Whiscash to the row, and a glyph runs along it, west to east. */
function oathRow(ctx: Act2LandingContext, pond: StagePoint, staged: Staged, still: boolean): void {
    const row = [...staged.values()].sort((a, b) => a.sprite.x - b.sprite.x);
    for (const actor of row) actor.faceToward(pond);
    const heroActor = staged.get('hero');
    if (heroActor) ctx.faceStation?.('pond', heroActor.sprite);
    const pop = async (target: { x: number; y: number }, i: number): Promise<void> => {
        if (!still && i > 0) await ctx.director.wait(i * OATH_STAGGER_MS);
        await ctx.director.emote(target, ACT4_OATH_GLYPH);
    };
    for (const [i, actor] of row.entries()) void bounded(pop(actor.sprite, i));
    void bounded(pop(LANDING_FESTIVAL_WHISCASH, row.length));
}

/** Everyone on stage at once, each load in parallel; a sprite that will not load leaves its line to the box. */
async function stageCast(
    ctx: Act2LandingContext,
    pond: StagePoint,
    bank: readonly Act4BankId[],
    staged: Staged,
): Promise<void> {
    const { stage, script } = ctx;
    const at = (who: keyof typeof ACT4_FESTIVAL_MARKS) => mark(pond, ACT4_FESTIVAL_MARKS[who]);
    const crowd = bank.map(async id => {
        const floats = ACT4_FESTIVAL_FLOATERS.includes(id);
        const actor = await stage.spawn(ACT4_FESTIVAL_BANK[id].species, at(id), {
            facing: 'down',
            ...(id === 'tmshop' ? { variant: TM_KECLEON_COAT } : {}),
            ...(floats ? { depth: 41, footing: 'air' as const } : {}),
        });
        if (actor) {
            actor.faceToward(pond);
            staged.set(id, actor);
        }
    });
    const pair = (async () => {
        const heroActor = await stage.spawn(script.cast.hero.species, at('hero'), {
            facing: 'down',
            variant: spriteVariantFor(script.cast.hero),
        });
        if (heroActor) staged.set('hero', heroActor);
        const partnerActor = await stage.spawn(script.cast.partner.species, at('partner'), {
            facing: 'down',
            variant: spriteVariantFor(script.cast.partner),
        });
        if (partnerActor) staged.set('partner', partnerActor);
    })();
    await Promise.all([...crowd, pair]);
}

/** Celebi: a giggle from nowhere, then at the pond's far edge for its lines, and gone before the scene moves on. */
async function playCelebi(
    ctx: Act2LandingContext,
    pond: StagePoint,
    staged: Staged,
    still: boolean,
    say: (table: readonly SceneLine[]) => StoryLine[],
    lines: readonly SceneLine[],
): Promise<void> {
    const spot = mark(pond, ACT4_FESTIVAL_MARKS.celebi);
    const partnerActor = staged.get('partner');
    partnerActor?.faceToward(spot);
    if (partnerActor) void bounded(ctx.director.emote(partnerActor.sprite, '?'));
    await ctx.say(say([lines[0]]));
    const celebiActor = await bounded(
        ctx.stage.spawn(ACT4_FESTIVAL_CAST.celebi.species, spot, { facing: 'right', depth: 41, footing: 'air' }),
    );
    if (celebiActor && !still) {
        celebiActor.setAlpha(0);
        await bounded(celebiActor.fadeTo(1, 500));
    }
    if (celebiActor) void bounded(ctx.director.emote(celebiActor.sprite, ACT4_CELEBI_GLYPH));
    await ctx.say(say(lines.slice(1)));
    if (celebiActor) {
        if (still) celebiActor.setAlpha(0);
        else await bounded(celebiActor.fadeTo(0, 600));
        ctx.stage.remove(celebiActor);
    }
}
