import type {
    CutsceneAnimationDecl,
    StageActor,
    StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { LANTERN, setLanterns, type LanternLaunch, type LanternPond, type LanternWater } from '../../../story/scenes/story-lanterns';
import { LANDING_FESTIVAL_POINT, LANDING_FESTIVAL_WHISCASH, landingWaterlineAt } from './landing-stations';
import type { Act2LandingContext } from './act2-landing-cutscenes';
import { TM_KECLEON_CAST, TM_KECLEON_COAT } from '../../../../shared/config/shops/kecleon-shop.config';

/**
 * A2-4b "The Lantern Festival" (doc 68 §2.6): the evening of Jirachi's day
 * 4, on Whiscash's pond at the Landing. Tōrō nagashi: the town floats
 * lanterns with the name of something forgotten written on each. Jirachi
 * floats a blank one and will not say why; so does the Partner, and asks
 * the hero what it should hold (`blank-lantern`, paid off in A4-4a). Celebi,
 * if met, watches from the far edge of the pond and is gone before anyone
 * can talk to it.
 *
 * Staged on the pond (owner, 2026-11-20: it was a long dialogue-only scene).
 * An arrival puts the walker at the top of the beach path, ~450px from the
 * water, so the screen dips to black and the scene is set at the pier: the
 * hero stands in for the walker on the pier with the Partner beside them,
 * Jirachi floats drowsy over the pier's end, and the crowd lines the bank
 * either side of the pier's foot (`ACT2_FESTIVAL_MARKS`). Whiscash and
 * Manaphy are the Landing's own keepers (the pier's end, the spring
 * plinth): they are turned and emoted over, never staged twice. Nobody
 * walks; everyone faces the pond or the hero and reacts as they speak.
 *
 * The lanterns (`setLanterns`, story staging) are set on the water below
 * each owner, light from dark, drift out and bob, and their light rises over
 * the pond. They stay ON the water: the lines say they "float" and "go out
 * across the water", and A4-4a's "like the festival's lanterns on the water
 * going the wrong way: up" depends on it. Jirachi's and the Partner's go out
 * last, blank.
 *
 * The crowd's lantern lines (doc 68 §2.6: "every NPC in town has a lantern
 * line … the chatter layer can carry this cheaply") are split: four voices
 * with character stay in the box (`crowd`: Persian, the Kecleon brothers,
 * Ampharos) and the other ten are overhead bubbles over their speakers
 * (`chatter`), two at a time, each pair up for as long as one boxed line is
 * (`ACT2_FESTIVAL_WAVES`), so the player sets their pace.
 */

export const ACT2_FESTIVAL_CAST = {
    whiscash: { species: 'Whiscash', dexNo: 340 },
    manaphy: { species: 'Manaphy', dexNo: 490 },
    jirachi: { species: 'Jirachi', dexNo: 385 },
    celebi: { species: 'Celebi', dexNo: 251 },
    // The crowd on the bank (doc 60 §4 and §5), one lantern line each.
    kecleon: { species: 'Kecleon', dexNo: 352 },
    tmshop: TM_KECLEON_CAST,
    persian: { species: 'Persian', dexNo: 53 },
    chansey: { species: 'Chansey', dexNo: 113 },
    kangaskhan: { species: 'Kangaskhan', dexNo: 115 },
    wobbuffet: { species: 'Wobbuffet', dexNo: 202 },
    chime: { species: 'Chimecho', dexNo: 358, name: 'Chime' },
    pelipper: { species: 'Pelipper', dexNo: 279 },
    marowak: { species: 'Marowak', dexNo: 105 },
    munchlax: { species: 'Munchlax', dexNo: 446 },
    ampharos: { species: 'Ampharos', dexNo: 181 },
    pachirisu: { species: 'Pachirisu', dexNo: 417 },
    smeargle: { species: 'Smeargle', dexNo: 235 },
    sudowoodo: { species: 'Sudowoodo', dexNo: 185 },
} as const satisfies Record<string, SceneCastMember>;

/** The townsfolk on the bank, each with one lantern line. */
export const ACT2_FESTIVAL_CROWD = [
    'smeargle',
    'sudowoodo',
    'chansey',
    'kangaskhan',
    'persian',
    'kecleon',
    'marowak',
    'tmshop',
    'pelipper',
    'wobbuffet',
    'munchlax',
    'pachirisu',
    'ampharos',
    'chime',
] as const;
export type FestivalCrowdId = (typeof ACT2_FESTIVAL_CROWD)[number];

/**
 * Where everyone stands, as offsets from the festival's point beside the pier
 * (`LANDING_FESTIVAL_POINT`). The beach's edge runs up to the pier from both
 * sides, so the crowd follows it: two loose rows on the sand west of the
 * pier, and east of it round the ferry's freight and down to the wide sand.
 * Ground actors land on the nearest ground to their mark (the stage's
 * `StageGround`), proved in `landing-cutscene-ground.spec.ts`.
 */
export const ACT2_FESTIVAL_MARKS: Readonly<Record<FestivalCrowdId | 'hero' | 'partner' | 'jirachi' | 'celebi', StagePoint>> = {
    // The west bank.
    smeargle: { x: -168, y: -92 },
    sudowoodo: { x: -146, y: -82 },
    chansey: { x: -122, y: -94 },
    kangaskhan: { x: -98, y: -84 },
    persian: { x: -70, y: -96 },
    kecleon: { x: -48, y: -84 },
    // At the pier's foot.
    marowak: { x: -4, y: -90 },
    // The east bank, round the ferry's freight.
    tmshop: { x: 30, y: -80 },
    pachirisu: { x: 44, y: -96 },
    wobbuffet: { x: 58, y: -66 },
    pelipper: { x: 80, y: -54 },
    munchlax: { x: 102, y: -44 },
    ampharos: { x: 152, y: -46 },
    chime: { x: 166, y: -18 },
    // On the pier's boards, side by side.
    hero: { x: -11, y: -30 },
    partner: { x: 11, y: -30 },
    // Off the ground on purpose (`StageFooting` 'air'): over the water beside
    // the pair, and far out in the west bay.
    jirachi: { x: -46, y: -24 },
    celebi: { x: -150, y: -4 },
};

/** A lantern set closer to the pier's middle than this goes off its side: half its boards, and its posts. */
const PIER_HALF_WIDTH = 34;

export const ACT2_FESTIVAL_DEX_NOS = [
    ACT2_FESTIVAL_CAST.whiscash.dexNo,
    ACT2_FESTIVAL_CAST.manaphy.dexNo,
    ACT2_FESTIVAL_CAST.jirachi.dexNo,
    ACT2_FESTIVAL_CAST.kecleon.dexNo,
    ACT2_FESTIVAL_CAST.persian.dexNo,
    ACT2_FESTIVAL_CAST.ampharos.dexNo,
];

/** What the Partner's blank lantern should hold (doc 13 §8, kept as written). */
export const BLANK_LANTERN_CHOICE = {
    id: 'blank-lantern',
    promptKey: 'story.act2.festival.lantern.ask',
    options: ['name', 'song', 'fit'] as const,
} as const;
export type BlankLantern = (typeof BLANK_LANTERN_CHOICE.options)[number];

const whiscash = sceneLine('whiscash');
const manaphy = sceneLine('manaphy');
const jirachi = sceneLine('jirachi');
const partner = sceneLine('partner');
const narrator = sceneLine('narrator');

/**
 * The scene's lines. Every one in the dialog box but `chatter`, which is
 * said in overhead bubbles: 13 boxed lines (15 when the team met Celebi).
 */
export const ACT2_FESTIVAL_LINES = {
    open: [whiscash('story.act2.festival.whiscash.1', 'Happy')],
    town: [manaphy('story.act2.festival.manaphy.1', 'Joyous')],
    /** The crowd's boxed voices, in the order they speak. */
    crowd: [
        sceneLine('persian')('story.act2.festival.crowd.persian.1'),
        sceneLine('kecleon')('story.act2.festival.crowd.kecleon.1'),
        sceneLine('tmshop')('story.act2.festival.crowd.tmshop.1'),
        sceneLine('ampharos')('story.act2.festival.crowd.ampharos.1', 'Sad'),
    ],
    /** The rest of the crowd's lantern lines: overhead bubbles, never the box. */
    chatter: [
        sceneLine('kangaskhan')('story.act2.festival.crowd.kangaskhan.1'),
        sceneLine('munchlax')('story.act2.festival.crowd.munchlax.1', 'Happy'),
        sceneLine('chansey')('story.act2.festival.crowd.chansey.1', 'Happy'),
        sceneLine('wobbuffet')('story.act2.festival.crowd.wobbuffet.1'),
        sceneLine('smeargle')('story.act2.festival.crowd.smeargle.1'),
        sceneLine('pelipper')('story.act2.festival.crowd.pelipper.1'),
        sceneLine('marowak')('story.act2.festival.crowd.marowak.1'),
        sceneLine('chime')('story.act2.festival.crowd.chime.1', 'Happy'),
        sceneLine('sudowoodo')('story.act2.festival.crowd.sudowoodo.1'),
        sceneLine('pachirisu')('story.act2.festival.crowd.pachirisu.1', 'Joyous'),
    ],
    jirachi: [
        jirachi('story.act2.festival.jirachi.1'),
        narrator('story.act2.festival.jirachi.2'),
        partner('story.act2.festival.partner.1', 'Sad'),
    ],
    name: [partner('story.act2.festival.lantern.name.1')],
    song: [partner('story.act2.festival.lantern.song.1', 'Happy')],
    fit: [partner('story.act2.festival.lantern.fit.1')],
    celebi: [narrator('story.act2.festival.celebi.1'), partner('story.act2.festival.celebi.2', 'Surprised')],
    close: [narrator('story.act2.festival.close.1'), jirachi('story.act2.festival.jirachi.3', 'Happy')],
} as const satisfies Record<string, readonly SceneLine[]>;

/** Whose lantern goes on the water: the crowd's, Manaphy's (from the spring), Jirachi's and the Partner's. */
export type FestivalLanternOwner = FestivalCrowdId | 'manaphy' | 'jirachi' | 'partner';

/**
 * One beat of the lanterns going out: whose are set on the water, the
 * boxed line(s) said, and the two crowd members whose lines are bubbles
 * over them for as long as the box is up. Each pair stands at least 140px
 * apart along the bank, so their bubbles never cover each other.
 */
export interface FestivalWave {
    lanterns: readonly FestivalLanternOwner[];
    boxed: readonly SceneLine[];
    bubbles: readonly FestivalCrowdId[];
}

const L = ACT2_FESTIVAL_LINES;
export const ACT2_FESTIVAL_WAVES: readonly FestivalWave[] = [
    { lanterns: ['manaphy', 'kangaskhan', 'munchlax'], boxed: L.town, bubbles: ['kangaskhan', 'munchlax'] },
    { lanterns: ['persian', 'chansey', 'wobbuffet'], boxed: [L.crowd[0]], bubbles: ['chansey', 'wobbuffet'] },
    { lanterns: ['kecleon', 'smeargle', 'pelipper'], boxed: [L.crowd[1]], bubbles: ['smeargle', 'pelipper'] },
    { lanterns: ['tmshop', 'marowak', 'chime'], boxed: [L.crowd[2]], bubbles: ['marowak', 'chime'] },
    { lanterns: ['ampharos', 'sudowoodo', 'pachirisu'], boxed: [L.crowd[3]], bubbles: ['sudowoodo', 'pachirisu'] },
];

/**
 * How each townsfolk reacts as their line plays (`CutsceneDirector.emote`),
 * and the three who hop for it (`playNamed('Hop')`, Idle on a sheet
 * without one).
 */
export const ACT2_FESTIVAL_REACTIONS: Readonly<Record<FestivalCrowdId, { glyph: string; hop?: true }>> = {
    persian: { glyph: '♪' },
    kecleon: { glyph: '…' },
    tmshop: { glyph: '…' },
    ampharos: { glyph: '…' },
    chansey: { glyph: '♪' },
    kangaskhan: { glyph: '…' },
    wobbuffet: { glyph: '!', hop: true },
    chime: { glyph: '♪' },
    pelipper: { glyph: '💢' },
    marowak: { glyph: '…' },
    munchlax: { glyph: '♪', hop: true },
    pachirisu: { glyph: '!', hop: true },
    smeargle: { glyph: '♪' },
    sudowoodo: { glyph: '?' },
};

/** The one-shot a happy townsfolk plays; a sheet without it plays Idle (`PMDAnimationDriver`). */
export const FESTIVAL_HOP = 'Hop';

/** The camera's two looks: the bank's crowd, and the pier's end. */
const BANK_VIEW_DY = -48;
const PIER_VIEW_DY = -16;

/**
 * What the festival asks of its cast (`CutsceneStage.ensureLoaded`): Idle,
 * with Walk as `setIdle`'s fallback, for everyone; `Hop` for the three who
 * hop (its fallback, Idle, is already in); Celebi only when it will appear.
 */
export function act2FestivalAnimations(script: StoryScript, opts: { celebiMet: boolean }): CutsceneAnimationDecl {
    const hoppers = new Set<string>(
        ACT2_FESTIVAL_CROWD.filter(id => ACT2_FESTIVAL_REACTIONS[id].hop).map(id => ACT2_FESTIVAL_CAST[id].species),
    );
    const species = new Set<string>([
        ...ACT2_FESTIVAL_CROWD.map(id => ACT2_FESTIVAL_CAST[id].species),
        ACT2_FESTIVAL_CAST.jirachi.species,
        script.cast.hero.species,
        script.cast.partner.species,
        ...(opts.celebiMet ? [ACT2_FESTIVAL_CAST.celebi.species] : []),
    ]);
    return [...species].map(name => ({
        species: name,
        animations: hoppers.has(name) ? [...CUTSCENE_WALK_ANIMATIONS, FESTIVAL_HOP] : CUTSCENE_WALK_ANIMATIONS,
    }));
}

/**
 * Where an owner's lantern is set on the water, and which way it drifts:
 * straight down from where they stand to the water's edge (off the pier's
 * side when they stand at its foot), drifting out to sea and away from the
 * pier. Manaphy's is set from the spring onto the water by the pier's foot;
 * Jirachi's and the Partner's off the pier's two sides, blank
 * (`at` is the actor where it stands, so a sprite the ground moved off its
 * mark still floats its own).
 */
export function festivalLantern(owner: FestivalLanternOwner, at: StagePoint, pond: StagePoint, index = 0): LanternLaunch {
    switch (owner) {
        case 'manaphy':
            return { x: pond.x + 130, y: pond.y + 26, drift: { x: -8, y: 24 } };
        case 'jirachi':
        case 'partner':
            return blankLantern(owner === 'jirachi' ? -1 : 1, at, pond);
        default:
            return bankLantern(at, pond, index);
    }
}

/** How close to the pier's middle a blank lantern may go in: past its boards and its lamp posts. */
const BLANK_LANTERN_MIN_DX = 54;

/**
 * A blank lantern, put in off the pier's side by its owner (where they
 * stand, not where their mark is), on their side of the pier, never nearer
 * its middle than `BLANK_LANTERN_MIN_DX`.
 * `side` breaks the tie for an owner at the pier's middle (Jirachi left,
 * the Partner right).
 */
function blankLantern(side: -1 | 1, at: StagePoint, pond: StagePoint): LanternLaunch {
    const dx = at.x - pond.x;
    const toward = dx === 0 ? side : Math.sign(dx);
    const x = pond.x + toward * Math.max(BLANK_LANTERN_MIN_DX, Math.abs(dx));
    return { x, y: pond.y - 8, drift: { x: toward * 10, y: 34 }, blank: true };
}

/**
 * A lantern set from the bank: straight down from where its owner stands to
 * the water's edge there (`LANDING_WATERLINE`) (off the pier's side, the side they stand on, when they
 * stand at its foot), drifting out to sea and away from the pier. `index`
 * staggers the row so neighbours do not sit in one line. A4-4a's bank sets
 * its lanterns the same way.
 */
export function bankLantern(at: StagePoint, pond: StagePoint, index = 0): LanternLaunch {
    const onPier = Math.abs(at.x - pond.x) < PIER_HALF_WIDTH;
    // Its paper's half-width off the boards, so it floats beside the pier, never on its edge.
    const x = onPier ? pond.x + (at.x > pond.x ? 1 : -1) * (PIER_HALF_WIDTH + LANTERN.radius) : at.x;
    const y = landingWaterlineAt(x) + LANTERN.radius + 3 + (index % 2) * 4;
    return { x, y, drift: { x: (x - pond.x) * 0.12, y: 22 + (index % 3) * 6 } };
}

/** The warm light the festival's lanterns throw over the water round the pier, both festivals' and the afterglow's. */
export function festivalPondLight(pond: StagePoint): LanternPond {
    return { x: pond.x, y: pond.y + 6, radiusX: 170, radiusY: 46 };
}

/** Every A2-4b lantern in the order it goes out: the waves', then Jirachi's and the Partner's, blank, last. */
export const ACT2_FESTIVAL_LANTERN_ORDER: readonly FestivalLanternOwner[] = [
    ...ACT2_FESTIVAL_WAVES.flatMap(wave => wave.lanterns),
    'jirachi',
    'partner',
];

/**
 * A2-4b's lanterns after the scene, for the rest of the festival day
 * (`festival-afterglow.ts`): every owner's, set as the scene sets it but
 * from the owner's mark (nobody stands there any more), so `settled` puts
 * each where the scene's drift ended. Manaphy's is set from the spring.
 */
export function act2AfterglowLanterns(pond: StagePoint, spring: StagePoint | null): LanternLaunch[] {
    return ACT2_FESTIVAL_LANTERN_ORDER.map((owner, i) =>
        festivalLantern(owner, owner === 'manaphy' ? (spring ?? pond) : mark(pond, ACT2_FESTIVAL_MARKS[owner]), pond, i),
    );
}

const mark = (pond: StagePoint, offset: StagePoint): StagePoint => ({ x: pond.x + offset.x, y: pond.y + offset.y });

interface Staged {
    crowd: Map<FestivalCrowdId, StageActor>;
    hero: StageActor | null;
    partner: StageActor | null;
    jirachi: StageActor | null;
}

/** The scene. Resolves with the `blank-lantern` answer, null when the box closed unanswered. */
export async function playLanternFestival(
    ctx: Act2LandingContext,
    opts: { celebiMet: boolean },
): Promise<BlankLantern | null> {
    const say = castLines(ctx.script, ACT2_FESTIVAL_CAST, ctx.speciesName);
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    const pond = LANDING_FESTIVAL_POINT;
    const spring = ctx.stationAt('spring');
    const { stage, director, script } = ctx;

    /** Camera moves are 0ms under reduced motion: a cut. */
    const look = async (point: StagePoint, ms: number): Promise<void> => {
        if (still) {
            camera.stopFollow();
            camera.centerOn(point.x, point.y);
            return;
        }
        await bounded(director.panTo(point, ms));
    };
    const react = (target: { x: number; y: number } | null | undefined, glyph: string): void => {
        if (target) void bounded(director.emote(target, glyph));
    };
    const hop = (actor: StageActor | undefined): void => {
        if (!actor || still) return;
        actor.driver.playNamed(FESTIVAL_HOP, actor.direction);
        actor.sprite.once?.('animationcomplete', () => {
            if (actor.sprite.active) actor.driver.setIdle(actor.direction);
        });
    };

    let faded = false;
    let light: { destroy(): void } | null = null;
    let water: LanternWater | null = null;
    const bubbles = new Set<{ destroy(): void }>();
    const staged: Staged = { crowd: new Map(), hero: null, partner: null, jirachi: null };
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
        await bounded(stageCast(ctx, pond, staged));
        const bank = mark(pond, { x: 0, y: BANK_VIEW_DY });
        camera.stopFollow();
        camera.centerOn(bank.x, bank.y);
        if (faded) camera.fadeIn(700, 0, 0, 0);

        const hero: StagePoint = staged.hero?.sprite ?? ctx.playerSprite;
        const owner = (who: FestivalLanternOwner): StagePoint =>
            who === 'manaphy'
                ? (spring ?? pond)
                : who === 'jirachi'
                  ? (staged.jirachi?.sprite ?? mark(pond, ACT2_FESTIVAL_MARKS.jirachi))
                  : who === 'partner'
                    ? (staged.partner?.sprite ?? mark(pond, ACT2_FESTIVAL_MARKS.partner))
                    : (staged.crowd.get(who)?.sprite ?? mark(pond, ACT2_FESTIVAL_MARKS[who]));
        let launched = 0;
        const launch = (owners: readonly FestivalLanternOwner[]) =>
            bounded(water!.launch(owners.map(who => festivalLantern(who, owner(who), pond, launched++)), { staggerMs: 300 }));
        water = setLanterns(ctx.scene, {
            pond: festivalPondLight(pond),
            expected: ACT2_FESTIVAL_CROWD.length + 3,
            reducedMotion: still,
            // The bands brighten a night tint; a night of the map's own has none.
            sky: !ctx.nightfall,
            ...ctx.floatingLanterns,
        });
        ctx.lanternLight?.(water);

        // Whiscash, up beside the pier, says what the festival is.
        ctx.faceStation?.('pond', hero);
        react(LANDING_FESTIVAL_WHISCASH, '♪');
        await ctx.say(say(L.open));

        // The lanterns go out, a few at a time, the crowd talking.
        for (const wave of ACT2_FESTIVAL_WAVES) {
            void launch(wave.lanterns);
            for (const line of wave.boxed) {
                if (line.who === 'manaphy') {
                    if (spring) ctx.faceStation?.('spring', pond);
                    react(spring, '!');
                } else {
                    const speaker = staged.crowd.get(line.who as FestivalCrowdId);
                    speaker?.faceToward(hero);
                    react(speaker?.sprite, ACT2_FESTIVAL_REACTIONS[line.who as FestivalCrowdId].glyph);
                }
            }
            for (const id of wave.bubbles) {
                const speaker = staged.crowd.get(id);
                if (!speaker) continue;
                speaker.faceToward(pond);
                react(speaker.sprite, ACT2_FESTIVAL_REACTIONS[id].glyph);
                if (ACT2_FESTIVAL_REACTIONS[id].hop) hop(speaker);
                const [line] = say(L.chatter.filter(entry => entry.who === id));
                const bubble = line ? ctx.bubbleOver?.(speaker.sprite, line.text, line.speaker?.name ?? '') : null;
                if (bubble) bubbles.add(bubble);
            }
            try {
                await ctx.say(say(wave.boxed));
            } finally {
                for (const bubble of bubbles) bubble.destroy();
                bubbles.clear();
            }
        }

        // Along the pier to its end: Jirachi's lantern, then the Partner's.
        await look(mark(pond, { x: 0, y: PIER_VIEW_DY }), 900);
        react(staged.jirachi?.sprite, '…');
        await ctx.say(say([L.jirachi[0]]));
        void launch(['jirachi']);
        await ctx.say(say([L.jirachi[1]]));
        staged.partner?.faceToward(hero);
        staged.hero?.faceToward(staged.partner?.sprite ?? pond);
        react(staged.partner?.sprite, '…');
        await ctx.say(say([L.jirachi[2]]));
        const result = await ctx.say([
            script.choice(
                BLANK_LANTERN_CHOICE.id,
                BLANK_LANTERN_CHOICE.promptKey,
                [...BLANK_LANTERN_CHOICE.options],
                script.cast.partner,
            ),
        ]);
        const picked = result[BLANK_LANTERN_CHOICE.id];
        const answer = (BLANK_LANTERN_CHOICE.options as readonly string[]).includes(picked ?? '')
            ? (picked as BlankLantern)
            : null;
        if (answer) await ctx.say(say(L[answer]));
        // The Partner's goes out last, blank, beside Jirachi's.
        staged.partner?.faceToward(pond);
        staged.hero?.faceToward(pond);
        await launch(['partner']);

        if (opts.celebiMet) await playCelebi(ctx, pond, staged, still, say);
        react(staged.jirachi?.sprite, '♪');
        await ctx.say(say(L.close));
        if (faded) await bounded(ctx.fadeOut!(900));
        return answer;
    } finally {
        for (const bubble of bubbles) bubble.destroy();
        bubbles.clear();
        water?.destroy();
        light?.destroy();
        stage.destroyAll();
        ctx.placeStation?.('pond', null);
        ctx.faceStation?.('pond', null);
        ctx.faceStation?.('spring', null);
        ctx.setPlayerVisible?.(true);
        ctx.restoreTheme?.();
        ctx.restoreCamera();
        if (faded) camera.fadeIn(700, 0, 0, 0);
    }
}

