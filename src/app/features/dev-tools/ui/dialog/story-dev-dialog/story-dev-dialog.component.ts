import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { STORY_DEV_REFUSALS, StoryDevService } from '../../../services/story-dev/story-dev.service';
import type { StoryDevRefusal } from '../../../services/story-dev/story-dev.service';
import { StoryDevCoverageService } from '../../../services/story-dev/story-dev-coverage.service';
import type { StoryDevPanelData, StoryDevTab } from '../../../services/story-dev-panel-data';
import type { OverviewAction, OverviewRow, OverviewSection } from '../../../services/story-dev/game-overview';
import { MapBrowserDialogComponent } from '../map-browser-dialog/map-browser-dialog.component';
import { STORY_QUESTS } from '../../../../story/config/story-quests';
import { DUNGEON_REGISTRY } from '../../../../../shared/config/dungeon-registry';
import { storyCampaigns } from '../../../../story/lib/campaign-registry';
import { coverageExport, coverageMarkdown, storyQuestBeats } from '../../../lib/story-dev/story-dev-catalog';
import type { CoverageItem, DialogEntry, StoryPointRow } from '../../../lib/story-dev/story-dev-catalog';
import { pointForBeat, pointForFlag } from '../../../lib/story-dev/story-dev-arrival';
import { beatChain, writtenBeatIds } from '../../../../town/lib/story-stage/story-timeline';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';
import { StoryScriptReaderComponent } from './story-script-reader.component';
import { JIRACHI_WEEK_LENGTH } from '../../../../story/lib/jirachi-week';
import type { JirachiWait, JirachiWeekState } from '../../../../story/lib/jirachi-week';

/** One act's points, as the Story tab lists them. */
interface PointSection {
    id: string;
    title: string;
    rows: readonly StoryPointRow[];
}

/** The live save's story record, as the Flags tab edits it. */
interface RecordView {
    flags: { id: string; on: boolean }[];
    beats: { id: string; on: boolean }[];
    choices: { id: string; value: string }[];
    clears: string[];
    rankPoints: number;
}

/** Why the Week's next day is not playing, as the Flags tab says it. */
const JIRACHI_WAITS: Readonly<Record<JirachiWait, string>> = {
    'act-not-started': 'Act 2 has not begun (act1.complete is not played).',
    tomorrow: 'waits for the next game day.',
    'sky-tower': 'waits for Sky Tower (act2.rayquaza).',
};

const TABS: readonly { id: StoryDevTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'story', label: 'Story' },
    { id: 'script', label: 'Script' },
    { id: 'dialogs', label: 'Dialogs' },
    { id: 'flags', label: 'Flags' },
    { id: 'coverage', label: 'Coverage' },
];

/**
 * One line at the top of each tab saying what its verbs do (owner,
 * 2026-11-01: "the Play buttons get greyed out or there is a greyed out Make
 * available button that I am not understanding").
 */
export const STORY_DEV_LEGEND: Readonly<Record<StoryDevTab, string>> = {
    overview:
        'Play = watch that point now. Go there = open the station. Hear = read the lines in the story box. ' +
        'Start now = accept the quest and go play it. Every row writes the dev save slot first, except Hear.',
    story:
        'Play = write the save to just before the point and go where it plays. Set only = write the save and stay here. ' +
        'Play the outro (boss points) = Play, then the fight won for you on the first turn, so the post-battle scene plays; press it again to replay. ' +
        'Quests: Start now = write the save, accept the quest and go into its dungeon; Set progress here = write the save to just before it and stay. ' +
        'Intro / Outro = read the lines only; nothing is written.',
    script:
        'The whole story as a screenplay, scene by scene in story order: who says what, every choice with its replies, ' +
        'and the lines only some saves hear. Play = the Story tab\'s Play for that scene. A key shown raw is not in the pack yet.',
    dialogs: 'Play = read the lines in the real story box, then come back here. Nothing is written.',
    flags:
        'Flags change the record and play nothing. Use Story › Play to watch a scene; where a beat or flag is recorded by a point of the line, ' +
        'Play scene goes there.',
    coverage: 'Reviewed marks and notes stay in this browser, not in the save, and survive Restore.',
};

/** Refusals that happen before anything moved: the panel comes back and says them. The rest land on the banner's strip. */
const REOPEN_ON: ReadonlySet<StoryDevRefusal> = new Set<StoryDevRefusal>(['gate', 'backup', 'preview', 'no-scene', 'no-point', 'busy']);

