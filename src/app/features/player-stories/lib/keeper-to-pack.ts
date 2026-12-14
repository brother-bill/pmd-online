import { SCENE_PACK_FORMAT, SCENE_PACK_LIMITS, SCENE_PACK_VERSION, speciesByName } from '@singularity/pmd-contracts';
import type {
    ScenePack,
    ScenePackBlock,
    ScenePackCastMember,
    ScenePackCondition,
    ScenePackDirection,
    ScenePackPremise,
    ScenePackScene,
    ScenePackSpeaker,
    ScenePackText,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    isKeeperDirection,
    isKeeperVariant,
    KEEPER_FIRE_OFFSET,
    keeperSceneBeats,
    KEEPER_PROMPT_OPTION,
    type KeeperBeat,
    type KeeperBlock,
    type KeeperChoice,
    type KeeperCondition,
    type KeeperCreditsDirection,
    type KeeperDirection,
    type KeeperHoardDirection,
    type KeeperLine,
    type KeeperSceneSpec,
    type KeeperSkyDirection,
    type KeeperSpeaker,
} from '../../dungeon/scenes/keeper-scene';
import { describeKeeperCondition } from '../../town/lib/story-script/story-script-catalog';

/**
 * The Keeper scene converter (doc 90 §1.6; ticket PS-2): one
 * `KeeperSceneSpec` in, a one-act, one-scene scene pack out, with a report
 * of what a pack has no place for.
 *
 * Every line, choice, reply, variant, cast member and direction becomes a
 * pack block, in play order: `intro`, `choice`, `challenge`, the fight cut
 * (a pause, the forme changes, one flash), `outro`, `outroChoice`,
 * `parting`, `after`. The rest follows §1.6's table:
 *
 * - `mood` is the scene's `arrival`, and `entranceSfx` a `{ sfx }` first.
 * - The Keeper is the cast member `keeper` at the `keeper` anchor, on stage
 *   from the start, named by `keeperName` when it has one.
 * - `wash` is the scene's own `wash`.
 * - A save condition is a PREMISE (§1.5): a question the pack asks before
 *   it starts, defaulting to what a save that remembers nothing hears (the
 *   Keeper's own reading when its memory has no reader). A condition on the
 *   scene's own choice, read after that choice is asked (the outro re-reads
 *   the save once the intro's choice is recorded), is the pack's own
 *   `{ choice }` condition instead.
 * - A story guest member is an ordinary cast member that enters at the
 *   scene's start when its premise ("is it with the team?") says so.
 * - Positions in tiles from the Keeper's tile are steps from `keeper`.
 * - `reward`, `results` and `ambience` are dropped and reported: a pack pays
 *   nothing, has no results screen, and plays no floor's sound bed.
 * - A `{ sky }` direction (Arceus's sky of wells, `sky-of-wells.ts`) is
 *   dropped and reported as `sky`: the pack contract has no drawn sky, and
 *   its lines tell it. The rest of its block converts as ever.
 * - A `{ credits }` roll is reported as `credits` (a pack has no roll of a
 *   save's stills, vows and the name list); the lines said between its
 *   blocks stay, as lines.
 * - A `{ hoard }` (Pecharunt's hanging things, `keeper-hoard.ts`) is
 *   dropped and reported as `hoard`: a pack has no hoard to hang or lift.
 * - A line's `voice` (the Loyal Three's bound and free voices,
 *   `KeeperLine.voice`) is dropped and not reported: a pack line has no
 *   voice, and the line is kept whole, its words saying what the voice did.
 *
 * Pure, and the only code (with PS-3's catalog converter) that reads a
 * Keeper scene for the player's stories, so a change to a Keeper field
 * breaks `keeper-to-pack.spec.ts` and not the editor.
 */

