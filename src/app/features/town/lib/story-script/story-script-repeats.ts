/**
 * Each scene's lines play once, in their own scene (owner playtest
 * 2026-11-29: "Luxury is a state of mind was said by my partner twice in
 * two separate scenes").
 *
 * `findScriptRepeats` reads the screenplay (`STORY_SCRIPT`) and reports
 * every spoken line (a line or a choice's prompt; option labels are not
 * speech) that two different scenes say: the same i18n key, or different
 * keys whose English is the same sentence of more than
 * `REPEAT_TEXT_MIN_CHARS` characters (a line copied under a new key).
 * `story-script-repeats.spec.ts` fails on any repeat `ALLOWED_REPEATS`
 * does not name, and on an entry that no longer matches anything, so the
 * list only says what is true today.
 *
 * Every entry carries the reason a player may hear it twice, or why they
 * never do (two scenes a save chooses between). A new repeat is fixed in
 * the scene first; it goes on this list only with a reason a reader can
 * check. Pure: no Angular.
 */
import type { ScriptSection } from './story-script-catalog';
import { scriptRows } from './story-script-catalog';

/** Shorter lines ("…", "Thank you!") are allowed to recur anywhere. */
export const REPEAT_TEXT_MIN_CHARS = 25;

export interface AllowedRepeat {
    /**
     * The keys allowed to recur. A key ending in `*` is a prefix (a template
     * family). For an English repeat, every key that shares the sentence is
     * listed (or covered by a prefix) in ONE entry.
     */
    keys: readonly string[];
    reason: string;
}

export interface ScriptRepeat {
    kind: 'key' | 'text';
    /** One key for a `key` repeat; every key sharing the English for a `text` one. */
    keys: readonly string[];
    /** Scene ids, in script order. */
    scenes: readonly string[];
    /** The English, for a `text` repeat. */
    text?: string;
}

export const ALLOWED_REPEATS: readonly AllowedRepeat[] = [
    {
        keys: ['story.guardian.*'],
        reason:
            'The guardian template: one set of keyed lines that every boss floor without its own scene says with its own ' +
            "{{species}}. Bidoof's first win is the first of them, and each guardian voice reuses the template's lines it does not rewrite.",
    },
    {
        keys: ['story.act1.mew.ahead.*'],
        reason: "Mew's hint for the road ends both ways out of Buried Relic: the quiz passed (mew-quiz) or the fight won (mew-fight). A save hears one.",
    },
    {
        keys: ['story.keeper.reward.revisit', 'story.act1.mewtwo.reward.1'],
        reason:
            "The reward chest's note, not dialogue: every Keeper revisit announces its Poké the same way, and Mewtwo's first win uses the same words.",
    },
    {
        keys: ['story.keeper.mewtwo.revisit.intro.1', 'story.keeper.mewtwo.revisit.challenge.1'],
        reason:
            "Mewtwo's greeting and challenge open every Western Cave revisit: the plain revisit, the epilogue's pay-off (A2-5e) " +
            'and every visit after it. A visit plays one of the three.',
    },
    {
        keys: ['story.keeper.deoxys.forme.*'],
        reason: "Deoxys's call on each forme change, a combat line said whenever it changes, in the first fight and every revisit alike.",
    },
    {
        keys: ['story.act2.jirachi.late.*'],
        reason:
            "Jirachi's greeting for a player who stayed away three game days or more (BALANCE.jirachiWeek.lateAfterDays), said on whichever day of the week that happens.",
    },
    {
        keys: ['story.act3.dragon.outro', 'story.keeper.reshiram.first.intro.3d', 'story.keeper.zekrom.first.intro.2e'],
        reason: "Act 3's dragon pick: Reshiram and Zekrom are rivals (each `excludes` the other), so a save meets one and hears these once.",
    },
    {
        keys: ['story.act4.loyal-mercy.ask'],
        reason: "The Loyal Three's mercy choice: one choice id (loyal-mercy) offered in each of the three fights, and its prompt is a bare ellipsis.",
    },
    {
        keys: ['story.act4.pecharunt.first.unbind.1', 'story.act4.pecharunt.first.bell.3'],
        reason:
            "Pointer rows: the unbinding's and the farewell's own scenes (act4-unbinding, act4-farewell) quote the line where each begins or ends inside Pecharunt's scene, which says it once.",
    },
    {
        keys: [
            'story.keeper.uxie.first.intro.1', 'story.keeper.uxie.wild.first.intro.1',
            'story.keeper.mesprit.first.intro.1', 'story.keeper.mesprit.wild.first.intro.1',
            'story.keeper.azelf.first.intro.1', 'story.keeper.azelf.wild.first.intro.1',
            'story.keeper.reshiram.first.reward', 'story.keeper.reshiram.wild.first.reward',
            'story.keeper.zekrom.first.reward', 'story.keeper.zekrom.wild.first.reward',
            'story.keeper.zekrom.revisit.challenge.1', 'story.keeper.zekrom.wild.revisit.challenge.1',
            'story.act4.munkidori.first.intro.1', 'story.act4.munkidori.wild.first.intro.1',
        ],
        reason:
            'The off-story copy of a Keeper (its `*_WILD_*` spec) is the same meeting outside its story beat and opens on the same ' +
            "narration of the place, or the same reward note. A save that meets the wild copy first hears the place described again when the act sends the team: " +
            'a description of where they stand, kept as written.',
    },
    {
        keys: ['story.keeper.azelf.first.vow.ask', 'story.act4.pecharunt.first.phase2.ask'],
        reason: "A deliberate callback: Pecharunt asks Azelf's Vow 1 question verbatim (keeper-scenes.act4.ts, doc 71).",
    },
    {
        keys: ['story.act4.okidogi.first.reward', 'story.act4.munkidori.first.reward', 'story.act4.fezandipiti.first.reward'],
        reason: "The Loyal Three's reward note, not dialogue: each of the three leaves its toll the same way.",
    },
    {
        keys: ['story.act4.munkidori.first.snap.4', 'story.act4.fezandipiti.first.snap.3'],
        reason: "The Loyal Three's chain re-forming, narrated the same in each of their fights (doc 71: the chain re-forms after each one).",
    },
];

