import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../testing/en-pack';
import {
    isKeeperDirection,
    isKeeperStagingDirection,
    isKeeperVariant,
    keeperSceneBeats,
    keeperSceneKeys,
    readKeeperConditions,
    resolveKeeperBlock,
    type KeeperBeat,
    type KeeperBlock,
    type KeeperCondition,
    type KeeperLine,
    type KeeperSceneSpec,
} from './keeper-scene';
import { CHIME_NORTHERN_RANGE_FLAG, CHIME_SKY_TOWER_FLAG } from './keeper-scenes.act2';
import {
    ACT3_KEEPER_SCENES,
    ACT3_STAGING,
    ARCEUS_FIRST,
    BUYER_SHADOW_CAST,
    CHIME_BELL,
    CHIME_VERDICT_CHOICE_ID,
    CORSOLA_BOUND,
    DARKRAI_FIRST,
    DIALGA_FIRST,
    KYUREM_FIRST,
    PACHIRISU_BOUND,
    PALKIA_FIRST,
    WINGULL_BOUND,
} from './keeper-scenes.act3';
import { buildBossArena } from '../lib/boss/boss-arena-builder';
import { bossCutsceneCenter, bossCutsceneFlanks, bossCutsceneTile } from '../lib/boss/boss-cutscene-staging';
import { keeperSceneAnimations } from './cutscene-assets';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { TerrainType } from '../../../shared/lib/floor-generator';
import { BOSS_ENCOUNTERS, bossStoryBeatOf } from '../config/boss-encounters.config';
import { CHIME_BELL_MOVES, SKYREACH_BELL_ID, storyRun } from '../../story/config/story-runs.config';
import { SUMMIT_BACKDROP, SUMMIT_STAGING } from '../../story/scenes/summit-staging';

const keysOf = (beats: readonly KeeperBeat[]) => beats.filter(entry => !isKeeperDirection(entry)).map(entry => ('key' in entry ? entry.key : ''));

async function holdsFor(spec: typeof CHIME_BELL, flags: string[]): Promise<(condition: KeeperCondition) => boolean> {
    return readKeeperConditions(
        spec,
        { getChoice: async () => null, getStoryFlag: async flag => flags.includes(flag), hasBeat: async () => false },
        () => false,
    );
}

describe("Act 3's Keeper scenes (doc 70 §4, §6)", () => {
    it('has an English line for every key every spec can say', () => {
        for (const [name, spec] of Object.entries(ACT3_KEEPER_SCENES)) {
            for (const key of keeperSceneKeys(spec)) expect(typeof enNode(key), `${name}: ${key}`).toBe('string');
        }
    });

    it('plays Dialga, Palkia and Phione as story Keepers on their Act 3 beats', () => {
        expect(bossStoryBeatOf('temporal-tower')).toBe('act3.dialga');
        expect(bossStoryBeatOf('spacial-rift')).toBe('act3.palkia');
        expect(bossStoryBeatOf('miracle-sea')).toBe('act3.phione');
        expect(DIALGA_FIRST.mood).toBe('loud');
        // Palkia names Dialga's half; Dialga names Palkia's (doc 70 §4).
        expect(keeperSceneKeys(PALKIA_FIRST)).toContain('story.keeper.palkia.first.intro.6');
    });

    it("fights Chime under the bell at the end of the Skyreach run, which plays act3.chime", () => {
        const run = storyRun(SKYREACH_BELL_ID);
        expect(run?.beat).toBe('act3.chime');
        expect(run?.def.floors).toBe(1);
        // On its chain of light, ringing Heal Bell (doc 70 §14 item 8).
        expect(run?.crew).toEqual([{ species: 'Chimecho', dexNo: 358, moves: CHIME_BELL_MOVES, chain: { from: 'up' } }]);
        expect(Object.keys(BOSS_ENCOUNTERS)).toContain(SKYREACH_BELL_ID);
        expect(CHIME_BELL.keeperName).toBe('Chime');
    });

    it('Chime quotes what the team said on its Act 2 guest runs, or its own line when neither', async () => {
        const none = keysOf(resolveKeeperBlock(CHIME_BELL.intro, await holdsFor(CHIME_BELL, [])));
        expect(none).toContain('story.act3.chime.bell.intro.kind');
        expect(none).not.toContain('story.act3.chime.bell.intro.northern-range');
        expect(none).not.toContain('story.act3.chime.bell.intro.sky-tower');
        const both = keysOf(resolveKeeperBlock(CHIME_BELL.intro, await holdsFor(CHIME_BELL, [CHIME_NORTHERN_RANGE_FLAG, CHIME_SKY_TOWER_FLAG])));
        expect(both).toEqual(expect.arrayContaining(['story.act3.chime.bell.intro.northern-range', 'story.act3.chime.bell.intro.sky-tower']));
        expect(both).not.toContain('story.act3.chime.bell.intro.kind');
    });

    it("asks the hero's verdict after Chime is pulled away, and the Partner answers any of them the same", () => {
        expect(CHIME_BELL.outroChoice).toMatchObject({ id: CHIME_VERDICT_CHOICE_ID, asker: 'hero', options: ['forgive', 'blame', 'silent'] });
        expect(CHIME_BELL.outro.some(entry => 'leave' in entry && entry.leave === 'keeper')).toBe(true);
        expect(keysOf(CHIME_BELL.after as KeeperBeat[])).toEqual(['story.act3.chime.bell.after.1']);
        // "I thought it wanted to listen to them" kept exactly (doc 70 §17 Q3).
        expect(enNode('story.act3.chime.bell.intro.10')).toContain('I thought it wanted to listen to them.');
    });
});

