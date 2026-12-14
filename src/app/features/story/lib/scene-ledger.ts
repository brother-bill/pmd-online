/**
 * The scene ledger (R86): the Team Log's read-only replay of the story
 * scenes this save has already seen.
 *
 * Owner, R86: "It would be nice if the dev scene editor can be moved
 * somewhere where regular players can replay cutscenes they have already
 * unlocked. Kind of like a ledger." The story browser cannot be that place:
 * it replays by parking the whole save and rebuilding it. The ledger replays
 * a scene's LINES instead, in the ordinary story box, and nothing else, so a
 * replay can never write a beat, a flag, a choice or a reward.
 *
 * Three pieces:
 *
 * - **The scripts** (`SceneLedgerScripts`): each beat's lines, choices and
 *   save-dependent variants as data. They come from the story's screenplay
 *   (`town/lib/story-script/story-script-catalog.ts`), which `story` may not
 *   import (`pmd/feature-order`), so `town` hands them over through the
 *   `SCENE_LEDGER_SCRIPTS` token (`scene-ledger.service.ts`).
 * - **The rows** (`sceneLedgerGroups`): the beats this save has played or
 *   witnessed AND that have a script, grouped by campaign in story order.
 *   A scene the save has not seen is not listed at all.
 * - **The replay** (`ledgerReplayLines`): a script turned into story-box
 *   lines for THIS save: a variant plays the side the save would have
 *   heard, and a choice is shown read-only, saying what this save answered.
 *
 * Pure: no Angular.
 */
import type { StoryCampaign } from './campaign';
import type { StoryScript, StorySpeakerInfo } from './story-script';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { PortraitCoat } from '../../../shared/lib/portraits/portrait-face';

// ─── the scripts ───

/** A speaker who is not the hero, the Partner or the narrator. */
export interface LedgerCast {
    species: string;
    dexNo: number;
    /** A proper name ('Nib'); the species' display name otherwise. */
    name?: string;
    /** A fixed coat (the purple TM Kecleon's '0001'), as the scene's portrait wears it. */
    variant?: PortraitCoat;
}

/** A voice with no single face ("Everyone"): the "?" portrait and this name (`StoryScript.voice`). */
export interface LedgerVoice {
    /** The i18n key of the name the box shows. */
    voice: string;
}

/**
 * A line said in unison (`StoryLine.chorus`, doc 71 §7): every one of these
 * faces in a row, the name "Everyone" (`StoryScript.chorus`).
 */
export interface LedgerChorus {
    chorus: readonly ('hero' | 'partner' | LedgerCast)[];
}

export type LedgerSpeaker = 'hero' | 'partner' | 'narrator' | LedgerCast | LedgerVoice | LedgerChorus;

export interface LedgerLine {
    kind: 'line';
    who: LedgerSpeaker;
    key: string;
    emotion?: string;
    params?: Readonly<Record<string, string>>;
    /** Thought, not said (`StoryLine.thought`): replayed as a thought. */
    thought?: true;
}

export interface LedgerOption {
    id: string;
    labelKey: string;
    replies: readonly LedgerEntry[];
}

export interface LedgerChoice {
    kind: 'choice';
    /** The id the save records the answer under (`StoryStateService.getChoice`). */
    choiceId: string;
    promptKey: string;
    who: LedgerSpeaker;
    params?: Readonly<Record<string, string>>;
    options: readonly LedgerOption[];
}

/** What a variant asks of the save: the Keeper scenes' condition grammar. */
export type LedgerCondition =
    | { choice: string; is: string }
    | { flag: string }
    | { beat: string }
    | { cleared: string }
    | { all: readonly LedgerCondition[] }
    | { not: LedgerCondition };

export interface LedgerBranch {
    kind: 'branch';
    when: LedgerCondition;
    then: readonly LedgerEntry[];
    otherwise?: readonly LedgerEntry[];
}

export type LedgerEntry = LedgerLine | LedgerChoice | LedgerBranch;

