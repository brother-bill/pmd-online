/**
 * The story as a screenplay, for the story browser's Script tab (owner,
 * 2026-11-03: "The pmd online dev story board should be able to showcase the
 * entire story for me from start to finish").
 *
 * Every scene in story order: who says which i18n key, the choices and their
 * replies, and the lines only some saves hear. The reader resolves the keys
 * through the live pack, so this file never holds a sentence, and a key the
 * pack lacks renders as the raw key instead of a blank.
 *
 * Where it comes from:
 * - The bespoke scenes (beach, tutorial, Team Alakazam, the guild, the
 *   square, Articuno, Moltres, Mewtwo, Mew's quiz, Lugia, the bell, the
 *   board) are transcribed from their scene files, in the order those files
 *   say them. Key tables the scenes already export (`TUTORIAL_LINES`,
 *   `TUTORIAL_TIPS`, `MEW_QUESTIONS`) are imported, not copied.
 * - Every Keeper scene (Zapdos, Raikou, Entei, Suicune, Mew's fight outro,
 *   every revisit) is CONVERTED from its `KeeperSceneSpec` in
 *   `keeper-scenes.act1.ts`, so a line added there shows up here.
 * - `story-script-catalog.spec.ts` holds every key named here to en.json.
 *
 * Extending it: a later act appends a `ScriptSection` to `STORY_SCRIPT`. A
 * scene that is planned but not built is listed with `status: 'planned'`,
 * a `synopsis` and no entries.
 *
 * The titles, places, conditions and stage directions are English inline,
 * for the story browser. Players never read them: the Team Log's scene
 * ledger (R86, `scene-ledger-scripts.ts` beside this file) replays a
 * scene's LINES from here, with the emotion, the cast and the structured
 * condition (`test`) each one carries. That is why the catalog lives in
 * `town`, the lowest feature that may import every scene file, and not in
 * `dev-tools`. Pure: no Angular.
 */
import type {
    KeeperActorId,
    KeeperBeat,
    KeeperBlock,
    KeeperChoice,
    KeeperCondition,
    KeeperLine,
    KeeperSceneSpec,
    KeeperShadeDirection,
    KeeperSilhouette,
    KeeperStagingDirection,
    KeeperWaveBreak,
} from '../../../dungeon/scenes/keeper-scene';
import { isChainDirection, isKeeperDirection, isKeeperStagingDirection, isKeeperVariant, KEEPER_FIRE_OFFSET, KEEPER_PROMPT_OPTION, keeperCastMember, type KeeperChainsDirection } from '../../../dungeon/scenes/keeper-scene';
import { isFaceLead } from '../../../dungeon/scenes/floor-staging';
import type { PortraitCoat } from '../../../../shared/lib/portraits/portrait-face';
import type { LegendRingLook } from '../../../../shared/lib/cutscene-stage/legend-rings';
import {
    ACT1_KEEPER_SCENES,
    ENTEI_FIRST,
    MEW_AHEAD,
    MEW_FIGHT_OUTRO,
    MEWTWO_HEARD,
    MEWTWO_PAYOFF,
    RAIKOU_FIRST,
    SUICUNE_FIRST,
    ZAPDOS_FIRST,
} from '../../../dungeon/scenes/keeper-scenes.act1';
import { MEW_QUESTIONS, mewQuestionKey } from '../../../dungeon/scenes/mew-encounter';
import { BIDOOF_GUARDIAN_VOICE, GUARDIAN_NOTE_SLOTS, GUARDIAN_VOICES, guardianLineKey } from '../../../dungeon/config/guardian-voices.config';
import type { BoundGuardianVoice, GuardianTemplateSlot, GuardianVoice } from '../../../dungeon/config/guardian-voices.config';
import { TUTORIAL_LINES, TUTORIAL_TIPS } from '../../../story/config/tutorial-lines';
import { ACT1_DESK_LEADS, ACT1_LEADS, ACT1_TINY_WOODS_LEAD } from '../../../story/config/act1-leads.config';
import { TUTORIAL_JOURNAL_CHOICE_KEYS, tutorialCast } from '../../../story/config/tutorial.config';
import { RETURN_TO_SENDER_QUEST_IDS, STORY_QUESTS } from '../../../story/config/story-quests';
import { STORY_GUESTS } from '../../../dungeon/scenes/story-guests';
import { CHIME_NAME, CHIMECHO, JIRACHI_WEEK_LINES } from '../../scenes/hub-world/jirachi-week-cutscene';
import { ACT2_SQUARE_CAST, ACT2_SQUARE_LINES, RASCAL_CHASE_CHOICE } from '../../scenes/hub-world/act2-square-cutscenes';
import { ACT2_LANDING_CAST, ACT2_LANDING_LINES } from '../../scenes/district/act2-landing-cutscenes';
import { ACT2_CAFE_CAST, ACT2_CAFE_LINES, CAFE_DANCE_LINE } from '../../scenes/district/act2-cafe-cutscene';
import {
    GROUNDS_TOUR_STOPS,
    GUILD_DESK_NEWS,
    GUILD_TOUR_CHOICE,
    SQUARE_TOUR_STOPS,
    groundsStopLine,
    type GroundsTourPlace,
} from '../../scenes/district/guild-tour-cutscene';
import { GUILD_STAIRS_LIT_LINE } from '../../scenes/hub-world/team-alakazam-cutscene';
import type { SceneCastMember, SceneLine } from '../../../story/scenes/story-staging';
import type { StoryMapCue, StoryMapPlace, StoryMapView } from '../story-map/story-map';
import { STORY_MAP_STEPS } from '../story-map/story-map-views';
import {
    AZELF_FIRST,
    AZELF_REVISIT,
    CELEBI_FIRST,
    CELEBI_REVISIT,
    GROUDON_FIRST,
    GROUDON_REVISIT,
    HO_OH_FIRST,
    HO_OH_REVISIT,
    JIRACHI_REVISIT,
    JIRACHI_WISH_CAVE,
    KYOGRE_FIRST,
    KYOGRE_REVISIT,
    LATIAS_FIRST,
    LATIAS_REVISIT,
    LATIOS_FIRST,
    LATIOS_REVISIT,
    MESPRIT_FIRST,
    MESPRIT_REVISIT,
    RAYQUAZA_FIRST,
    RAYQUAZA_REVISIT,
    TEAM_RASCAL_CHASE,
    UXIE_FIRST,
    UXIE_REVISIT,
    ACT2_KEEPER_SCENES,
} from '../../../dungeon/scenes/keeper-scenes.act2';
import {
    CHIME_GUEST,
    CHIME_SKY_TOWER_GUEST,
    isStoryGuestLine,
    JIRACHI_GUEST,
    TYRANITAR_CHASM_GUEST,
    TYRANITAR_ROCK_PATH_GUEST,
    type StoryGuestBeat,
    type StoryGuestDef,
} from '../../../dungeon/scenes/story-guests';
import { ACT2_SHORE_CAST, ACT2_SHORE_LINES } from '../../scenes/hub-world/act2-shore-cutscenes';
import { ACT2_WELL_LINES, WELL_REPLY_CHOICE } from '../../scenes/hub-world/act2-well-cutscene';
import {
    ACT2_FESTIVAL_CAST,
    ACT2_FESTIVAL_LINES,
    ACT2_FESTIVAL_WAVES,
    BLANK_LANTERN_CHOICE,
} from '../../scenes/district/act2-festival-cutscene';
import { ACT2_DINNER_CAST, ACT2_DINNER_LINES, DINNER_DANCE_LINE } from '../../scenes/hub-world/act2-kecleon-dinner';
import { ACT2_SALTLIGHT_EPILOGUE_CAST, ACT2_SALTLIGHT_EPILOGUE_LINES } from '../../scenes/district/act2-saltlight-epilogue';
import { KECLEON_DINNER_BEAT, MEWTWO_PAYOFF_BEAT, SALTLIGHT_EPILOGUE_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID } from '../../../story/config/story-runs.config';
import {
    ARCEUS_FIRST,
    ARCEUS_REVISIT,
    CHIME_BELL,
    CORSOLA_BOUND,
    CRESSELIA_FIRST,
    JIRACHI_DREAMING,
    JIRACHI_PARTNER_WAVE_KEY,
    PACHIRISU_BOUND,
    WINGULL_BOUND,
    CRESSELIA_REVISIT,
    DARKRAI_FIRST,
    DARKRAI_REVISIT,
    DIALGA_FIRST,
    DIALGA_REVISIT,
    GIRATINA_FIRST,
    GIRATINA_REVISIT,
    KYUREM_FIRST,
    KYUREM_REVISIT,
    PALKIA_FIRST,
    PALKIA_REVISIT,
    PHIONE_FIRST,
    PHIONE_REVISIT,
    REGIGIGAS_FIRST,
    REGIGIGAS_REVISIT,
    RESHIRAM_FIRST,
    RESHIRAM_REVISIT,
    SHAYMIN_FIRST,
    SHAYMIN_REVISIT,
    ZEKROM_FIRST,
    ZEKROM_REVISIT,
    ACT3_KEEPER_SCENES,
} from '../../../dungeon/scenes/keeper-scenes.act3';
import { ACT3_NORTH_CAST, ACT3_NORTH_LINES, ALAKAZAM_CHARTER_CHOICE } from '../../scenes/hub-world/act3-north-cutscenes';
import { ACT4_RETURN_VOICE_CAST, ACT4_SQUARE_CAST, ACT4_SQUARE_LINES, CHIME_POST_CHOICE, ACT4_SQUARE_VOICES, EVENSONG_DANCE_LINE, RETURN_CROSSING_CHOICE } from '../../scenes/hub-world/act4-square-cutscenes';
import { ACT4_FESTIVAL_DANCE_LINES, ACT4_FESTIVAL_LINES, ACT4_FESTIVAL_SPEAKERS } from '../../scenes/district/act4-festival-cutscene';
import { CHALK_STAR_LINES } from '../../scenes/hub-world/square-chalk-star';
import {
    CALYREX_FIRST,
    CALYREX_REVISIT,
    ENAMORUS_FIRST,
    ENAMORUS_REVISIT,
    FEZANDIPITI_FIRST,
    FEZANDIPITI_REVISIT,
    MUNKIDORI_FIRST,
    MUNKIDORI_REVISIT,
    OGERPON_FIRST,
    OGERPON_REVISIT,
    OKIDOGI_FIRST,
    OKIDOGI_REVISIT,
    TERAPAGOS_FIRST,
    TERAPAGOS_REVISIT,
    PECHARUNT_FIRST,
    PECHARUNT_REVISIT,
    DARKRAI_MOUTH,
    CHIME_LOST_AND_FOUND,
    ACT4_KEEPER_SCENES,
} from '../../../dungeon/scenes/keeper-scenes.act4';
import {
    ACT3_SQUARE_CAST,
    ACT3_SQUARE_LINES,
    CHIME_CLIMB_CHOICE,
    NIB_NICKNAME_CHOICE,
    REFUSAL_CHOICE,
    REFUSAL_WELL_LINES,
} from '../../scenes/hub-world/act3-square-cutscenes';
import { ACT3_SOUL_DEW_CAST, ACT3_SOUL_DEW_LINES, SOUL_DEW_BEAT } from '../../scenes/district/act3-soul-dew-cutscene';
import type { JirachiLine } from '../../scenes/hub-world/jirachi-week-cutscene';

// ─── the shape ───

/** Who says a line: the hero, the Partner, the narrator, or a species by its registry name ('Alakazam'). */
export type ScriptSpeaker = 'hero' | 'partner' | 'narrator' | (string & {});

/** A speaker who is neither the hero nor the Partner, as a portrait needs them. */
export interface ScriptCast {
    species: string;
    dexNo: number;
    /** A proper name ('Nib'); the species' display name otherwise. */
    name?: string;
    /** A fixed coat (the purple TM Kecleon's '0001'), as the scene's portrait wears it. */
    variant?: PortraitCoat;
}

/** One voice of a chorus (`ScriptLine.chorus`): who, named as a lone line names them, and their face. */
export interface ScriptChorusMember {
    speaker: ScriptSpeaker;
    cast?: ScriptCast;
}

/** What the reader calls a chorus line's speaker (`StoryLine.chorus`): the box's own name for it, `story.box.chorus`. */
export const SCRIPT_CHORUS_SPEAKER = 'Everyone';

/** One box of dialog, or (`bubble`) a line said in an overhead speech bubble instead. */
export interface ScriptLine {
    speaker: ScriptSpeaker;
    key: string;
    /** The portrait the scene shows (`Happy`, `Sad`, …); `Normal` when absent. */
    emotion?: string;
    /** Who `speaker` names, when the scene file says (a cast table, a Keeper's cast). */
    cast?: ScriptCast;
    /** A voice with no single face (`StoryScript.voice`): the i18n key of the name the box shows. */
    voice?: string;
    /** Params beside the cast's (`player`, `partner`), e.g. `{ rank: 'Normal' }`. */
    params?: Readonly<Record<string, string>>;
    /** Said over the speaker's head on the map, never in the dialog box (A2-4b's crowd). */
    bubble?: true;
    /** Thought, not said (`StoryLine.thought`, doc 14 §4a): the hero's own mind. */
    thought?: true;
    /**
     * Said in unison by all of these (`StoryLine.chorus`, doc 71 §7): one
     * box, every face in a row, the name "Everyone"
     * (`SCRIPT_CHORUS_SPEAKER`). Everyone who COULD be on stage; a scene
     * whose stage depends on the save says so in a condition or direction.
     */
    chorus?: readonly ScriptChorusMember[];
}

/** One answer of a choice: its recorded value, its label key, and what it gets back. */
export interface ScriptOption {
    id: string;
    key: string;
    replies: readonly ScriptEntry[];
}

/** A choice: the prompt line, then each option with its replies. */
export interface ScriptChoice {
    choiceId: string;
    promptKey: string;
    /** Who asks; the narrator when absent. */
    speaker?: ScriptSpeaker;
    options: readonly ScriptOption[];
}

/** Lines only some saves hear, with a human-readable condition. */
export interface ScriptConditional {
    condition: string;
    /**
     * The same condition as the save can answer it (a Keeper variant's
     * `when`). Absent: only a person can read it, so the scene ledger, which
     * replays what THIS save heard, leaves both sides out.
     */
    test?: KeeperCondition;
    entries: readonly ScriptEntry[];
    /** What the other saves hear instead, if anything. */
    otherwise?: readonly ScriptEntry[];
}

/** A stage direction: what happens between lines, in plain English. */
export interface ScriptDirection {
    direction: string;
}

export type ScriptEntry = ScriptLine | ScriptChoice | ScriptConditional | ScriptDirection;

export interface ScriptScene {
    /** Stable: what the reader's anchors and specs key on. */
    id: string;
    title: string;
    /** Where and when it plays, one line. */
    where: string;
    /** The beat the scene writes, if any: the reader's jump goes to the point that records it. */
    beatId?: string;
    /** The dungeon whose boss floor plays it, when no beat does: the jump goes to that boss point. */
    dungeonId?: string;
    /**
     * The beat this scene is the replay of in the Team Log's scene ledger,
     * when the scene does not write `beatId` itself (a story run's boss
     * floor, whose win plays the beat). The reader's jump ignores it.
     */
    ledgerBeat?: string;
    /** Params every line of the scene gets (a guardian's `species`). */
    params?: Readonly<Record<string, string>>;
    /** 'planned': listed with a synopsis, no entries yet. Built when absent. */
    status?: 'built' | 'planned';
    synopsis?: string;
    entries: readonly ScriptEntry[];
}

export interface ScriptSection {
    id: string;
    title: string;
    scenes: readonly ScriptScene[];
}

export function isScriptLine(entry: ScriptEntry): entry is ScriptLine {
    return 'key' in entry && 'speaker' in entry;
}

export function isScriptChoice(entry: ScriptEntry): entry is ScriptChoice {
    return 'choiceId' in entry;
}

export function isScriptConditional(entry: ScriptEntry): entry is ScriptConditional {
    return 'condition' in entry;
}

/**
 * A choice option's label key, as the story box resolves it: an option that
 * is itself a `story.*` key labels itself (Mew's offer), any other reads
 * `<promptKey>-opt.<option>` (`StoryScript.choice`, `boss-floor.ts`).
 */
export function optionLabelKey(promptKey: string, option: string): string {
    return option.startsWith('story.') ? option : `${promptKey}-opt.${option}`;
}

// ─── small builders ───

const hero = (key: string): ScriptLine => ({ speaker: 'hero', key });
const partner = (key: string): ScriptLine => ({ speaker: 'partner', key });
const narrator = (key: string): ScriptLine => ({ speaker: 'narrator', key });
const as = (species: string) => (key: string): ScriptLine => ({ speaker: species, key });
const stage = (direction: string): ScriptDirection => ({ direction });
const when = (condition: string, entries: ScriptEntry[], otherwise?: ScriptEntry[]): ScriptConditional => ({
    condition,
    entries,
    ...(otherwise ? { otherwise } : {}),
});
const choice = (
    choiceId: string,
    promptKey: string,
    options: Record<string, ScriptEntry[]>,
    speaker?: ScriptSpeaker,
): ScriptChoice => ({
    choiceId,
    promptKey,
    ...(speaker ? { speaker } : {}),
    options: Object.entries(options).map(([id, replies]) => ({ id, key: optionLabelKey(promptKey, id), replies })),
});

/** The square's tour stops (station keys), as the Script tab names them. */
const SQUARE_TOUR_STOP_NAMES: Readonly<Record<string, string>> = {
    shop: 'Kecleon shop',
    bank: "Persian's bank",
    board: 'job board',
    gate: 'dungeon gate',
    stairs: "guild's stairs east of Ampharos's shop",
};

/** The Guild Grounds' tour stops, as the Script tab names them. */
const GROUNDS_TOUR_PLACE_NAMES: Readonly<Record<GroundsTourPlace, string>> = {
    cafe: "Spinda's Café",
    dojo: "Marowak's dojo",
    colosseum: 'Colosseum',
    yard: 'Play Yard',
};

/** 'lightning-field' → 'Lightning Field'. */
function dungeonName(id: string): string {
    return id
        .split('-')
        .map(word => (word === 'mt' ? 'Mt.' : word.charAt(0).toUpperCase() + word.slice(1)))
        .join(' ');
}

// ─── Keeper specs → entries ───

/** How a recorded choice reads in the reader, where a plain "you chose X" would say less. */
const CHOICE_WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    'mt-blaze-quarrel': {
        zapdos: 'if you sided with Zapdos on Mt. Blaze',
        moltres: 'if you sided with Moltres on Mt. Blaze',
    },
    'shore-side': {
        sea: "if you told the first of Kyogre and Groudon you were on the sea's side",
        land: "if you told the first of Kyogre and Groudon you were on the land's side",
        sand: "if you told the first of Kyogre and Groudon you were on the sand's side",
    },
};

/** A Keeper condition, as one line a person reads. */
export function describeKeeperCondition(condition: KeeperCondition): string {
    if ('all' in condition) return condition.all.map(describeKeeperCondition).join(', and ');
    if ('not' in condition) {
        const inner = condition.not;
        const parts = 'all' in inner ? inner.all : [inner];
        const said = parts.map(part => describeKeeperCondition(part).replace(/^if /, ''));
        return said.length > 1 ? `unless all of these: ${said.join('; ')}` : `unless ${said[0]}`;
    }
    if ('choice' in condition) {
        return CHOICE_WORDS[condition.choice]?.[condition.is] ?? `if you answered "${condition.is}" to ${condition.choice}`;
    }
    if ('flag' in condition) {
        const quest = STORY_QUESTS.find(q => q.setsFlags.includes(condition.flag));
        return quest ? `if you finished the quest "${quest.titleKey}" (${condition.flag})` : `if the save has the flag ${condition.flag}`;
    }
    if ('beat' in condition) return `if the beat ${condition.beat} has played`;
    if ('guest' in condition) {
        const guest = STORY_GUESTS.find(candidate => candidate.flag === condition.guest);
        const where = guest ? ` (${dungeonName(guest.dungeonId)})` : '';
        return `if ${guest?.name ?? 'the story guest'} came with you${where} and is still on its feet here (${condition.guest})`;
    }
    return `if you have already cleared ${dungeonName(condition.cleared)}`;
}

/** Who says a Keeper line, as the reader names them: a cast member by its name or species. */
function keeperSpeakerName(spec: KeeperSceneSpec, who: KeeperLine['who'], keeper: string): ScriptSpeaker {
    if (who === 'keeper') return keeper;
    const member = keeperCastMember(spec, who);
    if (member) return member.name ?? member.species;
    return who;
}

function keeperBeat(spec: KeeperSceneSpec, entry: KeeperBeat, keeper: string): ScriptEntry {
    if (!isKeeperDirection(entry)) {
        const member = keeperCastMember(spec, entry.who);
        return {
            speaker: keeperSpeakerName(spec, entry.who, keeper),
            key: entry.key,
            ...(entry.emotion ? { emotion: entry.emotion } : {}),
            ...(entry.thought ? { thought: true as const } : {}),
            ...(member ? { cast: { species: member.species, dexNo: member.dexNo, ...(member.name ? { name: member.name } : {}) } } : {}),
        };
    }
    if ('black' in entry) {
        if (!entry.black) return stage('The scene comes back.');
        if (entry.memory) return stage('Black screen, held as a stage for remembered shapes.');
        return stage(entry.backdrop ? `Black screen, the ${entry.backdrop} painting in it.` : 'Black screen.');
    }
    if ('silhouette' in entry) return stage(silhouetteWords(entry.silhouette));
    if ('shade' in entry) return stage(shadeWords(entry));
    if ('ascend' in entry) return stage('The hero goes white, shrinks into a small light and rises up out of sight, shedding twinkles, and is gone (a fade under Reduce motion).');
    if ('sky' in entry) return stage(entry.sky === 'wells' ? 'The camera tilts up: a night sky full of small lit well mouths, flickering (still under Reduce motion). Online, a few of them pulse, one for each player playing now, up to a handful.' : entry.sky === 'yours' ? 'One small light, low on the horizon, pulses brighter: yours.' : 'The camera comes back down from the sky.');
    if ('prop' in entry) return stage(`Prop: ${entry.prop}${entry.at === 'hero' ? ', over the hero' : ''}.`);
    if ('cameo' in entry) return stage(`${entry.cameo.species} appears in the painting.`);
    if ('pause' in entry) return stage(`A silence, ${Math.round(entry.pause / 1000)} seconds, no box.`);
    if ('white' in entry) return stage(entry.white ? 'The light goes white.' : 'The light comes back.');
    if ('music' in entry) return stage(entry.music ? `Music: ${entry.music.split('/').pop()}.` : 'The music fades out.');
    if ('sfx' in entry) return stage(`Sound: ${entry.sfx}.`);
    if ('chains' in entry) return stage(keeperChainsWords(spec, entry, keeper));
    if ('fire' in entry) {
        if (entry.fire === 'out') return stage('The fire dies down to a cold ring of ash.');
        const at = entry.at ?? KEEPER_FIRE_OFFSET;
        return stage(`A fire burns ${keeperOffsetWords(at, keeper)}, and stays lit.`);
    }
    if ('hoard' in entry) {
        if (entry.hoard === 'hang') return stage('Everything ever taken hangs in the dark above the room on threads, like wind chimes: a front door, paper lanterns, a spoon-shaped light, a music box. They sway (held still under Reduce motion). Nothing rings.');
        return stage('Everything hanging lifts, slowly, one thing after another, up and out of sight, as a sweep of motes rises through the room (under Reduce motion, they fade where they hang).');
    }
    if ('credits' in entry) return stage(creditsWords(entry.credits.vows.map(vow => vow.id)));
    if ('prompt' in entry) {
        return {
            choiceId: '(one option, recorded nowhere)',
            promptKey: entry.prompt,
            speaker: keeper,
            options: [{ id: KEEPER_PROMPT_OPTION, key: optionLabelKey(entry.prompt, KEEPER_PROMPT_OPTION), replies: [] }],
        };
    }
    if (isKeeperStagingDirection(entry)) return stage(keeperStaging(spec, entry, keeper));
    const id = 'enter' in entry ? entry.enter : entry.leave;
    const name = keeperActorName(spec, id, keeper);
    // A shadow (KeeperCastMember.silhouette) is seen, not met: it shows and fades.
    const shadow = spec.cast?.find(member => member.id === id && member.silhouette);
    if (shadow) return stage('enter' in entry ? `${name} shows in the dark (the ${shadow.species} sprite, tinted black).` : `${name} fades.`);
    return stage('enter' in entry ? `${name} arrives.` : `${name} is gone.`);
}

