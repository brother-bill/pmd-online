import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import {
    SCENE_PACK_FILE_FORMAT,
    SCENE_PACK_FILE_VERSION,
    SCENE_PACK_LIMITS,
    SCENE_PACK_VERSION,
    canonicalJson,
    checkScenePack,
    scenePackBytes,
    scenePackHash,
    utf8,
} from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock } from '@singularity/pmd-contracts';
import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';
import { EN_PACK } from '../../../../testing/en-pack';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { MemoryRowBackend } from '../services/player-stories-db';
import { PACK_ID_A, scenePack } from '../services/player-stories.testing';
import { PLAYER_STORY_PACK_BACKEND, PlayerStoryStore } from '../services/player-story.store';
import { CONTRACT_ISSUE_KINDS } from './editor-check';
import { placeOfPath } from './editor-outline';
import {
    STORY_FILE_EXTENSION,
    STORY_FILE_REFUSALS,
    readStoryFile,
    readStoryText,
    storyCopy,
    storyFileName,
    storyFilePlace,
    writeStoryFile,
    type StoryFileRead,
    type StoryFileRefusal,
} from './pack-file';
import { gameScenePackRegistries, packHasKey } from './pack-registries';
import { packTemplates } from './templates';
import { SCENE_PACK_FINDING_CODES, inlineRemovedKeys, type ScenePackKeyMove } from './validate-pack';

/**
 * PS-10's acceptance (doc 90 §11): export then import is identical (the
 * hash), every refusal is named, and the contract's v1 file imports. A
 * refusal is checked for its reason and for each problem's place, the way
 * the importer shows them.
 */

const REGISTRIES = gameScenePackRegistries({ english: EN_PACK });
const NOW = new Date('2026-12-15T09:30:00.000Z');
const LINE = 'story.act1.intro.coldopen.1';

