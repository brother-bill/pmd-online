import { SCENE_PACK_FORMAT, SCENE_PACK_LIMITS, SCENE_PACK_RESERVED_CAST_IDS, SCENE_PACK_VERSION } from '@singularity/pmd-contracts';
import type {
    ScenePack,
    ScenePackAct,
    ScenePackBlock,
    ScenePackCastMember,
    ScenePackImageSlot,
    ScenePackScene,
    ScenePackText,
} from '@singularity/pmd-contracts';

/**
 * The scene editor's model (doc 90 §4, PS-8): a pack and the edits the
 * editor makes to it, every one pure. An edit takes a pack and returns a new
 * one; nothing is changed in place, so the editor's undo is a list of packs.
 *
 * The editor's draft may break the contract while the player is typing (a
 * line emptied to write it again), because input is never blocked mid-edit
 * (doc 90 §4.4, 3.3.1). Check says what is wrong and where, and the store
 * writes only a pack the contract accepts.
 *
 * Text the game ships here is keys only (doc 90 §4.6): a new pack's, act's
 * and scene's titles are our keys until the player names them, and a new
 * line is empty, waiting for the player's own words.
 */

/** A new pack's title, act title and scene title: our words until the player writes theirs. */
export const NEW_PACK_TITLE_KEY = 'story.playerStories.editor.new.pack';
export const NEW_ACT_TITLE_KEY = 'story.playerStories.editor.new.act';
export const NEW_SCENE_TITLE_KEY = 'story.playerStories.editor.new.scene';
/** A new choice's options until the player labels them. */
export const NEW_OPTION_LABEL_KEY = 'story.playerStories.editor.new.option';

/** One step into a nested list: a branch's `then` or `otherwise`, or a choice's option by index. */
export interface NestStep {
    readonly block: number;
    readonly arm: 'then' | 'otherwise' | number;
}

/** A list of blocks: a scene's own, or one nested inside it. */
export interface BlockListRef {
    readonly act: number;
    readonly scene: number;
    readonly nest: readonly NestStep[];
}

/** One block: its list and its place in it. */
export interface BlockRef {
    readonly list: BlockListRef;
    readonly index: number;
}

/** The block kinds the Add menu offers (doc 90 §4.2): every kind but a direction is one entry; a direction is picked after. */
export const ADDABLE_BLOCK_KINDS = ['line', 'choice', 'branch', 'direction', 'goto', 'end'] as const;
export type AddableBlockKind = (typeof ADDABLE_BLOCK_KINDS)[number];

/**
 * The stage directions the editor writes from scratch. The rest (a cameo, a
 * prop on a painting point, chains, fire, silhouettes and shades, rings, the
 * ascent, a pan and a prompt) arrive with a template or an import, are shown
 * in the outline and can be moved or deleted, and are written by hand in a
 * later ticket, when the preview can place art points (doc 90 §4.3, Anchors).
 */
export const EDITABLE_DIRECTION_KINDS = ['enter', 'leave', 'walk', 'face', 'emote', 'anim', 'pause', 'black', 'white', 'flash', 'shake', 'music', 'sfx', 'set'] as const;
export type EditableDirectionKind = (typeof EDITABLE_DIRECTION_KINDS)[number];

type Direction = Extract<ScenePackBlock, { kind: 'direction' }>;

/** A fresh pack: one act, one scene on the blank stage, no blocks, no cast. */
export function newScenePack(id: string, lang: string): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id,
        title: { key: NEW_PACK_TITLE_KEY },
        lang,
        cast: [],
        premises: [],
        images: [],
        acts: [newAct('act-1', 'scene-1')],
        start: { act: 'act-1', scene: 'scene-1' },
    };
}

function newAct(id: string, sceneId: string): ScenePackAct {
    return { id, title: { key: NEW_ACT_TITLE_KEY }, scenes: [newScene(sceneId)] };
}

function newScene(id: string): ScenePackScene {
    return { id, title: { key: NEW_SCENE_TITLE_KEY }, stage: { blank: true }, blocks: [] };
}

/** The first of `prefix-1`, `prefix-2` … that `taken` does not hold. */
export function uniqueId(prefix: string, taken: ReadonlySet<string>): string {
    for (let n = 1; ; n++) {
        const id = `${prefix}-${n}`;
        if (!taken.has(id)) return id;
    }
}