/** A `{ credits }` as the stage direction a reader sees; its lines follow it (`keeperBeats`). */
function creditsWords(vows: readonly string[]): string {
    return (
        'The credits roll, over the painting (a dialog the player can pause and close; under Reduce motion it pages): ' +
        "the game's title; each finished act card's three moments, each a still on its scene's painting; " +
        `the vows in the player's own answers (${vows.join(', ')}); then the name list. ` +
        'Between the blocks, as subtitles:'
    );
}

/** A Keeper beat as the reader's entries: one, or a `{ credits }` and the lines said between its blocks. */
function keeperBeats(spec: KeeperSceneSpec, entry: KeeperBeat, keeper: string): ScriptEntry[] {
    const beat = keeperBeat(spec, entry, keeper);
    if (!isKeeperDirection(entry) || !('credits' in entry)) return [beat];
    return [beat, ...entry.credits.between.map(line => keeperBeat(spec, line, keeper))];
}

/** A `{ chains }` (`keeper-chains.ts`) as the stage direction a reader sees. */
function keeperChainsWords(spec: KeeperSceneSpec, entry: KeeperChainsDirection, keeper: string): string {
    // Mid-sentence: "the Partner", not "The Partner".
    const name = (id: string) => keeperActorName(spec, id, keeper).replace(/^The /, 'the ');
    const who = entry.chains === 'all' ? 'every chain' : `the chain on ${name(entry.chains)}`;
    if (entry.state === 'release') return `${who[0].toUpperCase()}${who.slice(1)} lets go: the links fall and fade.`;
    if (entry.chains !== 'all' && (entry.from !== undefined || entry.joint !== undefined || !entry.state)) {
        const from = entry.from ?? 'keeper';
        const source = isChainDirection(from) ? `out of sight (${from})` : name(from);
        const part = entry.joint === 'neck' ? 'neck' : 'hands';
        const how = entry.reach === false ? 'already there' : 'reaching out link by link';
        const state = entry.state && entry.state !== 'slack' ? `, ${entry.state}` : '';
        return `Chains of purple light from ${source} to ${name(entry.chains)}'s ${part}, ${how}${state}.`;
    }
    const words = { slack: 'goes slack', taut: 'pulls taut and bites', loosened: 'goes slack by one link' } as const;
    const state = entry.state ?? 'slack';
    return `${who[0].toUpperCase()}${who.slice(1)} ${words[state]}.`;
}

/** A `{ silhouette }` (`keeper-memory.ts`) as the stage direction a reader sees. */
function silhouetteWords(figure: KeeperSilhouette): string {
    const shape = figure.shape === 'hero' ? "the hero's shape" : "the Partner's shape";
    const size = (figure.scale ?? 1) > 1 ? ', larger' : (figure.scale ?? 1) < 1 ? ', small and far off' : '';
    const light = figure.light === 'lamp' ? ', backlit by lamplight' : figure.light === 'moon' ? ', in a cool night light' : '';
    return `A silhouette (${figure.id}): ${shape}${size}${light}, no face.`;
}

/** A `{ shade }` as the stage direction a reader sees. */
function shadeWords(entry: KeeperShadeDirection): string {
    if (entry.out) return `The silhouette (${entry.shade}) fades away.`;
    if (entry.to) return `The silhouette (${entry.shade}) walks toward the far light.`;
    if (entry.dance) return `The silhouette (${entry.shade}) does the little dance: a two-step wiggle and a hop.`;
    return `The silhouette (${entry.shade}) does the little dance in place (${entry.hop ?? 1} hops).`;
}

/** Who a direction names, as the reader says it: the Keeper by its name, a cast member by its name or species. */
function keeperActorName(spec: KeeperSceneSpec, id: KeeperActorId, keeper: string): string {
    if (id === 'keeper') return keeper;
    if (id === 'hero') return 'The hero';
    if (id === 'partner') return 'The Partner';
    const member = spec.cast?.find(candidate => candidate.id === id);
    return member?.name ?? member?.species ?? id;
}

/** A tile offset from the Keeper's own tile, in words ("2 left and 1 down of the Keeper"). */
function keeperOffsetWords(to: { x: number; y: number }, keeper: string): string {
    const parts = [
        to.x ? `${Math.abs(to.x)} ${to.x < 0 ? 'left' : 'right'}` : '',
        to.y ? `${Math.abs(to.y)} ${to.y < 0 ? 'up' : 'down'}` : '',
    ].filter(Boolean);
    return parts.length ? `${parts.join(' and ')} of ${keeper}` : `${keeper}'s own tile`;
}

/** A `{ rings }` look (`legend-rings.ts`) as the stage direction a reader sees. */
function legendRingWords(look: LegendRingLook, who: string): string {
    if (look === 'sea') return `${who} surges: rings of sea spread across the floor.`;
    if (look === 'magma') return `${who} roars: rings of heat spread across the floor.`;
    return `Lightning down the sky behind ${who}, and a shockwave.`;
}

/** A staging direction (`KeeperStagingDirection`) as the stage direction a reader sees. */
function keeperStaging(spec: KeeperSceneSpec, entry: KeeperStagingDirection, keeper: string): string {
    return stagingWords(entry, id => keeperActorName(spec, id, keeper));
}

/** A staging direction in words, each body named by `who` (`who('keeper')` is what a walk's offset is from). */
function stagingWords(entry: KeeperStagingDirection, who: (id: KeeperActorId) => string): string {
    if ('walk' in entry) return `${who(entry.walk)} walks to ${keeperOffsetWords(entry.to, who('keeper'))}.`;
    if ('face' in entry) return `${who(entry.face)} turns ${isFaceLead(entry.to) ? `to ${who(entry.to)}` : entry.to}.`;
    if ('emote' in entry) return `${who(entry.emote)}: ${entry.glyph}`;
    if ('pan' in entry) return `The camera pans to ${who(entry.pan)}.`;
    if ('shake' in entry) return entry.shake === 'heavy' ? 'The ground shakes hard.' : 'The ground shakes.';
    if ('flash' in entry) return entry.flash === 2 ? 'Two white flashes.' : 'A white flash.';
    if ('rings' in entry) return legendRingWords(entry.rings, who(entry.on ?? 'keeper'));
    if ('dance' in entry) return `${who(entry.dance)} does the little dance.`;
    return `${who(entry.anim)} plays ${entry.name}${entry.fallback ? ` (or ${entry.fallback})` : ''}.`;
}

function keeperBlock(spec: KeeperSceneSpec, block: KeeperBlock, keeper: string): ScriptEntry[] {
    return block.flatMap((entry): ScriptEntry[] => {
        if (!isKeeperVariant(entry)) return keeperBeats(spec, entry, keeper);
        return [{
            ...when(
                describeKeeperCondition(entry.when),
                entry.lines.flatMap(line => keeperBeats(spec, line, keeper)),
                entry.otherwise?.flatMap(line => keeperBeats(spec, line, keeper)),
            ),
            test: entry.when,
        }];
    });
}

function keeperChoice(spec: KeeperSceneSpec, asked: KeeperChoice, keeper: string): ScriptChoice {
    return {
        choiceId: asked.id,
        promptKey: asked.promptKey,
        speaker: keeperSpeakerName(spec, asked.asker ?? 'keeper', keeper),
        options: asked.options.map(option => ({
            id: option,
            key: optionLabelKey(asked.promptKey, option),
            replies: (asked.replies[option] ?? []).flatMap(line => keeperBeats(spec, line, keeper)),
        })),
    };
}

/**
 * A Keeper scene in the order `playKeeperIntro` / `playKeeperOutro` say it:
 * intro, the one choice and its reply, the challenge, the fight, the outro,
 * the outro's choice, the money line, and the aside once the Keeper has gone.
 */
export function keeperSceneEntries(spec: KeeperSceneSpec, keeper: string): ScriptEntry[] {
    const out: ScriptEntry[] = [...hidingEntries(spec, keeper), stage(`${keeper} arrives (${spec.mood}).`)];
    const present = (spec.cast ?? []).filter(member => member.present).map(member => member.name ?? member.species);
    if (present.length) out.push(stage(`With ${present.join(' and ')}.`));
    if (spec.wash === 'graypatch') out.push(stage('The arena is gray (a graypatch).'));
    out.push(...keeperBlock(spec, spec.intro, keeper));
    const ask = (asked: KeeperChoice): ScriptEntry =>
        asked.skipWhen
            ? {
                  ...when(describeKeeperCondition(asked.skipWhen), [stage('Not asked again: the other Keeper asked it.')], [
                      keeperChoice(spec, asked, keeper),
                  ]),
                  test: asked.skipWhen,
              }
            : keeperChoice(spec, asked, keeper);
    if (spec.choice) out.push(ask(spec.choice));
    out.push(...keeperBlock(spec, spec.challenge, keeper));
    if (spec.pass) out.push(stage('No fight.'));
    else if (spec.intro.length || spec.challenge.length) out.push(...fightEntries(spec));
    if (spec.wash === 'graypatch') out.push(stage('The gray lifts off the arena.'));
    out.push(...keeperBlock(spec, spec.outro, keeper));
    if (spec.outroChoice) out.push(ask(spec.outroChoice));
    if (spec.reward) out.push(narrator(spec.reward.key));
    if (spec.parting?.length) out.push(...keeperBlock(spec, spec.parting, keeper));
    if (spec.after?.length) out.push(stage(`${keeper} is gone.`), ...keeperBlock(spec, spec.after, keeper));
    if (spec.pass) out.push(stage('The floor is passed without a fight.'));
    return out;
}

/**
 * A Hiding floor (doc 71 §15 item 7): the floor without its Keeper, and
 * each peek's block as the team reaches the one before. Nothing without
 * `peeks`.
 */
function hidingEntries(spec: KeeperSceneSpec, keeper: string): ScriptEntry[] {
    const peeks = spec.peeks ?? [];
    if (peeks.length === 0) return [];
    const out: ScriptEntry[] = [stage(`A Hiding floor: ${keeper} is not on it, and the team walks it freely, following the mask.`)];
    peeks.forEach((peek, i) => {
        out.push(stage(i === 0 ? 'Peek 1: the mask bush stands on it.' : `Peek ${i} reached: its bush goes. Peek ${i + 1}: the mask bush stands on it.`));
        out.push(...keeperBlock(spec, peek, keeper));
    });
    out.push(stage(`Peek ${peeks.length} reached: its bush goes, and ${keeper} jumps out there.`));
    return out;
}

/**
 * The fight, and a `phases` boss's forme changes in it (owner R82): each
 * forme's fall, the next one standing up, and what it says then. A crew
 * fought in waves (doc 71 A4-5c): each wave's fall and its line.
 */
function fightEntries(spec: KeeperSceneSpec): ScriptEntry[] {
    const waves = spec.waveBreaks ?? [];
    if (waves.length > 0) return waveFightEntries(spec, waves);
    const changes = spec.formeChanges ?? [];
    if (changes.length === 0) return [stage('The fight.')];
    const out: ScriptEntry[] = [stage(`The fight, in formes: ${changes.length + 1} of them, one after another.`)];
    for (const change of changes) {
        out.push(stage(`A forme falls; ${change.forme} stands up on its tile at full HP.`));
        out.push(...keeperBlock(spec, change.beats, change.forme));
    }
    out.push(stage('The last forme falls.'));
    return out;
}

/** The fight in waves, one at a time: each falls, says its line, and the next stands on its tile. */
function waveFightEntries(spec: KeeperSceneSpec, waves: readonly KeeperWaveBreak[]): ScriptEntry[] {
    const out: ScriptEntry[] = [
        stage(`The fight, in ${waves.length} waves, one at a time: ${waves[0].member} stands beside the Keeper.`),
    ];
    waves.forEach((wave, i) => {
        const next = waves[i + 1];
        out.push(stage(next ? `${wave.member} falls; ${next.member} stands up on its tile.` : `${wave.member}, the last wave, falls.`));
        out.push(...keeperBlock(spec, wave.beats, wave.member));
    });
    out.push(stage('The fight ends when the Keeper and the last wave have fallen.'));
    return out;
}

/** A mochi-bound mini-boss (doc 70 §8.1): the bound line in the room, the fight, the freed line. */
function mochiEntries(spec: KeeperSceneSpec, who: string): ScriptEntry[] {
    return [
        stage(`${who} beside the stairs, a mini-boss. Said as the team reaches the room.`),
        ...keeperBlock(spec, spec.intro, who),
        stage('The fight, on the floor itself (any party member may land the blow).'),
        ...keeperBlock(spec, spec.outro, who),
    ];
}

/** Where each Act 1 Keeper lives, by its spec-name prefix (`ZAPDOS_REVISIT` → ZAPDOS). */
const KEEPER_HOMES: Readonly<Record<string, { species: string; dungeonId: string }>> = {
    ARTICUNO: { species: 'Articuno', dungeonId: 'frosty-forest' },
    ZAPDOS: { species: 'Zapdos', dungeonId: 'mt-thunder' },
    MOLTRES: { species: 'Moltres', dungeonId: 'mt-blaze' },
    MEWTWO: { species: 'Mewtwo', dungeonId: 'western-cave' },
    MEW: { species: 'Mew', dungeonId: 'buried-relic' },
    RAIKOU: { species: 'Raikou', dungeonId: 'lightning-field' },
    ENTEI: { species: 'Entei', dungeonId: 'deep-dark-crater' },
    SUICUNE: { species: 'Suicune', dungeonId: 'northwind-field' },
    LUGIA: { species: 'Lugia', dungeonId: 'surrounded-sea' },
};

/** Every `*_REVISIT` spec, in table order: a new one appears here with no edit. */
function keeperRevisitScenes(): ScriptScene[] {
    return Object.entries(ACT1_KEEPER_SCENES)
        .filter(([name]) => name.endsWith('_REVISIT'))
        .map(([name, spec]) => {
            const prefix = name.slice(0, -'_REVISIT'.length);
            const home = KEEPER_HOMES[prefix];
            const species = home?.species ?? prefix.charAt(0) + prefix.slice(1).toLowerCase();
            return {
                id: `revisit-${prefix.toLowerCase()}`,
                title: `${species}, again`,
                where: home
                    ? `${dungeonName(home.dungeonId)} boss floor, every visit after the first win (${name}).`
                    : `Every visit after the first win (${name}).`,
                ...(home ? { dungeonId: home.dungeonId } : {}),
                entries: keeperSceneEntries(spec, species),
            };
        });
}

// ─── the guardian template (boss-cutscene.ts) ───

/**
 * `playBossIntro`: the confrontation every guardian without its own scene
 * plays, in a boss's own voice when it has one (`guardianLineKey`).
 */
function guardianIntro(guardian: string, dots: number, voice: BoundGuardianVoice | null = null): ScriptEntry[] {
    const g = as(guardian);
    const line = (slot: GuardianTemplateSlot): string => guardianLineKey(slot, voice);
    return [
        stage('The team walks into an empty room. A white flash; the guardian is there.'),
        g(line('intro.1')),
        g(line('intro.2')),
        hero(line('intro.3')),
        hero(line('intro.4')),
        stage(`${guardian}: "…" (${dots} box${dots === 1 ? '' : 'es'}). The fight music starts.`),
        g(line('snap.1')),
        hero(line('snap.2')),
        hero(line('snap.3')),
        g(line('snap.4')),
        g(line('snap.5')),
        g(line('snap.6')),
        g(line('snap.7')),
        stage('The fight.'),
    ];
}

/** `playBossOutro` up to the savings: the beaten guardian comes round, and a voiced one's notes. */
function guardianOutroOpening(guardian: string, dots: number, voice: BoundGuardianVoice | null = null): ScriptEntry[] {
    const g = as(guardian);
    const line = (slot: GuardianTemplateSlot): string => guardianLineKey(slot, voice);
    const notes = GUARDIAN_NOTE_SLOTS.map(slot => guardianLineKey(slot, voice)).filter((key): key is string => key !== null);
    return [
        hero(line('outro.1')),
        stage(`${guardian}: "…" (${dots} box${dots === 1 ? '' : 'es'}).`),
        g(line('outro.2')),
        hero(line('outro.3')),
        g(line('outro.4')),
        ...notes.map(g),
    ];
}

/** The chest gag: the guardian turns into a golden chest of its life savings. */
function guardianChest(voice: BoundGuardianVoice | null = null): ScriptEntry[] {
    const line = (slot: GuardianTemplateSlot): string => guardianLineKey(slot, voice);
    return [
        stage('The guardian turns into a golden chest.'),
        narrator(line('chest.1')),
        narrator(line('chest.2')),
        narrator(line('chest.3')),
    ];
}
const GUARDIAN_CHEST = guardianChest();

// ─── Act 1: the opening ───

const { plea, room, return: thanks, rank, partyDeferral } = TUTORIAL_LINES;
const SMEARGLE = tutorialCast().parent.species;
const smeargle = as(SMEARGLE);
const child = as(tutorialCast().child.species);