/**
 * Dev tools → Story → Story browser (owner, 2026-10-26: "i am not sure
 * what our game has to offer as a whole and I need to start testing
 * everything + dialogs").
 *
 * - **Overview**: what the game holds, counted from its registries
 *   (`buildGameOverview`), each row with a way in.
 * - **Story**: every point on the story line (`buildStoryTimeline`), by act:
 *   Play writes the save as it stands just before that point and goes where
 *   it plays; Next / Back step along the line; each row shows what it needs.
 * - **Script**: the whole story as a screenplay (`story-script-catalog.ts`),
 *   read-only, each scene with a Play that jumps the save to it.
 * - **Dialogs**: every dialog in the `story` pack, searchable, played in the
 *   real story box on top of this panel.
 * - **Flags**: the live story record, editable.
 * - **Coverage**: a reviewed tick and notes per cutscene, dialog and quest,
 *   exported as JSON or markdown.
 *
 * Every write goes to the dev save slot (`StoryDevStateService`): the real
 * save is parked first and comes back with Restore.
 *
 * Developer-only (the developer-settings gate), so English inline rather than
 * i18n keys, like the map browser.
 */
@Component({
    selector: 'app-story-dev-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibCopyDirective, LibGameButtonDirective, PmdDialogFrameComponent, StoryScriptReaderComponent],
    templateUrl: './story-dev-dialog.component.html',
    styleUrl: './story-dev-dialog.component.scss',
})
export class StoryDevDialogComponent {
    protected readonly dev = inject(StoryDevService);
    protected readonly coverage = inject(StoryDevCoverageService);
    private readonly dialogs = inject(DialogService);
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly data = inject<StoryDevPanelData | null>(DIALOG_DATA, { optional: true }) ?? {};

    protected readonly tabs = TABS;
    protected readonly legend = STORY_DEV_LEGEND;
    protected readonly tab = signal<StoryDevTab>(this.data.tab ?? 'overview');
    protected readonly status = signal<string | null>(this.data.status ?? null);
    /** A story box is up, or a Flags-tab edit is writing: the one in-panel action at a time. */
    protected readonly working = signal(false);

    /** The one strip: what is under way and for how long, or null. */
    protected readonly progressText = computed(() => {
        const progress = this.dev.progress();
        if (!progress) return null;
        return `${progress.label}… (${Math.floor(this.dev.elapsedMs() / 1000)}s)`;
    });

    /** Why no jump can start right now, said once above the actions; null when one can. */
    protected readonly blockerText = computed(() => this.reasonFor(this.dev.blocker()));

    /** What the last write changed, for the status area. */
    protected readonly change = this.dev.lastChange;

    // ─── what there is ───

    private readonly campaigns = storyCampaigns();
    protected readonly overview: OverviewSection[] = this.dev.overview();
    protected readonly points: StoryPointRow[] = this.dev.points();
    protected readonly dialogGroups = this.dev.dialogCatalog();
    protected readonly quests = STORY_QUESTS;
    protected readonly dungeons = DUNGEON_REGISTRY;
    protected readonly writtenBeats = [...writtenBeatIds(this.campaigns)].sort();

    protected readonly pointSections: PointSection[] = [
        ...this.campaigns.map(campaign => ({
            id: campaign.id,
            title: this.overview.find(s => s.id === 'acts')?.rows.find(r => r.id === `act:${campaign.id}`)?.name ?? campaign.id,
            rows: this.points.filter(point => point.group === campaign.id),
        })),
        { id: 'dungeons', title: 'Dungeon bosses and clears on the line', rows: this.points.filter(p => p.group === 'dungeons') },
    ].filter(section => section.rows.length > 0);

    /** The point the slot was last put at, with its row. */
    protected readonly current = computed(() => {
        const index = this.dev.point();
        if (index === null) return null;
        return { index, row: this.points[index] ?? null, atEnd: index >= this.points.length };
    });

    // ─── story tab ───

    protected readonly openChain = signal<string | null>(null);

    protected chainOf(row: StoryPointRow): { beats: readonly string[]; clears: readonly string[]; unknown: readonly string[] } {
        if (!row.beatId) return { beats: [], clears: row.dungeonId ? [row.dungeonId] : [], unknown: [] };
        const chain = beatChain(row.beatId, this.campaigns, storyQuestBeats());
        return { beats: chain.beats, clears: chain.clears, unknown: chain.requiresUnknown };
    }

