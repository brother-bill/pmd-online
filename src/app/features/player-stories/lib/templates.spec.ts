import { describe, expect, it } from 'vitest';
import { checkScenePack } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock, ScenePackCondition } from '@singularity/pmd-contracts';
import { EN_PACK, enNode } from '../../../../testing/en-pack';
import { BOSS_ENCOUNTERS } from '../../dungeon/config/boss-encounters.config';
import { sceneLedgerScripts } from '../../town/lib/story-script/scene-ledger-scripts';
import { builtCatalogScenes, CATALOG_CHORUS_NAME_KEY, catalogSceneToPack } from './catalog-to-pack';
import { scenePackKeys } from './keeper-to-pack';
import { gameScenePackRegistries } from './pack-registries';
import { PackRuntime } from './pack-runtime';
import { describeScenePackFinding, validateScenePack } from './validate-pack';
import {
    offeredTemplates,
    packTemplates,
    TEMPLATE_PACK_ID,
    TEMPLATE_ROWS,
    templateCopy,
    templateOffered,
    type PackTemplate,
    type TemplateSeen,
} from './templates';

/**
 * PS-9's acceptance (doc 90 §5):
 *
 * 1. every row of the table is valid (the contract and the game's
 *    validator) and playable (the stepper reaches its end both ways; the
 *    no-save-writes spec plays them through the real service);
 * 2. a template from a beat the save has not seen is not offered;
 * 3. no template holds inline text.
 *
 * And each Keeper row is the scene §5 names, gated on the beat the ledger
 * replays it under, and shows what §5 says it teaches.
 */

const REGISTRIES = gameScenePackRegistries({ english: EN_PACK });

/** The English for a key, or undefined when en.json has no row. */
function english(key: string): string | undefined {
    const node = enNode(key);
    return typeof node === 'string' ? node : undefined;
}
const TEMPLATES = packTemplates();
const NOTHING: TemplateSeen = { beats: new Set(), witnessed: new Set(), cleared: new Set() };

function template(id: string): PackTemplate {
    const found = TEMPLATES.find(candidate => candidate.id === id);
    if (!found) throw new Error(`no template ${id}`);
    return found;
}

/** Every block of a pack, nested ones included. */
function allBlocks(pack: ScenePack): ScenePackBlock[] {
    const walk = (blocks: readonly ScenePackBlock[]): ScenePackBlock[] =>
        blocks.flatMap(block => {
            if (block.kind === 'branch') return [block, ...walk(block.then), ...walk(block.otherwise ?? [])];
            if (block.kind === 'choice') return [block, ...block.options.flatMap(option => walk(option.replies))];
            return [block];
        });
    return pack.acts.flatMap(act => act.scenes.flatMap(scene => walk(scene.blocks)));
}

function directions(pack: ScenePack, kind: string) {
    return allBlocks(pack).filter(block => block.kind === 'direction' && block.do === kind);
}

/** Every inline Text in a value: an object with a string `text` (the schema is strict, so a Text is nothing else). */
function inlineTexts(value: unknown, path = 'pack'): string[] {
    if (Array.isArray(value)) return value.flatMap((item, i) => inlineTexts(item, `${path}[${i}]`));
    if (typeof value !== 'object' || value === null) return [];
    const record = value as Record<string, unknown>;
    if (typeof record['text'] === 'string') return [`${path}: "${record['text']}"`];
    return Object.entries(record).flatMap(([field, item]) => inlineTexts(item, `${path}.${field}`));
}

/** Every key a ledger script names: its lines, prompts and answers. */
function ledgerKeys(value: unknown): Set<string> {
    const keys = new Set<string>();
    const walk = (item: unknown): void => {
        if (Array.isArray(item)) return item.forEach(walk);
        if (typeof item !== 'object' || item === null) return;
        for (const [field, inner] of Object.entries(item)) {
            if ((field === 'key' || field === 'promptKey' || field === 'labelKey' || field === 'voice') && typeof inner === 'string') keys.add(inner);
            else {
                // A chorus is said under the box's "Everyone", which a pack names as its voice.
                if (field === 'chorus') keys.add(CATALOG_CHORUS_NAME_KEY);
                walk(inner);
            }
        }
    };
    walk(value);
    return keys;
}

