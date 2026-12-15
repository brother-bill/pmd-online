import type { ScenePack, ScenePackBlock, ScenePackCondition, ScenePackSpeaker, ScenePackText } from '@singularity/pmd-contracts';
import type { BlockListRef, BlockRef, NestStep } from './pack-editing';

/**
 * The scene editor's outline (doc 90 §4.1): acts, then scenes, then blocks,
 * as one flat list of rows a cursor list walks, each row reading like the
 * story ("Partner (Happy): Let's go!", "Choice: Which way? (3 answers)").
 * Pure: the words come in through `OutlineWords`, so a spec reads rows in
 * any language it likes.
 */

/** Translating and naming, as the editor does it. */
export interface OutlineWords {
    /** One of our keys, with its params. */
    t(key: string, params?: Record<string, string>): string;
    /** Pack text: our key in the reader's language, or the player's words as written. */
    text(text: ScenePackText): string;
    /** Who a speaker is ("Partner", "Nib", "Narrator"). */
    speaker(who: ScenePackSpeaker): string;
    /** A body a direction moves ("Hero", "Partner", a cast member's name). */
    body(id: string): string;
    /** An anchor, an animation or an emotion in words; a name we have no words for reads as itself. */
    named(family: 'anchor' | 'anim' | 'emotion', name: string): string;
}

export type OutlineRow =
    | { readonly kind: 'pack'; readonly id: typeof PACK_ROW_ID; readonly depth: 0 }
    | { readonly kind: 'act'; readonly id: string; readonly act: number; readonly depth: 0; readonly expanded: boolean }
    | { readonly kind: 'scene'; readonly id: string; readonly act: number; readonly scene: number; readonly depth: 1; readonly expanded: boolean; readonly start: boolean }
    | { readonly kind: 'block'; readonly id: string; readonly ref: BlockRef; readonly block: ScenePackBlock; readonly depth: number; readonly position: number; readonly siblings: number; readonly expanded: boolean | null }
    | { readonly kind: 'arm'; readonly id: string; readonly list: BlockListRef; readonly arm: NestStep['arm']; readonly holder: ScenePackBlock; readonly depth: number }
    | { readonly kind: 'add'; readonly id: string; readonly list: BlockListRef; readonly depth: number };

/** The outline's first row: the story itself (its title). */
export const PACK_ROW_ID = 'pack';

/** The row id of a block list (`a0s1`, `a0s1b3p0` for a choice's first option). */
export function listRowId(list: BlockListRef): string {
    return `a${list.act}s${list.scene}${list.nest.map(step => `b${step.block}${armCode(step.arm)}`).join('')}`;
}

/** The row id of a block. */
export function blockRowId(ref: BlockRef): string {
    return `${listRowId(ref.list)}b${ref.index}`;
}

function armCode(arm: NestStep['arm']): string {
    if (arm === 'then') return 't';
    if (arm === 'otherwise') return 'o';
    return `p${arm}`;
}

/**
 * Every row the outline shows, in reading order. `collapsed` holds the ids
 * of rows folded shut (an act, a scene, a branch or a choice); what they
 * hold is left out until they open.
 */
export function outlineRows(pack: ScenePack, collapsed: ReadonlySet<string>): OutlineRow[] {
    const rows: OutlineRow[] = [{ kind: 'pack', id: PACK_ROW_ID, depth: 0 }];
    const blocks = (list: BlockListRef, items: readonly ScenePackBlock[], depth: number): void => {
        items.forEach((block, index) => {
            const ref: BlockRef = { list, index };
            const id = blockRowId(ref);
            const nests = block.kind === 'branch' || block.kind === 'choice';
            const expanded = nests ? !collapsed.has(id) : null;
            rows.push({ kind: 'block', id, ref, block, depth, position: index + 1, siblings: items.length, expanded });
            if (!expanded) return;
            for (const [arm, inner] of arms(block)) {
                const armList: BlockListRef = { ...list, nest: [...list.nest, { block: index, arm }] };
                rows.push({ kind: 'arm', id: listRowId(armList), list: armList, arm, holder: block, depth: depth + 1 });
                blocks(armList, inner, depth + 2);
                rows.push({ kind: 'add', id: `${listRowId(armList)}+`, list: armList, depth: depth + 2 });
            }
        });
    };
    pack.acts.forEach((act, a) => {
        const actId = `a${a}`;
        const actOpen = !collapsed.has(actId);
        rows.push({ kind: 'act', id: actId, act: a, depth: 0, expanded: actOpen });
        if (!actOpen) return;
        act.scenes.forEach((scene, s) => {
            const list: BlockListRef = { act: a, scene: s, nest: [] };
            const id = listRowId(list);
            const open = !collapsed.has(id);
            const start = pack.start.act === act.id && pack.start.scene === scene.id;
            rows.push({ kind: 'scene', id, act: a, scene: s, depth: 1, expanded: open, start });
            if (!open) return;
            blocks(list, scene.blocks, 2);
            rows.push({ kind: 'add', id: `${id}+`, list, depth: 2 });
        });
    });
    return rows;
}

