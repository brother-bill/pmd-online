import { describe, expect, it } from 'vitest';
import { checkScenePack } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock, ScenePackCondition } from '@singularity/pmd-contracts';
import { EN_PACK } from '../../../../testing/en-pack';
import { BALANCE } from '../../../shared/config/balance.config';
import { isKeeperDirection, keeperSceneBeats, keeperSceneKeys, type KeeperSceneSpec } from '../../dungeon/scenes/keeper-scene';
import * as act1 from '../../dungeon/scenes/keeper-scenes.act1';
import * as act2 from '../../dungeon/scenes/keeper-scenes.act2';
import * as act3 from '../../dungeon/scenes/keeper-scenes.act3';
import * as act4 from '../../dungeon/scenes/keeper-scenes.act4';
import { gameScenePackRegistries } from './pack-registries';
import { describeScenePackFinding, validateScenePack } from './validate-pack';
import { KEEPER_CAST_ID, KEEPER_DROPPED_FIELDS, keeperSceneToPack, keeperSpeciesOf, scenePackKeys, type KeeperDroppedField } from './keeper-to-pack';

/**
 * The proof (doc 90 §1.6; PS-2's acceptance): every Keeper scene of the
 * four acts' tables converts to a pack that
 *
 * 1. passes the contract's strict schema (and the game's validator: every
 *    species, key, sound, painting and reference resolves);
 * 2. names exactly the keys `keeperSceneKeys` lists, no line lost and none
 *    invented, the dropped reward line accounted for by the report;
 * 3. reports only §1.6's dropped fields, and each one the spec has.
 *
 * The rows are the live tables, never a pinned count, so a Keeper scene
 * added later converts without code or fails here by name.
 */

const TABLES: Readonly<Record<string, Readonly<Record<string, KeeperSceneSpec>>>> = {
    'Act 1': act1.ACT1_KEEPER_SCENES,
    'Act 2': act2.ACT2_KEEPER_SCENES,
    'Act 3': act3.ACT3_KEEPER_SCENES,
    'Act 4': act4.ACT4_KEEPER_SCENES,
};

const ROWS = Object.entries(TABLES).flatMap(([act, table]) => Object.entries(table).map(([name, spec]) => ({ act, name, spec })));
const REGISTRIES = gameScenePackRegistries({ english: EN_PACK });
const PACK_ID = '00000000-0000-4000-8000-000000000000';

function convert(name: string, spec: KeeperSceneSpec) {
    const keeperSpecies = keeperSpeciesOf(name);
    if (!keeperSpecies) throw new Error(`${name}: no Keeper species (add it to KEEPER_SPECIES_OF)`);
    return keeperSceneToPack({ name, spec, keeperSpecies, packId: PACK_ID });
}

const sorted = (keys: readonly string[]) => [...keys].sort();

/** A scene's blocks, every nested one included, in order. */
function allBlocks(blocks: readonly ScenePackBlock[]): ScenePackBlock[] {
    return blocks.flatMap(block => {
        if (block.kind === 'branch') return [block, ...allBlocks(block.then), ...allBlocks(block.otherwise ?? [])];
        if (block.kind === 'choice') return [block, ...block.options.flatMap(option => allBlocks(option.replies))];
        return [block];
    });
}

function premisesRead(pack: ScenePack): Set<string> {
    const read = new Set<string>();
    const walk = (when: ScenePackCondition): void => {
        if ('all' in when) when.all.forEach(walk);
        else if ('not' in when) walk(when.not);
        else if ('premise' in when) read.add(when.premise);
    };
    for (const block of allBlocks(pack.acts[0]!.scenes[0]!.blocks)) {
        if (block.kind === 'branch') walk(block.when);
        if (block.kind === 'choice' && block.skipWhen) walk(block.skipWhen);
    }
    return read;
}