/** Plays a pack through the stepper to its end, answering every premise and choice with its first or last option. */
function playThrough(pack: ScenePack, answering: 'first' | 'last'): { reason: string; lines: number } {
    const pick = <T extends { id: string }>(options: readonly T[]) => (answering === 'first' ? options[0]! : options.at(-1)!).id;
    const premises = Object.fromEntries(pack.premises.map(premise => [premise.id, pick(premise.options)]));
    const runtime = new PackRuntime(pack, { premises });
    let lines = 0;
    for (;;) {
        const step = runtime.next();
        if (step.kind === 'end') return { reason: step.reason, lines };
        if (step.kind === 'line') lines++;
        if (step.kind === 'choice') runtime.answer(pick(step.block.options));
    }
}

describe('templates: doc 90 section 5', () => {
    it('has the eleven rows of the table, in its order', () => {
        expect(TEMPLATE_ROWS.map(row => [row.id, row.family])).toEqual([
            ['two-friends', 'starter'],
            ['memory', 'starter'],
            ['three-answers', 'keeper'],
            ['bursts-in', 'keeper'],
            ['gang-smoke', 'keeper'],
            ['no-fight', 'keeper'],
            ['bell', 'keeper'],
            ['shapes-dark', 'keeper'],
            ['chains-light', 'keeper'],
            ['road-forks', 'starter'],
            ['lines', 'lines'],
        ]);
        expect(new Set(TEMPLATES.map(entry => entry.id)).size).toBe(TEMPLATES.length);
        for (const row of TEMPLATE_ROWS) {
            expect(english(row.title), `${row.id}: title`).toEqual(expect.any(String));
            expect(english(row.about), `${row.id}: about`).toEqual(expect.any(String));
        }
    });

    it(`builds every template (${TEMPLATES.length}) as a pack the contract and the game accept`, () => {
        expect(TEMPLATES.length).toBeGreaterThan(100);
        for (const entry of TEMPLATES) {
            const pack = entry.build();
            expect(pack.id, entry.id).toBe(TEMPLATE_PACK_ID);
            const checked = checkScenePack(pack);
            expect(checked.ok ? [] : checked.issues, `${entry.id}: the contract`).toEqual([]);
            const findings = validateScenePack(pack, REGISTRIES).map(finding => describeScenePackFinding(finding));
            expect(findings, `${entry.id}: the game's validator`).toEqual([]);
            expect(english(entry.title.key), `${entry.id}: title`).toEqual(expect.any(String));
            expect(english(entry.about), `${entry.id}: about`).toEqual(expect.any(String));
            expect(pack.title, `${entry.id}: the pack starts with the template's title`).toEqual(entry.title);
        }
    });

    it('holds no inline text: every word in every template is one of our keys', () => {
        for (const entry of TEMPLATES) {
            const pack = entry.build();
            expect(inlineTexts(pack), entry.id).toEqual([]);
            expect(scenePackKeys(pack).length, `${entry.id} says something`).toBeGreaterThan(0);
        }
    });

    it('plays every template to its end, answering first and then last', () => {
        for (const entry of TEMPLATES) {
            const pack = entry.build();
            for (const answering of ['first', 'last'] as const) {
                const played = playThrough(pack, answering);
                expect(['finished', 'end'], `${entry.id} (${answering})`).toContain(played.reason);
                expect(played.lines, `${entry.id} (${answering}) said nothing`).toBeGreaterThan(0);
            }
        }
    });

    it('copies a template under the new id and leaves the template as it was', () => {
        for (const id of ['two-friends', 'chains-light', 'lines:act1.awakening']) {
            const entry = template(id);
            const before = entry.build();
            const copy = templateCopy(entry, '11111111-2222-4333-8444-555555555555');
            expect(copy.id).toBe('11111111-2222-4333-8444-555555555555');
            expect({ ...copy, id: TEMPLATE_PACK_ID }).toEqual(before);
            expect(entry.build()).toEqual(before);
        }
    });
});