/** Every repeat in the script: keys first, then English, each in script order. */
export function findScriptRepeats(
    sections: readonly ScriptSection[],
    english: (key: string) => string | undefined,
): ScriptRepeat[] {
    const keyScenes = new Map<string, string[]>();
    const textKeys = new Map<string, Map<string, string[]>>();
    const add = (map: Map<string, string[]>, id: string, scene: string) => {
        const scenes = map.get(id) ?? [];
        if (!scenes.includes(scene)) scenes.push(scene);
        map.set(id, scenes);
    };
    for (const scene of sections.flatMap(section => section.scenes)) {
        for (const row of scriptRows(scene.entries)) {
            if (row.kind !== 'line' && row.kind !== 'prompt') continue;
            add(keyScenes, row.key, scene.id);
            const text = english(row.key)?.trim();
            if (!text || text.length <= REPEAT_TEXT_MIN_CHARS) continue;
            const keys = textKeys.get(text) ?? new Map<string, string[]>();
            add(keys, row.key, scene.id);
            textKeys.set(text, keys);
        }
    }
    const repeats: ScriptRepeat[] = [];
    for (const [key, scenes] of keyScenes) {
        if (scenes.length > 1) repeats.push({ kind: 'key', keys: [key], scenes });
    }
    for (const [text, keys] of textKeys) {
        if (keys.size < 2) continue;
        const scenes = [...new Set([...keys.values()].flat())];
        if (scenes.length > 1) repeats.push({ kind: 'text', keys: [...keys.keys()], scenes, text });
    }
    return repeats;
}

export function allowsKey(entry: AllowedRepeat, key: string): boolean {
    return entry.keys.some(pattern => (pattern.endsWith('*') ? key.startsWith(pattern.slice(0, -1)) : key === pattern));
}

/** The entry that allows a repeat (one entry covers every key of it), or undefined. */
export function allowedBy(repeat: ScriptRepeat, allowed: readonly AllowedRepeat[] = ALLOWED_REPEATS): AllowedRepeat | undefined {
    return allowed.find(entry => repeat.keys.every(key => allowsKey(entry, key)));
}