/** Beat id → that beat's scene(s), in the order they play. */
export type SceneLedgerScripts = ReadonlyMap<string, readonly LedgerEntry[]>;

// ─── what the save remembers ───

/** The save as the ledger reads it: read once, never written. */
export interface LedgerMemory {
    beats: ReadonlySet<string>;
    witnessed: ReadonlySet<string>;
    /** choiceId → the option this save picked. */
    choices: Readonly<Record<string, string>>;
    flags: ReadonlySet<string>;
    cleared: ReadonlySet<string>;
}

/** Has this save seen the beat: played it, or witnessed it as a guest? */
export function hasSeenBeat(beatId: string, memory: Pick<LedgerMemory, 'beats' | 'witnessed'>): boolean {
    return memory.beats.has(beatId) || memory.witnessed.has(beatId);
}

export function evaluateLedgerCondition(condition: LedgerCondition, memory: LedgerMemory): boolean {
    if ('all' in condition) return condition.all.every(part => evaluateLedgerCondition(part, memory));
    if ('not' in condition) return !evaluateLedgerCondition(condition.not, memory);
    if ('choice' in condition) return memory.choices[condition.choice] === condition.is;
    if ('flag' in condition) return memory.flags.has(condition.flag);
    if ('beat' in condition) return memory.beats.has(condition.beat);
    return memory.cleared.has(condition.cleared);
}

// ─── the rows ───

/**
 * A scene's title key. The beat id's dots become dashes so every title is
 * one leaf of the ledger's scene subtree: kept as dots, a beat id like
 * act3.epilogue.charter would need its parent, act3.epilogue, to be both a
 * string and an object.
 */
export function ledgerTitleKey(beatId: string): string {
    return `story.ledger.scene.${ledgerSceneSlug(beatId)}`;
}

/** `act1.awakening` → `act1-awakening`: the hole `ledgerTitleKey` fills. */
export function ledgerSceneSlug(beatId: string): string {
    return beatId.replace(/\./g, '-');
}

export interface SceneLedgerRow {
    beatId: string;
    titleKey: string;
}

export interface SceneLedgerGroup {
    campaignId: string;
    nameKey: string;
    rows: readonly SceneLedgerRow[];
}

/**
 * The ledger's rows: every campaign in story order (the registry's `order`),
 * and in each, the beats in their declared order that this save has seen
 * and that have a script. Campaigns with nothing to replay are left out.
 */
export function sceneLedgerGroups(
    campaigns: readonly StoryCampaign[],
    scripts: SceneLedgerScripts,
    memory: LedgerMemory,
): SceneLedgerGroup[] {
    return [...campaigns]
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
        .map(campaign => ({
            campaignId: campaign.id,
            nameKey: campaign.nameKey,
            rows: campaign.beats
                .filter(beat => hasSeenBeat(beat.id, memory) && (scripts.get(beat.id)?.length ?? 0) > 0)
                .map(beat => ({ beatId: beat.id, titleKey: ledgerTitleKey(beat.id) })),
        }))
        .filter(group => group.rows.length > 0);
}

// ─── the list by act and chapter ───

/** A scene on the list: seen (its title, and a replay), or locked (no title: no spoilers). */
export interface SceneLedgerEntry {
    beatId: string;
    /** The title key, or null for a locked scene, whose title is not shown. */
    titleKey: string | null;
    seen: boolean;
}

/** A chapter: one campaign, its scenes in story order. */
export interface SceneLedgerChapter {
    /** The section's id (`chapter:<campaign id>`): what the open state remembers. */
    id: string;
    campaignId: string;
    /** The campaign's name key; null for a chapter the save has not reached, whose name is not shown. */
    nameKey: string | null;
    entries: readonly SceneLedgerEntry[];
    seen: number;
    total: number;
}

/** An act: the chapters (campaigns) its number names, in story order. */
export interface SceneLedgerAct {
    /** The section's id (`act:<n>`). */
    id: string;
    act: number;
    /** "Act {{n}}" (`story.ledger.act`), with `n`. */
    nameKey: string;
    chapters: readonly SceneLedgerChapter[];
    seen: number;
    total: number;
}