describe('templates: the spoiler gate', () => {
    it('offers only the hand-written templates to a save that has seen nothing', () => {
        expect(offeredTemplates(NOTHING).map(entry => entry.id)).toEqual(['two-friends', 'memory', 'road-forks']);
    });

    it('does not offer a template whose beat the save has not seen, and offers it once seen or witnessed', () => {
        const bell = template('bell');
        expect(bell.gate).toEqual({ beat: 'act3.chime' });
        expect(templateOffered(bell, { ...NOTHING, beats: new Set(['act3.chime-climb', 'act2.ho-oh']) })).toBe(false);
        expect(templateOffered(bell, { ...NOTHING, beats: new Set(['act3.chime']) })).toBe(true);
        expect(templateOffered(bell, { ...NOTHING, witnessed: new Set(['act3.chime']) })).toBe(true);
        // A clear is not a beat.
        expect(templateOffered(bell, { ...NOTHING, cleared: new Set(['act3.chime']) })).toBe(false);
    });

    it('gates every template from the story, and offers each exactly when its own gate is met', () => {
        for (const entry of TEMPLATES) {
            if (entry.family === 'starter') {
                expect(entry.gate, entry.id).toBeNull();
                continue;
            }
            const gate = entry.gate;
            expect(gate, `${entry.id} is from the story and has no gate`).not.toBeNull();
            expect(templateOffered(entry, NOTHING), entry.id).toBe(false);
            const seen: TemplateSeen = gate && 'beat' in gate ? { ...NOTHING, beats: new Set([gate.beat]) } : { ...NOTHING, cleared: new Set([gate!.cleared]) };
            expect(templateOffered(entry, seen), entry.id).toBe(true);
            // Seeing one scene offers that scene's templates and no other story template's.
            const others = offeredTemplates(seen).filter(other => other.gate !== null && JSON.stringify(other.gate) !== JSON.stringify(gate));
            expect(others.map(other => other.id), `${entry.id}: seeing it offered others`).toEqual([]);
        }
    });

    it('offers "Lines from the story" for exactly the scenes the ledger replays, under the same beats', () => {
        const lines = TEMPLATES.filter(entry => entry.family === 'lines');
        expect(lines.map(entry => entry.gate)).toEqual([...sceneLedgerScripts().keys()].map(beat => ({ beat })));
        expect(lines.map(entry => entry.id)).toEqual([...sceneLedgerScripts().keys()].map(beat => `lines:${beat}`));
        // The ledger's lines and the template's are the same keys.
        for (const entry of lines) {
            const beat = (entry.gate as { beat: string }).beat;
            const ledger = ledgerKeys(sceneLedgerScripts().get(beat));
            const pack = entry.build();
            const said = pack.acts.flatMap(act => act.scenes.flatMap(scene => scenePackKeys(scene.blocks as never)));
            expect(new Set(said), entry.id).toEqual(ledger);
        }
    });

    it('gates each Keeper template on the scene the ledger (or, for a boss floor with no beat, the clear) records it under', () => {
        for (const entry of TEMPLATES.filter(candidate => candidate.family === 'keeper')) {
            const pack = entry.build();
            const keys = new Set(scenePackKeys(pack.acts[0]!.scenes[0]!.blocks as never));
            const gate = entry.gate!;
            const scenes = builtCatalogScenes().filter(scene => ('beat' in gate ? (scene.beatId ?? scene.ledgerBeat) === gate.beat : !scene.beatId && !scene.ledgerBeat && scene.dungeonId === gate.cleared));
            const holding = scenes.filter(scene => {
                const said = new Set(scenePackKeys(catalogSceneToPack(scene).scene.blocks as never));
                return [...keys].every(key => said.has(key) || key.includes('-opt.'));
            });
            expect(holding.map(scene => scene.id), `${entry.id}: no catalog scene under its gate holds its lines`).not.toEqual([]);
            if ('cleared' in gate) {
                // Only the boss floor's first visit plays it, and the floor's boss is the template's Keeper.
                expect(Object.hasOwn(BOSS_ENCOUNTERS, gate.cleared), entry.id).toBe(true);
            }
        }
    });
});

