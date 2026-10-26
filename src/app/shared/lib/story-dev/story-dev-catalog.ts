/**
 * What the story browser lists, built from the registries
 * (Settings → Developer → Story browser, owner 2026-10-26: "i am not sure
 * what our game has to offer as a whole and I need to start testing
 * everything + dialogs").
 *
 * - Acts and chapters are the campaign registry's campaigns and beats.
 * - Cutscenes are the story line's playable steps (`story-timeline.ts`).
 * - Dialogs are the `story.*` subtree of the live translation pack: every
 *   node that holds lines is one dialog, its lines in key order.
 * - Quests are `STORY_QUESTS`, with their chains.
 *
 * The one hand-written table is `STORY_BEAT_DEV_INFO`: a human name and
 * chapter number per beat, plus what the beat's scene writes that the
 * registry cannot say (a one-shot flag, a plot deed). It is held to the
 * registry by `story-dev-catalog.spec.ts`: a beat without a row, or a row
 * without a beat, fails the suite, and the UI falls back to the beat id so
 * a new beat is listed even before it is named.
 *
 * Developer-only, so English inline (no i18n keys). Pure: no Angular.
 */
import type { StoryCampaign } from '../story/campaign';
import type { StoryBeatEffects, StoryStep, TimelineDungeon } from './story-timeline';

export interface StoryBeatDevInfo {
    /** Doc 15's / doc 19's numbering, e.g. 'A1-4'. */
    chapter: string;
    title: string;
    /** Where it plays and what drives it, for the row's note. */
    scene: string;
    effects?: StoryBeatEffects;
}

/**
 * Every shipped beat, named. Chapter numbers are doc 15's (Act 1) and
 * doc 19's order (the Square). Effects are the writes the beat's own scene
 * makes beside `markBeat`, read from the scenes:
 * `act1.tutorial` — `DungeonScene`'s memory room sets `tutorial-child-found`
 * and the run's settlement grants the tutorial tent;
 * `act1.alakazam-sighting` — `HubWorldScene` sets `team-alakazam-intro`;
 * `square.plot` — `HubWorldScene` grants the plot (`HomeDeedsService.grantPlot`).
 */
export const STORY_BEAT_DEV_INFO: Readonly<Record<string, StoryBeatDevInfo>> = {
    'act1.awakening': {
        chapter: 'A1-1',
        title: 'The awakening on the beach',
        scene: 'Beach cold open (BeachIntroScene). Plays before the square is ever reached.',
    },
    'act1.tutorial': {
        chapter: 'A1-1b',
        title: 'The lost child: plea, rescue and thanks',
        scene: 'Plea on the beach, the tutorial run, then the family thanks you at home (PlotScene).',
        effects: { flags: ['tutorial-child-found'], grants: ['tutorial-plot'] },
    },
    'act1.bidoof': {
        chapter: 'A1-2',
        title: 'Bidoof at Tiny Woods',
        scene: 'Boss floor of Tiny Woods: the first boss intro and outro (savings choice).',
    },
    'act1.alakazam-sighting': {
        chapter: 'A1-3',
        title: 'Team Alakazam passes through',
        scene: 'Square entry after Tiny Woods falls.',
        effects: { flags: ['team-alakazam-intro'] },
    },
    'act1.guild-induction': {
        chapter: 'A1-4',
        title: "The Lampkeepers' Guild induction",
        scene: 'The guild desk in the square (pushed on the next square entry if you never walk up).',
    },
    'act1.first-graypatch': {
        chapter: 'A1-5',
        title: 'The first graypatch',
        scene: 'An injected room on Mt. Thunder floor 3.',
    },
    'act1.vignette-bell': {
        chapter: 'A1-6',
        title: 'The evening bell',
        scene: 'Square entry after Mt. Blaze falls.',
    },
    'act1.mewtwo': {
        chapter: 'A1-7',
        title: 'Mewtwo at Western Cave',
        scene: 'Boss floor of Western Cave.',
    },
    'act1.wrongness-posted': {
        chapter: 'A1-8a',
        title: 'The wrong job is posted',
        scene: 'The job board in the square.',
    },
    'act1.wrongness-1': {
        chapter: 'A1-8b',
        title: 'The board cancels the job',
        scene: 'The job board in the square.',
    },
    'act1.lugia': {
        chapter: 'A1-9',
        title: 'Lugia, the Act 1 finale',
        scene: 'Boss floor of Surrounded Sea.',
    },
    'home.arrival': {
        chapter: 'A1-H',
        title: 'Arriving home for the first time',
        scene: 'The plot (PlotScene), once Persian has granted it.',
    },
    'square.charter': {
        chapter: 'S-1',
        title: 'The founding charter',
        scene: 'Square entry after the guild induction: Ampharos and the ledger, then the Team Log opens.',
    },
    'square.chat-intro': {
        chapter: 'S-2',
        title: 'The Quick Chat badge',
        scene: 'The guild desk in the square.',
    },
    'square.plot': {
        chapter: 'S-3',
        title: 'Persian grants the west-road plot',
        scene: 'Square entry, then a walk to the new plot.',
        effects: { grants: ['plot'] },
    },
    'square.pond': {
        chapter: 'S-4',
        title: 'Whiscash Pond opens',
        scene: 'The Landing (south road) after Frosty Forest falls.',
    },
    'square.yard': {
        chapter: 'S-5',
        title: 'The Play Yard opens',
        scene: 'The Guild Grounds (north road) after Mt. Thunder falls.',
    },
    'square.post-intro': {
        chapter: 'S-6',
        title: "Pelipper's post station",
        scene: 'The Landing (south road).',
    },
};

