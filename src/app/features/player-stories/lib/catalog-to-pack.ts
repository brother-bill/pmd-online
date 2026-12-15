import { SCENE_PACK_FORMAT, SCENE_PACK_RESERVED_CAST_IDS, SCENE_PACK_VERSION } from '@singularity/pmd-contracts';
import type {
    ScenePack,
    ScenePackBlock,
    ScenePackCastMember,
    ScenePackCondition,
    ScenePackPremise,
    ScenePackScene,
    ScenePackSpeaker,
    ScenePackText,
} from '@singularity/pmd-contracts';
import { dungeonNameKey } from '../../../shared/config/dungeon-registry';
import { STORY_QUESTS } from '../../story/config/story-quests';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import { ledgerTitleKey } from '../../story/lib/scene-ledger';
import type { LedgerCast, LedgerCondition, LedgerEntry, LedgerSpeaker } from '../../story/lib/scene-ledger';
import { STORY_GUESTS } from '../../dungeon/scenes/story-guests';
import { NORTH_DRAGON_CHOICE_ID } from '../../dungeon/scenes/keeper-scenes.act3';
import { sceneLedgerEntries } from '../../town/lib/story-script/scene-ledger-scripts';
import { isScriptChoice, isScriptConditional, isScriptLine, STORY_SCRIPT } from '../../town/lib/story-script/story-script-catalog';
import type { ScriptChoice, ScriptEntry, ScriptScene, ScriptSection } from '../../town/lib/story-script/story-script-catalog';

/**
 * The catalog converter (doc 90 §1.6, PS-3): a scene of the story's
 * screenplay (`town/lib/story-script/story-script-catalog.ts`) as a pack
 * scene, at the LINE level. The bespoke scenes' staging is code that reads
 * the live map, so no data holds it (owner, doc 90 §12 Q2); what converts is
 * what the scene ledger already replays: who says which key, the choices and
 * their replies, and the variants the save can answer. The stage is blank,
 * with no light, music or arrival: "Lines from the story. Stage it
 * yourself."
 *
 * It reads the ledger's own conversion (`sceneLedgerEntries`), never the
 * catalog's entries a second way, so a pack made from a scene names exactly
 * the keys the ledger replays for it (`catalog-to-pack.spec.ts` holds every
 * built scene to that). What the ledger leaves out is left out here too, and
 * counted in the report: stage directions (English for the story browser)
 * and variants only a person can read.
 *
 * A pack reads nothing of the real save (doc 90 §1.5, owner Q4), so a
 * variant's condition becomes the pack's own:
 * - a choice asked earlier in the same scene is read as that pack choice;
 * - every other condition (a choice from another scene, a flag, a beat, a
 *   dungeon cleared, a story guest) becomes a PREMISE, a question asked
 *   before the pack plays, whose words are keys we already have: the
 *   original choice's prompt and labels, a beat's ledger title, a quest's
 *   title, a dungeon's name, with two shared answers each. A subject none of
 *   those name throws `CatalogConversionError`, and the spec names it.
 *
 * Pure: no Angular. Its only callers are specs and the template shelf
 * (PS-9), which copies a converted pack before anyone edits it.
 */

/** The answers of a premise that asks whether something happened (doc 90 §1.5). */
export const PREMISE_ANSWER_KEYS = {
    happened: { yes: 'story.playerStories.premise.happened', no: 'story.playerStories.premise.notYet' },
    cleared: { yes: 'story.playerStories.premise.cleared', no: 'story.playerStories.premise.notCleared' },
    guest: { yes: 'story.playerStories.premise.guestCame', no: 'story.playerStories.premise.noGuest' },
} as const;

/**
 * The name a chorus is said under in a pack: the story box's own "Everyone"
 * (`StoryLine.chorus`). A pack has no row of faces, so a line said in
 * unison becomes a voice with this name and no face, the way the story
 * says the square's "Everyone" (`ACT4_SQUARE_VOICES`), and the report
 * counts it (`choruses`).
 */
export const CATALOG_CHORUS_NAME_KEY = 'story.box.chorus';

/** The title of a converted scene whose beat gives it none (a revisit, an off-story Keeper). */
export const CATALOG_SCENE_TITLE_KEY = 'story.playerStories.catalog.title';