/** A Keeper scene and what the table around it knows about it. */
export interface KeeperSceneSource {
    /** The table's name for it (`ZAPDOS_FIRST`): the scene's id. */
    readonly name: string;
    readonly spec: KeeperSceneSpec;
    /** The Keeper's species, which the spec does not carry (its dungeon's boss). */
    readonly keeperSpecies: string;
    /** The pack's uuid (doc 90 §1.2): the caller mints it, so a conversion is repeatable. */
    readonly packId: string;
    /** The pack's, act's and scene's title; the Keeper's name when absent. */
    readonly title?: ScenePackText;
}

/** The Keeper fields a pack drops (doc 90 §1.6's table), each reported when the spec has it. */
export const KEEPER_DROPPED_FIELDS = ['reward', 'results', 'ambience', 'sky', 'credits', 'hoard'] as const;
export type KeeperDroppedField = (typeof KEEPER_DROPPED_FIELDS)[number];

/** One dropped field, and the i18n keys it held. */
export interface KeeperConversionDrop {
    readonly field: KeeperDroppedField;
    readonly keys: readonly string[];
}

/**
 * The save fact behind one premise: what a caller that has keys for it (the
 * template shelf, PS-9) needs to put the question in our words instead of
 * the converter's English.
 */
export type KeeperPremiseFact =
    | { readonly premise: string; readonly kind: 'flag' | 'beat' | 'cleared' | 'guest'; readonly value: string }
    /** A save choice, and each answer the scene asks about: the premise's option id and the save's value. */
    | { readonly premise: string; readonly kind: 'choice'; readonly choice: string; readonly answers: readonly { readonly option: string; readonly is: string }[] };

/** A choice premise's answer for "none of the answers the scene asks about". */
export const KEEPER_PREMISE_NONE = 'none';

export interface KeeperConversion {
    /** The pack, unchecked: `checkScenePack` and `validateScenePack` read it. */
    readonly pack: ScenePack;
    /** What the pack has no place for, in `KEEPER_DROPPED_FIELDS` order. */
    readonly dropped: readonly KeeperConversionDrop[];
    /** The save fact behind each of the pack's premises, in the pack's order. */
    readonly premiseFacts: readonly KeeperPremiseFact[];
}

/** The Keeper scenes whose table name does not lead with their Keeper's species. */
const KEEPER_SPECIES_OF: Readonly<Record<string, string>> = {
    // The chase's boss is the crew's first, Sableye (`story-runs.config.ts`).
    TEAM_RASCAL_CHASE: 'Sableye',
    CHIME_BELL: 'Chimecho',
    CHIME_LOST_AND_FOUND: 'Chimecho',
};

/**
 * The Keeper's species for a Keeper table's name (`HO_OH_WILD_FIRST` →
 * `Ho-Oh`): the longest leading run of the name's words that is a species,
 * or the table above; null when neither knows it.
 */
export function keeperSpeciesOf(name: string): string | null {
    if (Object.hasOwn(KEEPER_SPECIES_OF, name)) return KEEPER_SPECIES_OF[name]!;
    const words = name.split('_').map(word => word.charAt(0) + word.slice(1).toLowerCase());
    for (let n = words.length; n > 0; n--) {
        const species = words.slice(0, n).join('-');
        if (speciesByName(species)) return species;
    }
    return null;
}

/** The Keeper's cast id in a converted pack, and the anchor its stage publishes. */
export const KEEPER_CAST_ID = 'keeper';
const ACT_ID = 'keeper';
const YES = 'yes';
const NO = 'no';
const NONE = KEEPER_PREMISE_NONE;

/** A name as a pack id: letters, digits, `_` and `-`, starting with a letter or digit, at most `idChars`. */
function asId(raw: string): string {
    const id = raw.replace(/[^A-Za-z0-9_-]/g, '-').replace(/^[-_]+/, '').slice(0, SCENE_PACK_LIMITS.idChars);
    return id || 'x';
}

/** Text the player reads, cut to `max` on a whole character. */
function inline(text: string, max: number): ScenePackText {
    const chars = [...text];
    let out = '';
    for (const char of chars) {
        if (out.length + char.length > max) break;
        out += char;
    }
    return { text: out };
}