/** The act heading's key: "Act {{n}}". */
export const LEDGER_ACT_KEY = 'story.ledger.act';

/**
 * The act a campaign belongs to: the number in its id (`act2-epilogue` is
 * Act 2), and Act 1 for a campaign that names none (The Square Remembers,
 * which plays alongside Act 1 in town).
 */
export function ledgerActOf(campaignId: string): number {
    const match = /^act(\d+)/.exec(campaignId);
    return match ? Number(match[1]) : 1;
}

/**
 * The whole list (owner playtest 2026-11-29: "the dialog/list of scenes
 * needs to be easier to navigate through too/collapsible"): every scripted
 * beat of the campaigns handed in, by act, then chapter, in story order,
 * seen or locked, with counts. A chapter the save has seen nothing of keeps
 * its name back, so a later act's title is not given away; its scenes count
 * as locked.
 */
export function sceneLedgerActs(
    campaigns: readonly StoryCampaign[],
    scripts: SceneLedgerScripts,
    memory: LedgerMemory,
): SceneLedgerAct[] {
    const acts = new Map<number, SceneLedgerChapter[]>();
    for (const campaign of [...campaigns].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))) {
        const entries: SceneLedgerEntry[] = campaign.beats
            .filter(beat => (scripts.get(beat.id)?.length ?? 0) > 0)
            .map(beat => {
                const seen = hasSeenBeat(beat.id, memory);
                return { beatId: beat.id, titleKey: seen ? ledgerTitleKey(beat.id) : null, seen };
            });
        if (!entries.length) continue;
        const seen = entries.filter(entry => entry.seen).length;
        const act = ledgerActOf(campaign.id);
        const chapter: SceneLedgerChapter = {
            id: `chapter:${campaign.id}`,
            campaignId: campaign.id,
            nameKey: seen > 0 ? campaign.nameKey : null,
            entries,
            seen,
            total: entries.length,
        };
        acts.set(act, [...(acts.get(act) ?? []), chapter]);
    }
    return [...acts.entries()]
        .sort(([a], [b]) => a - b)
        .map(([act, chapters]) => ({
            id: `act:${act}`,
            act,
            nameKey: LEDGER_ACT_KEY,
            chapters,
            seen: chapters.reduce((sum, chapter) => sum + chapter.seen, 0),
            total: chapters.reduce((sum, chapter) => sum + chapter.total, 0),
        }));
}

/**
 * The sections open when the player has not chosen any yet: the current
 * act (the last one with a scene seen) and, inside it, the chapter of the
 * last scene seen. Nothing when nothing is seen.
 */
export function defaultOpenSections(acts: readonly SceneLedgerAct[]): string[] {
    const act = [...acts].reverse().find(candidate => candidate.seen > 0);
    if (!act) return [];
    const chapter = [...act.chapters].reverse().find(candidate => candidate.seen > 0);
    return chapter ? [act.id, chapter.id] : [act.id];
}

// ─── the replay ───

/** What a replay needs besides the script: the save, and species names. */
export interface LedgerReplayContext {
    script: StoryScript;
    memory: LedgerMemory;
    /** A species' display name (`StoryStateService.speciesName`). */
    speciesName: (species: string) => string;
}

/** The read-only answer lines (`story.ledger.choice.*`). */
export const LEDGER_CHOICE_KEYS = {
    /** "Your answer: [item]{{option}}[/item] (also offered: {{others}})." */
    chosen: 'story.ledger.choice.chosen',
    /** "Your answer: [item]{{option}}[/item]." — a choice with one option. */
    chosenOnly: 'story.ledger.choice.chosen-only',
    /** "The answers: {{options}}." — nothing recorded on this save. */
    unrecorded: 'story.ledger.choice.unrecorded',
} as const;