const ACT1_OPENING: ScriptSection = {
    id: 'act1-opening',
    title: 'Act 1 · The beach, the tutorial and the guild',
    scenes: [
        {
            id: 'beach-cold-open',
            title: 'Cold open',
            where: 'Black screen, no music, before the beach is ever seen (beach-intro-cutscene.ts).',
            beatId: 'act1.awakening',
            entries: [
                stage('A sound, then a subtitle for it.'),
                narrator('story.act1.intro.coldopen.1'),
                narrator('story.act1.intro.coldopen.2'),
                narrator('story.act1.intro.coldopen.3'),
                narrator('story.act1.intro.coldopen.4'),
                narrator('story.act1.intro.coldopen.5'),
            ],
        },
        {
            id: 'beach-awakening',
            title: 'The awakening on the beach',
            where: 'The beach at dusk, straight after the cold open (beachIntroConversation).',
            beatId: 'act1.awakening',
            entries: [
                stage('The Partner walks along the shore and finds a body on the sand.'),
                partner('story.act1.intro.find.1'),
                partner('story.act1.intro.find.2'),
                hero('story.act1.intro.wake.1'),
                partner('story.act1.intro.wake.2'),
                stage('The hero turns to the sea.'),
                hero('story.act1.intro.awe.1'),
                partner('story.act1.intro.awe.2'),
                hero('story.act1.intro.awe.3'),
                partner('story.act1.intro.awe.4'),
                partner('story.act1.intro.who.1'),
                hero('story.act1.intro.who.2'),
                hero('story.act1.intro.who.3'),
                partner('story.act1.intro.who.4'),
                hero('story.act1.intro.who.5'),
                partner('story.act1.intro.who.6'),
                partner('story.act1.intro.names.1'),
                partner('story.act1.intro.names.2'),
                hero('story.act1.intro.names.3'),
                partner('story.act1.intro.names.4'),
                hero('story.act1.intro.names.5'),
                partner('story.act1.intro.names.6'),
            ],
        },
        {
            id: 'beach-plea',
            title: `The plea: ${SMEARGLE}'s lost child`,
            where: `The beach, straight after the names: ${SMEARGLE} runs in (beach-plea-cutscene.ts).`,
            beatId: 'act1.tutorial',
            entries: [
                smeargle(plea.parentArrival),
                smeargle(plea.parentSearch),
                smeargle(plea.parentWorry),
                smeargle(plea.parentRequest),
                partner(plea.partnerReady),
                partner(plea.partnerReassure),
                choice('tutorial-plea', plea.choice, {
                    go: [stage('Everyone runs for Tiny Woods.')],
                    no: [
                        stage('Each "no" gets the next guilt line (the third repeats), then the choice comes back.'),
                        partner(plea.refusal.partnerFirst),
                        partner(plea.refusal.partnerSecond),
                        partner(plea.refusal.partnerLast),
                        smeargle(plea.refusal.parent),
                    ],
                }),
                when('if the story box closed with no answer', [partner('story.act1.intro.leave.1'), stage('The pair walks into town instead.')]),
            ],
        },
        {
            id: 'tutorial-floors',
            title: 'Tiny Woods: the Partner coaches',
            where: 'The tutorial run through Tiny Woods; each tip plays the first time its moment comes up (tutorial-coach.ts).',
            beatId: 'act1.tutorial',
            entries: [
                stage(
                    'Before each tip the Partner turns to what it is about (the nearest enemy, the item just picked up, ' +
                        'the stairs, or the leader) and gives its glyph while the camera looks there; the camera comes ' +
                        'back once the box closes. A party run fields no Partner and shows the bare box (tutorial-tip-staging.ts).',
                ),
                partner(TUTORIAL_TIPS.turns),
                partner(TUTORIAL_TIPS['enemy-near']),
                when('by input device; {{button}} is the real control', [
                    partner(TUTORIAL_TIPS.facing.keyboard),
                    partner(TUTORIAL_TIPS.facing.gamepad),
                    partner(TUTORIAL_TIPS.facing.touch),
                ]),
                partner(TUTORIAL_TIPS.levels),
                partner(TUTORIAL_TIPS.belly),
                partner(TUTORIAL_TIPS.oran),
                partner(TUTORIAL_TIPS.reviver),
                partner(TUTORIAL_TIPS.coop),
                when('by input device; {{sprint}} and {{attack}} are the real controls', [
                    partner(TUTORIAL_TIPS.wait.keyboard),
                    partner(TUTORIAL_TIPS.wait.gamepad),
                    partner(TUTORIAL_TIPS.wait.touch),
                ]),
                {
                    choiceId: 'tutorial-journal',
                    promptKey: TUTORIAL_TIPS.journal,
                    speaker: 'partner',
                    options: [
                        { id: 'keep-going', key: TUTORIAL_JOURNAL_CHOICE_KEYS['keep-going'], replies: [] },
                        { id: 'read', key: TUTORIAL_JOURNAL_CHOICE_KEYS.read, replies: [stage('The Wiki opens.')] },
                    ],
                },
            ],
        },
        {
            id: 'tutorial-memory-room',
            title: 'The memory room',
            where: 'The last floor of the tutorial: the child sits in a gray circle (tutorial-memory-room.ts).',
            beatId: 'act1.tutorial',
            entries: [
                stage('The room washes gray as the leader steps in.'),
                child(room.childFound),
                partner(room.partnerQuestion),
                child(room.childTask),
                child(room.childMemory),
                hero(room.hero),
                child(room.childHome),
                stage('The color comes back.'),
                partner(room.partnerHome),
            ],
        },
        {
            id: 'tutorial-reunion',
            title: 'The reunion and the thanks',
            where: 'Back on the plot after the tutorial run (tutorial-thanks-cutscene.ts).',
            beatId: 'act1.tutorial',
            entries: [
                stage('The child runs to its parent.'),
                smeargle(thanks.parentReunion),
                child(thanks.childApology),
                smeargle(thanks.parentRelief),
                stage('The family turns to the team.'),
                smeargle(thanks.parentGratitude),
                child(thanks.childThanks),
                partner(thanks.partnerReply),
                smeargle(thanks.parentGift),
                stage('The reward is handed over, item by item.'),
                when('if the reward crosses a rank', [
                    narrator(rank.up),
                    narrator(rank.reward),
                ]),
                smeargle(thanks.parentThanks),
                child(thanks.childFarewell),
                stage('The family walks off down the road.'),
            ],
        },
        {
            id: 'tutorial-party-deferral',
            title: 'The plea, with a party in town',
            where: `The square, once a visit, when the tutorial is owed but the player is in a party (tutorial-party-plea-cutscene.ts).`,
            entries: [
                stage('Smeargle walks in from the gate road and stops by the hero. The two turn to each other: "…" over Smeargle.'),
                smeargle(partyDeferral.parent),
                stage('Smeargle walks back out the way it came.'),
            ],
        },
        {
            id: 'home-arrival',
            title: 'Arriving home for the first time',
            where: "The plot, on the team's first arrival, straight after the family's thanks above, in the same sitting; once only (home-arrival-cutscene.ts).",
            beatId: 'home.arrival',
            entries: [
                partner('story.home.arrival.1'),
                stage('The Partner walks to the east road and points.'),
                partner('story.home.arrival.2'),
                partner('story.home.arrival.3'),
                hero('story.home.arrival.4'),
            ],
        },
        {
            id: 'bidoof',
            title: 'Bidoof at Tiny Woods',
            where:
                'Tiny Woods boss floor, first win: the guardian template played straight, three boxes of dots, ' +
                "with three of the intro's boss lines in Bidoof's own voice (BIDOOF_FIRST, BIDOOF_GUARDIAN_VOICE).",
            beatId: 'act1.bidoof',
            dungeonId: 'tiny-woods',
            params: { species: 'Bidoof' },
            entries: [
                ...guardianIntro('Bidoof', 3, BIDOOF_GUARDIAN_VOICE),
                ...guardianOutroOpening('Bidoof', 3),
                choice('bidoof-savings', 'story.act1.bidoof.savings', {
                    take: [...GUARDIAN_CHEST, hero('story.act1.bidoof.outro.take.1')],
                    refuse: [as('Bidoof')('story.act1.bidoof.outro.refuse.1'), as('Bidoof')('story.act1.bidoof.outro.refuse.2')],
                }),
            ],
        },
        {
            id: 'team-alakazam',
            title: 'Team Alakazam passes through',
            where: "The square, the first entry after Tiny Woods falls. The clerk is whichever of Chansey, Kangaskhan or Persian is standing there; the scene ends on the guild desk and the stairs beside it, whose lamps come on (team-alakazam-cutscene.ts, doc 87 §3.3).",
            beatId: 'act1.alakazam-sighting',
            entries: [
                stage('A flash at the dungeon gate: three famous Pokémon. The townsfolk notice first.'),
                when(
                    'Chansey is standing at the register, or none of the three is',
                    [as('Chansey')('story.act1.alakazam.react.1')],
                    [
                        when('Kangaskhan is standing at storage', [as('Kangaskhan')('story.act1.alakazam.react.storage')], [
                            as('Persian')('story.act1.alakazam.react.bank'),
                        ]),
                    ],
                ),
                stage('The team walks into the square, talking.'),
                as('Alakazam')('story.act1.alakazam.walk.1'),
                as('Charizard')('story.act1.alakazam.walk.2'),
                as('Tyranitar')('story.act1.alakazam.walk.3'),
                stage('They notice the player.'),
                as('Alakazam')('story.act1.alakazam.meet.1'),
                as('Alakazam')('story.act1.alakazam.meet.2'),
                as('Alakazam')('story.act1.alakazam.meet.2b'),
                as('Alakazam')('story.act1.alakazam.meet.3'),
                as('Alakazam')('story.act1.alakazam.meet.3b'),
                as('Charizard')('story.act1.alakazam.meet.4'),
                as('Charizard')('story.act1.alakazam.meet.5'),
                as('Charizard')('story.act1.alakazam.meet.6'),
                as('Alakazam')('story.act1.alakazam.meet.7'),
                stage('Gone between two flashes.'),
                partner('story.act1.alakazam.after.1'),
                stage("The camera goes to Ampharos at the guild desk, his house in the square's south-east corner; a \"!\" over him."),
                { ...partner('story.act1.alakazam.after.2'), params: { way: 'southeast' } },
                stage("The camera holds on the desk and the dark stairwell east of Ampharos's shop together. The two lamps over its opening come on; a \"!\" over the stairs."),
                partner(GUILD_STAIRS_LIT_LINE),
            ],
        },
        {
            id: 'guild-induction',
            title: "The Lampkeepers' Guild induction",
            where: "Ampharos's desk in the square, a tour of the town (guild-tour-cutscene.ts), then down the guild's stairs beside his shop into the guild hall, where the induction plays and the beat is recorded (guild-induction-cutscene.ts, doc 87 §4).",
            beatId: 'act1.guild-induction',
            entries: [
                stage('At his desk in the square, the Partner tells Ampharos about Team Alakazam first.'),
                partner(GUILD_DESK_NEWS.partner),
                ...GUILD_DESK_NEWS.master.map(key => as('Ampharos')(key)),
                stage('Then Ampharos offers to show the team around on the way to the guild.'),
                choice(GUILD_TOUR_CHOICE.id, GUILD_TOUR_CHOICE.prompt, {
                    tour: [
                        as('Ampharos')('story.act1.guild.tour.square.intro'),
                        ...SQUARE_TOUR_STOPS.flatMap(stop => [
                            stage(`The camera pans to the ${SQUARE_TOUR_STOP_NAMES[stop.station] ?? stop.station}.`),
                            as('Ampharos')(stop.line),
                        ]),
                        stage('The camera goes to the north road.'),
                        as('Ampharos')('story.act1.guild.tour.square.north'),
                        partner('story.act1.guild.tour.square.partner'),
                        stage('The square fades; the Guild Grounds come up at the south gate.'),
                        as('Ampharos')('story.act1.guild.tour.grounds.intro'),
                        ...GROUNDS_TOUR_STOPS.flatMap(stop => [
                            stage(`The camera pans to the ${GROUNDS_TOUR_PLACE_NAMES[stop.place]}.`),
                            when(
                                `the ${GROUNDS_TOUR_PLACE_NAMES[stop.place]} is open`,
                                [as('Ampharos')(groundsStopLine(stop.place, true))],
                                [as('Ampharos')(groundsStopLine(stop.place, false))],
                            ),
                        ]),
                        stage('The camera goes to the road back down to the square.'),
                        as('Ampharos')('story.act1.guild.tour.grounds.hall'),
                        partner('story.act1.guild.tour.grounds.partner'),
                        stage("The Grounds fade; the square comes up at the north road's landing, and the camera pans down to the guild's stairs."),
                        as('Ampharos')('story.act1.guild.tour.stairs.1'),
                        partner('story.act1.guild.tour.stairs.partner'),
                        as('Ampharos')('story.act1.guild.tour.inside'),
                    ],
                    skip: [
                        stage("The camera goes to the guild's stairs beside the desk."),
                        as('Ampharos')('story.act1.guild.tour.skip.1'),
                        as('Ampharos')('story.act1.guild.tour.inside'),
                    ],
                }, 'Ampharos'),
                stage('Down the stairs: the guild hall, arrived in at their foot. Sentret, the hero and the Partner on the floor; Ampharos is not at the ladder yet.'),
                as('Sentret')('story.act1.guild.forms.1'),
                as('Sentret')('story.act1.guild.forms.2'),
                partner('story.act1.guild.forms.3'),
                as('Sentret')('story.act1.guild.forms.4'),
                stage('The Guildmaster arrives.'),
                as('Ampharos')('story.act1.guild.master.1'),
                as('Ampharos')('story.act1.guild.master.2'),
                as('Ampharos')('story.act1.guild.master.3'),
                as('Ampharos')('story.act1.guild.oath.1'),
                hero('story.act1.guild.oath.2'),
                as('Ampharos')('story.act1.guild.oath.3'),
                hero('story.act1.guild.oath.4'),
                as('Ampharos')('story.act1.guild.oath.5'),
                partner('story.act1.guild.oath.6'),
                as('Ampharos')('story.act1.guild.badge.1'),
                partner('story.act1.guild.board.1'),
                when('at the desk before the induction is due', [as('Ampharos')('story.act1.guild.closed.1')]),
                when('at the desk afterwards, rotating', [
                    as('Ampharos')('story.act1.guild.done.1'),
                    as('Ampharos')('story.square.chat.ambient.1'),
                    as('Ampharos')('story.square.chat.ambient.2'),
                ]),
            ],
        },
    ],
};

// ─── The Square Remembers ───

const SQUARE: ScriptSection = {
    id: 'square',
    title: 'The Square Remembers',
    scenes: [
        {
            id: 'square-charter',
            title: 'The founding charter',
            where: 'The square, the first entry after the guild induction (charter-cutscene.ts).',
            beatId: 'square.charter',
            entries: [
                as('Ampharos')('story.square.charter.1'),
                stage('Ampharos walks over to the storage counter.'),
                as('Ampharos')('story.square.charter.2'),
                as('Kangaskhan')('story.square.charter.3'),
                as('Ampharos')('story.square.charter.4'),
                as('Kangaskhan')('story.square.charter.5'),
                as('Ampharos')('story.square.charter.6'),
                narrator('story.square.charter.7'),
            ],
        },
        {
            id: 'square-plot',
            title: 'Persian grants the west-road plot',
            where: 'The square, at the bank, then a walk to the new plot (plot-cutscene.ts).',
            beatId: 'square.plot',
            entries: [
                as('Persian')('story.home.persian.tier0.1'),
                as('Persian')('story.home.persian.tier0.2'),
                partner('story.home.persian.tier0.3'),
                as('Persian')('story.home.persian.tier0.4'),
                as('Persian')('story.home.persian.tier0.5'),
                partner('story.home.persian.tier0.6'),
                stage('The deed changes hands.'),
                as('Persian')('story.home.persian.tier0.7'),
            ],
        },
        {
            id: 'square-chat',
            title: 'The Quick Chat badge',
            where: 'The guild desk in the square, once, after the induction (chat-intro-cutscene.ts). Ampharos is the desk\'s own keeper: nobody is spawned.',
            beatId: 'square.chat-intro',
            entries: [
                stage('The camera pans to Ampharos at the desk, and the hero turns to him. The badge sound, and "!" over him.'),
                as('Ampharos')('story.square.chat.badge'),
                stage('The camera pans back to the hero.'),
            ],
        },
        {
            id: 'square-pond',
            title: 'Whiscash Pond opens',
            where: 'The Landing (south road), on arrival once the pond is open (the first graypatch and Tiny Woods, or Bronze rank) and Frosty Forest has fallen (pond-cutscene.ts).',
            beatId: 'square.pond',
            entries: [
                narrator('story.square.pond.unlock.narrator'),
                as('Whiscash')('story.square.pond.unlock.1'),
                as('Whiscash')('story.square.pond.unlock.2'),
                stage('Whiscash looks at the spring.'),
                as('Whiscash')('story.square.pond.unlock.3'),
                stage('The rod changes hands, and the water remembers its color.'),
                as('Whiscash')('story.square.pond.unlock.4'),
                as('Whiscash')('story.square.pond.unlock.5'),
            ],
        },
        {
            id: 'square-yard',
            title: 'The Play Yard opens',
            where: "The Guild Grounds (north road), at the yard's table (yard-opening-cutscene.ts).",
            beatId: 'square.yard',
            entries: [
                as('Munchlax')('story.yard.opening.1'),
                as('Munchlax')('story.yard.opening.2'),
                when('if a townsfolk player sits at the yard', [as('Bidoof')('story.yard.opening.3')]),
                when('if a thinker sits at the yard', [as('Alakazam')('story.yard.opening.4')]),
                as('Munchlax')('story.yard.opening.5'),
            ],
        },
        {
            id: 'square-post',
            title: 'The Pelipper Post Office',
            where: "The Pelipper Post Office (the Guild Grounds' Pelipper door), at either window of the counter, the first time the Post is open (post-intro-cutscene.ts).",
            beatId: 'square.post-intro',
            entries: [
                narrator('story.square.post.intro.1'),
                as('Pelipper')('story.square.post.intro.2'),
                as('Pelipper')('story.square.post.intro.3'),
                as('Pelipper')('story.square.post.intro.4'),
                as('Pelipper')('story.square.post.intro.5'),
                as('Pelipper')('story.square.post.intro.sorter'),
                when('a later walk-up to the postmaster, one turn each time', [
                    as('Pelipper')('story.square.post.return.1'),
                    as('Pelipper')('story.district.postOffice.postmaster.greeting.1'),
                    as('Pelipper')('story.district.postOffice.postmaster.greeting.2'),
                    as('Pelipper')('story.district.postOffice.sorter.reply.2'),
                    as('Pelipper')('story.district.postOffice.postmaster.greeting.3'),
                    as('Pelipper')('story.district.postOffice.sorter.reply.3'),
                ]),
                when('a later walk-up to the sorter, one turn each time', [
                    as('Pelipper')('story.district.postOffice.sorter.greeting.1'),
                    as('Pelipper')('story.district.postOffice.sorter.greeting.2'),
                    as('Pelipper')('story.district.postOffice.sorter.greeting.3'),
                    as('Pelipper')('story.district.postOffice.postmaster.reply.3'),
                    as('Pelipper')('story.district.postOffice.sorter.greeting.4'),
                ]),
                when('while the Post is not open yet, either bird', [as('Pelipper')('story.square.post.closed')]),
            ],
        },
    ],
};

// ─── Act 1: the Keepers ───

const ARTICUNO_ROUTES: ScriptEntry[] = [
    when('while Mt. Thunder or Mt. Blaze is not cleared', [as('Articuno')('story.act1.articuno.why')]),
    when('if neither Mt. Thunder nor Mt. Blaze is cleared', [as('Articuno')('story.act1.articuno.route.both')]),
    when('if only Mt. Blaze is cleared', [as('Articuno')('story.act1.articuno.route.thunder')]),
    when('if only Mt. Thunder is cleared', [as('Articuno')('story.act1.articuno.route.blaze')]),
    when('if both are cleared', [as('Articuno')('story.act1.articuno.route.coast')]),
];

/** Mew's quiz: three of these, drawn by the run seed; one wrong answer ends it. */
function mewQuiz(): ScriptEntry[] {
    const mew = as('Mew');
    return MEW_QUESTIONS.map(question => {
        const key = (option: string) => mewQuestionKey(`${question.id}.${option}`);
        return {
            choiceId: `mew-${question.id}`,
            promptKey: key('prompt'),
            speaker: 'Mew',
            options: question.optionKeys.map(option => ({
                id: option,
                key: key(option),
                replies:
                    option === question.correctKey
                        ? [mew('story.act1.mew.right')]
                        : [mew('story.act1.mew.wrong'), mew('story.act1.mew.taunt'), stage('The fight (Mew fight path below).')],
            })),
        };
    });
}

/**
 * Why the team goes to each Act 1 place, and what the town hears after
 * (`act1-leads.config.ts`): Ampharos's news at the desk, and the gate's line.
 */
function act1LeadEntries(): ScriptEntry[] {
    const ampharos = as('Ampharos');
    const desk = ACT1_DESK_LEADS.map((lead, index) => {
        const before = index === 0 ? ACT1_TINY_WOODS_LEAD : ACT1_DESK_LEADS[index - 1];
        return when(`while ${dungeonName(lead.dungeonId)} is the first of the guild's places not cleared`, [
            when(`if ${dungeonName(before.dungeonId)} is cleared`, [ampharos(before.after)]),
            ampharos(lead.why),
        ]);
    });
    const gate = ACT1_LEADS.map(lead =>
        when(`${dungeonName(lead.dungeonId)}, before it is cleared ("Why go")`, [narrator(lead.why)], [
            stage('Once it is cleared ("Since you went"):'),
            narrator(lead.after),
        ]),
    );
    return [
        stage("At the desk after the induction, in the standing line's turn (every third word), while Surrounded Sea is not cleared."),
        ...desk,
        stage('The Set Out gate, on the detail pane of each Act 1 place.'),
        ...gate,
    ];
}

