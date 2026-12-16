import { TestBed } from '@angular/core/testing';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type Phaser from 'phaser';
import { TranslationService } from '@singularity/ngx-utils';
import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION, type ScenePack } from '@singularity/pmd-contracts';
import { enInstant } from '../../../testing/en-pack';
import { CrashReportService } from '../../core/services/crash-report/crash-report.service';
import type { PmdProfile, PmdRosterEntry } from '../../core/services/database/database.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { UnlockLedgerStore } from '../../core/services/unlock-ledger/unlock-ledger.store';
import * as act1 from '../dungeon/scenes/keeper-scenes.act1';
import * as act2 from '../dungeon/scenes/keeper-scenes.act2';
import * as act3 from '../dungeon/scenes/keeper-scenes.act3';
import * as act4 from '../dungeon/scenes/keeper-scenes.act4';
import type { KeeperSceneSpec } from '../dungeon/scenes/keeper-scene';
import { StorySayService } from '../story/services/story-say.service';
import type { StoryLine, StoryTextResult } from '../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { builtCatalogScenes, catalogSceneToPack, catalogScenePack } from './lib/catalog-to-pack';
import { keeperSceneToPack, keeperSpeciesOf } from './lib/keeper-to-pack';
import { packTemplates } from './lib/templates';
import { SwitchingPackStage, type StandingStage } from './scenes/switching-pack-stage';
import { PLAYER_STORY_BINDING_BACKEND, PLAYER_STORY_IMAGE_BACKEND, PlayerImageStore } from './services/player-image.store';
import { MemoryRowBackend } from './services/player-stories-db';
import { pngBytes } from './services/player-stories.testing';
import { PACK_MAP_STAGES, PACK_STAGE_FACTORY, ScenePackPlayerService, type PackMapStages, type PackStageInput } from './services/scene-pack-player.service';

/**
 * PS-5's acceptance (doc 90 §2): a player's story never writes the real
 * save. Every pack the game can make from its own scenes (each of the 156
 * Keeper scenes in full, each built catalog scene at the line level) and
 * the contract's v1 file (every block and direction kind) plays to its end
 * through the REAL `ScenePackPlayerService` and the REAL `StoryStateService`,
 * over a save and an unlock ledger whose every method that is not a
 * display read throws. Each plays twice: the box answering every premise
 * and choice with its first option, then with its last, so both sides of
 * every branch a premise or a choice opens are walked.
 *
 * PS-9's template table (doc 90 §5) is built from these same converters,
 * and every template it can offer plays here too.
 *
 * The stage is a recording stand-in (`PACK_STAGE_FACTORY`): what it draws
 * is the painted stage's own business, and it holds nothing of the save.
 * A second test holds this folder's source to the same rule, so a writer
 * cannot come in through a file no pack happens to reach.
 */

const PACK_ID = '00000000-0000-4000-8000-000000000005';

const KEEPER_TABLES: Readonly<Record<string, Readonly<Record<string, KeeperSceneSpec>>>> = {
    'Act 1': act1.ACT1_KEEPER_SCENES,
    'Act 2': act2.ACT2_KEEPER_SCENES,
    'Act 3': act3.ACT3_KEEPER_SCENES,
    'Act 4': act4.ACT4_KEEPER_SCENES,
};

function keeperPacks(): { name: string; pack: ScenePack }[] {
    return Object.values(KEEPER_TABLES).flatMap(table =>
        Object.entries(table).map(([name, spec]) => {
            const keeperSpecies = keeperSpeciesOf(name);
            if (!keeperSpecies) throw new Error(`${name}: no Keeper species`);
            return { name: `keeper ${name}`, pack: keeperSceneToPack({ name, spec, keeperSpecies, packId: PACK_ID }).pack };
        }),
    );
}