/** Every scene id in the pack (they are unique across it: `{ seen }` names a scene alone). */
export function sceneIds(pack: ScenePack): Set<string> {
    return new Set(pack.acts.flatMap(act => act.scenes.map(scene => scene.id)));
}

/** Every choice id in the pack, nested ones included. */
export function choiceIds(pack: ScenePack): Set<string> {
    const ids = new Set<string>();
    forEachBlock(pack, block => {
        if (block.kind === 'choice') ids.add(block.id);
    });
    return ids;
}

/** Every flag a `{ set }` raises. */
export function flagIds(pack: ScenePack): Set<string> {
    const ids = new Set<string>();
    forEachBlock(pack, block => {
        if (block.kind === 'direction' && block.do === 'set') ids.add(block.flag);
    });
    return ids;
}

/** Every block in the pack, nested ones included, in reading order. */
export function forEachBlock(pack: ScenePack, visit: (block: ScenePackBlock) => void): void {
    const walk = (blocks: readonly ScenePackBlock[]): void => {
        for (const block of blocks) {
            visit(block);
            if (block.kind === 'branch') {
                walk(block.then);
                if (block.otherwise) walk(block.otherwise);
            } else if (block.kind === 'choice') {
                for (const option of block.options) walk(option.replies);
            }
        }
    };
    for (const act of pack.acts) for (const scene of act.scenes) walk(scene.blocks);
}

/** A new block of `kind`, with ids unique in `pack`, said by the narrator where it says anything. */
export function newBlock(kind: AddableBlockKind, pack: ScenePack, at: BlockListRef, lang = pack.lang): ScenePackBlock {
    switch (kind) {
        case 'line':
            return { kind: 'line', who: 'narrator', say: emptyText(lang) };
        case 'choice':
            return {
                kind: 'choice',
                id: uniqueId('choice', choiceIds(pack)),
                prompt: emptyText(lang),
                options: [
                    { id: 'option-1', label: { key: NEW_OPTION_LABEL_KEY }, replies: [] },
                    { id: 'option-2', label: { key: NEW_OPTION_LABEL_KEY }, replies: [] },
                ],
            };
        case 'branch': {
            // A condition that always resolves: this scene has been seen,
            // which it has once it plays. The entry changes it.
            const scene = pack.acts[at.act]?.scenes[at.scene];
            return { kind: 'branch', when: { seen: scene?.id ?? 'scene-1' }, then: [], otherwise: [] };
        }
        case 'direction':
            return newDirection('pause', pack);
        case 'goto': {
            const act = pack.acts[at.act] ?? pack.acts[0]!;
            const scene = act.scenes[at.scene] ?? act.scenes[0]!;
            return { kind: 'goto', act: act.id, scene: scene.id };
        }
        case 'end':
            return { kind: 'end' };
    }
}

/** A direction of `kind` with every field it needs, aimed at the narrator's stage (the hero, the center). */
export function newDirection(kind: EditableDirectionKind, pack: ScenePack): Direction {
    const firstCast = pack.cast[0]?.id;
    switch (kind) {
        case 'enter':
            return { kind: 'direction', do: 'enter', who: firstCast ?? 'cast-1' };
        case 'leave':
            return { kind: 'direction', do: 'leave', who: firstCast ?? 'partner' };
        case 'walk':
            return { kind: 'direction', do: 'walk', who: firstCast ?? 'partner', to: { at: 'center' } };
        case 'face':
            return { kind: 'direction', do: 'face', who: firstCast ?? 'partner', to: 'down' };
        case 'emote':
            return { kind: 'direction', do: 'emote', who: firstCast ?? 'partner', glyph: '!' };
        case 'anim':
            return { kind: 'direction', do: 'anim', who: firstCast ?? 'partner', name: 'Nod' };
        case 'pause':
            return { kind: 'direction', do: 'pause', ms: 1000 };
        case 'black':
            return { kind: 'direction', do: 'black', on: true };
        case 'white':
            return { kind: 'direction', do: 'white', on: true };
        case 'flash':
            return { kind: 'direction', do: 'flash', times: 1 };
        case 'shake':
            return { kind: 'direction', do: 'shake', strength: 'light' };
        case 'music':
            return { kind: 'direction', do: 'music', track: null };
        case 'sfx':
            return { kind: 'direction', do: 'sfx', sound: 'EVT_Battle_Flash' };
        case 'set':
            return { kind: 'direction', do: 'set', flag: uniqueId('flag', flagIds(pack)) };
    }
}

