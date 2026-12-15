import { SCENE_PACK_LIMITS, checkScenePack } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock } from '@singularity/pmd-contracts';
import { EditHistory } from './edit-history';
import { checkDraft, contractFinding } from './editor-check';
import { blockRowId, outlineRows, placeOfPath, rowLabel, rowReading, rowsHolding, trackName, type OutlineWords } from './editor-outline';
import {
    ADDABLE_BLOCK_KINDS,
    EDITABLE_DIRECTION_KINDS,
    addAct,
    addCast,
    addImageSlot,
    addScene,
    blockAt,
    castIdFor,
    imageSlotUses,
    insertBlock,
    moveBlock,
    moveScene,
    newBlock,
    newDirection,
    newScenePack,
    removeAct,
    removeBlock,
    removeCast,
    removeImageSlot,
    removeScene,
    replaceBlock,
    startingAt,
    updateCast,
    updateImageSlot,
    updateScene,
    type BlockListRef,
} from './pack-editing';
import { gameScenePackRegistries } from './pack-registries';

const ID = '00000000-0000-4000-8000-000000000001';
const SCENE: BlockListRef = { act: 0, scene: 0, nest: [] };
const ENGLISH = { story: { playerStories: { editor: { new: { pack: 'A', act: 'B', scene: 'C', option: 'D' } } } } };

function line(text: string): ScenePackBlock {
    return { kind: 'line', who: 'narrator', say: { text, lang: 'en' } };
}

/** Words that show what was asked for, so a reading is checked without a language pack. */
const WORDS: OutlineWords = {
    t: (key, params) => `${key.replace('story.playerStories.editor.', '')}${params ? JSON.stringify(params) : ''}`,
    text: text => ('key' in text ? `#${text.key}` : text.text),
    speaker: who => (typeof who === 'string' ? who : 'voice'),
    body: id => id,
    named: (family, name) => `${family}:${name}`,
};