/**
 * Choices the save records without asking them in any scene the catalog
 * transcribes: `north-dragon` is the dragon whose beat played first
 * (A3-7c). Each names its question and, per answer, a label key.
 */
const RECORDED_CHOICES: Readonly<Record<string, { promptKey: string; options: readonly { id: string; labelKey: string }[] }>> = {
    [NORTH_DRAGON_CHOICE_ID]: {
        promptKey: 'story.playerStories.premise.northDragon',
        options: [
            { id: 'reshiram', labelKey: ledgerTitleKey('act3.reshiram') },
            { id: 'zekrom', labelKey: ledgerTitleKey('act3.zekrom') },
        ],
    },
};

/** What a conversion left out, so a template's card and a spec can say so. */
export interface CatalogConversionReport {
    /** The catalog scene's id. */
    readonly sceneId: string;
    /** Stage directions dropped: plain English for the story browser, no data behind them. */
    readonly directions: number;
    /** Variants only a person can read ("by input device"), dropped with both their sides, as the ledger drops them. */
    readonly unreadVariants: number;
    /**
     * Lines and prompts whose key takes params a pack line cannot carry
     * (a guardian's `species`, `way`), with the params the scene gave. The
     * line keeps its key; a player plays it without them.
     */
    readonly params: readonly { readonly key: string; readonly params: Readonly<Record<string, string>> }[];
    /** Cast members whose fixed coat (the purple TM Kecleon) a pack cannot name, by cast id. */
    readonly coats: readonly string[];
    /** Lines said in unison (a chorus) that the pack says as one faceless "Everyone" (`CATALOG_CHORUS_NAME_KEY`). */
    readonly choruses: number;
    /** True when nothing was left to say: every entry was a direction or an unread variant. */
    readonly empty: boolean;
}

/** One catalog scene as a pack scene, with the cast and premises it names. */
export interface CatalogConversion {
    readonly scene: ScenePackScene;
    readonly cast: readonly ScenePackCastMember[];
    readonly premises: readonly ScenePackPremise[];
    readonly report: CatalogConversionReport;
}

/** A condition no key we have can put to the player as a premise. */
export class CatalogConversionError extends Error {
    override readonly name = 'CatalogConversionError';
}

/** Every built scene of the catalog, in story order: planned scenes have no lines to convert. */
export function builtCatalogScenes(sections: readonly ScriptSection[] = STORY_SCRIPT): ScriptScene[] {
    return sections.flatMap(section => section.scenes).filter(scene => scene.status !== 'planned');
}

/** The beat a scene is replayed under in the ledger, if any. */
function sceneBeat(scene: ScriptScene): string | undefined {
    return scene.beatId ?? scene.ledgerBeat;
}

/**
 * `act2.chime-guest.sky-tower` → `act2-chime-guest-sky-tower`: a catalog
 * name as a pack id, which holds no dot (an option named by its own key,
 * `story.act1.mew.offer.quiz`). `max` leaves room for a prefix.
 */
function slug(value: string, max = 48): string {
    const out = value
        .replace(/[^A-Za-z0-9_-]+/g, '-')
        .replace(/^[-_]+/, '')
        .slice(0, max)
        .replace(/-+$/, '');
    return out || 'x';
}

/** `base`, or `base-2`, `base-3` … : the first not in `taken`. */
function unused(base: string, taken: { has(id: string): boolean }): string {
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    return id;
}

/** Choices by id across the catalog, first occurrence wins: what a premise asks for a choice from another scene. */
function catalogChoices(sections: readonly ScriptSection[]): ReadonlyMap<string, ScriptChoice> {
    const found = new Map<string, ScriptChoice>();
    const walk = (entries: readonly ScriptEntry[]): void => {
        for (const entry of entries) {
            if (isScriptChoice(entry)) {
                if (!found.has(entry.choiceId)) found.set(entry.choiceId, entry);
                for (const option of entry.options) walk(option.replies);
            } else if (isScriptConditional(entry)) {
                walk(entry.entries);
                walk(entry.otherwise ?? []);
            }
        }
    };
    for (const scene of builtCatalogScenes(sections)) walk(scene.entries);
    return found;
}

let defaultChoices: ReadonlyMap<string, ScriptChoice> | null = null;