    protected async play(index: number): Promise<void> {
        await this.travel(() => this.dev.jumpTo(index, { travel: true }));
    }

    /** A boss point's post-battle scene: Play, then the win (`StoryDevService.playBossOutro`, R78). */
    protected async playOutro(index: number): Promise<void> {
        await this.travel(() => this.dev.playBossOutro(index));
    }

    protected async setOnly(index: number): Promise<void> {
        await this.inPlace(() => this.dev.jumpTo(index, { travel: false }), `Save set to just before point ${index + 1}.`);
    }

    protected async step(delta: number): Promise<void> {
        const at = this.dev.point() ?? -1;
        const next = Math.max(0, Math.min(this.points.length - 1, at + delta));
        await this.play(next);
    }

    protected async toEnd(): Promise<void> {
        await this.travel(() => this.dev.jumpToEnd());
    }

    /** Start now: the save written to just before the quest, the quest accepted, and into its dungeon. */
    protected async questStart(questId: string): Promise<void> {
        await this.travel(() => this.dev.jumpToQuest(questId, { mode: 'start' }));
    }

    /** Set progress here: the save written to just before the quest; the panel stays. */
    protected async questSet(questId: string): Promise<void> {
        await this.inPlace(
            () => this.dev.jumpToQuest(questId, { mode: 'set' }),
            `Save set to just before the quest "${this.dev.questTitle(questId)}".`,
        );
    }

    /** Why Back one point is off: at the first point, or nowhere yet. */
    protected backWhy(): string | null {
        const at = this.dev.point();
        if (at === null) return 'nowhere on the line yet';
        return at <= 0 ? 'at the first point' : null;
    }

    /** The point of the line that records a beat (the Flags tab's Play scene), or null. */
    protected pointOfBeat(beatId: string): number | null {
        return pointForBeat(this.dev.timeline().steps, beatId);
    }

    /** The point of the line whose scene writes a flag, or null. */
    protected pointOfFlag(flag: string): number | null {
        return pointForFlag(this.dev.timeline().steps, flag);
    }

    // ─── dialogs tab ───

    protected readonly dialogText = signal('');
    protected readonly dialogNamespace = signal<string>(this.data.tab === 'dialogs' ? 'all' : 'all');
    protected readonly openText = signal<string | null>(null);

    protected readonly filteredDialogs = computed(() => {
        const text = this.dialogText().trim().toLowerCase();
        const namespace = this.dialogNamespace();
        return this.dialogGroups
            .filter(group => namespace === 'all' || group.namespace.id === namespace)
            .map(group => ({
                ...group,
                dialogs: text
                    ? group.dialogs.filter(
                          d => d.key.toLowerCase().includes(text) || d.text.some(line => line.toLowerCase().includes(text)),
                      )
                    : group.dialogs,
            }))
            .filter(group => group.dialogs.length > 0);
    });

    protected async playDialog(lines: readonly string[]): Promise<void> {
        if (this.working()) {
            this.status.set('A story box is already up; close it first.');
            return;
        }
        this.working.set(true);
        try {
            await this.dev.playDialog(lines);
        } finally {
            this.working.set(false);
        }
    }

    protected async playEntry(entry: DialogEntry): Promise<void> {
        await this.playDialog(entry.lines);
    }

    // ─── flags tab ───

    protected readonly record = signal<RecordView | null>(null);
    protected readonly newFlag = signal('');
    protected readonly clearPick = signal(DUNGEON_REGISTRY[0]?.id ?? '');

    protected async loadRecord(): Promise<void> {
        const raw = await this.dev.readRecord();
        const beats = new Set(raw.beats);
        this.record.set({
            flags: Object.entries(raw.flags)
                .map(([id, on]) => ({ id, on: on === true }))
                .sort((a, b) => a.id.localeCompare(b.id)),
            beats: [...new Set([...this.writtenBeats, ...raw.beats])].sort().map(id => ({ id, on: beats.has(id) })),
            choices: Object.entries(raw.choices).map(([id, value]) => ({ id, value })),
            clears: raw.clears,
            rankPoints: raw.rankPoints,
        });
        await this.loadWeek();
    }

