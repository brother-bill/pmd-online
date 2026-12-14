import { SCENE_PACK_DIRECTIONS, SPECIES_CATALOG } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock, ScenePackCondition, ScenePackSpeaker } from '@singularity/pmd-contracts';
import { BATTLE_SFX_KEYS } from '../../../shared/config/battle-sfx-keys';
import { KNOWN_PORTRAIT_EMOTIONS, PORTRAIT_FALLBACK_EMOTION } from '../../../shared/config/emotes/emote-registry';
import { MUSIC_USES, tracksFor, type MusicUse } from '../../../shared/config/music-catalog';
import { STORY_BACKDROPS } from '../../story/scenes/story-backdrops';
import { PAINTED_ANCHORS } from './painted-anchors';
import { SCENE_PACK_ANIMATIONS } from './pack-registries';
import { choiceIds, flagIds, forEachBlock } from './pack-editing';

/**
 * What the scene editor's pickers offer (doc 90 §4.3), as plain lists: the
 * component turns each into a picker and the words come from its outline
 * words. Pure, so a spec reads every list without a browser.
 */

/** The leads and the narrator a line may give its words to, before the cast. */
export const LEAD_SPEAKERS = ['narrator', 'hero', 'partner'] as const;

/** Who may say a line in `pack`: the narrator, the two leads, then each cast member. */
export function speakerChoices(pack: ScenePack): string[] {
    return [...LEAD_SPEAKERS, ...pack.cast.map(member => `cast:${member.id}`)];
}

/** A speaker as the picker names it (`cast:nib`), or null for a voice, which the editor does not pick. */
export function speakerChoiceOf(who: ScenePackSpeaker): string | null {
    return typeof who === 'string' ? who : null;
}

/** The bodies a direction may move: the two leads and each cast member. */
export function bodyChoices(pack: ScenePack): string[] {
    return ['hero', 'partner', ...pack.cast.map(member => member.id)];
}

/** The bodies `{ enter }` may bring on: the cast only (the leads are placed by the stage). */
export function castChoices(pack: ScenePack): string[] {
    return pack.cast.map(member => member.id);
}

/** Every scene in the pack, by act, as a `goto` and a `{ seen }` name it. */
export interface SceneChoice {
    readonly act: number;
    readonly scene: number;
    readonly actId: string;
    readonly sceneId: string;
}

export function sceneChoices(pack: ScenePack): SceneChoice[] {
    return pack.acts.flatMap((act, a) => act.scenes.map((scene, s) => ({ act: a, scene: s, actId: act.id, sceneId: scene.id })));
}

/** The places a painted stage publishes (`center`, `left`, `keeper`, the eight edges). */
export const ANCHOR_CHOICES: readonly string[] = Object.keys(PAINTED_ANCHORS);

/** The eight facings `{ face }` may turn a body to, before the bodies it may face. */
export const FACING_CHOICES: readonly string[] = SCENE_PACK_DIRECTIONS;

/** The glyphs `{ emote }` offers: the four a Keeper scene pops. */
export const GLYPH_CHOICES: readonly string[] = ['!', '?', '…', '♪'];

/** The portrait emotions a line may ask for, the plain face first. */
export const EMOTION_CHOICES: readonly string[] = [PORTRAIT_FALLBACK_EMOTION, ...KNOWN_PORTRAIT_EMOTIONS.filter(name => name !== PORTRAIT_FALLBACK_EMOTION)];

/** The animations `{ anim }` may name. */
export const ANIM_CHOICES: readonly string[] = SCENE_PACK_ANIMATIONS;

/** The sounds `{ sfx }` may play. */
export const SOUND_CHOICES: readonly string[] = BATTLE_SFX_KEYS;

/** Our paintings a scene may be played on, by name. */
export const BACKDROP_CHOICES: readonly string[] = Object.keys(STORY_BACKDROPS).sort();

/** One music row: a track and the use it is listed under. */
export interface TrackChoice {
    readonly id: string;
    readonly use: MusicUse;
}

/**
 * The music picker's rows (doc 90 §4.3): the catalog grouped by use, each
 * track once, under the first use that lists it; retired tracks are never
 * offered (`tracksFor` leaves them out).
 */
export function trackChoices(): TrackChoice[] {
    const seen = new Set<string>();
    const rows: TrackChoice[] = [];
    for (const use of MUSIC_USES) {
        for (const track of tracksFor(use)) {
            if (seen.has(track.id)) continue;
            seen.add(track.id);
            rows.push({ id: track.id, use });
        }
    }
    return rows;
}

/** The species a player may cast: every catalog entry a story can stand on stage (no battle-only forme). */
const CASTABLE_SPECIES: readonly string[] = SPECIES_CATALOG.filter(entry => !entry.battleOnly).map(entry => entry.name);

/**
 * The Pokémon picker's rows for `query` (doc 90 §4.3): a text list, matched
 * on any part of the name, case and accents aside; every species with no
 * query. Names only, so no image is fetched for a row passed over.
 */
export function speciesChoices(query: string): readonly string[] {
    const needle = fold(query.trim());
    if (!needle) return CASTABLE_SPECIES;
    const starts: string[] = [];
    const contains: string[] = [];
    for (const name of CASTABLE_SPECIES) {
        const folded = fold(name);
        if (folded.startsWith(needle)) starts.push(name);
        else if (folded.includes(needle)) contains.push(name);
    }
    return [...starts, ...contains];
}

function fold(text: string): string {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The kinds of condition the branch entry writes; `all` and `not` arrive with a template and are kept as they are. */
export const CONDITION_KINDS = ['seen', 'flag', 'choice'] as const;
export type ConditionKind = (typeof CONDITION_KINDS)[number];

/** Which of the editor's kinds a condition is, or null for one it only shows. */
export function conditionKind(condition: ScenePackCondition): ConditionKind | null {
    if ('seen' in condition) return 'seen';
    if ('flag' in condition) return 'flag';
    if ('choice' in condition) return 'choice';
    return null;
}

/** Every choice in the pack with its option ids, so a branch can ask what was picked. */
export interface ChoiceChoice {
    readonly id: string;
    readonly options: readonly string[];
}

export function choiceChoices(pack: ScenePack): ChoiceChoice[] {
    const rows: ChoiceChoice[] = [];
    forEachBlock(pack, block => {
        if (block.kind === 'choice') rows.push({ id: block.id, options: block.options.map(option => option.id) });
    });
    return rows;
}

/**
 * A fresh condition of `kind`, aimed at something the pack has: the scene
 * it is in, the first flag raised, the first choice's first option. With
 * nothing to aim at it names a new id, which Check reports until it lands.
 */
export function newCondition(kind: ConditionKind, pack: ScenePack, sceneId: string): ScenePackCondition {
    switch (kind) {
        case 'seen':
            return { seen: sceneId };
        case 'flag':
            return { flag: [...flagIds(pack)][0] ?? 'flag-1' };
        case 'choice': {
            const first = choiceChoices(pack)[0];
            return { choice: first?.id ?? [...choiceIds(pack)][0] ?? 'choice-1', is: first?.options[0] ?? 'option-1' };
        }
    }
}

/** The direction a block is, or null for any other kind. */
export function directionOf(block: ScenePackBlock | null): Extract<ScenePackBlock, { kind: 'direction' }> | null {
    return block?.kind === 'direction' ? block : null;
}