describe('pack-editing (doc 90 §4, PS-8)', () => {
    it('makes a new pack the contract accepts: one act, one blank scene, our keys for its titles', () => {
        const pack = newScenePack(ID, 'en');
        expect(checkScenePack(pack).ok).toBe(true);
        expect(pack.acts).toHaveLength(1);
        expect(pack.acts[0]!.scenes[0]!.stage).toEqual({ blank: true });
        expect(pack.title).toEqual({ key: 'story.playerStories.editor.new.pack' });
    });

    it('adds every addable kind with ids unique in the pack; only an empty line or prompt fails the contract', () => {
        let pack = newScenePack(ID, 'en');
        for (const kind of ADDABLE_BLOCK_KINDS) pack = insertBlock(pack, SCENE, 99, newBlock(kind, pack, SCENE));
        pack = insertBlock(pack, SCENE, 99, newBlock('choice', pack, SCENE));
        const blocks = pack.acts[0]!.scenes[0]!.blocks;
        expect(blocks.map(block => block.kind)).toEqual([...ADDABLE_BLOCK_KINDS, 'choice']);
        expect(blocks.filter(block => block.kind === 'choice').map(block => (block as { id: string }).id)).toEqual(['choice-1', 'choice-2']);
        const check = checkScenePack(pack);
        expect(check.ok).toBe(false);
        // The new line and the two prompts wait for words; nothing else is wrong.
        expect(!check.ok && check.issues.map(issue => contractFinding(issue).code)).toEqual(['contract.empty', 'contract.empty', 'contract.empty']);
    });

    it('writes every editable direction in a shape the contract accepts', () => {
        let pack = addCast(newScenePack(ID, 'en'), 'Pikachu')!.pack;
        for (const kind of EDITABLE_DIRECTION_KINDS) pack = insertBlock(pack, SCENE, 99, newDirection(kind, pack));
        expect(checkScenePack(pack)).toMatchObject({ ok: true });
    });

    it('inserts, replaces, moves and removes inside a choice option, leaving the rest alone', () => {
        let pack = newScenePack(ID, 'en');
        pack = insertBlock(pack, SCENE, 0, newBlock('choice', pack, SCENE));
        const reply: BlockListRef = { ...SCENE, nest: [{ block: 0, arm: 1 }] };
        pack = insertBlock(pack, reply, 0, line('one'));
        pack = insertBlock(pack, reply, 1, line('two'));
        expect(blockAt(pack, { list: reply, index: 1 })).toEqual(line('two'));
        const moved = moveBlock(pack, { list: reply, index: 1 }, -1)!;
        expect(moved.ref).toEqual({ list: reply, index: 0 });
        expect(blockAt(moved.pack, moved.ref)).toEqual(line('two'));
        expect(moveBlock(moved.pack, moved.ref, -1)).toBeNull();
        pack = replaceBlock(moved.pack, { list: reply, index: 1 }, line('three'));
        pack = removeBlock(pack, { list: reply, index: 0 });
        const choice = pack.acts[0]!.scenes[0]!.blocks[0] as Extract<ScenePackBlock, { kind: 'choice' }>;
        expect(choice.options[1]!.replies).toEqual([line('three')]);
        expect(choice.options[0]!.replies).toEqual([]);
    });

    it('adds, moves and removes scenes and acts; the start follows a removed scene', () => {
        let pack = newScenePack(ID, 'en');
        pack = addScene(pack, 0)!.pack;
        expect(pack.acts[0]!.scenes.map(scene => scene.id)).toEqual(['scene-1', 'scene-2']);
        pack = moveScene(pack, 0, 1, -1)!.pack;
        expect(pack.acts[0]!.scenes.map(scene => scene.id)).toEqual(['scene-2', 'scene-1']);
        pack = removeScene(pack, 0, 1)!;
        expect(pack.start).toEqual({ act: 'act-1', scene: 'scene-2' });
        expect(removeScene(pack, 0, 0)).toBeNull();
        const added = addAct(pack)!;
        expect(added.pack.acts[1]!.id).toBe('act-2');
        expect(added.pack.acts[1]!.scenes[0]!.id).toBe('scene-1');
        expect(removeAct(newScenePack(ID, 'en'), 0)).toBeNull();
        expect(checkScenePack(added.pack).ok).toBe(true);
    });

    it('names cast from the species, never a reserved id, and drops fields a patch clears', () => {
        let pack = newScenePack(ID, 'en');
        pack = addCast(pack, 'Mr. Mime')!.pack;
        expect(pack.cast[0]!.id).toBe('mr-mime');
        expect(castIdFor('Mr. Mime', pack)).toBe('mr-mime-1');
        expect(castIdFor('Partner', pack)).toBe('partner-1');
        pack = updateCast(pack, 'mr-mime', { shiny: true, name: { text: 'Mimi', lang: 'en' } });
        pack = updateCast(pack, 'mr-mime', { shiny: undefined });
        expect(pack.cast[0]).toEqual({ id: 'mr-mime', species: 'Mr. Mime', present: true, name: { text: 'Mimi', lang: 'en' } });
        expect(removeCast(pack, 'mr-mime').cast).toEqual([]);
        pack = updateScene(pack, 0, 0, { light: 'night', music: null });
        expect(pack.acts[0]!.scenes[0]).toMatchObject({ light: 'night', music: null });
        pack = updateScene(pack, 0, 0, { light: undefined });
        expect('light' in pack.acts[0]!.scenes[0]!).toBe(false);
    });

    it('plays from a scene by moving only the start', () => {
        const pack = addScene(newScenePack(ID, 'en'), 0)!.pack;
        expect(startingAt(pack, 0, 1)).toEqual({ ...pack, start: { act: 'act-1', scene: 'scene-2' } });
    });
});

