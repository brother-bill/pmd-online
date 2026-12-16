import { SCENE_PACK_DIRECTIONS, checkScenePack, readScenePack, scenePackHash } from '@singularity/pmd-contracts';
import type {
    ScenePack,
    ScenePackBlock,
    ScenePackCondition,
    ScenePackDirection,
    ScenePackRead,
    ScenePackRefusal,
    ScenePackScene,
    ScenePackSpeaker,
    ScenePackText,
} from '@singularity/pmd-contracts';

/**
 * The game-side scene-pack validator (doc 90 §7 steps 5 to 7; ticket PS-4).
 *
 * The contract's reader (`readScenePack`, pmd-contracts) decides a pack's
 * SHAPE: strict objects, limits, safe text, a version it knows. This file
 * decides what the pack MEANS, against the game's own registries, which the
 * contract cannot see:
 *
 * - **Registries**: every species is in the species catalog, every track in
 *   the music catalog and not retired, every painting, prop, sound, ring
 *   look, animation, emotion and map stage one the game has, and every key
 *   one of our lines in en.json (after the key-moves map, doc 90 §13.4).
 * - **References**: every `goto` and the start land on a scene of that act,
 *   every `cast:<id>`, body, anchor, picture slot, premise, choice, option,
 *   flag, silhouette and seen scene resolves, and ids are unique where they
 *   name something.
 * - **The party rule** (§9): nothing a client decides alone (a `local`
 *   choice, or a branch on one) may hold a `goto`, an `end`, a `set` or
 *   another choice, so a party can never split across scenes.
 * - **Text**: no inline text holds a `data:` or script URL, or markup that
 *   would be a document (an SVG data URL in a line is the case §7 names).
 *   The contract has already refused control characters, bidirectional
 *   overrides and stray placeholders.
 *
 * Pure: the registries come in as `ScenePackRegistries`
 * (`pack-registries.ts` builds the game's), so a spec can hand in its own.
 * Never throws. A pack is played only when this returns no finding; it is
 * never half-imported (§7).
 *
 * Each finding carries its path (the contract's convention:
 * `acts[0].scenes[2].blocks[5].say.key`, under `pack.` in a file), a `code`
 * the editor and the importer render as a keyed sentence, and the offending
 * name as `subject`. `message` is English for specs and logs only.
 */

/** What can be wrong with a pack the contract accepted, one code per kind. */
export const SCENE_PACK_FINDING_CODES = [
    // registries (doc 90 §7 step 5)
    'unknownSpecies',
    'unknownTrack',
    'retiredTrack',
    'unknownBackdrop',
    'unknownProp',
    'unknownSound',
    'unknownAnimation',
    'unknownRingLook',
    'unknownEmotion',
    'unknownMap',
    'unknownKey',
    'keyRenamed',
    'keySplit',
    'keyMerged',
    'keyRemoved',
    // references (step 6)
    'duplicateId',
    'unknownAct',
    'unknownScene',
    'unknownCast',
    'unknownBody',
    'unknownAnchor',
    'unknownImage',
    'unknownPremise',
    'unknownPremiseOption',
    'unknownChoice',
    'unknownOption',
    'unknownFlag',
    'unknownSilhouette',
    'splitsParty',
    // text (step 7)
    'unsafeText',
] as const;
export type ScenePackFindingCode = (typeof SCENE_PACK_FINDING_CODES)[number];

/** One thing wrong with a pack, where it is, and what it named. */
export interface ScenePackFinding {
    /** Where, as the contract writes a path (`acts[0].scenes[1].blocks[3].who`). */
    readonly path: string;
    readonly code: ScenePackFindingCode;
    /** The name that did not resolve (a species, a key, an id), for the keyed sentence. */
    readonly subject: string;
    /** English, for specs and logs; a player reads the keyed sentence for `code`. */
    readonly message: string;
}

/**
 * A row of the key-moves map (doc 90 §13.4, `i18n/key-moves.json`, PS-13):
 * one of our keys that was renamed, split, merged or removed.
 */
export interface ScenePackKeyMove {
    readonly from: string;
    readonly to: readonly string[];
    readonly kind: 'rename' | 'split' | 'merge' | 'remove';
    readonly date: string;
    readonly lastText?: { readonly en: string; readonly es?: string; readonly ja?: string };
}