/** Whether the editor writes this direction from scratch (others are moved and deleted only). */
export function isEditableDirection(block: Direction): block is Extract<Direction, { do: EditableDirectionKind }> {
    return (EDITABLE_DIRECTION_KINDS as readonly string[]).includes(block.do);
}

/** The player's own words, empty: Check asks for them until they are written. */
export function emptyText(lang: string): ScenePackText {
    return { text: '', lang };
}

/** Text the player typed, in their pack's language; a key is left as it is until they type. */
export function typedText(text: string, lang: string): ScenePackText {
    return { text, lang };
}

// ── reading and writing a block list ──────────────────────────────────────

/** The block list `ref` names, or null when it no longer exists. */
export function blockList(pack: ScenePack, ref: BlockListRef): readonly ScenePackBlock[] | null {
    let list: readonly ScenePackBlock[] | undefined = pack.acts[ref.act]?.scenes[ref.scene]?.blocks;
    for (const step of ref.nest) {
        const holder: ScenePackBlock | undefined = list?.[step.block];
        list = holder ? armOf(holder, step.arm) : undefined;
        if (!list) return null;
    }
    return list ?? null;
}

/** The block `ref` names, or null. */
export function blockAt(pack: ScenePack, ref: BlockRef): ScenePackBlock | null {
    return blockList(pack, ref.list)?.[ref.index] ?? null;
}

function armOf(block: ScenePackBlock, arm: NestStep['arm']): readonly ScenePackBlock[] | undefined {
    if (block.kind === 'branch') {
        if (arm === 'then') return block.then;
        if (arm === 'otherwise') return block.otherwise ?? [];
        return undefined;
    }
    if (block.kind === 'choice' && typeof arm === 'number') return block.options[arm]?.replies;
    return undefined;
}

function withArm(block: ScenePackBlock, arm: NestStep['arm'], blocks: ScenePackBlock[]): ScenePackBlock {
    if (block.kind === 'branch') {
        if (arm === 'then') return { ...block, then: blocks };
        if (arm === 'otherwise') return { ...block, otherwise: blocks };
    }
    if (block.kind === 'choice' && typeof arm === 'number') {
        return { ...block, options: block.options.map((option, i) => (i === arm ? { ...option, replies: blocks } : option)) };
    }
    return block;
}

/** `pack` with the block list at `ref` replaced by `edit(list)`; unchanged when the list does not exist. */
export function withBlockList(pack: ScenePack, ref: BlockListRef, edit: (blocks: ScenePackBlock[]) => ScenePackBlock[]): ScenePack {
    if (!blockList(pack, ref)) return pack;
    const rewrite = (blocks: readonly ScenePackBlock[], depth: number): ScenePackBlock[] => {
        if (depth === ref.nest.length) return edit([...blocks]);
        const step = ref.nest[depth]!;
        return blocks.map((block, i) => (i === step.block ? withArm(block, step.arm, rewrite(armOf(block, step.arm) ?? [], depth + 1)) : block));
    };
    return withScene(pack, ref.act, ref.scene, scene => ({ ...scene, blocks: rewrite(scene.blocks, 0) }));
}

export function insertBlock(pack: ScenePack, list: BlockListRef, index: number, block: ScenePackBlock): ScenePack {
    return withBlockList(pack, list, blocks => {
        blocks.splice(Math.max(0, Math.min(index, blocks.length)), 0, block);
        return blocks;
    });
}

export function replaceBlock(pack: ScenePack, ref: BlockRef, block: ScenePackBlock): ScenePack {
    return withBlockList(pack, ref.list, blocks => blocks.map((existing, i) => (i === ref.index ? block : existing)));
}

export function removeBlock(pack: ScenePack, ref: BlockRef): ScenePack {
    return withBlockList(pack, ref.list, blocks => blocks.filter((_, i) => i !== ref.index));
}

/** Move a block one place up (-1) or down (+1) in its list; the ref it lands at, or null at an end. */
export function moveBlock(pack: ScenePack, ref: BlockRef, delta: 1 | -1): { pack: ScenePack; ref: BlockRef } | null {
    const list = blockList(pack, ref.list);
    const to = ref.index + delta;
    if (!list || to < 0 || to >= list.length) return null;
    return {
        pack: withBlockList(pack, ref.list, blocks => {
            const [moved] = blocks.splice(ref.index, 1);
            blocks.splice(to, 0, moved!);
            return blocks;
        }),
        ref: { list: ref.list, index: to },
    };
}