/** Effects keyed by beat id, for `buildStoryTimeline`. */
export function storyBeatEffects(): Record<string, StoryBeatEffects> {
    const out: Record<string, StoryBeatEffects> = {};
    for (const [id, info] of Object.entries(STORY_BEAT_DEV_INFO)) {
        if (info.effects) out[id] = info.effects;
    }
    return out;
}

/** "act1.guild-induction" → "Act1 guild induction": the fallback name for an unnamed beat. */
export function prettyId(id: string): string {
    const words = id.replace(/[._-]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One row of the story browser: a step of the line, named. */
export interface StoryPointRow {
    /** Stable across rebuilds (`stepId`): what coverage marks are keyed by. */
    id: string;
    index: number;
    kind: StoryStep['kind'];
    /** The campaign it belongs to, or 'dungeons' for a boss/clear step. */
    group: string;
    chapter: string;
    title: string;
    note: string;
    /** A cutscene plays here (every beat and every story boss; not a plain clear). */
    cutscene: boolean;
    beatId?: string;
    dungeonId?: string;
}

export function storyPointRows(
    steps: readonly StoryStep[],
    dungeons: readonly TimelineDungeon[],
    bossSpecies: (dungeonId: string) => string,
): StoryPointRow[] {
    const nameOf = (id: string) => dungeons.find(d => d.id === id)?.displayName ?? prettyId(id);
    return steps.map(step => {
        if (step.kind === 'beat') {
            const info = STORY_BEAT_DEV_INFO[step.beat.id];
            return {
                id: `beat:${step.beat.id}`,
                index: step.index,
                kind: step.kind,
                group: step.campaignId,
                chapter: info?.chapter ?? '—',
                title: info?.title ?? prettyId(step.beat.id),
                note: info?.scene ?? `Home: ${describeHome(step.beat.home)}`,
                cutscene: true,
                beatId: step.beat.id,
                ...(step.dungeonId ? { dungeonId: step.dungeonId } : {}),
            };
        }
        const dungeon = nameOf(step.dungeonId);
        return {
            id: `${step.kind}:${step.dungeonId}`,
            index: step.index,
            kind: step.kind,
            group: 'dungeons',
            chapter: step.kind === 'boss' ? 'Boss' : 'Clear',
            title:
                step.kind === 'boss'
                    ? `${bossSpecies(step.dungeonId)} at ${dungeon}`
                    : `Clear ${dungeon} (${bossSpecies(step.dungeonId)})`,
            note:
                step.kind === 'boss'
                    ? 'A story boss scene of its own on the first visit (BOSS_ENCOUNTERS).'
                    : 'The guardian template boss; no story scene.',
            cutscene: step.kind === 'boss',
            dungeonId: step.dungeonId,
        };
    });
}

function describeHome(home: StoryCampaign['beats'][number]['home']): string {
    switch (home.kind) {
        case 'hub':
            return 'the square';
        case 'board':
            return 'the job board';
        case 'station':
            return `station ${home.id}`;
        case 'district':
            return home.id;
        case 'boss':
            return `boss of ${home.dungeonId}`;
        case 'floor':
            return `${home.dungeonId} floor ${home.floor}`;
    }
}

// ─── Dialogs ───

/** A namespace of `story.*` the browser lists as dialog, with its label. */
export interface DialogNamespace {
    id: string;
    label: string;
}

/**
 * The `story.*` namespaces that hold spoken lines. Every other namespace is
 * UI copy (buttons, menus, results) and is counted but not listed as dialog.
 */
export const DIALOG_NAMESPACES: readonly DialogNamespace[] = [
    { id: 'act1', label: 'Act 1 story' },
    { id: 'square', label: 'The Square Remembers' },
    { id: 'quest', label: 'Story quests' },
    { id: 'guardian', label: 'Boss guardians' },
    { id: 'chatter', label: 'Town chatter (two NPCs talking)' },
    { id: 'townsfolk', label: 'Townsfolk' },
    { id: 'visitor', label: 'Daily visitors' },
    { id: 'campaign', label: 'Story nudges and summons' },
    { id: 'reward', label: 'Rewards and thanks' },
    { id: 'rescue', label: 'Rescues' },
];

export interface DialogEntry {
    /** The node's full key, the pack path under the story root (act1, guild, oath): coverage keys on it. */
    key: string;
    namespace: string;
    /** Path inside the namespace, for the row: `guild › oath`. */
    title: string;
    /** Full keys of its lines, in order. */
    lines: readonly string[];
    /** The English text of each line, as the pack holds it (placeholders kept). */
    text: readonly string[];
}

export interface DialogGroup {
    namespace: DialogNamespace;
    dialogs: readonly DialogEntry[];
    lineCount: number;
}

/** Numeric keys in number order, then the rest alphabetically. */
function lineOrder(a: string, b: string): number {
    const na = /^\d+$/.test(a) ? Number(a) : NaN;
    const nb = /^\d+$/.test(b) ? Number(b) : NaN;
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    if (!isNaN(na)) return -1;
    if (!isNaN(nb)) return 1;
    return a.localeCompare(b);
}

/**
 * Walk the `story` subtree of a translation pack (`trans.instant('story')`)
 * into dialog groups. A node with string children is one dialog; its object
 * children are dialogs of their own.
 */
export function buildDialogCatalog(
    storyTree: unknown,
    namespaces: readonly DialogNamespace[] = DIALOG_NAMESPACES,
    root = 'story',
): DialogGroup[] {
    const tree = isTree(storyTree) ? storyTree : {};
    return namespaces.map(namespace => {
        const dialogs: DialogEntry[] = [];
        const walk = (node: Record<string, unknown>, path: string[]): void => {
            const keys = Object.keys(node).sort(lineOrder);
            const lineKeys = keys.filter(key => typeof node[key] === 'string');
            if (lineKeys.length > 0) {
                const key = [root, namespace.id, ...path].join('.');
                dialogs.push({
                    key,
                    namespace: namespace.id,
                    title: path.length ? path.join(' › ') : namespace.label,
                    lines: lineKeys.map(line => `${key}.${line}`),
                    text: lineKeys.map(line => node[line] as string),
                });
            }
            for (const key of keys) {
                const child = node[key];
                if (isTree(child)) walk(child, [...path, key]);
            }
        };
        const top = tree[namespace.id];
        if (isTree(top)) walk(top, []);
        return { namespace, dialogs, lineCount: dialogs.reduce((sum, d) => sum + d.lines.length, 0) };
    });
}

function isTree(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Count every string leaf under the `story` subtree (dialog and UI copy alike). */
export function countStoryLines(storyTree: unknown): number {
    if (typeof storyTree === 'string') return 1;
    if (!isTree(storyTree)) return 0;
    return Object.values(storyTree).reduce<number>((sum, child) => sum + countStoryLines(child), 0);
}

// ─── Quests ───

/** The slice of `StoryQuestDef` the chain needs. */
export interface QuestLike {
    id: string;
    title: string;
    requires: { dungeonCleared?: string; rankTier?: number; quest?: string };
    mission: { dungeonId: string };
    setsFlags: readonly string[];
}

export interface QuestChain {
    /** Prerequisite quests, oldest first (the quest itself excluded). */
    quests: readonly string[];
    /** Flags those prerequisites leave behind when claimed. */
    flags: readonly string[];
    /** Dungeons that must be cleared (the chain's `dungeonCleared`s). */
    clears: readonly string[];
    /** Dungeons that must be OPEN: the quest's own and its chain's mission dungeons. */
    opens: readonly string[];
    rankTier: number;
    /** A `requires.quest` naming no quest, if any. */
    missing: readonly string[];
}

export function questChain(questId: string, quests: readonly QuestLike[]): QuestChain {
    const byId = new Map(quests.map(q => [q.id, q]));
    const chain: string[] = [];
    const missing: string[] = [];
    const clears = new Set<string>();
    const opens = new Set<string>();
    let rankTier = 1;
    const seen = new Set<string>();
    let current = byId.get(questId);
    if (!current) return { quests: [], flags: [], clears: [], opens: [], rankTier: 1, missing: [questId] };
    while (current && !seen.has(current.id)) {
        seen.add(current.id);
        if (current.requires.dungeonCleared) clears.add(current.requires.dungeonCleared);
        if (current.requires.rankTier) rankTier = Math.max(rankTier, current.requires.rankTier);
        opens.add(current.mission.dungeonId);
        const prior = current.requires.quest;
        if (!prior) break;
        const next = byId.get(prior);
        if (!next) {
            missing.push(prior);
            break;
        }
        chain.unshift(next.id);
        current = next;
    }
    const flags = chain.flatMap(id => byId.get(id)?.setsFlags ?? []);
    return { quests: chain, flags, clears: [...clears], opens: [...opens], rankTier, missing };
}

// ─── Coverage ───

/** One reviewed mark, keyed by item id (`beat:…`, `boss:…`, `dialog:story.…`, `quest:…`). */
export interface CoverageMark {
    reviewed: boolean;
    notes: string;
    /** ISO stamp of the last change. */
    at: string;
}

export type CoverageState = Readonly<Record<string, CoverageMark>>;

/** Read a stored coverage blob, dropping anything that is not a mark. */
export function parseCoverage(raw: unknown): Record<string, CoverageMark> {
    const out: Record<string, CoverageMark> = {};
    if (!isTree(raw)) return out;
    for (const [id, value] of Object.entries(raw)) {
        if (!isTree(value)) continue;
        const reviewed = value['reviewed'] === true;
        const notes = typeof value['notes'] === 'string' ? value['notes'] : '';
        const at = typeof value['at'] === 'string' ? value['at'] : '';
        if (reviewed || notes) out[id] = { reviewed, notes, at };
    }
    return out;
}

/** One item the export lists, reviewed or not. */
export interface CoverageItem {
    id: string;
    section: string;
    title: string;
}

export interface CoverageExport {
    exportedAt: string;
    reviewed: number;
    total: number;
    items: { id: string; section: string; title: string; reviewed: boolean; notes: string; at: string }[];
}

export function coverageExport(items: readonly CoverageItem[], marks: CoverageState, now: Date): CoverageExport {
    const rows = items.map(item => {
        const mark = marks[item.id];
        return {
            id: item.id,
            section: item.section,
            title: item.title,
            reviewed: mark?.reviewed ?? false,
            notes: mark?.notes ?? '',
            at: mark?.at ?? '',
        };
    });
    return {
        exportedAt: now.toISOString(),
        reviewed: rows.filter(row => row.reviewed).length,
        total: rows.length,
        items: rows,
    };
}

/** The same export as a markdown checklist, grouped by section, notes indented under their item. */
export function coverageMarkdown(data: CoverageExport): string {
    const out = [
        '# Story review coverage',
        '',
        `Exported ${data.exportedAt}: ${data.reviewed} of ${data.total} reviewed.`,
    ];
    const sections = [...new Set(data.items.map(item => item.section))];
    for (const section of sections) {
        const rows = data.items.filter(item => item.section === section);
        out.push('', `## ${section} (${rows.filter(r => r.reviewed).length}/${rows.length})`, '');
        for (const row of rows) {
            out.push(`- [${row.reviewed ? 'x' : ' '}] ${row.title} \`${row.id}\``);
            for (const line of row.notes.split('\n').filter(l => l.trim())) out.push(`    - ${line.trim()}`);
        }
    }
    return out.join('\n') + '\n';
}
