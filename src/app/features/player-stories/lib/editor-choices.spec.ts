import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCENE_PACK_DIRECTION_KINDS } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock } from '@singularity/pmd-contracts';
import { MUSIC_USES, isRetiredTrack } from '../../../shared/config/music-catalog';
import { ANCHOR_CHOICES, choiceChoices, newCondition, sceneChoices, speakerChoices, speciesChoices, trackChoices } from './editor-choices';
import { CONTRACT_ISSUE_KINDS } from './editor-check';
import { outlineRows, rowLabel, type OutlineWords } from './editor-outline';
import { ADDABLE_BLOCK_KINDS, addCast, addScene, insertBlock, newBlock, newDirection, newScenePack, EDITABLE_DIRECTION_KINDS, type BlockListRef } from './pack-editing';
import { SCENE_PACK_FINDING_CODES } from './validate-pack';

/**
 * The scene editor's pickers and words (doc 90 §4.3, §4.6, PS-8): what each
 * picker offers, and that every key the outline, Check and the editor build
 * from a value has a row in all three packs. Those keys are built from a
 * prefix (`story.playerStories.editor.row.${kind}`), which the app-wide key
 * scan (`i18n-keys.spec.ts`) cannot follow, so this spec walks them.
 */

const ID = '00000000-0000-4000-8000-000000000002';
const SCENE: BlockListRef = { act: 0, scene: 0, nest: [] };
const K = 'story.playerStories.editor';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const PACKS = Object.fromEntries(
    ['en', 'es', 'ja'].map(lang => [lang, JSON.parse(readFileSync(join(nodeProcess?.cwd() ?? '', `public/i18n/${lang}.json`), 'utf8')) as unknown]),
);

function lookup(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), pack);
}

/** Every key asked for, so the spec can hold each to the packs. */
function recordingWords(asked: Set<string>): OutlineWords {
    return {
        t: (key, params) => {
            asked.add(key);
            return `${key}${params ? JSON.stringify(params) : ''}`;
        },
        text: text => ('key' in text ? text.key : text.text),
        speaker: who => (typeof who === 'string' ? who : 'voice'),
        body: id => id,
        named: (family, name) => {
            if (family === 'anchor') asked.add(`${K}.anchor.${name}`);
            return name;
        },
    };
}

/** A pack with one of every block, every direction kind and every condition the outline reads. */
function everything(): ScenePack {
    let pack = addCast(newScenePack(ID, 'en'), 'Pikachu')!.pack;
    pack = addScene(pack, 0)!.pack;
    for (const kind of ADDABLE_BLOCK_KINDS) pack = insertBlock(pack, SCENE, 99, newBlock(kind, pack, SCENE));
    for (const kind of EDITABLE_DIRECTION_KINDS) pack = insertBlock(pack, SCENE, 99, newDirection(kind, pack));
    const more: ScenePackBlock[] = [
        { kind: 'line', who: 'partner', say: { text: 'Hm.', lang: 'en' }, emotion: 'Happy', thought: true },
        { kind: 'line', who: 'hero', say: { text: 'Yes!', lang: 'en' }, emotion: 'Happy' },
        { kind: 'line', who: 'hero', say: { text: 'Hm.', lang: 'en' }, thought: true },
        { kind: 'direction', do: 'black', on: false },
        { kind: 'direction', do: 'white', on: false },
        { kind: 'direction', do: 'shake', strength: 'heavy' },
        { kind: 'direction', do: 'music', track: 'sky/treasure-town' },
        { kind: 'direction', do: 'pan', who: 'hero' },
        { kind: 'direction', do: 'ascend', who: 'hero' },
        { kind: 'branch', when: { all: [{ flag: 'flag-1' }, { not: { premise: 'p', is: 'a' } }, { choice: 'choice-1', is: 'option-1' }] }, then: [] },
    ];
    for (const block of more) pack = insertBlock(pack, SCENE, 99, block);
    return pack;
}