    protected async toggleFlag(flag: string, on: boolean): Promise<void> {
        await this.inPlace(() => this.dev.setFlag(flag, on), `${flag} ${on ? 'set' : 'cleared'}.`);
        await this.loadRecord();
    }

    protected async addFlag(): Promise<void> {
        const flag = this.newFlag().trim();
        if (!flag) return;
        this.newFlag.set('');
        await this.toggleFlag(flag, true);
    }

    protected async toggleBeat(beat: string, on: boolean): Promise<void> {
        await this.inPlace(() => this.dev.setBeat(beat, on), `${beat} ${on ? 'marked played' : 'unmarked'}.`);
        await this.loadRecord();
    }

    protected async addClear(): Promise<void> {
        const id = this.clearPick();
        await this.inPlace(() => this.dev.addClear(id), `${id} recorded as cleared.`);
        await this.loadRecord();
    }

    // ─── Jirachi's Week (doc 68 §2.6) ───

    protected readonly week = signal<JirachiWeekState | null>(null);
    protected readonly weekDays = Array.from({ length: JIRACHI_WEEK_LENGTH }, (_, i) => i + 1);
    protected readonly weekPick = signal(2);

    protected async loadWeek(): Promise<void> {
        this.week.set(await this.dev.jirachiWeek());
    }

    /** "Day 3 played; day 4 is declared but not built yet, so it never plays." */
    protected weekText(week: JirachiWeekState): string {
        if (week.finished) return 'All seven days played: Jirachi has gone home.';
        const played = week.played ? `Day ${week.played} played` : 'No day played';
        const next = week.waiting ? `day ${week.next} ${JIRACHI_WAITS[week.waiting]}` : `day ${week.next} plays on the next square entry.`;
        const away = week.daysAway ? ` ${week.daysAway} game day(s) since the last one.` : '';
        return `${played}; ${next}${away}`;
    }

    /** Set the Week to the picked day and go to the square, where it plays. */
    protected async weekPlay(): Promise<void> {
        const day = this.weekPick();
        await this.travel(() => this.dev.forceJirachiDay(day, { travel: true }));
    }

    /** Set the Week to the picked day; the panel stays. */
    protected async weekSet(): Promise<void> {
        const day = this.weekPick();
        await this.inPlace(() => this.dev.forceJirachiDay(day, { travel: false }), `Jirachi's Week set: day ${day} is due.`);
        await this.loadRecord();
    }

    /** The next day due today instead of tomorrow. */
    protected async weekUnlock(): Promise<void> {
        await this.inPlace(() => this.dev.unlockNextJirachiDay(), 'The next Jirachi day is due now.');
        await this.loadRecord();
    }

    // ─── coverage tab ───

    protected readonly coverageItems: CoverageItem[] = [
        ...this.points.filter(p => p.cutscene).map(p => ({ id: p.id, section: 'Cutscenes', title: `${p.chapter} ${p.title}` })),
        ...this.quests.map(q => ({ id: `quest:${q.id}`, section: 'Story quests', title: this.dev.questTitle(q.id) })),
        ...this.dialogGroups.flatMap(group =>
            group.dialogs.map(d => ({ id: `dialog:${d.key}`, section: `Dialogs: ${group.namespace.label}`, title: d.title })),
        ),
    ];

    protected readonly coverageSections = computed(() => {
        const marks = this.coverage.marks();
        const sections = [...new Set(this.coverageItems.map(item => item.section))];
        return sections.map(section => {
            const rows = this.coverageItems.filter(item => item.section === section);
            return { section, rows, reviewed: rows.filter(row => marks[row.id]?.reviewed).length };
        });
    });

    protected readonly reviewedCount = computed(() => {
        const marks = this.coverage.marks();
        return this.coverageItems.filter(item => marks[item.id]?.reviewed).length;
    });

    protected readonly exportText = signal<string | null>(null);
    private readonly exportCopy = viewChild(LibCopyDirective);

    protected exportAs(kind: 'json' | 'md'): void {
        const data = coverageExport(this.coverageItems, this.coverage.marks(), new Date());
        const text = kind === 'json' ? JSON.stringify(data, null, 2) : coverageMarkdown(data);
        this.exportText.set(text);
        // A "Copied." from the last export does not describe this one.
        this.exportCopy()?.reset();
        try {
            const blob = new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/markdown' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `pmd-story-coverage.${kind}`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
            /* the text stays in the box below to copy */
        }
    }