/** What the validator checks names against. The game's are `gameScenePackRegistries()`. */
export interface ScenePackRegistries {
    /** A species as the game spells it (`Ho-Oh`, `Nidoran♀`). */
    isSpecies(name: string): boolean;
    /** A music catalog id: known, known but retired, or not a track. */
    track(id: string): 'ok' | 'retired' | 'unknown';
    readonly backdrops: ReadonlySet<string>;
    readonly props: ReadonlySet<string>;
    readonly sounds: ReadonlySet<string>;
    readonly animations: ReadonlySet<string>;
    readonly ringLooks: ReadonlySet<string>;
    isEmotion(name: string): boolean;
    /** Map preview entries a story can stand a scene on (`MAP_STAGE_ENTRIES`, doc 90 §1.4). */
    readonly maps: ReadonlySet<string>;
    /** The anchors a map stage publishes, by its map preview entry id (`mapStageOf`); empty for one that is none. */
    mapAnchors(map: string): readonly string[];
    /** One of our lines: an en.json key whose value is a string. */
    hasKey(key: string): boolean;
    readonly keyMoves: readonly ScenePackKeyMove[];
}

/**
 * The anchors a painted stage (blank, painting or picture) publishes
 * (doc 90 §1.4): five named points, the eight edges, and `keeper`. A map
 * stage publishes its own (`map-stage-anchors.ts`, PS-6) and these too,
 * laid out around its `spawn` (`map-anchors.ts`).
 */
export const SCENE_PACK_PAINTED_ANCHORS: readonly string[] = ['center', 'left', 'right', 'front', 'back', 'keeper', ...SCENE_PACK_DIRECTIONS];

/** The three ways a pack's meaning can fail, the headline a refusal leads with. */
export type ScenePackGameRefusal = 'unknownName' | 'brokenReference' | 'unsafeText';

/** Which headline a finding belongs under. */
export function findingRefusal(code: ScenePackFindingCode): ScenePackGameRefusal {
    if (code === 'unsafeText') return 'unsafeText';
    return REGISTRY_CODES.has(code) ? 'unknownName' : 'brokenReference';
}

/** The codes of step 5, a name no registry of the game's holds. */
const REGISTRY_CODES: ReadonlySet<ScenePackFindingCode> = new Set(
    SCENE_PACK_FINDING_CODES.slice(0, SCENE_PACK_FINDING_CODES.indexOf('duplicateId')),
);

/** A finding as one line, `path: message`, the contract's issue shape. */
export function describeScenePackFinding(finding: ScenePackFinding): string {
    return `${finding.path}: ${finding.message}`;
}

// ── text ───────────────────────────────────────────────────────────────────

/**
 * A URL that carries a document or runs code: `data:` with a media type (an
 * SVG data URL is a document that can hold script), `javascript:` and
 * `vbscript:`. Read over the text with spaces and invisible format
 * characters taken out and width folded (`NFKC`), so a zero-width
 * space inside `data:`, or full-width letters, does not slip past.
 */
const DOCUMENT_URL_RE = /data:(?:[a-z]+\/[a-z0-9.+-]+|[;,])|javascript:|vbscript:/;
/** The start of markup that would be a document or a fetch if anything ever read the line as HTML. */
const MARKUP_RE = /<\s*\/?\s*(?:svg|script|iframe|object|embed|img|image|style|link|meta|math|foreignobject|use)(?![a-z0-9-])/;

/** What is unsafe about a piece of inline text, or null. */
export function unsafeTextProblem(text: string): string | null {
    // Width folded and the invisible format characters out; spaces kept for
    // the markup test, where they end a tag's name, and taken out for the URL one.
    const folded = text
        .normalize('NFKC')
        .replace(/\p{Cf}/gu, '')
        .toLowerCase();
    if (DOCUMENT_URL_RE.test(folded.replace(/\p{White_Space}/gu, ''))) return 'holds a data: or script URL (a line is words, never a picture or a document)';
    if (MARKUP_RE.test(folded)) return 'holds document markup (an <svg>, <script>, <img> or the like)';
    return null;
}

