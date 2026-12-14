/**
 * The scene ledger's scripts (R86): the story's screenplay
 * (`story-script-catalog.ts`) as the replay data `story/lib/scene-ledger.ts`
 * reads, keyed by the beat each scene writes.
 *
 * What a player replays is what was SAID, so:
 * - a scene with no beat (a revisit, an off-story Keeper, the guardian
 *   template) is not here: the ledger lists beats. A story run's boss floor
 *   joins the beat its win plays (`ledgerBeat`);
 * - a planned scene is not here: it has no lines;
 * - a stage direction is dropped (it is English for the story browser);
 * - a variant the save can answer (`test`) stays, both sides, for the replay
 *   to pick; one only a person can read (`condition` alone: "by input
 *   device", "at the desk afterwards") is dropped, both sides;
 * - several scenes writing one beat (the awakening is the cold open and the
 *   beach) play one after another, in catalog order.
 *
 * Speakers resolve to a portrait: the hero, the Partner, the narrator, the
 * scene's own cast (`ScriptLine.cast`), a voice with no face (`ScriptLine.voice`,
 * the "?" portrait), a species by its registry name, or a chorus
 * (`ScriptLine.chorus`) of any of those but the narrator and a voice.
 * A proper name the registry does not know is in `NAMED_SPEAKERS`;
 * `scene-ledger-scripts.spec.ts` fails a speaker that resolves to nothing.
 */
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import type { LedgerCast, LedgerCondition, LedgerEntry, LedgerSpeaker, SceneLedgerScripts } from '../../../story/lib/scene-ledger';
import type { KeeperCondition } from '../../../dungeon/scenes/keeper-scene';
import { isScriptChoice, isScriptConditional, isScriptLine, STORY_SCRIPT } from './story-script-catalog';
import type { ScriptCast, ScriptChorusMember, ScriptEntry, ScriptScene, ScriptSection, ScriptSpeaker } from './story-script-catalog';

/** Speakers named by something other than their species ('Chime' is a Chimecho). */
const NAMED_SPEAKERS: Readonly<Record<string, string>> = {
    Chime: 'Chimecho',
};

const PLAIN_SPEAKERS = ['hero', 'partner', 'narrator'] as const;

/** A speaker as a portrait: null when nothing resolves it. */
export function ledgerSpeaker(speaker: ScriptSpeaker, cast?: ScriptCast, voice?: string): LedgerSpeaker | null {
    const plain = PLAIN_SPEAKERS.find(id => id === speaker);
    if (plain) return plain;
    if (voice) return { voice };
    if (cast) {
        return {
            species: cast.species,
            dexNo: cast.dexNo,
            ...(cast.name ? { name: cast.name } : {}),
            ...(cast.variant ? { variant: cast.variant } : {}),
        };
    }
    const named = NAMED_SPEAKERS[speaker];
    const species = getPMDSpecies(named ?? speaker);
    if (!species || species.num <= 0) return null;
    const out: LedgerCast = { species: species.name, dexNo: species.num };
    return named ? { ...out, name: speaker } : out;
}

/**
 * A chorus as the replay draws it: each member that has a face. The
 * narrator, a faceless voice and a name nothing resolves drop out of the
 * row; a chorus left with nobody is said as narration. Null for that.
 */
export function ledgerChorus(members: readonly ScriptChorusMember[]): LedgerSpeaker | null {
    const faces = members.flatMap(member => {
        const who = ledgerSpeaker(member.speaker, member.cast);
        return who === 'hero' || who === 'partner' || (who !== null && typeof who === 'object' && 'dexNo' in who) ? [who] : [];
    });
    return faces.length ? { chorus: faces } : null;
}

function withParams(
    own: Readonly<Record<string, string>> | undefined,
    scene: Readonly<Record<string, string>> | undefined,
): { params?: Readonly<Record<string, string>> } {
    if (!own && !scene) return {};
    return { params: { ...scene, ...own } };
}

function convert(entries: readonly ScriptEntry[], sceneParams: Readonly<Record<string, string>> | undefined): LedgerEntry[] {
    const out: LedgerEntry[] = [];
    for (const entry of entries) {
        if (isScriptChoice(entry)) {
            out.push({
                kind: 'choice',
                choiceId: entry.choiceId,
                promptKey: entry.promptKey,
                who: ledgerSpeaker(entry.speaker ?? 'narrator') ?? 'narrator',
                ...withParams(undefined, sceneParams),
                options: entry.options.map(option => ({
                    id: option.id,
                    labelKey: option.key,
                    replies: convert(option.replies, sceneParams),
                })),
            });
        } else if (isScriptConditional(entry)) {
            if (!entry.test) continue;
            out.push({
                kind: 'branch',
                when: ledgerCondition(entry.test),
                then: convert(entry.entries, sceneParams),
                ...(entry.otherwise?.length ? { otherwise: convert(entry.otherwise, sceneParams) } : {}),
            });
        } else if (isScriptLine(entry)) {
            out.push({
                kind: 'line',
                who: (entry.chorus ? ledgerChorus(entry.chorus) : ledgerSpeaker(entry.speaker, entry.cast, entry.voice)) ?? 'narrator',
                key: entry.key,
                ...(entry.emotion ? { emotion: entry.emotion } : {}),
                ...(entry.thought ? { thought: true as const } : {}),
                ...withParams(entry.params, sceneParams),
            });
        }
    }
    return out;
}

/**
 * One scene's lines, choices and save-readable variants, as the ledger
 * replays them. The player's scene packs read the same conversion
 * (`player-stories/lib/catalog-to-pack.ts`, doc 90 §1.6), so a pack made from
 * a scene holds exactly the lines the ledger replays.
 */
export function sceneLedgerEntries(scene: ScriptScene): LedgerEntry[] {
    return convert(scene.entries, scene.params);
}

/** Every built scene that writes a beat, converted, keyed by beat id. */
export function sceneLedgerScripts(sections: readonly ScriptSection[] = STORY_SCRIPT): SceneLedgerScripts {
    const scripts = new Map<string, LedgerEntry[]>();
    for (const scene of sections.flatMap(section => section.scenes)) {
        const beatId = scene.beatId ?? scene.ledgerBeat;
        if (!beatId || scene.status === 'planned') continue;
        const entries = sceneLedgerEntries(scene);
        if (!entries.length) continue;
        scripts.set(beatId, [...(scripts.get(beatId) ?? []), ...entries]);
    }
    return scripts;
}

/**
 * A Keeper condition as the replay reads the save. A story guest's presence
 * on the floor (`{ guest }`) is gone once the run is: the save keeps its
 * join flag, which every guest who was there to hear the lines set.
 */
function ledgerCondition(condition: KeeperCondition): LedgerCondition {
    if ('guest' in condition) return { flag: condition.guest };
    if ('all' in condition) return { all: condition.all.map(ledgerCondition) };
    if ('not' in condition) return { not: ledgerCondition(condition.not) };
    return condition;
}