const ACT1_KEEPERS: ScriptSection = {
    id: 'act1-keepers',
    title: 'Act 1 · The Keepers',
    scenes: [
        {
            id: 'act1-leads',
            title: 'Why we go there: the guild desk and the gate',
            where: "The square's guild desk after the induction, and the Set Out gate's detail pane, for each Act 1 place (act1-leads.config.ts).",
            entries: act1LeadEntries(),
        },
        {
            id: 'articuno',
            title: 'Articuno at Frosty Forest',
            where: 'Frosty Forest boss floor, first visit. No fight: Articuno leads the team on (articuno-encounter.ts).',
            dungeonId: 'frosty-forest',
            entries: [
                partner('story.act1.articuno.braced'),
                as('Articuno')('story.act1.articuno.decline'),
                as('Articuno')('story.act1.articuno.grudge'),
                hero('story.act1.articuno.ask'),
                ...ARTICUNO_ROUTES,
                as('Articuno')('story.act1.articuno.follow'),
                stage('Articuno leads the way out.'),
            ],
        },
        {
            id: 'first-graypatch',
            title: 'The first graypatch',
            where: 'Mt. Thunder floor 3: an injected gray room; the line plays once the team walks out of it.',
            beatId: 'act1.first-graypatch',
            entries: [stage('A room with no color and no sound.'), partner('story.act1.graypatch.1')],
        },
        {
            id: 'zapdos',
            title: 'Zapdos at Mt. Thunder',
            where: 'Mt. Thunder boss floor, first visit (ZAPDOS_FIRST).',
            dungeonId: 'mt-thunder',
            entries: keeperSceneEntries(ZAPDOS_FIRST, 'Zapdos'),
        },
        {
            id: 'moltres',
            title: 'Moltres and Zapdos quarrel at Mt. Blaze',
            where: 'Mt. Blaze boss floor, first visit; the party votes a side (moltres-encounter.ts).',
            dungeonId: 'mt-blaze',
            entries: [
                as('Moltres')('story.act1.moltres.intro.1'),
                as('Zapdos')('story.act1.moltres.intro.2'),
                partner('story.act1.moltres.intro.3'),
                as('Moltres')('story.act1.moltres.intro.4'),
                choice(
                    'mt-blaze-quarrel',
                    'story.act1.moltres.side',
                    {
                        moltres: [
                            as('Zapdos')('story.act1.moltres.departure.1'),
                            as('Moltres')('story.act1.moltres.challenge.moltres'),
                            stage('The fight.'),
                            as('Moltres')('story.act1.moltres.outro.moltres'),
                        ],
                        zapdos: [
                            as('Zapdos')('story.act1.moltres.departure.1'),
                            as('Moltres')('story.act1.moltres.challenge.zapdos'),
                            stage('The fight.'),
                            as('Moltres')('story.act1.moltres.outro.zapdos'),
                        ],
                    },
                    'Moltres',
                ),
                narrator('story.act1.moltres.reward.1'),
            ],
        },
        {
            id: 'vignette-bell',
            title: 'The evening bell',
            where: 'The square at evening, the first entry after Mt. Blaze falls (vignette-bell-cutscene.ts).',
            beatId: 'act1.vignette-bell',
            entries: [
                stage('The hero and the Partner sit on the hill over town at dusk.'),
                partner('story.act1.bell.intro.1'),
                partner('story.act1.bell.intro.2'),
                stage('The Partner turns to the hero.'),
                partner('story.act1.bell.intro.3'),
                stage('An old bell comes out.'),
                partner('story.act1.bell.1'),
                partner('story.act1.bell.2'),
                partner('story.act1.bell.3'),
                partner('story.act1.bell.4'),
                choice(
                    'bell-response',
                    'story.act1.bell.5',
                    {
                        ask: [partner('story.act1.bell.reply.ask')],
                        wait: [partner('story.act1.bell.reply.wait')],
                        'sit-closer': [stage('The hero shuffles closer.'), partner('story.act1.bell.reply.sit-closer')],
                    },
                    'partner',
                ),
                partner('story.act1.bell.close.1'),
                partner('story.act1.bell.close.2'),
            ],
        },
        {
            id: 'wrongness-posted',
            title: 'The wrong job is posted',
            where: 'The job board in the square: a note pinned among the jobs (bulletin-board-dialog.component.ts).',
            beatId: 'act1.wrongness-posted',
            entries: [narrator('story.act1.wrongness1.post')],
        },
        {
            id: 'wrongness-cancelled',
            title: 'The board cancels the job',
            where: 'The job board, a later visit: the same note, canceled, with a button to talk to the Partner (the board closes first).',
            beatId: 'act1.wrongness-1',
            entries: [
                choice('wrongness-talk', 'story.act1.wrongness1.cancel', {
                    'story.act1.wrongness1.talk': [
                        partner('story.act1.wrongness1.partner.1'),
                        hero('story.act1.wrongness1.hero.1'),
                        partner('story.act1.wrongness1.partner.2'),
                        partner('story.act1.wrongness1.partner.3'),
                        partner('story.act1.wrongness1.partner.4'),
                    ],
                }),
            ],
        },
        {
            id: 'mewtwo',
            title: 'Mewtwo at Western Cave',
            where: 'Western Cave boss floor, first visit (mewtwo-cutscene.ts).',
            beatId: 'act1.mewtwo',
            dungeonId: 'western-cave',
            entries: [
                as('Mewtwo')('story.act1.mewtwo.intro.1'),
                as('Mewtwo')('story.act1.mewtwo.intro.2'),
                hero('story.act1.mewtwo.intro.3'),
                as('Mewtwo')('story.act1.mewtwo.intro.4'),
                as('Mewtwo')('story.act1.mewtwo.intro.5'),
                as('Mewtwo')('story.act1.mewtwo.hook.1'),
                stage('Silence, held one breath too long. The fight music starts.'),
                as('Mewtwo')('story.act1.mewtwo.challenge.1'),
                stage('The fight.'),
                as('Mewtwo')('story.act1.mewtwo.outro.1'),
                as('Mewtwo')('story.act1.mewtwo.outro.2'),
                as('Mewtwo')('story.act1.mewtwo.outro.3'),
                as('Mewtwo')('story.act1.mewtwo.outro.4'),
                as('Mewtwo')('story.act1.mewtwo.outro.5'),
                narrator('story.act1.mewtwo.reward.1'),
                stage('Mewtwo is gone.'),
                partner('story.act1.mewtwo.after.1'),
            ],
        },
        {
            id: 'mew-quiz',
            title: "Mew's quiz at Buried Relic",
            where: 'Buried Relic boss floor, first visit; the party votes on the offer and every answer (mew-encounter.ts).',
            dungeonId: 'buried-relic',
            entries: [
                stage('Mew pops in with a sparkle.'),
                as('Mew')('story.act1.mew.intro.1'),
                as('Mew')('story.act1.mew.intro.2'),
                choice(
                    'mew-offer',
                    'story.act1.mew.offer.prompt',
                    {
                        'story.act1.mew.offer.quiz': [
                            stage('Three of these questions, drawn by the run seed. One wrong answer ends the quiz.'),
                            ...mewQuiz(),
                            when('if all three were right', [
                                as('Mew')('story.act1.mew.pass'),
                                narrator('story.act1.mew.gift'),
                                ...MEW_AHEAD.map(line => as('Mew')(line.key)),
                                stage('No fight: the floor is passed.'),
                            ]),
                        ],
                        'story.act1.mew.offer.fight': [stage('The fight (Mew fight path below).')],
                    },
                    'Mew',
                ),
            ],
        },
        {
            id: 'mew-fight',
            title: 'Mew, after the fight',
            where: 'Buried Relic boss floor, when the party fought (MEW_FIGHT_OUTRO).',
            dungeonId: 'buried-relic',
            entries: keeperSceneEntries(MEW_FIGHT_OUTRO, 'Mew'),
        },
        {
            id: 'raikou',
            title: 'Raikou at Lightning Field',
            where: 'Lightning Field boss floor, first visit (RAIKOU_FIRST).',
            dungeonId: 'lightning-field',
            entries: keeperSceneEntries(RAIKOU_FIRST, 'Raikou'),
        },
        {
            id: 'entei',
            title: 'Entei at Deep Dark Crater',
            where: 'Deep Dark Crater boss floor, first visit (ENTEI_FIRST).',
            dungeonId: 'deep-dark-crater',
            entries: keeperSceneEntries(ENTEI_FIRST, 'Entei'),
        },
        {
            id: 'suicune',
            title: 'Suicune at Northwind Field',
            where: 'Northwind Field boss floor, first visit (SUICUNE_FIRST).',
            dungeonId: 'northwind-field',
            entries: keeperSceneEntries(SUICUNE_FIRST, 'Suicune'),
        },
        {
            id: 'lugia',
            title: 'Lugia, the Act 1 finale',
            where: 'Surrounded Sea boss floor, first visit: the sea is gray (lugia-cutscene.ts).',
            beatId: 'act1.lugia',
            dungeonId: 'surrounded-sea',
            entries: [
                stage('A song from empty water.'),
                partner('story.act1.lugia.approach.1'),
                as('Lugia')('story.act1.lugia.challenge.1'),
                as('Lugia')('story.act1.lugia.challenge.2'),
                as('Lugia')('story.act1.lugia.challenge.3'),
                as('Lugia')('story.act1.lugia.challenge.4'),
                stage('The fight.'),
                as('Lugia')('story.act1.lugia.aftermath.1'),
                as('Lugia')('story.act1.lugia.aftermath.2'),
                as('Lugia')('story.act1.lugia.aftermath.3'),
                as('Lugia')('story.act1.lugia.aftermath.4'),
                as('Lugia')('story.act1.lugia.aftermath.5'),
                stage('The graypatch heals: color floods back into the sea.'),
                as('Lugia')('story.act1.lugia.healed.1'),
                as('Lugia')('story.act1.lugia.healed.2'),
                as('Lugia')('story.act1.lugia.healed.3'),
                as('Lugia')('story.act1.lugia.healed.4'),
                partner('story.act1.lugia.aftermath.6'),
                narrator('story.act1.lugia.reward.1'),
            ],
        },
    ],
};

const KEEPER_REVISITS: ScriptSection = {
    id: 'keeper-revisits',
    title: 'Keeper revisits',
    scenes: keeperRevisitScenes(),
};

/**
 * Where each off-story pair and each beatless optional Keeper lives (#3355),
 * by its spec-name prefix (`HO_OH_WILD_FIRST` → HO_OH, `REGIROCK_FIRST` →
 * REGIROCK). The species is the reader's nameplate.
 */
const OFF_STORY_HOMES: Readonly<Record<string, { species: string; dungeonId: string }>> = {
    HO_OH: { species: 'Ho-Oh', dungeonId: 'mt-faraway' },
    CELEBI: { species: 'Celebi', dungeonId: 'purity-forest' },
    REGIROCK: { species: 'Regirock', dungeonId: 'aegis-cave-rock' },
    REGICE: { species: 'Regice', dungeonId: 'aegis-cave-ice' },
    REGISTEEL: { species: 'Registeel', dungeonId: 'aegis-cave-steel' },
    LATIAS: { species: 'Latias', dungeonId: 'pitfall-valley' },
    LATIOS: { species: 'Latios', dungeonId: 'northern-range' },
    KYOGRE: { species: 'Kyogre', dungeonId: 'stormy-sea' },
    GROUDON: { species: 'Groudon', dungeonId: 'magma-cavern' },
    RAYQUAZA: { species: 'Rayquaza', dungeonId: 'sky-tower' },
    JIRACHI: { species: 'Jirachi', dungeonId: 'wish-cave' },
    DEOXYS: { species: 'Deoxys', dungeonId: 'meteor-cave' },
    UXIE: { species: 'Uxie', dungeonId: 'foggy-forest' },
    MESPRIT: { species: 'Mesprit', dungeonId: 'quicksand-cave' },
    AZELF: { species: 'Azelf', dungeonId: 'crystal-crossing' },
    DIALGA: { species: 'Dialga', dungeonId: 'temporal-tower' },
    PALKIA: { species: 'Palkia', dungeonId: 'spacial-rift' },
    PHIONE: { species: 'Phione', dungeonId: 'miracle-sea' },
    GIRATINA: { species: 'Giratina', dungeonId: 'world-abyss' },
    REGIGIGAS: { species: 'Regigigas', dungeonId: 'concealed-ruins' },
    CRESSELIA: { species: 'Cresselia', dungeonId: 'the-nightmare' },
    DARKRAI: { species: 'Darkrai', dungeonId: 'dark-crater' },
    ARCEUS: { species: 'Arceus', dungeonId: 'hidden-land' },
    SHAYMIN: { species: 'Shaymin', dungeonId: 'sky-peak-summit' },
    RESHIRAM: { species: 'Reshiram', dungeonId: 'wyvern-hill' },
    ZEKROM: { species: 'Zekrom', dungeonId: 'far-amp-plains' },
    KYUREM: { species: 'Kyurem', dungeonId: 'vast-ice-mountain' },
    CALYREX: { species: 'Calyrex', dungeonId: 'apple-woods' },
    ENAMORUS: { species: 'Enamorus', dungeonId: 'tiny-meadow' },
    OKIDOGI: { species: 'Okidogi', dungeonId: 'rock-path' },
    MUNKIDORI: { species: 'Munkidori', dungeonId: 'side-path' },
    FEZANDIPITI: { species: 'Fezandipiti', dungeonId: 'forest-path' },
    OGERPON: { species: 'Ogerpon', dungeonId: 'uproar-forest' },
    TERAPAGOS: { species: 'Terapagos', dungeonId: 'crystal-cave-depths' },
    PECHARUNT: { species: 'Pecharunt', dungeonId: 'silent-chasm' },
};

/** The beatless optional Keepers: a plain first and revisit, no story beat. */
const BEATLESS_KEEPERS = ['REGIROCK', 'REGICE', 'REGISTEEL', 'DEOXYS'];

/** Every `*_WILD_*` pair and every beatless Keeper's pair, in table order. */
function offStoryScenes(): ScriptScene[] {
    const specs = { ...ACT2_KEEPER_SCENES, ...ACT3_KEEPER_SCENES, ...ACT4_KEEPER_SCENES };
    return Object.entries(specs).flatMap(([name, spec]) => {
        const match = /^(.+?)(_WILD)?_(FIRST|REVISIT)$/.exec(name);
        if (!match) return [];
        const [, prefix, wild, visit] = match;
        if (!wild && !BEATLESS_KEEPERS.includes(prefix)) return [];
        const home = OFF_STORY_HOMES[prefix];
        if (!home) return [];
        const again = visit === 'REVISIT';
        const when = wild
            ? again ? 'every later visit off its story beat' : 'the first visit off its story beat (before the act sends the team, or free play)'
            : again ? 'every visit after the first win' : 'the first visit';
        return [{
            id: `${wild ? 'wild' : 'keeper'}-${prefix.toLowerCase()}-${visit.toLowerCase()}`,
            title: `${home.species}${wild ? ', off the story' : ''}${again ? ', again' : ''}`,
            where: `${dungeonName(home.dungeonId)} boss floor, ${when} (${name}).`,
            dungeonId: home.dungeonId,
            entries: keeperSceneEntries(spec, home.species),
        }];
    });
}

const OFF_STORY_KEEPERS: ScriptSection = {
    id: 'off-story-keepers',
    title: 'Off-story meetings and optional Keepers',
    scenes: offStoryScenes(),
};

const GUARDIAN_TEMPLATE: ScriptSection = {
    id: 'guardian-template',
    title: 'The guardian template',
    scenes: [
        {
            id: 'guardian-template',
            title: 'Every other guardian',
            where:
                'Any boss floor without its own scene, every raid and the pit; also Bidoof and Mt. Blaze on a revisit. ' +
                'One box of dots each way (GUARDIAN_TEMPLATE_SHORT); Bidoof\'s first win plays three.',
            params: { species: 'Guardian' },
            entries: [...guardianIntro('Guardian', 1), ...guardianOutroOpening('Guardian', 1), ...GUARDIAN_CHEST, hero('story.guardian.chest.4')],
        },
        ...guardianVoiceScenes(),
    ],
};

/**
 * The template in a boss's own voice (`GUARDIAN_VOICES`, #5072 R55): the
 * whole scene as it plays on that boss floor, its own lines in place.
 */
function guardianVoiceScenes(): ScriptScene[] {
    return Object.entries(GUARDIAN_VOICES as Readonly<Record<string, GuardianVoice>>).map(([dungeonId, voice]) => {
        const bound: BoundGuardianVoice = { dungeonId, voice };
        return {
            id: `guardian-voice-${dungeonId}`,
            title: `${voice.species}: the template, in its own voice`,
            where:
                `${dungeonName(dungeonId)} boss floor, every visit (GUARDIAN_VOICES). ` +
                'One box of dots each way; a raid or the pit there plays the plain template.',
            dungeonId,
            params: { species: voice.species },
            entries: [
                ...guardianIntro(voice.species, 1, bound),
                ...guardianOutroOpening(voice.species, 1, bound),
                ...guardianChest(bound),
                hero(guardianLineKey('chest.4', bound)),
            ],
        };
    });
}

// ─── Act 2: The Toll (doc 68 §2) ───

/** A Jirachi's Week line (`jirachi-week-cutscene.ts`), as the reader names its speaker. */
const JIRACHI_SPEAKERS: Readonly<Record<JirachiLine['who'], ScriptSpeaker>> = {
    jirachi: 'Jirachi',
    kecleon: 'Kecleon',
    chimecho: 'Chime',
    whiscash: 'Whiscash',
    partner: 'partner',
    hero: 'hero',
    narrator: 'narrator',
};
const week = (lines: readonly JirachiLine[]): ScriptLine[] =>
    lines.map(line => ({
        speaker: JIRACHI_SPEAKERS[line.who],
        key: line.key,
        ...(line.emotion ? { emotion: line.emotion } : {}),
        // Chime speaks under its name, not its species: say which face that is.
        ...(line.who === 'chimecho' ? { cast: { ...CHIMECHO, name: CHIME_NAME } } : {}),
    }));
const LATE = when('if the player stayed away 3 game days or more since the last day (BALANCE.jirachiWeek.lateAfterDays)', week(JIRACHI_WEEK_LINES.late));

/** A cast member of a line table as a portrait needs them. */
function scriptCast(member: SceneCastMember): ScriptCast {
    return {
        species: member.species,
        dexNo: member.dexNo,
        ...(member.name ? { name: member.name } : {}),
        ...(member.variant ? { variant: member.variant } : {}),
    };
}

/** A scene's line table (`story-staging.ts`), its own cast named by species or name. */
function table(lines: readonly SceneLine[], cast: Readonly<Record<string, SceneCastMember>>): ScriptLine[] {
    return lines.map(line => {
        if (line.chorus) {
            // Everyone in the row, as `castLines` draws it: the narrator and an unknown id have no face.
            const chorus = line.chorus.flatMap((who): ScriptChorusMember[] => {
                if (who === 'hero' || who === 'partner') return [{ speaker: who }];
                const known = cast[who];
                return known ? [{ speaker: known.name ?? known.species, cast: scriptCast(known) }] : [];
            });
            return {
                speaker: SCRIPT_CHORUS_SPEAKER,
                key: line.key,
                ...(line.emotion ? { emotion: line.emotion } : {}),
                chorus,
            };
        }
        const member = cast[line.who];
        return {
            speaker: member ? (member.name ?? member.species) : line.who,
            key: line.key,
            ...(line.emotion ? { emotion: line.emotion } : {}),
            ...(line.thought ? { thought: true as const } : {}),
            ...(member
                ? {
                      cast: {
                          species: member.species,
                          dexNo: member.dexNo,
                          ...(member.name ? { name: member.name } : {}),
                          ...(member.variant ? { variant: member.variant } : {}),
                      },
                  }
                : {}),
        };
    });
}
/**
 * A scene's map step (`STORY_MAP_STEPS`) as stage directions: before each
 * line the map comes up or goes down on, what the player sees. English
 * inline, like every direction here; the overlay's own words are keyed.
 */
function withStoryMap(entries: readonly ScriptEntry[], steps: Readonly<Record<string, StoryMapCue>>): ScriptEntry[] {
    return entries.flatMap(entry =>
        isScriptLine(entry) && Object.hasOwn(steps, entry.key) ? [stage(storyMapDirection(steps[entry.key])), entry] : [entry],
    );
}

const STORY_MAP_TITLE_NAMES: Readonly<Record<StoryMapView['title'], string>> = {
    alakazam: "Alakazam's map",
    gate: 'The Dungeon Gate',
    guild: "The guild's map",
};

/** A place's name for a stage direction ('the-worlds-edge' → "the World's Edge"). */
function storyMapPlaceName(place: StoryMapPlace): string {
    if (place === 'square') return 'the town';
    return place
        .split('-')
        .map((word, i) => (i === 0 || word === 'of' ? word : word === 'worlds' ? "World's" : word[0].toUpperCase() + word.slice(1)))
        .join(' ');
}

function storyMapDirection(cue: StoryMapCue): string {
    if (cue === 'hide') return 'The map goes.';
    const names = (places: readonly StoryMapPlace[] | undefined) => (places ?? []).map(storyMapPlaceName).join(', ');
    const pinned = (kind: string) => (cue.pins ?? []).filter(pin => pin.kind === kind).map(pin => pin.at);
    const parts: string[] = [];
    if (pinned('here').length) parts.push(`a flag on ${names(pinned('here'))}`);
    if (cue.highlight?.length) parts.push(`${names(cue.highlight)} ringed in gold`);
    if (pinned('goal').length) parts.push(`a pin on ${names(pinned('goal'))}`);
    if (cue.route?.length) parts.push(`a dotted road drawn from ${storyMapPlaceName(cue.route[0])} to ${storyMapPlaceName(cue.route[cue.route.length - 1])}`);
    if (pinned('unknown').length) parts.push(`a "?" over ${names(pinned('unknown'))}`);
    if (cue.gray?.length) parts.push(`gray ${cue.graySpreads ? 'spreading over' : 'over'} ${names(cue.gray)}`);
    if (cue.grayRecedes?.length) parts.push(`the gray pulling back from ${names(cue.grayRecedes)}`);
    if (cue.closeUp) parts.push(`a close-up of ${storyMapPlaceName(cue.closeUp)} (its region map's painting) in the corner`);
    return `The map on screen (${STORY_MAP_TITLE_NAMES[cue.title]}): ${parts.join('; ')}. The lines go on over it.`;
}

const L_SEA = ACT2_LANDING_LINES.seaSound;
const L_SALT = ACT2_LANDING_LINES.saltlight;
const L_TA = ACT2_SQUARE_LINES.teamAlakazam;
const L_HEIST = ACT2_SQUARE_LINES.heist;
const L_OFFER = ACT2_SQUARE_LINES.offer;
const L_CAFE = ACT2_CAFE_LINES;

/**
 * A story guest's scene (`story-guests.ts`; its join lines unless `beats`
 * says otherwise), as the reader shows it: the lines, and each direction
 * between them as a stage direction, named the way `keeperBlock` names a
 * Keeper scene's.
 */
function guestLines(guest: StoryGuestDef, beats: readonly StoryGuestBeat[] = guest.joinLines): ScriptEntry[] {
    const who = (id: KeeperActorId): string => {
        if (id === 'guest') return guest.name;
        if (id === 'hero') return 'The hero';
        if (id === 'partner') return 'The Partner';
        return id;
    };
    return beats.map(entry => {
        if (isStoryGuestLine(entry)) {
            if (entry.who !== 'guest') return { speaker: entry.who, key: entry.key, ...(entry.emotion ? { emotion: entry.emotion } : {}) };
            return {
                speaker: guest.name,
                key: entry.key,
                ...(entry.emotion ? { emotion: entry.emotion } : {}),
                cast: { species: guest.species, dexNo: guest.dexNo, name: guest.name },
            };
        }
        if ('sparkle' in entry) return stage(`Gold sparkles burst off ${who(entry.sparkle)}.`);
        return stage(stagingWords(entry, who));
    });
}
const L_WEATHERS = ACT2_SHORE_LINES.weathers;
const L_CLASH = ACT2_SHORE_LINES.clash;
const L_FEST = ACT2_FESTIVAL_LINES;
/** A2-4b's overhead lines (`ACT2_FESTIVAL_LINES.chatter`), each said in a bubble over its speaker. */
const bubbles = (ids: readonly string[]): ScriptLine[] =>
    table(L_FEST.chatter.filter(line => ids.includes(line.who)), ACT2_FESTIVAL_CAST).map(line => ({ ...line, bubble: true as const }));
/** Whose lantern, as the reader names them: the TM shop's brother apart from the other Kecleon. */
function lanternOwnerName(owner: string): string {
    if (owner === 'tmshop') return 'Kecleon (TM shop)';
    const member: SceneCastMember | undefined = (ACT2_FESTIVAL_CAST as Readonly<Record<string, SceneCastMember>>)[owner];
    return member ? (member.name ?? member.species) : owner;
}
const L_WELL = ACT2_WELL_LINES;