// ── key moves ──────────────────────────────────────────────────────────────

/** A pack with our renamed keys rewritten (doc 90 §13.4), and where each was. */
export interface KeyMovesApplied {
    readonly pack: ScenePack;
    /** Paths of the keys rewritten, as `path: from → to`. */
    readonly renamed: readonly string[];
}

/**
 * Rewrite every key the key-moves map names as a plain `rename` to its new
 * key, silently, as §13.4 asks of the importer. A split, a merge or a
 * removal is not rewritten: the validator reports it, for the player to
 * choose. Pure: the pack handed in is not touched, and a pack with nothing
 * to rewrite comes back as itself.
 */
export function applyKeyMoves(pack: ScenePack, moves: readonly ScenePackKeyMove[]): KeyMovesApplied {
    const renames = new Map(moves.filter(move => move.kind === 'rename' && move.to.length === 1).map(move => [move.from, move.to[0]!]));
    if (renames.size === 0) return { pack, renamed: [] };
    const renamed: string[] = [];
    const walk = (value: unknown, path: string): unknown => {
        if (Array.isArray(value)) return value.map((item, i) => walk(item, `${path}[${i}]`));
        if (typeof value !== 'object' || value === null) return value;
        const record = value as Record<string, unknown>;
        const keys = Object.keys(record);
        // A Text naming one of our lines is exactly `{ key }` (the schema is strict).
        if (keys.length === 1 && keys[0] === 'key' && typeof record['key'] === 'string') {
            const to = renames.get(record['key']);
            if (to === undefined) return value;
            renamed.push(`${path}.key: ${record['key']} → ${to}`);
            return { key: to };
        }
        const out: Record<string, unknown> = {};
        for (const key of keys) out[key] = walk(record[key], path ? `${path}.${key}` : key);
        return out;
    };
    const rewritten = walk(pack, '') as ScenePack;
    return renamed.length === 0 ? { pack, renamed } : { pack: rewritten, renamed };
}

/** A pack with our removed lines kept as its own words (doc 90 §13.4), and where each was. */
export interface RemovedKeysInlined {
    readonly pack: ScenePack;
    /** Paths of the lines turned into the pack's own text, as `path: key`. */
    readonly inlined: readonly string[];
}

/**
 * Turn every key the key-moves map names as a `remove` with its last words
 * into inline text (doc 90 §13.4, the importer's half): the words in the
 * pack's language when the map kept them, else in English with that
 * language named, so a player's pack never shows a raw key because we
 * tidied our own. A removal with no last words stays a key, for the
 * validator to report (`keyRemoved`). Pure: the pack handed in is not
 * touched. The result is unchecked: last words longer than a title may hold
 * are the contract's to refuse.
 */
export function inlineRemovedKeys(pack: ScenePack, moves: readonly ScenePackKeyMove[]): RemovedKeysInlined {
    const removed = new Map(moves.filter(move => move.kind === 'remove' && move.lastText).map(move => [move.from, move.lastText!]));
    if (removed.size === 0) return { pack, inlined: [] };
    const base = pack.lang.split('-')[0]!.toLowerCase();
    const inlined: string[] = [];
    const walk = (value: unknown, path: string): unknown => {
        if (Array.isArray(value)) return value.map((item, i) => walk(item, `${path}[${i}]`));
        if (typeof value !== 'object' || value === null) return value;
        const record = value as Record<string, unknown>;
        const keys = Object.keys(record);
        if (keys.length === 1 && keys[0] === 'key' && typeof record['key'] === 'string') {
            const last = removed.get(record['key']);
            if (!last) return value;
            inlined.push(`${path}: ${record['key']}`);
            const own = base === 'es' ? last.es : base === 'ja' ? last.ja : base === 'en' ? last.en : undefined;
            return own !== undefined ? { text: own } : { text: last.en, lang: 'en' };
        }
        const out: Record<string, unknown> = {};
        for (const key of keys) out[key] = walk(record[key], path ? `${path}.${key}` : key);
        return out;
    };
    const rewritten = walk(pack, '') as ScenePack;
    return inlined.length === 0 ? { pack, inlined } : { pack: rewritten, inlined };
}