// ── acts and scenes ───────────────────────────────────────────────────────

function withScene(pack: ScenePack, act: number, scene: number, edit: (scene: ScenePackScene) => ScenePackScene): ScenePack {
    return {
        ...pack,
        acts: pack.acts.map((a, i) => (i === act ? { ...a, scenes: a.scenes.map((s, j) => (j === scene ? edit(s) : s)) } : a)),
    };
}

/** Change a scene's own fields (title, stage, light, music, arrival). */
export function updateScene(pack: ScenePack, act: number, scene: number, patch: Partial<Omit<ScenePackScene, 'id' | 'blocks'>>): ScenePack {
    return withScene(pack, act, scene, s => dropUndefined({ ...s, ...patch }));
}

export function updateAct(pack: ScenePack, act: number, patch: Partial<Pick<ScenePackAct, 'title'>>): ScenePack {
    return { ...pack, acts: pack.acts.map((a, i) => (i === act ? { ...a, ...patch } : a)) };
}

/** Add a scene to an act after `after` (at the end when absent); null when the act is full. */
export function addScene(pack: ScenePack, act: number, after?: number): { pack: ScenePack; scene: number } | null {
    const target = pack.acts[act];
    if (!target || target.scenes.length >= SCENE_PACK_LIMITS.scenesPerAct) return null;
    const at = after === undefined ? target.scenes.length : after + 1;
    const scene = newScene(uniqueId('scene', sceneIds(pack)));
    const scenes = [...target.scenes];
    scenes.splice(at, 0, scene);
    return { pack: { ...pack, acts: pack.acts.map((a, i) => (i === act ? { ...a, scenes } : a)) }, scene: at };
}

/**
 * Remove a scene; null when it is its act's last. A start that named it
 * moves to the pack's first scene left, so the pack still begins somewhere.
 */
export function removeScene(pack: ScenePack, act: number, scene: number): ScenePack | null {
    const target = pack.acts[act];
    if (!target || target.scenes.length <= 1) return null;
    const removed = target.scenes[scene];
    const next = { ...pack, acts: pack.acts.map((a, i) => (i === act ? { ...a, scenes: a.scenes.filter((_, j) => j !== scene) } : a)) };
    return removed && pack.start.scene === removed.id ? { ...next, start: firstScene(next) } : next;
}

export function moveScene(pack: ScenePack, act: number, scene: number, delta: 1 | -1): { pack: ScenePack; scene: number } | null {
    const target = pack.acts[act];
    const to = scene + delta;
    if (!target || to < 0 || to >= target.scenes.length) return null;
    const scenes = [...target.scenes];
    const [moved] = scenes.splice(scene, 1);
    scenes.splice(to, 0, moved!);
    return { pack: { ...pack, acts: pack.acts.map((a, i) => (i === act ? { ...a, scenes } : a)) }, scene: to };
}

/** Add an act at the end with one new scene; null when the pack holds its most. */
export function addAct(pack: ScenePack): { pack: ScenePack; act: number } | null {
    if (pack.acts.length >= SCENE_PACK_LIMITS.acts) return null;
    const actIds = new Set(pack.acts.map(act => act.id));
    const act = newAct(uniqueId('act', actIds), uniqueId('scene', sceneIds(pack)));
    return { pack: { ...pack, acts: [...pack.acts, act] }, act: pack.acts.length };
}

/** Remove an act; null when it is the last. The start moves as `removeScene`'s does. */
export function removeAct(pack: ScenePack, act: number): ScenePack | null {
    if (pack.acts.length <= 1 || !pack.acts[act]) return null;
    const removed = pack.acts[act]!;
    const next = { ...pack, acts: pack.acts.filter((_, i) => i !== act) };
    return pack.start.act === removed.id ? { ...next, start: firstScene(next) } : next;
}

function firstScene(pack: ScenePack): ScenePack['start'] {
    const act = pack.acts[0]!;
    return { act: act.id, scene: act.scenes[0]!.id };
}

/** Make a scene the one the pack begins with. */
export function setStart(pack: ScenePack, act: number, scene: number): ScenePack {
    const a = pack.acts[act];
    const s = a?.scenes[scene];
    return a && s ? { ...pack, start: { act: a.id, scene: s.id } } : pack;
}

// ── cast ──────────────────────────────────────────────────────────────────