const ACT2: ScriptSection = {
    id: 'act2',
    title: 'Act 2 · The Toll',
    scenes: [
        {
            id: 'act2-sea-sound',
            title: 'The sea sound',
            where: 'The Landing at dawn, the first visit after Lugia (A2-0a; act2-landing-cutscenes.ts).',
            beatId: 'act2.sea-sound',
            entries: [
                stage('Dawn tint over the Landing.'),
                ...table(L_SEA.open, ACT2_LANDING_CAST),
                stage('A note over Whiscash on the pier.'),
                ...table(L_SEA.credit.slice(0, 2), ACT2_LANDING_CAST),
                stage('A "!" over Manaphy on the spring plinth.'),
                ...table(L_SEA.credit.slice(2), ACT2_LANDING_CAST),
                ...table(L_SEA.flat, ACT2_LANDING_CAST),
            ],
        },
        {
            id: 'act2-team-alakazam',
            title: 'Team Alakazam, again',
            where: 'The square, the first entry after Act 1 (A2-0b, key scene; act2-square-cutscenes.ts).',
            beatId: 'act2.team-alakazam',
            entries: withStoryMap([
                stage('Team Charm\'s theme. Alakazam, Charizard and Tyranitar walk in by the gate, not in a flash.'),
                ...table(L_TA.arrive, ACT2_SQUARE_CAST),
                stage('Alakazam looks away, turning a spoon over.'),
                ...table(L_TA.map, ACT2_SQUARE_CAST),
                ...table(L_TA.orders, ACT2_SQUARE_CAST),
                stage('They leave the way they came, at a walk.'),
                ...table(L_TA.after, ACT2_SQUARE_CAST),
            ], STORY_MAP_STEPS.teamAlakazam),
        },
        {
            id: 'act2-jirachi-day-1',
            title: 'A star that yawned (Jirachi, day 1)',
            where: 'The square at night, the first entry after Act 1 (A2-0c, key scene; jirachi-week-cutscene.ts).',
            beatId: 'act2.jirachi-day-1',
            entries: [
                stage('Night. The hero and the Partner walk home past the crossroads stone.'),
                stage('A star drifts down, slowly, the wrong way for a shooting star.'),
                ...week(JIRACHI_WEEK_LINES.day1.sighting),
                stage('It lands on the crossroads stone: small, asleep, snoring.'),
                ...week(JIRACHI_WEEK_LINES.day1.wake),
                stage('Jirachi goes back to sleep on the stone. It sleeps there between the Week\'s scenes.'),
            ],
        },
        {
            id: 'act2-saltlight',
            title: 'Saltlight',
            where: "The Landing, the visit after the sea sound (A2-1a). The Landing hands it to Saltlight's own map, which tells it at dusk and sends the player back to where they stood (saltlight-region-cutscenes.ts). Told on the Landing over the Saltlight dusk painting only when Saltlight's painting will not load (act2-landing-cutscenes.ts).",
            beatId: 'act2.saltlight',
            entries: withStoryMap([
                stage("The Landing fades out; Saltlight at dusk. The pair walk along the beach from the path, past Corsola's stall and the Wingulls, to the water's edge facing the lighthouse. Lanturn is in the water by the islet."),
                ...table(L_SALT.open, ACT2_LANDING_CAST),
                stage('The lamp comes up on the tower.'),
                ...table(L_SALT.lit.slice(0, 1), ACT2_LANDING_CAST),
                stage('The camera takes in Corsola and the Wingulls; a Wingull cheers (!).'),
                ...table(L_SALT.lit.slice(1), ACT2_LANDING_CAST),
                stage('Back to the lighthouse: the lamp gutters and goes out. Lanturn turns to the pair.'),
                ...table(L_SALT.out, ACT2_LANDING_CAST),
                ...table(L_SALT.hook.slice(0, 2), ACT2_LANDING_CAST),
                stage("The Partner turns back toward Corsola's stall."),
                ...table(L_SALT.hook.slice(2), ACT2_LANDING_CAST),
                stage('The Partner: !. The screen fades, and the player is back on the Landing.'),
            ], STORY_MAP_STEPS.saltlight),
        },
        { id: 'act2-ho-oh', title: 'Ho-Oh on the burned tower', where: 'Mt. Faraway boss floor, when Act 2 hands it its beat (A2-1b, key scene).', beatId: 'act2.ho-oh', dungeonId: 'mt-faraway', entries: keeperSceneEntries(HO_OH_FIRST, 'Ho-Oh') },
        { id: 'act2-celebi', title: 'Celebi', where: 'Purity Forest boss floor, when Act 2 hands it its beat (A2-1c, optional).', beatId: 'act2.celebi', dungeonId: 'purity-forest', entries: keeperSceneEntries(CELEBI_FIRST, 'Celebi') },
        {
            id: 'act2-cafe-visitor',
            title: 'A legendary customer',
            where: "Spinda's Café in the Guild Grounds, on arrival (A2-2a; act2-cafe-cutscene.ts).",
            beatId: 'act2.cafe-visitor',
            entries: [
                stage('The camera pans to the café. Latias sits at the front table, in plain sight; Spinda is at the door.'),
                ...table(L_CAFE.open.slice(0, CAFE_DANCE_LINE), ACT2_CAFE_CAST),
                stage('The hero does the little dance where they stand: a two-step wiggle and a hop.'),
                ...table(L_CAFE.open.slice(CAFE_DANCE_LINE), ACT2_CAFE_CAST),
                stage('Latias turns to the door and hums (a ♪ over her head).'),
                ...table(L_CAFE.ask, ACT2_CAFE_CAST),
                stage('Latias lifts off and flies away over the trees behind the café.'),
                ...table(L_CAFE.after, ACT2_CAFE_CAST),
            ],
        },
        { id: 'act2-latias', title: 'Latias', where: 'Pitfall Valley boss floor, when Act 2 hands it its beat (A2-2b).', beatId: 'act2.latias', dungeonId: 'pitfall-valley', entries: keeperSceneEntries(LATIAS_FIRST, 'Latias') },
        {
            id: 'act2-rascal-heist',
            title: "Team Rascal's heist",
            where: 'The square, the first entry after Pitfall Valley, at night in the rain (A2-2c, key scene; act2-square-cutscenes.ts).',
            beatId: 'act2.rascal-heist',
            entries: [
                stage('Night tint and rain over the square.'),
                ...table(L_HEIST.open, ACT2_SQUARE_CAST),
                stage('Sableye, Zangoose and Nib cross the square from the west.'),
                ...table(L_HEIST.cross, ACT2_SQUARE_CAST),
                stage('Nib turns to the hero: "…". Sableye notices: "!".'),
                ...table(L_HEIST.seen, ACT2_SQUARE_CAST),
                stage('The gang runs for the gate and is gone. A "!" over Chime at the party post.'),
                ...table(L_HEIST.chime, ACT2_SQUARE_CAST),
                choice(RASCAL_CHASE_CHOICE.id, RASCAL_CHASE_CHOICE.heistPrompt, {
                    go: [...table(L_HEIST.go, ACT2_SQUARE_CAST), stage('Straight into the back lanes (the story run).')],
                    later: table(L_HEIST.later, ACT2_SQUARE_CAST),
                }, 'partner'),
            ],
        },
        {
            id: 'act2-rascal-chase-offer',
            title: 'After Team Rascal',
            where: 'The square, beside the walker, any entry after a "later", until the chase is won (playRascalChaseOffer, act2-square-cutscenes.ts).',
            beatId: 'act2.rascal-chase',
            entries: [
                stage('The Partner steps up beside the hero, and the two turn to each other.'),
                choice(RASCAL_CHASE_CHOICE.id, RASCAL_CHASE_CHOICE.offerPrompt, {
                    go: [
                        stage('Both turn to the gate. The Partner takes a step toward it: "!".'),
                        ...table(L_OFFER.go, ACT2_SQUARE_CAST),
                        stage('Into the back lanes (the story run; in a party, the whole party).'),
                    ],
                    later: [stage('The Partner: "…".'), ...table(L_OFFER.later, ACT2_SQUARE_CAST)],
                }, 'partner'),
                stage('The Partner goes.'),
            ],
        },
        {
            id: 'act2-rascal-chase',
            title: 'The back-lanes chase',
            where: 'The Back Lanes, a three-floor story run in the rain, its boss floor (story-runs.config.ts). Winning it plays act2.rascal-chase.',
            dungeonId: RASCAL_CHASE_ID,
            ledgerBeat: 'act2.rascal-chase',
            entries: keeperSceneEntries(TEAM_RASCAL_CHASE, 'Sableye'),
        },
        {
            id: 'act2-chime-northern',
            title: 'Chime comes along',
            where: 'Northern Range, floor 1, solo, while Latios is due: Chime joins as a guest ally (story-guests.ts).',
            dungeonId: 'northern-range',
            entries: guestLines(CHIME_GUEST),
        },
        { id: 'act2-latios', title: 'Latios', where: 'Northern Range boss floor, when Act 2 hands it its beat (A2-2d).', beatId: 'act2.latios', dungeonId: 'northern-range', entries: keeperSceneEntries(LATIOS_FIRST, 'Latios') },
        { id: 'revisit-ho-oh', title: 'Ho-Oh, again', where: 'Mt. Faraway boss floor, every visit after Act 2\'s scene (HO_OH_REVISIT).', dungeonId: 'mt-faraway', entries: keeperSceneEntries(HO_OH_REVISIT, 'Ho-Oh') },
        { id: 'revisit-celebi', title: 'Celebi, again', where: 'Purity Forest boss floor, every visit after Act 2\'s scene (CELEBI_REVISIT).', dungeonId: 'purity-forest', entries: keeperSceneEntries(CELEBI_REVISIT, 'Celebi') },
        { id: 'revisit-latias', title: 'Latias, again', where: 'Pitfall Valley boss floor, every visit after Act 2\'s scene (LATIAS_REVISIT).', dungeonId: 'pitfall-valley', entries: keeperSceneEntries(LATIAS_REVISIT, 'Latias') },
        { id: 'revisit-latios', title: 'Latios, again', where: 'Northern Range boss floor, every visit after Act 2\'s scene (LATIOS_REVISIT).', dungeonId: 'northern-range', entries: keeperSceneEntries(LATIOS_REVISIT, 'Latios') },
        {
            id: 'act2-two-weathers',
            title: 'Two weathers',
            where: 'The square, the first entry once Movement 1 or 2 is done (A2-3a; act2-shore-cutscenes.ts). Until the Clash, the square wears rain or a hard sun by game day (square-weather.ts).',
            beatId: 'act2.two-weathers',
            entries: [
                stage('The Partner stands beside the hero.'),
                when('on a rainy game day', table(L_WEATHERS.rain, ACT2_SHORE_CAST), table(L_WEATHERS.sun, ACT2_SHORE_CAST)),
                stage('A "!" over the Kecleon shop; the pair look at it.'),
                ...table(L_WEATHERS.town, ACT2_SHORE_CAST),
                stage('A Wingull flies in from the sea, low through the weather, and lands a step in front of the pair: a hop, a shake, a "…". The pair turn to it.'),
                ...table(L_WEATHERS.note, ACT2_SHORE_CAST),
                stage('The Wingull flies back out to sea. The pair turn to each other.'),
                ...table(L_WEATHERS.close, ACT2_SHORE_CAST),
            ],
        },
        { id: 'act2-kyogre', title: 'Kyogre', where: 'Stormy Sea boss floor, when Act 2 hands it its beat (A2-3b).', beatId: 'act2.kyogre', dungeonId: 'stormy-sea', entries: keeperSceneEntries(KYOGRE_FIRST, 'Kyogre') },
        { id: 'act2-groudon', title: 'Groudon', where: 'Magma Cavern boss floor, when Act 2 hands it its beat (A2-3c).', beatId: 'act2.groudon', dungeonId: 'magma-cavern', entries: keeperSceneEntries(GROUDON_FIRST, 'Groudon') },
        {
            id: 'act2-clash',
            title: 'The Clash',
            where: 'The square, the first entry after Kyogre and Groudon; told over the Sealed Coast painting (A2-3d, key scene; act2-shore-cutscenes.ts).',
            beatId: 'act2.clash',
            entries: [
                stage('Black. The Sealed Coast at dusk, heard rather than seen.'),
                ...table(L_CLASH.open, ACT2_SHORE_CAST),
                stage('A blue flare and an orange one, at once: rain and sun across the dark. Rings of sea spread from Kyogre and rings of heat from Groudon.'),
                ...table(L_CLASH.fight, ACT2_SHORE_CAST),
                stage('A rumble that is thunder and an earthquake both. The screen shakes, and the rings spread again.'),
                ...table(L_CLASH.silence, ACT2_SHORE_CAST),
                stage('A green flare from straight above. Rayquaza comes down the light, and lightning breaks behind it with a shockwave.'),
                ...table(L_CLASH.sky, ACT2_SHORE_CAST),
                ...table(L_CLASH.apart, ACT2_SHORE_CAST),
                stage('The black lifts on the square. The weathers have stopped.'),
                ...table(L_CLASH.close, ACT2_SHORE_CAST),
            ],
        },
        {
            id: 'act2-chime-sky',
            title: 'Chime comes along again',
            where: 'Sky Tower, floor 1, solo, while Rayquaza is due: Chime joins as a guest ally (story-guests.ts).',
            dungeonId: 'sky-tower',
            entries: guestLines(CHIME_SKY_TOWER_GUEST),
        },
        { id: 'act2-rayquaza', title: 'Rayquaza', where: 'Sky Tower boss floor, when Act 2 hands it its beat (A2-3e, key scene).', beatId: 'act2.rayquaza', dungeonId: 'sky-tower', entries: keeperSceneEntries(RAYQUAZA_FIRST, 'Rayquaza') },
        {
            id: 'act2-jirachi-day-2',
            title: "Kecleon's wish (Jirachi, day 2)",
            where: 'The square, the first entry on the next game day after day 1 (key scene).',
            beatId: 'act2.jirachi-day-2',
            entries: [
                LATE,
                stage('Green Kecleon leaves his counter and walks to the crossroads stone.'),
                ...week(JIRACHI_WEEK_LINES.day2.ask),
                stage('A long time.'),
                ...week(JIRACHI_WEEK_LINES.day2.again),
                stage('Jirachi is asleep again.'),
                ...week(JIRACHI_WEEK_LINES.day2.after),
            ],
        },
        {
            id: 'act2-jirachi-day-3',
            title: 'Chime and the star (Jirachi, day 3)',
            where: 'The square, the first entry on the next game day after day 2 (key scene).',
            beatId: 'act2.jirachi-day-3',
            entries: [
                LATE,
                stage('Chime leaves the party post for a minute.'),
                ...week(JIRACHI_WEEK_LINES.day3.visit),
                stage('Jirachi wakes, looks at Chime, pulls a face, and goes back to sleep without a word.'),
                ...week(JIRACHI_WEEK_LINES.day3.after.slice(0, 2)),
                stage('Chime goes back to the post.'),
                ...week(JIRACHI_WEEK_LINES.day3.after.slice(2)),
            ],
        },
        {
            id: 'act2-jirachi-day-4',
            title: 'The Lantern Festival (Jirachi, day 4)',
            where: 'The Landing pond, the evening of day 4, on arrival there (A2-4b, key scene; act2-festival-cutscene.ts). The square nudges; it is never pushed.',
            beatId: 'act2.jirachi-day-4',
            entries: [
                stage('Dip to black. Night on the Landing: the hero and the Partner on the pier, Jirachi floating drowsy over its end, the town along the bank either side of the pier with paper lanterns. Whiscash turns to the hero.'),
                ...table(L_FEST.open, ACT2_FESTIVAL_CAST),
                ...ACT2_FESTIVAL_WAVES.flatMap(wave => [
                    stage(`Lanterns set on the water, lit from dark, drifting out (${wave.lanterns.map(lanternOwnerName).join(', ')}); the light over the pond rises. Overhead, while the box is up:`),
                    ...bubbles(wave.bubbles),
                    ...table(wave.boxed, ACT2_FESTIVAL_CAST),
                ]),
                stage("The camera goes along the pier to its end."),
                ...table(L_FEST.jirachi.slice(0, 1), ACT2_FESTIVAL_CAST),
                stage("Jirachi's lantern goes on the water off the pier's end: blank."),
                ...table(L_FEST.jirachi.slice(1, 3), ACT2_FESTIVAL_CAST),
                choice(BLANK_LANTERN_CHOICE.id, BLANK_LANTERN_CHOICE.promptKey, {
                    name: table(L_FEST.name, ACT2_FESTIVAL_CAST),
                    song: table(L_FEST.song, ACT2_FESTIVAL_CAST),
                    fit: table(L_FEST.fit, ACT2_FESTIVAL_CAST),
                }, 'partner'),
                stage("The Partner's lantern goes out last, blank, beside Jirachi's."),
                when('if the team met Celebi (act2.celebi): Celebi over the far edge of the pond, faded out before the Partner turns', table(L_FEST.celebi, ACT2_FESTIVAL_CAST)),
                ...table(L_FEST.close, ACT2_FESTIVAL_CAST),
            ],
        },
        {
            id: 'act2-jirachi-day-5',
            title: "Whiscash's wish (Jirachi, day 5)",
            where: 'The square, the first entry on the next game day after day 4 (key scene).',
            beatId: 'act2.jirachi-day-5',
            entries: [
                LATE,
                stage('Whiscash comes up the south road from the Landing.'),
                ...week(JIRACHI_WEEK_LINES.day5.slice(0, 4)),
                stage('A glint on one whisker.'),
                ...week(JIRACHI_WEEK_LINES.day5.slice(4)),
            ],
        },
        {
            id: 'act2-jirachi-day-6',
            title: 'The Partner almost wishes (Jirachi, day 6)',
            where: 'The square at dusk, the first entry on the next game day after day 5 (key scene).',
            beatId: 'act2.jirachi-day-6',
            entries: [
                LATE,
                stage('Dusk. The Partner, alone with Jirachi on the crossroads stone.'),
                ...week(JIRACHI_WEEK_LINES.day6.ask),
                stage("Jirachi puts a paw over the Partner's mouth."),
                ...week(JIRACHI_WEEK_LINES.day6.hush),
            ],
        },
        {
            id: 'act2-jirachi-walk',
            title: 'Walk me home (Jirachi, day 7)',
            where: 'Wish Cave, floor 1, solo, while day 7 is due: Jirachi joins as a guest ally and heals the team once a floor (story-guests.ts).',
            dungeonId: 'wish-cave',
            entries: [
                ...guestLines(JIRACHI_GUEST),
                stage('Each floor after the first: Jirachi wakes and heals the team. The first time:'),
                ...guestLines(JIRACHI_GUEST, JIRACHI_GUEST.support?.firstHeal ?? []),
            ],
        },
        { id: 'act2-jirachi-day-7', title: "Jirachi's bed (Jirachi, day 7)", where: 'Wish Cave boss floor, the day after day 6 and after Sky Tower (A2-4c, key scene). No fight.', beatId: 'act2.jirachi-day-7', dungeonId: 'wish-cave', entries: keeperSceneEntries(JIRACHI_WISH_CAVE, 'Jirachi') },
        { id: 'act2-uxie', title: 'Uxie, knowledge', where: 'Foggy Forest boss floor, once Movements 2 to 4 are done (A2-5a, key scene).', beatId: 'act2.uxie', dungeonId: 'foggy-forest', entries: keeperSceneEntries(UXIE_FIRST, 'Uxie') },
        { id: 'act2-mesprit', title: 'Mesprit, emotion', where: 'Quicksand Cave boss floor, once Movements 2 to 4 are done (A2-5b, key scene).', beatId: 'act2.mesprit', dungeonId: 'quicksand-cave', entries: keeperSceneEntries(MESPRIT_FIRST, 'Mesprit') },
        { id: 'act2-azelf', title: 'Azelf, willpower', where: 'Crystal Crossing boss floor, last of the three lakes (A2-5c, key scene).', beatId: 'act2.azelf', dungeonId: 'crystal-crossing', entries: keeperSceneEntries(AZELF_FIRST, 'Azelf') },
        {
            id: 'act2-old-well',
            title: 'The old well',
            where: 'The square at night, the first entry after the three lakes (A2-5d, key scene, act finale; act2-well-cutscene.ts).',
            beatId: 'act2.old-well',
            entries: [
                stage('Night. The Partner sits on the Old Well\'s rim, the hero stands on the cobbles beside it (the walker hidden), and the camera pans there, in the plaza\'s bottom-right corner.'),
                ...table(L_WELL.open, {}),
                stage('The Partner turns to the hero.'),
                ...table(L_WELL.lead, {}),
                stage('The Partner looks up toward the bell.'),
                when(
                    'if you asked whose bell it was, on the hill (bell-response = ask)',
                    table(L_WELL.bell, {}),
                    table(L_WELL.bellQuiet, {}),
                ),
                ...table(L_WELL.town, {}),
                stage('The Partner turns back to the hero.'),
                ...table(L_WELL.wish, {}),
                stage('The Partner looks down at the water; a "…" over them, and a held silence.'),
                ...table(L_WELL.shock, {}),
                stage('The Partner turns back to the hero.'),
                ...table(L_WELL.unwishAsk, {}),
                choice(
                    WELL_REPLY_CHOICE.id,
                    WELL_REPLY_CHOICE.promptKey,
                    {
                        unwish: table(L_WELL.unwish, {}),
                        met: table(L_WELL.met, {}),
                        sit: [stage('The hero walks onto the rim and sits beside the Partner (set down there under reduced motion).'), ...table(L_WELL.sit, {})],
                    },
                    'partner',
                ),
                stage('The Partner turns to the hero.'),
                ...table(L_WELL.close.slice(0, -1), {}),
                stage('Both look up; the camera holds on the bell.'),
                ...table(L_WELL.close.slice(-1), {}),
                stage('The act card: "Act 2: The Toll. Complete." (ActCompleteDialogComponent).'),
            ],
        },
        { id: 'revisit-kyogre', title: 'Kyogre, again', where: "Stormy Sea boss floor, every visit after Act 2's scene (KYOGRE_REVISIT).", dungeonId: 'stormy-sea', entries: keeperSceneEntries(KYOGRE_REVISIT, 'Kyogre') },
        { id: 'revisit-groudon', title: 'Groudon, again', where: "Magma Cavern boss floor, every visit after Act 2's scene (GROUDON_REVISIT).", dungeonId: 'magma-cavern', entries: keeperSceneEntries(GROUDON_REVISIT, 'Groudon') },
        { id: 'revisit-rayquaza', title: 'Rayquaza, again', where: "Sky Tower boss floor, every visit after Act 2's scene (RAYQUAZA_REVISIT).", dungeonId: 'sky-tower', entries: keeperSceneEntries(RAYQUAZA_REVISIT, 'Rayquaza') },
        { id: 'revisit-jirachi', title: "Jirachi's dream", where: "Wish Cave boss floor, every visit after day 7: Jirachi sleeps, and one of its dreams fights (JIRACHI_REVISIT).", dungeonId: 'wish-cave', entries: keeperSceneEntries(JIRACHI_REVISIT, 'Jirachi') },
        { id: 'revisit-uxie', title: 'Uxie, again', where: "Foggy Forest boss floor, every visit after Act 2's scene (UXIE_REVISIT).", dungeonId: 'foggy-forest', entries: keeperSceneEntries(UXIE_REVISIT, 'Uxie') },
        { id: 'revisit-mesprit', title: 'Mesprit, again', where: "Quicksand Cave boss floor, every visit after Act 2's scene (MESPRIT_REVISIT).", dungeonId: 'quicksand-cave', entries: keeperSceneEntries(MESPRIT_REVISIT, 'Mesprit') },
        { id: 'revisit-azelf', title: 'Azelf, again', where: "Crystal Crossing boss floor, every visit after Act 2's scene (AZELF_REVISIT).", dungeonId: 'crystal-crossing', entries: keeperSceneEntries(AZELF_REVISIT, 'Azelf') },
        {
            id: 'act2-epilogue-mewtwo',
            title: 'Epilogue: Mewtwo pays off',
            where: "Western Cave boss floor, the next visit after the act card (A2-5e, the epilogue campaign; MEWTWO_PAYOFF). Pushed on the boss floor, nudged in the square.",
            beatId: MEWTWO_PAYOFF_BEAT,
            dungeonId: 'western-cave',
            entries: keeperSceneEntries(MEWTWO_PAYOFF, 'Mewtwo'),
        },
        {
            id: 'revisit-mewtwo-heard',
            title: 'Mewtwo, after the pay-off',
            where: 'Western Cave boss floor, every visit after the pay-off (MEWTWO_HEARD).',
            dungeonId: 'western-cave',
            entries: keeperSceneEntries(MEWTWO_HEARD, 'Mewtwo'),
        },
        {
            id: 'act2-epilogue-kecleon-dinner',
            title: "Epilogue: the Kecleon brothers' dinner",
            where: 'The square at dusk, the first entry after the act card (A2-5e, the epilogue campaign; act2-kecleon-dinner.ts). Only for a save whose team carried both messages, the Kecleon board quest (kecleon-messages: claiming the second leg records quest.kecleon-messages), and never once A3-0a has played.',
            beatId: KECLEON_DINNER_BEAT,
            entries: [
                stage("Dusk. The camera on the green Kecleon's counter; one table in front of the brothers' stall, the hero and the Partner sitting at it, facing the stall."),
                ...table(ACT2_DINNER_LINES.open, ACT2_DINNER_CAST),
                ...table(ACT2_DINNER_LINES.table, ACT2_DINNER_CAST),
                ...table(ACT2_DINNER_LINES.meal.slice(0, DINNER_DANCE_LINE), ACT2_DINNER_CAST),
                stage('The hero does the little dance at the table: a two-step wiggle and a hop.'),
                ...table(ACT2_DINNER_LINES.meal.slice(DINNER_DANCE_LINE, DINNER_DANCE_LINE + 1), ACT2_DINNER_CAST),
                stage('The Partner turns to the hero.'),
                ...table(ACT2_DINNER_LINES.meal.slice(DINNER_DANCE_LINE + 1), ACT2_DINNER_CAST),
                stage('The dusk lifts: the next morning.'),
                ...table(ACT2_DINNER_LINES.morning, ACT2_DINNER_CAST),
                ...table(ACT2_DINNER_LINES.close, ACT2_DINNER_CAST),
            ],
        },
        {
            id: 'act2-epilogue-ampharos',
            title: 'Epilogue: Ampharos goes to Saltlight',
            where: "The Landing, on arrival after the act card (A2-5e, the epilogue campaign). Never pushed, the square nudges. The Landing hands it to Saltlight's own map, which tells it at dusk and sends the player back to where they stood (saltlight-region-cutscenes.ts). Told on the Landing over the Saltlight dusk painting only when Saltlight's painting will not load (act2-saltlight-epilogue.ts).",
            beatId: SALTLIGHT_EPILOGUE_BEAT,
            entries: [
                stage('The Landing fades out; Saltlight at dusk. The pair watch from the beach. Ampharos walks along it from the path, past them, to the water\'s edge across from Lanturn.'),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.open, ACT2_SALTLIGHT_EPILOGUE_CAST),
                stage('The pair, watching him go by: who he is to Lanturn, and why the lamp.'),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.why, ACT2_SALTLIGHT_EPILOGUE_CAST),
                stage('Lanturn turns to him: !'),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.meet, ACT2_SALTLIGHT_EPILOGUE_CAST),
                stage("A spark off Ampharos's tail, and the lamp comes up on the tower, brighter than before."),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.lit, ACT2_SALTLIGHT_EPILOGUE_CAST),
                stage('The second bell rings. The light dips, where it always went out, and holds.'),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.bell, ACT2_SALTLIGHT_EPILOGUE_CAST),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.watch, ACT2_SALTLIGHT_EPILOGUE_CAST),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.thanks, ACT2_SALTLIGHT_EPILOGUE_CAST),
                stage('Ampharos walks home along the beach the way he came; the lamp burns on.'),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.close.slice(0, 1), ACT2_SALTLIGHT_EPILOGUE_CAST),
                stage('The pair look up the coast at the lamp.'),
                ...table(ACT2_SALTLIGHT_EPILOGUE_LINES.close.slice(1), ACT2_SALTLIGHT_EPILOGUE_CAST),
                stage('The screen fades, and the player is back on the Landing.'),
            ],
        },
    ],
};