function catalogPacks(): { name: string; pack: ScenePack }[] {
    return builtCatalogScenes().map(scene => ({ name: `catalog ${scene.id}`, pack: catalogScenePack(catalogSceneToPack(scene), PACK_ID) }));
}

function fixturePack(): { name: string; pack: ScenePack } {
    const path = ['libs/pmd-shared/pmd-contracts/test/fixtures/scene-pack-v1.pmdstory.json', 'apps/pmd-online/libs/pmd-shared/pmd-contracts/test/fixtures/scene-pack-v1.pmdstory.json']
        .map(candidate => join(process.cwd(), candidate))
        .find(existsSync);
    if (!path) throw new Error(`scene-pack-v1.pmdstory.json not found from ${process.cwd()}`);
    return { name: 'the contract v1 file', pack: (JSON.parse(readFileSync(path, 'utf-8')) as { pack: ScenePack }).pack };
}

/** A sequencer: a choice whose options jump to different scenes, a pack flag read later, and a premise (doc 90 §5, "A road that forks"). */
function forkPack(): { name: string; pack: ScenePack } {
    return {
        name: 'a road that forks',
        pack: {
            format: SCENE_PACK_FORMAT,
            version: SCENE_PACK_VERSION,
            id: PACK_ID,
            title: { key: 'story.playerStories.editor.title' },
            lang: 'en',
            cast: [{ id: 'nib', species: 'Bidoof', name: { text: 'Nib' }, present: true, place: { at: 'left' } }],
            premises: [{ id: 'met', prompt: { text: 'Have {{player}} and {{partner}} met Nib?' }, options: [{ id: 'yes', label: { text: 'Yes' } }, { id: 'no', label: { text: 'No' } }], default: 'no' }],
            images: [{ id: 'pic', hash: 'a'.repeat(64), alt: { text: 'A drawing of {{team}} at the well' }, width: 320, height: 180 }],
            acts: [{
                id: 'a',
                title: { text: 'The fork' },
                scenes: [
                    {
                        id: 'start',
                        title: { text: 'Start' },
                        stage: { image: 'pic' },
                        blocks: [
                            { kind: 'branch', when: { premise: 'met', is: 'yes' }, then: [{ kind: 'line', who: 'cast:nib', say: { text: 'Again, {{player}}!' } }] },
                            {
                                kind: 'choice',
                                id: 'way',
                                prompt: { text: 'Which way?' },
                                asker: 'partner',
                                options: [
                                    { id: 'left', label: { text: 'Left' }, replies: [{ kind: 'direction', do: 'set', flag: 'went-left' }, { kind: 'goto', act: 'a', scene: 'left' }] },
                                    { id: 'right', label: { text: 'Right' }, replies: [{ kind: 'goto', act: 'a', scene: 'right' }] },
                                ],
                            },
                        ],
                    },
                    { id: 'left', title: { text: 'Left' }, stage: { backdrop: 'pond-morning' }, light: 'dusk', blocks: [{ kind: 'line', who: 'hero', say: { text: 'Left it is.', lang: 'en' } }, { kind: 'goto', act: 'a', scene: 'end' }] },
                    { id: 'right', title: { text: 'Right' }, stage: { blank: true }, blocks: [{ kind: 'line', who: 'partner', say: { key: 'story.act1.intro.coldopen.1' } }] },
                    { id: 'end', title: { text: 'End' }, stage: { blank: true }, blocks: [{ kind: 'branch', when: { flag: 'went-left' }, then: [{ kind: 'line', who: 'narrator', say: { text: 'The left road.' } }] }, { kind: 'end' }] },
                ],
            }],
            start: { act: 'a', scene: 'start' },
        },
    };
}