/** A nesting block's arms: a branch's then and otherwise, a choice's options. */
function arms(block: ScenePackBlock): [NestStep['arm'], readonly ScenePackBlock[]][] {
    if (block.kind === 'branch') return [['then', block.then], ['otherwise', block.otherwise ?? []]];
    if (block.kind === 'choice') return block.options.map((option, i) => [i, option.replies]);
    return [];
}

// ── readings ──────────────────────────────────────────────────────────────

const K = 'story.playerStories.editor';

/** A row's visible words. */
export function rowReading(pack: ScenePack, row: OutlineRow, words: OutlineWords): string {
    switch (row.kind) {
        case 'pack':
            return words.t(`${K}.row.pack`, { title: words.text(pack.title) });
        case 'act':
            return words.t(`${K}.row.act`, { n: String(row.act + 1), title: words.text(pack.acts[row.act]!.title) });
        case 'scene': {
            const scene = pack.acts[row.act]!.scenes[row.scene]!;
            const reading = words.t(`${K}.row.scene`, { n: String(row.scene + 1), title: words.text(scene.title) });
            return row.start ? words.t(`${K}.row.sceneStart`, { scene: reading }) : reading;
        }
        case 'block':
            return blockReading(row.block, words);
        case 'arm':
            if (row.arm === 'then') return words.t(`${K}.row.then`);
            if (row.arm === 'otherwise') return words.t(`${K}.row.otherwise`);
            if (row.holder.kind === 'choice') {
                const option = row.holder.options[row.arm];
                return words.t(`${K}.row.option`, { label: option ? words.text(option.label) : '' });
            }
            return '';
        case 'add':
            return words.t(`${K}.row.add`);
    }
}

/** A row's accessible name: its reading, and where it sits (1.3.1: "Block 3 of 12. Partner (Happy): Let's go!"). */
export function rowLabel(pack: ScenePack, row: OutlineRow, words: OutlineWords): string {
    const reading = rowReading(pack, row, words);
    if (row.kind !== 'block') return reading;
    return words.t(`${K}.row.position`, { n: String(row.position), total: String(row.siblings), reading });
}

/** One block as the outline reads it. */
export function blockReading(block: ScenePackBlock, words: OutlineWords): string {
    switch (block.kind) {
        case 'line': {
            const said = words.text(block.say) || words.t(`${K}.row.empty`);
            const who = words.speaker(block.who);
            const key = block.thought ? 'lineThought' : 'line';
            return block.emotion && block.emotion !== 'Normal'
                ? words.t(`${K}.row.${key}Emotion`, { who, emotion: words.named('emotion', block.emotion), text: said })
                : words.t(`${K}.row.${key}`, { who, text: said });
        }
        case 'choice':
            return words.t(`${K}.row.choice`, { prompt: words.text(block.prompt) || words.t(`${K}.row.empty`), n: String(block.options.length) });
        case 'branch':
            return words.t(`${K}.row.branch`, { when: conditionReading(block.when, words) });
        case 'goto':
            return words.t(`${K}.row.goto`, { scene: block.scene });
        case 'end':
            return words.t(`${K}.row.end`);
        case 'direction':
            return words.t(`${K}.row.direction`, { what: directionReading(block, words) });
    }
}

/** A stage direction in words ("walk Pikachu to the center"). */
export function directionReading(block: Extract<ScenePackBlock, { kind: 'direction' }>, words: OutlineWords): string {
    const d = `${K}.direction`;
    switch (block.do) {
        case 'enter':
        case 'leave':
        case 'pan':
            return words.t(`${d}.${block.do}`, { who: words.body(block.who) });
        case 'walk':
            return words.t(`${d}.walk`, { who: words.body(block.who), to: words.named('anchor', block.to.at) });
        case 'face':
            return words.t(`${d}.face`, { who: words.body(block.who), to: facingWord(block.to, words) });
        case 'emote':
            return words.t(`${d}.emote`, { who: words.body(block.who), glyph: block.glyph });
        case 'anim':
            return words.t(`${d}.anim`, { who: words.body(block.who), name: words.named('anim', block.name) });
        case 'pause':
            return words.t(`${d}.pause`, { seconds: (block.ms / 1000).toFixed(1) });
        case 'black':
        case 'white':
            return words.t(`${d}.${block.do}${block.on ? 'On' : 'Off'}`);
        case 'flash':
            return words.t(`${d}.flash`, { n: String(block.times) });
        case 'shake':
            return words.t(`${d}.shake${block.strength === 'heavy' ? 'Heavy' : 'Light'}`);
        case 'music':
            return block.track === null ? words.t(`${d}.musicOff`) : words.t(`${d}.music`, { track: trackName(block.track) });
        case 'sfx':
            return words.t(`${d}.sfx`, { sound: block.sound });
        case 'set':
            return words.t(`${d}.set`, { flag: block.flag });
        default:
            // Written by a template or an import; the editor moves and deletes it.
            return words.t(`${d}.other`, { kind: words.t(`${d}.kind.${block.do}`) });
    }
}