describe('templates: what each row teaches (doc 90 section 5)', () => {
    const premiseRead = (pack: ScenePack): boolean => {
        const reads = (when: ScenePackCondition): boolean => ('all' in when ? when.all.some(reads) : 'not' in when ? reads(when.not) : 'premise' in when);
        return allBlocks(pack).some(block => (block.kind === 'branch' && reads(block.when)) || (block.kind === 'choice' && !!block.skipWhen && reads(block.skipWhen)));
    };

    it('Two friends talk: the blank stage, two cast members, lines with faces', () => {
        const pack = template('two-friends').build();
        expect(pack.acts[0]!.scenes[0]!.stage).toEqual({ blank: true });
        expect(pack.cast).toHaveLength(2);
        const lines = allBlocks(pack).filter(block => block.kind === 'line');
        expect(new Set(lines.map(line => line.kind === 'line' && line.who))).toEqual(new Set(['cast:first', 'cast:second']));
        expect(lines.every(line => line.kind === 'line' && !!line.emotion)).toBe(true);
    });

    it('A memory, narrated: a painting, the narrator, black and back, a pause', () => {
        const pack = template('memory').build();
        expect(pack.acts[0]!.scenes[0]!.stage).toEqual({ backdrop: 'pond-morning' });
        expect(allBlocks(pack).some(block => block.kind === 'line' && block.who === 'narrator')).toBe(true);
        expect(directions(pack, 'black').map(block => block.kind === 'direction' && block.do === 'black' && block.on)).toEqual([true, false]);
        expect(directions(pack, 'pause')).toHaveLength(1);
    });

    it('A question with three answers: a three-answer choice and a premise read', () => {
        const pack = template('three-answers').build();
        expect(allBlocks(pack).some(block => block.kind === 'choice' && block.options.length === 3)).toBe(true);
        expect(pack.premises.length).toBeGreaterThan(0);
        expect(premiseRead(pack)).toBe(true);
    });

    it('Someone bursts in: a second speaker enters mid-scene', () => {
        const pack = template('bursts-in').build();
        const enter = directions(pack, 'enter').map(block => block.kind === 'direction' && block.do === 'enter' && block.who);
        expect(enter.some(who => pack.cast.some(member => member.id === who && member.id !== 'keeper'))).toBe(true);
    });

    it('The gang and the smoke: a three-member cast, present, and the Keeper leaving', () => {
        const pack = template('gang-smoke').build();
        expect(pack.cast).toHaveLength(3);
        expect(pack.cast.some(member => member.present)).toBe(true);
        expect(directions(pack, 'leave').some(block => block.kind === 'direction' && block.do === 'leave' && block.who === 'keeper')).toBe(true);
    });

    it('No fight tonight: no battle cut', () => {
        const pack = template('no-fight').build();
        expect(directions(pack, 'flash').length + directions(pack, 'pause').length).toBe(0);
    });

    it('The bell: Chime by name, a quiet arrival, and a shadow that walks on', () => {
        // Section 5 says a sound; the scene as it stands has none, and a shadow entering instead.
        const pack = template('bell').build();
        const chime = pack.cast.find(member => member.species === 'Chimecho');
        expect(chime?.name).toEqual({ key: 'story.playerStories.templates.name.chime' });
        expect(english('story.playerStories.templates.name.chime')).toBe('Chime');
        expect(pack.acts[0]!.scenes[0]!.arrival).toBe('solemn');
        expect(directions(pack, 'enter').length).toBeGreaterThan(0);
    });

    it('Shapes in the dark: the memory black, silhouettes and shades', () => {
        const pack = template('shapes-dark').build();
        expect(directions(pack, 'black').some(block => block.kind === 'direction' && block.do === 'black' && block.memory)).toBe(true);
        expect(directions(pack, 'silhouette').length).toBeGreaterThan(0);
        expect(directions(pack, 'shade').length).toBeGreaterThan(0);
    });

    it('Chains of light: chains, music, sound, the ascent and a local choice', () => {
        // Section 5 says a white; the scene has since gone up as a light instead (`{ ascend }`).
        const pack = template('chains-light').build();
        for (const kind of ['chains', 'music', 'sfx', 'ascend']) expect(directions(pack, kind).length, kind).toBeGreaterThan(0);
        expect(allBlocks(pack).some(block => block.kind === 'choice' && block.local)).toBe(true);
    });

    it('A road that forks: answers that go to different scenes, and a pack flag read later', () => {
        const pack = template('road-forks').build();
        const choice = allBlocks(pack).find(block => block.kind === 'choice');
        const targets = choice?.kind === 'choice' ? choice.options.map(option => option.replies.find(reply => reply.kind === 'goto')) : [];
        expect(new Set(targets.map(target => target?.kind === 'goto' && target.scene)).size).toBe(2);
        expect(directions(pack, 'set')).toHaveLength(1);
        expect(allBlocks(pack).some(block => block.kind === 'branch' && 'flag' in block.when)).toBe(true);
        expect(pack.acts[0]!.scenes.length).toBeGreaterThan(2);
    });
});