// ─── Act 3 (doc 70), Movements 0 to 3 built, 4 to 7 planned ───

const A3 = ACT3_SQUARE_LINES;
const t3 = (lines: readonly SceneLine[]): ScriptLine[] => table(lines, ACT3_SQUARE_CAST);
const N = ACT3_NORTH_LINES;
const n3 = (lines: readonly SceneLine[]): ScriptLine[] => table(lines, ACT3_NORTH_CAST);

/**
 * A3-4b as it is played: each return job's intro when it is taken (Nib's
 * label) and its outro in the reward scene when it is claimed (#6490).
 */
function returnToSenderEntries(): ScriptEntry[] {
    return RETURN_TO_SENDER_QUEST_IDS.flatMap(id => {
        const quest = STORY_QUESTS.find(q => q.id === id);
        if (!quest) return [];
        return [
            stage(`Taken at the board: ${id}, ${quest.mission.client} on ${quest.mission.dungeonId} floor ${quest.mission.targetFloor}; the keepsake goes in the bag.`),
            ...quest.intro.map(narrator),
            stage('Claimed at the board: the reward scene.'),
            ...quest.outro.map(narrator),
        ];
    });
}

/** The refusal, as the reader shows it: the well's option is labelled by `well-reply`. */
const REFUSAL_SCRIPT: ScriptChoice = {
    choiceId: REFUSAL_CHOICE.id,
    promptKey: REFUSAL_CHOICE.prompt,
    speaker: 'partner',
    options: [
        { id: 'trade', key: optionLabelKey(REFUSAL_CHOICE.prompt, 'trade'), replies: [] },
        ...REFUSAL_WELL_LINES.map(reply => ({
            id: 'well',
            key: optionLabelKey(REFUSAL_CHOICE.prompt, `well-${reply}`),
            replies: [stage(`(offered when the hero answered the well "${reply}", well-reply)`)],
        })),
        { id: 'door', key: optionLabelKey(REFUSAL_CHOICE.prompt, 'door'), replies: [stage('The Partner says nothing at all.')] },
    ],
};

const ACT3: ScriptSection = {
    id: 'act3',
    title: 'Act 3 · Not Chosen. Called.',
    scenes: [
        {
            id: 'act3-square-skips',
            title: 'The square skips',
            where: 'The square, the first entry after the Kecleon dinner (A3-0a, trimmable; act3-square-cutscenes.ts).',
            beatId: 'act3.square-skips',
            entries: [
                stage('The light stutters: dusk, dawn, night, then the right hour (a scripted grade). A shake.'),
                ...t3(A3.skips.open),
                stage("A pan to the brothers' stall. A flicker of night: each Kecleon brother now stands behind the other's counter, green at the TMs, purple at the provisions. A \"?\" over the green one, a \"!\" over the purple one; they turn to each other."),
                ...t3(A3.skips.side),
                stage('Another shake, and a flicker: each brother is back behind his own counter.'),
                ...t3(A3.skips.back),
                when('after the Kecleon dinner (A2-5e, played once kecleon-messages was carried both ways)', t3(A3.skips.dinner), t3(A3.skips.alone)),
                ...t3(A3.skips.persian),
            ],
        },
        {
            id: 'act3-refrain',
            title: 'The Refrain',
            where: 'The square, the entry after the stutter (A3-0b, key scene; act3-square-cutscenes.ts).',
            beatId: 'act3.briefing',
            entries: withStoryMap([
                stage("Team Charm's theme. Alakazam, Charizard and Tyranitar walk in by the gate."),
                ...t3(A3.refrain.arrive),
                ...t3(A3.refrain.east),
                stage('Alakazam unrolls the map: a "?" over him.'),
                ...t3(A3.refrain.map),
                stage('They leave by the gate.'),
                ...t3(A3.refrain.after),
            ], STORY_MAP_STEPS.refrain),
        },
        {
            id: 'act3-corsola-notice',
            title: 'Corsola has stopped selling',
            where: 'The board, from the Refrain until Palkia (A3-0c, a notice; board-notices.ts).',
            entries: [narrator('story.act3.corsola.notice')],
        },
        {
            id: 'act3-halfturn',
            title: 'Halfturn',
            where: "The square, the entry after the Refrain (A3-1a, trimmable). The square hands it to Halfturn's own map, which tells it at noon and sends the player back to where they stood (halfturn-region-cutscene.ts). Told on the square over the Halfturn painting only when the village's painting will not load (act3-square-cutscenes.ts).",
            beatId: 'act3.halfturn',
            entries: [
                stage('The square fades out; Halfturn at noon. The pair stand on the jetty where Lapras set them down, Lapras in the river beside it: …'),
                ...t3(A3.halfturn.open),
                stage('Lapras turns to the pair.'),
                ...t3(A3.halfturn.ferry),
                stage('The pair walk up from the river to the sundial. Hoothoot turns to them: …'),
                ...t3(A3.halfturn.town.slice(0, 1)),
                stage('Slowpoke turns to them.'),
                ...t3(A3.halfturn.town.slice(1, -1)),
                stage('The Partner looks up at the sundial: !'),
                ...t3(A3.halfturn.town.slice(-1)),
                stage('The screen fades, and the player is back in the square.'),
            ],
        },
        { id: 'act3-dialga', title: 'Dialga', where: 'Temporal Tower boss floor, when Act 3 hands it its beat (A3-1b, key scene).', beatId: 'act3.dialga', dungeonId: 'temporal-tower', entries: keeperSceneEntries(DIALGA_FIRST, 'Dialga') },
        {
            id: 'act3-corsola-bound',
            title: 'Corsola, mochi-bound',
            where: 'Spacial Rift floor 12, a mid-run mini-boss in the stairs\' room (doc 70 §8.1, trimmable; floor-encounter.ts).',
            beatId: 'act3.corsola-bound',
            dungeonId: 'spacial-rift',
            entries: mochiEntries(CORSOLA_BOUND, 'Corsola'),
        },
        { id: 'act3-palkia', title: 'Palkia', where: 'Spacial Rift boss floor, when Act 3 hands it its beat (A3-1c, key scene).', beatId: 'act3.palkia', dungeonId: 'spacial-rift', entries: keeperSceneEntries(PALKIA_FIRST, 'Palkia') },
        { id: 'act3-phione', title: 'Phione', where: 'Miracle Sea boss floor, when Act 3 hands it its beat (optional, comedy).', beatId: 'act3.phione', dungeonId: 'miracle-sea', entries: keeperSceneEntries(PHIONE_FIRST, 'Phione') },
        {
            id: 'act3-hour-before',
            title: 'The Hour Before',
            where: "The square, the entry after both Movement 1 Keepers (A3-2a, key scene, personal). The square hands it to the Temporal Tower summit set, which tells it at dusk with the lit door, records the refusal and the beat, and sends the player back to where they stood (region/summit-set-cutscene.ts). Told on the square over the door-of-dusk painting, Palkia folding in with a flash, only when the set's painting will not load (act3-square-cutscenes.ts). Music: the story score's, from the first line.",
            beatId: 'act3.offer',
            entries: [
                stage('The square fades out; the top of Temporal Tower at dusk. The door of dusk stands shut on the clock face, Dialga beside it on the rim. The pair come up the stair to their marks before it, and on the first line Palkia fades in on the rim\'s other side.'),
                ...t3(A3.offer.open),
                ...t3(A3.offer.quarrel),
                ...t3(A3.offer.lane),
                ...t3(A3.offer.offer),
                stage('"Goodnight" starts. Everyone turns to the door: its amber light comes up, and the Partner\'s town at dusk shows through its opening, and only there.'),
                ...t3(A3.offer.door.slice(0, 1)),
                ...t3(A3.offer.visit.slice(0, 1)),
                stage('The pair walk up to the door and fade into its light; the camera rests on the door, the town in it.'),
                ...t3(A3.offer.visit.slice(1, -1)),
                stage('The pair come back out of the light and walk to their marks; the summit again.'),
                ...t3(A3.offer.visit.slice(-1)),
                ...t3(A3.offer.door.slice(1)),
                stage('Four seconds of silence, no box. The Partner walks up to the threshold.'),
                ...t3(A3.offer.threshold),
                stage("The refusal, in the Partner's voice (the prompt carries the Partner's portrait)."),
                REFUSAL_SCRIPT,
                stage('The door\'s light goes out, and the town in it with it.'),
                ...t3(A3.offer.shut),
                stage('Dialga and Palkia face each other again; the score\'s opening comes back under them.'),
                ...t3(A3.offer.hold),
                stage('The Partner fades out down the stair; the hero turns to follow.'),
                ...t3(A3.offer.close),
                stage('The set fades out; back in the square, where the player stood.'),
            ],
        },
        {
            id: 'act3-long-walk',
            title: 'The Long Walk',
            where: "The Skyreach waystation, on the Skyreach Steps map (A3-2b, key scene; skyreach-long-walk-cutscene.ts). The square hands it off at the first entry at or after the next dusk (the real-time wait, doc 70 §15.3): a fade, and the scene plays on arrival.",
            beatId: 'act3.long-walk',
            entries: [
                stage('A dusk grade on the Steps (night after 21:00). Chime stands beside Bronzong at the bell at the top.'),
                stage("The pair walk up the pilgrims' stair from its foot, the Partner a step ahead, the camera with them."),
                stage('Halfway up, the evening bell rings and they stop. The Partner listens up the stair, not looking at the hero.'),
                ...t3(A3.longWalk.count.slice(0, -1)),
                stage('The Partner turns to the hero.'),
                ...t3(A3.longWalk.count.slice(-1)),
                stage('On up to the waystation. Chime tends the bell, gives a note, and turns to the pair.'),
                ...t3(A3.longWalk.chime),
                when('if the team took the cracked ember at Mt. Faraway (faraway-ember = take)', t3(A3.longWalk.ember)),
                stage('The Partner turns to Chime.'),
                ...t3(A3.longWalk.give),
                stage('The Partner steps up and hands the bell over. Chime chimes twice, a ring and a note each time.'),
                ...t3(A3.longWalk.hand),
                when('at night only', [stage('Noctowl, on the lookout, turns to Chime, and the camera takes in both.'), ...t3(A3.longWalk.night)]),
                stage('A fade. The hero is left at the top, to walk home down the stair.'),
            ],
        },
        {
            id: 'act3-empty-post',
            title: 'The empty post',
            where: 'The square, the morning after (A3-3a, key scene). Zangoose keeps the party post from here (party-post-keeper.ts).',
            beatId: 'act3.empty-post',
            entries: [
                stage('No Chimecho at the party post. Zangoose stands at it, and the town is gathered in a half ring in front of it: Pachirisu, Magnemite, Kangaskhan, Chansey, Sentret and Azurill.'),
                ...t3(A3.emptyPost.open),
                ...t3(A3.emptyPost.crowd),
                stage('Nib drifts down from the roof.'),
                ...t3(A3.emptyPost.nib),
                when('if the team reported Team Rascal (rascal-report = report)', t3(A3.emptyPost.report), t3(A3.emptyPost.let)),
                ...t3(A3.emptyPost.bell),
                stage('The hero looks down at the slip box: "?".'),
                ...t3(A3.emptyPost.wrapper),
                stage('Zangoose stays behind the counter.'),
            ],
        },
        {
            id: 'act3-stash',
            title: 'The stash',
            where: "Team Rascal's hideout behind the old mill (A3-3b, key scene). The square hands it to the hideout set, which tells it by day and sends the player back to where they stood (region/hideout-set-cutscenes.ts). Until the set's painting is on the CDN (it waits on its upload), and whenever it will not load, the square tells it over the hideout painting instead, the labels' panel standing in for the camera (act3-square-cutscenes.ts).",
            beatId: 'act3.stash',
            entries: [
                stage('The square fades out; the hideout by day. The pair just inside the door, Sableye and Zangoose by the middle shelf, Nib floating by its own handwriting.'),
                ...t3(A3.stash.open),
                stage("Sableye and Zangoose go to the shelves. The labels' panel comes up: four paper tags, each a face and Nib's words (none for the old dear on Canal Street). The camera goes to each label on the shelves as it is read, its tag singled out, and the panel goes after the last."),
                ...t3(A3.stash.labels),
                stage("Sableye goes to the Partner's cushion, where the bell is; Nib drifts above it."),
                ...t3(A3.stash.bell.slice(0, -1)),
                stage('Sableye walks over to the Partner: "!".'),
                ...t3(A3.stash.bell.slice(-1)),
                stage('The pair step closer; the gang stand together by the middle shelf.'),
                ...t3(A3.stash.why),
                ...t3(A3.stash.slips),
                when('if the team reported Team Rascal (rascal-report = report)', [stage('Magnemite floats in the doorway, and everyone turns to it.'), ...t3(A3.stash.report)]),
                ...t3(A3.stash.decided),
                stage('The set fades out; back in the square, where the player stood.'),
            ],
        },
        {
            id: 'act3-soul-dew',
            title: 'The Soul Dew',
            where: "Spinda's Café in the Guild Grounds, on arrival after the stash (A3-3c, trimmable; act3-soul-dew-cutscene.ts). Never pushed; the square nudges.",
            beatId: SOUL_DEW_BEAT,
            entries: [
                ...table(ACT3_SOUL_DEW_LINES.open, ACT3_SOUL_DEW_CAST),
                when('if Latias went with the team (latias-home = come)', table(ACT3_SOUL_DEW_LINES.come, ACT3_SOUL_DEW_CAST), table(ACT3_SOUL_DEW_LINES.stay, ACT3_SOUL_DEW_CAST)),
                stage('The Soul Dew back on the table. Latias turns to the party.'),
                ...table(ACT3_SOUL_DEW_LINES.why, ACT3_SOUL_DEW_CAST),
                ...table(ACT3_SOUL_DEW_LINES.form, ACT3_SOUL_DEW_CAST),
            ],
        },
        {
            id: 'act3-chime-climb',
            title: 'Up to the waystation',
            where: 'The square, beside the walker, every entry after the stash until the climb (the way into A3-3d; playChimeClimbOffer, act3-square-cutscenes.ts).',
            beatId: 'act3.chime',
            entries: [
                stage('The Partner steps up beside the hero, and the two turn to each other.'),
                choice(CHIME_CLIMB_CHOICE.id, CHIME_CLIMB_CHOICE.prompt, {
                    go: [
                        stage('Both turn to the north road. The Partner takes a step toward it: "!".'),
                        ...t3(A3.climb.go),
                        stage('Into the Skyreach story run (in a party, the whole party).'),
                    ],
                    later: [stage('The Partner: "…".'), ...t3(A3.climb.later)],
                }, 'partner'),
                stage('The Partner goes.'),
            ],
        },
        {
            id: 'act3-chime',
            title: 'Under the waystation bell',
            where: 'Skyreach Steps at night, a one-floor story run, its boss floor (A3-3d, key scene; story-runs.config.ts). Chime falling plays act3.chime.',
            dungeonId: SKYREACH_BELL_ID,
            ledgerBeat: 'act3.chime',
            entries: keeperSceneEntries(CHIME_BELL, 'Chime'),
        },
        {
            id: 'act3-nib',
            title: 'Nib',
            where: "The square, the morning after Chime (A3-4a, key scene). The square hands it to the hideout set, which tells it by day, records nib-nickname and the beat, and sends the player back to where they stood (region/hideout-set-cutscenes.ts). Until the set's painting is on the CDN (it waits on its upload), and whenever it will not load, the square tells it over the hideout painting and gray instead (act3-square-cutscenes.ts). Music: the story score's (story-score.config.ts).",
            beatId: 'act3.nib',
            entries: [
                stage('The square fades out; the hideout by day. ▯▯▯ on its perch on the top shelf, Sableye and Zangoose below it looking up, the pair in from the door.'),
                ...t3(A3.nib.open),
                stage('A gray comes up over the shelves (a graypatch), holds and goes. Between the far shelves, in the gray, a peach-shaped shadow fades in (the Pecharunt sprite, tinted black).'),
                ...t3(A3.nib.shadow.slice(0, 1)),
                stage('The shadow fades; "!" over the hero.'),
                ...t3(A3.nib.shadow.slice(1)),
                ...t3(A3.nib.shelf.slice(0, 7)),
                stage("As ▯▯▯ looks along the shelves, the labels' panel comes up (A3-3b's four tags), and goes on the next line."),
                ...t3(A3.nib.shelf.slice(7)),
                ...t3(A3.nib.taken),
                ...t3(A3.nib.sit),
                choice(NIB_NICKNAME_CHOICE.id, NIB_NICKNAME_CHOICE.prompt, {
                    keepsake: [],
                    tag: [],
                    'hey-you': t3(A3.nib.heyYou),
                }, 'Sableye'),
                { ...t3(A3.nib.tried)[0], params: { nib: 'Keepsake' } },
                stage('From here the nameplate reads "▯ " and the nickname.'),
                ...t3(A3.nib.after),
                stage('The set fades out; back in the square, where the player stood.'),
            ],
        },
        { id: 'revisit-dialga', title: 'Dialga, again', where: "Temporal Tower boss floor, every visit after Act 3's scene (DIALGA_REVISIT).", dungeonId: 'temporal-tower', entries: keeperSceneEntries(DIALGA_REVISIT, 'Dialga') },
        { id: 'revisit-palkia', title: 'Palkia, again', where: "Spacial Rift boss floor, every visit after Act 3's scene (PALKIA_REVISIT).", dungeonId: 'spacial-rift', entries: keeperSceneEntries(PALKIA_REVISIT, 'Palkia') },
        { id: 'revisit-phione', title: 'Phione, again', where: "Miracle Sea boss floor, every visit after Act 3's scene (PHIONE_REVISIT).", dungeonId: 'miracle-sea', entries: keeperSceneEntries(PHIONE_REVISIT, 'Phione') },
        // ─── Movements 4 to 7 (doc 70 §7 to §10), part 2 ───
        {
            id: 'act3-return-to-sender',
            title: 'Return to sender',
            where: "The square's board from A3-4a (A3-4b, trimmable): four story quests, one keepsake each, the job text Nib's label. Whiscash's shell is posted once the other three are claimed, and its claim records the beat.",
            beatId: 'act3.return-to-sender',
            entries: returnToSenderEntries(),
        },
        {
            id: 'act3-worst-oath',
            title: 'The worst oath',
            where: 'The guild desk, any visit after A3-4a (A3-4c, trimmable).',
            beatId: 'act3.worst-oath',
            entries: [...n3(N.oath.open), ...n3(N.oath.words), when('rascal-report = report', n3(N.oath.report))],
        },
        { id: 'act3-giratina', title: 'Giratina', where: "World Abyss boss floor (A3-4d, key scene; yveltal-question). The fight is on Giratina's inverted arena: its colors turned negative, the view turned 90° at two thirds of Giratina's HP and 180° at one third and back on the last hit (the keys turn with it), a door and three paper lanterns hanging in the walls' dark (inverted-arena.config.ts). Under Reduce motion only the colors change. The kite, the teapot and the swing are only in the lines.", beatId: 'act3.giratina', dungeonId: 'world-abyss', entries: keeperSceneEntries(GIRATINA_FIRST, 'Giratina') },
        {
            id: 'act3-grief-talk',
            title: 'The grief talk',
            where: 'The square under a night grade, the entry after Giratina (A3-4e, key scene).',
            beatId: 'act3.grief-talk',
            entries: [
                stage('Night tint.'),
                ...n3(N.grief.open),
                ...n3(N.grief.ask),
                when('yveltal-question = deny', n3(N.grief.deny)),
                when('yveltal-question = silent', n3(N.grief.silent)),
                ...n3(N.grief.talk),
                stage('The hero does the little dance where they sit, and stops halfway: one step of the two-step, then still.'),
                ...n3(N.grief.dance.slice(0, 1)),
                stage('The Partner turns to the hero.'),
                ...n3(N.grief.dance.slice(1, 3)),
                stage('The hero turns to the Partner.'),
                ...n3(N.grief.dance.slice(3)),
            ],
        },
        { id: 'act3-regigigas', title: 'Regigigas', where: 'Concealed Ruins boss floor (optional; the cipher payoff).', beatId: 'act3.regigigas', dungeonId: 'concealed-ruins', entries: keeperSceneEntries(REGIGIGAS_FIRST, 'Regigigas') },
        {
            id: 'act3-star-dreaming',
            title: 'A star, dreaming',
            where: 'The Nightmare floor 6, a sleeper in the stairs\' room (A3-5c, trimmable, nothing reads it; floor-encounter.ts).',
            beatId: 'act3.star-dreaming',
            dungeonId: 'the-nightmare',
            entries: [
                stage('Jirachi asleep on a stone, beside the stairs. The floor music stops as the team walks in.'),
                ...keeperBlock(JIRACHI_DREAMING, JIRACHI_DREAMING.intro, 'Jirachi'),
                stage('It waits for a wave: any emote of the player\'s, or the Partner waves after a few seconds.'),
                when('no emote in time', [narrator(JIRACHI_PARTNER_WAVE_KEY)]),
                ...keeperBlock(JIRACHI_DREAMING, JIRACHI_DREAMING.outro, 'Jirachi'),
            ],
        },
        { id: 'act3-wingull-bound', title: 'A Wingull twin, mochi-bound', where: 'The Nightmare floor 9, a mid-run mini-boss, sleepwalking (doc 70 §8.1, trimmable; floor-encounter.ts).', beatId: 'act3.wingull-bound', dungeonId: 'the-nightmare', entries: mochiEntries(WINGULL_BOUND, 'Wingull') },
        { id: 'act3-cresselia', title: 'Cresselia', where: 'The Nightmare boss floor (A3-5a).', beatId: 'act3.cresselia', dungeonId: 'the-nightmare', entries: keeperSceneEntries(CRESSELIA_FIRST, 'Cresselia') },
        { id: 'act3-pachirisu-bound', title: 'Pachirisu, mochi-bound', where: 'Dark Crater floor 14, a mid-run mini-boss (doc 70 §8.1, trimmable; floor-encounter.ts).', beatId: 'act3.pachirisu-bound', dungeonId: 'dark-crater', entries: mochiEntries(PACHIRISU_BOUND, 'Pachirisu') },
        {
            id: 'act3-mochi-home',
            title: 'The mochi-bound, back home',
            where: 'The board and the square after each is freed (doc 70 §8.1; board-notices.ts, square-pois.ts).',
            entries: [
                when('act3.corsola-bound', [stage('The board, once.'), narrator('story.act3.twins-corsola.notice')]),
                when('act3.wingull-bound', [
                    stage('The board, once: two notices side by side.'),
                    narrator('story.act3.twin-delivering.notice'),
                    narrator('story.act3.twin-awake.notice'),
                ]),
                when('act3.pachirisu-bound, until the map', [stage('Pachirisu, in the flowers on the north road.'), narrator('story.square.townsfolk.pachirisu.4'), narrator('story.square.townsfolk.pachirisu.5')]),
            ],
        },
        { id: 'act3-darkrai', title: 'Darkrai', where: 'Dark Crater boss floor (A3-5b, key scene; darkrai-verdict).', beatId: 'act3.darkrai', dungeonId: 'dark-crater', entries: keeperSceneEntries(DARKRAI_FIRST, 'Darkrai') },
        { id: 'act3-arceus', title: 'Arceus', where: 'Hidden Land boss floor (A3-6a, key scene; Vow 2). The sky of wells is drawn over the top of the view, the same authored sky on every client and every visit; online, a few of its lights pulse for the players playing now (sky-of-wells.ts).', beatId: 'act3.arceus', dungeonId: 'hidden-land', entries: keeperSceneEntries(ARCEUS_FIRST, 'Arceus') },
        { id: 'act3-shaymin', title: 'Shaymin', where: 'Sky Peak Summit boss floor (optional).', beatId: 'act3.shaymin', dungeonId: 'sky-peak-summit', entries: keeperSceneEntries(SHAYMIN_FIRST, 'Shaymin') },
        {
            id: 'act3-road-north',
            title: 'The Observatory',
            where: "The square entry after Arceus (A3-7a, key scene). The square hands it to the Observatory's own map, which tells it by day and sends the player back to where they stood (observatory-region-cutscenes.ts). Told on the square over the Observatory painting with snow light only when the camp's painting will not load (act3-north-cutscenes.ts).",
            beatId: 'act3.the-road-north',
            entries: withStoryMap(
                [
                    stage('The square fades out; the Observatory by day. The pair walk in by the west path to the fire: Alakazam and Tyranitar by the telescope, Charizard across the fire under the map wall, Cubchoo at the wall, Deino by the fire.'),
                    ...n3(N.observatory.open),
                    stage('Charizard: 💢 at every "not you". Tyranitar turns to him on "…Boss."; Alakazam looks up as the spoon stops, then turns to the pair.'),
                    ...n3(N.observatory.talk.slice(0, -1)),
                    stage('Cubchoo turns to the pair: …'),
                    ...n3(N.observatory.talk.slice(-1)),
                    ...n3(N.observatory.doors),
                    stage('The screen fades, and the player is back in the square.'),
                ],
                STORY_MAP_STEPS.observatory,
            ),
        },
        { id: 'act3-reshiram', title: 'Reshiram', where: 'Wyvern Hill boss floor, if it is the first door taken (A3-7b).', beatId: 'act3.reshiram', dungeonId: 'wyvern-hill', entries: keeperSceneEntries(RESHIRAM_FIRST, 'Reshiram') },
        { id: 'act3-zekrom', title: 'Zekrom', where: 'Far Amp Plains boss floor, if it is the first door taken (A3-7b).', beatId: 'act3.zekrom', dungeonId: 'far-amp-plains', entries: keeperSceneEntries(ZEKROM_FIRST, 'Zekrom') },
        {
            id: 'act3-charizard-goes',
            title: 'Charizard goes',
            where: "The square entry after the dragon (A3-7c, key scene). Records north-dragon from the dragon that played, then hands the scene to the Observatory's own map, which tells it at dawn and sends the player back to where they stood (observatory-region-cutscenes.ts). Told on the square over the Observatory painting under a dawn flare only when the camp's painting will not load (act3-north-cutscenes.ts).",
            beatId: 'act3.charizard-goes',
            entries: [
                stage('The square fades out; the Observatory at dawn. The pair are at the fire with the team.'),
                ...n3(N.charizardGoes.open),
                ...n3(N.charizardGoes.talk.slice(0, 1)),
                stage('Alakazam looks away.'),
                ...n3(N.charizardGoes.talk.slice(1, 3)),
                stage('He looks back at Charizard.'),
                ...n3(N.charizardGoes.talk.slice(3)),
                when('north-dragon = reshiram', n3(N.charizardGoes.reshiram)),
                when('north-dragon = zekrom', n3(N.charizardGoes.zekrom)),
                ...n3(N.charizardGoes.last),
                stage('Charizard rises over the fire and flies off the top of the map. Tyranitar watches him go.'),
                ...n3(N.charizardGoes.gone),
                ...n3(N.charizardGoes.stay.slice(0, 1)),
                stage('The pair turn and walk away west.'),
                ...n3(N.charizardGoes.stay.slice(1)),
                stage('The screen fades, and the player is back in the square.'),
            ],
        },
        { id: 'act3-kyurem', title: 'Kyurem', where: 'Vast Ice Mountain boss floor (A3-7d, key scene).', beatId: 'act3.kyurem', dungeonId: 'vast-ice-mountain', entries: keeperSceneEntries(KYUREM_FIRST, 'Kyurem') },
        {
            id: 'act3-map',
            title: 'The map',
            where: 'The square entry after Kyurem, with the eight required dungeons cleared; over the sky of wells and graypatch gray (A3-7e, key scene). Then the act card.',
            beatId: 'act3.map',
            entries: withStoryMap([
                stage('Black, gray; wind only.'),
                ...n3(N.map.open),
                ...n3(N.map.hold),
                stage('Silenced mid-sentence: the line stops typing on "about" and never finishes, the box stays open, and its nameplate turns to ▯▯▯, the face gray.'),
                ...n3(N.map.grey),
                ...n3(N.map.boss),
                ...n3(N.map.after),
                ...n3(N.map.walk),
                stage('The act card: ACT 3: NOT CHOSEN. CALLED. Complete.'),
            ], STORY_MAP_STEPS.summit),
        },
        {
            id: 'act3-epilogue-charizard-letter',
            title: "Epilogue: Charizard's letter",
            where: "The square, at the job board: the letter's notice, pinned from the morning after the card, and its Read it button (doc 70 §10.1; board-notices.ts; act3-north-cutscenes.ts).",
            beatId: 'act3.epilogue.charizard-letter',
            entries: [
                stage('The hero and the Partner stand side by side in front of the board, turned to it. The camera pans to the board.'),
                ...n3(N.letter.open),
                ...n3(N.letter.text),
                stage('The Partner looks back to the hero: "…".'),
                when('north-dragon = reshiram', n3(N.letter.reshiram)),
                when('north-dragon = zekrom', n3(N.letter.zekrom)),
            ],
        },
        {
            id: 'act3-epilogue-charter',
            title: 'Epilogue: the OVERDUE charter',
            where: "The square, at Persian's bank counter: the OVERDUE notice pinned under the letter, and its Settle up button (doc 70 §10.1; alakazam-charter; board-notices.ts; act3-north-cutscenes.ts). Pay only with 1,000 Poké.",
            beatId: 'act3.epilogue.charter',
            entries: [
                stage("The hero and the Partner walk to the street in front of Persian's counter, the camera panning with them, and turn to her."),
                ...n3(N.charter.open),
                ...n3(N.charter.mochi.slice(0, 4)),
                stage('"!" over the Partner.'),
                ...n3(N.charter.mochi.slice(4)),
                stage('"!" over Persian as she names the fee.'),
                ...n3(N.charter.fee),
                when('fewer than 1,000 Poké', [stage('The Partner: "…".'), ...n3(N.charter.short)]),
                choice(ALAKAZAM_CHARTER_CHOICE.id, ALAKAZAM_CHARTER_CHOICE.prompt, {
                    pay: [stage('The money sound, and a note over Persian.'), ...n3(N.charter.pay)],
                    leave: n3(N.charter.leave),
                }, 'hero'),
            ],
        },
        { id: 'revisit-giratina', title: 'Giratina, again', where: "World Abyss boss floor, every visit after Act 3's scene. The fight is on the same inverted, turning arena as the first.", dungeonId: 'world-abyss', entries: keeperSceneEntries(GIRATINA_REVISIT, 'Giratina') },
        { id: 'revisit-regigigas', title: 'Regigigas, again', where: "Concealed Ruins boss floor, every visit after Act 3's scene.", dungeonId: 'concealed-ruins', entries: keeperSceneEntries(REGIGIGAS_REVISIT, 'Regigigas') },
        { id: 'revisit-cresselia', title: 'Cresselia, again', where: "The Nightmare boss floor, every visit after Act 3's scene.", dungeonId: 'the-nightmare', entries: keeperSceneEntries(CRESSELIA_REVISIT, 'Cresselia') },
        { id: 'revisit-darkrai', title: 'Darkrai, again', where: "Dark Crater boss floor, every visit after Act 3's scene.", dungeonId: 'dark-crater', entries: keeperSceneEntries(DARKRAI_REVISIT, 'Darkrai') },
        { id: 'revisit-arceus', title: 'Arceus, again', where: "Hidden Land boss floor, every visit after Act 3's scene.", dungeonId: 'hidden-land', entries: keeperSceneEntries(ARCEUS_REVISIT, 'Arceus') },
        { id: 'revisit-shaymin', title: 'Shaymin, again', where: "Sky Peak Summit boss floor, every visit after Act 3's scene.", dungeonId: 'sky-peak-summit', entries: keeperSceneEntries(SHAYMIN_REVISIT, 'Shaymin') },
        { id: 'revisit-reshiram', title: 'Reshiram, again', where: 'Wyvern Hill boss floor, every visit after its scene.', dungeonId: 'wyvern-hill', entries: keeperSceneEntries(RESHIRAM_REVISIT, 'Reshiram') },
        { id: 'revisit-zekrom', title: 'Zekrom, again', where: 'Far Amp Plains boss floor, every visit after its scene.', dungeonId: 'far-amp-plains', entries: keeperSceneEntries(ZEKROM_REVISIT, 'Zekrom') },
        { id: 'revisit-kyurem', title: 'Kyurem, again', where: "Vast Ice Mountain boss floor, every visit after Act 3's scene.", dungeonId: 'vast-ice-mountain', entries: keeperSceneEntries(KYUREM_REVISIT, 'Kyurem') },
    ],
};