/** A facing in words, or the body it turns toward. */
function facingWord(to: string, words: OutlineWords): string {
    return FACINGS.has(to) ? words.named('anchor', to) : words.body(to);
}

const FACINGS = new Set(['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left']);

/** A condition in words. */
export function conditionReading(condition: ScenePackCondition, words: OutlineWords): string {
    const c = `${K}.condition`;
    if ('flag' in condition) return words.t(`${c}.flag`, { flag: condition.flag });
    if ('choice' in condition) return words.t(`${c}.choice`, { choice: condition.choice, option: condition.is });
    if ('premise' in condition) return words.t(`${c}.premise`, { premise: condition.premise, option: condition.is });
    if ('seen' in condition) return words.t(`${c}.seen`, { scene: condition.seen });
    if ('not' in condition) return words.t(`${c}.not`, { what: conditionReading(condition.not, words) });
    return condition.all.map(inner => conditionReading(inner, words)).join(words.t(`${c}.and`));
}

/** A music catalog id as its name: the slug after the game, its dashes as spaces (`sky/treasure-town` → `treasure town`). */
export function trackName(id: string): string {
    const slug = id.slice(id.lastIndexOf('/') + 1);
    return slug.replace(/[-_]+/g, ' ');
}

// ── where a finding is ────────────────────────────────────────────────────

/** Where a contract issue or a validator finding points, as the editor can go there. */
export type FindingPlace =
    | { readonly tab: 'script'; readonly act: number; readonly scene: number | null; readonly ref: BlockRef | null; readonly rowId: string }
    | { readonly tab: 'cast'; readonly member: number }
    | { readonly tab: 'pictures'; readonly slot: number }
    | { readonly tab: 'pack'; readonly rowId: typeof PACK_ROW_ID };

const SCENE_RE = /^acts\[(\d+)\](?:\.scenes\[(\d+)\])?/;
const NEST_RE = /^\.(?:(then|otherwise)\[(\d+)\]|options\[(\d+)\]\.replies\[(\d+)\])/;

/**
 * Read a finding's path (`acts[0].scenes[1].blocks[3].options[0].replies[2].say`,
 * the contract's convention, PS-4) back into the row it is about: the
 * deepest block the path names, or its scene, act or cast member.
 */
export function placeOfPath(path: string): FindingPlace {
    const bare = path.startsWith('pack.') ? path.slice('pack.'.length) : path;
    const cast = /^cast\[(\d+)\]/.exec(bare);
    if (cast) return { tab: 'cast', member: Number(cast[1]) };
    const picture = /^images\[(\d+)\]/.exec(bare);
    if (picture) return { tab: 'pictures', slot: Number(picture[1]) };
    const scene = SCENE_RE.exec(bare);
    if (!scene) return { tab: 'pack', rowId: PACK_ROW_ID };
    const act = Number(scene[1]);
    if (scene[2] === undefined) return { tab: 'script', act, scene: null, ref: null, rowId: `a${act}` };
    const sceneIndex = Number(scene[2]);
    let rest = bare.slice(scene[0].length);
    const blocks = /^\.blocks\[(\d+)\]/.exec(rest);
    const base: BlockListRef = { act, scene: sceneIndex, nest: [] };
    if (!blocks) return { tab: 'script', act, scene: sceneIndex, ref: null, rowId: listRowId(base) };
    let ref: BlockRef = { list: base, index: Number(blocks[1]) };
    rest = rest.slice(blocks[0].length);
    for (let inner = NEST_RE.exec(rest); inner; inner = NEST_RE.exec(rest)) {
        const arm: NestStep['arm'] = inner[1] === 'then' ? 'then' : inner[1] === 'otherwise' ? 'otherwise' : Number(inner[3]);
        const index = Number(inner[2] ?? inner[4]);
        ref = { list: { ...base, nest: [...ref.list.nest, { block: ref.index, arm }] }, index };
        rest = rest.slice(inner[0].length);
    }
    return { tab: 'script', act, scene: sceneIndex, ref, rowId: blockRowId(ref) };
}

/** The row ids that must be open for `rowId` to show: its act, its scene and every nesting block above it. */
export function rowsHolding(place: FindingPlace): string[] {
    if (place.tab !== 'script') return [];
    const open = [`a${place.act}`];
    if (place.scene === null) return open;
    const base: BlockListRef = { act: place.act, scene: place.scene, nest: [] };
    open.push(listRowId(base));
    if (!place.ref) return open;
    place.ref.list.nest.forEach((step, depth) => {
        open.push(blockRowId({ list: { ...base, nest: place.ref!.list.nest.slice(0, depth) }, index: step.block }));
    });
    return open;
}