/** A story on two maps and a painting between (doc 90 §1.4, PS-6): the square's board, the Guild Grounds, a painting. */
function mapPack(): { name: string; pack: ScenePack } {
    const say = (text: string) => ({ kind: 'line' as const, who: 'cast:nib', say: { text, lang: 'en' } });
    return {
        name: 'a walk round town',
        pack: {
            format: SCENE_PACK_FORMAT,
            version: SCENE_PACK_VERSION,
            id: PACK_ID,
            title: { text: 'A walk round town' },
            lang: 'en',
            cast: [{ id: 'nib', species: 'Bidoof', name: { text: 'Nib' }, present: true, place: { at: 'left' } }],
            premises: [],
            images: [],
            acts: [{
                id: 'a',
                title: { text: 'Town' },
                scenes: [
                    { id: 'square', title: { text: 'The square' }, stage: { map: 'town:square' }, blocks: [say('The board!'), { kind: 'direction', do: 'walk', who: 'nib', to: { at: 'board', step: { x: -2, y: 0 } } }] },
                    { id: 'square-again', title: { text: 'Still the square' }, stage: { map: 'town:square' }, blocks: [say('Still here.')] },
                    { id: 'north', title: { text: 'The Guild Grounds' }, stage: { map: 'town:guild-grounds' }, blocks: [say('The dojo.'), { kind: 'direction', do: 'walk', who: 'nib', to: { at: 'dojo' } }] },
                    { id: 'after', title: { text: 'After' }, stage: { backdrop: 'pond-morning' }, blocks: [say('What a day.')] },
                ],
            }],
            start: { act: 'a', scene: 'square' },
        },
    };
}

function templatePacks(): { name: string; pack: ScenePack }[] {
    return packTemplates().map(template => ({ name: `template ${template.id}`, pack: template.build() }));
}

const PACKS = [...keeperPacks(), ...catalogPacks(), ...templatePacks(), fixturePack(), forkPack(), mapPack()];

const roster = [
    { id: 'r-hero', species: 'Pikachu', dexNo: 25, partySlot: 0, recruitedAt: '2026-01-01', shiny: true },
    { id: 'r-partner', species: 'Eevee', dexNo: 133, partySlot: 1, recruitedAt: '2026-01-02' },
] as PmdRosterEntry[];

/** The save's display reads: the profile and the roster. Every other method is a write, and throws. */
const SAVE_READS = new Set(['getProfile', 'getRoster', 'then', 'ngOnDestroy']);

/** A stand-in whose methods outside `reads` throw by name, and are recorded first. */
function throwingStandIn(name: string, base: Record<string, unknown>, reads: ReadonlySet<string>, writes: string[]): object {
    return new Proxy(base, {
        get(target, prop) {
            if (typeof prop !== 'string' || reads.has(prop)) return target[prop as string];
            return () => {
                writes.push(`${name}.${prop}`);
                throw new Error(`a player's story wrote ${name}.${prop}`);
            };
        },
    });
}

type Answering = 'first' | 'last';

/** English as the game resolves it: a key en.json lacks (a species name with no row) comes back as itself. */
function translate(key: string, params?: Record<string, unknown>): string {
    try {
        return enInstant(key, params);
    } catch {
        return key;
    }
}