/** `zapdos` → `Zapdos`, `sea-side` → `Sea side`: an answer's id as a label. */
function label(id: string): ScenePackText {
    const words = id.replace(/[-_]+/g, ' ').trim();
    return inline(words.charAt(0).toUpperCase() + words.slice(1), SCENE_PACK_LIMITS.nameChars);
}

/** A described condition (`if you …`) without its `if`. */
function clause(condition: KeeperCondition): string {
    return describeKeeperCondition(condition).replace(/^if /, '');
}

type Atom = Exclude<KeeperCondition, { all: readonly KeeperCondition[] } | { not: KeeperCondition }>;

/** The premises a scene's save conditions become, collected as the blocks are converted. */
class Premises {
    /** Yes-or-no premises (a flag, a beat, a clear, a guest), by id. */
    private readonly yesNo = new Map<string, Atom>();
    /** Choice premises: the save choice's id, and every answer the scene asks about, in order. */
    private readonly answers = new Map<string, { choice: string; options: Map<string, string> }>();
    private readonly ids = new Map<string, string>();

    /** A premise id for a save fact, unique in the pack. */
    private idFor(fact: string): string {
        const known = this.ids.get(fact);
        if (known) return known;
        const taken = new Set(this.ids.values());
        const base = asId(fact);
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base.slice(0, SCENE_PACK_LIMITS.idChars - String(n).length - 1)}-${n}`;
        this.ids.set(fact, id);
        return id;
    }

    /** `{ premise, is }` for one save fact. */
    condition(atom: Atom): ScenePackCondition {
        if ('choice' in atom) {
            const premise = this.idFor(`choice-${atom.choice}`);
            const row = this.answers.get(premise) ?? { choice: atom.choice, options: new Map<string, string>() };
            this.answers.set(premise, row);
            const option = asId(atom.is);
            if (!row.options.has(option)) row.options.set(option, atom.is);
            return { premise, is: option };
        }
        const [kind, value] = 'flag' in atom ? ['flag', atom.flag] : 'beat' in atom ? ['beat', atom.beat] : 'cleared' in atom ? ['cleared', atom.cleared] : ['guest', atom.guest];
        const premise = this.idFor(`${kind}-${value}`);
        this.yesNo.set(premise, atom);
        return { premise, is: YES };
    }

    /** The save fact behind every premise, in `list`'s order. */
    facts(): KeeperPremiseFact[] {
        return [...this.ids.values()].map((premise): KeeperPremiseFact => {
            const atom = this.yesNo.get(premise);
            if (!atom) {
                const row = this.answers.get(premise)!;
                return { premise, kind: 'choice', choice: row.choice, answers: [...row.options].map(([option, is]) => ({ option, is })) };
            }
            if ('flag' in atom) return { premise, kind: 'flag', value: atom.flag };
            if ('beat' in atom) return { premise, kind: 'beat', value: atom.beat };
            if ('cleared' in atom) return { premise, kind: 'cleared', value: atom.cleared };
            if ('guest' in atom) return { premise, kind: 'guest', value: atom.guest };
            throw new Error(`premise ${premise}: a choice atom outside the choice rows`);
        });
    }

    /** Every premise, in the order the scene first asked about it. */
    list(): ScenePackPremise[] {
        const order = [...this.ids.values()];
        const max = SCENE_PACK_LIMITS.lineChars;
        return order.map(id => {
            const atom = this.yesNo.get(id);
            if (atom) {
                return {
                    id,
                    prompt: inline(`In this telling, play it as if ${clause(atom)}?`, max),
                    options: [
                        { id: YES, label: { text: 'Yes' } },
                        { id: NO, label: { text: 'No' } },
                    ],
                    default: NO,
                };
            }
            const row = this.answers.get(id)!;
            const options = [...row.options].map(([option, is]) => ({ id: option, label: label(is), words: clause({ choice: row.choice, is }) }));
            const listed = options.map(option => `${(option.label as { text: string }).text}: ${option.words}.`).join(' ');
            const prompt = `In this telling, which is true? ${listed}`;
            return {
                id,
                prompt: inline(prompt.length <= max ? prompt : `In this telling, what was your answer to "${row.choice}"?`, max),
                options: [...options.map(option => ({ id: option.id, label: option.label })), { id: NONE, label: { text: 'None of these' } }],
                default: NONE,
            };
        });
    }
}

/** What a condition may read as the pack's own, at one point in the scene. */
interface ConditionScope {
    /** The scene's choice, when it has been asked by this point (the outro and after). */
    readonly answered: KeeperChoice | null;
}

class KeeperConverter {
    readonly premises = new Premises();
    private readonly guests: { id: string; flag: string }[] = [];

    constructor(private readonly spec: KeeperSceneSpec) {}

    speaker(who: KeeperSpeaker): ScenePackSpeaker {
        return who === 'keeper' ? `cast:${KEEPER_CAST_ID}` : who;
    }

    cast(keeperSpecies: string): ScenePackCastMember[] {
        const keeper: ScenePackCastMember = {
            id: KEEPER_CAST_ID,
            species: keeperSpecies,
            ...(this.spec.keeperName ? { name: inline(this.spec.keeperName, SCENE_PACK_LIMITS.nameChars) } : {}),
            place: { at: KEEPER_CAST_ID },
            present: true,
        };
        const others = (this.spec.cast ?? []).map((member): ScenePackCastMember => {
            if (member.guest) this.guests.push({ id: member.id, flag: member.guest });
            return {
                id: member.id,
                species: member.species,
                ...(member.name ? { name: inline(member.name, SCENE_PACK_LIMITS.nameChars) } : {}),
                place: place(member.offset),
                ...(member.present && !member.guest && !member.offstage ? { present: true as const } : {}),
                ...(member.silhouette ? { silhouette: true as const } : {}),
                ...(member.offstage ? { offstage: true as const } : {}),
            };
        });
        return [keeper, ...others];
    }

    /** The blocks a story guest's entrance needs: on stage from the start while its premise holds. */
    guestEntrances(): ScenePackBlock[] {
        return this.guests.map(guest => ({
            kind: 'branch',
            when: this.premises.condition({ guest: guest.flag }),
            then: [{ kind: 'direction', do: 'enter', who: guest.id }],
        }));
    }

    condition(when: KeeperCondition, scope: ConditionScope): ScenePackCondition {
        if ('all' in when) return { all: when.all.map(part => this.condition(part, scope)) };
        if ('not' in when) return { not: this.condition(when.not, scope) };
        const asked = scope.answered;
        if (!('choice' in when) || !asked || asked.id !== when.choice) return this.premises.condition(when);
        const own: ScenePackCondition = { choice: asId(asked.id), is: asId(when.is) };
        if (!asked.skipWhen) return own;
        // A choice the save already answered is not asked again, and then the
        // save's answer is what is read: (asked and answered so) or (skipped and the premise says so).
        const skipped = this.condition(asked.skipWhen, { answered: null });
        const premise = this.premises.condition(when);
        return { not: { all: [{ not: { all: [{ not: skipped }, own] } }, { not: { all: [skipped, premise] } }] } };
    }

    block(block: KeeperBlock, scope: ConditionScope): ScenePackBlock[] {
        return block.flatMap((entry): ScenePackBlock | ScenePackBlock[] => {
            if (!isKeeperVariant(entry)) return this.beats(entry);
            return {
                kind: 'branch',
                when: this.condition(entry.when, scope),
                then: entry.lines.flatMap(beat => this.beats(beat)),
                ...(entry.otherwise ? { otherwise: entry.otherwise.flatMap(beat => this.beats(beat)) } : {}),
            };
        });
    }

    /**
     * A beat as pack blocks: one, except a `{ sky }`, which a pack has no
     * place for (none: reported as `sky`), and a `{ credits }`, whose roll a
     * pack has no place for either (reported as `credits`): the lines said
     * between its blocks are kept, as lines.
     */
    beats(entry: KeeperBeat): ScenePackBlock[] {
        if (!isKeeperDirection(entry)) return [this.line(entry)];
        if (isSkyDirection(entry)) return [];
        if ('credits' in entry) return entry.credits.between.map(line => this.line(line));
        // A pack has no hoard (reported as `hoard`).
        if ('hoard' in entry) return [];
        return [direction(entry)];
    }

    line(line: KeeperLine): ScenePackBlock {
        return {
            kind: 'line',
            who: this.speaker(line.who),
            say: { key: line.key },
            ...(line.emotion ? { emotion: line.emotion } : {}),
            ...(line.thought ? { thought: true as const } : {}),
            ...(line.offstage ? { offstage: true as const } : {}),
            // No `voice` (KeeperLine.voice): a pack line has none, and the words carry it.
        };
    }

    choice(choice: KeeperChoice, scope: ConditionScope): ScenePackBlock {
        return {
            kind: 'choice',
            id: asId(choice.id),
            prompt: { key: choice.promptKey },
            asker: this.speaker(choice.asker ?? 'keeper'),
            options: choice.options.map(option => ({
                id: asId(option),
                label: { key: `${choice.promptKey}-opt.${option}` },
                replies: (choice.replies[option] ?? []).flatMap(beat => this.beats(beat)),
            })),
            ...(choice.skipWhen ? { skipWhen: this.condition(choice.skipWhen, scope) } : {}),
            ...(choice.local ? { local: true as const } : {}),
        };
    }

    /** The scene's blocks in play order (the class comment's list). */
    blocks(): ScenePackBlock[] {
        const spec = this.spec;
        const before: ConditionScope = { answered: null };
        // The outro reads the save again, after the intro's choice was recorded.
        const after: ConditionScope = { answered: spec.choice ?? null };
        const out: ScenePackBlock[] = [];
        if (spec.entranceSfx) out.push({ kind: 'direction', do: 'sfx', sound: spec.entranceSfx });
        out.push(...this.guestEntrances());
        // A Hiding floor's peeks, as the intro says them where the floor cannot play them.
        for (const peek of spec.peeks ?? []) out.push(...this.block(peek, before));
        out.push(...this.block(spec.intro, before));
        if (spec.choice) out.push(this.choice(spec.choice, before));
        if (!spec.pass) {
            out.push(...this.block(spec.challenge, before));
            out.push({ kind: 'direction', do: 'pause', ms: BALANCE.playerStories.keeperFightCutMs });
            for (const change of spec.formeChanges ?? []) out.push(...this.block(change.beats, after));
            for (const wave of spec.waveBreaks ?? []) out.push(...this.block(wave.beats, after));
            out.push({ kind: 'direction', do: 'flash', times: 1 });
        }
        out.push(...this.block(spec.outro, after));
        if (spec.outroChoice) out.push(this.choice(spec.outroChoice, after));
        out.push(...this.block(spec.parting ?? [], after));
        out.push(...this.block(spec.after ?? [], after));
        return out;
    }
}

/** A position in tiles from the Keeper's tile, as a step from the `keeper` anchor. */
function place(offset: { x: number; y: number }): { at: string; step?: { x: number; y: number } } {
    return offset.x === 0 && offset.y === 0 ? { at: KEEPER_CAST_ID } : { at: KEEPER_CAST_ID, step: { x: offset.x, y: offset.y } };
}

/** Arceus's sky of wells: drawn by the boss floor only, never a pack direction. */
function isSkyDirection(entry: KeeperDirection): entry is KeeperSkyDirection {
    return 'sky' in entry;
}

/**
 * A Keeper direction as a pack direction: tagged by `do`, every field named.
 * Every kind the pack has is named here; the ones it does not (`{ sky }`,
 * `{ credits }`, `{ hoard }`) are handled by `beats` before they get here, so
 * nothing unknown can fall through to the last line's `rings`.
 */
function direction(entry: Exclude<KeeperDirection, KeeperSkyDirection | KeeperCreditsDirection | KeeperHoardDirection>): ScenePackDirection {
    if ('enter' in entry) return { kind: 'direction', do: 'enter', who: entry.enter };
    if ('leave' in entry) return { kind: 'direction', do: 'leave', who: entry.leave };
    if ('black' in entry) {
        return {
            kind: 'direction',
            do: 'black',
            on: entry.black,
            ...(entry.backdrop ? { painting: { backdrop: entry.backdrop } } : {}),
            ...(entry.memory ? { memory: true as const } : {}),
        };
    }
    if ('silhouette' in entry) {
        const shape = entry.silhouette;
        return {
            kind: 'direction',
            do: 'silhouette',
            id: shape.id,
            shape: shape.shape,
            at: { x: shape.at.x, y: shape.at.y },
            ...(shape.scale !== undefined ? { scale: shape.scale } : {}),
            ...(shape.facing ? { facing: shape.facing } : {}),
            ...(shape.light ? { light: shape.light } : {}),
        };
    }
    if ('shade' in entry) {
        return {
            kind: 'direction',
            do: 'shade',
            id: entry.shade,
            // A pack's shade has no little dance (`dance`); its nearest is one hop.
            ...(entry.hop !== undefined ? { hop: entry.hop } : entry.dance ? { hop: 1 } : {}),
            ...(entry.to ? { to: { x: entry.to.x, y: entry.to.y } } : {}),
            ...(entry.ms !== undefined ? { ms: entry.ms } : {}),
            ...(entry.out ? { out: true as const } : {}),
        };
    }
    if ('ascend' in entry) return { kind: 'direction', do: 'ascend', who: entry.ascend };
    if ('prop' in entry) {
        const at = entry.at;
        return {
            kind: 'direction',
            do: 'prop',
            prop: entry.prop,
            ...(at === undefined ? {} : typeof at === 'string' ? { at } : { at: { x: at.x, y: at.y } }),
            ...(entry.angle !== undefined ? { angle: entry.angle } : {}),
        };
    }
    if ('cameo' in entry) {
        const cameo = entry.cameo;
        return {
            kind: 'direction',
            do: 'cameo',
            species: cameo.species,
            at: { x: cameo.at.x, y: cameo.at.y },
            ...(cameo.to ? { to: { x: cameo.to.x, y: cameo.to.y } } : {}),
            ...(cameo.ms !== undefined ? { ms: cameo.ms } : {}),
            ...(cameo.scale !== undefined ? { scale: cameo.scale } : {}),
        };
    }
    if ('pause' in entry) return { kind: 'direction', do: 'pause', ms: entry.pause };
    if ('prompt' in entry) {
        return { kind: 'direction', do: 'prompt', say: { key: entry.prompt }, answer: { key: `${entry.prompt}-opt.${KEEPER_PROMPT_OPTION}` } };
    }
    if ('white' in entry) return { kind: 'direction', do: 'white', on: entry.white };
    if ('music' in entry) return { kind: 'direction', do: 'music', track: entry.music };
    if ('sfx' in entry) return { kind: 'direction', do: 'sfx', sound: entry.sfx };
    if ('fire' in entry) {
        // The Keeper lights a fire a tile in front of itself when the direction does not say.
        const at = entry.at ?? (entry.fire === 'lit' ? KEEPER_FIRE_OFFSET : undefined);
        return { kind: 'direction', do: 'fire', state: entry.fire, ...(at ? { at: place(at) } : {}) };
    }
    if ('chains' in entry) {
        return {
            kind: 'direction',
            do: 'chains',
            who: entry.chains,
            ...(entry.state ? { state: entry.state } : {}),
            ...(entry.from ? { from: entry.from } : {}),
            ...(entry.joint ? { joint: entry.joint } : {}),
            ...(entry.reach === false ? { reach: false as const } : {}),
        };
    }
    if ('walk' in entry) return { kind: 'direction', do: 'walk', who: entry.walk, to: place(entry.to) };
    if ('face' in entry) return { kind: 'direction', do: 'face', who: entry.face, to: entry.to };
    if ('emote' in entry) return { kind: 'direction', do: 'emote', who: entry.emote, glyph: entry.glyph };
    if ('pan' in entry) return { kind: 'direction', do: 'pan', who: entry.pan };
    if ('shake' in entry) return { kind: 'direction', do: 'shake', strength: entry.shake };
    if ('flash' in entry) return { kind: 'direction', do: 'flash', times: entry.flash };
    if ('anim' in entry) {
        return { kind: 'direction', do: 'anim', who: entry.anim, name: entry.name, ...(entry.fallback ? { fallback: entry.fallback } : {}) };
    }
    // A pack has no little dance (`{ dance }`, little-dance.ts): its nearest is the dance's own Hop.
    if ('dance' in entry) return { kind: 'direction', do: 'anim', who: entry.dance, name: 'Hop' };
    return { kind: 'direction', do: 'rings', look: entry.rings, ...(entry.on ? { on: entry.on } : {}) };
}

/** What the spec has that a pack drops (doc 90 §1.6), with the keys each held. */
function droppedFields(spec: KeeperSceneSpec): KeeperConversionDrop[] {
    const dropped: KeeperConversionDrop[] = [];
    if (spec.reward) dropped.push({ field: 'reward', keys: [spec.reward.key] });
    if (spec.results) {
        dropped.push({ field: 'results', keys: [spec.results.headingKey, ...(spec.results.subheadingKey ? [spec.results.subheadingKey] : [])] });
    }
    if (spec.ambience) dropped.push({ field: 'ambience', keys: [] });
    // The sky of wells: no pack draws one, and its lines tell it.
    if (keeperSceneBeats(spec).some(beat => isKeeperDirection(beat) && isSkyDirection(beat))) dropped.push({ field: 'sky', keys: [] });
    // The roll itself (stills, vows, the name list); its lines are kept.
    if (keeperSceneBeats(spec).some(beat => isKeeperDirection(beat) && 'credits' in beat)) dropped.push({ field: 'credits', keys: [] });
    if (keeperSceneBeats(spec).some(beat => isKeeperDirection(beat) && 'hoard' in beat)) dropped.push({ field: 'hoard', keys: [] });
    return dropped;
}

/** Convert one Keeper scene to a one-act, one-scene pack (doc 90 §1.6). */
export function keeperSceneToPack(source: KeeperSceneSource): KeeperConversion {
    const { spec } = source;
    const converter = new KeeperConverter(spec);
    const cast = converter.cast(source.keeperSpecies);
    const blocks = converter.blocks();
    const title = source.title ?? inline(spec.keeperName ?? source.keeperSpecies, SCENE_PACK_LIMITS.nameChars);
    const sceneId = asId(source.name);
    const scene: ScenePackScene = {
        id: sceneId,
        title,
        stage: { blank: true },
        arrival: spec.mood,
        ...(spec.wash ? { wash: spec.wash } : {}),
        blocks,
    };
    const pack: ScenePack = {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: source.packId,
        title,
        lang: 'en',
        cast,
        premises: converter.premises.list(),
        images: [],
        acts: [{ id: ACT_ID, title, scenes: [scene] }],
        start: { act: ACT_ID, scene: sceneId },
    };
    return { pack, dropped: droppedFields(spec), premiseFacts: converter.premises.facts() };
}

/**
 * Every one of our keys a pack names, in pack order: lines, prompts,
 * answers, choice prompts and labels, names and titles. Inline text is not
 * a key and is not listed.
 */
export function scenePackKeys(pack: ScenePack): string[] {
    const keys: string[] = [];
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(walk);
            return;
        }
        if (typeof value !== 'object' || value === null) return;
        const record = value as Record<string, unknown>;
        const fields = Object.keys(record);
        // A Text naming one of our lines is exactly `{ key }` (the schema is strict).
        if (fields.length === 1 && fields[0] === 'key' && typeof record['key'] === 'string') {
            keys.push(record['key']);
            return;
        }
        for (const field of fields) walk(record[field]);
    };
    walk(pack);
    return keys;
}