describe('editor-outline', () => {
    function sample(): ScenePack {
        let pack = newScenePack(ID, 'en');
        pack = insertBlock(pack, SCENE, 0, line('Hello'));
        pack = insertBlock(pack, SCENE, 1, newBlock('choice', pack, SCENE));
        pack = insertBlock(pack, { ...SCENE, nest: [{ block: 1, arm: 0 }] }, 0, line('Left'));
        return pack;
    }

    it('lists acts, scenes, blocks, arms and Add rows in reading order', () => {
        const rows = outlineRows(sample(), new Set());
        expect(rows.map(row => `${row.kind}:${row.id}`)).toEqual([
            'pack:pack',
            'act:a0',
            'scene:a0s0',
            'block:a0s0b0',
            'block:a0s0b1',
            'arm:a0s0b1p0',
            'block:a0s0b1p0b0',
            'add:a0s0b1p0+',
            'arm:a0s0b1p1',
            'add:a0s0b1p1+',
            'add:a0s0+',
        ]);
    });

    it('leaves out what a folded row holds', () => {
        expect(outlineRows(sample(), new Set(['a0s0b1'])).map(row => row.id)).toEqual(['pack', 'a0', 'a0s0', 'a0s0b0', 'a0s0b1', 'a0s0+']);
        expect(outlineRows(sample(), new Set(['a0'])).map(row => row.id)).toEqual(['pack', 'a0']);
    });

    it('reads a block like the story, and names its place among its siblings', () => {
        const pack = sample();
        const rows = outlineRows(pack, new Set());
        expect(rowReading(pack, rows[3]!, WORDS)).toBe('row.line{"who":"narrator","text":"Hello"}');
        expect(rowLabel(pack, rows[3]!, WORDS)).toBe('row.position{"n":"1","total":"2","reading":"row.line{\\"who\\":\\"narrator\\",\\"text\\":\\"Hello\\"}"}');
        expect(rowReading(pack, rows[4]!, WORDS)).toContain('row.choice');
        expect(rowReading(pack, rows[5]!, WORDS)).toBe('row.option{"label":"#story.playerStories.editor.new.option"}');
    });

    it('takes a finding path back to its row, and the rows to open for it', () => {
        const place = placeOfPath('pack.acts[0].scenes[0].blocks[1].options[0].replies[0].say.text');
        expect(place).toMatchObject({ tab: 'script', act: 0, scene: 0, rowId: 'a0s0b1p0b0' });
        expect(rowsHolding(place)).toEqual(['a0', 'a0s0', 'a0s0b1']);
        expect(placeOfPath('cast[2].species')).toEqual({ tab: 'cast', member: 2 });
        expect(placeOfPath('title.text')).toEqual({ tab: 'pack', rowId: 'pack' });
        expect(placeOfPath('acts[1].scenes[0].title')).toMatchObject({ rowId: 'a1s0' });
        expect(blockRowId({ list: { act: 0, scene: 0, nest: [{ block: 2, arm: 'otherwise' }] }, index: 3 })).toBe('a0s0b2ob3');
    });

    it('names a track by its slug', () => {
        expect(trackName('sky/treasure-town')).toBe('treasure town');
    });
});

describe('editor-check', () => {
    it('puts each empty field of a draft at its row, before the validator runs', () => {
        let pack = newScenePack(ID, 'en');
        pack = insertBlock(pack, SCENE, 0, newBlock('line', pack, SCENE));
        const check = checkDraft(pack, gameScenePackRegistries({ english: ENGLISH }));
        expect(check.storable).toBe(false);
        expect(check.findings).toEqual([expect.objectContaining({ code: 'contract.empty', place: expect.objectContaining({ rowId: 'a0s0b0' }) })]);
    });

    it("hands a shape the contract accepts to the game's validator", () => {
        let pack = newScenePack(ID, 'en');
        pack = insertBlock(pack, SCENE, 0, { kind: 'line', who: 'cast:nobody', say: { text: 'Hi', lang: 'en' } });
        const check = checkDraft(pack, gameScenePackRegistries({ english: ENGLISH }));
        expect(check.storable).toBe(true);
        expect(check.findings.map(finding => [finding.code, finding.subject])).toEqual([['unknownCast', 'nobody']]);
    });
});