/** Everyone on stage at once, each load in parallel; a sprite that will not load leaves its line to the box. */
async function stageCast(ctx: Act2LandingContext, pond: StagePoint, staged: Staged): Promise<void> {
    const { stage, script } = ctx;
    const at = (who: keyof typeof ACT2_FESTIVAL_MARKS) => mark(pond, ACT2_FESTIVAL_MARKS[who]);
    const crowd = ACT2_FESTIVAL_CROWD.map(async id => {
        const actor = await stage.spawn(ACT2_FESTIVAL_CAST[id].species, at(id), {
            facing: 'down',
            ...(id === 'tmshop' ? { variant: TM_KECLEON_COAT } : {}),
        });
        if (actor) {
            actor.faceToward(pond);
            staged.crowd.set(id, actor);
        }
    });
    const pair = (async () => {
        staged.hero = await stage.spawn(script.cast.hero.species, at('hero'), {
            facing: 'down',
            variant: spriteVariantFor(script.cast.hero),
        });
        staged.partner = await stage.spawn(script.cast.partner.species, at('partner'), {
            facing: 'down',
            variant: spriteVariantFor(script.cast.partner),
        });
    })();
    // Drowsy, floating over the pier's end (off the ground on purpose: `StageFooting`).
    const star = (async () => {
        staged.jirachi = await stage.spawn(ACT2_FESTIVAL_CAST.jirachi.species, at('jirachi'), {
            facing: 'down',
            depth: 41,
            footing: 'air',
        });
    })();
    await Promise.all([...crowd, pair, star]);
}

/** Celebi at the far edge of the pond, gone by the time the Partner turns to look. */
async function playCelebi(
    ctx: Act2LandingContext,
    pond: StagePoint,
    staged: Staged,
    still: boolean,
    say: (table: readonly SceneLine[]) => StoryLine[],
): Promise<void> {
    const spot = mark(pond, ACT2_FESTIVAL_MARKS.celebi);
    const celebi = await bounded(
        ctx.stage.spawn(ACT2_FESTIVAL_CAST.celebi.species, spot, { facing: 'right', depth: 41, footing: 'air' }),
    );
    await ctx.say(say([L.celebi[0]]));
    if (celebi) {
        if (still) celebi.setAlpha(0);
        else await bounded(celebi.fadeTo(0, 600));
        ctx.stage.remove(celebi);
    }
    staged.partner?.faceToward(spot);
    if (staged.partner) void bounded(ctx.director.emote(staged.partner.sprite, '?'));
    await ctx.say(say([L.celebi[1]]));
}