/** A cast id from a species name: lower case letters and digits, never a reserved word, unique. */
export function castIdFor(species: string, pack: ScenePack): string {
    const base = species.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cast';
    const taken = new Set([...pack.cast.map(member => member.id), ...SCENE_PACK_RESERVED_CAST_IDS]);
    if (!taken.has(base) && /^[a-z0-9]/.test(base)) return base.slice(0, SCENE_PACK_LIMITS.idChars);
    return uniqueId(base.slice(0, SCENE_PACK_LIMITS.idChars - 4), taken);
}

/** Add a cast member of `species`; null when the cast is full. */
export function addCast(pack: ScenePack, species: string): { pack: ScenePack; id: string } | null {
    if (pack.cast.length >= SCENE_PACK_LIMITS.cast) return null;
    const id = castIdFor(species, pack);
    const member: ScenePackCastMember = { id, species, present: true };
    return { pack: { ...pack, cast: [...pack.cast, member] }, id };
}

export function updateCast(pack: ScenePack, id: string, patch: Partial<Omit<ScenePackCastMember, 'id'>>): ScenePack {
    return { ...pack, cast: pack.cast.map(member => (member.id === id ? dropUndefined({ ...member, ...patch }) : member)) };
}

/** Remove a cast member. Lines and directions naming it stay, and Check names each one. */
export function removeCast(pack: ScenePack, id: string): ScenePack {
    return { ...pack, cast: pack.cast.filter(member => member.id !== id) };
}

// ── picture slots (PS-11) ─────────────────────────────────────────────────

/** A picture as the store keeps it: what a slot names. */
export interface SlotPicture {
    readonly hash: string;
    readonly width: number;
    readonly height: number;
}

/**
 * Add a slot for a picture just stored, its words `alt` (required by the
 * contract: until the player writes them, Check says so); null when the
 * pack holds `SCENE_PACK_LIMITS.images` already.
 */
export function addImageSlot(pack: ScenePack, picture: SlotPicture, alt: ScenePackText): { pack: ScenePack; id: string } | null {
    if (pack.images.length >= SCENE_PACK_LIMITS.images) return null;
    const id = uniqueId('picture', new Set(pack.images.map(slot => slot.id)));
    const slot: ScenePackImageSlot = { id, hash: picture.hash, alt, width: picture.width, height: picture.height };
    return { pack: { ...pack, images: [...pack.images, slot] }, id };
}

/** A slot's words, or its picture swapped for another (its id, and so every use of it, kept). */
export function updateImageSlot(pack: ScenePack, id: string, patch: Partial<Omit<ScenePackImageSlot, 'id'>>): ScenePack {
    return { ...pack, images: pack.images.map(slot => (slot.id === id ? { ...slot, ...patch } : slot)) };
}

/** Remove a slot. A stage or painting naming it stays, and Check names each one (as `removeCast` does). */
export function removeImageSlot(pack: ScenePack, id: string): ScenePack {
    return { ...pack, images: pack.images.filter(slot => slot.id !== id) };
}

/** How many scene stages and paintings name slot `id`: the Pictures tab's "used in" count. */
export function imageSlotUses(pack: ScenePack, id: string): number {
    let uses = 0;
    for (const act of pack.acts) for (const scene of act.scenes) if ('image' in scene.stage && scene.stage.image === id) uses++;
    forEachBlock(pack, block => {
        if (block.kind === 'direction' && block.do === 'black' && block.painting && 'image' in block.painting && block.painting.image === id) uses++;
    });
    return uses;
}

/** An object without the fields a patch set to undefined, so the strict schema never sees `key: undefined`. */
function dropUndefined<T extends object>(value: T): T {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

// ── the pack seen from a scene ────────────────────────────────────────────

/**
 * The same pack, begun at another scene: what the editor's "Play from this
 * scene" plays (doc 90 §4.1). The pack is otherwise untouched, so its hash
 * is not what is stored, and nothing saves it.
 */
export function startingAt(pack: ScenePack, act: number, scene: number): ScenePack {
    return setStart(pack, act, scene);
}

/**
 * A new pack's id: the contract wants a UUID (`z.uuid()`), and `mintId()`
 * falls back to a non-UUID where `randomUUID` is withheld (a page served
 * over plain http on a LAN). `getRandomValues` is there in every context, so
 * the fallback here is a version 4 UUID built from it.
 */
export function mintPackId(): string {
    const crypto = globalThis.crypto;
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