/**
 * A script as story-box lines for this save. Every line resolves through the
 * keyed pipeline (`StoryScript`: `{{player}}`, `{{partner}}`, the Partner's
 * species variant, `{{nib}}` when the caller passed it). Never a `choice` on
 * a line: the box would ask again, so the answer is shown as a line instead.
 *
 * A line that still holds an unfilled `{{param}}` once resolved (a reward's
 * amount, an input glyph) is left out: it belonged to the moment, not to the
 * story, and a raw placeholder would read as broken.
 */
export function ledgerReplayLines(entries: readonly LedgerEntry[], ctx: LedgerReplayContext): StoryLine[] {
    return entries.flatMap(entry => replayEntry(entry, ctx)).filter(line => !/\{\{\s*\w+\s*\}\}/.test(line.text));
}

function replayEntry(entry: LedgerEntry, ctx: LedgerReplayContext): StoryLine[] {
    switch (entry.kind) {
        case 'line': {
            const line = speak(entry.who, entry.key, entry.emotion, entry.params, ctx);
            return [entry.thought ? { ...line, thought: true } : line];
        }
        case 'branch': {
            const side = evaluateLedgerCondition(entry.when, ctx.memory) ? entry.then : (entry.otherwise ?? []);
            return side.flatMap(inner => replayEntry(inner, ctx));
        }
        case 'choice':
            return replayChoice(entry, ctx);
    }
}

/** The prompt as it was said, then what this save answered and what that got back. */
function replayChoice(choice: LedgerChoice, ctx: LedgerReplayContext): StoryLine[] {
    const prompt = speak(choice.who, choice.promptKey, undefined, choice.params, ctx);
    const label = (option: LedgerOption): string => ctx.script.t(option.labelKey, choice.params as Record<string, string> | undefined);
    const recorded = ctx.memory.choices[choice.choiceId];
    const picked =
        choice.options.find(option => option.id === recorded) ??
        // A one-option prompt ("Show me.") is recorded nowhere: its one
        // option is what every save answered.
        (choice.options.length === 1 ? choice.options[0] : undefined);
    if (!picked) {
        return [prompt, { text: ctx.script.t(LEDGER_CHOICE_KEYS.unrecorded, { options: choice.options.map(label).join(' / ') }) }];
    }
    const others = choice.options.filter(option => option !== picked).map(label);
    const answer: StoryLine = {
        text: others.length
            ? ctx.script.t(LEDGER_CHOICE_KEYS.chosen, { option: label(picked), others: others.join(' / ') })
            : ctx.script.t(LEDGER_CHOICE_KEYS.chosenOnly, { option: label(picked) }),
    };
    return [prompt, answer, ...picked.replies.flatMap(reply => replayEntry(reply, ctx))];
}

function speak(
    who: LedgerSpeaker,
    key: string,
    emotion: string | undefined,
    params: Readonly<Record<string, string>> | undefined,
    ctx: LedgerReplayContext,
): StoryLine {
    const extra = params ? { ...params } : undefined;
    const face = emotion ?? 'Normal';
    if (who === 'hero') return ctx.script.hero(key, face, extra);
    if (who === 'partner') return ctx.script.partner(key, face, extra);
    if (who === 'narrator') return { text: ctx.script.t(key, extra) };
    if ('voice' in who) return ctx.script.voice(who.voice)(key, extra);
    if ('chorus' in who) {
        const members = who.chorus.map(member =>
            member === 'hero' || member === 'partner' ? member : { who: ledgerCastInfo(member, ctx) },
        );
        return ctx.script.chorus(members, key, face, extra);
    }
    return ctx.script.as(ledgerCastInfo(who, ctx))(key, face, extra);
}

/** A cast speaker as the script speaks them: a proper name, or the species' display name. */
function ledgerCastInfo(who: LedgerCast, ctx: LedgerReplayContext): StorySpeakerInfo {
    return {
        species: who.species,
        dexNo: who.dexNo,
        name: who.name ?? ctx.speciesName(who.species),
        ...(who.variant ? { variant: who.variant } : {}),
    };
}