/** Count what the ledger's conversion drops: directions, and variants only a person reads (both sides). */
function countDropped(entries: readonly ScriptEntry[]): { directions: number; unreadVariants: number } {
    let directions = 0;
    let unreadVariants = 0;
    const walk = (list: readonly ScriptEntry[]): void => {
        for (const entry of list) {
            if (isScriptChoice(entry)) {
                for (const option of entry.options) walk(option.replies);
            } else if (isScriptConditional(entry)) {
                if (!entry.test) {
                    unreadVariants++;
                    continue;
                }
                walk(entry.entries);
                walk(entry.otherwise ?? []);
            } else if (!isScriptLine(entry)) {
                directions++;
            }
        }
    };
    walk(entries);
    return { directions, unreadVariants };
}

/** The keys a premise puts a save fact to the player in: its question, and which pair of answers. */
export interface PremiseWords {
    readonly prompt: ScenePackText;
    readonly answers: keyof typeof PREMISE_ANSWER_KEYS;
}

/** A flag the save sets, as a premise: a story guest's join (its dungeon's name), or a quest's completion (its title); null when neither sets it. */
export function flagPremiseWords(flag: string): PremiseWords | null {
    const guest = STORY_GUESTS.find(candidate => candidate.flag === flag);
    if (guest) return { prompt: { key: dungeonNameKey(guest.dungeonId) }, answers: 'guest' };
    const quest = STORY_QUESTS.find(candidate => candidate.setsFlags.includes(flag));
    if (quest) return { prompt: { key: quest.titleKey }, answers: 'happened' };
    return null;
}

/**
 * A beat the save has seen, as a premise: its ledger title, "already happened"
 * or "not yet". A campaign's completion beat has no ledger scene of its own,
 * so it is asked under the campaign's name (Mewtwo's A4-7e line waits on
 * `act4.epilogue.complete`: "The Answered Wish").
 */
export function beatPremiseWords(beat: string): PremiseWords {
    const finished = BUILT_IN_STORY_CAMPAIGNS.find(campaign => campaign.completionBeat === beat);
    if (finished) return { prompt: { key: finished.nameKey }, answers: 'happened' };
    return { prompt: { key: ledgerTitleKey(beat) }, answers: 'happened' };
}

/** A dungeon the save has cleared, as a premise: its name, "cleared" or "not cleared yet". */
export function clearedPremiseWords(dungeonId: string): PremiseWords {
    return { prompt: { key: dungeonNameKey(dungeonId) }, answers: 'cleared' };
}

/** A save choice's own question and its answers' labels, as the catalog asks it (or the save records it unasked); null when nothing does. */
export function choicePremiseSource(
    choiceId: string,
    choices: ReadonlyMap<string, ScriptChoice> = (defaultChoices ??= catalogChoices(STORY_SCRIPT)),
): { readonly promptKey: string; readonly options: readonly { readonly id: string; readonly labelKey: string }[] } | null {
    const found = choices.get(choiceId);
    if (found) return { promptKey: found.promptKey, options: found.options.map(option => ({ id: option.id, labelKey: option.key })) };
    return RECORDED_CHOICES[choiceId] ?? null;
}

/** Builds one scene's blocks, gathering its cast and premises as it goes. */
class SceneConverter {
    private readonly cast = new Map<string, ScenePackCastMember>();
    private readonly castIds = new Map<string, string>();
    private readonly premises = new Map<string, ScenePackPremise>();
    /**
     * Choices this scene has asked so far, by catalog id, in play order: a
     * later variant reads them as the pack's own. Each answer maps to the
     * pack option ids it became (more than one when the catalog records one
     * answer under several options: the three ways to say "the well").
     */
    private readonly asked = new Map<string, { id: string; options: ReadonlyMap<string, readonly string[]> }>();
    private readonly choiceIds = new Set<string>();
    readonly params: { key: string; params: Readonly<Record<string, string>> }[] = [];
    readonly coats: string[] = [];
    choruses = 0;

    constructor(private readonly choices: ReadonlyMap<string, ScriptChoice>) {}

    blocks(entries: readonly LedgerEntry[]): ScenePackBlock[] {
        return entries.map(entry => this.block(entry));
    }