function setup(opts: { company?: boolean; pictures?: { images: MemoryRowBackend; bindings: MemoryRowBackend } } = {}) {
    const profile = {
        id: 'main',
        teamName: 'Team Spec',
        heroRosterId: 'r-hero',
        partnerRosterId: 'r-partner',
        storyFlags: { met: true },
        story: { v: 2, beats: { 'spine.act1.bidoof': true }, choices: { 'spine.nib-nickname': 'keep' }, witnessed: {} },
    } as unknown as PmdProfile;
    const writes: string[] = [];
    const save = throwingStandIn(
        'save',
        { getProfile: async () => structuredClone(profile), getRoster: async () => roster.map(entry => ({ ...entry })) },
        SAVE_READS,
        writes,
    );
    const ledger = throwingStandIn('unlockLedger', {}, new Set(['then', 'ngOnDestroy']), writes);
    const box = { answering: 'first' as Answering, said: [] as StoryLine[][], retired: 0 };
    const storySay = {
        createSession: () => ({
            say: async (lines: StoryLine[]): Promise<StoryTextResult> => {
                box.said.push(lines);
                const picks: StoryTextResult = {};
                for (const line of lines) {
                    if (!line.choice) continue;
                    const options = line.choice.options;
                    picks[line.choice.id] = (box.answering === 'first' ? options[0] : options.at(-1))!.key;
                }
                return picks;
            },
            currentSpeaker: () => null,
            retire: () => void (box.retired += 1),
        }),
    };
    const staged: string[] = [];
    /** What each picture stage drew: its texture and size, or `missing` (the empty frame and the slot's words). */
    const pictures: string[] = [];
    // A scene whose texture manager already holds every picture's texture: the load itself is the browser's.
    const scene = { textures: { exists: () => true } } as unknown as Phaser.Scene;
    // The real switching stage over recording ones: a painted stage, or a
    // map stage once the sitting has travelled there.
    const recordingStage = (input: PackStageInput) => {
        const recording = (): StandingStage => ({
            stage: {
                setScene: async (_act, scene) => {
                    staged.push(`scene:${scene.id}`);
                    const ref = scene.stage;
                    if ('image' in ref) {
                        const slot = input.pack.images.find(candidate => candidate.id === ref.image) ?? null;
                        const picture = slot ? await input.picture(slot) : null;
                        pictures.push(picture ? `${picture.key} ${picture.width}x${picture.height}` : 'missing');
                        return { missingPicture: picture ? null : slot };
                    }
                    return { missingPicture: null };
                },
                direct: async block => void staged.push(block.do),
                strike: async () => void staged.push('strike'),
            },
            isActive: () => true,
        });
        const stage = new SwitchingPackStage({
            sceneNow: () => input.currentScene(),
            painted: async () => recording(),
            map: async entryId => ((await input.maps?.goTo(entryId)) ? recording() : null),
        });
        return { stage, prepare: async () => undefined, isActive: () => stage.isActive() };
    };
    // The map stages: town's park and put back, proved byte for byte in
    // `town/services/story-stage/map-stage-save.spec.ts`. Here, what the
    // player asks of them and in what order.
    const travel: string[] = [];
    const mapStages: PackMapStages = {
        open: async () => {
            if (opts.company) return { ok: false, reason: 'company' };
            travel.push('open');
            return {
                ok: true,
                visit: {
                    goTo: async entryId => (travel.push(`go ${entryId}`), true),
                    left: () => false,
                    close: async () => void travel.push('close'),
                },
            };
        },
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: PACK_MAP_STAGES, useValue: mapStages },
            { provide: SaveService, useValue: save },
            { provide: UnlockLedgerStore, useValue: ledger },
            { provide: TranslationService, useValue: { instant: translate } },
            { provide: StorySayService, useValue: storySay },
            { provide: SceneService, useValue: { getCurrentScene: () => scene } },
            { provide: PLAYER_STORY_IMAGE_BACKEND, useValue: opts.pictures?.images ?? null },
            { provide: PLAYER_STORY_BINDING_BACKEND, useValue: opts.pictures?.bindings ?? null },
            { provide: CrashReportService, useValue: { captureMessage: vi.fn() } },
            { provide: PACK_STAGE_FACTORY, useValue: recordingStage },
        ],
    });
    return { service: TestBed.inject(ScenePackPlayerService), writes, box, staged, travel, pictures };
}