/** The contract's committed v1 file: every block kind and every direction kind, one made-up title key. */
const FIXTURE_PATH = ['libs/pmd-shared/pmd-contracts/test/fixtures/scene-pack-v1.pmdstory.json', 'apps/pmd-online/libs/pmd-shared/pmd-contracts/test/fixtures/scene-pack-v1.pmdstory.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
if (!FIXTURE_PATH) throw new Error(`scene-pack-v1.pmdstory.json not found from ${process.cwd()}`);
const FIXTURE_TEXT = readFileSync(FIXTURE_PATH, 'utf-8');
const FIXTURE = JSON.parse(FIXTURE_TEXT) as { hash: string; pack: ScenePack };

/** A pack with `blocks` as its one scene's. */
function withBlocks(blocks: ScenePackBlock[], edit?: (pack: ScenePack) => void): ScenePack {
    const pack = structuredClone(scenePack());
    pack.acts[0]!.scenes[0]!.blocks = blocks;
    edit?.(pack);
    return pack;
}

/** A picked file holding `text`: its size and its text, as a browser's `File` gives them (jsdom's Blob reads no text). */
function fileOf(text: string): Blob {
    return { size: utf8(text).length, text: async () => text } as unknown as Blob;
}

/** A refusal's reason and each problem as `code @ path`. */
function refusal(read: StoryFileRead): { reason: StoryFileRefusal; problems: string[] } {
    if (read.ok) throw new Error('expected a refusal, and the story was read');
    return { reason: read.reason, problems: read.problems.map(problem => `${problem.code} @ ${problem.path}`) };
}

async function exported(pack: ScenePack): Promise<string> {
    const written = await writeStoryFile(pack, 'A pack', NOW);
    if (!written.ok) throw new Error(written.issues.join('\n'));
    return written.text;
}

/** A file's envelope parsed, edited, and written again. */
async function editedFile(pack: ScenePack, edit: (file: Record<string, unknown>) => void): Promise<string> {
    const file = JSON.parse(await exported(pack)) as Record<string, unknown>;
    edit(file);
    return JSON.stringify(file);
}

describe('pack-file: export', () => {
    it('writes the contract\'s envelope as canonical JSON, named for the title', async () => {
        const pack = scenePack();
        const written = await writeStoryFile(pack, 'Nib and the well', NOW);
        expect(written.ok).toBe(true);
        if (!written.ok) return;
        expect(written.name).toBe('nib-and-the-well.pmdstory.json');
        expect(written.hash).toBe(await scenePackHash(pack));
        expect(JSON.parse(written.text)).toEqual({
            format: SCENE_PACK_FILE_FORMAT,
            version: SCENE_PACK_FILE_VERSION,
            exportedAt: '2026-12-15T09:30:00.000Z',
            hash: written.hash,
            pack,
        });
        expect(written.text).toBe(canonicalJson(JSON.parse(written.text)));
    });

    it('never writes a pack the contract refuses', async () => {
        const written = await writeStoryFile(withBlocks([{ kind: 'line', who: 'narrator', say: { text: '' } }]), 'A pack', NOW);
        expect(written.ok).toBe(false);
        if (written.ok) return;
        expect(written.issues[0]).toContain('acts[0].scenes[0].blocks[0].say');
    });

    it('names the file from any script, and an untitled story by the game', () => {
        expect(storyFileName('The lantern at the crossroads')).toBe(`the-lantern-at-the-crossroads${STORY_FILE_EXTENSION}`);
        expect(storyFileName('ランタンと十字路')).toBe('ランタンと十字路.pmdstory.json');
        expect(storyFileName('  ../../etc/passwd  ')).toBe('etc-passwd.pmdstory.json');
        expect(storyFileName('???')).toBe('pmd-online-story.pmdstory.json');
        expect(storyFileName('a'.repeat(200))).toBe(`${'a'.repeat(60)}.pmdstory.json`);
    });

    it('fits a pack at the contract\'s ceiling inside the file\'s', async () => {
        const words = 'w'.repeat(SCENE_PACK_LIMITS.lineChars);
        const pack = structuredClone(scenePack());
        const scenes = pack.acts[0]!.scenes;
        // Fill scenes with the longest lines until one more would break the pack's byte ceiling.
        outer: for (let s = 0; s < SCENE_PACK_LIMITS.scenesPerAct; s++) {
            if (!scenes[s]) scenes.push({ id: `s${s}`, title: { text: 'Scene' }, stage: { blank: true }, blocks: [] });
            for (;;) {
                scenes[s]!.blocks.push({ kind: 'line', who: 'narrator', say: { text: words } });
                if (scenePackBytes(pack) > SCENE_PACK_LIMITS.packBytes) {
                    scenes[s]!.blocks.pop();
                    break outer;
                }
                if (scenes[s]!.blocks.length >= 200) break;
            }
        }
        expect(scenePackBytes(pack)).toBeGreaterThan(SCENE_PACK_LIMITS.packBytes - 600);
        expect(checkScenePack(pack).ok).toBe(true);
        const text = await exported(pack);
        expect(utf8(text).length).toBeLessThanOrEqual(SCENE_PACK_LIMITS.fileBytes);
        expect((await readStoryText(text, REGISTRIES)).ok).toBe(true);
    });
});

describe('pack-file: export then import is identical', () => {
    it('reads its own export back to the same pack and the same hash', async () => {
        const pack = scenePack();
        const written = await writeStoryFile(pack, 'A pack', NOW);
        if (!written.ok) throw new Error('not written');
        const read = await readStoryText(written.text, REGISTRIES);
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        expect(read.pack).toEqual(pack);
        expect(read.hash).toBe(written.hash);
        expect(read.source).toBe('file');
        expect(read.exportedAt).toBe(NOW.toISOString());
        expect(read.writtenVersion).toBe(SCENE_PACK_VERSION);
        expect(read.renamed).toEqual([]);
        expect(read.inlined).toEqual([]);
    });

    it('round-trips every template, kept in the store under the hash it was exported with', async () => {
        TestBed.configureTestingModule({
            providers: [
                { provide: PLAYER_STORY_PACK_BACKEND, useValue: new MemoryRowBackend() },
                { provide: CrashReportService, useValue: { captureMessage: vi.fn() } },
            ],
        });
        const store = TestBed.inject(PlayerStoryStore);
        // Every hand-written and Keeper template, and the first few "Lines from the story".
        const all = packTemplates();
        const templates = [...all.filter(template => template.family !== 'lines'), ...all.filter(template => template.family === 'lines').slice(0, 5)];
        expect(templates.length).toBeGreaterThan(10);
        for (const template of templates) {
            const written = await writeStoryFile(template.build(), template.id, NOW);
            if (!written.ok) throw new Error(`${template.id}: ${written.issues.join('; ')}`);
            const read = await readStoryFile(fileOf(written.text), REGISTRIES);
            if (!read.ok) throw new Error(`${template.id}: ${read.reason} ${read.problems.map(p => p.path).join(', ')}`);
            expect(read.hash, template.id).toBe(written.hash);
            // Every template shares one id, so each replaces the one before.
            const saved = await store.save(read.pack);
            expect(saved.ok && saved.hash, template.id).toBe(written.hash);
            const stored = await store.get(read.pack.id);
            expect(stored.ok && stored.stored.hash, template.id).toBe(written.hash);
        }
    });

    it('reads a bare pack pasted as text, as a party offer or a copied pack arrives', async () => {
        const pack = scenePack();
        const read = await readStoryText(JSON.stringify(pack), REGISTRIES);
        expect(read.ok && read.source).toBe('pack');
        expect(read.ok && read.hash).toBe(await scenePackHash(pack));
    });
});

describe('pack-file: every refusal is named', () => {
    const big = { size: SCENE_PACK_LIMITS.fileBytes + 1, text: vi.fn(async () => '') } as unknown as Blob;

    const cases: Record<StoryFileRefusal, () => Promise<StoryFileRead>> = {
        tooLarge: () => readStoryFile(big, REGISTRIES),
        notJson: () => readStoryText('{"format": "pmd-online-scene-pack-file",', REGISTRIES),
        notAPack: () => readStoryText('{"name": "my save"}', REGISTRIES),
        newer: async () => readStoryText(await editedFile(scenePack(), file => (file['version'] = SCENE_PACK_FILE_VERSION + 1)), REGISTRIES),
        invalid: () => readStoryText(JSON.stringify(withBlocks([{ kind: 'line', who: 'narrator', say: { text: '' } }])), REGISTRIES),
        hashMismatch: async () =>
            readStoryText(
                await editedFile(scenePack(), file => (((file['pack'] as ScenePack).acts[0]!.scenes[0]!.blocks[0] as { say: unknown }).say = { text: 'Changed.' })),
                REGISTRIES,
            ),
        unknownName: () => readStoryText(JSON.stringify(withBlocks([{ kind: 'line', who: 'narrator', say: { text: 'Hi.' } }], pack => (pack.cast = [{ id: 'mon', species: 'Missingmon', present: true }]))), REGISTRIES),
        brokenReference: () => readStoryText(JSON.stringify(withBlocks([{ kind: 'goto', act: 'a', scene: 'nowhere' }])), REGISTRIES),
        unsafeText: () => readStoryText(JSON.stringify(withBlocks([{ kind: 'line', who: 'narrator', say: { text: 'data:image/svg+xml;base64,PHN2Zz4=' } }])), REGISTRIES),
        unreadable: () => readStoryFile({ size: 10, text: () => Promise.reject(new Error('gone')) } as unknown as Blob, REGISTRIES),
    };

    it('has a case here for each reason, and each reason words in every language', async () => {
        expect(Object.keys(cases).sort()).toEqual([...STORY_FILE_REFUSALS].sort());
        for (const [lang, pack] of Object.entries({ en, es, ja })) {
            for (const reason of [...STORY_FILE_REFUSALS, 'noWords']) expect(packHasKey(pack, `story.playerStories.import.refused.${reason}`), `${lang} ${reason}`).toBe(true);
        }
    });

    it('resolves every key the importer builds, in every language, with the same keys in each', () => {
        const leaves = (node: unknown, path: string): string[] =>
            typeof node === 'object' && node !== null ? Object.entries(node).flatMap(([key, value]) => leaves(value, `${path}.${key}`)) : [path];
        const subtree = (pack: unknown) => leaves((pack as { story: { playerStories: { import: unknown } } }).story.playerStories.import, 'story.playerStories.import').sort();
        expect(subtree(es)).toEqual(subtree(en));
        expect(subtree(ja)).toEqual(subtree(en));
        const built = [
            ...['title', 'hint', 'pick', 'paste.label', 'paste.read', 'reading', 'problem', 'same', 'differs', 'keepBoth', 'replace', 'refused.more'],
            ...['story', 'cast', 'act', 'scene', 'row'].map(where => `where.${where}`),
            ...['conflict', 'full', 'unavailable', 'invalid'].map(saved => `saved.${saved}`),
        ];
        // Every problem a refusal lists reads the editor's Check words for its code.
        for (const [lang, pack] of Object.entries({ en, es, ja })) {
            for (const key of built) expect(packHasKey(pack, `story.playerStories.import.${key}`), `${lang} ${key}`).toBe(true);
            for (const code of [...SCENE_PACK_FINDING_CODES, ...CONTRACT_ISSUE_KINDS.map(kind => `contract.${kind}`)]) {
                expect(packHasKey(pack, `story.playerStories.editor.check.code.${code}`), `${lang} ${code}`).toBe(true);
            }
        }
    });

    for (const [reason, read] of Object.entries(cases)) {
        it(`refuses with ${reason}`, async () => {
            expect(refusal(await read()).reason).toBe(reason);
        });
    }

    it('reads a file too large from its size alone, never its text', async () => {
        await cases.tooLarge();
        expect((big as unknown as { text: ReturnType<typeof vi.fn> }).text).not.toHaveBeenCalled();
    });

    it('locates each problem: a shape problem, a name the game lacks, a reference and unsafe text', async () => {
        expect(refusal(await cases.invalid()).problems).toEqual(['contract.empty @ acts[0].scenes[0].blocks[0].say.text']);
        expect(refusal(await cases.unknownName()).problems).toEqual(['unknownSpecies @ cast[0].species']);
        expect(refusal(await cases.brokenReference()).problems).toEqual(['unknownScene @ acts[0].scenes[0].blocks[0].scene']);
        expect(refusal(await cases.unsafeText()).problems).toEqual(['unsafeText @ acts[0].scenes[0].blocks[0].say.text']);
        // The reasons a sentence says whole carry no list.
        for (const reason of ['tooLarge', 'notJson', 'notAPack', 'newer', 'hashMismatch', 'unreadable'] as const) {
            expect(refusal(await cases[reason]()).problems, reason).toEqual([]);
        }
    });

    it('puts a file\'s problems under pack., and still finds their places', async () => {
        const text = await editedFile(scenePack(), file => ((file['pack'] as ScenePack).cast = [{ id: 'mon', species: 'Missingmon', present: true }]));
        // The hash no longer names the edited pack, so it is written again for it.
        const file = JSON.parse(text) as { pack: ScenePack; hash: string };
        file.hash = await scenePackHash(file.pack);
        const read = await readStoryText(JSON.stringify(file), REGISTRIES);
        expect(refusal(read).problems).toEqual(['unknownSpecies @ pack.cast[0].species']);
        if (!read.ok) expect(read.problems[0]!.place).toEqual({ tab: 'cast', member: 0 });
    });
});

describe('pack-file: the contract\'s v1 file imports', () => {
    it('reads with today\'s game but for its one made-up title key, which is named and located', async () => {
        const read = await readStoryText(FIXTURE_TEXT, REGISTRIES);
        expect(refusal(read)).toEqual({ reason: 'unknownName', problems: ['unknownKey @ pack.acts[0].scenes[0].title.key'] });
        if (!read.ok) expect(storyFilePlace(read.problems[0]!.place)).toEqual({ where: 'scene', params: { act: '1', scene: '1' } });
    });

    it('imports whole, under the hash its file names, where that key is one of the game\'s lines', async () => {
        const english = structuredClone(EN_PACK) as { story: { act1: Record<string, unknown> } };
        english.story.act1['title'] = 'Act one';
        const read = await readStoryText(FIXTURE_TEXT, gameScenePackRegistries({ english }));
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        expect(read.hash).toBe(FIXTURE.hash);
        expect(read.pack).toEqual(FIXTURE.pack);
        expect(read.writtenVersion).toBe(1);
        // Exported again, it is the same story.
        const written = await writeStoryFile(read.pack, 'The lantern at the crossroads', NOW);
        expect(written.ok && written.hash).toBe(FIXTURE.hash);
    });
});

describe('pack-file: our removed lines kept as the story\'s own words (doc 90 §13.4)', () => {
    const moves: ScenePackKeyMove[] = [
        { from: 'story.old.gone', to: [], kind: 'remove', date: '2026-12-15', lastText: { en: 'Gone now.', es: 'Ya no está.' } },
        { from: 'story.old.silent', to: [], kind: 'remove', date: '2026-12-15' },
    ];

    it('turns a removed key into its last words in the pack\'s language, or English named as such', () => {
        const pack = withBlocks([{ kind: 'line', who: 'narrator', say: { key: 'story.old.gone' } }]);
        expect(inlineRemovedKeys(pack, moves)).toEqual({
            pack: withBlocks([{ kind: 'line', who: 'narrator', say: { text: 'Gone now.' } }]),
            inlined: ['acts[0].scenes[0].blocks[0].say: story.old.gone'],
        });
        const spanish = { ...pack, lang: 'es-MX' };
        expect(inlineRemovedKeys(spanish, moves).pack.acts[0]!.scenes[0]!.blocks[0]).toEqual({ kind: 'line', who: 'narrator', say: { text: 'Ya no está.' } });
        const japanese = { ...pack, lang: 'ja' };
        expect(inlineRemovedKeys(japanese, moves).pack.acts[0]!.scenes[0]!.blocks[0]).toEqual({ kind: 'line', who: 'narrator', say: { text: 'Gone now.', lang: 'en' } });
        expect(pack.acts[0]!.scenes[0]!.blocks[0]).toEqual({ kind: 'line', who: 'narrator', say: { key: 'story.old.gone' } });
    });

    it('imports a story holding a removed line as that line\'s words, and refuses one whose removal kept none', async () => {
        const registries = gameScenePackRegistries({ english: EN_PACK, keyMoves: moves });
        const read = await readStoryText(JSON.stringify(withBlocks([{ kind: 'line', who: 'narrator', say: { key: 'story.old.gone' } }])), registries);
        expect(read.ok).toBe(true);
        if (!read.ok) return;
        expect(read.inlined).toEqual(['acts[0].scenes[0].blocks[0].say: story.old.gone']);
        expect(read.pack.acts[0]!.scenes[0]!.blocks[0]).toEqual({ kind: 'line', who: 'narrator', say: { text: 'Gone now.' } });
        expect(read.hash).toBe(await scenePackHash(read.pack));

        const silent = await readStoryText(JSON.stringify(withBlocks([{ kind: 'line', who: 'narrator', say: { key: 'story.old.silent' } }])), registries);
        expect(refusal(silent).problems).toEqual(['keyRemoved @ acts[0].scenes[0].blocks[0].say.key']);
        // One of our lines that is still ours is untouched.
        const kept = await readStoryText(JSON.stringify(withBlocks([{ kind: 'line', who: 'narrator', say: { key: LINE } }])), registries);
        expect(kept.ok && kept.inlined).toEqual([]);
    });
});

describe('pack-file: where a problem is, for a story not opened yet', () => {
    it('counts from one, naming a nested row by the scene row that holds it', () => {
        expect(storyFilePlace(placeOfPath(''))).toEqual({ where: 'story', params: {} });
        expect(storyFilePlace(placeOfPath('pack.title.key'))).toEqual({ where: 'story', params: {} });
        expect(storyFilePlace(placeOfPath('cast[2].species'))).toEqual({ where: 'cast', params: { n: '3' } });
        expect(storyFilePlace(placeOfPath('images[1].alt'))).toEqual({ where: 'picture', params: { n: '2' } });
        expect(storyFilePlace(placeOfPath('acts[1].title'))).toEqual({ where: 'act', params: { act: '2' } });
        expect(storyFilePlace(placeOfPath('acts[1].scenes[0].stage'))).toEqual({ where: 'scene', params: { act: '2', scene: '1' } });
        expect(storyFilePlace(placeOfPath('acts[0].scenes[2].blocks[4].who'))).toEqual({ where: 'row', params: { act: '1', scene: '3', row: '5' } });
        expect(storyFilePlace(placeOfPath('acts[0].scenes[0].blocks[6].options[1].replies[0].say'))).toEqual({ where: 'row', params: { act: '1', scene: '1', row: '7' } });
    });

    it('copies a story under a new id for Keep both, nothing else changed', () => {
        const pack = scenePack();
        const copy = storyCopy(pack, '00000000-0000-4000-8000-000000000001');
        expect(copy).toEqual({ ...pack, id: '00000000-0000-4000-8000-000000000001' });
        expect(pack.id).toBe(PACK_ID_A);
    });
});