    castMembers(): ScenePackCastMember[] {
        return [...this.cast.values()];
    }

    premiseList(): ScenePackPremise[] {
        return [...this.premises.values()];
    }

    private block(entry: LedgerEntry): ScenePackBlock {
        if (entry.kind === 'line') {
            this.noteParams(entry.key, entry.params);
            return {
                kind: 'line',
                who: this.speaker(entry.who),
                say: { key: entry.key },
                ...(entry.emotion ? { emotion: entry.emotion } : {}),
                ...(entry.thought ? { thought: true as const } : {}),
            };
        }
        if (entry.kind === 'branch') {
            const when = this.condition(entry.when);
            const then = this.blocks(entry.then);
            const otherwise = entry.otherwise?.length ? this.blocks(entry.otherwise) : undefined;
            return { kind: 'branch', when, then, ...(otherwise ? { otherwise } : {}) };
        }
        this.noteParams(entry.promptKey, entry.params);
        const [only] = entry.options;
        if (entry.options.length === 1 && only && !only.replies.length) {
            // A one-option prompt with nothing after it ("Show me."): the pack's prompt, which records nothing.
            return { kind: 'direction', do: 'prompt', say: { key: entry.promptKey }, answer: { key: only.labelKey } };
        }
        const asker = this.speaker(entry.who);
        const id = unused(slug(entry.choiceId, 60), this.choiceIds);
        this.choiceIds.add(id);
        const optionIds = new Set<string>();
        const answers = new Map<string, string[]>();
        const options = entry.options.map(option => {
            const optionId = unused(slug(option.id, 60), optionIds);
            optionIds.add(optionId);
            answers.set(option.id, [...(answers.get(option.id) ?? []), optionId]);
            return { optionId, option };
        });
        // Recorded before the replies, so a variant inside one reads it too.
        this.asked.set(entry.choiceId, { id, options: answers });
        return {
            kind: 'choice',
            id,
            prompt: { key: entry.promptKey },
            ...(asker === 'narrator' ? {} : { asker }),
            options: options.map(({ optionId, option }) => ({
                id: optionId,
                label: { key: option.labelKey },
                replies: this.blocks(option.replies),
            })),
        };
    }

    private noteParams(key: string, params: Readonly<Record<string, string>> | undefined): void {
        if (params && Object.keys(params).length) this.params.push({ key, params });
    }

    private speaker(who: LedgerSpeaker): ScenePackSpeaker {
        if (typeof who === 'string') return who;
        if ('voice' in who) return { voice: { key: who.voice } };
        if ('chorus' in who) {
            this.choruses++;
            return { voice: { key: CATALOG_CHORUS_NAME_KEY } };
        }
        return `cast:${this.castMember(who)}`;
    }

    /** The cast id for a speaker: one member per species, name and coat. */
    private castMember(who: LedgerCast): string {
        const identity = JSON.stringify([who.species, who.name ?? null, who.variant ?? null]);
        const known = this.castIds.get(identity);
        if (known) return known;
        const base = slug((who.name && slug(who.name) !== 'x' ? who.name : who.species).toLowerCase());
        const id = unused(SCENE_PACK_RESERVED_CAST_IDS.includes(base) ? `${base}-cast` : base, this.cast);
        this.castIds.set(identity, id);
        this.cast.set(id, {
            id,
            species: who.species,
            // A proper name ('Nib', 'Chime') is said as written in every language, as the game says it.
            ...(who.name ? { name: { text: who.name } } : {}),
            ...(who.variant?.shiny ? { shiny: true as const } : {}),
        });
        if (who.variant?.variantId) this.coats.push(id);
        return id;
    }

    private condition(when: LedgerCondition): ScenePackCondition {
        if ('all' in when) return { all: when.all.map(part => this.condition(part)) };
        if ('not' in when) return { not: this.condition(when.not) };
        if ('choice' in when) {
            const asked = this.asked.get(when.choice);
            const ids = asked?.options.get(when.is);
            if (asked && ids?.length) {
                const [first, ...more] = ids.map((is): ScenePackCondition => ({ choice: asked.id, is }));
                // One answer under several options: any of them (not all of "not that one").
                if (first && !more.length) return first;
                return { not: { all: [first, ...more].filter(read => read !== undefined).map(read => ({ not: read })) } };
            }
            return { premise: this.choicePremise(when.choice), is: slug(when.is, 60) };
        }
        if ('beat' in when) {
            const words = beatPremiseWords(when.beat);
            return this.yesNo(`beat-${slug(when.beat)}`, words.prompt, words.answers);
        }
        if ('cleared' in when) {
            const words = clearedPremiseWords(when.cleared);
            return this.yesNo(`cleared-${slug(when.cleared)}`, words.prompt, words.answers);
        }
        return this.flagPremise(when.flag);
    }