// ── the validator ──────────────────────────────────────────────────────────

export interface ValidateScenePackOptions {
    /** Put every path under this one (`pack` for a pack read from a file). */
    readonly at?: string;
}

interface ChoiceInfo {
    readonly options: ReadonlySet<string>;
    readonly local: boolean;
    readonly path: string;
}

/**
 * Every finding in a pack the contract accepted: ids used twice first, then
 * the rest in pack order (the cast, premises, pictures and title, then each
 * act's scenes and their blocks, then the start). Empty means the pack's
 * every name and reference resolves.
 */
export function validateScenePack(pack: ScenePack, registries: ScenePackRegistries, options: ValidateScenePackOptions = {}): ScenePackFinding[] {
    const findings: ScenePackFinding[] = [];
    const root = options.at ?? '';
    const at = (path: string) => (root ? (path ? `${root}.${path}` : root) : path);
    const find = (path: string, code: ScenePackFindingCode, subject: string, message: string) => {
        findings.push({ path: at(path), code, subject, message });
    };
    const movesByKey = new Map(registries.keyMoves.map(move => [move.from, move]));

    // ── indexes, and duplicates ──
    const unique = <T>(items: readonly T[], idOf: (item: T) => string, pathOf: (i: number) => string, what: string): Map<string, number> => {
        const seen = new Map<string, number>();
        items.forEach((item, i) => {
            const id = idOf(item);
            const first = seen.get(id);
            if (first !== undefined) find(pathOf(i), 'duplicateId', id, `"${id}" names a second ${what} (the first is ${at(pathOf(first))})`);
            else seen.set(id, i);
        });
        return seen;
    };
    const castIds = unique(pack.cast, member => member.id, i => `cast[${i}].id`, 'cast member');
    const imageIds = unique(pack.images, image => image.id, i => `images[${i}].id`, 'picture slot');
    const premiseIds = unique(pack.premises, premise => premise.id, i => `premises[${i}].id`, 'premise');
    const premiseOptions = new Map<string, ReadonlySet<string>>();
    pack.premises.forEach((premise, p) => {
        const ids = unique(premise.options, option => option.id, o => `premises[${p}].options[${o}].id`, 'option of this premise');
        if (!premiseOptions.has(premise.id)) premiseOptions.set(premise.id, new Set(ids.keys()));
    });
    unique(pack.acts, act => act.id, a => `acts[${a}].id`, 'act');
    const scenesOfAct = new Map<string, ReadonlySet<string>>();
    const sceneRows = pack.acts.flatMap((act, a) => act.scenes.map((scene, s) => ({ scene, path: `acts[${a}].scenes[${s}]` })));
    // Scene ids are unique across the pack: `{ seen }` names a scene by its id alone.
    const sceneIds = unique(sceneRows, row => row.scene.id, i => `${sceneRows[i]!.path}.id`, 'scene');
    pack.acts.forEach(act => {
        if (!scenesOfAct.has(act.id)) scenesOfAct.set(act.id, new Set(act.scenes.map(scene => scene.id)));
    });

    const choices = new Map<string, ChoiceInfo>();
    const flags = new Set<string>();
    const silhouettesOf = new Map<ScenePackScene, Set<string>>();
    const index = (blocks: readonly ScenePackBlock[], path: string, scene: ScenePackScene): void => {
        blocks.forEach((block, i) => {
            const here = `${path}[${i}]`;
            if (block.kind === 'branch') {
                index(block.then, `${here}.then`, scene);
                if (block.otherwise) index(block.otherwise, `${here}.otherwise`, scene);
            } else if (block.kind === 'choice') {
                const first = choices.get(block.id);
                if (first) find(`${here}.id`, 'duplicateId', block.id, `"${block.id}" names a second choice (the first is ${at(first.path)})`);
                const ids = unique(block.options, option => option.id, o => `${here}.options[${o}].id`, 'option of this choice');
                if (!first) choices.set(block.id, { options: new Set(ids.keys()), local: block.local === true, path: `${here}.id` });
                block.options.forEach((option, o) => index(option.replies, `${here}.options[${o}].replies`, scene));
            } else if (block.kind === 'direction') {
                if (block.do === 'set') flags.add(block.flag);
                else if (block.do === 'silhouette') silhouettesOf.get(scene)!.add(block.id);
            }
        });
    };
    for (const { scene, path } of sceneRows) {
        silhouettesOf.set(scene, new Set());
        index(scene.blocks, `${path}.blocks`, scene);
    }

    // ── checks ──
    const text = (value: ScenePackText, path: string): void => {
        if ('key' in value) {
            key(value.key, `${path}.key`);
            return;
        }
        const problem = unsafeTextProblem(value.text);
        if (problem) find(`${path}.text`, 'unsafeText', value.text.slice(0, 80), problem);
    };
    const key = (name: string, path: string): void => {
        if (registries.hasKey(name)) return;
        const move = movesByKey.get(name);
        if (!move) {
            find(path, 'unknownKey', name, `"${name}" is not one of the game's lines (no such key in en.json)`);
        } else if (move.kind === 'rename') {
            find(path, 'keyRenamed', name, `"${name}" was renamed to "${move.to.join('", "')}"`);
        } else if (move.kind === 'split') {
            find(path, 'keySplit', name, `"${name}" was split into "${move.to.join('", "')}": pick one, or make the line your own`);
        } else if (move.kind === 'merge') {
            find(path, 'keyMerged', name, `"${name}" was merged into "${move.to.join('", "')}"`);
        } else {
            const last = move.lastText?.en;
            find(path, 'keyRemoved', name, `"${name}" was removed from the story${last ? ` (it last read "${last.slice(0, 80)}")` : ''}: make the line your own`);
        }
    };
    const species = (name: string, path: string): void => {
        if (!registries.isSpecies(name)) find(path, 'unknownSpecies', name, `"${name}" is not a species the game knows`);
    };
    const track = (id: string, path: string): void => {
        const state = registries.track(id);
        if (state === 'unknown') find(path, 'unknownTrack', id, `"${id}" is not a track in the music catalog`);
        else if (state === 'retired') find(path, 'retiredTrack', id, `"${id}" is a retired track the game no longer plays`);
    };
    const backdrop = (name: string, path: string): void => {
        if (!registries.backdrops.has(name)) find(path, 'unknownBackdrop', name, `"${name}" is not one of the game's paintings`);
    };
    const image = (id: string, path: string): void => {
        if (!imageIds.has(id)) find(path, 'unknownImage', id, `"${id}" is not one of this pack's picture slots`);
    };
    /** An anchor of the stage the block plays on: a painted one anywhere, a map's own on that map (`onMap`). */
    const anchor = (name: string, path: string, onMap: string | null = null): void => {
        if (SCENE_PACK_PAINTED_ANCHORS.includes(name)) return;
        if (onMap === null) {
            find(path, 'unknownAnchor', name, `"${name}" is not a point a painted stage has (${SCENE_PACK_PAINTED_ANCHORS.join(', ')})`);
            return;
        }
        // A map nobody can stand on is refused at the scene's stage; its anchors say nothing more.
        if (!registries.maps.has(onMap)) return;
        const own = registries.mapAnchors(onMap);
        if (!own.includes(name)) {
            find(path, 'unknownAnchor', name, `"${name}" is not a point the map "${onMap}" has (${[...own, ...SCENE_PACK_PAINTED_ANCHORS].join(', ')})`);
        }
    };
    const isBody = (id: string) => id === 'hero' || id === 'partner' || castIds.has(id);
    const isFacing = (id: string) => (SCENE_PACK_DIRECTIONS as readonly string[]).includes(id);
    const body = (id: string, path: string): void => {
        if (!isBody(id)) find(path, 'unknownBody', id, `"${id}" is not hero, partner or one of this pack's cast`);
    };
    const bodyOrFacing = (id: string, path: string): void => {
        if (!isBody(id) && !isFacing(id)) {
            find(path, 'unknownBody', id, `"${id}" is neither a body on stage (hero, partner, a cast member) nor a facing`);
        }
    };
    const cast = (id: string, path: string): void => {
        if (!castIds.has(id)) find(path, 'unknownCast', id, `"${id}" is not one of this pack's cast`);
    };
    const speaker = (who: ScenePackSpeaker, path: string): void => {
        if (typeof who === 'object') text(who.voice, `${path}.voice`);
        else if (who.startsWith('cast:')) cast(who.slice('cast:'.length), path);
    };
    const target = (act: string, scene: string, path: string): void => {
        const scenes = scenesOfAct.get(act);
        if (!scenes) find(`${path}.act`, 'unknownAct', act, `"${act}" is not one of this pack's acts`);
        else if (!scenes.has(scene)) find(`${path}.scene`, 'unknownScene', scene, `"${scene}" is not a scene of act "${act}"`);
    };
    /** Check a condition; true when it reads a choice a client makes alone. */
    const condition = (when: ScenePackCondition, path: string): boolean => {
        if ('all' in when) return when.all.map((inner, i) => condition(inner, `${path}.all[${i}]`)).some(Boolean);
        if ('not' in when) return condition(when.not, `${path}.not`);
        if ('flag' in when) {
            if (!flags.has(when.flag)) find(`${path}.flag`, 'unknownFlag', when.flag, `"${when.flag}" is never raised by a { set } in this pack`);
            return false;
        }
        if ('seen' in when) {
            if (!sceneIds.has(when.seen)) find(`${path}.seen`, 'unknownScene', when.seen, `"${when.seen}" is not one of this pack's scenes`);
            return false;
        }
        if ('premise' in when) {
            const options = premiseOptions.get(when.premise);
            if (!options) find(`${path}.premise`, 'unknownPremise', when.premise, `"${when.premise}" is not one of this pack's premises`);
            else if (!options.has(when.is)) find(`${path}.is`, 'unknownPremiseOption', when.is, `"${when.is}" is not an answer of premise "${when.premise}"`);
            return false;
        }
        const choice = choices.get(when.choice);
        if (!choice) {
            find(`${path}.choice`, 'unknownChoice', when.choice, `"${when.choice}" is not one of this pack's choices`);
            return false;
        }
        if (!choice.options.has(when.is)) find(`${path}.is`, 'unknownOption', when.is, `"${when.is}" is not an option of choice "${when.choice}"`);
        return choice.local;
    };
    const splits = (path: string, what: string, local: string): void => {
        find(path, 'splitsParty', what, `a ${what} may not stand where each player decides alone (${at(local)}): it would split a party across the story`);
    };

    const direction = (block: ScenePackDirection, path: string, scene: ScenePackScene, onMap: string | null, local: string | null): void => {
        switch (block.do) {
            case 'enter':
                cast(block.who, `${path}.who`);
                break;
            case 'leave':
            case 'pan':
                body(block.who, `${path}.who`);
                break;
            case 'walk':
                body(block.who, `${path}.who`);
                anchor(block.to.at, `${path}.to.at`, onMap);
                break;
            case 'face':
                body(block.who, `${path}.who`);
                bodyOrFacing(block.to, `${path}.to`);
                break;
            case 'emote': {
                body(block.who, `${path}.who`);
                const problem = unsafeTextProblem(block.glyph);
                if (problem) find(`${path}.glyph`, 'unsafeText', block.glyph, problem);
                break;
            }
            case 'anim':
                body(block.who, `${path}.who`);
                for (const [name, field] of [[block.name, 'name'], [block.fallback, 'fallback']] as const) {
                    if (name !== undefined && !registries.animations.has(name)) {
                        find(`${path}.${field}`, 'unknownAnimation', name, `"${name}" is not an animation a story may play (${[...registries.animations].join(', ')})`);
                    }
                }
                break;
            case 'rings':
                if (!registries.ringLooks.has(block.look)) find(`${path}.look`, 'unknownRingLook', block.look, `"${block.look}" is not a ring look the game draws`);
                if (block.on !== undefined) body(block.on, `${path}.on`);
                break;
            case 'fire':
                if (block.at) anchor(block.at.at, `${path}.at.at`, onMap);
                break;
            case 'chains':
                if (block.who !== 'all') body(block.who, `${path}.who`);
                if (block.from !== undefined) bodyOrFacing(block.from, `${path}.from`);
                break;
            case 'black':
                if (block.painting) {
                    if ('backdrop' in block.painting) backdrop(block.painting.backdrop, `${path}.painting.backdrop`);
                    else image(block.painting.image, `${path}.painting.image`);
                }
                break;
            case 'prompt':
                text(block.say, `${path}.say`);
                text(block.answer, `${path}.answer`);
                break;
            case 'prop':
                if (!registries.props.has(block.prop)) find(`${path}.prop`, 'unknownProp', block.prop, `"${block.prop}" is not one of the game's story props`);
                if (typeof block.at === 'string') body(block.at, `${path}.at`);
                break;
            case 'cameo':
                species(block.species, `${path}.species`);
                break;
            case 'music':
                if (block.track !== null) track(block.track, `${path}.track`);
                break;
            case 'sfx':
                if (!registries.sounds.has(block.sound)) find(`${path}.sound`, 'unknownSound', block.sound, `"${block.sound}" is not a sound the game has`);
                break;
            case 'shade':
                if (!silhouettesOf.get(scene)!.has(block.id)) {
                    find(`${path}.id`, 'unknownSilhouette', block.id, `"${block.id}" is not a silhouette this scene shows`);
                }
                break;
            case 'set':
                if (local) splits(path, 'set', local);
                break;
            case 'pause':
            case 'white':
            case 'shake':
            case 'flash':
            case 'silhouette':
            case 'ascend':
                break;
        }
    };

    const blocks = (list: readonly ScenePackBlock[], path: string, scene: ScenePackScene, onMap: string | null, local: string | null): void => {
        list.forEach((block, i) => {
            const here = `${path}[${i}]`;
            switch (block.kind) {
                case 'line':
                    speaker(block.who, `${here}.who`);
                    text(block.say, `${here}.say`);
                    if (block.emotion !== undefined && !registries.isEmotion(block.emotion)) {
                        find(`${here}.emotion`, 'unknownEmotion', block.emotion, `"${block.emotion}" is not a portrait emotion the game knows`);
                    }
                    break;
                case 'direction':
                    direction(block, here, scene, onMap, local);
                    break;
                case 'branch': {
                    const readsLocal = condition(block.when, `${here}.when`);
                    const inner = local ?? (readsLocal ? `${here}.when` : null);
                    blocks(block.then, `${here}.then`, scene, onMap, inner);
                    if (block.otherwise) blocks(block.otherwise, `${here}.otherwise`, scene, onMap, inner);
                    break;
                }
                case 'choice': {
                    if (local) splits(here, 'choice', local);
                    text(block.prompt, `${here}.prompt`);
                    if (block.asker !== undefined) speaker(block.asker, `${here}.asker`);
                    if (block.skipWhen && condition(block.skipWhen, `${here}.skipWhen`) && !local && !block.local) {
                        // Whether the party is asked at all would differ by client.
                        splits(here, 'choice', `${here}.skipWhen`);
                    }
                    const inner = local ?? (block.local ? here : null);
                    block.options.forEach((option, o) => {
                        text(option.label, `${here}.options[${o}].label`);
                        blocks(option.replies, `${here}.options[${o}].replies`, scene, onMap, inner);
                    });
                    break;
                }
                case 'goto':
                    if (local) splits(here, 'goto', local);
                    target(block.act, block.scene, here);
                    break;
                case 'end':
                    if (local) splits(here, 'end', local);
                    break;
            }
        });
    };

    pack.cast.forEach((member, i) => {
        species(member.species, `cast[${i}].species`);
        if (member.name) text(member.name, `cast[${i}].name`);
        if (member.place) anchor(member.place.at, `cast[${i}].place.at`);
    });
    pack.premises.forEach((premise, p) => {
        text(premise.prompt, `premises[${p}].prompt`);
        premise.options.forEach((option, o) => text(option.label, `premises[${p}].options[${o}].label`));
        if (!premiseOptions.get(premise.id)?.has(premise.default) && premiseIds.get(premise.id) === p) {
            find(`premises[${p}].default`, 'unknownPremiseOption', premise.default, `"${premise.default}" is not one of this premise's answers`);
        }
    });
    pack.images.forEach((slot, i) => text(slot.alt, `images[${i}].alt`));
    text(pack.title, 'title');
    pack.acts.forEach((act, a) => {
        text(act.title, `acts[${a}].title`);
        act.scenes.forEach((scene, s) => {
            const path = `acts[${a}].scenes[${s}]`;
            text(scene.title, `${path}.title`);
            const stage = scene.stage;
            if ('backdrop' in stage) backdrop(stage.backdrop, `${path}.stage.backdrop`);
            else if ('image' in stage) image(stage.image, `${path}.stage.image`);
            else if ('map' in stage && !registries.maps.has(stage.map)) {
                find(`${path}.stage.map`, 'unknownMap', stage.map, `"${stage.map}" is not a map a story can stand a scene on`);
            }
            if (scene.music !== undefined && scene.music !== null) track(scene.music, `${path}.music`);
            blocks(scene.blocks, `${path}.blocks`, scene, 'map' in stage ? stage.map : null, null);
        });
    });
    target(pack.start.act, pack.start.scene, 'start');
    return findings;
}