const A4 = ACT4_SQUARE_LINES;
/** `ACT4_SQUARE_VOICES`, named as the box names them: the "?" face and this name. */
const A4_VOICE_NAMES: Readonly<Record<keyof typeof ACT4_SQUARE_VOICES, string>> = { everyone: 'Everyone' };
const t4 = (lines: readonly SceneLine[]): ScriptLine[] =>
    table(lines, { ...ACT4_SQUARE_CAST, ...ACT4_RETURN_VOICE_CAST }).map(line =>
        Object.hasOwn(A4_VOICE_NAMES, line.speaker)
            ? {
                  ...line,
                  speaker: A4_VOICE_NAMES[line.speaker as keyof typeof A4_VOICE_NAMES],
                  voice: ACT4_SQUARE_VOICES[line.speaker as keyof typeof ACT4_SQUARE_VOICES],
              }
            : line,
    );
/** A4-7e's Kecleon bargain (`act4-kecleon-bargain` in hub-chatter.ts): the green brother at `shop` first, then the TM shop's, in turn. */
const KECLEON_BARGAIN: readonly SceneLine[] = [
    { who: 'kecleon', key: 'story.chatter.act4-kecleon-bargain.1' },
    { who: 'tmshop', key: 'story.chatter.act4-kecleon-bargain.2' },
    { who: 'kecleon', key: 'story.chatter.act4-kecleon-bargain.3' },
    { who: 'tmshop', key: 'story.chatter.act4-kecleon-bargain.4' },
];
const F4 = ACT4_FESTIVAL_LINES;
const t4f = (lines: readonly SceneLine[]): ScriptLine[] => table(lines, ACT4_FESTIVAL_SPEAKERS);
const DESCENT = (floors: number, full: number) => stage(`A story descent: ${floors} of ${full} floors. The stairs below the Keeper are roped off.`);