describe('The buyer at the end of Chime\'s chain (owner 2026-11-29, report §6 change 3)', () => {
    it('stages a Pecharunt shadow, never itself, and gives it no line', () => {
        expect(CHIME_BELL.cast).toEqual([BUYER_SHADOW_CAST]);
        expect(BUYER_SHADOW_CAST).toMatchObject({ species: 'Pecharunt', dexNo: 1025, silhouette: true });
        expect(keeperSceneKeys(CHIME_BELL).some(key => key.includes('pecharunt'))).toBe(false);
        const said = (block: KeeperBlock) => (block as KeeperBeat[]).filter(entry => !isKeeperDirection(entry)) as KeeperLine[];
        expect([CHIME_BELL.intro, CHIME_BELL.outro, CHIME_BELL.after ?? []].flatMap(said).some(line => line.who === `cast:${BUYER_SHADOW_CAST.id}`)).toBe(false);
    });

    it('shows the shape as Chime is drawn up, giggles after Chime is gone, and the hero saw it', () => {
        const outro = CHIME_BELL.outro as KeeperBeat[];
        const at = (match: (entry: KeeperBeat) => boolean) => outro.findIndex(match);
        const drawnUp = at(entry => 'key' in entry && entry.key === 'story.act3.chime.bell.outro.0');
        const enters = at(entry => 'enter' in entry && entry.enter === 'shadow');
        const chimeGone = at(entry => 'leave' in entry && entry.leave === 'keeper');
        const giggle = at(entry => 'key' in entry && entry.key === 'story.act3.chime.bell.outro.giggle');
        const goes = at(entry => 'leave' in entry && entry.leave === 'shadow');
        const saw = at(entry => 'key' in entry && entry.key === 'story.act3.chime.bell.outro.shape');
        expect(enters).toBe(drawnUp + 1);
        expect(chimeGone).toBeGreaterThan(enters);
        expect(giggle).toBe(chimeGone + 1);
        expect(goes).toBe(giggle + 1);
        expect(saw).toBeGreaterThan(goes);
        expect(outro[giggle]).toEqual({ who: 'narrator', key: 'story.act3.chime.bell.outro.giggle' });
        expect(outro[saw]).toMatchObject({ who: 'hero', thought: true });
        expect(enNode('story.act3.chime.bell.outro.giggle')).toBe('Ehehe~.');
    });
});