    protected reviewed(id: string): boolean {
        return this.coverage.marks()[id]?.reviewed ?? false;
    }

    protected notes(id: string): string {
        return this.coverage.marks()[id]?.notes ?? '';
    }

    // ─── overview actions ───

    protected actionLabel(row: OverviewRow): string {
        if (row.actionLabel) return row.actionLabel;
        switch (row.action?.kind) {
            case 'point':
                return 'Play';
            case 'dungeon':
                return 'Play';
            case 'station':
                return 'Go there';
            case 'dialog':
                return 'Hear';
            case 'dialogs':
                return 'Browse';
            case 'quest':
                return 'Start now';
            case 'map-browser':
                return 'Map browser';
            default:
                return '';
        }
    }

    protected async run(action: OverviewAction): Promise<void> {
        switch (action.kind) {
            case 'point':
                return this.play(action.index);
            case 'quest':
                return this.questStart(action.questId);
            case 'dungeon':
                return this.travel(() => this.dev.playDungeon(action.dungeonId));
            case 'station':
                return this.travel(() => this.dev.openStationIn(action.scene, action.key));
            case 'dialog':
                return this.playDialog(action.lines);
            case 'dialogs':
                this.dialogNamespace.set(action.namespace);
                this.tab.set('dialogs');
                return;
            case 'map-browser':
                this.dialogRef.close();
                this.dialogs.open(MapBrowserDialogComponent);
                return;
        }
    }

    // ─── the slot ───

    protected async restore(): Promise<void> {
        const blocked = this.blockerText();
        if (blocked) {
            this.status.set(blocked);
            return;
        }
        this.dialogRef.close();
        const ok = await this.dev.restoreRealSave();
        if (!ok) this.reopen({ status: 'Could not restore: no readable parked save, or still busy.' });
    }

    /** This browser again, after it closed for an action that then refused. */
    private reopen(data: StoryDevPanelData): void {
        this.dialogs.open<StoryDevDialogComponent, StoryDevPanelData>(StoryDevDialogComponent, { data });
    }

    /** Cancel on the strip: the action under way ends at its next poll. */
    protected cancel(): void {
        this.dev.cancel();
        this.status.set('Canceling at the next step…');
    }

    protected selectTab(tab: StoryDevTab): void {
        this.tab.set(tab);
        this.status.set(null);
        if (tab === 'flags') void this.loadRecord();
    }

    /**
     * An action that goes somewhere: the panel closes first (it owns the keys
     * and the pad, and a cutscene or a station needs the screen). A refusal
     * from before anything moved brings the panel back saying it; how a
     * travel ended is the banner's strip (progress, then Retry).
     */
    private async travel(work: () => Promise<StoryDevRefusal | null>): Promise<void> {
        const blocked = this.blockerText();
        if (blocked) {
            this.status.set(blocked);
            return;
        }
        this.dialogRef.close();
        const refusal = await work();
        if (refusal && REOPEN_ON.has(refusal)) {
            this.reopen({ tab: this.tab(), status: this.reasonFor(refusal) ?? STORY_DEV_REFUSALS[refusal] });
        }
    }

    /** An action that only writes the save: the panel stays, and says how it went and what changed. */
    private async inPlace(work: () => Promise<StoryDevRefusal | null>, done: string): Promise<void> {
        const blocked = this.working() ? 'Still writing the last edit; it is quick.' : this.blockerText();
        if (blocked) {
            this.status.set(blocked);
            return;
        }
        this.working.set(true);
        try {
            const refusal = await work();
            this.status.set(refusal ? (this.reasonFor(refusal) ?? STORY_DEV_REFUSALS[refusal]) : done);
        } finally {
            this.working.set(false);
        }
    }

    /** A refusal as the panel says it: `busy` names the action under way. */
    private reasonFor(refusal: StoryDevRefusal | null): string | null {
        if (!refusal) return null;
        if (refusal === 'busy') {
            const progress = this.dev.progress();
            return progress ? `Still ${lowerFirst(progress.label)}. Cancel it on the strip above, or wait.` : STORY_DEV_REFUSALS.busy;
        }
        return STORY_DEV_REFUSALS[refusal];
    }

    protected value(event: Event): string {
        return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
    }

    protected checked(event: Event): boolean {
        return (event.target as HTMLInputElement).checked;
    }
}

function lowerFirst(text: string): string {
    return text.charAt(0).toLowerCase() + text.slice(1);
}