describe('keeperSceneToPack: the 1.6 proof over every Keeper scene', () => {
    it('reads every Keeper scene the four acts export, and only those', () => {
        for (const [act, module] of Object.entries({ 'Act 1': act1, 'Act 2': act2, 'Act 3': act3, 'Act 4': act4 })) {
            const table = new Set(Object.values(TABLES[act]!));
            const exported = Object.entries(module).filter(([, value]) => typeof value === 'object' && value !== null && 'mood' in value && 'intro' in value);
            for (const [name, spec] of exported) expect(table.has(spec as KeeperSceneSpec), `${act}: ${name} is a Keeper scene outside its table`).toBe(true);
        }
        expect(ROWS.length).toBe(Object.values(TABLES).reduce((sum, table) => sum + Object.keys(table).length, 0));
        expect(ROWS.length).toBeGreaterThan(0);
    });

    it.each(ROWS)('$act $name', ({ name, spec }) => {
        const { pack, dropped } = convert(name, spec);

        // 1. the contract's strict schema, then the game's meaning
        const check = checkScenePack(pack);
        expect(check.ok ? [] : check.issues).toEqual([]);
        expect(validateScenePack(pack, REGISTRIES).map(describeScenePackFinding)).toEqual([]);

        // 2. exactly keeperSceneKeys: every key in the pack, plus the reward line the report drops
        const rewardKeys = dropped.filter(drop => drop.field === 'reward').flatMap(drop => drop.keys);
        expect(sorted([...scenePackKeys(pack), ...rewardKeys])).toEqual(sorted(keeperSceneKeys(spec)));
        for (const key of rewardKeys) expect(scenePackKeys(pack)).not.toContain(key);

        // 3. only 1.6's drops, and each one the spec has
        const has: Record<KeeperDroppedField, boolean> = {
            reward: !!spec.reward,
            results: !!spec.results,
            ambience: !!spec.ambience,
            sky: keeperSceneBeats(spec).some(beat => isKeeperDirection(beat) && 'sky' in beat),
            credits: keeperSceneBeats(spec).some(beat => isKeeperDirection(beat) && 'credits' in beat),
            hoard: keeperSceneBeats(spec).some(beat => isKeeperDirection(beat) && 'hoard' in beat),
        };
        expect(dropped.map(drop => drop.field)).toEqual(KEEPER_DROPPED_FIELDS.filter(field => has[field]));

        // every premise is read somewhere: no question asked for nothing
        expect(sorted([...premisesRead(pack)])).toEqual(sorted(pack.premises.map(premise => premise.id)));
    });

    it('converts the same scene to the same pack', () => {
        expect(convert('ZAPDOS_FIRST', act1.ZAPDOS_FIRST)).toEqual(convert('ZAPDOS_FIRST', act1.ZAPDOS_FIRST));
    });
});