const ACT4: ScriptSection = {
    id: 'act4',
    title: 'Act 4 · The Silent Chasm',
    scenes: [
        {
            id: 'act4-two-seats',
            title: 'Two seats',
            where: "The square, the entry after Charizard's letter and the charter (A4-0a, key scene; act4-square-cutscenes.ts). Staged at the crossroads stone. From here Tyranitar walks the three Paths and the Chasm as a guest ally (story-guests.ts).",
            beatId: 'act4.two-seats',
            entries: withStoryMap([
                stage('Tyranitar sits on the crossroads stone, facing down. The walker hides; the hero and the Partner stand below the stone, facing up. The camera is on the stone.'),
                ...t4(A4.twoSeats.open),
                stage("Starly flies in and lands on Tyranitar's head, and stays there for the rest of the scene."),
                ...t4(A4.twoSeats.starly),
                ...t4(A4.twoSeats.map.slice(0, -1)),
                stage('The hero holds up the map, which they picked up in the snow: a sparkle on it.'),
                ...t4(A4.twoSeats.map.slice(-1)),
                ...t4(A4.twoSeats.margin.slice(0, 1)),
                stage('A "…" over the Partner.'),
                ...t4(A4.twoSeats.margin.slice(1)),
                ...t4(A4.twoSeats.come.slice(0, 1)),
                stage('Tyranitar turns up, to the bird on his head.'),
                ...t4(A4.twoSeats.come.slice(1, 2)),
                stage('Starly: ♪'),
                ...t4(A4.twoSeats.come.slice(2, 3)),
                stage('Tyranitar turns back down.'),
                ...t4(A4.twoSeats.come.slice(3)),
                stage('A "…" over Tyranitar on his wordless line.'),
                ...t4(A4.twoSeats.plain),
                stage('The camera pans to the Dungeon Gate.'),
                ...t4(A4.twoSeats.road),
            ], STORY_MAP_STEPS.twoSeats),
        },
        {
            id: 'act4-harrowfield',
            title: 'Harrowfield',
            where: "The square, the entry after Two seats (A4-1a, trimmable). The beat is the shrine carrot. The square hands it to Harrowfield's own map, which tells it by day and sends the player back to where they stood (harrowfield-region-cutscene.ts). Told on the square over the Harrowfield painting only when the village's painting will not load (act4-square-cutscenes.ts).",
            beatId: 'act4.harrowfield',
            entries: withStoryMap([
                stage('The square fades out; Harrowfield by day. The pair walk in by the west road and down the side path to the old stone: Miltank below it, Skwovet by the hay.'),
                ...t4(A4.harrowfield.open),
                stage('Miltank turns to the pair.'),
                ...t4(A4.harrowfield.carrot.slice(0, -1)),
                stage('A sparkle off the stone, then over the Partner: the carrot goes in the bag.'),
                ...t4(A4.harrowfield.carrot.slice(-1)),
                stage('A sparkle off the stone, a purple glint; "!" over the hero.'),
                ...t4(A4.harrowfield.link),
                stage('Skwovet turns to the pair.'),
                ...t4(A4.harrowfield.village.slice(0, 2)),
                stage('The camera takes in Applin by the fence; the pair turn to it.'),
                ...t4(A4.harrowfield.village.slice(2, -2)),
                stage('Applin: …'),
                ...t4(A4.harrowfield.village.slice(-2)),
                stage('The screen fades, and the player is back in the square.'),
            ], STORY_MAP_STEPS.harrowfield),
        },
        {
            id: 'act4-calyrex',
            title: 'Calyrex: the steeds, the meal, the crossing',
            where: "Apple Woods boss floor, when Act 4 hands it its beat (A4-1b, key scene, personal). Calyrex's prompt is one option; the crossing is told over plain black, on purpose.",
            beatId: 'act4.calyrex',
            dungeonId: 'apple-woods',
            entries: [DESCENT(20, 59), ...keeperSceneEntries(CALYREX_FIRST, 'Calyrex')],
        },
        {
            id: 'act4-hold-it',
            title: 'Hold it for me',
            where: 'The square, the entry after Calyrex, under a night grade to "At the End of the Day" (A4-1c, key scene).',
            beatId: 'act4.hold-it',
            entries: [
                stage('Fade to the hill, under a night tint. The walker hides; the hero and the Partner sit side by side, their backs to the camera.'),
                ...t4(A4.holdIt.open),
                ...t4(A4.holdIt.remind),
                ...t4(A4.holdIt.talk.slice(0, 3)),
                stage('The Partner turns to the hero.'),
                ...t4(A4.holdIt.talk.slice(3)),
                stage('A ♪ over the Partner.'),
                stage("Down the hill, at the edge of the lamplight: Pecharunt's shape, a dark silhouette, fading in. It watches the bell."),
                ...t4(A4.holdIt.shadow.slice(0, 2)),
                stage('The Partner turns down the hill: "!".'),
                ...t4(A4.holdIt.shadow.slice(2, 3)),
                stage('The shape fades out.'),
                ...t4(A4.holdIt.shadow.slice(3)),
                stage('The Partner turns back to the hero, and the screen fades back to the square.'),
            ],
        },
        {
            id: 'act4-enamorus',
            title: 'Enamorus',
            where: 'Tiny Meadow boss floor, when Act 4 hands it its beat (A4-1d, optional). The ribbon is the beat having played.',
            beatId: 'act4.enamorus',
            dungeonId: 'tiny-meadow',
            entries: [DESCENT(15, 56), ...keeperSceneEntries(ENAMORUS_FIRST, 'Enamorus')],
        },
        {
            id: 'act4-lastlight',
            title: 'Lastlight',
            where: "The square, the entry after Hold it for me (A4-2a, trimmable). The square hands it to Lastlight's own map, which tells it at dusk and sends the player back to where they stood (lastlight-region-cutscenes.ts); the lamp burns on the map from then on. Told on the square over the Lastlight painting only when the outpost's painting will not load (act4-square-cutscenes.ts).",
            beatId: 'act4.lastlight',
            entries: withStoryMap(
                [
                    stage("The square fades out; Lastlight at dusk. The pair walk in by the west road to Kirlia's board, Kirlia beside it. The camera goes on down the road to the unlit lamp, Lampent floating by it, Spiritomb below."),
                    ...t4(A4.lastlight.open),
                    stage('Lampent: …'),
                    ...t4(A4.lastlight.lamp.slice(0, 1)),
                    stage('The lamp comes up on its post. Up the road, Kirlia: !'),
                    ...t4(A4.lastlight.lamp.slice(1, 3)),
                    stage('Spiritomb: ♪'),
                    ...t4(A4.lastlight.lamp.slice(3)),
                    stage('Back at the board: Kirlia turns to the pair.'),
                    ...t4(A4.lastlight.board.slice(0, 2)),
                    stage('Kirlia, to the hero: ?'),
                    ...t4(A4.lastlight.board.slice(2)),
                    stage('The screen fades, and the player is back in the square.'),
                ],
                STORY_MAP_STEPS.lastlight,
            ),
        },
        {
            id: 'act4-tyranitar-paths',
            title: 'Tyranitar comes along',
            where: "Rock Path, Side Path and Forest Path, floor 1 of each, solo, while that Path's Loyal Three is due: Tyranitar joins as a guest ally, the same words on all three (story-guests.ts). He walks into the Keeper's room with the team.",
            dungeonId: 'rock-path',
            entries: guestLines(TYRANITAR_ROCK_PATH_GUEST),
        },
        {
            id: 'act4-okidogi',
            title: 'Okidogi',
            where: 'Rock Path boss floor (A4-2b, key scene). The chain snap is narrated: no overlay yet.',
            beatId: 'act4.okidogi',
            dungeonId: 'rock-path',
            entries: [DESCENT(15, 75), stage('Tyranitar walks into the room with the team when he came and is still on his feet; he says nothing here.'), ...keeperSceneEntries(OKIDOGI_FIRST, 'Okidogi')],
        },
        {
            id: 'act4-munkidori',
            title: 'Munkidori',
            where: 'Side Path boss floor (A4-2c, key scene).',
            beatId: 'act4.munkidori',
            dungeonId: 'side-path',
            entries: [DESCENT(15, 77), stage('Tyranitar walks into the room with the team when he came and is still on his feet; he says nothing here.'), ...keeperSceneEntries(MUNKIDORI_FIRST, 'Munkidori')],
        },
        {
            id: 'act4-fezandipiti',
            title: 'Fezandipiti',
            where: 'Forest Path boss floor (A4-2d, key scene).',
            beatId: 'act4.fezandipiti',
            dungeonId: 'forest-path',
            entries: [DESCENT(15, 81), stage('Tyranitar walks into the room with the team when he came and is still on his feet; he says nothing here.'), ...keeperSceneEntries(FEZANDIPITI_FIRST, 'Fezandipiti')],
        },
        {
            id: 'act4-masks',
            title: 'Kirlia and the three masks',
            where: "The square, the entry after the third Path (doc 71 §5, trimmable). The square hands it to Lastlight's own map, which tells it at dusk and sends the player back to where they stood (lastlight-region-cutscenes.ts). Told on the square over the Lastlight painting, the masks on its road, only when the outpost's painting will not load (act4-square-cutscenes.ts).",
            beatId: 'act4.masks',
            entries: [
                stage("The square fades out; Lastlight at dusk, the lamp burning down the road. The pair walk in to Kirlia's board and lay the three masks before it."),
                ...t4(A4.masks.open),
                ...t4(A4.masks.talk.slice(0, 1)),
                stage('Kirlia looks down at the masks: …'),
                ...t4(A4.masks.talk.slice(1, -1)),
                stage('The Partner: !'),
                ...t4(A4.masks.talk.slice(-1)),
                stage('The screen fades, and the player is back in the square.'),
            ],
        },
        {
            id: 'act4-ogerpon',
            title: 'Ogerpon',
            where: 'Uproar Forest boss floor (A4-3a, key scene). The first visit is a Hiding floor: three peeks to follow before Ogerpon is on it.',
            beatId: 'act4.ogerpon',
            dungeonId: 'uproar-forest',
            entries: [DESCENT(20, 85), ...keeperSceneEntries(OGERPON_FIRST, 'Ogerpon')],
        },
        {
            id: 'act4-terapagos',
            title: 'Terapagos',
            where: 'Crystal Cave Depths boss floor (A4-3b, optional). The Stellar Lamp is the beat having played.',
            beatId: 'act4.terapagos',
            dungeonId: 'crystal-cave-depths',
            entries: [DESCENT(20, 91), ...keeperSceneEntries(TERAPAGOS_FIRST, 'Terapagos')],
        },
        {
            id: 'act4-festival',
            title: 'Lantern Festival #2',
            where: "Whiscash's pond at the Landing, evening, on arrival there (A4-4a, key scene; act4-festival-cutscene.ts). Found there, never pushed.",
            beatId: 'act4.festival',
            entries: [
                stage('Night on the Landing. A dip to black, and the scene is set at the pier: the hero and the Partner on its boards, every remembered choice on the bank (Bidoof with the gang when bidoof-savings was answered, Tyranitar, the Kecleon brothers, Latias and Latios when latias-home was, Ogerpon, Ampharos at the water\'s edge). Whiscash is reacted over at the pier\'s end.'),
                ...t4f(F4.open),
                stage('Each lantern the narrator describes is set on the water by its owner as the line plays (setLanterns).'),
                when('bidoof-savings = refuse', t4f(F4.bidoofRefuse), t4f(F4.bidoofTake)),
                ...t4f(F4.town),
                when('if the Kecleon dinner played (act2.epilogue.kecleon-dinner)', t4f(F4.kecleonDinner), t4f(F4.kecleonApart)),
                when('latias-home = stay', t4f(F4.latiasStay), t4f(F4.latiasCome)),
                ...t4f(F4.guests),
                when('if the team met Celebi (act2.celebi)', t4f(F4.celebi)),
                ...t4f(F4.jirachi),
                when('blank-lantern = name', t4f(F4.name)),
                when('blank-lantern = song', t4f(F4.song)),
                when('blank-lantern = fit (or unanswered)', t4f(F4.fit)),
                when('if the team has the ribbon (act4.enamorus)', t4f(F4.ribbon)),
                stage('The pair turn to each other, each with a ♪.'),
                ...t4f(F4.dance.slice(0, ACT4_FESTIVAL_DANCE_LINES.hero)),
                stage('The hero does the little dance: a two-step wiggle and a hop.'),
                ...t4f(F4.dance.slice(ACT4_FESTIVAL_DANCE_LINES.hero, ACT4_FESTIVAL_DANCE_LINES.partner)),
                stage('The Partner does the little dance, badly: two rounds, and a stumble on the third (it stops after one step).'),
                ...t4f(F4.dance.slice(ACT4_FESTIVAL_DANCE_LINES.partner)),
                ...t4f(F4.hero),
                stage("The Partner's full lantern lights brightest on the water."),
                stage('The Lamp oath. The cast turns to the pond, a glyph running along the row; then everyone on stage says it in one box, every face in a row (Bidoof and the two Lati only when they stand on the bank).'),
                ...t4f(F4.oath),
                ...t4f(F4.close),
            ],
        },
        {
            id: 'act4-walk',
            title: 'The walk to the gate',
            where: 'The square, the game day after the festival (A4-4b, trimmable; the real-time wait). Opens the Chasm on the map road.',
            beatId: 'act4.walk',
            entries: [
                stage('The walker hides; the hero and the Partner stand where they stood, Tyranitar a step behind them. The keepers stand in at their stations, Whiscash waits by the Old Well.'),
                ...t4(A4.walk.open),
                stage('The pair walks across the square to the well, Tyranitar behind them, the camera with them, then on the well.'),
                ...t4(A4.walk.well),
                when('faraway-ember = take', [stage("The Partner steps to the well's rope post; from here on the cracked bell hangs there."), ...t4(A4.walk.ember)]),
                stage('The camera follows the pair down the road to the gate. The rest of the town lines it; each keeper and each of the town turns to the pair and reacts as their line plays.'),
                ...t4(A4.walk.town),
                stage('The pair steps into the gate, Tyranitar with them.'),
                ...t4(A4.walk.gate),
                stage('The three fade, and the screen fades to black.'),
            ],
        },
        {
            id: 'act4-tyranitar-chasm',
            title: 'Tyranitar comes down',
            where: "Silent Chasm, floor 1, solo, while Pecharunt is due: Tyranitar joins as a guest ally (story-guests.ts). He walks every floor but the last: B40F, Pecharunt's room, is the pair's own.",
            dungeonId: 'silent-chasm',
            entries: guestLines(TYRANITAR_CHASM_GUEST),
        },
        {
            id: 'act4-mouth',
            title: 'The mouth',
            where: 'Silent Chasm B1F, a story floor encounter (A4-5a, key scene).',
            beatId: 'act4.mouth',
            dungeonId: 'silent-chasm',
            entries: [DESCENT(40, 99), ...keeperSceneEntries(DARKRAI_MOUTH, 'Darkrai')],
        },
        {
            id: 'act4-lost-and-found',
            title: 'The Lost and Found',
            where: "Silent Chasm B20F, the descent's halfway floor, a story floor encounter (A4-5b, trimmable). Chime counts three with Tyranitar on his feet beside the team, two without.",
            beatId: 'act4.lost-and-found',
            dungeonId: 'silent-chasm',
            entries: keeperSceneEntries(CHIME_LOST_AND_FOUND, 'Chime'),
        },
        {
            id: 'act4-pecharunt',
            title: 'Pecharunt: the hoard, the unbinding, the farewell, the credits',
            where: "Silent Chasm B40F, the descent's Keeper (A4-5c to A4-6a, key scenes). Phase 1 is one fight with the re-bound Loyal Three as its crew (loyal-mercy lowers each one's HP, solo); everything after it reads this client's own save. act4.unbinding and act4.farewell are recorded after Pecharunt's own beat, each only where due (personal).",
            beatId: 'act4.pecharunt',
            dungeonId: 'silent-chasm',
            entries: keeperSceneEntries(PECHARUNT_FIRST, 'Pecharunt'),
        },
        {
            id: 'act4-unbinding',
            title: 'The unbinding',
            where: "Inside Pecharunt's scene, after Phase 1 (A4-5c, key scene, personal). Recorded after act4.pecharunt, only where due on this save.",
            beatId: 'act4.unbinding',
            dungeonId: 'silent-chasm',
            entries: [stage("Played by Pecharunt's scene above, from Phase 2 to \"Keep it.\". Its turn:"), narrator('story.act4.pecharunt.first.unbind.1')],
        },
        {
            id: 'act4-farewell',
            title: 'The farewell',
            where: "Inside Pecharunt's scene, straight on from the unbinding (A4-5d, key scene, personal; Vow 3 is this client's own).",
            beatId: 'act4.farewell',
            dungeonId: 'silent-chasm',
            entries: [
                stage(
                    "Played by Pecharunt's scene above: the farewell, Vow 3, the hero rising out of the Chasm as a light (a fade under Reduce motion), the bell, a quiet beat, then the white, the credits, and the results titled \"The bell rang\" (never \"Dungeon cleared!\"). Its last line:",
                ),
                partner('story.act4.pecharunt.first.bell.3'),
            ],
        },
        {
            id: 'act4-three-seats',
            title: 'Three seats',
            where: "The square, the first entry after the farewell, on the square's own hill at evening, A1-6's set: the live map, not a painting (A4-6b, key scene; playThreeSeats, hill-set.ts). A player gets the Return straight on when it is due; it is the next point.",
            beatId: 'act4.three-seats',
            entries: withStoryMap([
                stage('The square fades to its hill at evening, as A1-6 set it; the walker hides. Tyranitar sits facing the town with Starly on his head, two empty places beside him. At the footsteps Alakazam walks up the slope to the middle one.'),
                ...t4(A4.threeSeats.open),
                ...t4(A4.threeSeats.talk),
                when('alakazam-charter = pay', t4(A4.threeSeats.pay)),
                ...t4(A4.threeSeats.close),
                stage('The hill fades back to the square.'),
            ], STORY_MAP_STEPS.threeSeats),
        },
        {
            id: 'act4-return',
            title: 'The Return',
            where: "The square's own Old Well at dusk, then the square's own hill at evening, A1-6's set (A4-6c, key scene, personal; return-crossing is this client's own; playReturn, hill-set.ts). Then the act card.",
            beatId: 'act4.return',
            entries: [
                stage('Black. The walker hides; the Partner sits alone on the rim of the Old Well. Dusk tint; the black lifts on the well.'),
                ...t4(A4.return.open),
                stage('The Partner looks down into the well. The voices rise out of it as lines on screen, one after another and overlapping, each after its speaker\'s name; once all are up they hold until the player continues.'),
                ...t4(A4.return.voices),
                when('raikou-wait = forever', t4(A4.return.raikouWaiting), t4(A4.return.raikouRunning)),
                ...t4(A4.return.voicesEnd),
                ...t4(A4.return.lighthouse),
                stage('The voices fade.'),
                ...t4(A4.return.narration),
                ...t4(A4.return.why),
                stage("Black: the hero's side of the crossing, the hero's silhouette in a lamp-lit kitchen."),
                ...t4(A4.return.across),
                choice(RETURN_CROSSING_CHOICE.id, RETURN_CROSSING_CHOICE.prompt, {
                    go: t4(A4.return.go),
                    look: t4(A4.return.look),
                    wait: t4(A4.return.wait),
                }),
                ...t4(A4.return.leave),
                stage('The black lifts on the well.'),
                stage('The bell rings (the sound before the sprite). "A Wish for Peace". The Partner turns round.'),
                ...t4(A4.return.bell),
                stage('The hero comes down the hill path to the well, the bell ringing in their paw.'),
                ...t4(A4.return.arrive),
                stage("The well fades to the square's hill at evening, as A1-6 set it: the pair sit side by side facing the town. A tail flame on the ridge (a flare)."),
                ...t4(A4.return.hill),
                stage('The Partner turns to the hero.'),
                ...t4(A4.return.seen),
                when('vow-3 = remember', t4(A4.return.remember)),
                when('vow-3 = thanks', t4(A4.return.thanks)),
                when('vow-3 = count', t4(A4.return.count)),
                ...t4(A4.return.dance.slice(0, 1)),
                stage('The hero does the little dance where they sit: a two-step wiggle and a hop. The Partner leans in.'),
                ...t4(A4.return.dance.slice(1)),
                stage('The act card: Act 4: The Silent Chasm.'),
            ],
        },
        {
            id: 'act4-names',
            title: 'Names, out loud',
            where: 'The square, the first entry after the act card (A4-7a, key scene). The square hands it to the guild hall, the room under the guild\'s stairs beside Ampharos\'s shop, which tells it on its own floor, records the beat and sends the player back to where they stood (guild-hall-story.ts, guild-hall-names-cutscene.ts). Told on the square over the guild hall painting only when the hall\'s painting will not load (act4-square-cutscenes.ts). Nib is "Nib" from here on.',
            beatId: 'epilogue.names',
            entries: [
                stage('The square fades out; the guild hall. Ampharos with his list at the foot of the ladder, Sentret by its board, Team Rascal either side of the pair on the cobbles, Nib floating between.'),
                ...t4(A4.names.open),
                ...t4(A4.names.call.slice(0, 1)),
                stage('Everyone turns to Nib.'),
                ...t4(A4.names.call.slice(1, 2)),
                stage('The name rings: a ♪ over Nib, and the "name returned" stinger.'),
                ...t4(A4.names.call.slice(2)),
                stage('Nib starts: a hop (none under Reduce motion) and a "!".'),
                ...t4(A4.names.nib),
                when('if Nib had a nickname (nib-nickname)', t4(A4.names.nickname)),
                ...t4(A4.names.gang),
                stage('The hall fades out; back in the square, where the player stood.'),
            ],
        },
        {
            id: 'act4-post',
            title: 'The post',
            where: "The square (A4-7b, key scene). The party post is Chime's again from here.",
            beatId: 'epilogue.post',
            entries: [
                ...t4(A4.post.open),
                ...t4(A4.post.bell),
                when('chime-verdict = forgive', t4(A4.post.forgive)),
                when('chime-verdict = blame', t4(A4.post.blame)),
                when('chime-verdict = silent (or unanswered)', t4(A4.post.silent)),
                ...t4(A4.post.ask),
                choice(CHIME_POST_CHOICE.id, CHIME_POST_CHOICE.prompt, { yours: [], zangoose: [], point: [] }, 'hero'),
                ...t4(A4.post.handover),
                stage('Chime takes the post.'),
                ...t4(A4.post.count),
            ],
        },
        {
            id: 'act4-evensong',
            title: 'Evensong',
            where: "The square, the entry after the post (A4-7c, key scene). The square hands it to Evensong, the Partner's town, a walkable district this scene's beat opens on the Set Out gate's region strip, which tells it at dusk and sends the player back to where they stood (evensong-region-cutscene.ts). Told on the square over its painting only when the district's painting will not load (playEvensong, act4-square-cutscenes.ts).",
            beatId: 'epilogue.evensong',
            entries: [
                stage('The square fades out; Evensong at dusk. The pair walk in by the lane from the square to the bakery, where Slurpuff stands at the door.'),
                ...t4(A4.evensong.open),
                ...t4(A4.evensong.lane.slice(0, EVENSONG_DANCE_LINE)),
                stage('The Partner does the little dance: a two-step wiggle and a hop.'),
                ...t4(A4.evensong.lane.slice(EVENSONG_DANCE_LINE)),
                ...t4(A4.evensong.lamps),
                ...t4(A4.evensong.step),
                stage('"Goodnight", from the tower.'),
                ...t4(A4.evensong.tower),
                when('blank-lantern = name', t4(A4.evensong.name)),
                when('blank-lantern = song', t4(A4.evensong.song)),
                when('blank-lantern = fit', t4(A4.evensong.fit)),
                ...t4(A4.evensong.river),
                stage('The screen fades, and the player is back in the square.'),
            ],
        },
        {
            id: 'act4-well',
            title: 'The well',
            where: 'The Old Well in the square, at dusk (A4-7d, trimmable; act4-square-cutscenes.ts). Played only when faraway-ember = take; recorded either way.',
            beatId: 'epilogue.well',
            entries: [
                stage('A dusk grade. The hero and the Partner stand before the Old Well, where the cracked bell hangs, and the camera pans to it.'),
                stage('Ho-Oh flies down from above to hover over the bell, looking at it.'),
                ...t4(A4.well.open),
                stage('Ho-Oh turns to the pair.'),
                ...t4(A4.well.hooh),
                stage('The bell sparkles. Ho-Oh flies off over the top of the frame.'),
                ...t4(A4.well.close),
            ],
        },
        {
            id: 'act4-road-home',
            title: "D's road comes home",
            where: 'The job board, once, after the Return, for a save that read the canceled escort (A1-8; board-notices.ts).',
            entries: [stage('The board, once.'), narrator('story.act4.road-home.notice')],
        },
        {
            id: 'act4-ambient',
            title: 'The days after',
            where: "The square, from the end of Act 4's epilogue on (A4-7e, trimmable; square-chalk-star.ts, square-pois.ts, board-notices.ts, hub-chatter.ts): what the town says and shows over the following days.",
            entries: [
                stage('A small star drawn in chalk on the crossroads stone, where Jirachi slept. The player walks up to it.'),
                ...CHALK_STAR_LINES.map(narrator),
                stage('Pecharunt, small and sulky, by the Old Well, holding a lantern wrong. It stays. One line a talk, in turn.'),
                as('Pecharunt')('story.square.townsfolk.pecharunt.1'),
                as('Pecharunt')('story.square.townsfolk.pecharunt.2'),
                as('Pecharunt')('story.square.townsfolk.pecharunt.3'),
                stage('The job board, once: a notice from Cubchoo.'),
                narrator('story.act4.epilogue.cubchoo.notice'),
                stage("Overheard in the square, between the Kecleon shop and the TM shop: ambient chatter, over the speakers' heads."),
                ...t4(KECLEON_BARGAIN).map(line => ({ ...line, bubble: true as const })),
            ],
        },
        { id: 'revisit-calyrex', title: 'Calyrex, again', where: "Apple Woods boss floor, every visit after Act 4's scene.", dungeonId: 'apple-woods', entries: keeperSceneEntries(CALYREX_REVISIT, 'Calyrex') },
        { id: 'revisit-enamorus', title: 'Enamorus, again', where: "Tiny Meadow boss floor, every visit after Act 4's scene.", dungeonId: 'tiny-meadow', entries: keeperSceneEntries(ENAMORUS_REVISIT, 'Enamorus') },
        { id: 'revisit-okidogi', title: 'Okidogi, again', where: "Rock Path boss floor, every visit after Act 4's scene.", dungeonId: 'rock-path', entries: keeperSceneEntries(OKIDOGI_REVISIT, 'Okidogi') },
        { id: 'revisit-munkidori', title: 'Munkidori, again', where: "Side Path boss floor, every visit after Act 4's scene.", dungeonId: 'side-path', entries: keeperSceneEntries(MUNKIDORI_REVISIT, 'Munkidori') },
        { id: 'revisit-fezandipiti', title: 'Fezandipiti, again', where: "Forest Path boss floor, every visit after Act 4's scene.", dungeonId: 'forest-path', entries: keeperSceneEntries(FEZANDIPITI_REVISIT, 'Fezandipiti') },
        { id: 'revisit-ogerpon', title: 'Ogerpon, again', where: "Uproar Forest boss floor, every visit after Act 4's scene.", dungeonId: 'uproar-forest', entries: keeperSceneEntries(OGERPON_REVISIT, 'Ogerpon') },
        { id: 'revisit-terapagos', title: 'Terapagos, again', where: "Crystal Cave Depths boss floor, every visit after Act 4's scene.", dungeonId: 'crystal-cave-depths', entries: keeperSceneEntries(TERAPAGOS_REVISIT, 'Terapagos') },
        { id: 'revisit-pecharunt', title: 'Pecharunt, again', where: "Silent Chasm boss floor, every visit after Act 4's scene.", dungeonId: 'silent-chasm', entries: keeperSceneEntries(PECHARUNT_REVISIT, 'Pecharunt') },
    ],
};

/** The whole story, in order. A later act appends its sections here. */
export const STORY_SCRIPT: readonly ScriptSection[] = [ACT1_OPENING, SQUARE, ACT1_KEEPERS, KEEPER_REVISITS, OFF_STORY_KEEPERS, GUARDIAN_TEMPLATE, ACT2, ACT3, ACT4];

// ─── reading it ───

/** One rendered row of a scene: entries flattened, each with its indent. */
export type ScriptRow =
    | {
          kind: 'line';
          depth: number;
          speaker: ScriptSpeaker;
          key: string;
          params?: Readonly<Record<string, string>>;
          bubble?: true;
          thought?: true;
          /** Who says it in unison (`ScriptLine.chorus`), each named as a lone line names them. */
          chorus?: readonly ScriptSpeaker[];
      }
    | { kind: 'prompt'; depth: number; speaker: ScriptSpeaker; key: string; choiceId: string }
    | { kind: 'option'; depth: number; key: string; id: string }
    | { kind: 'condition'; depth: number; text: string }
    | { kind: 'direction'; depth: number; text: string };

/** A scene's entries as rows in reading order: choices indent their options, options their replies. */
export function scriptRows(entries: readonly ScriptEntry[], depth = 0): ScriptRow[] {
    const rows: ScriptRow[] = [];
    for (const entry of entries) {
        if (isScriptChoice(entry)) {
            rows.push({ kind: 'prompt', depth, speaker: entry.speaker ?? 'narrator', key: entry.promptKey, choiceId: entry.choiceId });
            for (const option of entry.options) {
                rows.push({ kind: 'option', depth: depth + 1, key: option.key, id: option.id });
                rows.push(...scriptRows(option.replies, depth + 2));
            }
        } else if (isScriptConditional(entry)) {
            rows.push({ kind: 'condition', depth, text: capitalise(entry.condition) });
            rows.push(...scriptRows(entry.entries, depth + 1));
            if (entry.otherwise?.length) {
                rows.push({ kind: 'condition', depth, text: 'Otherwise' });
                rows.push(...scriptRows(entry.otherwise, depth + 1));
            }
        } else if (isScriptLine(entry)) {
            rows.push({
                kind: 'line',
                depth,
                speaker: entry.speaker,
                key: entry.key,
                ...(entry.params ? { params: entry.params } : {}),
                ...(entry.bubble ? { bubble: true as const } : {}),
                ...(entry.thought ? { thought: true as const } : {}),
                ...(entry.chorus ? { chorus: entry.chorus.map(member => member.speaker) } : {}),
            });
        } else {
            rows.push({ kind: 'direction', depth, text: entry.direction });
        }
    }
    return rows;
}

/** Every i18n key the script names (lines, prompts, option labels), in order, deduplicated. */
export function scriptKeys(sections: readonly ScriptSection[] = STORY_SCRIPT): string[] {
    const keys = new Set<string>();
    for (const scene of sections.flatMap(section => section.scenes)) {
        for (const row of scriptRows(scene.entries)) {
            if (row.kind === 'line' || row.kind === 'prompt' || row.kind === 'option') keys.add(row.key);
        }
    }
    return [...keys];
}

function capitalise(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}
