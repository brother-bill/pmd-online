import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { MediaMatcher } from '@angular/cdk/layout';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PartyInviteService, type PartyInviteOutcome } from '../../../../multiplayer/services/party-invite.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../../story/services/progression.service';
import { RaidScheduleService } from '../../../services/raid-schedule.service';
import { DungeonSpawnTablesService, type DungeonSpawnTables } from '../../../services/dungeon-spawn-tables.service';
import { DUNGEON_SPAWN_TABLES } from '../../../config/dungeon-spawn-tables.generated';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { StoryQuestService } from '../../../../story/services/story-quest.service';
import { StoryDirectorService, type StoryClockNudge } from '../../../../story/services/story-director.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { BALANCE, BOARD } from '../../../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel, dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../../../../shared/config/pit-config';
import type { SeededTodayResponse } from '@singularity/pmd-contracts';
import { SeededReleaseStore } from '../../../services/seeded-release.store';
import { DAILY_POOLS_FROM_DAY, dailyJobsFor, generateDailyBoard } from '@singularity/pmd-contracts';
import { raidDungeonDef } from '../../../../../shared/config/raid-config';
import { haulPool } from '../../../../../shared/lib/material-haul/material-haul';
import { availableStoryQuests } from '../../../../story/config/story-quests';
import { enInstant, enText } from '../../../../../../testing/en-pack';
import { WorldRosterDialogComponent } from '../../../../multiplayer/ui/dialog/world-roster/world-roster-dialog.component';
import { SetOutDialogComponent, type SetOutDialogData, type SetOutResult } from './set-out-dialog.component';
import { PitMovesDialogComponent } from '../pit-moves-dialog/pit-moves-dialog.component';
import { setOutLayoutFor } from './set-out-layout';
import { WORLD_MAP, WORLD_MAP_NODES } from '../../../../../shared/config/town/world-map.config';
import { BULLETIN_BOARD_DIALOG } from '../../../../../core/dialogs/bulletin-board.dialog';
import { HANDBOOK } from '../../../../../core/services/handbook/handbook';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { formatLocalDateTime } from '../../../../../shared/lib/time/local-time';
import type { JirachiWeekState } from '../../../../story/lib/jirachi-week';
import { CAMPAIGN_ROUTE, routeActOf } from '../../../../story/lib/campaigns/campaign-route';
import { REGIONS, placementFor } from '../../../../../shared/config/regions/regions.config';
import { EVENSONG_PLACE_ID, STORY_PLACE_IDS } from '../../../../../shared/config/regions/story-places';
import { Scenes } from '../../../../../shared/enums/scenes';
import { RASCAL_CHASE_ID, STORY_RUNS, type WaitingStoryRun } from '../../../../story/config/story-runs.config';
import type { StoryJournalRow } from '../../../../story/lib/story-journal';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { UI_DIALOG_FILL_QUERY, UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import { makeElementsVisible } from '../../../../../../testing/fakes/offset-parent';
import { fakeTownRecords } from '../../../../../../testing/fake-town-records';
import { usePitOrder } from '../../../../../../testing/pit-order-switch';
import type { PmdSeededRecord } from '../../../../../shared/lib/records/seeded-records';
import { SEEDED_DAILY_ID, SEEDED_WEEKLY_ID, SEEDED_WEEKLY_REWARDED_ID } from '../../../lib/seeded-run';
import { SeededAttemptsService, type SeededRewardStand } from '../../../services/seeded-attempts.service';
import { SEEDED_BUILD_GENERATOR, seededGeneratorStatus, seededRunForKey } from '../../../lib/seeded-entry';
import { defineCampaign } from '../../../../story/lib/campaign';
import { clearStoryCampaigns, registerStoryCampaign } from '../../../../story/lib/campaign-registry';
import { installBuiltInStoryCampaigns } from '../../../../story/lib/campaigns';
import { clearStoryLines, registerStoryLine } from '../../../../story/lib/story-lines';

/**
 * Set Out Exploring, the Dungeon Gate (doc 69 §4; G1 shell, G2 detail, G8
 * footer; reshaped after the owner's playtest of 2026-11-03: one surface
 * with a List / Map toggle, Story / Free Exploration / Events, regions that
 * nest their places, no focus hijack), through the REAL `DialogService` and
 * CDK dialog: the pad path is the dialog bridge's, and a stub of it would
 * test the stub.
 *
 * What each describe proves, by input (one navigation model, #6365):
 * - **pointer/touch**: side by side a click selects, focus stays put, and
 *   no click on a row (a double-click included) enters or marks anything:
 *   only Enter! does, and under-levelled it asks first. On a phone a tap
 *   opens the detail page, and a tap on its back bar comes back.
 * - **keyboard**: arrows move the cursor and the detail follows; Escape
 *   closes the gate at once, the X is there, and Enter! enters the cursor's
 *   place, never a row pressed before it.
 * - **pad**: A on a row enters nothing, B closes the gate, Start is Enter!;
 *   on a phone B steps back from the detail page to the same row. X is
 *   Play Together; the shoulders cycle the rail.
 * - **screen reader**: the rail is a tablist, the list and the detail are
 *   named, every footer card has its words, Enter names its place, and the
 *   back bar says where it goes.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params),
    getCurrentLang: () => 'en-US',
};

const CONFIRM = 'pmdDialogConfirm';
const CANCEL = 'pmdDialogCancel';
const GRACE = BALANCE.confirmGraceMs;
const OPENED = 80_000;
const TINY_WOODS = DUNGEON_REGISTRY[0];
const WISH_CAVE = DUNGEON_REGISTRY.find(d => d.id === 'wish-cave')!;

describe('SetOutDialogComponent', () => {
    const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let service: DialogService;
    let now = OPENED;
    let partyLevel = 20;
    /** The home wallet the save holds (`profile.money`). */
    let wallet = 0;
    let heldWallet = 0;
    let cleared = true;
    /** Every dungeon unlocked, not Tiny Woods alone (`ProgressService.isUnlocked`). */
    let unlockAll = false;
    let peers: {
        peerId: string;
        species: string;
        level: number;
        name: string;
        location?: string;
        wid?: string;
        dungeonId?: string;
        floor?: number;
    }[] = [];
    let inWorld = false;
    /** The regions this save has reached; the Hometown Wilds alone unless a test says so. */
    let arrivedRegions = new Set<string>();
    let missions: { id?: string; status: string; missionJson: unknown }[] = [];
    let storyBeats: Record<string, boolean> = {};
    let clockNudge: StoryClockNudge | null = null;
    /** Beats this save has NOT played (every other beat reads as played). */
    let unplayed = new Set<string>();
    let jirachiWeek: JirachiWeekState | null = null;
    /** Dungeons the director says can still move the story on; none unless a test says so. */
    let litDungeons: ReadonlySet<string> = new Set();
    /** Story runs the director says are due (R74); none unless a test says so. */
    let waitingRuns: WaitingStoryRun[] = [];
    /** The Team Log's Story page as the director reads it; empty (no marker) unless a test says so. */
    let journalRows: StoryJournalRow[] = [];
    /** The seeded runs' record (doc 87 §4.4): none played unless a test says so. */
    let seeded: PmdSeededRecord = {};
    /**
     * The build's seeded generator (`SEEDED_BUILD_GENERATOR`): the one
     * 2026-11-05 and 2026-W45 are pinned to, so the seeded rows read as a
     * build that plays them whatever today's pins say (#7345).
     */
    const SPEC_DAY_GENERATOR = seededRunForKey('daily', '2026-11-05')!.generatorVersion;
    let seededGenerator = SPEC_DAY_GENERATOR;
    /** Where the week's rewarded attempt stands (doc 87 §10.3): none on offer unless a test says so, and each read's answer in turn. */
    const reward = signal<SeededRewardStand>({ kind: 'off' });
    let rewardReads: SeededRewardStand[] = [];
    const readWeeklyReward = vi.fn(async () => {
        const answer = rewardReads.shift();
        if (answer) reward.set(answer);
        return reward();
    });
    /** The dungeons this save has starred; none unless a test says so. */
    let starred = new Set<string>();
    /** Every star write waits for this: a test can fail it. */
    let starWrite: () => Promise<void> = async () => undefined;
    const markDirty = vi.fn();
    const openJournal = vi.fn(async (_section?: string) => undefined);
    /** The run parked under an id, as much of its row as the gate reads. */
    const parkedRun = vi.fn(async (_dungeonId: string): Promise<object | null> => null);
    const outcomes = signal<ReadonlyMap<string, PartyInviteOutcome>>(new Map());
    /** The on-demand spawn tables (#4924), stood in: loaded unless a test says otherwise. */
    const spawnTables = signal<DungeonSpawnTables | null>(DUNGEON_SPAWN_TABLES);
    let loadSpawnTables: () => Promise<DungeonSpawnTables> = async () => DUNGEON_SPAWN_TABLES;
    const reported = vi.fn();
    const armConfirmGrace = vi.fn();

    beforeEach(() => {
        now = OPENED;
        partyLevel = 20;
        wallet = 0;
        heldWallet = 0;
        cleared = true;
        unlockAll = false;
        peers = [];
        inWorld = false;
        arrivedRegions = new Set(['the-hometown-wilds']);
        missions = [];
        storyBeats = {};
        clockNudge = null;
        unplayed = new Set();
        jirachiWeek = null;
        litDungeons = new Set();
        waitingRuns = [];
        journalRows = [];
        seeded = {};
        seededGenerator = SPEC_DAY_GENERATOR;
        reward.set({ kind: 'off' });
        rewardReads = [];
        readWeeklyReward.mockClear();
        starred = new Set();
        starWrite = async () => undefined;
        markDirty.mockClear();
        openJournal.mockClear();
        parkedRun.mockReset().mockResolvedValue(null);
        localStorage.removeItem('pmd:gate-notices-only');
        localStorage.removeItem('pmd:gate-money-warn-snoozed-until');
        localStorage.removeItem('pmd:gate-region');
        outcomes.set(new Map());
        spawnTables.set(DUNGEON_SPAWN_TABLES);
        loadSpawnTables = async () => DUNGEON_SPAWN_TABLES;
        reported.mockClear();
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        const week = {
            weekKey: '2026-W45',
            raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: TINY_WOODS.id },
            source: 'local' as const,
        };
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => buttons.asObservable(),
                        armConfirmGrace,
                        // On a pad device the gate draws pad glyphs (the rail's shoulders) in the pad's family.
                        deviceFamily: () => 'xbox',
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: transStub },
                {
                    provide: ProgressService,
                    useValue: {
                        isUnlocked: (id: string) => unlockAll || id === TINY_WOODS.id,
                        isRegionArrived: (id: string) => arrivedRegions.has(id),
                        isCleared: () => cleared,
                        clearedIds: () => new Set<string>(),
                    },
                },
                {
                    provide: ProgressionService,
                    useValue: {
                        refresh: async () => undefined,
                        whyDungeonLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                        whyRegionLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                        whyThreadLocked: () => ({ kind: 'rank' as const, tier: 2 }),
                    },
                },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => ({ rankPoints: 0, storyFlags: {}, story: { v: 3, beats: storyBeats } }),
                        findProfile: async () => ({ money: wallet }),
                        heldSosWallet: async () => heldWallet,
                        getParty: async () => [
                            { id: 'a', species: 'Piplup', level: partyLevel, partySlot: 0, moves: ['Bubble'] },
                            { id: 'b', species: 'Turtwig', level: 2, partySlot: 1, moves: ['Tackle'] },
                        ],
                        getBag: async () => [{ itemId: 'oran_berry', qty: 3 }],
                        getBagCap: async () => 24,
                        getMissions: vi.fn(async () => missions),
                        hasClaimedRaid: async () => false,
                        parkedRun,
                        getFavoriteDungeons: async () => new Set(starred),
                        setFavoriteDungeon: async (id: string, on: boolean) => {
                            await starWrite();
                            if (on) starred.add(id);
                            else starred.delete(id);
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty } },
                { provide: StoryQuestService, useValue: { accept: vi.fn(), notice: () => '' } },
                {
                    provide: StoryStateService,
                    useValue: {
                        hasBeat: async (id: string) => !unplayed.has(id),
                        cast: async () => ({
                            current: { hero: { name: 'Piplup' }, partner: { name: 'Turtwig' } },
                        }),
                        storyParams: async () => ({ nib: 'Nib' }),
                    },
                },
                {
                    provide: StoryDirectorService,
                    useValue: {
                        bossBeatAt: async () => null,
                        clockNudge: async () => clockNudge,
                        jirachiWeek: async () => jirachiWeek,
                        storyDungeons: async () => litDungeons,
                        waitingStoryRuns: async () => waitingRuns,
                        journal: async () => journalRows,
                    },
                },
                {
                    provide: RaidScheduleService,
                    useValue: {
                        current: () => week,
                        localWeek: () => week,
                        resolve: async () => week,
                        nextWeek: () => null,
                        resolveNextWeek: async () => week,
                    },
                },
                {
                    provide: PartySessionService,
                    useValue: {
                        isActive: () => peers.length > 0,
                        hasCompany: () => peers.length > 0 || inWorld,
                        peers: () => peers,
                        inWorld: () => inWorld,
                        worldRoster: () => [{ id: 'w1', alias: 'Ann' }],
                        worldSelfId: () => 'me',
                        supportsPitOrder: () => true,
                    },
                },
                { provide: PartyInviteService, useValue: { outcomes } },
                {
                    provide: CrashReportService,
                    useValue: { reportRejection: (where: string) => (error: unknown) => reported(where, error) },
                },
                {
                    provide: DungeonSpawnTablesService,
                    useValue: { tables: spawnTables.asReadonly(), load: () => loadSpawnTables() },
                },
                { provide: HANDBOOK, useValue: { openJournal } },
                { provide: SeededAttemptsService, useValue: { weeklyReward: reward.asReadonly(), readWeeklyReward } },
                fakeTownRecords(() => seeded),
                { provide: SEEDED_BUILD_GENERATOR, useFactory: () => seededGenerator },
            ],
        });
        // The daily board is drawn from the game day, so today's real board would
        // leak into the request counts (2026-12-22's posts a Tiny Woods job).
        // This day's board has none there; a test about another day calls `onServerDay`.
        vi.spyOn(TestBed.inject(ServerClock), 'gameDay').mockReturnValue('2026-11-04');
        service = TestBed.inject(DialogService);
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    /** The server's clock at `iso`, on game day `day` of game week `week` (the day key is the clock's own signal). */
    function onServerDay(iso: string, day: string, week: string): void {
        vi.spyOn(ServerClock.prototype, 'now').mockReturnValue(new Date(iso));
        // `gameDay` is the clock's own signal, so the instance's is stood in.
        vi.spyOn(TestBed.inject(ServerClock), 'gameDay').mockReturnValue(day);
        vi.spyOn(ServerClock.prototype, 'gameWeek').mockReturnValue(week);
    }

    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        TestBed.tick();
    }

    interface Opened {
        ref: DialogRef<SetOutResult, SetOutDialogComponent>;
        closed: ReturnType<typeof vi.fn>;
    }

    async function open(): Promise<Opened> {
        const ref = service.open<SetOutDialogComponent, never, SetOutResult>(SetOutDialogComponent);
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        await settle();
        return { ref, closed };
    }

    /** Opens the gate; with no story scene waiting it opens on Free Exploration. */
    async function openFree(): Promise<Opened> {
        const opened = await open();
        expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
        return opened;
    }

    function tab(name: string): HTMLButtonElement {
        const found = tabs().find(b => b.textContent?.includes(enText(name)));
        if (!found) throw new Error(`no tab ${name}`);
        return found;
    }

    const pane = () => document.querySelector<HTMLElement>('app-set-out-dialog')!;
    const tabs = () => [...pane().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const selectedTab = () => pane().querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!;
    const rowButtons = () => [...pane().querySelectorAll<HTMLButtonElement>('.place-list button.place')];
    const groupButtons = () => [...pane().querySelectorAll<HTMLButtonElement>('.place-list button.group')];
    const allRows = () => [...pane().querySelectorAll<HTMLButtonElement>('.place-list button:is(.place, .group)')];
    const chip = (key: string) => pane().querySelector<HTMLButtonElement>(`[data-set-out-chip="${key}"]`);
    /** Free Exploration's region strip (owner 2026-12-12, #6365 item 3). */
    const regionStrip = () => pane().querySelector<HTMLElement>('[data-set-out-regions]');
    const regionButtons = () => [...pane().querySelectorAll<HTMLButtonElement>('[data-set-out-region]')];
    const regionButton = (id: string) => pane().querySelector<HTMLButtonElement>(`[data-set-out-region="${id}"]`)!;
    const pickedRegion = () => pane().querySelector('[data-set-out-region][aria-pressed="true"]')?.getAttribute('data-set-out-region') ?? null;
    const visitButton = () => pane().querySelector<HTMLButtonElement>('[data-set-out-visit]');
    const detailTitle = () => pane().querySelector('.banner-title')?.textContent?.trim() ?? '';
    /** One of the detail's sections that open (#6365 item 2): Requests, Local wildlife, Materials, Rules. */
    const detailSection = (name: string) => pane().querySelector<HTMLElement>(`app-set-out-detail [data-set-out-section="${name}"]`);
    /** Opens a detail section by its header, as a press would, and lets it render. */
    async function openSection(name: string): Promise<HTMLElement> {
        const section = detailSection(name)!;
        const header = section.querySelector<HTMLButtonElement>('button.lib-expansion-panel__header')!;
        if (header.getAttribute('aria-expanded') !== 'true') header.click();
        await settle();
        return detailSection(name)!;
    }
    const enterButton = () => pane().querySelector<HTMLButtonElement>('[data-set-out-enter]')!;
    /** A phone's detail page's back bar (none side by side, none on the list). */
    const pageBack = () => pane().querySelector<HTMLButtonElement>('[data-set-out-page-back]');
    /** The footer never carries a Back (#6365). */
    const footerButtons = () => [...pane().querySelectorAll<HTMLButtonElement>('app-set-out-footer button')];
    const closeX = () => pane().querySelector<HTMLButtonElement>('[data-pmd-frame-close]');
    const page = () => pane().querySelector('.gate')!.getAttribute('data-page');
    const chosen = () => pane().querySelectorAll('.place-list .chosen');

    function row(pattern: RegExp): HTMLButtonElement {
        const found = rowButtons().find(b => pattern.test(b.textContent ?? ''));
        if (!found) throw new Error(`no row matching ${pattern}`);
        return found;
    }

    function key(k: string, target: Element = document.activeElement ?? document.body): KeyboardEvent {
        const event = new KeyboardEvent('keydown', {
            key: k,
            bubbles: true,
            cancelable: true,
            keyCode: k === 'Escape' ? 27 : k === 'Enter' ? 13 : 0,
        } as KeyboardEventInit);
        target.dispatchEvent(event);
        return event;
    }

    function pad(action: string, type: 'down' | 'up'): void {
        buttons.next({ action, type });
    }

    describe('the shell', () => {
        it('a vertical rail of Story, Free Exploration and Events (Favorites waits for a star); Free when no scene waits', async () => {
            await open();
            const list = pane().querySelector('[role="tablist"]')!;
            expect(list.getAttribute('aria-orientation')).toBe('vertical');
            expect(list.getAttribute('aria-label')).toBe(enText('set_out.rail_label'));
            // No region has a map yet, so the Regions tab does not exist (R2).
            expect(tabs().map(t => t.querySelector('.label')!.textContent!.trim())).toEqual([
                enText('set_out.tab.story.name'),
                enText('set_out.tab.free.name'),
                enText('set_out.tab.events.name'),
            ]);
            // Every beat is played in this save: nothing waits, so Free Exploration.
            expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
            const panel = pane().querySelector('[role="tabpanel"]')!;
            expect(panel.getAttribute('aria-labelledby')).toBe(selectedTab().id);
        });

        it('Events is hidden while it would be empty', async () => {
            cleared = false;
            await open();
            expect(tabs().map(t => t.textContent)).not.toContain(enText('set_out.tab.events.name'));
            expect(tabs()).toHaveLength(2);
        });

        it('the header carries no requests count: the detail\'s Requests header says it, taken / the board cap (#6365 item 2)', async () => {
            missions = [
                { id: 'm1', status: 'accepted', missionJson: { dungeonId: TINY_WOODS.id } },
                { id: 'm2', status: 'accepted', missionJson: { dungeonId: TINY_WOODS.id } },
                { id: 'm3', status: 'claimed', missionJson: { dungeonId: TINY_WOODS.id } },
            ];
            await openFree();
            const head = pane().querySelector<HTMLElement>('.gate-head')!;
            expect(head.querySelector('.requests')).toBeNull();
            expect(head.textContent).not.toContain(`2/${BOARD.maxAcceptedMissions}`);
            expect(head.querySelector('[aria-label*="Requests"]')).toBeNull();
            // The row says it as one count, its parts in words.
            const badge = row(/tiny woods/i).querySelector('[data-set-out-badge="requests"]')!;
            expect(badge.querySelector('[aria-hidden="true"]')!.textContent).toBe('▤2');
            expect(badge.querySelector('.sr-only')!.textContent).toBe(
                enInstant('set_out.row.requests_many', { count: 2, parts: enInstant('set_out.row.taken', { count: 2 }) }),
            );

            row(/tiny woods/i).focus();
            await settle();
            const title = detailSection('requests')!.querySelector('button.lib-expansion-panel__header')!;
            const overall = enInstant('set_out.detail.section.requests_taken', { taken: 2, max: BOARD.maxAcceptedMissions });
            expect(title.querySelector('[data-set-out-taken-overall]')!.textContent!.trim()).toBe(overall);
            expect(title.querySelector('.disclosure-count')!.textContent).toBe('(2)');
            // A screen reader hears it with the header's words, not as a live region.
            expect(title.querySelector('[data-set-out-taken-overall]')!.closest('[aria-hidden="true"]')).toBeNull();
            expect(title.closest('[aria-live]')).toBeNull();
        });

        it('Events lists the Pit, the weekly raid and the seeded runs, each with its type in words', async () => {
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(rowButtons().map(b => b.getAttribute('data-kind'))).toEqual(['pit', 'raid', 'daily', 'weekly']);
            expect(row(new RegExp(PIT_NAME, 'i')).textContent).toContain(enText('set_out.kicker.trials'));
            expect(row(/kyogre/i).textContent).toContain(enText('set_out.kicker.raid'));
            expect(row(/daily descent/i).textContent).toContain(enText('set_out.kicker.seeded'));
            // Three kinds on: All, Raids, Trials and Seeded chips; Raids narrows the list.
            expect(chip('event:all')!.getAttribute('aria-pressed')).toBe('true');
            chip('event:raid')!.click();
            await settle();
            expect(rowButtons().map(b => b.getAttribute('data-kind'))).toEqual(['raid']);
            expect(chip('event:raid')!.getAttribute('aria-pressed')).toBe('true');
            // "Has requests" does not apply here.
            expect(chip('requests')).toBeNull();
        });

        it('the raid explains its week, counts down to Monday 02:00 New York and names the next boss', async () => {
            // Thursday 2026-11-05 10:30 EST on the server's clock.
            vi.spyOn(ServerClock.prototype, 'now').mockReturnValue(new Date('2026-11-05T15:30:00Z'));
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            row(/kyogre/i).click();
            await settle();
            const panel = pane().querySelector<HTMLElement>('[data-set-out-event="raid"]')!;
            expect(panel).not.toBeNull();
            expect(panel.getAttribute('aria-labelledby')).toBe('set-out-event-heading');
            expect(panel.querySelector('h4')!.textContent).toContain(enText('set_out.event_panel.raid.heading'));
            expect(panel.querySelector('[data-set-out-event-status]')!.textContent).toContain('This week: Kyogre Raid');
            // The week turns over on Monday 2026-11-09 at 02:00 EST.
            const timer = panel.querySelector('[data-set-out-timer="raid-rotates"]')!;
            expect(timer.querySelector('dt')!.textContent).toContain(enText('set_out.event_panel.raid.rotates'));
            expect(timer.querySelector('time')!.getAttribute('datetime')).toBe('2026-11-09T07:00:00.000Z');
            expect(timer.querySelector('.event-countdown')!.textContent).toContain('3d 15h 30m');
            expect(panel.querySelector('[data-set-out-event-next]')!.textContent).toMatch(/^Next week: .+ Raid$/);
            // The schedule's own source is the device's clock here, and the panel says so.
            expect(panel.textContent).toContain(enText('set_out.event_panel.raid.offline'));
            expect(panel.textContent).toContain(enText('set_out.event_panel.raid.week'));
            // Nothing that ticks is announced.
            expect(panel.querySelector('[aria-live]')).toBeNull();
        });

        it('Read more opens the handbook at the events section, over the gate', async () => {
            const { closed } = await open();
            tab('set_out.tab.events.name').click();
            await settle();
            row(/kyogre/i).click();
            await settle();
            const wiki = pane().querySelector<HTMLButtonElement>('[data-set-out-event-wiki]')!;
            expect(wiki.hasAttribute('libgamebtn')).toBe(true);
            expect(wiki.getAttribute('aria-label')).toBe(
                enInstant('set_out.event_panel.wiki_aria', { name: enText('set_out.event_panel.raid.heading') }),
            );
            wiki.click();
            await settle();
            expect(openJournal).toHaveBeenCalledWith('events');
            expect(closed).not.toHaveBeenCalled();
        });

        it('the Daily Descent says where today stands, counts down to 02:00 New York, and Enter sets out on it', async () => {
            // Thursday 2026-11-05 10:30 EST on the server's clock.
            onServerDay('2026-11-05T15:30:00Z', '2026-11-05', '2026-W45');
            const { closed } = await open();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(row(/daily descent/i).textContent).toContain(enText('set_out.seeded.status.open'));
            row(/daily descent/i).click();
            await settle();
            const panel = pane().querySelector<HTMLElement>('[data-set-out-event="seeded-daily"]')!;
            expect(panel.querySelector('h4')!.textContent).toContain(enText('set_out.seeded.panel.heading_daily'));
            expect(panel.querySelector('[data-set-out-event-status]')!.textContent).toContain(enText('set_out.seeded.status.open'));
            // The day turns over on Friday 2026-11-06 at 02:00 EST.
            const timer = panel.querySelector('[data-set-out-timer="seeded-ends"]')!;
            expect(timer.querySelector('time')!.getAttribute('datetime')).toBe('2026-11-06T07:00:00.000Z');
            // Today's seed by its day: the row names it (doc 87 §4.4).
            expect(panel.textContent).toContain('2026-11-05');
            // No handbook page yet, so no Read more.
            expect(panel.querySelector('[data-set-out-event-wiki]')).toBeNull();
            // The team sets out at the synced level, solo.
            expect(pane().querySelector('app-set-out-footer .members')!.textContent).toContain(
                enInstant('dungeon_select.info.member_level', { level: BALANCE.seededRunEntryLevel }),
            );
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith(expect.objectContaining({ id: SEEDED_DAILY_ID }));
        });

        it('the seeded rows read the record: an attempt in play, and the week\'s best', async () => {
            onServerDay('2026-11-05T15:30:00Z', '2026-11-05', '2026-W45');
            seeded = {
                daily: { attempt: { key: '2026-11-05', salt: 7, startedAt: '', floor: 12, turns: 300, elapsedMs: 600_000, team: [] } },
                weekly: { best: { key: '2026-W45', floor: 31, turns: 900, elapsedMs: 1_812_000, end: 'fainted', team: [], at: '' } },
            };
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(row(/daily descent/i).textContent).toContain(enInstant('set_out.seeded.status.in_progress', { floor: 12 }));
            expect(row(/weekly trial/i).textContent).toContain(
                enInstant('set_out.seeded.status.weekly_best', { floor: 31, time: '30:12' }),
            );
            row(/daily descent/i).click();
            await settle();
            expect(pane().querySelector('[data-set-out-event="seeded-daily"]')!.textContent).toContain(
                enInstant('set_out.seeded.panel.resume', { floor: 12 }),
            );
        });

        it('a build on a newer generator than the day\'s says why on the row and the panel, never open (#7345)', async () => {
            onServerDay('2026-11-05T15:30:00Z', '2026-11-05', '2026-W45');
            seededGenerator = SPEC_DAY_GENERATOR + 1;
            const release = { generatorVersion: SPEC_DAY_GENERATOR, seed: 1, releasedAt: '2026-11-05T07:00:00.000Z' };
            const released: SeededTodayResponse = {
                daily: { ...release, mode: 'daily', key: '2026-11-05' },
                weekly: { ...release, mode: 'weekly', key: '2026-W45' },
                nextDayAt: '2026-11-06T07:00:00.000Z',
            };
            TestBed.inject(SeededReleaseStore).today.set(released);
            const why = seededGeneratorStatus(enInstant, 'daily', '2026-11-05', released, seededGenerator);
            expect(why).not.toBeNull();
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(row(/daily descent/i).textContent).toContain(why!);
            expect(row(/daily descent/i).textContent).not.toContain(enText('set_out.seeded.status.open'));
            row(/daily descent/i).click();
            await settle();
            const panel = pane().querySelector<HTMLElement>('[data-set-out-event="seeded-daily"]')!;
            expect(panel.querySelector('[data-set-out-event-status]')!.textContent).toContain(why!);
            expect(panel.textContent).not.toMatch(/reload/i);
        });

        it('a run whose floors changed has an icon beside its row, reached by keyboard and tap (doc 87 §12)', async ({ onTestFinished }) => {
            onTestFinished(makeElementsVisible());
            onServerDay('2026-11-05T15:30:00Z', '2026-11-05', '2026-W45');
            const release = { generatorVersion: SPEC_DAY_GENERATOR, seed: 1, releasedAt: '2026-11-05T07:00:00.000Z' };
            TestBed.inject(SeededReleaseStore).today.set({
                daily: { ...release, mode: 'daily', key: '2026-11-05' },
                weekly: { ...release, mode: 'weekly', key: '2026-W45', restartedAt: '2026-11-05T14:00:00.000Z' },
                nextDayAt: '2026-11-06T07:00:00.000Z',
            });
            const { closed } = await open();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(pane().querySelector('[data-set-out-new-floors="daily"]')).toBeNull();
            const icon = () => pane().querySelector<HTMLButtonElement>('[data-set-out-new-floors="weekly"] button')!;
            const bubble = () => document.getElementById(icon().getAttribute('aria-describedby')!)!;
            expect(icon().getAttribute('aria-label')).toBe('About: Weekly Trial');
            expect(bubble().textContent!.trim()).toBe(enText('dungeon.seeded.new_floors.weekly'));
            expect(bubble().hidden).toBe(true);

            // One Right from its row; focus alone opens it, and the cursor comes along.
            row(/weekly trial/i).focus();
            await settle();
            key('ArrowRight');
            await settle();
            expect(document.activeElement).toBe(icon());
            expect(bubble().hidden).toBe(false);
            row(/daily descent/i).focus();
            await settle();
            expect(bubble().hidden).toBe(true);

            // A tap or the pad's confirm pins it, and starts nothing.
            icon().focus();
            icon().click();
            await settle();
            expect(bubble().hidden).toBe(false);
            expect(row(/weekly trial/i).getAttribute('tabindex')).toBe('0');
            expect(closed).not.toHaveBeenCalled();
            icon().click();
            await settle();
            expect(bubble().hidden).toBe(true);
        });

        describe('the Weekly Trial\'s one rewarded attempt (doc 87 §10.3)', () => {
            const WEEK = '2026-W45';
            const UNSPENT: SeededRewardStand = { kind: 'unspent', weekKey: WEEK };
            const choice = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="seeded-choice-${id}"]`);
            const confirmButton = (key: string) =>
                [...document.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')].find(b => b.textContent!.trim() === enText(key));
            const press = async (button: HTMLButtonElement | null | undefined) => {
                button!.click();
                await settle();
            };

            async function enterWeekly(...answers: SeededRewardStand[]) {
                onServerDay('2026-11-05T15:30:00Z', '2026-11-05', WEEK);
                rewardReads = answers;
                const { closed } = await open();
                tab('set_out.tab.events.name').click();
                await settle();
                await press(row(/weekly trial/i));
                await press(enterButton());
                return closed;
            }

            it('is read as the gate opens, and Enter offers it beside Practice while it is unspent', async () => {
                const closed = await enterWeekly(UNSPENT);
                expect(readWeeklyReward).toHaveBeenCalledOnce();
                expect(row(/weekly trial/i).textContent).toContain(enText('set_out.seeded.reward.status.unspent'));
                expect(closed).not.toHaveBeenCalled();
                for (const id of ['rewarded', 'practice']) expect(choice(id)!.hasAttribute('libgamebtn')).toBe(true);
                await press(choice('practice'));
                expect(closed).toHaveBeenCalledWith(expect.objectContaining({ id: SEEDED_WEEKLY_ID }));
            });

            it('confirms before it is spent, focus on the answer that spends nothing', async () => {
                const closed = await enterWeekly(UNSPENT);
                await press(choice('rewarded'));
                expect(document.querySelector('app-confirm-dialog')!.textContent).toContain(
                    'This is your one rewarded attempt this week. It counts however it ends.',
                );
                expect(confirmButton('set_out.seeded.reward.confirm.back')!.hasAttribute('cdkFocusInitial')).toBe(true);
                await press(confirmButton('set_out.seeded.reward.confirm.back'));
                // Back at the gate, nothing chosen; Enter asks again.
                expect(closed).not.toHaveBeenCalled();
                await press(enterButton());
                await press(choice('rewarded'));
                await press(confirmButton('set_out.seeded.reward.confirm.go'));
                expect(closed).toHaveBeenCalledWith(expect.objectContaining({ id: SEEDED_WEEKLY_REWARDED_ID }));
            });

            it('in a week that paid and started again, offers one more attempt and confirms it is for the ranking (§12)', async () => {
                const closed = await enterWeekly({ kind: 'again', weekKey: WEEK, paid: { seal: 2, vaultPoke: 800 } });
                // The row and the panel have said it; the question only asks, and the confirm says it again.
                expect(row(/weekly trial/i).textContent).toContain(enText('set_out.seeded.reward.again'));
                expect(document.querySelector('[data-testid="seeded-choice-body"]')).toBeNull();
                expect(choice('rewarded')!.textContent!.trim()).toBe(enText('set_out.seeded.reward.confirm.go'));
                await press(choice('rewarded'));
                expect(document.querySelector('app-confirm-dialog')!.textContent).toContain(enText('set_out.seeded.reward.again'));
                await press(confirmButton('set_out.seeded.reward.confirm.go'));
                expect(closed).toHaveBeenCalledWith(expect.objectContaining({ id: SEEDED_WEEKLY_REWARDED_ID }));
            });

            it('asks nothing once it is spent, for a guest, or of an attempt in play', async () => {
                const closed = await enterWeekly({ kind: 'spent', weekKey: WEEK, paid: { seal: 2, vaultPoke: 800 } });
                expect(choice('practice')).toBeNull();
                expect(closed).toHaveBeenCalledWith(expect.objectContaining({ id: SEEDED_WEEKLY_ID }));
            });

            it('an attempt in play is resumed, not asked about', async () => {
                seeded = { weekly: { attempt: { key: WEEK, salt: null, startedAt: '', floor: 12, turns: 0, elapsedMs: 0, team: [] } } };
                const closed = await enterWeekly(UNSPENT);
                expect(choice('rewarded')).toBeNull();
                expect(closed).toHaveBeenCalledWith(expect.objectContaining({ id: SEEDED_WEEKLY_ID }));
            });

            it('with no answer from the server it says so, and Try again reads once more', async () => {
                const closed = await enterWeekly({ kind: 'unanswered' }, UNSPENT);
                expect(document.querySelector('app-seeded-choice-dialog')!.textContent).toContain(enText('set_out.seeded.reward.ask.unreachable_title'));
                expect(choice('rewarded')).toBeNull();
                await press(choice('retry'));
                expect(readWeeklyReward).toHaveBeenCalledTimes(2);
                expect(choice('rewarded')).not.toBeNull();
                expect(closed).not.toHaveBeenCalled();
            });
        });

        it('opened for the Daily Descent (the board\'s notice), it starts on Events with that row under the cursor', async () => {
            const ref = service.open<SetOutDialogComponent, SetOutDialogData, SetOutResult>(SetOutDialogComponent, {
                data: { focus: SEEDED_DAILY_ID },
            });
            await settle();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.events.name'));
            expect(row(/daily descent/i).getAttribute('tabindex')).toBe('0');
            expect(pane().querySelector('[data-set-out-event="seeded-daily"]')).not.toBeNull();
            ref.close();
        });

        it('Choose Pit moves is on the Pit alone, and opens the picker over the gate (doc 97 §4)', async () => {
            const pitMoves = () => pane().querySelector<HTMLButtonElement>('[data-set-out-pit-moves]');
            const { closed } = await openFree();
            expect(pitMoves()).toBeNull();
            tab('set_out.tab.events.name').click();
            await settle();
            for (const kind of ['raid', 'daily', 'weekly']) {
                pane().querySelector<HTMLButtonElement>(`.place-list button[data-kind="${kind}"]`)!.click();
                await settle();
                expect(pitMoves(), kind).toBeNull();
            }
            pane().querySelector<HTMLButtonElement>('.place-list button[data-kind="pit"]')!.click();
            await settle();
            expect(pitMoves()!.textContent!.trim()).toBe(enText('set_out.pit_moves.open'));

            // The picker itself is its own spec's; here, that it is what opens.
            const opens = vi.spyOn(service, 'open').mockReturnValue({} as never);
            pitMoves()!.click();
            await vi.waitFor(() => expect(opens).toHaveBeenCalledWith(PitMovesDialogComponent), 10_000);
            expect(closed).not.toHaveBeenCalled();
            expect(reported).not.toHaveBeenCalled();
        });

        describe('with the Pit’s order of the day (doc 106 §7)', () => {
            async function pitRules(): Promise<string> {
                await openFree();
                tab('set_out.tab.events.name').click();
                await settle();
                pane().querySelector<HTMLButtonElement>('.place-list button[data-kind="pit"]')!.click();
                await settle();
                return (await openSection('rules')).textContent ?? '';
            }

            describe('on', () => {
                usePitOrder(true);

                it('the Pit names today’s guardians and the day the parked run keeps', async () => {
                    parkedRun.mockResolvedValue({ floorNumber: 37, pitParty: [{ pitDay: '2026-11-02', pitRule: 1 }] });
                    const rules = await pitRules();
                    expect(parkedRun).toHaveBeenCalledWith(PIT_ID);
                    expect(rules).toContain('The order changes every day.');
                    expect(rules).toContain("Today's guardians: ");
                    expect(rules).toContain('Your run keeps the order of November 2.');
                });
            });

            describe('off', () => {
                usePitOrder(false);

                it('the Pit says what it always did, and nobody asks for a parked run', async () => {
                    const rules = await pitRules();
                    expect(parkedRun).not.toHaveBeenCalled();
                    expect(rules).toContain("the next dungeon's ground and Pokémon.");
                    expect(rules).not.toContain("Today's guardians");
                });
            });
        });

        it('the Pit and an ordinary place carry no event panel', async () => {
            await open();
            expect(pane().querySelector('[data-set-out-event]')).toBeNull();
            tab('set_out.tab.events.name').click();
            await settle();
            row(new RegExp(PIT_NAME, 'i')).click();
            await settle();
            expect(pane().querySelector('[data-set-out-event]')).toBeNull();
        });

        it('Jirachi’s Week on Wish Cave: why Jirachi is here, which day, and when the next day comes', async () => {
            for (const day of [4, 5, 6, 7]) unplayed.add(`act2.jirachi-day-${day}`);
            jirachiWeek = { played: 3, next: 4, waiting: 'tomorrow', clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            vi.spyOn(ServerClock.prototype, 'now').mockReturnValue(new Date('2026-11-05T15:30:00Z'));
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            // The week's row (Wish Cave, still shut in this save) is first, and the cursor opens on it.
            expect(rowButtons()[0].getAttribute('data-kicker')).toBe('event');
            const panel = pane().querySelector<HTMLElement>('[data-set-out-event="jirachi-week"]')!;
            expect(panel).not.toBeNull();
            expect(panel.querySelector('[data-set-out-event-status]')!.textContent).toContain('Day 3 of 7 played · 4 to go');
            expect(panel.textContent).toContain(enText('set_out.event_panel.jirachi.what'));
            expect(panel.textContent).toContain(enText('set_out.event_panel.jirachi.end'));
            // Sky Tower is played in this save, so no Sky Tower note.
            expect(panel.textContent).not.toContain('Sky Tower.');
            // Today's day 3 has played: day 4 (the festival, no clear brings it) comes at Friday 02:00 EST.
            const next = panel.querySelector('[data-set-out-timer="next-day"]')!;
            expect(next.querySelector('dt')!.textContent).toContain('Day 4 starts in');
            expect(next.querySelector('time')!.getAttribute('datetime')).toBe('2026-11-06T07:00:00.000Z');
            expect(next.querySelector('.event-countdown')!.textContent).toContain('15h 30m');
            expect(next.querySelector('[data-set-out-timer-note]')).toBeNull();
            // No "Day 7, at the earliest" countdown: clears can bring days forward.
            expect(panel.querySelectorAll('[data-set-out-timer]').length).toBe(1);
        });

        it('Jirachi’s Week with a full clear able to bring the next day forward: the countdown says so', async () => {
            for (const day of [5, 6, 7]) unplayed.add(`act2.jirachi-day-${day}`);
            jirachiWeek = { played: 4, next: 5, waiting: 'tomorrow', clearBringsForward: true, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            const next = pane().querySelector('[data-set-out-event="jirachi-week"] [data-set-out-timer="next-day"]')!;
            expect(next.querySelector('dt')!.textContent).toContain('Day 5 starts in');
            expect(next.querySelector('[data-set-out-timer-note]')!.textContent!.trim()).toBe(
                enText('set_out.event_panel.jirachi.next_day_clear'),
            );
        });

        it('Jirachi’s Week with the Lantern Festival due: the Events row and the panel name the Landing', async () => {
            for (const day of [4, 5, 6, 7]) unplayed.add(`act2.jirachi-day-${day}`);
            jirachiWeek = { played: 3, next: 4, waiting: null, clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            const line = rowButtons()[0].querySelector('.line')!.textContent!;
            expect(line).toContain(enText('set_out.event.jirachi-week.title'));
            expect(line).toContain('Day 3 of 7 · Lantern Festival ready at the Landing');
            const panel = pane().querySelector<HTMLElement>('[data-set-out-event="jirachi-week"]')!;
            expect(panel.textContent).toContain('Day 4 is ready now: head to the pond at the Landing.');
            expect(panel.querySelector('[data-set-out-timer]')).toBeNull();
        });

        it('Jirachi’s Week before the festival is due: the row says only the day', async () => {
            for (const day of [4, 5, 6, 7]) unplayed.add(`act2.jirachi-day-${day}`);
            jirachiWeek = { played: 3, next: 4, waiting: 'tomorrow', clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            const line = rowButtons()[0].querySelector('.line')!.textContent!;
            expect(line).toContain(`${enText('set_out.event.jirachi-week.title')} · Day 3 of 7`);
            expect(line).not.toContain('Landing');
        });

        it('on a phone, a shut Wish Cave opens its detail page for the week by tap or the pad’s A, with Enter off', async () => {
            for (const day of [4, 5, 6, 7]) unplayed.add(`act2.jirachi-day-${day}`);
            jirachiWeek = { played: 3, next: 4, waiting: 'tomorrow', clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            const { ref } = await open();
            ref.componentInstance!['layout'].set('narrow');
            tab('set_out.tab.events.name').click();
            await settle();
            // Choosing it does something here, so it is not announced as disabled.
            expect(rowButtons()[0].getAttribute('aria-disabled')).toBeNull();
            rowButtons()[0].click();
            await settle();
            expect(page()).toBe('detail');
            expect(pane().querySelector('[data-set-out-event="jirachi-week"]')).not.toBeNull();
            expect(enterButton().getAttribute('aria-disabled')).toBe('true');
            // The back bar steps out to the list again.
            pageBack()!.click();
            await settle();
            expect(page()).toBe('list');

            // The pad's A (the dialog bridge clicks the focused row), then B back.
            rowButtons()[0].focus();
            pad(CONFIRM, 'down');
            await settle();
            expect(page()).toBe('detail');
            expect(document.activeElement?.hasAttribute('data-set-out-detail-heading')).toBe(true);
            pad(CANCEL, 'down');
            await settle();
            expect(page()).toBe('list');
            expect(document.activeElement).toBe(rowButtons()[0]);
        });

        it('a shut place an event is on is named on its row and in the detail, with the lock still said', async () => {
            for (const day of [4, 5, 6, 7]) unplayed.add(`act2.jirachi-day-${day}`);
            jirachiWeek = { played: 3, next: 4, waiting: 'tomorrow', clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            const wish = rowButtons()[0];
            expect(wish.querySelector('.name')!.textContent).toBe(WISH_CAVE.displayName);
            const line = wish.querySelector('.line')!.textContent!;
            expect(line).toContain(enText('set_out.event.jirachi-week.title'));
            expect(line).toContain(enText('set_out.row.locked'));
            expect(detailTitle()).toBe(WISH_CAVE.displayName);
            expect(pane().querySelector('[data-set-out-event="jirachi-week"]')!.textContent).toContain(WISH_CAVE.displayName);
        });

        it('with no event on it, a shut place stays ??? on its row and in the detail', async () => {
            await openFree();
            const shut = rowButtons().find(b => b.getAttribute('aria-disabled') === 'true')!;
            expect(shut.querySelector('.name')!.textContent).toBe('???');
            shut.focus();
            await settle();
            expect(detailTitle()).toBe('???');
        });

        it('side by side, a shut place is inert: announced disabled, and a click chooses nothing', async () => {
            await openFree();
            const shut = rowButtons().find(b => b.getAttribute('data-kind') === 'dungeon' && b.classList.contains('locked'))!;
            expect(shut.getAttribute('aria-disabled')).toBe('true');
            shut.click();
            await settle();
            expect(page()).toBe('list');
            expect(pageBack()).toBeNull();
            expect(chosen()).toHaveLength(0);
        });

        it('on a phone, any shut row opens its detail page with the lock reason: a place, and a shut act', async () => {
            // One released act still shut: neither it nor the beat it opens after is played.
            const shutAct = CAMPAIGN_ROUTE.find(act => act.released && act.opensAfter)!;
            unplayed.add(shutAct.completionBeat);
            unplayed.add(shutAct.opensAfter!);
            const { ref } = await openFree();
            ref.componentInstance!['layout'].set('narrow');
            await settle();
            const shut = rowButtons().find(b => b.getAttribute('data-kind') === 'dungeon' && b.classList.contains('locked'))!;
            expect(shut.getAttribute('aria-disabled')).toBeNull();
            shut.click();
            await settle();
            expect(page()).toBe('detail');
            expect(detailTitle()).toBe('???');
            expect(pane().querySelector('app-set-out-detail')!.textContent).toContain(enText('set_out.detail.kicker.locked'));
            expect(enterButton().getAttribute('aria-disabled')).toBe('true');
            pageBack()!.click();
            await settle();
            expect(page()).toBe('list');

            tab('set_out.tab.story.name').click();
            await settle();
            // Fold the open act first: the list's window is a phone's few rows.
            groupButtons().find(b => b.getAttribute('aria-expanded') === 'true')!.click();
            await settle();
            const act = groupButtons().find(b => b.getAttribute('data-kind') === 'act' && b.classList.contains('locked'))!;
            expect(act.getAttribute('aria-expanded')).toBeNull();
            act.click();
            await settle();
            expect(page()).toBe('detail');
            expect(pane().querySelector('app-set-out-detail')!.textContent).toContain(enText('set_out.detail.kicker.locked'));
            expect(enterButton().getAttribute('aria-disabled')).toBe('true');
        });

        it('Jirachi’s Week waiting on Sky Tower: no countdown, the reason instead', async () => {
            for (const id of ['act2.jirachi-day-7', 'act2.rayquaza']) unplayed.add(id);
            jirachiWeek = { played: 6, next: 7, waiting: 'sky-tower', clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            const panel = pane().querySelector<HTMLElement>('[data-set-out-event="jirachi-week"]')!;
            expect(panel.querySelector('[data-set-out-timer]')).toBeNull();
            expect(panel.textContent).toContain(enInstant('set_out.event_panel.jirachi.sky_tower', { day: 7 }));
        });

        it('lays out by the pane width: the rail beside the list at 1080p and 1440p, a phone below', () => {
            expect(setOutLayoutFor(710)).toBe('wide');
            expect(setOutLayoutFor(614)).toBe('wide');
            expect(setOutLayoutFor(560)).toBe('wide');
            expect(setOutLayoutFor(559)).toBe('narrow');
            // A phone on its side has the width and not the height: three columns from 430.
            expect([setOutLayoutFor(430, true), setOutLayoutFor(429, true)]).toEqual(['wide', 'narrow']);
        });
    });

    describe('Free Exploration: one region at a time, picked on a strip (#6365 item 3)', () => {
        const SEALED = REGIONS.find(region => region.id === 'the-sealed-coast')!;
        const regionName = (id: string) => enText(`${REGIONS.find(region => region.id === id)!.keyBase}.name`);
        /** The dialog walk skips what has no layout, and jsdom lays out nothing: the walk tests turn it on. */
        let restoreLayout: (() => void) | null = null;
        afterEach(() => {
            restoreLayout?.();
            restoreLayout = null;
        });

        it('a toolbar of every region over the list, the picked one pressed; its places alone below it, no region header', async () => {
            await openFree();
            const strip = regionStrip()!;
            expect(strip.getAttribute('role')).toBe('toolbar');
            expect(strip.getAttribute('aria-label')).toBe(enText('set_out.regions.label'));
            expect(regionButtons().map(b => b.getAttribute('data-set-out-region'))).toEqual([
                ...REGIONS.map(region => region.id),
                ...STORY_PLACE_IDS,
            ]);
            expect(pickedRegion()).toBe('the-hometown-wilds');
            expect(regionButtons().filter(b => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
            // One Tab stop for the whole strip.
            expect(regionButtons().filter(b => b.tabIndex === 0)).toHaveLength(1);
            // Icon and name on every button; a shut one adds a lock, and says so in its name.
            const home = regionButton('the-hometown-wilds');
            expect(home.querySelector('app-region-icon')).not.toBeNull();
            expect(home.querySelector('.region-btn-lock')).toBeNull();
            expect(home.getAttribute('aria-label')).toBe(regionName('the-hometown-wilds'));
            const sealed = regionButton(SEALED.id);
            expect(sealed.querySelector('.region-btn-lock')).not.toBeNull();
            expect(sealed.textContent).toContain(regionName(SEALED.id));
            expect(sealed.getAttribute('aria-label')).toBe(`${regionName(SEALED.id)}, ${enText('set_out.row.locked')}`);
            // The list: the region's places, no region fold over them.
            expect(groupButtons().some(b => b.getAttribute('data-kind') === 'region')).toBe(false);
            expect(row(/tiny woods/i).getAttribute('data-depth')).toBe('0');
            expect(pane().querySelector('[data-set-out-region-line]')!.textContent).toContain(
                enInstant('dungeon_select.tier_range', { min: REGIONS[0].tierRange[0], max: REGIONS[0].tierRange[1] }),
            );
            // Only Free Exploration has it.
            tab('set_out.tab.story.name').click();
            await settle();
            expect(regionStrip()).toBeNull();
        });

        it('a shut region stays pickable: its list says why it is shut, the detail keeps its rumor and lock reason', async () => {
            await openFree();
            const sealed = regionButton(SEALED.id);
            sealed.focus();
            sealed.click();
            await settle();
            expect(pickedRegion()).toBe(SEALED.id);
            expect(document.activeElement).toBe(regionButton(SEALED.id));
            expect(pane().querySelector('.place-list')).toBeNull();
            const why = pane().querySelector('.places .empty')!.textContent!.trim();
            expect(why.startsWith(enInstant('set_out.detail.locked_line', { reason: '' }).trim())).toBe(true);
            expect(detailTitle()).toBe(regionName(SEALED.id));
            const lines = pane().querySelector('app-set-out-detail')!.textContent!;
            expect(lines).toContain(enText(`${SEALED.keyBase}.rumour`));
            expect(lines).toContain(why);
            expect(pane().querySelector('[data-set-out-region-line]')!.textContent).toContain(enText(`${SEALED.keyBase}.rumour`));
            // Shut: no Visit, though the region has a map.
            expect(SEALED.mapSceneKey).toBeTruthy();
            expect(visitButton()).toBeNull();
        });

        it('an open region shows its requests on its button, in words for a screen reader', async () => {
            storyBeats = { 'spine.act1.tutorial': true };
            missions = [{ id: 'm1', status: 'accepted', missionJson: { dungeonId: TINY_WOODS.id } }];
            await openFree();
            const home = regionButton('the-hometown-wilds');
            // One count, story quests and taken together, as a row has it.
            expect(home.querySelectorAll('.badge')).toHaveLength(1);
            const total = Number(/^▤(\d+)$/.exec(home.querySelector('.badge.requests')!.textContent!)![1]);
            expect(total).toBeGreaterThan(1);
            const name = home.getAttribute('aria-label')!;
            expect(name.startsWith(regionName('the-hometown-wilds'))).toBe(true);
            expect(name).toContain(enInstant('set_out.row.requests_many', { count: total, parts: '' }).replace(/: $/, ''));
            expect(name).toContain(enInstant('set_out.row.taken', { count: 1 }));
            // A shut region has none to show.
            expect(regionButton(SEALED.id).querySelector('.badge')).toBeNull();
        });

        it('"Has requests" filters within the picked region', async () => {
            missions = [{ id: 'm1', status: 'accepted', missionJson: { dungeonId: TINY_WOODS.id } }];
            await openFree();
            chip('requests')!.click();
            await settle();
            expect(rowButtons().map(b => b.querySelector('.name')!.textContent!.trim())).toEqual([TINY_WOODS.displayName]);
            expect(pickedRegion()).toBe('the-hometown-wilds');
        });

        it('remembered on this device: the gate reopens on the last pick', async () => {
            arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
            const first = await openFree();
            // Nothing remembered yet: the most recently reached region.
            expect(pickedRegion()).toBe(SEALED.id);
            regionButton('the-hometown-wilds').click();
            await settle();
            expect(localStorage.getItem('pmd:gate-region')).toBe('the-hometown-wilds');
            first.ref.close();
            await settle();
            await openFree();
            expect(pickedRegion()).toBe('the-hometown-wilds');
        });

        it('a remembered region that is shut, or unknown, falls back to the most recently reached', async () => {
            localStorage.setItem('pmd:gate-region', SEALED.id);
            const first = await openFree();
            expect(pickedRegion()).toBe('the-hometown-wilds');
            first.ref.close();
            await settle();
            localStorage.setItem('pmd:gate-region', 'the-renamed-region');
            await openFree();
            expect(pickedRegion()).toBe('the-hometown-wilds');
        });

        describe('opened on a region or a place (a region map\'s gate, doc 68 §5)', () => {
            function openOn(focus: string): DialogRef<SetOutResult, SetOutDialogComponent> {
                return service.open<SetOutDialogComponent, SetOutDialogData, SetOutResult>(SetOutDialogComponent, {
                    data: { focus },
                });
            }
            const cursorRow = () => rowButtons().find(b => b.getAttribute('tabindex') === '0');

            it('a place: Free Exploration, its region picked for this open only, its route unfolded, the cursor on it', async () => {
                arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
                localStorage.setItem('pmd:gate-region', SEALED.id);
                // "Has requests" would hide a place with none; a door's place always lists.
                localStorage.setItem('pmd:gate-notices-only', 'true');
                const ref = openOn('deep-dark-crater');
                await settle();
                expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
                expect(pickedRegion()).toBe('the-hometown-wilds');
                // On a route that is still shut, so folded unless the gate
                // unfolds it; shut, its name reads "???", so it is found by
                // place in the route (Lightning Field, then the crater).
                const onRoute = rowButtons().filter(b => b.getAttribute('data-depth') === '1');
                expect(onRoute).toHaveLength(2);
                expect(cursorRow()).toBe(onRoute[1]);
                // A door picked it, not the player: the device's pick stays.
                expect(localStorage.getItem('pmd:gate-region')).toBe(SEALED.id);
                ref.close();
            });

            it('an open place: the cursor and the detail are that place', async () => {
                unlockAll = true;
                const ref = openOn('mt-thunder');
                await settle();
                const thunder = DUNGEON_REGISTRY.find(d => d.id === 'mt-thunder')!;
                expect(cursorRow()?.querySelector('.name')?.textContent?.trim()).toBe(thunder.displayName);
                expect(detailTitle()).toBe(thunder.displayName);
                ref.close();
            });

            it('a region: Free Exploration with that region picked, the cursor on its first open place', async () => {
                arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
                localStorage.setItem('pmd:gate-region', SEALED.id);
                const ref = openOn('the-hometown-wilds');
                await settle();
                expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
                expect(pickedRegion()).toBe('the-hometown-wilds');
                expect(cursorRow()?.querySelector('.name')?.textContent?.trim()).toBe(TINY_WOODS.displayName);
                expect(localStorage.getItem('pmd:gate-region')).toBe(SEALED.id);
                ref.close();
            });

            it('a shut region: picked, its list says why, and nothing waits on a cursor', async () => {
                const ref = openOn(SEALED.id);
                await settle();
                expect(pickedRegion()).toBe(SEALED.id);
                expect(pane().querySelector('.place-list')).toBeNull();
                expect(detailTitle()).toBe(regionName(SEALED.id));
                ref.close();
            });
        });

        it('Visit <region> sits at the strip\'s end for an open region with a map; a press closes with SetOutVisit', async () => {
            arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
            const { closed } = await openFree();
            expect(pickedRegion()).toBe(SEALED.id);
            const visit = visitButton()!;
            expect(regionStrip()!.contains(visit)).toBe(true);
            const items = [...regionStrip()!.querySelectorAll('[librovingtoolbaritem]')];
            expect(items[items.length - 1]).toBe(visit);
            const name = regionName(SEALED.id);
            expect(visit.textContent).toContain(enInstant('set_out.regions.visit', { region: name }));
            expect(visit.getAttribute('aria-label')).toBe(enInstant('set_out.regions.visit_aria', { region: name }));
            // The Hometown Wilds has no map: no Visit there.
            regionButton('the-hometown-wilds').click();
            await settle();
            expect(visitButton()).toBeNull();
            regionButton(SEALED.id).click();
            await settle();
            visitButton()!.click();
            await settle();
            expect(closed).toHaveBeenCalledWith({ kind: 'visit', regionId: SEALED.id, sceneKey: SEALED.mapSceneKey });
        });

        describe('opened on the dungeon last entered (owner 2026-12-23)', () => {
            const THUNDER = DUNGEON_REGISTRY.find(d => d.id === 'mt-thunder')!;
            const ACT_1 = CAMPAIGN_ROUTE[0];
            async function openLast(lastDungeon: string): Promise<DialogRef<SetOutResult, SetOutDialogComponent>> {
                const ref = service.open<SetOutDialogComponent, SetOutDialogData, SetOutResult>(SetOutDialogComponent, {
                    data: { lastDungeon },
                });
                await settle();
                return ref;
            }
            const cursorRow = () => allRows().find(b => b.getAttribute('tabindex') === '0')!;
            const nameIn = (el: Element | null) => el?.querySelector('.name')?.textContent?.trim();
            /** Act 2 under way, with a scene waiting in one of its places: the gate opens on Story. */
            function sceneWaitsInActTwo(): void {
                unlockAll = true;
                unplayed = new Set([CAMPAIGN_ROUTE[1].completionBeat]);
                litDungeons = new Set([CAMPAIGN_ROUTE[1].dungeonIds[0]]);
            }

            it('Free Exploration: its region over the remembered one, the cursor, the detail and focus on its row', async () => {
                unlockAll = true;
                arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
                localStorage.setItem('pmd:gate-region', SEALED.id);
                await openLast(THUNDER.id);
                expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
                expect(pickedRegion()).toBe('the-hometown-wilds');
                expect(nameIn(cursorRow())).toBe(THUNDER.displayName);
                expect(detailTitle()).toBe(THUNDER.displayName);
                expect(document.activeElement).toBe(cursorRow());
                // The player did not pick it on the strip: the device's pick stays.
                expect(localStorage.getItem('pmd:gate-region')).toBe(SEALED.id);
            });

            it('keyboard and pad go on from that row', async () => {
                unlockAll = true;
                await openLast(THUNDER.id);
                const at = allRows().indexOf(cursorRow());
                key('ArrowUp');
                await settle();
                expect(allRows().indexOf(cursorRow())).toBe(at - 1);
                expect(document.activeElement).toBe(cursorRow());
                pad('pmdDialogDown', 'down');
                await settle();
                expect(nameIn(document.activeElement)).toBe(THUNDER.displayName);
            });

            it('a walk key still held from stepping onto the gate does not move it; let go and pressed, it does', async () => {
                unlockAll = true;
                await openLast(THUNDER.id);
                const held = (k: string) =>
                    document.activeElement!.dispatchEvent(
                        new KeyboardEvent('keydown', { key: k, repeat: true, bubbles: true, cancelable: true }),
                    );
                for (const k of ['ArrowUp', 'w', 'd']) held(k);
                await settle();
                expect(nameIn(document.activeElement)).toBe(THUNDER.displayName);
                // The d-pad's half is the gamepad service's own hold.
                expect(armConfirmGrace).toHaveBeenCalledWith(
                    ['pmdDialogUp', 'pmdDialogDown', 'pmdDialogLeft', 'pmdDialogRight'],
                    { graceMs: 0 },
                );
                key('ArrowUp');
                held('ArrowUp');
                await settle();
                expect(nameIn(document.activeElement)).not.toBe(THUNDER.displayName);
            });

            it('a story scene waiting still opens on Story: a finished act that lists it is unfolded, and only that one', async () => {
                sceneWaitsInActTwo();
                expect(ACT_1.dungeonIds).toContain(TINY_WOODS.id);
                await openLast(TINY_WOODS.id);
                expect(selectedTab().textContent).toContain(enText('set_out.tab.story.name'));
                const acts = groupButtons().filter(b => b.getAttribute('data-kind') === 'act');
                expect(acts[0].getAttribute('aria-expanded')).toBe('true');
                expect(nameIn(cursorRow())).toBe(TINY_WOODS.displayName);
                expect(document.activeElement).toBe(cursorRow());
                // It folds like any other act.
                acts[0].click();
                await settle();
                expect(groupButtons()[0].getAttribute('aria-expanded')).toBe('false');
            });

            it('a scene waiting, but no act lists the dungeon: Free Exploration, where it is', async () => {
                sceneWaitsInActTwo();
                const listed = new Set(CAMPAIGN_ROUTE.flatMap(act => act.dungeonIds));
                const off = DUNGEON_REGISTRY.find(d => !listed.has(d.id) && placementFor(d.id))!;
                const regionId = placementFor(off.id)!.regionId;
                arrivedRegions.add(regionId);
                await openLast(off.id);
                expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
                expect(pickedRegion()).toBe(regionId);
                expect(nameIn(document.activeElement)).toBe(off.displayName);
            });

            it.each([
                ['locked', 'mt-thunder'],
                ['gone', 'a-dungeon-no-longer-here'],
            ])('one that is %s changes nothing: the remembered region, the first row, focus where the dialog puts it', async (_why, id) => {
                arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
                localStorage.setItem('pmd:gate-region', SEALED.id);
                await openLast(id);
                expect(pickedRegion()).toBe(SEALED.id);
                expect(cursorRow()).toBe(allRows()[0]);
                expect(pane().querySelector('.place-list')!.contains(document.activeElement)).toBe(false);
            });

            it('"Has requests" stays on when it hides the dungeon: its region, the first row', async () => {
                unlockAll = true;
                arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
                localStorage.setItem('pmd:gate-region', SEALED.id);
                localStorage.setItem('pmd:gate-notices-only', '1');
                missions = [{ id: 'm1', status: 'accepted', missionJson: { dungeonId: TINY_WOODS.id } }];
                const crater = DUNGEON_REGISTRY.find(d => d.id === 'deep-dark-crater')!;
                await openLast(crater.id);
                expect(chip('requests')!.getAttribute('aria-pressed')).toBe('true');
                expect(pickedRegion()).toBe('the-hometown-wilds');
                expect(rowButtons().map(nameIn)).not.toContain(crater.displayName);
                expect(cursorRow()).toBe(allRows()[0]);
            });

            it('what the player does while the list still loads wins', async () => {
                unlockAll = true;
                let answer = (_: boolean) => undefined as void;
                vi.spyOn(TestBed.inject(StoryStateService), 'hasBeat').mockReturnValue(
                    new Promise<boolean>(resolve => { answer = resolve; }),
                );
                await openLast(THUNDER.id);
                expect(nameIn(document.activeElement)).toBe(THUNDER.displayName);
                tab('set_out.tab.events.name').click();
                await settle();
                answer(true);
                await settle();
                expect(selectedTab().textContent).toContain(enText('set_out.tab.events.name'));
                expect(cursorRow()).toBe(allRows()[0]);
            });
        });

        describe('Evensong, a story place at the strip\'s end (#6491, doc 71 §16.1, §28)', () => {
            const evensong = () => regionButton(EVENSONG_PLACE_ID);
            const name = () => enText('story.region.evensong.name');

            it('before epilogue.evensong: shut, its list says why, no Visit, and the device keeps its region', async () => {
                localStorage.setItem('pmd:gate-region', 'the-hometown-wilds');
                storyBeats = { 'spine.act4.epilogue.complete': true };
                await openFree();
                expect(evensong().querySelector('.region-btn-lock')).not.toBeNull();
                expect(evensong().textContent).toContain(name());
                expect(evensong().getAttribute('aria-label')).toBe(`${name()}, ${enText('set_out.row.locked')}`);
                evensong().click();
                await settle();
                expect(pickedRegion()).toBe(EVENSONG_PLACE_ID);
                expect(pane().querySelector('.place-list')).toBeNull();
                expect(pane().querySelector('.places .empty')!.textContent!.trim()).toBe(
                    enInstant('set_out.detail.locked_line', { reason: enText('story.region.evensong.locked') }),
                );
                expect(pane().querySelector('[data-set-out-region-line]')!.textContent).toContain(enText('set_out.regions.place_line'));
                expect(visitButton()).toBeNull();
                expect(localStorage.getItem('pmd:gate-region')).toBe('the-hometown-wilds');
            });

            it('after epilogue.evensong: open, it lists nothing, and Visit closes into EvensongScene', async () => {
                storyBeats = { 'spine.epilogue.evensong': true };
                const { closed } = await openFree();
                expect(evensong().querySelector('.region-btn-lock')).toBeNull();
                expect(evensong().getAttribute('aria-label')).toBe(name());
                evensong().click();
                await settle();
                expect(pane().querySelector('.place-list')).toBeNull();
                expect(pane().querySelector('.places .empty')!.textContent!.trim()).toBe(
                    enInstant('set_out.regions.place_empty', { place: name() }),
                );
                const visit = visitButton()!;
                expect(visit.textContent).toContain(enInstant('set_out.regions.visit', { region: name() }));
                expect(visit.getAttribute('aria-label')).toBe(enInstant('set_out.regions.visit_aria', { region: name() }));
                visit.click();
                await settle();
                expect(closed).toHaveBeenCalledWith({ kind: 'visit', regionId: EVENSONG_PLACE_ID, sceneKey: Scenes.RegionEvensong });
            });

            it('pad Y is its Visit once open, and does nothing while it is shut', async () => {
                TestBed.inject(InputDeviceService).use('gamepad');
                const { closed } = await openFree();
                evensong().click();
                await settle();
                pad('pmdSetOutVisit', 'down');
                await settle();
                expect(closed).not.toHaveBeenCalled();
            });

            it('pad Y walks into Evensong once open', async () => {
                TestBed.inject(InputDeviceService).use('gamepad');
                storyBeats = { 'spine.epilogue.evensong': true };
                const { closed } = await openFree();
                evensong().click();
                await settle();
                expect(visitButton()!.textContent).toContain(enInstant('set_out.footer.pad_hint', { button: 'Y' }));
                pad('pmdSetOutVisit', 'down');
                await settle();
                expect(closed).toHaveBeenCalledWith({ kind: 'visit', regionId: EVENSONG_PLACE_ID, sceneKey: Scenes.RegionEvensong });
            });

            it('Enter and Space press it from the keyboard', async () => {
                storyBeats = { 'spine.epilogue.evensong': true };
                await openFree();
                evensong().focus();
                expect(pressActivationKey(evensong(), 'Enter')).toBe(true);
                await settle();
                expect(pickedRegion()).toBe(EVENSONG_PLACE_ID);
                regionButton('the-hometown-wilds').click();
                await settle();
                expect(pressActivationKey(evensong(), ' ')).toBe(true);
                await settle();
                expect(pickedRegion()).toBe(EVENSONG_PLACE_ID);
            });
        });

        it('pad Y is Visit for the picked region, and its button says (Y); nothing to visit, Y does nothing', async () => {
            TestBed.inject(InputDeviceService).use('gamepad');
            arrivedRegions = new Set(['the-hometown-wilds', SEALED.id]);
            localStorage.setItem('pmd:gate-region', 'the-hometown-wilds');
            const { closed } = await openFree();
            pad('pmdSetOutVisit', 'down');
            await settle();
            expect(closed).not.toHaveBeenCalled();
            // Elsewhere than Free Exploration there is no strip, so no Visit.
            tab('set_out.tab.story.name').click();
            await settle();
            pad('pmdSetOutVisit', 'down');
            await settle();
            expect(closed).not.toHaveBeenCalled();
            tab('set_out.tab.free.name').click();
            await settle();
            regionButton(SEALED.id).click();
            await settle();
            expect(visitButton()!.textContent).toContain(enInstant('set_out.footer.pad_hint', { button: 'Y' }));
            pad('pmdSetOutVisit', 'down');
            await settle();
            expect(closed).toHaveBeenCalledWith({ kind: 'visit', regionId: SEALED.id, sceneKey: SEALED.mapSceneKey });
        });

        it('keyboard: Left/Right walk the strip, a press picks without moving focus, Down reaches the list', async () => {
            restoreLayout = makeElementsVisible();
            await openFree();
            const home = regionButton('the-hometown-wilds');
            home.focus();
            key('ArrowRight', home);
            await settle();
            expect(document.activeElement).toBe(regionButton(SEALED.id));
            // Walking is not picking.
            expect(pickedRegion()).toBe('the-hometown-wilds');
            key('ArrowLeft', document.activeElement!);
            await settle();
            expect(document.activeElement).toBe(home);
            // Down leaves the strip for the row under it: the filter, then the list.
            key('ArrowDown', home);
            await settle();
            expect(document.activeElement).toBe(chip('requests'));
            key('ArrowDown', document.activeElement!);
            await settle();
            expect(document.activeElement).toBe(row(/tiny woods/i));
            // …and back up to the strip.
            key('ArrowLeft', document.activeElement!);
            await settle();
            expect(document.activeElement).toBe(chip('requests'));
            key('ArrowUp', document.activeElement!);
            await settle();
            expect(document.activeElement).toBe(home);
        });

        it('pad: the d-pad walks strip, list and back; A picks a region; LB/RB still cycle the rail', async () => {
            TestBed.inject(InputDeviceService).use('gamepad');
            restoreLayout = makeElementsVisible();
            await openFree();
            regionButton('the-hometown-wilds').focus();
            await settle();
            pad('pmdDialogRight', 'down');
            pad('pmdDialogRight', 'up');
            await settle();
            expect(document.activeElement).toBe(regionButton(SEALED.id));
            now += GRACE + 10;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(pickedRegion()).toBe(SEALED.id);
            expect(document.activeElement).toBe(regionButton(SEALED.id));
            expect(pane().querySelector('.place-list')).toBeNull();
            pad('pmdDialogLeft', 'down');
            pad('pmdDialogLeft', 'up');
            await settle();
            now += GRACE * 2 + 20;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(pickedRegion()).toBe('the-hometown-wilds');
            for (const _ of [0, 1]) {
                pad('pmdDialogDown', 'down');
                pad('pmdDialogDown', 'up');
                await settle();
            }
            expect(document.activeElement).toBe(row(/tiny woods/i));
            pad('pmdDialogLeft', 'down');
            pad('pmdDialogLeft', 'up');
            await settle();
            pad('pmdDialogUp', 'down');
            pad('pmdDialogUp', 'up');
            await settle();
            expect(document.activeElement).toBe(regionButton('the-hometown-wilds'));
            pad('pmdTabStripNext', 'down');
            await settle();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.events.name'));
            pad('pmdTabStripPrev', 'down');
            await settle();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
            expect(pickedRegion()).toBe('the-hometown-wilds');
        });
    });

    describe('the clock-held nudge (doc 70 §15.3)', () => {
        const live = () => pane().querySelector<HTMLElement>('[data-set-out-nudge-live]')!;

        /** 19:00 New York on 5 Nov 2026 (EST), the evening after `now` below. */
        const DUSK = new Date('2026-11-06T00:00:00Z');
        const LONG_WALK: StoryClockNudge = {
            heldKey: 'story.campaign.nudge.long-walk',
            openKey: 'story.campaign.nudge.long-walk-open',
            opensAt: DUSK,
            inSquare: true,
        };
        const banner = () => live().querySelector('[data-set-out-nudge]')?.textContent?.trim();
        const serverTime = (iso: string) => vi.spyOn(ServerClock.prototype, 'now').mockReturnValue(new Date(iso));
        const standIn = (key: Scenes) =>
            vi.spyOn(TestBed.inject(SceneService), 'currentScene').mockReturnValue({ scene: { key } } as never);

        it('shows the Long Walk line, with the Partner and the opening time in the player’s zone, in a polite live region', async () => {
            serverTime('2026-11-05T15:30:00Z');
            clockNudge = LONG_WALK;
            await open();
            expect(live().getAttribute('role')).toBe('status');
            expect(banner()).toBe(
                enInstant('story.campaign.nudge.long-walk', { partner: 'Turtwig', time: formatLocalDateTime(DUSK) }),
            );
            expect(banner()).toContain('Turtwig');
            expect(banner()).not.toContain('{{');
        });

        it('once the clock has opened it says so instead, by the server’s clock', async () => {
            clockNudge = LONG_WALK;
            serverTime('2026-11-05T23:59:59Z');
            await open();
            expect(banner()).toContain('(your time)');
            service.closeAll();
            await settle();
            serverTime('2026-11-06T00:00:00Z');
            await open();
            expect(banner()).toBe(enInstant('story.campaign.nudge.long-walk-open', { partner: 'Turtwig' }));
        });

        it('dusk arriving while the gate stands open turns the line over', async () => {
            clockNudge = LONG_WALK;
            serverTime('2026-11-05T23:59:59Z');
            await open();
            expect(banner()).toContain('(your time)');
            serverTime('2026-11-06T00:00:00Z');
            await vi.waitFor(
                () => expect(banner()).toBe(enInstant('story.campaign.nudge.long-walk-open', { partner: 'Turtwig' })),
                { timeout: 5000 },
            );
        });

        it('open already, away from the square: go there; standing in it: step out and back', async () => {
            clockNudge = { ...LONG_WALK, opensAt: null };
            standIn(Scenes.DistrictNorth);
            await open();
            expect(banner()).toBe(enInstant('story.campaign.nudge.long-walk-open', { partner: 'Turtwig' }));
            service.closeAll();
            await settle();
            standIn(Scenes.HubWorld);
            await open();
            expect(banner()).toBe(enText('story.campaign.nudge.square-reenter'));
        });

        it('no held beat: the live region stays, empty', async () => {
            await open();
            expect(live()).not.toBeNull();
            expect(live().querySelector('[data-set-out-nudge]')).toBeNull();
            expect(live().textContent?.trim()).toBe('');
        });

        it('the Lantern Festival due: one line naming the Landing, in the same polite live region (#5705)', async () => {
            jirachiWeek = { played: 3, next: 4, waiting: null, clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            expect(live().getAttribute('role')).toBe('status');
            const lines = live().querySelectorAll('[data-set-out-nudge]');
            expect(lines.length).toBe(1);
            expect(lines[0].hasAttribute('data-set-out-festival')).toBe(true);
            expect(lines[0].textContent!.trim()).toBe('Jirachi: day 4 of 7 · Lantern Festival at the Landing');
        });

        it('the festival due wins over another held beat: the banner holds one line', async () => {
            clockNudge = LONG_WALK;
            jirachiWeek = { played: 3, next: 4, waiting: null, clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            const lines = live().querySelectorAll('[data-set-out-nudge]');
            expect(lines.length).toBe(1);
            expect(lines[0].textContent).toContain('Lantern Festival at the Landing');
            expect(live().textContent).not.toContain('Turtwig');
        });

        it('before day 4 is due: the clock-held festival nudge as before, and no festival line', async () => {
            clockNudge = {
                heldKey: 'story.campaign.nudge.festival-wait',
                openKey: 'story.campaign.nudge.festival',
                opensAt: new Date('2026-11-06T07:00:00Z'),
                inSquare: false,
            };
            serverTime('2026-11-05T15:30:00Z');
            jirachiWeek = { played: 3, next: 4, waiting: 'tomorrow', clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
            await open();
            const lines = live().querySelectorAll('[data-set-out-nudge]');
            expect(lines.length).toBe(1);
            expect(lines[0].hasAttribute('data-set-out-festival')).toBe(false);
            expect(lines[0].textContent!.trim()).toBe(
                enInstant('story.campaign.nudge.festival-wait', { time: formatLocalDateTime(new Date('2026-11-06T07:00:00Z')) }),
            );
        });

        it('any other day of the week: nothing extra in the banner', async () => {
            for (const week of [
                { played: 2, next: 3, waiting: null },
                { played: 4, next: 5, waiting: null },
                { played: 3, next: 4, waiting: 'tomorrow' as const },
            ]) {
                jirachiWeek = { ...week, clearBringsForward: false, finished: false, asleepOnStone: true, daysAway: 0 };
                await open();
                expect(live().querySelector('[data-set-out-nudge]')).toBeNull();
                service.closeAll();
                await settle();
            }
        });
    });

    describe('one surface: List and Map', () => {
        it('the Map view draws the map in place; choosing a region picks it on the strip', async () => {
            await openFree();
            const mapButton = pane().querySelector<HTMLButtonElement>('[data-set-out-view="map"]')!;
            expect(mapButton.getAttribute('aria-pressed')).toBe('false');
            mapButton.focus();
            mapButton.click();
            await settle();
            expect(mapButton.getAttribute('aria-pressed')).toBe('true');
            // Focus stays on the toggle that was pressed.
            expect(document.activeElement).toBe(mapButton);
            expect(pane().querySelector('app-gate-map')).not.toBeNull();
            expect(pane().querySelector('.place-list')).toBeNull();
            // The map's own dungeon list is gone: nodes only.
            const node = pane().querySelector<HTMLButtonElement>('app-gate-map button.node[data-node="the-hometown-wilds"]')!;
            expect(node).not.toBeNull();
            node.focus();
            await settle();
            // Selecting a node is selecting: the detail is that region's.
            expect(pane().querySelector('.banner')).not.toBeNull();

            node.click();
            await settle();
            expect(pane().querySelector('app-gate-map')).toBeNull();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
            expect(pickedRegion()).toBe('the-hometown-wilds');
            // No scope chip to dismiss: the strip IS the pick.
            expect(chip('scope')).toBeNull();
            // The node is gone, so focus lands on the list's first open place.
            expect(document.activeElement).toBe(row(/tiny woods/i));
            expect(localStorage.getItem('pmd:gate-region')).toBe('the-hometown-wilds');
        });

        it('a shut region\'s node picks it too, and focus lands on its strip button (its list is empty)', async () => {
            await openFree();
            pane().querySelector<HTMLButtonElement>('[data-set-out-view="map"]')!.click();
            await settle();
            const node = pane().querySelector<HTMLButtonElement>('app-gate-map button.node[data-node="the-sealed-coast"]')!;
            node.focus();
            node.click();
            await settle();
            expect(pane().querySelector('app-gate-map')).toBeNull();
            expect(pickedRegion()).toBe('the-sealed-coast');
            expect(pane().querySelector('.place-list')).toBeNull();
            expect(document.activeElement).toBe(regionButton('the-sealed-coast'));
        });

        it('arrows walk the map to the nearest node that way; the detail follows; nothing is chosen', async () => {
            const { closed } = await openFree();
            pane().querySelector<HTMLButtonElement>('[data-set-out-view="map"]')!.click();
            await settle();
            const nodes = () => [...pane().querySelectorAll<HTMLButtonElement>('app-gate-map button.node')];
            expect(nodes().length).toBeGreaterThan(3);
            // One tab stop: the cursor node.
            expect(nodes().filter(n => n.tabIndex === 0)).toHaveLength(1);
            const start = nodes().find(n => n.tabIndex === 0)!;
            start.focus();
            await settle();
            const before = detailTitle();
            let moved = false;
            for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
                key(k, document.activeElement!);
                await settle();
                if (document.activeElement !== start) {
                    moved = true;
                    break;
                }
            }
            expect(moved).toBe(true);
            expect(document.activeElement?.classList).toContain('node');
            expect(detailTitle()).not.toBe(before);
            expect(closed).not.toHaveBeenCalled();
        });
    });

    describe("a map node's press slides the list in (doc 41 §7.2)", () => {
        const places = () => pane().querySelector<HTMLElement>('.places')!;
        const enterFrom = () => places().getAttribute('data-enter-from');

        async function press(selector: string): Promise<void> {
            const button = pane().querySelector<HTMLButtonElement>(selector);
            if (!button) throw new Error(`nothing at ${selector}`);
            button.click();
            await settle();
        }

        const toMap = () => press('[data-set-out-view="map"]');
        const pressNode = (id: string) => press(`app-gate-map button.node[data-node="${id}"]`);

        /** jsdom runs no CSS animation, so its end is said by hand. */
        async function endAnimation(on: HTMLElement): Promise<void> {
            on.dispatchEvent(new Event('animationend', { bubbles: true }));
            await settle();
        }

        it('every node: a west one brings the list from the right, any other from the left', async () => {
            await openFree();
            const seen = new Set<string>();
            for (const node of WORLD_MAP_NODES) {
                await toMap();
                // Back on the map, the last press's marker is gone.
                expect(enterFrom()).toBeNull();
                await pressNode(node.id);
                expect(pane().querySelector('app-gate-map')).toBeNull();
                const side = node.x < WORLD_MAP.stageW / 2 ? 'right' : 'left';
                expect(enterFrom(), node.id).toBe(side);
                seen.add(side);
            }
            expect(seen).toEqual(new Set(['left', 'right']));
        });

        it("the marker goes when the column's own animation ends, not when a child's does", async () => {
            await openFree();
            await toMap();
            await pressNode('the-hometown-wilds');
            expect(enterFrom()).not.toBeNull();
            await endAnimation(row(/tiny woods/i));
            expect(enterFrom()).not.toBeNull();
            await endAnimation(places());
            expect(enterFrom()).toBeNull();
            // Focus went to the row at once and the slide's end leaves it there.
            expect(document.activeElement).toBe(row(/tiny woods/i));
        });

        it('opening the gate, the toggle, a tab and a strip button do not animate', async () => {
            await openFree();
            expect(enterFrom()).toBeNull();
            await toMap();
            await press('[data-set-out-view="list"]');
            expect(enterFrom()).toBeNull();
            regionButton('the-sealed-coast').click();
            await settle();
            expect(enterFrom()).toBeNull();
            await toMap();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(pane().querySelector('app-gate-map')).toBeNull();
            expect(enterFrom()).toBeNull();
        });

        it('a tab pressed during the slide ends it', async () => {
            await openFree();
            await toMap();
            await pressNode('the-hometown-wilds');
            expect(enterFrom()).not.toBeNull();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(enterFrom()).toBeNull();
        });

        it('a phone: a row tapped during the slide opens its page, and the way back does not slide', async () => {
            const { ref } = await openFree();
            ref.componentInstance!['layout'].set('narrow');
            await settle();
            await toMap();
            await pressNode('the-hometown-wilds');
            expect(enterFrom()).not.toBeNull();
            row(/tiny woods/i).click();
            await settle();
            expect(pane().querySelector('.gate')!.getAttribute('data-page')).toBe('detail');
            await press('.page-back');
            expect(pane().querySelector('.gate')!.getAttribute('data-page')).toBe('list');
            expect(enterFrom()).toBeNull();
        });
    });

    describe('keyboard: selecting is not choosing', () => {
        it('the cursor moves the detail; nothing is chosen until the row is activated', async () => {
            const { closed } = await openFree();
            const tiny = row(/tiny woods/i);
            tiny.focus();
            await settle();
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            key('ArrowDown', tiny);
            await settle();
            expect(detailTitle()).not.toBe(TINY_WOODS.displayName);
            key('ArrowUp', document.activeElement!);
            await settle();
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            expect(pane().querySelector('.banner app-region-icon')).not.toBeNull();
            expect(pageBack()).toBeNull();
            expect(closed).not.toHaveBeenCalled();
            const glance = pane().querySelector('[data-set-out-glance]')!;
            expect(glance.textContent).toContain(
                enInstant('dungeon_select.info.value.recommended', { level: dungeonLevel(TINY_WOODS.index) }),
            );
            const detail = pane().querySelector('.detail-shell .detail')!;
            const labelId = detail.getAttribute('aria-labelledby')!;
            expect(document.getElementById(labelId)!.textContent!.trim()).toBe(enText('set_out.detail.label'));
        });

        it('Home and End jump the list; the rail is reached with Left', async () => {
            await openFree();
            const first = allRows()[0];
            first.focus();
            key('End', first);
            await settle();
            const rows = allRows();
            expect(document.activeElement).toBe(rows[rows.length - 1]);
            key('Home', document.activeElement!);
            await settle();
            expect(document.activeElement).toBe(allRows()[0]);
        });

        it('the cursor is the selection: Enter on a row marks nothing, Enter! enters the place the cursor is on', async () => {
            const { closed } = await openFree();
            // Free Exploration opens on the Hometown Wilds; Tiny Woods is its first row.
            row(/tiny woods/i).focus();
            await settle();
            const tiny = row(/tiny woods/i);
            expect(document.activeElement).toBe(tiny);
            // Enter on the row (a button's Enter is a click): nothing is
            // entered, nothing is marked, focus stays (owner 2026-11-03).
            tiny.click();
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(chosen()).toHaveLength(0);
            expect(document.activeElement).toBe(row(/tiny woods/i));
            expect(closeX()).not.toBeNull();
            expect(footerButtons().some(b => b.textContent?.trim() === 'Back')).toBe(false);

            // The cursor moves on: the detail, and Enter!, go with it.
            key('ArrowDown', document.activeElement!);
            await settle();
            const next = document.activeElement as HTMLButtonElement;
            expect(next).not.toBe(row(/tiny woods/i));
            expect(chosen()).toHaveLength(0);
            expect(enterButton().getAttribute('aria-label')).not.toBe(
                enInstant('set_out.footer.enter_aria', { place: TINY_WOODS.displayName }),
            );
            // Back on Tiny Woods, Enter! names it on its face and enters it.
            key('ArrowUp', next);
            await settle();
            expect(enterButton().querySelector('[data-set-out-enter-place]')!.textContent!.trim()).toBe(
                TINY_WOODS.displayName,
            );
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('Escape closes the gate at once, after a row was pressed too; the X is always there', async () => {
            const { closed } = await openFree();
            expect(closeX()).not.toBeNull();
            const tiny = row(/tiny woods/i);
            tiny.focus();
            tiny.click();
            await settle();
            expect(closeX()).not.toBeNull();
            key('Escape');
            await settle();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('the X closes the gate after a row was pressed', async () => {
            const { closed } = await openFree();
            row(/tiny woods/i).click();
            await settle();
            closeX()!.click();
            await settle();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('the floors stay unknown until the first clear', async () => {
            cleared = false;
            await openFree();
            // Free Exploration opens on the Hometown Wilds; Tiny Woods is its first row.
            row(/tiny woods/i).focus();
            await settle();
            expect(pane().querySelector('[data-set-out-glance]')!.textContent).toContain(
                enText('dungeon_select.info.value.floors_hidden'),
            );
        });
    });

    describe('a story run left for later (R74)', () => {
        /** The night after the heist: Act 2 under way, the chase still due. */
        function heistNight(): void {
            unplayed = new Set([CAMPAIGN_ROUTE[1].completionBeat]);
            waitingRuns = [{ runId: RASCAL_CHASE_ID, campaignId: CAMPAIGN_ROUTE[1].campaignId }];
        }
        const storyRunRow = () => pane().querySelector<HTMLButtonElement>('.place-list button.place[data-kind="story-run"]');

        it('opens on Story with the Back Lanes under Act 2; choosing it and Enter start the story run', async () => {
            heistNight();
            const { closed } = await open();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.story.name'));
            const run = storyRunRow()!;
            expect(run.textContent).toContain('The Back Lanes');
            expect(run.textContent).toContain("Team Rascal's trail is still warm.");
            expect(run.querySelector('[data-set-out-badge="story"]')?.textContent).toContain(enText('set_out.row.beacon'));
            expect(run.getAttribute('aria-disabled')).toBeNull();
            // Listed straight under Act 2's header.
            const items = [...pane().querySelectorAll<HTMLButtonElement>('.place-list button:is(.place, .group)')];
            const act2 = items.findIndex(b => b.getAttribute('data-kind') === 'act' && b.textContent?.includes(enInstant('set_out.story.act', { n: 2, name: enText(CAMPAIGN_ROUTE[1].nameKey) })));
            expect(items[act2 + 1]).toBe(run);

            run.click();
            await settle();
            expect(detailTitle()).toBe('The Back Lanes');
            expect(closed).not.toHaveBeenCalled();
            expect(enterButton().getAttribute('aria-label')).toBe(enInstant('set_out.footer.enter_aria', { place: 'The Back Lanes' }));
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith({ kind: 'story-run', runId: RASCAL_CHASE_ID });
        });

        it('in a party it is open too: its own waiting line, not inert, and Enter starts it for the party (#6488)', async () => {
            heistNight();
            peers = [{ peerId: 'p1', species: 'Eevee', level: 20, name: 'Ann' }];
            const { closed } = await open();
            tab('set_out.tab.story.name').click();
            await settle();
            const run = storyRunRow()!;
            expect(run.textContent).toContain("Team Rascal's trail is still warm.");
            expect(run.getAttribute('aria-disabled')).toBeNull();
            run.click();
            await settle();
            expect(enterButton().getAttribute('aria-disabled')).not.toBe('true');
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith({ kind: 'story-run', runId: RASCAL_CHASE_ID });
        });

        it('nothing due: no story-run row', async () => {
            unplayed = new Set([CAMPAIGN_ROUTE[1].completionBeat]);
            await open();
            tab('set_out.tab.story.name').click();
            await settle();
            expect(storyRunRow()).toBeNull();
        });
    });

    describe('the gold "next for the story" marker (owner 2026-12-09)', () => {
        const markers = () => [...pane().querySelectorAll<HTMLElement>('[data-set-out-story-next]')];
        const markerOn = (el: Element | null) => el?.querySelector<HTMLElement>('[data-set-out-story-next]') ?? null;
        const spoken = (reasonKey: string, params?: Record<string, string>) =>
            enInstant('set_out.row.story_next', { reason: enInstant(reasonKey, params) });

        /** Act 1 under way, its next scene on Tiny Woods' deepest floor, as the Team Log says. */
        function nextIsTinyWoods(): void {
            journalRows = [
                {
                    id: 'act1',
                    nameKey: CAMPAIGN_ROUTE[0].nameKey,
                    status: 'in-progress',
                    done: 0,
                    total: 7,
                    next: { key: 'story.square.log.story.next.boss', dungeonId: TINY_WOODS.id },
                },
            ];
        }

        it('keyboard: one marker, on the place the story needs, its reason in words when the cursor lands there', async () => {
            nextIsTinyWoods();
            await openFree();
            expect(markers()).toHaveLength(1);
            row(/tiny woods/i).focus();
            await settle();
            const focused = document.activeElement as HTMLElement;
            expect(focused).toBe(row(/tiny woods/i));
            const badge = markerOn(focused)!;
            expect(badge).not.toBeNull();
            expect(badge.classList).toContain('next');
            // Seen: a flag and a word, never the gold alone (1.4.1).
            const seen = badge.querySelector('[aria-hidden="true"]')!.textContent!;
            expect(seen).toContain('⚑');
            expect(seen).toContain(enText('set_out.row.story_next_short'));
            // Heard: the Team Log's own line, inside the focused row's name.
            const heard = spoken('story.square.log.story.next.boss', { dungeon: TINY_WOODS.displayName });
            expect(badge.querySelector('.sr-only')!.textContent!.trim()).toBe(heard);
            expect(focused.textContent).toContain(heard);

            // The cursor moves on; the marker stays where the story is.
            key('ArrowDown', focused);
            await settle();
            expect(document.activeElement).not.toBe(row(/tiny woods/i));
            expect(markers()).toHaveLength(1);
            expect(row(/tiny woods/i).contains(markers()[0])).toBe(true);
        });

        it('controller: the d-pad lands on the marked row; picking another region hands the marker to its region button', async () => {
            nextIsTinyWoods();
            await openFree();
            row(/tiny woods/i).focus();
            await settle();
            pad('pmdDialogDown', 'down');
            pad('pmdDialogDown', 'up');
            await settle();
            expect(document.activeElement).not.toBe(row(/tiny woods/i));
            pad('pmdDialogUp', 'down');
            pad('pmdDialogUp', 'up');
            await settle();
            expect(document.activeElement).toBe(row(/tiny woods/i));
            expect(markerOn(document.activeElement)).not.toBeNull();

            // Another region picked: Tiny Woods is off the list, so the
            // Hometown Wilds' strip button carries the one marker, in words.
            regionButton('the-sealed-coast').click();
            await settle();
            expect(rowButtons().some(b => /tiny woods/i.test(b.textContent ?? ''))).toBe(false);
            expect(markers()).toHaveLength(1);
            const home = regionButton('the-hometown-wilds');
            expect(markerOn(home)).not.toBeNull();
            expect(home.getAttribute('aria-label')).toContain(
                spoken('story.square.log.story.next.boss', { dungeon: TINY_WOODS.displayName }),
            );
        });

        it('the Story tab marks the same place, under its act', async () => {
            nextIsTinyWoods();
            // Act 1 not yet done, so its fold is the open one.
            unplayed = new Set([CAMPAIGN_ROUTE[0].completionBeat]);
            await open();
            tab('set_out.tab.story.name').click();
            await settle();
            expect(markers()).toHaveLength(1);
            expect(row(/tiny woods/i).contains(markers()[0])).toBe(true);
        });

        it('a story run left for later carries it when the act waits on that run (R74)', async () => {
            unplayed = new Set([CAMPAIGN_ROUTE[1].completionBeat]);
            waitingRuns = [{ runId: RASCAL_CHASE_ID, campaignId: CAMPAIGN_ROUTE[1].campaignId }];
            journalRows = [
                {
                    id: CAMPAIGN_ROUTE[1].campaignId,
                    nameKey: CAMPAIGN_ROUTE[1].nameKey,
                    status: 'in-progress',
                    done: 3,
                    total: 9,
                    next: { key: 'story.square.log.story.next.square' },
                },
            ];
            await open();
            const run = pane().querySelector<HTMLButtonElement>('.place-list button.place[data-kind="story-run"]')!;
            expect(markers()).toHaveLength(1);
            expect(markerOn(run)!.querySelector('.sr-only')!.textContent!.trim()).toBe(
                spoken(STORY_RUNS[RASCAL_CHASE_ID].waitingKey),
            );
        });

        it('nothing the story needs is in the gate: no marker anywhere', async () => {
            journalRows = [
                {
                    id: 'act1',
                    nameKey: CAMPAIGN_ROUTE[0].nameKey,
                    status: 'in-progress',
                    done: 0,
                    total: 7,
                    next: { key: 'story.square.log.story.next.square' },
                },
            ];
            await openFree();
            expect(markers()).toHaveLength(0);
            tab('set_out.tab.story.name').click();
            await settle();
            expect(markers()).toHaveLength(0);
        });
    });

    describe("the Story tab's story picker (#6365 item 4)", () => {
        /**
         * A second story line, registered for these tests only. The story
         * registries are module singletons shared across spec files (app
         * CLAUDE.md), so each test puts back exactly the built-in ones. Its
         * names are borrowed from real keys: the en pack's stand-in throws on
         * a missing one.
         */
        const SIDE = { id: 'fixture-side', nameKey: 'story.campaign.square.name', order: 5 };
        const SIDE_ACTS = [
            { id: 'fixture-side-act1', nameKey: 'story.campaign.act4.name' },
            { id: 'fixture-side-act2', nameKey: 'story.campaign.act4-epilogue.name' },
        ];
        function registerSideLine(): void {
            registerStoryLine(SIDE);
            SIDE_ACTS.forEach((entry, i) => {
                registerStoryCampaign(
                    defineCampaign({
                        id: entry.id,
                        order: 200 + i,
                        nameKey: entry.nameKey,
                        line: { id: SIDE.id, act: i + 1 },
                        movements: [
                            {
                                id: `${entry.id}.m1`,
                                title: 'Fixture',
                                opens: { kind: 'beat', beat: 'act1.complete' },
                                done: { kind: 'beat', beat: `${entry.id}.done` },
                                requiredDungeons: [TINY_WOODS.id],
                                optionalDungeons: [],
                                beats: [`${entry.id}.beat`],
                            },
                        ],
                        beats: [{ id: `${entry.id}.beat`, home: { kind: 'hub' } }],
                        ...(i === 1 ? { gate: { kind: 'beat' as const, beat: `${SIDE_ACTS[0].id}.complete` } } : {}),
                    }),
                );
            });
            // The main story is done; the side story's Act 1 is under way.
            for (const entry of SIDE_ACTS) unplayed.add(`${entry.id}.complete`);
        }
        /** The Team Log: the side story's next scene is in Tiny Woods. */
        function nextInSideStory(): void {
            journalRows = [
                {
                    id: SIDE_ACTS[0].id,
                    nameKey: SIDE_ACTS[0].nameKey,
                    status: 'in-progress',
                    done: 0,
                    total: 1,
                    next: { key: 'story.square.log.story.next.boss', dungeonId: TINY_WOODS.id },
                },
            ];
        }
        let restoreLayout: (() => void) | null = null;
        afterEach(() => {
            restoreLayout?.();
            restoreLayout = null;
            clearStoryLines();
            clearStoryCampaigns();
            installBuiltInStoryCampaigns();
        });

        const picker = () => pane().querySelector<HTMLElement>('[data-set-out-story-lines]');
        const lineButtons = () => [...pane().querySelectorAll<HTMLButtonElement>('[data-set-out-story-line]')];
        const lineButton = (id: string) => pane().querySelector<HTMLButtonElement>(`[data-set-out-story-line="${id}"]`)!;
        const pickedLine = () => pane().querySelector('[data-set-out-story-line][aria-pressed="true"]')?.getAttribute('data-set-out-story-line') ?? null;
        const heading = () => pane().querySelector<HTMLElement>('[data-set-out-story-line-head]');
        const actHeaders = () => groupButtons().filter(b => b.getAttribute('data-kind') === 'act').map(b => b.querySelector('.group-name')!.textContent!.trim());
        const markers = () => [...pane().querySelectorAll<HTMLElement>('[data-set-out-story-next]')];
        const actName = (n: number, nameKey: string) => enInstant('set_out.story.act', { n, name: enText(nameKey) });

        async function openStory(): Promise<Opened> {
            const opened = await open();
            tab('set_out.tab.story.name').click();
            await settle();
            return opened;
        }

        it('one story: a heading with its name and act, not a control; no picker', async () => {
            unplayed = new Set([CAMPAIGN_ROUTE[1].completionBeat]);
            await openStory();
            const head = heading()!;
            expect(head.tagName).toBe('H3');
            expect(head.textContent).toContain(enText('story.line.main.name'));
            // Read as two phrases, never run together ("Main StoryAct 2 of 4").
            expect(head.textContent!.replace(/\s+/g, ' ').trim()).toBe(
                `${enText('story.line.main.name')} ${enInstant('set_out.story.line_act', { n: 2, total: CAMPAIGN_ROUTE.length })}`,
            );
            expect(head.querySelector('button, [tabindex], [role]')).toBeNull();
            expect(picker()).toBeNull();
            expect(lineButtons()).toHaveLength(0);
            // The acts fold beneath, as before: Act 2 under way and open.
            expect(actHeaders().slice(0, 2)).toEqual(CAMPAIGN_ROUTE.slice(0, 2).map(act => actName(act.act, act.nameKey)));
            expect(groupButtons().find(b => b.getAttribute('aria-expanded') === 'true')!.textContent).toContain(actName(2, CAMPAIGN_ROUTE[1].nameKey));
        });

        it('two stories: a toolbar picker, the first pressed; a press lists that story alone and the rail names its act', async () => {
            registerSideLine();
            await openStory();
            expect(heading()).toBeNull();
            const strip = picker()!;
            expect(strip.getAttribute('role')).toBe('toolbar');
            expect(strip.getAttribute('aria-label')).toBe(enText('set_out.story.lines_label'));
            expect(lineButtons().map(b => b.getAttribute('data-set-out-story-line'))).toEqual(['main', SIDE.id]);
            expect(lineButtons().every(b => b.hasAttribute('libgamebtn'))).toBe(true);
            expect(lineButtons().filter(b => b.tabIndex === 0)).toHaveLength(1);
            // Nothing waits in either: the first story, done.
            expect(pickedLine()).toBe('main');
            expect(pane().querySelector('[data-set-out-story-line-progress]')!.textContent).toContain(
                enInstant('set_out.story.line_done', { total: CAMPAIGN_ROUTE.length }),
            );
            expect(lineButton('main').getAttribute('aria-label')).toBe(
                `${enText('story.line.main.name')}, ${enInstant('set_out.story.line_done', { total: CAMPAIGN_ROUTE.length })}`,
            );
            expect(actHeaders()).toEqual(CAMPAIGN_ROUTE.map(act => actName(act.act, act.nameKey)));
            expect(selectedTab().textContent).toContain(enText('set_out.tab.story.detail_done'));

            const side = lineButton(SIDE.id);
            side.focus();
            side.click();
            await settle();
            expect(pickedLine()).toBe(SIDE.id);
            expect(document.activeElement).toBe(lineButton(SIDE.id));
            expect(actHeaders()).toEqual(SIDE_ACTS.map((act, i) => actName(i + 1, act.nameKey)));
            expect(pane().querySelector('[data-set-out-story-line-progress]')!.textContent).toContain(
                enInstant('set_out.story.line_act', { n: 1, total: 2 }),
            );
            expect(selectedTab().textContent).toContain(actName(1, SIDE_ACTS[0].nameKey));
            // Its Act 1 is open, Tiny Woods under it; its Act 2 is shut and says why.
            expect(row(/tiny woods/i)).toBeTruthy();
            expect(groupButtons().find(b => b.classList.contains('locked'))!.textContent).toContain(actName(2, SIDE_ACTS[1].nameKey));
        });

        it('opens on the story with a scene waiting, and the gate opens on Story for it', async () => {
            registerSideLine();
            // A story run of the side story's act, left for later (R74): a scene waiting in that story only.
            waitingRuns = [{ runId: RASCAL_CHASE_ID, campaignId: SIDE_ACTS[0].id }];
            await open();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.story.name'));
            expect(pickedLine()).toBe(SIDE.id);
        });

        it('keyboard: Left/Right walk the picker, a press picks, Down reaches the list', async () => {
            registerSideLine();
            restoreLayout = makeElementsVisible();
            await openStory();
            const main = lineButton('main');
            main.focus();
            key('ArrowRight', main);
            await settle();
            expect(document.activeElement).toBe(lineButton(SIDE.id));
            expect(pickedLine()).toBe('main');
            (document.activeElement as HTMLButtonElement).click();
            await settle();
            expect(pickedLine()).toBe(SIDE.id);
            key('ArrowLeft', document.activeElement!);
            await settle();
            expect(document.activeElement).toBe(main);
            key('ArrowDown', main);
            await settle();
            expect(document.activeElement).toBe(chip('requests'));
            key('ArrowDown', document.activeElement!);
            await settle();
            expect(groupButtons()).toContain(document.activeElement);
        });

        it('pad: the d-pad walks the picker, A picks, the list follows', async () => {
            registerSideLine();
            TestBed.inject(InputDeviceService).use('gamepad');
            restoreLayout = makeElementsVisible();
            await openStory();
            lineButton('main').focus();
            await settle();
            pad('pmdDialogRight', 'down');
            pad('pmdDialogRight', 'up');
            await settle();
            expect(document.activeElement).toBe(lineButton(SIDE.id));
            now += GRACE + 10;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(pickedLine()).toBe(SIDE.id);
            expect(document.activeElement).toBe(lineButton(SIDE.id));
            expect(actHeaders()[0]).toBe(actName(1, SIDE_ACTS[0].nameKey));
            for (const _ of [0, 1]) {
                pad('pmdDialogDown', 'down');
                pad('pmdDialogDown', 'up');
                await settle();
            }
            expect(groupButtons()).toContain(document.activeElement);
        });

        it("the marker follows the story: on the other story's button while it is not picked, then on its row", async () => {
            registerSideLine();
            nextInSideStory();
            await openStory();
            expect(pickedLine()).toBe('main');
            expect(markers()).toHaveLength(1);
            const side = lineButton(SIDE.id);
            expect(side.contains(markers()[0])).toBe(true);
            const reason = enInstant('set_out.row.story_next', {
                reason: enInstant('story.square.log.story.next.boss', { dungeon: TINY_WOODS.displayName }),
            });
            expect(side.getAttribute('aria-label')).toContain(reason);

            side.click();
            await settle();
            expect(markers()).toHaveLength(1);
            expect(row(/tiny woods/i).contains(markers()[0])).toBe(true);
            expect(lineButton(SIDE.id).querySelector('[data-set-out-story-next]')).toBeNull();
            expect(lineButton(SIDE.id).getAttribute('aria-label')).not.toContain(reason);

            // Back on the main story: Tiny Woods there is not the side story's next step.
            lineButton('main').click();
            await settle();
            expect(markers()).toHaveLength(1);
            expect(lineButton(SIDE.id).contains(markers()[0])).toBe(true);
        });
    });

    describe('pointer and touch: two presses', () => {
        it('a click chooses; Enter, named for the place, is the second press', async () => {
            const { closed } = await openFree();
            row(/tiny woods/i).click();
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(enterButton().getAttribute('aria-label')).toBe(
                enInstant('set_out.footer.enter_aria', { place: TINY_WOODS.displayName }),
            );
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('a double-click on a place enters nothing and marks nothing: Enter! is the only way in', async () => {
            const { closed } = await openFree();
            row(/tiny woods/i).click();
            row(/tiny woods/i).click();
            row(/tiny woods/i).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
            await settle();
            // Still in the gate, the detail still up to read, no stripe.
            expect(closed).not.toHaveBeenCalled();
            expect(chosen()).toHaveLength(0);
            expect(pageBack()).toBeNull();
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('under the recommended level: Enter asks first, opening on the safe answer', async () => {
            partyLevel = 1;
            expect(dungeonLevel(TINY_WOODS.index) > 1).toBe(true);
            const { closed } = await openFree();
            row(/tiny woods/i).click();
            await settle();
            const warning = pane().querySelector('.under-level')!;
            expect(warning.textContent).toContain(enText('dungeon_select.info.under_level').split('{{')[0].trim());
            expect(enterButton().getAttribute('aria-describedby')).toBe(warning.id);
            // Focus is never moved: the question is asked on Enter.
            expect(document.activeElement).not.toBe(enterButton());

            const confirm = vi.spyOn(service, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
            enterButton().click();
            await settle();
            expect(confirm.mock.calls[0][0]).toMatchObject({ defaultTo: 'cancel' });
            expect(closed).not.toHaveBeenCalled();
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        /**
         * Owner 2026-12-06 (split from #5850): the wallet goes in with the
         * party, a collapse takes it, and the dungeon's shops take it too.
         */
        describe('the carried-Poké warning', () => {
            function warning(): HTMLElement | null {
                return document.querySelector('app-carried-money-dialog');
            }
            function warningButton(name: string): HTMLButtonElement {
                const found = Array.from(warning()!.querySelectorAll('button')).find(b =>
                    b.textContent?.includes(enText(name)),
                );
                if (!found) throw new Error(`no ${name}`);
                return found;
            }
            async function chooseAndEnter(): Promise<ReturnType<typeof vi.fn>> {
                const { closed } = await openFree();
                row(/tiny woods/i).click();
                await settle();
                enterButton().click();
                await settle();
                return closed;
            }

            it('at the threshold it never asks', async () => {
                wallet = BALANCE.dungeonMoneyWarnThreshold;
                const closed = await chooseAndEnter();
                expect(warning()).toBeNull();
                expect(closed).toHaveBeenCalledWith(TINY_WOODS);
            });

            it('above it, Enter asks first: what is at stake, the shops, a snooze box, focus on Not yet', async () => {
                wallet = 3000;
                const closed = await chooseAndEnter();
                expect(closed).not.toHaveBeenCalled();
                const dialog = warning()!;
                expect(dialog).not.toBeNull();
                expect(dialog.textContent).toContain(enInstant('set_out.carried_money.body', { money: 3000 }));
                expect(dialog.textContent).toContain(enText('set_out.carried_money.shops'));
                const box = dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!;
                expect(box.closest('label')?.textContent).toContain(enText('set_out.carried_money.snooze'));
                expect(box.checked).toBe(false);
                // The CDK focuses cdkFocusInitial once the pane is ready, which jsdom does not reach.
                expect(dialog.querySelectorAll('[cdkFocusInitial]')).toHaveLength(1);
                expect(warningButton('set_out.carried_money.back').hasAttribute('cdkFocusInitial')).toBe(true);

                warningButton('set_out.carried_money.back').click();
                await settle();
                expect(warning()).toBeNull();
                expect(closed).not.toHaveBeenCalled();
                expect(localStorage.getItem('pmd:gate-money-warn-snoozed-until')).toBeNull();

                enterButton().click();
                await settle();
                warningButton('set_out.carried_money.go').click();
                await settle();
                expect(closed).toHaveBeenCalledWith(TINY_WOODS);
            });

            // Doc 05 §4 table, S34 (owner 2026-12-23): the purse goes to the
            // bank and the held Poké goes in.
            it('S34 names the wallet a rescued run hands back, not the purse that will be banked', async () => {
                wallet = 5000;
                heldWallet = 3000;
                await chooseAndEnter();
                expect(warning()!.textContent).toContain(enInstant('set_out.carried_money.body', { money: 3000 }));
                service.closeAll();

                // The saved run is named as one, with its floor (owner 2026-12-27).
                parkedRun.mockResolvedValue({ floorNumber: 7 });
                for (wallet of [5000, 0]) {
                    const closed = await chooseAndEnter();
                    const said = warning()!.textContent!;
                    expect(said).toContain(enText('set_out.carried_money.saved.title'));
                    expect(said).toContain(enInstant('set_out.carried_money.saved.body', { place: 'Tiny Woods', floor: 7, money: 3000 }));
                    expect(said.includes(enInstant('set_out.carried_money.saved.purse', { purse: 5000 }))).toBe(wallet > 0);
                    expect(said).not.toContain(enInstant('set_out.carried_money.body', { money: 3000 }));
                    warningButton('set_out.carried_money.saved.go').click();
                    await settle();
                    expect(closed).toHaveBeenCalledWith(TINY_WOODS);
                    service.closeAll();
                }

                heldWallet = BALANCE.dungeonMoneyWarnThreshold;
                const closed = await chooseAndEnter();
                expect(warning()).toBeNull();
                expect(closed).toHaveBeenCalledWith(TINY_WOODS);
            });

            it('"Don\'t show again for 24 hours" keeps it away on this device for that long', async () => {
                wallet = 3000;
                const first = await chooseAndEnter();
                const box = warning()!.querySelector<HTMLInputElement>('input[type=checkbox]')!;
                box.click();
                await settle();
                expect(box.checked).toBe(true);
                warningButton('set_out.carried_money.go').click();
                await settle();
                expect(first).toHaveBeenCalledWith(TINY_WOODS);
                expect(Number(localStorage.getItem('pmd:gate-money-warn-snoozed-until'))).toBe(
                    now + BALANCE.dungeonMoneyWarnSnoozeMs,
                );

                service.closeAll();
                await settle();
                now += BALANCE.dungeonMoneyWarnSnoozeMs - 1;
                const snoozed = await chooseAndEnter();
                expect(warning()).toBeNull();
                expect(snoozed).toHaveBeenCalledWith(TINY_WOODS);

                service.closeAll();
                await settle();
                now += 1;
                const due = await chooseAndEnter();
                expect(warning()).not.toBeNull();
                expect(due).not.toHaveBeenCalled();
            });
        });

        it('Enter with nothing enterable selected says so and does nothing', async () => {
            const { closed } = await openFree();
            // A shut region lists nothing to enter.
            regionButton('the-sealed-coast').click();
            await settle();
            expect(enterButton().getAttribute('aria-disabled')).toBe('true');
            expect(enterButton().getAttribute('aria-label')).toBe(enText('set_out.footer.enter_none'));
            enterButton().click();
            expect(closed).not.toHaveBeenCalled();
        });
    });

    describe('pad', () => {
        it('A on a row enters and marks nothing, focus stays on it; Enter!, reached by the walk, sets out', async () => {
            const { closed } = await openFree();
            row(/tiny woods/i).focus();
            await settle();
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(document.activeElement).toBe(row(/tiny woods/i));
            now += GRACE + 10;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(chosen()).toHaveLength(0);

            enterButton().focus();
            pad(CONFIRM, 'down');
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('a d-pad walk: A on one row, the cursor on to another, Start enters the cursor’s place; Enter! says (Start)', async () => {
            TestBed.inject(InputDeviceService).use('gamepad');
            const { closed } = await openFree();
            row(/tiny woods/i).focus();
            await settle();
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(chosen()).toHaveLength(0);
            expect(enterButton().textContent).toContain(enInstant('set_out.footer.pad_hint', { button: 'Start' }));

            // Down to a shut place: nothing enterable, so Start does nothing.
            pad('pmdDialogDown', 'down');
            pad('pmdDialogDown', 'up');
            await settle();
            expect(document.activeElement).not.toBe(row(/tiny woods/i));
            expect(document.activeElement?.classList).toContain('locked');
            pad('pmdSetOutEnter', 'down');
            await settle();
            expect(closed).not.toHaveBeenCalled();

            // Back up: Start presses Enter! for the place under the cursor.
            pad('pmdDialogUp', 'down');
            pad('pmdDialogUp', 'up');
            await settle();
            expect(document.activeElement).toBe(row(/tiny woods/i));
            pad('pmdSetOutEnter', 'down');
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('Start does nothing while a prompt over the gate drives the pad', async () => {
            partyLevel = 1;
            const { closed } = await openFree();
            row(/tiny woods/i).focus();
            await settle();
            let answer!: (go: boolean) => void;
            const confirm = vi.spyOn(service, 'confirm').mockImplementation(
                () => new Promise<boolean>(resolve => (answer = resolve)),
            );
            pad('pmdSetOutEnter', 'down');
            await settle();
            expect(confirm).toHaveBeenCalledTimes(1);
            const drives = vi.spyOn(service, 'drivesInput').mockReturnValue(false);
            pad('pmdSetOutEnter', 'down');
            await settle();
            expect(confirm).toHaveBeenCalledTimes(1);
            drives.mockRestore();
            answer(false);
            await settle();
            expect(closed).not.toHaveBeenCalled();
        });

        it('B closes the gate at once, after an A on a row too', async () => {
            const { closed } = await openFree();
            row(/tiny woods/i).focus();
            row(/tiny woods/i).click();
            await settle();
            pad(CANCEL, 'down');
            await settle();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('X is Play Together, and the shoulders cycle the rail', async () => {
            const { ref } = await openFree();
            const opened = vi.spyOn(service, 'open').mockImplementation(() => ({}) as never);
            pad('pmdSetOutPlayTogether', 'down');
            // The party dialog is a lazy chunk: wait on its load, not a poll's
            // clock (a full run took longer than vi.waitFor's second, 2026-11-24).
            await ref.componentInstance!['playTogetherOpened'];
            expect(opened).toHaveBeenCalledTimes(1);
            expect((opened.mock.calls[0][0] as { name: string }).name).toContain('PartyDialogComponent');

            pad('pmdTabStripNext', 'down');
            await settle();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.events.name'));
        });

        it('the right stick scrolls the detail a line a step, the cursor staying on its row (Discord dec7)', async () => {
            await openFree();
            row(/tiny woods/i).click();
            await settle();
            const title = detailTitle();
            const scroller = pane().querySelector<HTMLElement>('.detail-shell [aria-labelledby="set-out-detail-label"]')!;
            // jsdom has no layout: a detail twice as tall as its box.
            let top = 0;
            Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });
            Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 800 });
            Object.defineProperty(scroller, 'scrollTop', {
                configurable: true,
                get: () => top,
                set: (v: number) => (top = v),
            });
            pad('pmdSetOutDetailDown', 'down');
            expect(top).toBe(Math.round(400 * BALANCE.dialogScrollLineFraction));
            pad('pmdSetOutDetailDown', 'down');
            pad('pmdSetOutDetailUp', 'down');
            expect(top).toBe(Math.round(400 * BALANCE.dialogScrollLineFraction));
            await settle();
            expect(detailTitle()).toBe(title);
        });
    });

    describe('a short screen (a phone held sideways, owner 2027-01-01)', () => {
        beforeEach(() => {
            const media = new FakeMediaMatcher({ [UI_SHORT_SCREEN_QUERY]: true, [UI_DIALOG_FILL_QUERY]: true });
            vi.spyOn(TestBed.inject(MediaMatcher), 'matchMedia').mockImplementation(query => media.matchMedia(query));
        });

        it('is one column: nothing in the gate scrolls by itself, and the footer is not fixed', async () => {
            await openFree();
            const frame = pane().querySelector('app-pmd-dialog-frame')!;
            expect(frame.classList).toContain('fill-low');
            expect(frame.classList).not.toContain('pin-foot');
            expect([...pane().querySelectorAll('[data-pmd-scroll-region]')].map(el => el.className)).toEqual(['frame-column']);
            // The pager stays with its list, a scroll away from the footer.
            expect(pane().querySelector('.frame-foot app-pmd-cursor-rail')).toBeNull();
        });

        it('the right stick scrolls that column', async () => {
            await openFree();
            const column = pane().querySelector<HTMLElement>('.frame-column')!;
            Object.defineProperty(column, 'clientHeight', { configurable: true, value: 300 });
            Object.defineProperty(column, 'scrollHeight', { configurable: true, value: 900 });
            pad('pmdSetOutDetailDown', 'down');
            expect(column.scrollTop).toBe(Math.round(300 * BALANCE.dialogScrollLineFraction));
        });
    });

    it('List and Map are beside the title, not in its box, so they wrap under it and nothing cuts it', async () => {
        await open();
        const head = pane().querySelector('.gate-head')!;
        expect([...head.children].map(el => el.className)).toEqual(['gate-title', 'views']);
        expect(head.querySelector('.gate-title h2')!.textContent).toBe(enText('set_out.title'));
    });

    describe('less at once: rows, rail, header and footer (#6365 item 2)', () => {
        /** Act 1 under way, its next scene in Tiny Woods (the Team Log's line). */
        function nextIsTinyWoods(): void {
            journalRows = [
                {
                    id: 'act1',
                    nameKey: CAMPAIGN_ROUTE[0].nameKey,
                    status: 'in-progress',
                    done: 0,
                    total: 7,
                    next: { key: 'story.square.log.story.next.boss', dungeonId: TINY_WOODS.id },
                },
            ];
        }
        const badgeKeys = (el: Element) =>
            [...el.querySelectorAll('[data-set-out-badge]')].map(b => b.getAttribute('data-set-out-badge'));
        const railLine = (name: string) => tab(name).querySelector('.detail')?.textContent?.trim() ?? null;
        const REQUEST = { id: 'board-1', type: 'rescue', client: 'Pidgey', target: 'Caterpie', dungeonId: TINY_WOODS.id, targetFloor: 2, difficulty: 1 };
        /** Tiny Woods with everything at once: the marker, a request taken, cleared. */
        function busyTinyWoods(): void {
            nextIsTinyWoods();
            missions = [{ id: 'm1', status: 'accepted', missionJson: REQUEST }];
            cleared = true;
        }

        it('a row draws two badges, Next first; the one left over stays in its name, in words', async () => {
            busyTinyWoods();
            await openFree();
            const tiny = row(/tiny woods/i);
            expect(badgeKeys(tiny)).toEqual(['next', 'requests']);
            expect(tiny.querySelector('[data-set-out-badge="requests"] [aria-hidden="true"]')!.textContent).toBe('▤1');
            // ✓ Cleared is not drawn, but the row's name still says it.
            expect(tiny.querySelector('[data-set-out-badge="cleared"]')).toBeNull();
            expect(tiny.querySelector('[data-set-out-badges-more]')!.textContent).toBe(enText('set_out.row.cleared'));
            expect(tiny.textContent).toContain(enText('set_out.row.cleared'));
            // Every drawn badge is a glyph with its words; no badge is color alone.
            for (const badge of tiny.querySelectorAll('[data-set-out-badge]')) {
                expect(badge.querySelector('[aria-hidden="true"]')!.textContent!.trim()).not.toBe('');
                expect(badge.querySelector('.sr-only')!.textContent!.trim()).not.toBe('');
            }
            // No row anywhere carries more than two.
            for (const b of rowButtons()) expect(badgeKeys(b).length).toBeLessThanOrEqual(2);
        });

        it('without the marker: requests then cleared; no separate taken or board badge', async () => {
            missions = [{ id: 'm1', status: 'accepted', missionJson: REQUEST }];
            await openFree();
            const tiny = row(/tiny woods/i);
            expect(badgeKeys(tiny)).toEqual(['requests', 'cleared']);
            expect(tiny.querySelector('[data-set-out-badges-more]')).toBeNull();
            expect(tiny.querySelector('.badge.taken, .badge.board')).toBeNull();
        });

        it('a shut row draws no badge; its line is the lock reason alone', async () => {
            await openFree();
            const shut = rowButtons().find(b => b.classList.contains('locked'))!;
            expect(badgeKeys(shut)).toEqual([]);
            const line = shut.querySelector('.line')!.textContent!;
            expect(line.startsWith(`${enText('set_out.row.locked')}: `)).toBe(true);
            expect(line).not.toContain(' · ');
        });

        it('second line: the level range on Free Exploration; Required or Side trip, never the range, on Story', async () => {
            unplayed = new Set([CAMPAIGN_ROUTE[0].completionBeat]);
            await open();
            tab('set_out.tab.free.name').click();
            await settle();
            const levels = (line: string) => /Lv/.test(line);
            const freeLine = row(/tiny woods/i).querySelector('.line')!.textContent!;
            expect(levels(freeLine)).toBe(true);
            expect(freeLine).not.toContain(enText('set_out.row.required'));

            tab('set_out.tab.story.name').click();
            await settle();
            const storyLine = row(/tiny woods/i).querySelector('.line')!.textContent!;
            const [word, ...rest] = storyLine.split(' · ');
            expect([enText('set_out.row.required'), enText('set_out.row.optional')]).toContain(word);
            // At most the story's floors after the word; no level range.
            expect(rest.length).toBeLessThanOrEqual(1);
            if (rest.length) expect(rest[0]).toMatch(/^Story: /);
            expect(levels(storyLine)).toBe(false);
        });

        it("the story beacon is the director's storyDungeons, never a bare unplayed beat (player report 2026-12-19)", async () => {
            unplayed = new Set([CAMPAIGN_ROUTE[0].completionBeat]);
            litDungeons = new Set([TINY_WOODS.id]);
            await open();
            tab('set_out.tab.story.name').click();
            await settle();
            expect(badgeKeys(row(/tiny woods/i))).toContain('story');
        });

        it('a dungeon the director does not light carries no story beacon, whatever beats are unplayed', async () => {
            unplayed = new Set([CAMPAIGN_ROUTE[0].completionBeat, 'act1.bidoof']);
            await open();
            tab('set_out.tab.story.name').click();
            await settle();
            expect(badgeKeys(row(/tiny woods/i))).not.toContain('story');
        });

        it('rail lines only where they carry status: Story its act, Events its count, Free Exploration none', async () => {
            unplayed = new Set([CAMPAIGN_ROUTE[0].completionBeat]);
            await open();
            expect(railLine('set_out.tab.free.name')).toBeNull();
            expect(railLine('set_out.tab.story.name')).toBe(
                enInstant('set_out.story.act', { n: 1, name: enText(CAMPAIGN_ROUTE[0].nameKey) }),
            );
            expect(railLine('set_out.tab.events.name')).toMatch(/^\d+ on now$/);
            expect(pane().textContent).not.toContain('All open places');
        });

        it('keyboard: rail to list to the Requests section to Enter!, over the trimmed gate', async () => {
            busyTinyWoods();
            const { closed } = await openFree();
            // The header: title and List | Map, no requests count.
            expect(pane().querySelector('.gate-head')!.textContent).not.toMatch(/\d+\/\d+/);

            // The rail: Free Exploration selected, with no second line.
            selectedTab().focus();
            expect(railLine('set_out.tab.free.name')).toBeNull();

            // The list: the cursor moves the detail.
            row(/tiny woods/i).focus();
            await settle();
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            key('ArrowDown', document.activeElement!);
            await settle();
            expect(detailTitle()).not.toBe(TINY_WOODS.displayName);
            key('ArrowUp', document.activeElement!);
            await settle();
            expect(document.activeElement).toBe(row(/tiny woods/i));
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            // Enter on the row sets out for nowhere.
            key('Enter', document.activeElement!);
            await settle();
            expect(closed).not.toHaveBeenCalled();

            // Requests opens by Enter on its header; the team's count heads it.
            const header = detailSection('requests')!.querySelector<HTMLButtonElement>('button.lib-expansion-panel__header')!;
            header.focus();
            expect(header.getAttribute('aria-expanded')).toBe('false');
            expect(pressActivationKey(header, 'Enter')).toBe(true);
            await settle();
            expect(header.getAttribute('aria-expanded')).toBe('true');
            expect(header.querySelector('[data-set-out-taken-overall]')!.textContent!.trim()).toBe(
                enInstant('set_out.detail.section.requests_taken', { taken: 1, max: BOARD.maxAcceptedMissions }),
            );
            expect(detailSection('requests')!.querySelector('button.request[data-state="taken"]')).not.toBeNull();

            // Enter!, named for the place, by Space; the under-level warning is not there at Lv 20.
            expect(pane().querySelector('.under-level')).toBeNull();
            expect(enterButton().textContent).toContain(TINY_WOODS.displayName);
            expect(pressActivationKey(enterButton(), ' ')).toBe(true);
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('pad: the d-pad walks the badged rows, A opens Requests, LB/RB cycle the rail, Start enters', async () => {
            busyTinyWoods();
            TestBed.inject(InputDeviceService).use('gamepad');
            const { closed } = await openFree();
            row(/tiny woods/i).focus();
            await settle();
            pad('pmdDialogDown', 'down');
            pad('pmdDialogDown', 'up');
            await settle();
            expect(document.activeElement).not.toBe(row(/tiny woods/i));
            pad('pmdDialogUp', 'down');
            pad('pmdDialogUp', 'up');
            await settle();
            expect(document.activeElement).toBe(row(/tiny woods/i));
            expect(badgeKeys(document.activeElement!)).toEqual(['next', 'requests']);
            // A on the row chooses nothing.
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(closed).not.toHaveBeenCalled();

            // A on the Requests header opens it (the dialog bridge clicks what has focus).
            const header = detailSection('requests')!.querySelector<HTMLButtonElement>('button.lib-expansion-panel__header')!;
            header.focus();
            now += GRACE + 10;
            pad(CONFIRM, 'down');
            pad(CONFIRM, 'up');
            await settle();
            expect(header.getAttribute('aria-expanded')).toBe('true');
            expect(header.textContent).toContain(
                enInstant('set_out.detail.section.requests_taken', { taken: 1, max: BOARD.maxAcceptedMissions }),
            );

            // The shoulders cycle the rail and back; Story's line is its act, Free's none.
            pad('pmdTabStripNext', 'down');
            await settle();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.events.name'));
            pad('pmdTabStripPrev', 'down');
            await settle();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.free.name'));
            expect(railLine('set_out.tab.free.name')).toBeNull();

            // Start is Enter! for the place under the cursor, named, with (Start).
            row(/tiny woods/i).focus();
            await settle();
            expect(enterButton().textContent).toContain(enInstant('set_out.footer.pad_hint', { button: 'Start' }));
            pad('pmdSetOutEnter', 'down');
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });
    });

    describe('a phone: the detail is a page with a back bar (#6365)', () => {
        async function openPhone(): Promise<Opened> {
            const opened = await openFree();
            opened.ref.componentInstance!['layout'].set('narrow');
            await settle();
            return opened;
        }

        it('choose, read, then B: back on the list with focus on the same row; the gate stays open', async () => {
            const { closed } = await openPhone();
            expect(page()).toBe('list');
            expect(pageBack()).toBeNull();
            const tiny = row(/tiny woods/i);
            tiny.focus();
            tiny.click();
            await settle();
            expect(page()).toBe('detail');
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            expect(document.activeElement?.hasAttribute('data-set-out-detail-heading')).toBe(true);

            // The bar: "‹ Free Exploration" on its face, where it goes in its name.
            const bar = pageBack()!;
            const tabName = enText('set_out.tab.free.name');
            expect(bar.hasAttribute('libGameBtn') || bar.classList.contains('lib-game-btn')).toBe(true);
            expect(bar.textContent!.replace(/\s+/g, ' ').trim()).toBe(`‹${tabName}`);
            expect(bar.getAttribute('aria-label')).toBe(enInstant('set_out.detail.back_to', { tab: tabName }));
            // Pinned over the detail, before it in the DOM; the rail gives it its place.
            expect(bar.compareDocumentPosition(pane().querySelector('.detail-shell')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            // No Back in the footer, ever; Enter! still names the place.
            expect(footerButtons().some(b => b.textContent?.trim() === 'Back')).toBe(false);
            expect(enterButton().getAttribute('aria-label')).toBe(
                enInstant('set_out.footer.enter_aria', { place: TINY_WOODS.displayName }),
            );
            // On the page the bar is the way out: the gate's X waits for the list.
            expect(closeX()).toBeNull();

            pad(CANCEL, 'down');
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(page()).toBe('list');
            expect(document.activeElement).toBe(row(/tiny woods/i));
            expect(closeX()).not.toBeNull();

            // On the list, B closes the gate.
            pad(CANCEL, 'down');
            await settle();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('Escape goes back from the page to its row, then closes the gate', async () => {
            const { closed } = await openPhone();
            row(/tiny woods/i).focus();
            row(/tiny woods/i).click();
            await settle();
            expect(page()).toBe('detail');
            key('Escape');
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(page()).toBe('list');
            expect(document.activeElement).toBe(row(/tiny woods/i));
            key('Escape');
            await settle();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('touch: a tap opens the page, a tap on the back bar comes back to the row, and Enter! still enters', async () => {
            const { closed } = await openPhone();
            // A tap does not focus a button on every browser (Safari): no focus first.
            row(/tiny woods/i).click();
            await settle();
            expect(page()).toBe('detail');
            pageBack()!.click();
            await settle();
            expect(page()).toBe('list');
            expect(document.activeElement).toBe(row(/tiny woods/i));
            expect(closed).not.toHaveBeenCalled();

            row(/tiny woods/i).click();
            await settle();
            pageBack()!.click();
            await settle();
            expect(page()).toBe('list');
            row(/tiny woods/i).click();
            await settle();
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith(TINY_WOODS);
        });

        it('a backdrop tap on the page goes back rather than closing', async () => {
            const { closed } = await openPhone();
            row(/tiny woods/i).click();
            await settle();
            const backdrop = document.querySelector<HTMLElement>('.cdk-overlay-backdrop');
            expect(backdrop).not.toBeNull();
            backdrop!.click();
            await settle();
            expect(closed).not.toHaveBeenCalled();
            expect(page()).toBe('list');
        });

        it('widening the pane leaves the page: side by side there is none, and Escape closes again', async () => {
            const { ref, closed } = await openPhone();
            row(/tiny woods/i).click();
            await settle();
            expect(page()).toBe('detail');
            ref.componentInstance!['closePage'](false);
            ref.componentInstance!['layout'].set('wide');
            await settle();
            expect(page()).toBe('list');
            expect(pageBack()).toBeNull();
            key('Escape', row(/tiny woods/i));
            await settle();
            expect(closed).toHaveBeenCalledWith(undefined);
        });
    });

    describe('the filter, Story, requests and wildlife (G3 to G6)', () => {
        const REQUEST = {
            id: 'board-1',
            type: 'rescue',
            client: 'Pidgey',
            target: 'Caterpie',
            dungeonId: TINY_WOODS.id,
            targetFloor: 2,
            difficulty: 1,
        };

        it('"Has requests" is a toggle chip whose state is spoken and remembered', async () => {
            missions = [{ id: 'm1', status: 'accepted', missionJson: REQUEST }];
            await openFree();
            const toggle = chip('requests')!;
            expect(toggle.textContent).toContain(enText('set_out.filter.notices'));
            expect(toggle.getAttribute('aria-pressed')).toBe('false');
            toggle.click();
            await settle();
            expect(chip('requests')!.getAttribute('aria-pressed')).toBe('true');
            expect(localStorage.getItem('pmd:gate-notices-only')).toBe('1');
            expect(rowButtons().every(b => b.getAttribute('data-kind') === 'dungeon')).toBe(true);
            expect(row(/tiny woods/i)).toBeTruthy();
            chip('requests')!.click();
            await settle();
            expect(localStorage.getItem('pmd:gate-notices-only')).toBe('0');
        });

        it('Story lists the approved acts as folds, and a press folds one', async () => {
            await open();
            tab('set_out.tab.story.name').click();
            await settle();
            const acts = groupButtons().filter(b => b.getAttribute('data-kind') === 'act');
            expect(acts).toHaveLength(4);
            const fold = acts.find(b => b.getAttribute('aria-expanded') !== null)!;
            const before = fold.getAttribute('aria-expanded');
            const name = (b: HTMLButtonElement) => b.querySelector('.group-name')!.textContent;
            const label = name(fold);
            fold.click();
            await settle();
            const after = groupButtons().find(b => name(b) === label)!;
            expect(after.getAttribute('aria-expanded')).toBe(before === 'true' ? 'false' : 'true');
        });

        it('a request row opens the board; whatever happens there, the gate re-reads the save when it closes', async () => {
            missions = [{ id: 'm1', status: 'accepted', missionJson: REQUEST }];
            await openFree();
            // Free Exploration opens on the Hometown Wilds; Tiny Woods is its first row.
            row(/tiny woods/i).focus();
            await settle();
            expect(detailTitle()).toBe(TINY_WOODS.displayName);

            const section = await openSection('requests');
            expect(section.querySelector('button.lib-expansion-panel__header')!.textContent).toContain(
                enText('set_out.detail.section.requests'),
            );
            const list = section.querySelector('.place-requests')!;
            const request = list.querySelector<HTMLButtonElement>('button.request')!;
            expect(request.getAttribute('data-state')).toBe('taken');

            const boardClosed = new Subject<void>();
            const opened = vi.spyOn(service, 'openDialog').mockImplementation(() => ({ closed: boardClosed }) as never);
            request.click();
            expect(opened).toHaveBeenCalledWith(BULLETIN_BOARD_DIALOG, { data: { tab: 'accepted', missionId: 'm1' } });

            // Abandoned on the board: the gate must not keep the stale "taken".
            missions = [];
            const save = TestBed.inject(SaveService) as unknown as { getMissions: ReturnType<typeof vi.fn> };
            const reads = save.getMissions.mock.calls.length;
            boardClosed.next();
            await settle();
            await settle();
            // The counts AND the story quests are read again.
            expect(save.getMissions.mock.calls.length).toBeGreaterThanOrEqual(reads + 2);
            expect(row(/tiny woods/i).textContent).not.toContain(enInstant('set_out.row.taken', { count: 1 }));
            expect(pane().querySelector('.place-requests button.request[data-state="taken"]')).toBeNull();
        });

        it('a story quest is a request: its own badge in words, kept by the filter, first in the detail, on the map', async () => {
            // The tutorial settled: the Whismur rescue in Tiny Woods is open, not taken.
            storyBeats = { 'spine.act1.tutorial': true };
            await openFree();
            const quests = availableStoryQuests({
                tutorialSettled: true,
                unlockedIds: [TINY_WOODS.id],
                clearedIds: [TINY_WOODS.id],
                rankTier: 0,
                storyFlags: {},
                beats: new Set<string>(),
                claimedQuestIds: [],
                acceptedQuestIds: [],
            }).filter(quest => quest.mission.dungeonId === TINY_WOODS.id);
            expect(quests.length).toBeGreaterThan(0);
            const spoken = enInstant('set_out.row.story', { count: quests.length });
            // One requests count on the row; its words name the story quests.
            const badge = row(/tiny woods/i).querySelector('[data-set-out-badge="requests"]')!;
            expect(badge.querySelector('[aria-hidden="true"]')!.textContent).toBe(`▤${quests.length}`);
            expect(badge.querySelector('.sr-only')!.textContent).toContain(spoken);

            chip('requests')!.click();
            await settle();
            expect(row(/tiny woods/i).querySelector('[data-set-out-badge="requests"]')).not.toBeNull();

            // Free Exploration opens on the Hometown Wilds; Tiny Woods is its first row.
            row(/tiny woods/i).focus();
            await settle();
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            // Story quests stay open, above the Requests section.
            const storyHeading = [...pane().querySelectorAll('app-set-out-detail h4.section')].find(h =>
                h.textContent!.includes(enText('dungeon_select.info.story_quests_heading')),
            )!;
            expect(storyHeading).toBeDefined();
            const requests = await openSection('requests');
            expect(storyHeading.compareDocumentPosition(requests) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(requests.textContent).not.toContain(enText('set_out.requests.none'));

            pane().querySelector<HTMLButtonElement>('[data-set-out-view="map"]')!.click();
            await settle();
            const node = pane().querySelector('app-gate-map button.node[data-node="the-hometown-wilds"]')!;
            expect(node.querySelector('.sr-only')!.textContent).toContain(spoken);
        });

        it('counts only the notices the board shows this team: none past its story, however many doors are open', async () => {
            unlockAll = true;
            cleared = false;
            const { ref } = await openFree();
            await settle();
            const counted = () => ref.componentInstance!['board']().map(notice => notice.dungeonId);
            // Nothing cleared: Tiny Woods is the only place on the story's route so far.
            expect(counted().filter(id => id !== TINY_WOODS.id && routeActOf(id))).toEqual([]);
        });

        it("counts the day's whole board for a team that has cleared everything", async () => {
            unlockAll = true;
            cleared = true;
            const { ref } = await openFree();
            await settle();
            const counted = ref.componentInstance!['board']().map(notice => notice.id);
            const today = generateDailyBoard(counted[0].slice('daily-'.length, 'daily-YYYY-MM-DD'.length));
            expect(counted).toEqual(today.map(notice => notice.id));
        });

        it('a gate left open over the daily rollover asks for the new day’s jobs', async () => {
            unlockAll = true;
            cleared = true;
            const day = signal('2027-01-03');
            vi.spyOn(TestBed.inject(ServerClock), 'gameDay').mockImplementation(() => day());
            const { ref } = await openFree();
            await settle();
            const counted = () => ref.componentInstance!['board']().map(job => job.id);
            expect(counted()).toEqual(generateDailyBoard('2027-01-03').map(job => job.id));

            day.set(DAILY_POOLS_FROM_DAY);
            await settle();
            const reached = DUNGEON_REGISTRY.map(dungeon => dungeon.id);
            const jobs = dailyJobsFor({ dateUtc: DAILY_POOLS_FROM_DAY, reached, posted: [] });
            expect(jobs).toHaveLength(8);
            expect(counted()).toEqual(jobs.map(job => job.id));
        });

        it("never offers Kirlia's quests: they are posted on Lastlight's own board (doc 71 §15 item 16)", async () => {
            // A4-2a played and every door open: the square's quests are still offered here.
            storyBeats = { 'spine.act1.tutorial': true, 'spine.act4.lastlight': true };
            unlockAll = true;
            // The same save on Lastlight's board is offered the rumor, so the
            // gate's leaving it out is the board's doing, not a closed door.
            expect(
                availableStoryQuests({
                    tutorialSettled: true,
                    unlockedIds: DUNGEON_REGISTRY.map(dungeon => dungeon.id),
                    clearedIds: DUNGEON_REGISTRY.map(dungeon => dungeon.id),
                    rankTier: 0,
                    storyFlags: {},
                    beats: new Set(['act1.tutorial', 'act4.lastlight']),
                    claimedQuestIds: [],
                    acceptedQuestIds: [],
                    board: 'lastlight',
                }).map(quest => quest.id),
            ).toEqual(['loyal-three-rumor']);
            const { ref } = await openFree();
            await settle();
            const offered = (ref.componentInstance!['storyQuests'] as () => { id: string }[])().map(quest => quest.id);
            expect(offered).toContain('whismur-lost-sibling');
            expect(offered).not.toContain('loyal-three-rumor');
        });

        it('a place shows its local wildlife under a heading', async () => {
            await openFree();
            // Free Exploration opens on the Hometown Wilds; Tiny Woods is its first row.
            row(/tiny woods/i).focus();
            await settle();
            // A section that opens, named by its header; closed, it loads nothing.
            expect(pane().querySelector('app-set-out-wildlife')).toBeNull();
            const section = await openSection('wildlife');
            expect(section.querySelector('button.lib-expansion-panel__header')!.textContent).toContain(
                enText('set_out.wildlife.heading'),
            );
            const wildlife = section.querySelector('app-set-out-wildlife')!;
            expect(wildlife.querySelectorAll('.tier').length).toBeGreaterThan(0);
        });

        it('a place lists the materials a clear brings home in a closed section that Enter and Space open', async () => {
            await openFree();
            row(/tiny woods/i).focus();
            await settle();
            const pool = haulPool(TINY_WOODS.themeTags).map(entry => entry.itemId);
            const header = () => detailSection('materials')!.querySelector<HTMLButtonElement>('button.lib-expansion-panel__header')!;
            expect(header().getAttribute('aria-expanded')).toBe('false');
            expect(header().textContent).toContain(`(${pool.length})`);
            expect(pane().querySelector('app-set-out-materials')).toBeNull();
            for (const key of ['Enter', ' '] as const) {
                pressActivationKey(header(), key);
                await settle();
                const listed = [...detailSection('materials')!.querySelectorAll('[data-material]')];
                expect(listed.map(chip => chip.getAttribute('data-material')).sort()).toEqual(pool);
                pressActivationKey(header(), key);
                await settle();
                expect(pane().querySelector('app-set-out-materials')).toBeNull();
            }
        });

        it('the raid lists its source dungeon’s materials; the Pit and the seeded runs bring none and have no section', async () => {
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            for (const kind of ['pit', 'daily', 'weekly']) {
                pane().querySelector<HTMLButtonElement>(`.place-list button[data-kind="${kind}"]`)!.click();
                await settle();
                expect(detailTitle(), kind).not.toBe('');
                expect(detailSection('materials'), kind).toBeNull();
            }
            row(/kyogre/i).click();
            await settle();
            const section = await openSection('materials');
            const raid = raidDungeonDef({ boss: 'Kyogre', dexNo: 382, sourceDungeonId: TINY_WOODS.id })!;
            expect([...section.querySelectorAll('[data-material]')].map(chip => chip.getAttribute('data-material')).sort()).toEqual(
                haulPool(raid.themeTags).map(entry => entry.itemId),
            );
        });

        it('a shut place gives nothing away: no Materials section, as with Local wildlife', async () => {
            await openFree();
            rowButtons().find(b => b.getAttribute('data-kind') === 'dungeon' && b.classList.contains('locked'))!.focus();
            await settle();
            expect(pane().querySelector('app-set-out-detail')!.textContent).toContain(enText('set_out.detail.kicker.locked'));
            expect(detailSection('wildlife')).toBeNull();
            expect(detailSection('materials')).toBeNull();
        });

        it('while the spawn tables load the section says so, then fills in place', async () => {
            spawnTables.set(null);
            await openFree();
            // Free Exploration opens on the Hometown Wilds; Tiny Woods is its first row.
            row(/tiny woods/i).focus();
            await settle();
            await openSection('wildlife');
            const wildlife = () => pane().querySelector('app-set-out-wildlife')!;
            expect(detailSection('wildlife')!.textContent).toContain(enText('set_out.wildlife.heading'));
            expect(wildlife().textContent).toContain(enText('set_out.wildlife.loading'));
            expect(wildlife().querySelectorAll('.tier')).toHaveLength(0);
            spawnTables.set(DUNGEON_SPAWN_TABLES);
            await settle();
            expect(wildlife().textContent).not.toContain(enText('set_out.wildlife.loading'));
            expect(wildlife().querySelectorAll('.tier').length).toBeGreaterThan(0);
        });

        it('a failed load is reported and the list left out, never stuck on loading', async () => {
            spawnTables.set(null);
            const failure = new Error('chunk failed');
            loadSpawnTables = () => Promise.reject(failure);
            await openFree();
            // Free Exploration opens on the Hometown Wilds; Tiny Woods is its first row.
            row(/tiny woods/i).focus();
            await settle();
            expect(reported).toHaveBeenCalledWith('set-out/spawn-tables', failure);
            expect(detailTitle()).toBe(TINY_WOODS.displayName);
            // The section keeps its facts (enemies, the boss) and drops the list.
            const section = await openSection('wildlife');
            expect(section.querySelector('app-set-out-wildlife')).toBeNull();
            expect(section.querySelector('[data-fact="boss"]')).not.toBeNull();
            expect(pane().textContent).not.toContain(enText('set_out.wildlife.loading'));
        });
    });

    describe('favorites: a star on each dungeon and a tab for the starred (owner 2026-12-24)', () => {
        const star = (id: string) => pane().querySelector<HTMLButtonElement>(`[data-set-out-star="${id}"]`);
        const hasFavoritesTab = () => tabs().some(b => b.textContent?.includes(enText('set_out.tab.favorites.name')));
        const names = () => rowButtons().map(b => b.querySelector('.name')!.textContent!.trim());
        const THUNDER = DUNGEON_REGISTRY.find(d => d.id === 'mt-thunder')!;
        let restoreLayout: (() => void) | null = null;
        afterEach(() => {
            restoreLayout?.();
            restoreLayout = null;
        });

        it('a press stars the place: filled, pressed, named, in the save; it neither enters nor opens anything', async () => {
            const { closed } = await openFree();
            const button = star(TINY_WOODS.id)!;
            expect(button.getAttribute('aria-pressed')).toBe('false');
            expect(button.getAttribute('aria-label')).toBe('Favorite: Tiny Woods');
            expect(button.textContent!.trim()).toBe('☆');
            expect(hasFavoritesTab()).toBe(false);

            button.click();
            await settle();
            expect(star(TINY_WOODS.id)!.getAttribute('aria-pressed')).toBe('true');
            expect(star(TINY_WOODS.id)!.getAttribute('aria-label')).toBe('Favorite: Tiny Woods');
            expect(star(TINY_WOODS.id)!.textContent!.trim()).toBe('★');
            expect(starred).toEqual(new Set([TINY_WOODS.id]));
            expect(markDirty).toHaveBeenCalledTimes(1);
            expect(hasFavoritesTab()).toBe(true);
            expect(closed).not.toHaveBeenCalled();

            star(TINY_WOODS.id)!.click();
            await settle();
            expect(starred.size).toBe(0);
            expect(hasFavoritesTab()).toBe(false);
        });

        it('the Favorites tab lists the starred places of every region, and Enter! sets out from it', async () => {
            unlockAll = true;
            const far = DUNGEON_REGISTRY.find(d => placementFor(d.id)?.regionId !== 'the-hometown-wilds')!;
            starred = new Set([far.id, THUNDER.id]);
            const { closed } = await openFree();
            tab('set_out.tab.favorites.name').click();
            await settle();
            expect(names()).toEqual([THUNDER.displayName, far.displayName]);
            expect(chip('requests')).toBeNull();
            row(new RegExp(THUNDER.displayName, 'i')).click();
            await settle();
            expect(detailTitle()).toBe(THUNDER.displayName);
            enterButton().click();
            await settle();
            expect(closed).toHaveBeenCalledWith(THUNDER);
        });

        it('taking a star off there moves focus to the next row, and after the last one to the tab, which stays', async () => {
            unlockAll = true;
            starred = new Set([TINY_WOODS.id, THUNDER.id]);
            await openFree();
            tab('set_out.tab.favorites.name').click();
            await settle();
            star(TINY_WOODS.id)!.focus();
            star(TINY_WOODS.id)!.click();
            await settle();
            expect(names()).toEqual([THUNDER.displayName]);
            expect(document.activeElement).toBe(rowButtons()[0]);

            star(THUNDER.id)!.focus();
            star(THUNDER.id)!.click();
            await settle();
            expect(selectedTab().textContent).toContain(enText('set_out.tab.favorites.name'));
            expect(document.activeElement).toBe(selectedTab());
            expect(pane().querySelector('.places .empty')!.textContent).toBe(enText('set_out.empty.favorites'));
            // Said once: not again in the detail beside it.
            expect(pane().querySelector('app-set-out-detail')!.textContent).not.toContain(enText('set_out.empty.favorites'));

            // Left with nothing in it, the tab goes.
            tab('set_out.tab.free.name').click();
            await settle();
            expect(hasFavoritesTab()).toBe(false);
        });

        it("keyboard and pad: Right from a row is its star, Left is back on the row; only the cursor row's star is a Tab stop", async () => {
            restoreLayout = makeElementsVisible();
            unlockAll = true;
            await openFree();
            row(/tiny woods/i).focus();
            await settle();
            expect([...pane().querySelectorAll('[data-set-out-star][tabindex="0"]')]).toEqual([star(TINY_WOODS.id)]);
            key('ArrowRight');
            expect(document.activeElement).toBe(star(TINY_WOODS.id));
            key('ArrowLeft');
            expect(document.activeElement).toBe(row(/tiny woods/i));
            pad('pmdDialogRight', 'down');
            pad('pmdDialogRight', 'up');
            expect(document.activeElement).toBe(star(TINY_WOODS.id));
            // Down goes on along the list from the star.
            key('ArrowDown');
            await settle();
            expect(document.activeElement).toBe(rowButtons()[1]);
        });

        it('on a phone a star does not open the detail page', async () => {
            const { ref } = await openFree();
            ref.componentInstance!['layout'].set('narrow');
            await settle();
            star(TINY_WOODS.id)!.click();
            await settle();
            expect(page()).toBe('list');
            expect(starred).toEqual(new Set([TINY_WOODS.id]));
        });

        it('a shut place has no star; one starred before it shut keeps it, to be taken off', async () => {
            starred = new Set([THUNDER.id]);
            await openFree();
            expect(rowButtons().filter(b => b.classList.contains('locked')).length).toBeGreaterThan(1);
            expect([...pane().querySelectorAll('[data-set-out-star]')].map(el => el.getAttribute('data-set-out-star'))).toEqual([
                TINY_WOODS.id,
                THUNDER.id,
            ]);
            // Its name stays unsaid, as on its row.
            expect(star(THUNDER.id)!.getAttribute('aria-label')).toBe('Favorite: ???');
        });

        it('the Pit, the raid and the seeded runs have none', async () => {
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            expect(rowButtons().length).toBeGreaterThan(0);
            expect(pane().querySelector('[data-set-out-star]')).toBeNull();
        });

        it('a write that fails puts the star back and is reported', async () => {
            starWrite = async () => Promise.reject(new Error('disk full'));
            await openFree();
            star(TINY_WOODS.id)!.click();
            await settle();
            expect(star(TINY_WOODS.id)!.getAttribute('aria-pressed')).toBe('false');
            expect(reported).toHaveBeenCalledWith('SetOutDialog.toggleFavorite', expect.any(Error));
            expect(markDirty).not.toHaveBeenCalled();
        });
    });

    describe('what kind of place it is (owner 2026-12-24)', () => {
        const kind = () => pane().querySelector('[data-set-out-place-kind]');

        it('a place says its kind right over its Materials; a shut one says nothing', async () => {
            await openFree();
            row(/tiny woods/i).click();
            await settle();
            expect(kind()!.textContent).toBe('Kind of place: forest');
            expect(kind()!.nextElementSibling).toBe(detailSection('materials'));
            rowButtons().find(b => b.classList.contains('locked'))!.click();
            await settle();
            expect(kind()).toBeNull();
        });

        it("the raid says its source dungeon's; the Pit and the seeded runs none", async () => {
            await open();
            tab('set_out.tab.events.name').click();
            await settle();
            for (const event of ['pit', 'raid', 'daily', 'weekly']) {
                rowButtons().find(b => b.getAttribute('data-kind') === event)!.click();
                await settle();
                expect(kind()?.textContent ?? null, event).toBe(event === 'raid' ? 'Kind of place: forest' : null);
            }
        });
    });

    describe('the footer (G8)', () => {
        it('solo: the local team, each card in words; Invite only inside a Zosma world room', async () => {
            await open();
            const cards = [...pane().querySelectorAll('app-set-out-footer .member .sr-only')].map(el =>
                el.textContent!.trim(),
            );
            expect(cards[0]).toContain('Piplup');
            expect(cards[0]).toContain(enText('set_out.footer.state.leader'));
            expect(cards[1]).toContain('Turtwig');
            // The level is said once, under the name; nothing sits over the face.
            const first = pane().querySelector('app-set-out-footer .member')!;
            expect(first.querySelector('app-pokemon-icon .level')).toBeNull();
            expect(first.querySelector('.who .level')!.textContent!.trim()).toBe(
                enInstant('dungeon_select.info.member_level', { level: partyLevel }),
            );
            expect(pane().querySelector('app-set-out-footer .invite')).toBeNull();
            expect(pane().querySelector('app-set-out-footer .members')!.getAttribute('aria-label')).toBe(
                enText('set_out.footer.party_label'),
            );
        });

        it('online: every multiplayer member who will embark, and the invites still out', async () => {
            peers = [{ peerId: 'p1', species: 'Pikachu', level: 12, name: 'Ash', location: 'hub' }];
            inWorld = true;
            outcomes.set(new Map([['w1', 'pending']]));
            await open();
            const text = pane().querySelector('app-set-out-footer .members')!.textContent!;
            expect(text).toContain('Pikachu');
            expect(text).toContain('Ann');
            expect(text).toContain(enText('set_out.footer.state.pending'));
            // Partners stay home online.
            expect(text).not.toContain('Turtwig');

            const opened = vi.spyOn(service, 'open').mockImplementation(() => ({}) as never);
            pane().querySelector<HTMLButtonElement>('app-set-out-footer .invite')!.click();
            expect(opened).toHaveBeenCalledWith(WorldRosterDialogComponent, { data: { invitableOnly: true } });
        });

        it('Join: none without a party run; one per run in progress; a press closes with join-run and its dungeon', async () => {
            const woods = DUNGEON_REGISTRY[0];
            peers = [{ peerId: 'p1', species: 'Pikachu', level: 12, name: 'Ash', location: 'hub' }];
            const first = await open();
            expect(pane().querySelector('[data-set-out-join]')).toBeNull();
            first.ref.close();
            await settle();

            peers = [
                { peerId: 'p1', species: 'Pikachu', level: 12, name: 'Ash', location: 'dungeon', dungeonId: woods.id, floor: 3 },
                { peerId: 'p2', species: 'Staryu', level: 11, name: 'Misty', location: 'dungeon', floor: 2 },
            ];
            const { closed } = await open();
            const joins = [...pane().querySelectorAll<HTMLButtonElement>('app-set-out-footer [data-set-out-join]')];
            const place = enInstant('story.party.location.dungeonFloor', { dungeon: dungeonNameById(enInstant, woods.id)!, floor: 3 });
            const label = enInstant('set_out.footer.join.one', { name: 'Ash', place });
            expect(joins.map(b => b.textContent!.trim())).toEqual([label, enText('set_out.footer.join.party')]);
            expect(joins[0].getAttribute('aria-label')).toBe(
                enInstant('set_out.footer.join.aria', { label, members: 'Ash' }),
            );
            // The member card names where Ash is.
            expect(pane().querySelector('app-set-out-footer .members')!.textContent).toContain(
                enInstant('set_out.footer.state.in_dungeon_at', { place }),
            );
            joins[0].click();
            await settle();
            expect(closed).toHaveBeenCalledWith({ kind: 'join-run', dungeonId: woods.id });
        });

        it('Join for a party too old to name its dungeon closes with dungeonId null', async () => {
            peers = [{ peerId: 'p2', species: 'Staryu', level: 11, name: 'Misty', location: 'dungeon', floor: 2 }];
            const { closed } = await open();
            pane().querySelector<HTMLButtonElement>('app-set-out-footer [data-set-out-join]')!.click();
            await settle();
            expect(closed).toHaveBeenCalledWith({ kind: 'join-run', dungeonId: null });
        });

        /**
         * #6463's open question 2: a new run has a new seed and the members
         * already underground ignore its start, so Enter asks before the
         * party splits, naming where it is. Join stays the one-press way in.
         */
        describe('setting out alone while the party is underground', () => {
            const woods = DUNGEON_REGISTRY[0];

            function underground(): void {
                peers = [
                    { peerId: 'p1', species: 'Pikachu', level: 12, name: 'Ash', location: 'dungeon', dungeonId: woods.id, floor: 3 },
                    { peerId: 'p2', species: 'Staryu', level: 11, name: 'Misty', location: 'dungeon', floor: 2 },
                ];
            }

            it('Enter asks first, naming each run, and opens on Back', async () => {
                underground();
                const { closed } = await openFree();
                row(/tiny woods/i).click();
                await settle();
                const confirm = vi.spyOn(service, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
                enterButton().click();
                await settle();
                const where = [
                    enInstant('set_out.alone.place', {
                        place: dungeonNameById(enInstant, woods.id)!,
                        floor: enInstant('story.party.location.floor', { floor: 3 }),
                    }),
                    enInstant('set_out.alone.somewhere', { floor: enInstant('story.party.location.floor', { floor: 2 }) }),
                ].join(enText('set_out.footer.join.separator'));
                expect(confirm.mock.calls[0][0]).toEqual({
                    title: enText('set_out.alone.title'),
                    body: enInstant('set_out.alone.body', { where }),
                    confirmLabel: enText('set_out.alone.go'),
                    cancelLabel: enText('set_out.alone.back'),
                    defaultTo: 'cancel',
                });
                expect(where).toBe('Tiny Woods (B3F), a dungeon (B2F)');
                // Back: still in the gate, nothing chosen.
                expect(closed).not.toHaveBeenCalled();
                // Set out alone: the place itself, not a join.
                enterButton().click();
                await settle();
                expect(confirm).toHaveBeenCalledTimes(2);
                expect(closed).toHaveBeenCalledWith(TINY_WOODS);
            });

            it('never asks with nobody in a run', async () => {
                peers = [{ peerId: 'p1', species: 'Pikachu', level: 12, name: 'Ash', location: 'hub' }];
                const { closed } = await openFree();
                row(/tiny woods/i).click();
                await settle();
                const confirm = vi.spyOn(service, 'confirm');
                enterButton().click();
                await settle();
                expect(confirm).not.toHaveBeenCalled();
                expect(closed).toHaveBeenCalledWith(TINY_WOODS);
            });

            it('asks nothing more and sets out nowhere when the selected place changed while it asked', async () => {
                underground();
                unlockAll = true;
                // Under-leveled everywhere, so a missed re-check would ask that next.
                partyLevel = 1;
                peers = peers.map(peer => ({ ...peer, level: 1 }));
                const { closed } = await openFree();
                row(/tiny woods/i).click();
                await settle();
                let answer!: (go: boolean) => void;
                const confirm = vi
                    .spyOn(service, 'confirm')
                    .mockImplementation(() => new Promise<boolean>(resolve => (answer = resolve)));
                enterButton().click();
                await settle();
                const other = rowButtons().find(b => !/tiny woods/i.test(b.textContent ?? ''))!;
                other.click();
                await settle();
                answer(true);
                await settle();
                expect(confirm).toHaveBeenCalledTimes(1);
                expect(closed).not.toHaveBeenCalled();
            });

            it('Join still goes straight in, with no question', async () => {
                underground();
                const { closed } = await openFree();
                const confirm = vi.spyOn(service, 'confirm');
                pane().querySelector<HTMLButtonElement>('app-set-out-footer [data-set-out-join]')!.click();
                await settle();
                expect(confirm).not.toHaveBeenCalled();
                expect(closed).toHaveBeenCalledWith({ kind: 'join-run', dungeonId: woods.id });
            });
        });
    });
});