    /** A flag the save sets: a story guest's join, or a quest's completion. */
    private flagPremise(flag: string): ScenePackCondition {
        const words = flagPremiseWords(flag);
        if (!words) throw new CatalogConversionError(`flag "${flag}": no story guest or quest sets it, so no key can ask it as a premise`);
        return this.yesNo(`${words.answers === 'guest' ? 'guest' : 'flag'}-${slug(flag)}`, words.prompt, words.answers);
    }

    private yesNo(id: string, prompt: ScenePackText, answers: keyof typeof PREMISE_ANSWER_KEYS): ScenePackCondition {
        if (!this.premises.has(id)) {
            const keys = PREMISE_ANSWER_KEYS[answers];
            this.premises.set(id, {
                id,
                prompt,
                options: [
                    { id: 'yes', label: { key: keys.yes } },
                    { id: 'no', label: { key: keys.no } },
                ],
                default: 'no',
            });
        }
        return { premise: id, is: 'yes' };
    }

    /** A choice made in another scene, asked again before the pack plays with its own prompt and labels. */
    private choicePremise(choiceId: string): string {
        const id = `choice-${slug(choiceId)}`;
        if (this.premises.has(id)) return id;
        const source = choicePremiseSource(choiceId, this.choices);
        if (!source) throw new CatalogConversionError(`choice "${choiceId}": no catalog scene asks it, so no key can ask it as a premise`);
        // One answer per recorded value: options the catalog records alike are asked once, by the first's label.
        const options = new Map<string, ScenePackText>();
        for (const option of source.options) {
            const optionId = slug(option.id, 60);
            if (!options.has(optionId)) options.set(optionId, { key: option.labelKey });
        }
        const answers = [...options].map(([optionId, label]) => ({ id: optionId, label }));
        this.premises.set(id, { id, prompt: { key: source.promptKey }, options: answers, default: answers[0]?.id ?? '' });
        return id;
    }
}

/**
 * One built catalog scene as a pack scene on the blank stage: its lines,
 * choices and branches, its speakers as cast members, and its save
 * conditions as premises. `sections` is the catalog the premises look
 * choices up in (the whole story by default).
 */
export function catalogSceneToPack(scene: ScriptScene, sections: readonly ScriptSection[] = STORY_SCRIPT): CatalogConversion {
    const choices = sections === STORY_SCRIPT ? (defaultChoices ??= catalogChoices(STORY_SCRIPT)) : catalogChoices(sections);
    const converter = new SceneConverter(choices);
    const blocks = converter.blocks(sceneLedgerEntries(scene));
    const beat = sceneBeat(scene);
    return {
        scene: {
            id: slug(scene.id),
            title: { key: beat ? ledgerTitleKey(beat) : CATALOG_SCENE_TITLE_KEY },
            stage: { blank: true },
            blocks,
        },
        cast: converter.castMembers(),
        premises: converter.premiseList(),
        report: {
            sceneId: scene.id,
            ...countDropped(scene.entries),
            params: converter.params,
            coats: converter.coats,
            choruses: converter.choruses,
            empty: blocks.length === 0,
        },
    };
}

/**
 * A converted scene as a whole pack of one act and one scene, for the
 * template shelf (PS-9) and the specs. `id` is the pack's: a template is
 * copied under a fresh one before anyone edits it.
 */
export function catalogScenePack(conversion: CatalogConversion, id: string): ScenePack {
    const { scene } = conversion;
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id,
        title: scene.title,
        lang: 'en',
        cast: [...conversion.cast],
        premises: [...conversion.premises],
        images: [],
        acts: [{ id: 'act-1', title: scene.title, scenes: [scene] }],
        start: { act: 'act-1', scene: scene.id },
    };
}