describe('editor-choices (doc 90 §4.3)', () => {
    it('lists the narrator, the leads and then each cast member as speakers', () => {
        const pack = addCast(newScenePack(ID, 'en'), 'Pikachu')!.pack;
        expect(speakerChoices(pack)).toEqual(['narrator', 'hero', 'partner', 'cast:pikachu']);
    });

    it('finds a species by any part of its name, a name that starts with the search first, and no battle-only forme', () => {
        const found = speciesChoices('chu');
        expect(found).toContain('Pikachu');
        expect(found).toContain('Raichu');
        expect(speciesChoices('pika')[0]).toBe('Pikachu');
        expect(speciesChoices('flabebe').map(name => name.normalize('NFD').replace(/\p{M}/gu, ''))).toEqual(['Flabebe']);
        expect(speciesChoices('').some(name => name.endsWith('-Gmax'))).toBe(false);
        expect(speciesChoices('zzzz')).toEqual([]);
    });

    it('offers each music track once, grouped by use, never a retired one', () => {
        const tracks = trackChoices();
        expect(tracks.length).toBeGreaterThan(20);
        expect(new Set(tracks.map(track => track.id)).size).toBe(tracks.length);
        expect(tracks.some(track => isRetiredTrack(track.id))).toBe(false);
        const order = tracks.map(track => MUSIC_USES.indexOf(track.use));
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('aims a new condition at something the pack has', () => {
        let pack = newScenePack(ID, 'en');
        pack = insertBlock(pack, SCENE, 0, newBlock('choice', pack, SCENE));
        expect(newCondition('seen', pack, 'scene-1')).toEqual({ seen: 'scene-1' });
        expect(newCondition('choice', pack, 'scene-1')).toEqual({ choice: 'choice-1', is: 'option-1' });
        expect(choiceChoices(pack)).toEqual([{ id: 'choice-1', options: ['option-1', 'option-2'] }]);
        expect(sceneChoices(pack)).toEqual([{ act: 0, scene: 0, actId: 'act-1', sceneId: 'scene-1' }]);
    });
});

describe('the editor\'s built keys (doc 90 §4.6)', () => {
    it('has a row in en, es and ja for every reading of every row the outline can show', () => {
        const asked = new Set<string>();
        const words = recordingWords(asked);
        const pack = everything();
        for (const row of outlineRows(pack, new Set())) rowLabel(pack, row, words);
        // The directions a template or an import brings, read by kind.
        for (const kind of SCENE_PACK_DIRECTION_KINDS) asked.add(`${K}.direction.kind.${kind}`);
        expect(asked.size).toBeGreaterThan(60);
        for (const lang of ['en', 'es', 'ja']) {
            const missing = [...asked].filter(key => typeof lookup(PACKS[lang], key) !== 'string');
            expect({ lang, missing }).toEqual({ lang, missing: [] });
        }
    });

    it('has a sentence for every Check finding, and a name for every anchor and music use', () => {
        const keys = [
            ...CONTRACT_ISSUE_KINDS.map(kind => `${K}.check.code.contract.${kind}`),
            ...SCENE_PACK_FINDING_CODES.map(code => `${K}.check.code.${code}`),
            ...ANCHOR_CHOICES.map(anchor => `${K}.anchor.${anchor}`),
            ...MUSIC_USES.map(use => `${K}.music.use.${use}`),
            ...['new', 'saved', 'pending', 'saving', 'blocked', 'conflict', 'full', 'unavailable'].map(state => `${K}.save.${state}`),
            ...['blocked', 'conflict', 'full'].map(state => `${K}.leave.${state}`),
            ...['missing', 'unreadable', 'unavailable'].map(state => `${K}.open.${state}`),
            ...['played', 'noScene', 'noCast', 'solo', 'busy'].map(state => `${K}.played.${state}`),
            ...ADDABLE_BLOCK_KINDS.map(kind => `${K}.add.${kind}`),
            ...['seen', 'flag', 'choice'].map(kind => `${K}.branch.${kind}`),
            ...['missing', 'unreadable', 'solo', 'unavailable'].map(state => `story.ledger.stories.result.${state}`),
        ];
        for (const lang of ['en', 'es', 'ja']) {
            const missing = keys.filter(key => typeof lookup(PACKS[lang], key) !== 'string');
            expect({ lang, missing }).toEqual({ lang, missing: [] });
        }
    });
});