describe('pack-player.no-save-writes: a player\'s story never writes the real save', () => {
    it(`plays every pack the game makes from its own scenes (${PACKS.length}), both ways, with no write`, async () => {
        const { service, writes, box, staged, travel } = setup();
        expect(PACKS.length).toBeGreaterThan(400);
        const seen = { lines: 0, choices: 0, directions: 0 };
        for (const answering of ['first', 'last'] as const) {
            box.answering = answering;
            for (const { name, pack } of PACKS) {
                box.said.length = 0;
                staged.length = 0;
                const outcome = await service.play(pack);
                expect(outcome.ok, `${name} (${answering}) did not play`).toBe(true);
                if (!outcome.ok) continue;
                expect(['finished', 'end'], `${name} (${answering}) ended as ${outcome.result.reason}`).toContain(outcome.result.reason);
                expect(staged.at(-1), `${name}: the stage came down`).toBe('strike');
                expect(staged.filter(entry => entry.startsWith('scene:')).length, `${name}: a scene was staged`).toBeGreaterThan(0);
                seen.directions += staged.filter(entry => !entry.startsWith('scene:') && entry !== 'strike').length;
                for (const line of box.said.flat()) {
                    seen.lines += 1;
                    if (line.choice) seen.choices += 1;
                    expect(line.text, `${name}: an empty line`).not.toBe('');
                    expect(line.text, `${name}: an unfilled placeholder in "${line.text}"`).not.toMatch(/\{\{(player|partner|team)\}\}/);
                }
            }
        }
        expect(writes).toEqual([]);
        expect(box.retired).toBe(PACKS.length * 2);
        // Only the map pack held the map stages, once a sitting, and gave them back.
        expect(travel.filter(step => step === 'open')).toHaveLength(2);
        expect(travel.filter(step => step === 'close')).toHaveLength(2);
        // Not a vacuous sweep: the packs said, asked and staged a great deal.
        expect(seen.lines).toBeGreaterThan(5000);
        expect(seen.choices).toBeGreaterThan(200);
        expect(seen.directions).toBeGreaterThan(1000);
    });

    it('fills the reader\'s names, tags the player\'s own words with their language, and says a missing picture\'s words', async () => {
        const { service, box, staged } = setup();
        box.answering = 'first';
        const outcome = await service.play(forkPack().pack);
        expect(outcome.ok && outcome.result.reason).toBe('end');
        const lines = box.said.flat();
        expect(lines.map(line => line.text)).toEqual([
            'Have Pikachu and Eevee met Nib?',
            'A picture belongs here, but it is not on this device. Its words:',
            'A drawing of Team Spec at the well',
            'Again, Pikachu!',
            'Which way?',
            'Left it is.',
            'The left road.',
        ]);
        expect(lines[2]!.lang).toBe('en');
        expect(lines[1]!.lang).toBeUndefined();
        expect(lines[3]!.speaker).toMatchObject({ name: 'Nib', who: 'nib', dexNo: 399, species: 'Bidoof' });
        expect(lines[4]!.speaker).toMatchObject({ name: 'Eevee', who: 'partner' });
        expect(lines[4]!.choice?.options.map(option => [option.key, option.label, option.lang])).toEqual([['left', 'Left', 'en'], ['right', 'Right', 'en']]);
        expect(lines[5]!.speaker).toMatchObject({ name: 'Pikachu', who: 'hero', variant: { shiny: true } });
        expect(staged).toEqual(['scene:start', 'scene:left', 'scene:end', 'strike']);
    });

    it('draws a slot\'s own picture, else this device\'s picture bound to it, else the placeholder (PS-11)', async () => {
        const backends = { images: new MemoryRowBackend(), bindings: new MemoryRowBackend() };
        const { service, box, pictures, writes } = setup({ pictures: backends });
        const store = TestBed.inject(PlayerImageStore);
        const placeholder = 'A picture belongs here, but it is not on this device. Its words:';
        const pack = forkPack().pack;
        box.answering = 'last';

        // An importer's device: the maker's picture is not here, so the frame and the words.
        await service.play(pack);
        expect(pictures).toEqual(['missing']);
        expect(box.said.flat().map(line => line.text)).toContain(placeholder);

        // The importer binds a picture of their own, of another size: the stage draws it at its own size.
        const mine = await store.put(pngBytes(400, 300, 1));
        if (!mine.ok) throw new Error(mine.reason);
        await store.bind(PACK_ID, 'pic', mine.hash);
        pictures.length = 0;
        box.said.length = 0;
        await service.play(pack);
        expect(pictures).toEqual([`player-story-picture-${mine.hash} 400x300`]);
        expect(box.said.flat().map(line => line.text)).not.toContain(placeholder);

        // The maker's own picture, when this device holds it, comes first.
        const own = await store.put(pngBytes(320, 180, 2));
        if (!own.ok) throw new Error(own.reason);
        const made = { ...pack, images: [{ ...pack.images[0]!, hash: own.hash }] };
        pictures.length = 0;
        await service.play(made);
        expect(pictures).toEqual([`player-story-picture-${own.hash} 320x180`]);
        expect(writes).toEqual([]);
    });

    it('holds the map stages around a sitting that stands on a map, and travels only when the map changes', async () => {
        const { service, writes, travel } = setup();
        const outcome = await service.play(mapPack().pack);
        expect(outcome.ok && outcome.result.reason).toBe('finished');
        expect(travel).toEqual(['open', 'go town:square', 'go town:guild-grounds', 'close']);
        expect(writes).toEqual([]);
    });

    it('refuses a map-stage story in company: it plays alone (doc 90 §9)', async () => {
        const { service, box, travel } = setup({ company: true });
        await expect(service.play(mapPack().pack)).resolves.toEqual({ ok: false, reason: 'solo' });
        expect(box.said).toEqual([]);
        expect(travel).toEqual([]);
        // A painted story still plays in company.
        expect((await service.play(forkPack().pack)).ok).toBe(true);
    });

    it('holds this folder to the rule: only the player service touches the save, and only to read for display', () => {
        const root = join(process.cwd(), 'src/app/features/player-stories');
        const base = existsSync(root) ? root : join(process.cwd(), 'apps/pmd-online/src/app/features/player-stories');
        const files: string[] = [];
        const walk = (dir: string): void => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                const path = join(dir, entry.name);
                if (entry.isDirectory()) walk(path);
                else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') && !entry.name.endsWith('.testing.ts')) files.push(path);
            }
        };
        walk(base);
        expect(files.length).toBeGreaterThan(5);
        // Importing or injecting one, not naming it in a comment.
        const SAVE_SIDE = /inject\((SaveService|StoryStateService|ProgressService|UnlockLedgerStore|StoryDirectorService|DatabaseService)\b|from '[^']*\/(save|story-state|progress|story-director|database)\.service'|from '[^']*\/unlock-ledger\.store'/;
        const READS = new Set(['peekCast', 'storyParams', 'speciesName', 'getProfile']);
        for (const file of files) {
            const source = readFileSync(file, 'utf-8');
            const name = relative(base, file);
            if (name === join('services', 'player-story-shelf.ts')) {
                // The template shelf's spoiler gate (doc 90 section 5): what the save remembers, through the ledger's own read.
                const calls = [...source.matchAll(/this\.ledger\.(\w+)\(/g)].map(match => match[1]!);
                expect(calls.length).toBeGreaterThan(0);
                for (const call of calls) expect(call, `${name} calls the ledger's ${call}`).toBe('memory');
            }
            if (name === join('services', 'scene-pack-player.service.ts')) {
                const calls = [...source.matchAll(/this\.(?:save|storyState)\.(\w+)\(/g)].map(match => match[1]!);
                expect(calls.length).toBeGreaterThan(0);
                for (const call of calls) expect(READS.has(call), `${name} calls ${call}, which is not a display read`).toBe(true);
                expect(source).not.toMatch(/inject\((ProgressService|UnlockLedgerStore|StoryDirectorService|DatabaseService)\)/);
            } else {
                expect(source, `${name} names a save-side service`).not.toMatch(SAVE_SIDE);
            }
        }
    });
});