// ── reading ────────────────────────────────────────────────────────────────

/** A pack read, its meaning checked, its renamed keys rewritten; or every reason it was refused. Never half a pack. */
export type ValidatedScenePackRead =
    | (Extract<ScenePackRead, { ok: true }> & {
          /** The keys `applyKeyMoves` rewrote, as `path: from → to`; `hash` is the rewritten pack's. */
          readonly renamed: readonly string[];
          /** The removed lines `inlineRemovedKeys` kept as the pack's own words (with `keepRemovedLines`), as `path: key`. */
          readonly inlined: readonly string[];
      })
    | {
          readonly ok: false;
          /** The contract's refusal, or the game's headline (the first finding's). */
          readonly reason: ScenePackRefusal | ScenePackGameRefusal;
          /** Every reason, each led by its path. */
          readonly issues: readonly string[];
          /** The game's findings, structured (empty when the contract refused). */
          readonly findings: readonly ScenePackFinding[];
      };

export interface ReadAndValidateOptions {
    /**
     * Keep our removed lines as the pack's own words (`inlineRemovedKeys`,
     * doc 90 §13.4): what a player's import does. A party offer leaves it
     * off, since its hash must stay the one every client was offered.
     */
    readonly keepRemovedLines?: boolean;
}

/**
 * The whole import (doc 90 §7) for a picked file, a pasted text or a party
 * offer: the contract's reader for shape, size, version and hash, then the
 * key-moves map's renames (and, asked, its removals kept as words), then
 * this validator for meaning. Paths in a file are under `pack.`, as the
 * contract writes them.
 */