describe('EditHistory', () => {
    it('undoes and redoes, folds a group into one step, and drops redo on a new edit', () => {
        const history = new EditHistory<number>(3);
        history.record(0, 'title');
        history.record(1, 'title');
        history.record(2, null);
        expect(history.undo(3)).toBe(2);
        expect(history.undo(2)).toBe(0);
        expect(history.canUndo).toBe(false);
        expect(history.redo(0)).toBe(2);
        history.record(2);
        expect(history.canRedo).toBe(false);
    });

    it('keeps at most its limit of steps', () => {
        const history = new EditHistory<number>(2);
        for (let n = 0; n < 5; n++) history.record(n);
        expect(history.undo(5)).toBe(4);
        expect(history.undo(4)).toBe(3);
        expect(history.undo(3)).toBeNull();
    });
});

describe('pack-editing: picture slots (PS-11)', () => {
    const picture = { hash: 'a'.repeat(64), width: 640, height: 360 };

    it('adds a slot naming the stored picture, its words empty until written, and Check sends the player to it', () => {
        const pack = newScenePack('3f2b8c1e-9a4d-4e6b-8c2f-1d7a5e9b0c34', 'en');
        const added = addImageSlot(pack, picture, { text: '', lang: 'en' })!;
        expect(added.id).toBe('picture-1');
        expect(added.pack.images).toEqual([{ id: 'picture-1', ...picture, alt: { text: '', lang: 'en' } }]);
        expect(addImageSlot(added.pack, picture, { text: 'x' })!.id).toBe('picture-2');
        // The contract requires a picture's words: an empty slot is a finding on the Pictures tab.
        const check = checkScenePack(added.pack);
        expect(check.ok).toBe(false);
        expect(placeOfPath('images[0].alt.text')).toEqual({ tab: 'pictures', slot: 0 });
        expect(placeOfPath('pack.images[3]')).toEqual({ tab: 'pictures', slot: 3 });
        expect(rowsHolding({ tab: 'pictures', slot: 0 })).toEqual([]);
        const named = updateImageSlot(added.pack, 'picture-1', { alt: { text: 'The well', lang: 'en' } });
        expect(checkScenePack(named).ok).toBe(true);
    });

    it('holds a pack to the contract\'s limit of slots', () => {
        let pack = newScenePack('3f2b8c1e-9a4d-4e6b-8c2f-1d7a5e9b0c34', 'en');
        for (let i = 0; i < SCENE_PACK_LIMITS.images; i++) pack = addImageSlot(pack, picture, { text: `P${i}` })!.pack;
        expect(addImageSlot(pack, picture, { text: 'one more' })).toBeNull();
    });

    it('swaps a slot\'s picture keeping its id, counts its uses, and removes it leaving the uses for Check', () => {
        let pack = addImageSlot(newScenePack('3f2b8c1e-9a4d-4e6b-8c2f-1d7a5e9b0c34', 'en'), picture, { text: 'Camp' })!.pack;
        pack = updateScene(pack, 0, 0, { stage: { image: 'picture-1' } });
        pack = insertBlock(pack, { act: 0, scene: 0, nest: [] }, 0, { kind: 'direction', do: 'black', on: true, painting: { image: 'picture-1' } });
        expect(imageSlotUses(pack, 'picture-1')).toBe(2);
        expect(imageSlotUses(pack, 'picture-2')).toBe(0);

        const swapped = updateImageSlot(pack, 'picture-1', { hash: 'b'.repeat(64), width: 320, height: 180 });
        expect(swapped.images[0]).toEqual({ id: 'picture-1', hash: 'b'.repeat(64), width: 320, height: 180, alt: { text: 'Camp' } });
        expect(imageSlotUses(swapped, 'picture-1')).toBe(2);

        const removed = removeImageSlot(swapped, 'picture-1');
        expect(removed.images).toEqual([]);
        expect(removed.acts[0]!.scenes[0]!.stage).toEqual({ image: 'picture-1' });
        const findings = checkDraft(removed, gameScenePackRegistries({ english: {} })).findings;
        expect(findings.filter(finding => finding.code === 'unknownImage').map(finding => finding.path)).toEqual([
            'acts[0].scenes[0].stage.image',
            'acts[0].scenes[0].blocks[0].painting.image',
        ]);
    });
});