describe('keeperSceneToPack: the 1.6 table', () => {
    const tiny = (over: Partial<KeeperSceneSpec>): KeeperSceneSpec => ({
        mood: 'loud',
        intro: [{ who: 'keeper', key: 'k.intro' }],
        challenge: [{ who: 'keeper', key: 'k.challenge' }],
        outro: [{ who: 'keeper', key: 'k.outro' }],
        ...over,
    });
    const blocksOf = (spec: KeeperSceneSpec) => keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Zapdos', packId: PACK_ID }).pack.acts[0]!.scenes[0]!.blocks;
    const said = (blocks: readonly ScenePackBlock[]) =>
        blocks.map(block => (block.kind === 'line' && 'key' in block.say ? block.say.key : block.kind === 'direction' ? block.do : block.kind));

    it("keeps a { credits }' lines as lines and reports the roll itself as dropped", () => {
        const spec = tiny({
            after: [
                { who: 'narrator', key: 'k.before' },
                { credits: { between: [{ who: 'partner', key: 'k.told.1' }, { who: 'partner', key: 'k.told.2' }], vows: [{ id: 'v', promptKey: 'k.vow' }] } },
                { who: 'narrator', key: 'k.end' },
            ],
        });
        expect(said(blocksOf(spec)).slice(-4)).toEqual(['k.before', 'k.told.1', 'k.told.2', 'k.end']);
        const { dropped } = keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Zapdos', packId: PACK_ID });
        expect(dropped).toEqual([{ field: 'credits', keys: [] }]);
    });

    it('drops a { hoard } (a pack has none to hang or lift) and reports it', () => {
        const spec = tiny({
            intro: [{ hoard: 'hang' }, { who: 'keeper', key: 'k.intro' }],
            outro: [{ who: 'keeper', key: 'k.outro' }, { hoard: 'lift' }, { who: 'narrator', key: 'k.after-lift' }],
        });
        const blocks = said(blocksOf(spec));
        expect(blocks).not.toContain('hoard');
        expect(blocks.slice(-2)).toEqual(['k.outro', 'k.after-lift']);
        const { dropped } = keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Zapdos', packId: PACK_ID });
        expect(dropped).toEqual([{ field: 'hoard', keys: [] }]);
    });

    it("drops a line's voice (a pack line has none) and keeps the line whole, unreported", () => {
        const spec = tiny({
            outro: [
                { who: 'keeper', key: 'k.free', emotion: 'Sad', voice: 'free' },
                { who: 'keeper', key: 'k.bound', voice: 'bound' },
            ],
        });
        const { pack, dropped } = keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Okidogi', packId: PACK_ID });
        const blocks = pack.acts[0]!.scenes[0]!.blocks;
        expect(blocks.slice(-2)).toEqual([
            { kind: 'line', who: `cast:${KEEPER_CAST_ID}`, say: { key: 'k.free' }, emotion: 'Sad' },
            { kind: 'line', who: `cast:${KEEPER_CAST_ID}`, say: { key: 'k.bound' } },
        ]);
        expect(dropped).toEqual([]);
        expect(checkScenePack(pack).ok).toBe(true);
    });

    it('carries no voice out of the Loyal Three, whose lines all have one', () => {
        for (const [name, spec] of Object.entries({ OKIDOGI_FIRST: act4.OKIDOGI_FIRST, MUNKIDORI_FIRST: act4.MUNKIDORI_FIRST, FEZANDIPITI_FIRST: act4.FEZANDIPITI_FIRST })) {
            const { pack } = convert(name, spec);
            expect(allBlocks(pack.acts[0]!.scenes[0]!.blocks).some(block => 'voice' in block), name).toBe(false);
        }
    });

    it('plays the blocks in order, with the fight cut between challenge and outro', () => {
        const spec = tiny({
            entranceSfx: 'thunder',
            choice: { id: 'c', promptKey: 'k.ask', options: ['a'], replies: { a: [{ who: 'hero', key: 'k.reply' }] } },
            outroChoice: { id: 'd', promptKey: 'k.ask2', options: ['b'], replies: {} },
            formeChanges: [{ forme: 'Deoxys-Attack', beats: [{ who: 'keeper', key: 'k.forme' }] }],
            parting: [{ who: 'partner', key: 'k.parting' }],
            after: [{ who: 'narrator', key: 'k.after' }],
        });
        const blocks = blocksOf(spec);
        expect(said(blocks)).toEqual(['sfx', 'k.intro', 'choice', 'k.challenge', 'pause', 'k.forme', 'flash', 'k.outro', 'choice', 'k.parting', 'k.after']);
        expect(blocks[4]).toEqual({ kind: 'direction', do: 'pause', ms: BALANCE.playerStories.keeperFightCutMs });
        expect(blocks[6]).toEqual({ kind: 'direction', do: 'flash', times: 1 });
        expect(blocks[2]).toMatchObject({ asker: `cast:${KEEPER_CAST_ID}`, options: [{ id: 'a', label: { key: 'k.ask-opt.a' } }] });
    });

    it('drops a `{ sky }` direction and reports it, never turning it into another direction', () => {
        const spec = tiny({
            intro: [
                { sky: 'wells' },
                { who: 'narrator', key: 'k.sky' },
                { when: { flag: 'f' }, lines: [{ sky: 'yours' }, { who: 'keeper', key: 'k.yours' }] },
                { sky: 'away' },
                { who: 'keeper', key: 'k.intro' },
            ],
            choice: { id: 'c', promptKey: 'k.ask', options: ['a'], replies: { a: [{ sky: 'wells' }, { who: 'hero', key: 'k.reply' }] } },
        });
        const { pack, dropped } = keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Arceus', packId: PACK_ID });
        const blocks = allBlocks(pack.acts[0]!.scenes[0]!.blocks);
        expect(blocks.filter(block => block.kind === 'direction')).toEqual([{ kind: 'direction', do: 'pause', ms: BALANCE.playerStories.keeperFightCutMs }, { kind: 'direction', do: 'flash', times: 1 }]);
        expect(sorted(scenePackKeys(pack))).toEqual(sorted(keeperSceneKeys(spec)));
        expect(dropped).toContainEqual({ field: 'sky', keys: [] });
        expect(checkScenePack(pack).ok).toBe(true);
        // A scene with no sky reports none.
        expect(keeperSceneToPack({ name: 'TINY', spec: tiny({}), keeperSpecies: 'Arceus', packId: PACK_ID }).dropped.map(drop => drop.field)).not.toContain('sky');
    });

    it("drops Arceus's sky of wells and keeps every word of its scene", () => {
        const { pack, dropped } = convert('ARCEUS_FIRST', act3.ARCEUS_FIRST);
        expect(dropped.map(drop => drop.field)).toContain('sky');
        expect(allBlocks(pack.acts[0]!.scenes[0]!.blocks).some(block => block.kind === 'direction' && block.do === 'rings')).toBe(false);
    });

    it('has no fight cut, and no challenge, when the scene passes without a fight', () => {
        expect(said(blocksOf(tiny({ pass: true, challenge: [] })))).toEqual(['k.intro', 'k.outro']);
    });

    it('stands the Keeper at its anchor, named, with its mood as the arrival and its wash', () => {
        const { pack } = keeperSceneToPack({ name: 'CHIME_BELL', spec: tiny({ keeperName: 'Chime', wash: 'graypatch', mood: 'calm' }), keeperSpecies: 'Chimecho', packId: PACK_ID });
        expect(pack.cast[0]).toEqual({ id: KEEPER_CAST_ID, species: 'Chimecho', name: { text: 'Chime' }, place: { at: KEEPER_CAST_ID }, present: true });
        expect(pack.acts[0]!.scenes[0]).toMatchObject({ id: 'CHIME_BELL', stage: { blank: true }, arrival: 'calm', wash: 'graypatch' });
        expect(pack.title).toEqual({ text: 'Chime' });
    });

    it('turns a save condition into a premise whose default is what a save that remembers nothing hears', () => {
        const spec = tiny({ intro: [{ when: { cleared: 'mt-thunder' }, lines: [{ who: 'keeper', key: 'k.again' }], otherwise: [{ who: 'keeper', key: 'k.new' }] }] });
        const { pack } = keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Zapdos', packId: PACK_ID });
        expect(pack.premises).toEqual([
            expect.objectContaining({ id: 'cleared-mt-thunder', default: 'no', options: [{ id: 'yes', label: { text: 'Yes' } }, { id: 'no', label: { text: 'No' } }] }),
        ]);
        expect(pack.premises[0]!.prompt).toEqual({ text: expect.stringMatching(/^In this telling, play it as if you have already cleared .+\?$/) });
        expect(pack.acts[0]!.scenes[0]!.blocks[0]).toMatchObject({ kind: 'branch', when: { premise: 'cleared-mt-thunder', is: 'yes' } });
    });

    it('asks one premise per save choice, every answer the scene reads and "none of these"', () => {
        const spec = tiny({
            intro: [
                { when: { choice: 'mt-blaze-quarrel', is: 'zapdos' }, lines: [{ who: 'keeper', key: 'k.z' }] },
                { when: { not: { choice: 'mt-blaze-quarrel', is: 'moltres' } }, lines: [{ who: 'keeper', key: 'k.m' }] },
            ],
        });
        const { pack } = keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Zapdos', packId: PACK_ID });
        expect(pack.premises).toHaveLength(1);
        expect(pack.premises[0]).toMatchObject({ id: 'choice-mt-blaze-quarrel', default: 'none' });
        expect(pack.premises[0]!.options.map(option => option.id)).toEqual(['zapdos', 'moltres', 'none']);
        expect(pack.premises[0]!.prompt).toEqual({ text: expect.stringContaining('Zapdos: you sided with Zapdos on Mt. Blaze.') });
    });

    it("reads the scene's own choice as the pack's choice once it has been asked, and as a premise before", () => {
        const ask = { id: 'tone', promptKey: 'k.ask', options: ['kind', 'blunt'], replies: {} };
        const spec = tiny({
            choice: ask,
            challenge: [{ when: { choice: 'tone', is: 'kind' }, lines: [{ who: 'keeper', key: 'k.before' }] }],
            outro: [{ when: { choice: 'tone', is: 'kind' }, lines: [{ who: 'keeper', key: 'k.after' }] }],
        });
        const blocks = blocksOf(spec);
        expect(blocks.find(block => block.kind === 'branch' && block.then.some(inner => inner.kind === 'line' && 'key' in inner.say && inner.say.key === 'k.before')))
            .toMatchObject({ when: { premise: 'choice-tone', is: 'kind' } });
        expect(blocks.find(block => block.kind === 'branch' && block.then.some(inner => inner.kind === 'line' && 'key' in inner.say && inner.say.key === 'k.after')))
            .toMatchObject({ when: { choice: 'tone', is: 'kind' } });
    });

    it('reads a skippable choice as (asked and answered so) or (skipped and the premise says so)', () => {
        const ask = { id: 'shore-side', promptKey: 'k.ask', options: ['sea'], replies: {}, skipWhen: { beat: 'act2.kyogre' } };
        const blocks = blocksOf(tiny({ choice: ask, outro: [{ when: { choice: 'shore-side', is: 'sea' }, lines: [{ who: 'keeper', key: 'k.sea' }] }] }));
        const skipped: ScenePackCondition = { premise: 'beat-act2-kyogre', is: 'yes' };
        expect(blocks.find(block => block.kind === 'branch')).toMatchObject({
            when: {
                not: {
                    all: [
                        { not: { all: [{ not: skipped }, { choice: 'shore-side', is: 'sea' }] } },
                        { not: { all: [skipped, { premise: 'choice-shore-side', is: 'sea' }] } },
                    ],
                },
            },
        });
    });

    it('makes a story guest an ordinary cast member that enters when its premise says it is with the team', () => {
        const spec = tiny({
            cast: [{ id: 'chime', species: 'Chimecho', dexNo: 358, name: 'Chime', offset: { x: -2, y: 1 }, guest: 'chime-joined' }],
            intro: [{ when: { guest: 'chime-joined' }, lines: [{ who: 'cast:chime', key: 'k.chime' }] }],
        });
        const { pack } = keeperSceneToPack({ name: 'TINY', spec, keeperSpecies: 'Latios', packId: PACK_ID });
        expect(pack.cast[1]).toEqual({ id: 'chime', species: 'Chimecho', name: { text: 'Chime' }, place: { at: KEEPER_CAST_ID, step: { x: -2, y: 1 } } });
        const [entrance, line] = pack.acts[0]!.scenes[0]!.blocks;
        expect(entrance).toEqual({ kind: 'branch', when: { premise: 'guest-chime-joined', is: 'yes' }, then: [{ kind: 'direction', do: 'enter', who: 'chime' }] });
        expect(line).toMatchObject({ when: { premise: 'guest-chime-joined', is: 'yes' } });
        expect(pack.premises.map(premise => premise.id)).toEqual(['guest-chime-joined']);
    });

    it('places walks and fires as steps from the keeper anchor, a fire in front of it when unsaid', () => {
        const blocks = blocksOf(tiny({ intro: [{ walk: 'partner', to: { x: 1, y: 2 } }, { fire: 'lit' }, { fire: 'out' }, { prompt: 'k.show' }] }));
        expect(blocks.slice(0, 4)).toEqual([
            { kind: 'direction', do: 'walk', who: 'partner', to: { at: KEEPER_CAST_ID, step: { x: 1, y: 2 } } },
            { kind: 'direction', do: 'fire', state: 'lit', at: { at: KEEPER_CAST_ID, step: { x: 0, y: 1 } } },
            { kind: 'direction', do: 'fire', state: 'out' },
            { kind: 'direction', do: 'prompt', say: { key: 'k.show' }, answer: { key: 'k.show-opt.go' } },
        ]);
    });

    it('reports reward, results and ambience with the keys they held', () => {
        const { dropped } = keeperSceneToPack({
            name: 'TINY',
            spec: tiny({ reward: { key: 'k.money' }, results: { headingKey: 'k.head', subheadingKey: 'k.sub' }, ambience: 'wind' as KeeperSceneSpec['ambience'] }),
            keeperSpecies: 'Zapdos',
            packId: PACK_ID,
        });
        expect(dropped).toEqual([
            { field: 'reward', keys: ['k.money'] },
            { field: 'results', keys: ['k.head', 'k.sub'] },
            { field: 'ambience', keys: [] },
        ]);
    });
});

describe('keeperSpeciesOf', () => {
    it('reads the species off the table name, the longest run first', () => {
        expect(keeperSpeciesOf('HO_OH_WILD_FIRST')).toBe('Ho-Oh');
        expect(keeperSpeciesOf('MEW_FIGHT_OUTRO')).toBe('Mew');
        expect(keeperSpeciesOf('MEWTWO_PAYOFF')).toBe('Mewtwo');
        expect(keeperSpeciesOf('TEAM_RASCAL_CHASE')).toBe('Sableye');
        expect(keeperSpeciesOf('CHIME_BELL')).toBe('Chimecho');
        expect(keeperSpeciesOf('NOBODY_HERE')).toBeNull();
    });
});