export async function readAndValidateScenePack(
    text: string,
    registries: ScenePackRegistries,
    options: ReadAndValidateOptions = {},
): Promise<ValidatedScenePackRead> {
    const read = await readScenePack(text);
    if (!read.ok) return { ...read, findings: [] };
    const at = read.source === 'file' ? 'pack' : '';
    const moved = applyKeyMoves(read.pack, registries.keyMoves);
    const kept = options.keepRemovedLines ? inlineRemovedKeys(moved.pack, registries.keyMoves) : { pack: moved.pack, inlined: [] };
    let pack = kept.pack;
    if (kept.inlined.length > 0) {
        // Our last words now stand where a key did: the contract reads them as the player's own.
        const checked = checkScenePack(pack);
        if (!checked.ok) return { ok: false, reason: checked.reason, issues: checked.issues.map(issue => under(at, issue)), findings: [] };
        pack = checked.pack;
    }
    const findings = validateScenePack(pack, registries, at ? { at } : {});
    if (findings.length > 0) {
        const headline = findings.some(finding => finding.code === 'unsafeText') ? 'unsafeText' : findingRefusal(findings[0]!.code);
        return { ok: false, reason: headline, issues: findings.map(describeScenePackFinding), findings };
    }
    const hash = pack !== read.pack ? await scenePackHash(pack) : read.hash;
    return { ...read, pack, hash, renamed: moved.renamed, inlined: kept.inlined };
}

/** A contract issue about a pack put under `at` (`pack` in a file), as the contract's own reader writes one. */
function under(at: string, issue: string): string {
    if (!at) return issue;
    return issue.startsWith('(') ? `${at}${issue.slice(issue.indexOf(')') + 1)}` : `${at}.${issue}`;
}
