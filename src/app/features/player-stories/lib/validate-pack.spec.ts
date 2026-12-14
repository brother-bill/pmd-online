import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENE_PACK_FILE_FORMAT, SCENE_PACK_LIMITS, checkScenePack, scenePackHash } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock } from '@singularity/pmd-contracts';
import { EN_PACK } from '../../../../testing/en-pack';
import { MUSIC_CATALOG } from '../../../shared/config/music-catalog';
import { MAP_PREVIEW_ENTRIES } from '../../../shared/config/maps/map-preview-registry';
import { gameScenePackRegistries } from './pack-registries';
import {
    SCENE_PACK_FINDING_CODES,
    applyKeyMoves,
    findingRefusal,
    readAndValidateScenePack,
    unsafeTextProblem,
    validateScenePack,
    type ScenePackFinding,
    type ScenePackKeyMove,
    type ScenePackRegistries,
} from './validate-pack';

/**
 * PS-4's acceptance (doc 90 §11): hostile packs refused, each with a located
 * reason, and a valid pack accepted. The registries are the game's own over
 * the English pack that ships, so a renamed painting, a retired track or a
 * dropped key fails here rather than in a player's import.
 */

const REGISTRIES = gameScenePackRegistries({ english: EN_PACK });
const LINE_A = 'story.act1.intro.coldopen.1';
const LINE_B = 'story.act1.intro.coldopen.2';
const LINE_C = 'story.act1.intro.wake.1';