describe("Act 3's key Keepers, staged (Arceus, Dialga, Darkrai)", () => {
    const STAGED = { Arceus: ARCEUS_FIRST, Dialga: DIALGA_FIRST, Darkrai: DARKRAI_FIRST } as const;
    /** A block with both sides of every variant, in order. */
    const flat = (block: KeeperBlock): KeeperBeat[] => block.flatMap(entry => (isKeeperVariant(entry) ? [...entry.lines, ...(entry.otherwise ?? [])] : [entry]));
    const spoken = (spec: KeeperSceneSpec) => keeperSceneKeys(spec).length;
    /** The scene's moves: everything staged but a turn and a glyph. */
    const moves = (spec: KeeperSceneSpec) =>
        keeperSceneBeats(spec).filter(entry => isKeeperDirection(entry) && isKeeperStagingDirection(entry) && !('face' in entry) && !('emote' in entry));

    it('keeps every scene its length: the same lines, staging only between them', () => {
        // What one save hears, as the ticket counts it: the money line in,
        // one side of each variant and one reply, the choice's box out.
        const heard = (spec: KeeperSceneSpec) =>
            [spec.intro, spec.challenge, spec.outro].map(block => resolveKeeperBlock(block, () => true).filter(entry => !isKeeperDirection(entry)).length).reduce((a, b) => a + b, 0) +
            (spec.choice?.replies[spec.choice.options[0]] ?? []).filter(entry => !isKeeperDirection(entry)).length +
            (spec.reward ? 1 : 0);
        // Owner playtest 2026-11-29 added the pair's talk after the fight (seven lines, `talk.0` to `talk.6`).
        expect(heard(DIALGA_FIRST)).toBe(19);
        // #5072 R56 added two of Darkrai's lines (8b, 9b): the town is named.
        expect(heard(DARKRAI_FIRST)).toBe(15);
        expect(heard(ARCEUS_FIRST)).toBe(16);
        const choiceKeys = (spec: KeeperSceneSpec) => (spec.choice ? 1 + spec.choice.options.length : 0);
        expect(spoken(DIALGA_FIRST)).toBe(19);
        expect(spoken(DARKRAI_FIRST) - choiceKeys(DARKRAI_FIRST)).toBe(16);
        expect(spoken(ARCEUS_FIRST) - choiceKeys(ARCEUS_FIRST)).toBe(18);
    });

    it('gives each scene its one move', () => {
        expect(moves(ARCEUS_FIRST)).toEqual([{ walk: 'keeper', to: ACT3_STAGING.arceusStep }]);
        expect(moves(DIALGA_FIRST)).toEqual([{ flash: 1 }]);
        expect(DIALGA_FIRST.outro.slice(0, 4)).toContainEqual({ pause: ACT3_STAGING.dialgaStoppedMs });
        expect(moves(DARKRAI_FIRST)).toEqual([
            { walk: 'keeper', to: ACT3_STAGING.darkraiDrift },
            { walk: 'hero', to: ACT3_STAGING.heroBetween },
        ]);
    });

    it("plays Dialga's stopped second before the line that tells it", () => {
        const outro = DIALGA_FIRST.outro as KeeperBeat[];
        const told = outro.findIndex(entry => !isKeeperDirection(entry) && entry.key === 'story.keeper.dialga.first.outro.0');
        const flash = outro.findIndex(entry => 'flash' in entry);
        const held = outro.findIndex(entry => 'pause' in entry);
        expect(flash).toBeGreaterThanOrEqual(0);
        expect(flash).toBeLessThan(held);
        expect(held).toBeLessThan(told);
    });

    it("puts Darkrai's drift and the hero's step on its threat", () => {
        const challenge = flat(DARKRAI_FIRST.challenge);
        const at = (match: (entry: KeeperBeat) => boolean) => challenge.findIndex(match);
        const drift = at(entry => 'walk' in entry && entry.walk === 'keeper');
        const threat = at(entry => !isKeeperDirection(entry) && entry.key === 'story.keeper.darkrai.first.challenge.1');
        const step = at(entry => 'walk' in entry && entry.walk === 'hero');
        expect(drift).toBeLessThan(threat);
        expect(threat).toBeLessThan(step);
    });

    it('turns the hero and the Partner to the Keeper, and pops a glyph before every line of theirs', () => {
        for (const [name, spec] of Object.entries(STAGED)) {
            expect(flat(spec.intro).slice(0, 2), name).toEqual([
                { face: 'hero', to: 'keeper' },
                { face: 'partner', to: 'keeper' },
            ]);
            const blocks = [
                flat(spec.intro),
                flat(spec.challenge),
                flat(spec.outro),
                ...Object.values(spec.choice?.replies ?? {}),
            ];
            for (const block of blocks) {
                block.forEach((entry, i) => {
                    if (isKeeperDirection(entry) || (entry.who !== 'hero' && entry.who !== 'partner')) return;
                    expect(block[i - 1], `${name}: ${entry.key}`).toEqual({ emote: entry.who, glyph: expect.any(String) });
                });
            }
        }
    });

    it('turns the Keeper to whoever it answers', () => {
        for (const [name, spec] of Object.entries(STAGED)) {
            for (const block of [flat(spec.intro), flat(spec.challenge), flat(spec.outro)]) {
                let lastLead: 'hero' | 'partner' | null = null;
                let turnedTo: string | null = null;
                for (const entry of block) {
                    if (isKeeperDirection(entry)) {
                        if ('face' in entry && entry.face === 'keeper') turnedTo = entry.to;
                        continue;
                    }
                    if (entry.who === 'hero' || entry.who === 'partner') {
                        lastLead = entry.who;
                        turnedTo = null;
                    } else if (entry.who === 'keeper' && lastLead) {
                        expect(turnedTo, `${name}: ${entry.key} answers the ${lastLead}`).toBe(lastLead);
                        lastLead = null;
                    }
                }
            }
        }
        // Arceus's "There." answers the Partner's reply to the vow.
        expect(flat(ARCEUS_FIRST.challenge)[0]).toEqual({ face: 'keeper', to: 'partner' });
    });

    it('stands every walk on the floor of the boss arena, where the ticket says', () => {
        const arena = buildBossArena(1);
        const keeper = bossCutsceneTile(arena);
        const heroAt = bossCutsceneCenter(arena);
        const [partnerAt] = bossCutsceneFlanks(heroAt, 1);
        const off = (tile: { x: number; y: number }) => ({ x: tile.x - keeper.x, y: tile.y - keeper.y });
        const tile = (offset: { x: number; y: number }) => ({ x: keeper.x + offset.x, y: keeper.y + offset.y });
        const floor = (at: { x: number; y: number }) => arena.tiles[at.x]?.[at.y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
        // The geometry the offsets were written against.
        expect(off(heroAt)).toEqual({ x: 0, y: 4 });
        expect(off(partnerAt)).toEqual({ x: -1, y: 5 });
        for (const offset of [ACT3_STAGING.arceusStep, ACT3_STAGING.darkraiDrift, ACT3_STAGING.heroBetween]) expect(floor(tile(offset))).toBe(true);
        const chebyshev = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

        // Arceus steps toward the hero, and stops short of the hero's tile.
        const step = tile(ACT3_STAGING.arceusStep);
        expect(step.x).toBe(heroAt.x);
        expect(step.y).toBeGreaterThan(keeper.y);
        expect(step.y).toBeLessThan(heroAt.y);

        // Darkrai closes on the Partner; the hero ends on the Partner's column, between them.
        const drift = tile(ACT3_STAGING.darkraiDrift);
        const between = tile(ACT3_STAGING.heroBetween);
        expect(chebyshev(drift, partnerAt)).toBeLessThan(chebyshev(keeper, partnerAt));
        expect(between.x).toBe(partnerAt.x);
        expect(drift.x).toBe(partnerAt.x);
        expect(between.y).toBeGreaterThan(drift.y);
        expect(between.y).toBeLessThan(partnerAt.y);
        expect(between).not.toEqual(heroAt);
    });

    it('plays no { anim }, so each declares only the walk set it spawns with', () => {
        for (const [name, spec] of Object.entries(STAGED)) {
            const needs = keeperSceneAnimations(spec, name);
            expect(needs.hero, name).toEqual([]);
            expect(needs.partner, name).toEqual([]);
            for (const body of needs.stage) expect([...body.animations].sort(), name).toEqual([...CUTSCENE_WALK_ANIMATIONS].sort());
        }
    });
});

describe('Kyurem shows the two it guards (A3-7d, owner R18)', () => {
    /** A block as the runner reads it: each line's key, or the direction's own kind. */
    const shape = (block: KeeperBlock) =>
        block.map(entry => {
            if (isKeeperVariant(entry)) return 'variant';
            if (!isKeeperDirection(entry)) return entry.key;
            if ('black' in entry) return entry.black ? `black:${entry.backdrop ?? ''}` : 'room';
            if ('cameo' in entry) return `cameo:${entry.cameo.species}@${entry.cameo.at.x},${entry.cameo.at.y}`;
            return Object.keys(entry)[0];
        });
    const A = SUMMIT_STAGING.alakazam;
    const T = SUMMIT_STAGING.tyranitar;

    it('opens on the summit with Alakazam and Tyranitar on the map\'s marks, then comes back to the room for Kyurem', () => {
        expect(shape(KYUREM_FIRST.intro).slice(0, 7)).toEqual([
            `black:${SUMMIT_BACKDROP}`,
            `cameo:Alakazam@${A.x},${A.y}`,
            `cameo:Tyranitar@${T.x},${T.y}`,
            'story.keeper.kyurem.first.intro.0',
            'room',
            'story.keeper.kyurem.first.intro.1',
            'story.keeper.kyurem.first.intro.2',
        ]);
    });

    it('turns back to the summit for the line that names Alakazam, and the block\'s end lifts it', () => {
        expect(shape(KYUREM_FIRST.outro)).toEqual([
            'story.keeper.kyurem.first.outro.1',
            `black:${SUMMIT_BACKDROP}`,
            `cameo:Alakazam@${A.x},${A.y}`,
            `cameo:Tyranitar@${T.x},${T.y}`,
            'story.keeper.kyurem.first.outro.2',
        ]);
    });

    it('says the same lines as before: the staging is only between them', () => {
        expect(keeperSceneKeys(KYUREM_FIRST)).toEqual(
            expect.arrayContaining([
                'story.keeper.kyurem.first.intro.0',
                'story.keeper.kyurem.first.intro.4',
                'story.keeper.kyurem.first.intro.zekrom',
                'story.keeper.kyurem.first.intro.reshiram',
                'story.keeper.kyurem.first.outro.1',
                'story.keeper.kyurem.first.outro.2',
            ]),
        );
    });
});

describe('The three mochi-bound, staged on a live floor (doc 70 §8.1)', () => {
    const BOUND = { Corsola: CORSOLA_BOUND, Wingull: WINGULL_BOUND, Pachirisu: PACHIRISU_BOUND } as const;
    const slug = (name: string) => name.toLowerCase();
    const directions = (block: KeeperBlock) => block.filter(entry => isKeeperDirection(entry));

    it('says the same five lines as before, in the same order, with the giggle after the chain snaps (Corsola, the first, says more)', () => {
        // Owner playtest 2026-11-29 (point 62: "what was that scene all about"):
        // Corsola is asked where the shells go and says what happened to it,
        // its old five lines still in their order among the new.
        const corsola = 'story.act3.mochi.corsola';
        expect(keysOf(CORSOLA_BOUND.intro as KeeperBeat[])).toEqual([0, 1, 2, 3, 4, 5, 6].map(n => `${corsola}.bound.${n}`));
        // Owner 2026-11-29: the buyer's giggle down the snapped chain, and a hero's line on it, right after it snaps.
        expect(keysOf(CORSOLA_BOUND.outro as KeeperBeat[])).toEqual([0, 'giggle', 'shiver', 3, 4, 5, 6, 1, 7, 2].map(n => `${corsola}.freed.${n}`));
        expect(CORSOLA_BOUND.challenge).toEqual([]);
        for (const [name, spec] of Object.entries(BOUND)) {
            if (spec === CORSOLA_BOUND) continue;
            const at = `story.act3.mochi.${slug(name)}`;
            expect(keysOf(spec.intro as KeeperBeat[]), name).toEqual([`${at}.bound.0`, `${at}.bound.1`]);
            expect(keysOf(spec.outro as KeeperBeat[]), name).toEqual([`${at}.freed.0`, `${at}.freed.giggle`, `${at}.freed.guess`, `${at}.freed.1`, `${at}.freed.2`]);
            expect(spec.challenge, name).toEqual([]);
            expect(keeperSceneKeys(spec), name).toHaveLength(7);
        }
        expect(WINGULL_BOUND.keeperName).toBe('Wingull');
    });

    it('moves nobody in the intro, which plays over the live mini-boss', () => {
        for (const [name, spec] of Object.entries(BOUND)) {
            const intro = directions(spec.intro);
            expect(intro.some(entry => 'walk' in entry), name).toBe(false);
            expect(intro.slice(0, 2), name).toEqual([
                { face: 'hero', to: 'keeper' },
                { face: 'partner', to: 'keeper' },
            ]);
            expect(intro, name).toContainEqual({ emote: 'keeper', glyph: '…' });
            expect(intro, name).toContainEqual({ shake: 'light' });
            expect(intro.at(-1), name).toEqual({ emote: 'partner', glyph: '!' });
        }
        // The Wingull glides past asleep: a sleep pose, at rest where its manifest has none.
        expect(directions(WINGULL_BOUND.intro)).toContainEqual({ anim: 'keeper', name: 'Sleep', fallback: 'Idle' });
    });

    it('wakes the stand-in, turns it to the hero, and walks it home after the last line', () => {
        for (const [name, spec] of Object.entries(BOUND)) {
            const outro = spec.outro as KeeperBeat[];
            const wake = outro.findIndex(entry => 'anim' in entry);
            const glyph = outro.findIndex(entry => 'emote' in entry && entry.emote === 'keeper');
            const turn = outro.findIndex(entry => 'face' in entry && entry.face === 'keeper' && entry.to === 'hero');
            const says = outro.findIndex(entry => !isKeeperDirection(entry) && entry.key.endsWith('.freed.1'));
            expect(outro[wake], name).toEqual({ anim: 'keeper', name: expect.stringMatching(/^(Nod|Hop)$/), fallback: expect.any(String) });
            expect(wake, name).toBeLessThan(glyph);
            expect(glyph, name).toBeLessThan(turn);
            expect(turn, name).toBeLessThan(says);
            const walks = outro.filter(entry => 'walk' in entry);
            expect(walks, name).toHaveLength(1);
            expect(walks[0], name).toMatchObject({ walk: 'keeper' });
            // The walk is the outro's last beat: the stand-in is taken down after it.
            expect(outro.at(-1), name).toBe(walks[0]);
            const to = (walks[0] as { to: { x: number; y: number } }).to;
            expect(Math.max(Math.abs(to.x), Math.abs(to.y)), name).toBeGreaterThanOrEqual(2);
        }
    });

    it('declares every { anim } through keeperSceneAnimations, fallbacks included', () => {
        for (const [name, spec] of Object.entries(BOUND)) {
            const needs = keeperSceneAnimations(spec, name);
            const played = keeperSceneBeats(spec).flatMap(entry =>
                isKeeperDirection(entry) && 'anim' in entry ? [entry.name, ...(entry.fallback ? [entry.fallback] : [])] : [],
            );
            expect(played.length, name).toBeGreaterThan(0);
            expect(needs.hero, name).toEqual([]);
            expect(needs.partner, name).toEqual([]);
            const [keeper] = needs.stage;
            expect(keeper?.species, name).toBe(name);
            expect(keeper?.animations, name).toEqual(expect.arrayContaining([...CUTSCENE_WALK_ANIMATIONS, ...played]));
        }
    });
});