/** The contract's committed v1 file: every block kind and every direction kind. */
const FIXTURE_PATH = ['libs/pmd-shared/pmd-contracts/test/fixtures/scene-pack-v1.pmdstory.json', 'apps/pmd-online/libs/pmd-shared/pmd-contracts/test/fixtures/scene-pack-v1.pmdstory.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
if (!FIXTURE_PATH) throw new Error(`scene-pack-v1.pmdstory.json not found from ${process.cwd()}`);
const FIXTURE_TEXT = readFileSync(FIXTURE_PATH, 'utf-8');
const FIXTURE_PACK = (JSON.parse(FIXTURE_TEXT) as { pack: ScenePack }).pack;

/** The smallest pack that plays: two friends talk on the blank stage (doc 90 §5's first template's shape). */
function basePack(): ScenePack {
    return {
        format: 'pmd-online-scene-pack',
        version: 1,
        id: '0b8f6a3e-5c1d-4e2f-9a7b-1c2d3e4f5a6b',
        title: { text: 'Two friends talk' },
        lang: 'en',
        cast: [{ id: 'nib', species: 'Pichu', place: { at: 'left' }, present: true }],
        premises: [
            {
                id: 'side',
                prompt: { text: 'Whose side?' },
                options: [
                    { id: 'storm', label: { text: 'The storm' } },
                    { id: 'flame', label: { text: 'The flame' } },
                ],
                default: 'storm',
            },
        ],
        images: [{ id: 'mine', hash: 'b'.repeat(64), alt: { text: 'A crossroads at dusk.' }, width: 320, height: 180 }],
        acts: [
            {
                id: 'one',
                title: { text: 'Act one' },
                scenes: [
                    {
                        id: 'talk',
                        title: { text: 'A talk' },
                        stage: { blank: true },
                        blocks: [
                            { kind: 'line', who: 'hero', say: { key: LINE_A }, emotion: 'Happy' },
                            { kind: 'line', who: 'cast:nib', say: { text: 'Hi, {{player}}!' } },
                            { kind: 'direction', do: 'set', flag: 'met' },
                        ],
                    },
                    { id: 'later', title: { key: LINE_B }, stage: { image: 'mine' }, blocks: [{ kind: 'end' }] },
                ],
            },
        ],
        start: { act: 'one', scene: 'talk' },
    };
}

/** A pack with `blocks` as the first scene's, checked by the contract first so every case here is the game's to refuse. */
function withBlocks(blocks: ScenePackBlock[], edit?: (pack: ScenePack) => void): ScenePack {
    const pack = basePack();
    pack.acts[0]!.scenes[0]!.blocks = blocks;
    edit?.(pack);
    const checked = checkScenePack(pack);
    if (!checked.ok) throw new Error(`the case is not a well-shaped pack: ${checked.issues.join('; ')}`);
    return checked.pack;
}

function findings(pack: ScenePack, registries: ScenePackRegistries = REGISTRIES): ScenePackFinding[] {
    return validateScenePack(pack, registries);
}

/** The one finding a case should raise: its code and its path. */
function only(pack: ScenePack, registries?: ScenePackRegistries): ScenePackFinding {
    const found = findings(pack, registries);
    expect(found.map(finding => `${finding.path}: ${finding.code}`)).toHaveLength(1);
    return found[0]!;
}

const B = 'acts[0].scenes[0].blocks';
const line = (say: { key: string } | { text: string; lang?: string }): ScenePackBlock => ({ kind: 'line', who: 'narrator', say });

describe('validateScenePack: a valid pack', () => {
    it('accepts the smallest pack with no finding', () => {
        expect(findings(withBlocks(basePack().acts[0]!.scenes[0]!.blocks))).toEqual([]);
    });

    it('resolves every name in the contract v1 fixture (every block and direction kind) but its one made-up title key', () => {
        const checked = checkScenePack(FIXTURE_PACK);
        expect(checked.ok).toBe(true);
        expect(findings(FIXTURE_PACK).map(finding => `${finding.path}: ${finding.code}`)).toEqual(['acts[0].scenes[0].title.key: unknownKey']);
        const fixed = structuredClone(FIXTURE_PACK);
        fixed.acts[0]!.scenes[0]!.title = { key: LINE_C };
        expect(findings(fixed)).toEqual([]);
    });

    it('reads the fixture file whole, its finding under pack.', async () => {
        const read = await readAndValidateScenePack(FIXTURE_TEXT, REGISTRIES);
        expect(read.ok).toBe(false);
        if (read.ok) return;
        expect(read.reason).toBe('unknownName');
        expect(read.issues).toEqual([`pack.acts[0].scenes[0].title.key: "story.act1.title" is not one of the game's lines (no such key in en.json)`]);
    });

    it('accepts a valid file and hands back its pack and hash', async () => {
        const pack = withBlocks(basePack().acts[0]!.scenes[0]!.blocks);
        const hash = await scenePackHash(pack);
        const file = JSON.stringify({ format: SCENE_PACK_FILE_FORMAT, version: 1, exportedAt: '2026-12-13T00:00:00.000Z', hash, pack });
        const read = await readAndValidateScenePack(file, REGISTRIES);
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        expect(read.hash).toBe(hash);
        expect(read.source).toBe('file');
        expect(read.renamed).toEqual([]);
    });

    it('gives every finding code a headline', () => {
        for (const code of SCENE_PACK_FINDING_CODES) expect(['unknownName', 'brokenReference', 'unsafeText']).toContain(findingRefusal(code));
        expect(findingRefusal('unknownSpecies')).toBe('unknownName');
        expect(findingRefusal('keyRemoved')).toBe('unknownName');
        expect(findingRefusal('duplicateId')).toBe('brokenReference');
        expect(findingRefusal('splitsParty')).toBe('brokenReference');
    });
});

/**
 * The hostile fixtures doc 90 §7 names: oversized, deep, unknown fields,
 * prototype keys, bidi overrides and SVG data URLs in text. Each is handed
 * over as TEXT, the way a picked file, a paste or a party offer arrives, and
 * each is refused with its reason and the place it is.
 */
describe('readAndValidateScenePack: hostile fixtures, each refused with a located reason', () => {
    const json = (pack: unknown) => JSON.stringify(pack);
    const refused = async (text: string) => {
        const read = await readAndValidateScenePack(text, REGISTRIES);
        expect(read.ok).toBe(false);
        if (read.ok) throw new Error('accepted');
        expect(read.issues.length).toBeGreaterThan(0);
        // Every reason is located: it leads with a path, or with the whole file it is about.
        for (const issue of read.issues) expect(issue).toMatch(/^(?:\((?:file|top level|pack)\)|[A-Za-z_][\w.[\]]*): /);
        return read;
    };

    it('oversized: a file over the byte ceiling, before it is parsed', async () => {
        const read = await refused(' '.repeat(SCENE_PACK_LIMITS.fileBytes + 1));
        expect(read.reason).toBe('tooLarge');
        expect(read.issues[0]).toMatch(/^\(file\): over the/);
    });

    it('oversized: a line over its character limit', async () => {
        const pack = basePack();
        pack.acts[0]!.scenes[0]!.blocks = [line({ text: 'a'.repeat(SCENE_PACK_LIMITS.lineChars + 1) })];
        const read = await refused(json(pack));
        expect(read.reason).toBe('invalid');
        expect(read.issues[0]).toMatch(/^acts\[0\]\.scenes\[0\]\.blocks\[0\]\.say\.text: /);
    });

    it('oversized: more blocks than a pack may hold', async () => {
        const pack = basePack();
        // The base pack's second scene holds one more `end`.
        pack.acts[0]!.scenes[0]!.blocks = Array.from({ length: SCENE_PACK_LIMITS.blocks + 1 }, () => ({ kind: 'end' }) as const);
        const read = await refused(json(pack));
        expect(read.issues[0]).toMatch(/^\(pack\): 4002 blocks, over the limit of 4000/);
    });

    it('deep: JSON nested past the parser bound', async () => {
        const read = await refused('['.repeat(200) + ']'.repeat(200));
        expect(read.reason).toBe('invalid');
        expect(read.issues[0]).toMatch(/^\(top level\): nested more than/);
    });

    it('deep: blocks nested past the limit, named at the first block too deep', async () => {
        let blocks: ScenePackBlock[] = [{ kind: 'end' }];
        for (let i = 0; i < SCENE_PACK_LIMITS.nesting; i++) blocks = [{ kind: 'branch', when: { flag: 'met' }, then: blocks }];
        const pack = basePack();
        pack.acts[0]!.scenes[0]!.blocks = blocks;
        const read = await refused(json(pack));
        expect(read.issues[0]).toMatch(/^acts\[0\]\.scenes\[0\]\.blocks\[0\](?:\.then\[0\]){8}: blocks nested 9 deep/);
    });

    it('deep: a condition nested past the limit', async () => {
        let when: unknown = { flag: 'met' };
        for (let i = 0; i < SCENE_PACK_LIMITS.conditionNesting; i++) when = { not: when };
        const pack = basePack() as unknown as { acts: { scenes: { blocks: unknown[] }[] }[] };
        pack.acts[0]!.scenes[0]!.blocks = [{ kind: 'branch', when, then: [] }];
        const read = await refused(json(pack));
        expect(read.issues[0]).toMatch(/^acts\[0\]\.scenes\[0\]\.blocks\[0\]\.when: a condition nested 9 deep/);
    });

    it('unknown fields: an extra field on a block, a text and the pack', async () => {
        const pack = basePack() as unknown as Record<string, unknown> & { acts: { scenes: { blocks: unknown[] }[] }[] };
        pack.acts[0]!.scenes[0]!.blocks = [{ kind: 'line', who: 'hero', say: { key: LINE_A }, onclick: 'alert(1)' }];
        let read = await refused(json(pack));
        expect(read.issues).toContain('acts[0].scenes[0].blocks[0]: unknown field "onclick"');

        pack.acts[0]!.scenes[0]!.blocks = [{ kind: 'line', who: 'hero', say: { text: 'Hi', html: '<b>Hi</b>' } }];
        read = await refused(json(pack));
        expect(read.issues).toContain('acts[0].scenes[0].blocks[0].say: unknown field "html"');

        pack.acts[0]!.scenes[0]!.blocks = [{ kind: 'end' }];
        read = await refused(json({ ...pack, script: 'fetch("/api")' }));
        expect(read.issues).toContain('(top level): unknown field "script"');
    });

    it('prototype keys: "__proto__" as a field, refused by name and never reaching a prototype', async () => {
        const text = json(basePack()).replace('"kind":"line"', '"__proto__":{"polluted":true},"kind":"line"');
        expect(text).toContain('__proto__');
        const read = await refused(text);
        expect(read.issues.some(issue => /^acts\[0\]\.scenes\[0\]\.blocks\[0\]: unknown field "__proto__"/.test(issue))).toBe(true);
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    });

    it('prototype keys: "__proto__" and "constructor" as ids and keys', async () => {
        const asCast = json(basePack()).replace('"id":"nib"', '"id":"__proto__"');
        expect((await refused(asCast)).issues[0]).toMatch(/^cast\[0\]\.id: /);

        // A key the contract's grammar allows, which must not walk en.json's prototype.
        for (const key of ['__proto__', 'constructor', 'story.__proto__.x', 'toString', 'hasOwnProperty']) {
            const pack = basePack();
            pack.acts[0]!.scenes[0]!.blocks = [line({ key })];
            const read = await refused(json(pack));
            expect(read.reason).toBe('unknownName');
            expect(read.issues).toEqual([`acts[0].scenes[0].blocks[0].say.key: "${key}" is not one of the game's lines (no such key in en.json)`]);
        }
    });

    it('bidi overrides: in a line, a name and a picture words', async () => {
        for (const [edit, path] of [
            [(pack: ScenePack) => (pack.acts[0]!.scenes[0]!.blocks = [line({ text: 'safe ‮exe.txt' })]), 'acts[0].scenes[0].blocks[0].say.text'],
            [(pack: ScenePack) => (pack.cast[0]!.name = { text: 'Nib⁦' }), 'cast[0].name.text'],
            [(pack: ScenePack) => (pack.images[0]!.alt = { text: 'A ‫crossroads' }), 'images[0].alt.text'],
        ] as const) {
            const pack = basePack();
            edit(pack);
            const read = await refused(json(pack));
            expect(read.reason).toBe('invalid');
            expect(read.issues[0]).toBe(`${path}: holds a bidirectional override (U+202A–U+202E, U+2066–U+2069)`);
        }
    });

    it('SVG data URLs in text: refused wherever inline text goes, with its path', async () => {
        const svg = 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+';
        const cases: [(pack: ScenePack) => void, string][] = [
            [pack => (pack.acts[0]!.scenes[0]!.blocks = [line({ text: `Look: ${svg}` })]), `${B}[0].say.text`],
            [pack => (pack.acts[0]!.scenes[0]!.blocks = [line({ text: 'look' }), { kind: 'line', who: { voice: { text: 'data:image/svg+xml,<svg>' } }, say: { text: 'hi' } }]), `${B}[1].who.voice.text`],
            [pack => (pack.images[0]!.alt = { text: svg }), 'images[0].alt.text'],
            [pack => (pack.title = { text: 'DATA:IMAGE/SVG+XML;utf8,x' }), 'title.text'],
            [pack => (pack.acts[0]!.scenes[0]!.title = { text: 'd​ata: image/svg+xml,x' }), 'acts[0].scenes[0].title.text'],
            [pack => (pack.premises[0]!.options[0]!.label = { text: 'ｄａｔａ：image/svg+xml,x' }), 'premises[0].options[0].label.text'],
            [pack => (pack.acts[0]!.scenes[0]!.blocks = [line({ text: '<svg onload=alert(1)>' })]), `${B}[0].say.text`],
            [pack => (pack.acts[0]!.scenes[0]!.blocks = [line({ text: 'javascript:alert(1)' })]), `${B}[0].say.text`],
            [pack => (pack.acts[0]!.scenes[0]!.blocks = [{ kind: 'direction', do: 'emote', who: 'hero', glyph: 'data:,x' }]), `${B}[0].glyph`],
        ];
        for (const [edit, path] of cases) {
            const pack = basePack();
            edit(pack);
            const read = await refused(json(pack));
            expect(read.reason, path).toBe('unsafeText');
            expect(read.issues, path).toHaveLength(1);
            expect(read.issues[0]!.startsWith(`${path}: holds `), read.issues[0]).toBe(true);
        }
    });

    it('SVG data URLs as a painting or a track: refused by the contract name grammar', async () => {
        const pack = basePack() as unknown as { acts: { scenes: { stage: unknown; music?: unknown }[] }[] };
        pack.acts[0]!.scenes[0]!.stage = { backdrop: 'data:image/svg+xml;base64,PHN2Zz4=' };
        let read = await refused(json(pack));
        expect(read.issues[0]).toMatch(/^acts\[0\]\.scenes\[0\]\.stage\.backdrop: /);

        pack.acts[0]!.scenes[0]!.stage = { backdrop: 'data:image/svg' };
        read = await refused(json(pack));
        expect(read.issues).toEqual(['acts[0].scenes[0].stage.backdrop: "data:image/svg" is not one of the game\'s paintings']);
    });

    it('leaves ordinary words alone', () => {
        for (const text of ['The data: three stones.', 'I <3 you', 'Meet me at the metadata desk.', 'Java script? Never heard of it.']) {
            expect(unsafeTextProblem(text), text).toBeNull();
        }
    });
});

describe('validateScenePack: registries (doc 90 §7 step 5)', () => {
    const direction = (block: ScenePackBlock) => withBlocks([block]);

    it('refuses a species the catalog does not have, in the cast and in a cameo', () => {
        expect(only(withBlocks([], pack => (pack.cast[0]!.species = 'Pikablu')))).toMatchObject({ path: 'cast[0].species', code: 'unknownSpecies', subject: 'Pikablu' });
        expect(only(direction({ kind: 'direction', do: 'cameo', species: 'Missingno', at: { x: 1, y: 1 } }))).toMatchObject({ path: `${B}[0].species`, code: 'unknownSpecies' });
    });

    it('refuses an unknown track and a retired one, on a scene and in a direction', () => {
        const retired = MUSIC_CATALOG.find(track => track.retired)!.id;
        expect(only(withBlocks([], pack => (pack.acts[0]!.scenes[0]!.music = 'nowhere/no-song')))).toMatchObject({ path: 'acts[0].scenes[0].music', code: 'unknownTrack' });
        expect(only(direction({ kind: 'direction', do: 'music', track: retired }))).toMatchObject({ path: `${B}[0].track`, code: 'retiredTrack', subject: retired });
        expect(findings(direction({ kind: 'direction', do: 'music', track: null }))).toEqual([]);
    });

    it('refuses a painting, prop, sound, ring look, animation and emotion the game lacks', () => {
        expect(only(withBlocks([], pack => (pack.acts[0]!.scenes[0]!.stage = { backdrop: 'moon-base' })))).toMatchObject({ path: 'acts[0].scenes[0].stage.backdrop', code: 'unknownBackdrop' });
        expect(only(direction({ kind: 'direction', do: 'black', on: true, painting: { backdrop: 'moon-base' } }))).toMatchObject({ path: `${B}[0].painting.backdrop`, code: 'unknownBackdrop' });
        expect(only(direction({ kind: 'direction', do: 'prop', prop: 'laserSword' }))).toMatchObject({ path: `${B}[0].prop`, code: 'unknownProp' });
        expect(only(direction({ kind: 'direction', do: 'sfx', sound: 'DUN_Not_A_Move' }))).toMatchObject({ path: `${B}[0].sound`, code: 'unknownSound' });
        expect(only(direction({ kind: 'direction', do: 'rings', look: 'glitter' }))).toMatchObject({ path: `${B}[0].look`, code: 'unknownRingLook' });
        expect(only(direction({ kind: 'direction', do: 'anim', who: 'hero', name: 'Dab' }))).toMatchObject({ path: `${B}[0].name`, code: 'unknownAnimation' });
        expect(only(direction({ kind: 'direction', do: 'anim', who: 'hero', name: 'Nod', fallback: 'Dab' }))).toMatchObject({ path: `${B}[0].fallback`, code: 'unknownAnimation' });
        expect(only(withBlocks([{ kind: 'line', who: 'hero', say: { key: LINE_A }, emotion: 'Smug' }]))).toMatchObject({ path: `${B}[0].emotion`, code: 'unknownEmotion' });
    });

    it('accepts the story portrait aliases (Thinking, Doubtful) the Keeper scenes use', () => {
        expect(findings(withBlocks([{ kind: 'line', who: 'hero', say: { key: LINE_A }, emotion: 'Thinking' }, { kind: 'line', who: 'partner', say: { key: LINE_B }, emotion: 'Doubtful' }]))).toEqual([]);
    });

    it('takes a map stage (PS-6), and refuses an unknown map or a preview row that is no map stage', () => {
        expect(findings(withBlocks([], pack => (pack.acts[0]!.scenes[0]!.stage = { map: 'town:square' })))).toEqual([]);
        expect(only(withBlocks([], pack => (pack.acts[0]!.scenes[0]!.stage = { map: 'town:moon' })))).toMatchObject({ code: 'unknownMap', path: 'acts[0].scenes[0].stage.map' });
        // Previewable, but not a map stage: a painting, an interior, the player's own house.
        for (const id of ['boss:mt-thunder', 'town:cafe', 'interiors:home-room', 'cutscene:beach']) {
            expect(MAP_PREVIEW_ENTRIES.find(entry => entry.id === id)?.target, id).toBeTruthy();
            expect(only(withBlocks([], pack => (pack.acts[0]!.scenes[0]!.stage = { map: id }))), id).toMatchObject({ code: 'unknownMap', subject: id });
        }
    });

    it('refuses a key that is not in en.json, and a namespace that is not a line', () => {
        expect(only(withBlocks([line({ key: 'story.nowhere.1' })]))).toMatchObject({ path: `${B}[0].say.key`, code: 'unknownKey' });
        expect(only(withBlocks([line({ key: 'story.act1.intro' })]))).toMatchObject({ code: 'unknownKey' });
        expect(only(withBlocks([], pack => (pack.acts[0]!.title = { key: 'story.gone' })))).toMatchObject({ path: 'acts[0].title.key', code: 'unknownKey' });
    });
});

describe('key moves (doc 90 §13.4)', () => {
    const moves: ScenePackKeyMove[] = [
        { from: 'story.old.rename', to: [LINE_C], kind: 'rename', date: '2026-12-13' },
        { from: 'story.old.split', to: [LINE_A, LINE_B], kind: 'split', date: '2026-12-13' },
        { from: 'story.old.merge', to: [LINE_A], kind: 'merge', date: '2026-12-13' },
        { from: 'story.old.remove', to: [], kind: 'remove', date: '2026-12-13', lastText: { en: 'Gone now.' } },
    ];
    const registries = gameScenePackRegistries({ english: EN_PACK, keyMoves: moves });

    it('names each kind of move where the old key is', () => {
        const pack = withBlocks(['rename', 'split', 'merge', 'remove'].map(kind => line({ key: `story.old.${kind}` })));
        expect(findings(pack, registries).map(finding => `${finding.path}: ${finding.code}`)).toEqual([
            `${B}[0].say.key: keyRenamed`,
            `${B}[1].say.key: keySplit`,
            `${B}[2].say.key: keyMerged`,
            `${B}[3].say.key: keyRemoved`,
        ]);
        expect(findings(pack, registries)[3]!.message).toContain('Gone now.');
    });

    it('rewrites a rename silently on import, leaving the handed-in pack untouched', async () => {
        const pack = withBlocks([line({ key: 'story.old.rename' })], edit => (edit.title = { key: 'story.old.rename' }));
        const applied = applyKeyMoves(pack, moves);
        expect(applied.renamed).toEqual([`title.key: story.old.rename → ${LINE_C}`, `${B}[0].say.key: story.old.rename → ${LINE_C}`]);
        expect(pack.title).toEqual({ key: 'story.old.rename' });
        expect(findings(applied.pack, registries)).toEqual([]);

        const read = await readAndValidateScenePack(JSON.stringify(pack), registries);
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        expect(read.renamed).toHaveLength(2);
        expect(read.hash).toBe(await scenePackHash(applied.pack));
        expect(read.hash).not.toBe(await scenePackHash(pack));
    });

    it('returns a pack with nothing to rewrite as itself', () => {
        const pack = basePack();
        expect(applyKeyMoves(pack, moves).pack).toBe(pack);
        expect(applyKeyMoves(pack, []).pack).toBe(pack);
    });
});

describe('validateScenePack: references (doc 90 §7 step 6)', () => {
    it('refuses a goto or a start that lands nowhere', () => {
        expect(only(withBlocks([{ kind: 'goto', act: 'two', scene: 'talk' }]))).toMatchObject({ path: `${B}[0].act`, code: 'unknownAct' });
        expect(only(withBlocks([{ kind: 'goto', act: 'one', scene: 'gone' }]))).toMatchObject({ path: `${B}[0].scene`, code: 'unknownScene' });
        expect(only(withBlocks([], pack => (pack.start = { act: 'one', scene: 'gone' })))).toMatchObject({ path: 'start.scene', code: 'unknownScene' });
        expect(only(withBlocks([], pack => (pack.start = { act: 'zero', scene: 'talk' })))).toMatchObject({ path: 'start.act', code: 'unknownAct' });
    });

    it('refuses a speaker, an asker, an entrance and a body nobody cast', () => {
        expect(only(withBlocks([{ kind: 'line', who: 'cast:ghost', say: { key: LINE_A } }]))).toMatchObject({ path: `${B}[0].who`, code: 'unknownCast', subject: 'ghost' });
        expect(only(withBlocks([{ kind: 'direction', do: 'enter', who: 'ghost' }]))).toMatchObject({ path: `${B}[0].who`, code: 'unknownCast' });
        expect(only(withBlocks([{ kind: 'direction', do: 'walk', who: 'ghost', to: { at: 'center' } }]))).toMatchObject({ path: `${B}[0].who`, code: 'unknownBody' });
        expect(only(withBlocks([{ kind: 'direction', do: 'face', who: 'hero', to: 'ghost' }]))).toMatchObject({ path: `${B}[0].to`, code: 'unknownBody' });
        expect(only(withBlocks([{ kind: 'direction', do: 'chains', who: 'nib', from: 'ghost' }]))).toMatchObject({ path: `${B}[0].from`, code: 'unknownBody' });
        expect(only(withBlocks([{ kind: 'direction', do: 'prop', prop: 'stellarLamp', at: 'ghost' }]))).toMatchObject({ path: `${B}[0].at`, code: 'unknownBody' });
        expect(only(withBlocks([{ kind: 'choice', id: 'q', prompt: { key: LINE_A }, asker: 'cast:ghost', options: [{ id: 'a', label: { text: 'A' }, replies: [] }] }]))).toMatchObject({ path: `${B}[0].asker`, code: 'unknownCast' });
        expect(findings(withBlocks([{ kind: 'direction', do: 'face', who: 'nib', to: 'up-left' }, { kind: 'direction', do: 'chains', who: 'all', state: 'release' }]))).toEqual([]);
    });

    it("on a map stage, takes the map's own anchors and the painted ones, and refuses another map's", () => {
        const onSquare = (blocks: ScenePackBlock[]) => withBlocks(blocks, pack => (pack.acts[0]!.scenes[0]!.stage = { map: 'town:square' }));
        expect(findings(onSquare([
            { kind: 'direction', do: 'walk', who: 'nib', to: { at: 'board', step: { x: -2, y: 1 } } },
            { kind: 'direction', do: 'walk', who: 'nib', to: { at: 'spawn' } },
            { kind: 'direction', do: 'walk', who: 'nib', to: { at: 'left' } },
            { kind: 'direction', do: 'fire', state: 'lit', at: { at: 'gate' } },
        ]))).toEqual([]);
        // The Guild Grounds' dojo is no point of the square's.
        expect(only(onSquare([{ kind: 'direction', do: 'walk', who: 'nib', to: { at: 'dojo' } }]))).toMatchObject({ path: `${B}[0].to.at`, code: 'unknownAnchor', subject: 'dojo' });
        // A map's point means nothing on a painting.
        expect(only(withBlocks([{ kind: 'direction', do: 'walk', who: 'nib', to: { at: 'board' } }]))).toMatchObject({ code: 'unknownAnchor', subject: 'board' });
        // A cast member's place is shared by every scene, painted ones too: painted names only.
        expect(only(withBlocks([], pack => {
            pack.acts[0]!.scenes[0]!.stage = { map: 'town:square' };
            pack.cast[0]!.place = { at: 'board' };
        }))).toMatchObject({ path: 'cast[0].place.at', code: 'unknownAnchor' });
    });

    it('refuses an anchor a painted stage does not have', () => {
        expect(only(withBlocks([{ kind: 'direction', do: 'walk', who: 'nib', to: { at: 'well' } }]))).toMatchObject({ path: `${B}[0].to.at`, code: 'unknownAnchor' });
        expect(only(withBlocks([{ kind: 'direction', do: 'fire', state: 'lit', at: { at: 'altar' } }]))).toMatchObject({ path: `${B}[0].at.at`, code: 'unknownAnchor' });
        expect(only(withBlocks([], pack => (pack.cast[0]!.place = { at: 'well' })))).toMatchObject({ path: 'cast[0].place.at', code: 'unknownAnchor' });
    });

    it('refuses a picture slot the pack does not have', () => {
        expect(only(withBlocks([], pack => (pack.acts[0]!.scenes[1]!.stage = { image: 'theirs' })))).toMatchObject({ path: 'acts[0].scenes[1].stage.image', code: 'unknownImage' });
        expect(only(withBlocks([{ kind: 'direction', do: 'black', on: true, painting: { image: 'theirs' } }]))).toMatchObject({ path: `${B}[0].painting.image`, code: 'unknownImage' });
    });

    it('refuses a premise, a choice, an option, a flag and a scene a condition cannot find', () => {
        const branch = (when: Extract<ScenePackBlock, { kind: 'branch' }>['when']): ScenePackBlock => ({ kind: 'branch', when, then: [] });
        const choice: ScenePackBlock = { kind: 'choice', id: 'road', prompt: { key: LINE_A }, options: [{ id: 'north', label: { text: 'North' }, replies: [] }] };
        expect(only(withBlocks([branch({ premise: 'mood', is: 'storm' })]))).toMatchObject({ path: `${B}[0].when.premise`, code: 'unknownPremise' });
        expect(only(withBlocks([branch({ premise: 'side', is: 'sea' })]))).toMatchObject({ path: `${B}[0].when.is`, code: 'unknownPremiseOption' });
        expect(only(withBlocks([branch({ choice: 'road', is: 'north' })]))).toMatchObject({ path: `${B}[0].when.choice`, code: 'unknownChoice' });
        expect(only(withBlocks([choice, branch({ choice: 'road', is: 'south' })]))).toMatchObject({ path: `${B}[1].when.is`, code: 'unknownOption' });
        expect(only(withBlocks([{ kind: 'direction', do: 'set', flag: 'met' }, branch({ all: [{ flag: 'met' }, { not: { flag: 'never' } }] })]))).toMatchObject({ path: `${B}[1].when.all[1].not.flag`, code: 'unknownFlag' });
        expect(only(withBlocks([branch({ seen: 'nowhere' })]))).toMatchObject({ path: `${B}[0].when.seen`, code: 'unknownScene' });
        expect(only(withBlocks([], pack => (pack.premises[0]!.default = 'sea')))).toMatchObject({ path: 'premises[0].default', code: 'unknownPremiseOption' });
    });

    it('refuses a shade with no silhouette in its scene', () => {
        expect(only(withBlocks([{ kind: 'direction', do: 'shade', id: 'you', hop: 1 }]))).toMatchObject({ path: `${B}[0].id`, code: 'unknownSilhouette' });
        expect(findings(withBlocks([{ kind: 'direction', do: 'silhouette', id: 'you', shape: 'hero', at: { x: 1, y: 1 } }, { kind: 'direction', do: 'shade', id: 'you', out: true }]))).toEqual([]);
    });

    it('refuses an id used twice where it names something', () => {
        expect(only(withBlocks([], pack => pack.cast.push({ id: 'nib', species: 'Pichu' })))).toMatchObject({ path: 'cast[1].id', code: 'duplicateId', subject: 'nib' });
        expect(only(withBlocks([], pack => (pack.acts[0]!.scenes[1]!.id = 'talk')))).toMatchObject({ path: 'acts[0].scenes[1].id', code: 'duplicateId' });
        expect(
            only(
                withBlocks([], pack =>
                    pack.acts.push({ id: 'two', title: { text: 'Two' }, scenes: [{ id: 'talk', title: { text: 'Again' }, stage: { blank: true }, blocks: [] }] }),
                ),
            ),
        ).toMatchObject({ path: 'acts[1].scenes[0].id', code: 'duplicateId' });
        expect(only(withBlocks([], pack => pack.images.push({ ...pack.images[0]! })))).toMatchObject({ path: 'images[1].id', code: 'duplicateId' });
        expect(only(withBlocks([], pack => pack.premises[0]!.options.push({ id: 'storm', label: { text: 'Again' } })))).toMatchObject({ path: 'premises[0].options[2].id', code: 'duplicateId' });
        const ask = (id: string): ScenePackBlock => ({ kind: 'choice', id, prompt: { key: LINE_A }, options: [{ id: 'a', label: { text: 'A' }, replies: [] }, { id: 'a', label: { text: 'B' }, replies: [] }] });
        expect(findings(withBlocks([ask('q'), ask('q')])).map(finding => `${finding.path}: ${finding.code}`)).toEqual([
            `${B}[0].options[1].id: duplicateId`,
            `${B}[1].id: duplicateId`,
            `${B}[1].options[1].id: duplicateId`,
        ]);
    });
});

describe('validateScenePack: a party never splits (doc 90 §9)', () => {
    const local = (replies: ScenePackBlock[]): ScenePackBlock => ({
        kind: 'choice',
        id: 'vow',
        prompt: { key: LINE_A },
        local: true,
        options: [{ id: 'yes', label: { text: 'Yes' }, replies }],
    });

    it('accepts lines and directions under a local choice', () => {
        expect(findings(withBlocks([local([line({ key: LINE_B }), { kind: 'direction', do: 'emote', who: 'hero', glyph: '!' }])]))).toEqual([]);
    });

    it('refuses a goto, an end, a set or a choice under a local choice', () => {
        const ask: ScenePackBlock = { kind: 'choice', id: 'q', prompt: { key: LINE_A }, options: [{ id: 'a', label: { text: 'A' }, replies: [] }] };
        for (const [block, subject] of [
            [{ kind: 'goto', act: 'one', scene: 'later' }, 'goto'],
            [{ kind: 'end' }, 'end'],
            [{ kind: 'direction', do: 'set', flag: 'vowed' }, 'set'],
            [ask, 'choice'],
        ] as const) {
            const found = only(withBlocks([local([block])]));
            expect(found).toMatchObject({ path: `${B}[0].options[0].replies[0]`, code: 'splitsParty', subject });
            expect(found.message).toContain(`(${B}[0])`);
        }
    });

    it('refuses the same under a branch inside a local choice, and under a branch that reads one', () => {
        expect(only(withBlocks([local([{ kind: 'branch', when: { seen: 'later' }, then: [{ kind: 'end' }] }])]))).toMatchObject({
            path: `${B}[0].options[0].replies[0].then[0]`,
            code: 'splitsParty',
        });
        expect(only(withBlocks([local([]), { kind: 'branch', when: { not: { choice: 'vow', is: 'yes' } }, then: [line({ key: LINE_B })], otherwise: [{ kind: 'goto', act: 'one', scene: 'later' }] }]))).toMatchObject({
            path: `${B}[1].otherwise[0]`,
            code: 'splitsParty',
        });
    });

    it('refuses a party choice whose skipWhen reads a local one', () => {
        expect(
            only(withBlocks([local([]), { kind: 'choice', id: 'q', prompt: { key: LINE_A }, skipWhen: { choice: 'vow', is: 'yes' }, options: [{ id: 'a', label: { text: 'A' }, replies: [] }] }])),
        ).toMatchObject({ path: `${B}[1]`, code: 'splitsParty' });
    });
});
