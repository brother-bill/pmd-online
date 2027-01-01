import { TestBed } from '@angular/core/testing';
import { inject, signal } from '@angular/core';
import { Subject, NEVER } from 'rxjs';
import { HubWorldScene } from '../../../scenes/hub-world/hub-world.scene';
import { AppEvents, EventBus } from '../../../../../shared/events';
import { BALANCE, BOARD } from '../../../../../shared/config/balance.config';
import { fakeDatabaseService } from '../../../../../core/services/database/database.testing';
import type { RescueJob } from '../../../../dungeon/services/rescue.service';
import { rescueJobToMission, rescueRewardRp } from '../../../../dungeon/services/rescue.service';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { esInstant } from '../../../../../../testing/es-pack';
import { onTestFinished, vi } from 'vitest';
import { DAILY_POOLS_FROM_DAY, dailyJobsFor, gameDayKey, generateDailyBoard } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { SEEDED_BUILD_GENERATOR, seededGeneratorStatus, seededRunForKey } from '../../../../dungeon/lib/seeded-entry';
import type { GuildEmblem, Mission, SeededTodayResponse } from '@singularity/pmd-contracts';
import { SeededReleaseStore } from '../../../../dungeon/services/seeded-release.store';
import { LAMPKEEPERS_EMBLEM } from '../../../services/guild-roll/guild-roll.model';
import { boardTreasure } from '../../../../../shared/lib/items/board-treasure';
import { rescueClaimLapsed } from '../../../../../shared/lib/mission-ledger/rescue-mission-ids';
import { boardDust } from '../../../lib/missions/board-dust';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { BulletinBoardDialogComponent } from './bulletin-board-dialog.component';
import { EggService } from '../../../services/egg.service';
import { DungeonSpawnTablesService } from '../../../../dungeon/services/dungeon-spawn-tables.service';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { By } from '@angular/platform-browser';
import type { PmdMissionDoc } from '../../../../../core/services/database/database.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { RewardSceneService } from '../../../../story/services/reward-scene.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { RescueTurnInService } from '../../../services/mission-turn-in/rescue-turn-in.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import { RescueService } from '../../../../dungeon/services/rescue.service';
import { RescueConfirmService } from '../../../../dungeon/services/rescue-confirm.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { ProgressionService } from '../../../../story/services/progression.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { FakePartyGoods } from '../../../../../../testing/fake-party-goods';
import { fakeTownRecords } from '../../../../../../testing/fake-town-records';
import { MediaMatcher } from '@angular/cdk/layout';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import { getTownFeature } from '../../../../../shared/config/town/town-features';
import { enInstant } from '../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../../shared/config/dungeon-registry';
import { placementFor, REGIONS } from '../../../../../shared/config/regions/regions.config';
import { pressActivationKey } from '@singularity/ngx-ui';
import { StoryDirectorService } from '../../../../story/services/story-director.service';
import { BOARD_BEAT_SCENES, BOARD_NOTICE_ROWS, type BoardBeatScene } from '../../../lib/board-notice/board-beat-scenes';
import { NOTICE_ACTION_LABELS, type NoticeDef } from '../../../config/board-notices';
import { getStoryQuest, storyQuestToMission } from '../../../../story/config/story-quests';

// The board closes itself over the EventBus to reopen the expedition review,
// and the bus extends Phaser's emitter — slow under jsdom and needing a
// canvas. The shared module mock is the repo's one answer
// (src/testing/phaser.mock).
vi.mock('phaser', async () =>
    (await import('../../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The board after the retro-list migration (doc 29 §7b).
 *
 * §7 filed this one as the hard migration — "5 tabs, variable-height cards,
 * async content" — so what is asserted here is the two things that make a
 * measured window possible at all: five tabs share ONE list, and a row is
 * one uniform shape with exactly one control on it, including the rows that
 * used to render an inert `<span>Accepted</span>` (a row that cannot take
 * focus breaks "cursor index n is row n").
 */

/**
 * The board's own namespace reads the REAL English, so a key this dialog
 * names and en.json lacks fails here (`enInstant` throws on one), and the
 * tabs, buttons and messages below are asserted as a player reads them.
 * Every other namespace reads as its key, which the rescue specs assert.
 */
function boardInstant(key: string, params?: Record<string, unknown>): string {
    return key.startsWith('story.board.') ? enInstant(key, params) : key;
}

/** The generator game day `day`'s Daily Descent is pinned to. */
function todaysGenerator(day: string): number {
    return seededRunForKey('daily', day)!.generatorVersion;
}

const PROFILE = {
    money: 0,
    rankPoints: 0,
    storyFlags: {} as Record<string, boolean>,
    story: { beats: {} as Record<string, boolean> },
};

describe('BulletinBoardDialogComponent', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<BulletinBoardDialogComponent>>;
    /** What `SaveService.getMissions` answers; empty unless a test seeds it. */
    let missionDocs: unknown[];
    /** What the save's progress says is cleared (`notice-reach.ts` reads it). */
    let clearedIds: string[];

    let goods: FakePartyGoods;

    beforeEach(async () => {
        missionDocs = [];
        clearedIds = DUNGEON_REGISTRY.map(def => def.id);
        await TestBed.configureTestingModule({
            imports: [BulletinBoardDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                // The board's Egg reads (doc 91 §3), held still: no waiting
                // Egg, and empty spawn tables, so a board never starts the
                // tables' lazy chunk here (its own spec drives both).
                { provide: EggService, useValue: { waiting: async () => null, receive: async () => 'bag' } },
                { provide: DungeonSpawnTablesService, useValue: { tables: () => null, load: async () => ({}) } },
                { provide: TranslationService, useValue: { instant: boardInstant } },
                // The seeded runs' record (doc 87 §4.4): none played.
                fakeTownRecords(),
                (goods = new FakePartyGoods()).provider(),
                // The build plays today's seeded run: the generator today's
                // game day is pinned to, whatever the pins say (#7345).
                { provide: SEEDED_BUILD_GENERATOR, useFactory: () => todaysGenerator(inject(ServerClock).gameDay()) },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => PROFILE,
                        getMissions: async () => missionDocs,
                        expireBoardMissions: async () => [],
                        setStoryFlag: async () => undefined,
                        acceptMission: async () => 'accepted',
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                {
                    provide: DialogService,
                    // The two reads the document keydown listeners make (the
                    // tab strip's `drives`, PageOwnerService's pane) when the
                    // keyboard spec below lets its keys bubble to the document.
                    useValue: { open: vi.fn(), drivesInput: () => false, inputPane: () => null },
                },
                { provide: ItemGrantService, useValue: { grant: vi.fn(), drain: vi.fn() } },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: async () => ({
                            // Every dungeon cleared unless a test says otherwise:
                            // the whole board is within this team's story.
                            clearedIds,
                            highestUnlockedIndex: 1,
                        }),
                    },
                },
                {
                    provide: RescueService,
                    useValue: { listOpen: async () => [], listMine: async () => [] },
                },
                { provide: GuildRollService, useValue: { myGuild: () => null, loadMine: async () => undefined } },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false, user: () => null } },
                {
                    provide: StoryStateService,
                    useValue: { hasBeat: async () => false, markBeat: async () => undefined },
                },
                {
                    provide: ProgressService,
                    useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isCleared: () => false },
                },
            ],
        }).compileComponents();
    });

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(BulletinBoardDialogComponent);
        fixture.detectChanges();
        // The loads are untracked promises, which zoneless `whenStable()`
        // does not wait for — drain the macrotask queue instead.
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        return fixture.nativeElement as HTMLElement;
    }

    function clickTab(el: HTMLElement, label: string): void {
        [...el.querySelectorAll<HTMLButtonElement>('.tab')]
            .find(b => b.textContent!.trim() === label)!
            .click();
        fixture.detectChanges();
    }

    it('serves all five tabs from ONE cursor list with one rail', async () => {
        const el = await render();
        expect(el.querySelectorAll('.missions')).toHaveLength(1);
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);

        const list = el.querySelector('.missions')!;
        for (const label of ['Story', 'Rescues', 'Accepted', 'Expeditions', 'Daily']) {
            clickTab(el, label);
            // The same node every time: a per-tab list would replace it, and
            // the viewChild the cursor hangs off would go with it.
            expect(el.querySelector('.missions')).toBe(list);
        }
    });

    it('windows the daily board and numbers rows against the whole board', async () => {
        const el = await render();
        const rows = el.querySelectorAll('.missions li');
        expect(rows.length).toBeGreaterThan(0);
        expect(rows[0].getAttribute('aria-posinset')).toBe('1');
        expect(Number(rows[0].getAttribute('aria-setsize'))).toBeGreaterThanOrEqual(rows.length);
    });

    it('is one tab stop, on the cursor row', async () => {
        const el = await render();
        const stops = el.querySelectorAll('.missions [tabindex="0"]');
        expect(stops).toHaveLength(1);
        expect(stops[0].getAttribute('aria-current')).toBe('true');
    });

    it('gives every row a control, so the cursor index stays the row index', async () => {
        const el = await render();
        for (const row of el.querySelectorAll('.missions li:not(.empty)')) {
            const button = row.querySelector('button');
            expect(button, 'a windowed row with nothing focusable in it').not.toBeNull();
            // aria-disabled, never [disabled]: a disabled control cannot take
            // focus and would put a hole in the cursor's walk.
            expect(button!.disabled).toBe(false);
        }
    });

    /** Every board string is a key with an English row: no tab shows one raw. */
    it('reads every tab, its rows and their names from the English pack', async () => {
        const el = await render();
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('Bulletin Board');
        for (const label of ['Daily', 'Story', 'Rescues', 'Accepted', 'Expeditions']) {
            clickTab(el, label);
            expect(el.querySelector('.missions')!.getAttribute('aria-label')).toBe(`${label} postings`);
            const named = [...el.querySelectorAll('[aria-label]')].map(node => node.getAttribute('aria-label')!);
            expect([el.textContent!, ...named].filter(text => text.includes('story.board.'))).toEqual([]);
        }
        // The daily board's titles are the client's own words (or a poster).
        clickTab(el, 'Daily');
        expect(el.querySelector('.mission-title')!.textContent!.trim()).toMatch(/: "|^WANTED: /);
    });

    it('says why an empty tab is empty, inside the list', async () => {
        const el = await render();
        clickTab(el, 'Expeditions');
        const rows = el.querySelectorAll('.missions li');
        expect(rows).toHaveLength(1);
        expect(rows[0].classList.contains('empty')).toBe(true);
        expect(rows[0].textContent).toContain('No expeditions in progress');
    });

    /** Signed out, the rescue tab states the reason rather than losing the list. */
    it('keeps the list mounted when the rescue board needs a sign-in', async () => {
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.querySelectorAll('.missions')).toHaveLength(1);
        expect(el.querySelector('.missions li')!.textContent).toContain('Sign in');
    });

    /** …and the half that needs no account is still offered there (doc 16 tier 3). */
    it('offers rescue codes on the rescue tab signed out', async () => {
        const el = await render();
        clickTab(el, 'Rescues');
        const row = el.querySelector('.missions li')!;
        expect(row.textContent).toContain('Rescue codes');
        expect(row.querySelector('button')!.disabled).toBe(false);
    });

    it('replaces the scrollbar with a named rail', async () => {
        const el = await render();
        const rail = el.querySelector('app-pmd-cursor-rail')!;
        expect(rail.querySelector('.counter')!.textContent!.trim()).toContain('list_nav.page');
        const chevrons = rail.querySelectorAll('.chev');
        expect(chevrons).toHaveLength(2);
        for (const chev of chevrons) expect(chev.getAttribute('aria-label')).toBeTruthy();
    });

    /**
     * Owner, 2026-09-23: a claimed Mt. Thunder job still read "Accepted" on
     * the daily tab — it could not be run (claimed) nor abandoned (it was
     * not on the Accepted tab). The daily label comes from the doc's status.
     */
    it('labels a claimed posting "Claimed", never "Accepted", and keeps it off the Accepted tab', async () => {
        // Pinned inside the evening window where the UTC date (10-05) is
        // already a day ahead of the game day (10-04, rolls at 02:00
        // America/New_York): the board is the GAME day's, as the dialog's.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-05T01:30:00Z'));
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const board = generateDailyBoard(gameDayKey(new Date()));
        const doc = (id: string, status: string) => ({
            id,
            boardDate: id.slice(6, 16),
            missionJson: board.find(m => m.id === id)!,
            status,
            progress: {},
            acceptedAt: '2026-09-23T08:00:00.000Z',
        });
        missionDocs = [doc(board[0].id, 'claimed'), doc(board[1].id, 'accepted')];

        const el = await render();
        const buttons = [...el.querySelectorAll('.missions li button')];
        expect(buttons[0].textContent!.trim()).toBe('Claimed');
        expect(buttons[0].getAttribute('aria-disabled')).toBe('true');
        expect(buttons[1].textContent!.trim()).toBe('Accepted');
        expect(buttons[2].textContent!.trim()).toBe('Accept');

        clickTab(el, 'Accepted');
        const rows = el.querySelectorAll('.missions li');
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('Abandon');
    });

    describe('holds back the notices past this team\'s story (owner 2026-12-23)', () => {
        let board: Mission[];
        const ACT1_START = ['tiny-woods', 'frosty-forest'];
        const listed = (el: HTMLElement) => [...el.querySelectorAll('.missions li:not(.empty)')];

        /** Pin the first day whose board has a notice at one of `ids`. */
        function dayWith(ids: readonly string[]): void {
            let time = Date.UTC(2026, 9, 5, 12);
            for (; ; time += 24 * 60 * 60 * 1000) {
                board = generateDailyBoard(gameDayKey(new Date(time)));
                if (board.some(mission => ids.includes(mission.dungeonId))) break;
            }
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date(time));
            onTestFinished(() => {
                vi.useRealTimers();
            });
        }
        const accepted = (mission: Mission) => ({
            id: mission.id, boardDate: mission.id.slice(6, 16), missionJson: mission, status: 'accepted', progress: {},
            acceptedAt: '2026-10-05T08:00:00.000Z',
        });

        it('shows a new team only the rows it has come to, as the seed wrote them', async () => {
            // Mt. Thunder's door opens with Frosty Forest's, and is still not named.
            dayWith(['mt-thunder']);
            clearedIds = ['tiny-woods'];
            const el = await render();
            const expected = board.filter(mission => ACT1_START.includes(mission.dungeonId));
            expect(listed(el)).toHaveLength(expected.length);
            expect(expected.length).toBeLessThan(board.length);
        });

        it('says the board is bare when no notice is in reach, and never before the save is read', async () => {
            dayWith(['mt-thunder']);
            clearedIds = [];
            const pending = TestBed.createComponent(BulletinBoardDialogComponent);
            pending.detectChanges();
            const first = pending.nativeElement as HTMLElement;
            expect(listed(first)).toHaveLength(0);
            expect(first.querySelector('.missions li.empty')!.textContent).toBe('');
            pending.destroy();

            const el = await render();
            expect(el.querySelector('.missions li.empty')!.textContent).toBe(boardInstant('story.board.empty.daily'));
        });

        it("from the pools' first day a new team has jobs in the dungeons it has reached, and no others", async () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date(`${DAILY_POOLS_FROM_DAY}T17:00:00Z`));
            onTestFinished(() => {
                vi.useRealTimers();
            });
            clearedIds = [...ACT1_START];
            await render();
            const expected = dailyJobsFor({ dateUtc: DAILY_POOLS_FROM_DAY, reached: ACT1_START, posted: [] });
            expect(expected).toHaveLength(5);
            expect(fixture.componentInstance['rows']().map(row => row.id)).toEqual(expected.map(job => job.id));
        });

        it('keeps a job already accepted, on the daily tab and on the Accepted tab', async () => {
            dayWith(['mt-blaze']);
            clearedIds = ['tiny-woods'];
            const taken = board.find(mission => mission.dungeonId === 'mt-blaze')!;
            missionDocs = [accepted(taken)];
            const el = await render();
            const labels = listed(el).map(row => row.querySelector('button')!.textContent!.trim());
            expect(labels).toContain('Accepted');
            clickTab(el, 'Accepted');
            expect(listed(el)).toHaveLength(1);
            expect(listed(el)[0].querySelector('button')!.textContent!.trim()).toBe('Abandon');
        });
    });

    /**
     * Doc 82 §9: what a turned-in job paid, from its claim record. The
     * Accepted tab keeps its finished jobs (Claim) and lists, below them,
     * the jobs claimed on today's and yesterday's game days; the daily tab's
     * "Claimed" posting says the same.
     */
    describe('the "Turned in" section and the claimed detail (doc 82 §9)', () => {
        let board: Mission[];
        const today = '2026-10-04';

        beforeEach(() => {
            // The evening window where UTC (10-05) is a day ahead of the game day (10-04).
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date('2026-10-05T01:30:00Z'));
            onTestFinished(() => {
                vi.useRealTimers();
            });
            expect(gameDayKey(new Date())).toBe(today);
            board = generateDailyBoard(today);
        });

        const doc = (mission: Mission, status: string, extra: Record<string, unknown> = {}) => ({
            id: mission.id,
            boardDate: mission.id.slice(6, 16),
            missionJson: mission,
            status,
            progress: {},
            acceptedAt: `${today}T08:00:00.000Z`,
            ...extra,
        });
        const arrival = { at: '2026-10-04T20:00:00.000Z', via: 'arrival', money: 300, rp: 20, rewardItemIds: ['oran_berry'] };
        const turnedInText = (el: HTMLElement) =>
            [...el.querySelectorAll('.turned-in-row')].map(row => row.textContent!.replace(/\s+/g, ' ').trim());

        it('keeps a finished job with Claim and lists the turned-in ones below, with what each paid', async () => {
            const yesterday = generateDailyBoard('2026-10-03')[0];
            missionDocs = [
                doc(board[0], 'completed'),
                doc(board[1], 'claimed', { claim: arrival }),
                doc(yesterday, 'claimed', {
                    claim: { at: '2026-10-03T20:00:00.000Z', via: 'board', money: 120, rp: 10, rewardItemIds: [], egg: 'bag', vaultPoke: 60 },
                }),
                // Claimed before the record existed: plain "Claimed".
                doc(board[2], 'claimed', { acceptedAt: '2026-10-04T07:00:00.000Z' }),
                // Two days ago: out of the section.
                doc(generateDailyBoard('2026-10-02')[0], 'claimed', { claim: { ...arrival, at: '2026-10-02T20:00:00.000Z' } }),
            ];

            const el = await render();
            clickTab(el, 'Accepted');

            const rows = el.querySelectorAll('.missions li');
            expect(rows).toHaveLength(1);
            expect(rows[0].querySelector('button')!.textContent!.trim()).toBe('Claim');

            expect(el.querySelector('.turned-in-heading')!.textContent!.trim()).toBe('Turned in');
            const region = el.querySelector<HTMLElement>('.tab-panel .turned-in')!;
            expect(region.getAttribute('aria-labelledby')).toBe(el.querySelector('.turned-in-heading')!.id);
            const lines = turnedInText(el);
            expect(lines).toHaveLength(3);
            expect(lines[0]).toContain('Turned in on return: 300 Poké, 20 RP, Oran Berry');
            expect(lines[1]).toMatch(/Claimed$/);
            expect(lines[2]).toContain('Claimed at the board: 120 Poké, 10 RP, an Egg, 60 Poké to your vault wallet');
        });

        it('makes the turned-in rows text, never buttons or focus stops, outside the cursor list', async () => {
            missionDocs = [doc(board[0], 'claimed', { claim: arrival })];
            const el = await render();
            clickTab(el, 'Accepted');
            const section = el.querySelector<HTMLElement>('.turned-in')!;
            expect(section.closest('.missions')).toBeNull();
            expect(section.querySelectorAll('button, a, [tabindex], [role="button"]')).toHaveLength(0);
            // The tab's one list row says it has nothing to finish.
            expect(el.querySelector('.missions li.empty')).not.toBeNull();
        });

        it('shows no section when nothing was turned in, and none on the other tabs', async () => {
            missionDocs = [doc(board[0], 'completed')];
            const el = await render();
            clickTab(el, 'Accepted');
            expect(el.querySelector('.turned-in')).toBeNull();

            missionDocs = [doc(board[0], 'claimed', { claim: arrival })];
            const again = await render();
            clickTab(again, 'Story');
            expect(again.querySelector('.turned-in')).toBeNull();
        });

        it("gives the daily tab's Claimed posting the same detail, and nothing more without a record", async () => {
            missionDocs = [doc(board[0], 'claimed', { claim: { ...arrival, rewardItemIds: [], rp: 0 } }), doc(board[1], 'claimed')];
            const el = await render();
            const rows = [...el.querySelectorAll('.missions li')];
            expect(rows[0].querySelector('button')!.textContent!.trim()).toBe('Claimed');
            expect(rows[0].querySelector('.reward-note')!.textContent!.trim()).toBe('Turned in on return: 300 Poké');
            expect(rows[1].querySelector('button')!.textContent!.trim()).toBe('Claimed');
            expect(rows[1].querySelector('.reward-note')).toBeNull();
        });

        it('says "nothing paid" for a turn-in whose record paid nothing', async () => {
            missionDocs = [doc(board[0], 'claimed', { claim: { ...arrival, money: 0, rp: 0, rewardItemIds: [], egg: 'holding' } })];
            const el = await render();
            clickTab(el, 'Accepted');
            expect(turnedInText(el)[0]).toContain('Turned in on return: nothing paid');
        });
    });

    it.each([
        ['treasure', boardTreasure],
        ['type Dust (doc 88 §5)', boardDust],
    ])("names a top-rank notice's %s on its daily row and, once taken, on its Accepted row", async (_name, extraOf) => {
        // The first game day of the year whose board carries one:
        // the roll is the notice id's, so this is the same day every run.
        let day = '';
        let carrier: Mission | undefined;
        for (let d = 0; !carrier; d++) {
            day = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
            carrier = generateDailyBoard(day).find(m => extraOf(m) !== null);
        }
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(`${day}T16:00:00Z`));
        onTestFinished(() => {
            vi.useRealTimers();
        });
        expect(gameDayKey(new Date())).toBe(day);
        const extra = getItemDef(extraOf(carrier)!)!.name;
        missionDocs = [{
            id: carrier.id,
            boardDate: day,
            missionJson: carrier,
            status: 'accepted',
            progress: {},
            acceptedAt: `${day}T08:00:00.000Z`,
        }];

        const el = await render();
        const row = () => fixture.componentInstance['rows']().find(r => r.id === carrier.id)!;
        expect(row().bonus.map(chip => chip.text)).toContain(`+ 🎁 ${extra}`);

        clickTab(el, 'Accepted');
        expect(row().bonus.map(chip => chip.text)).toContain(`+ 🎁 ${extra}`);
        expect(el.querySelector('.missions')!.textContent).toContain(extra);
    });

    describe('the reward item chip', () => {
        const posting = (id: string, reward: Mission['reward']): Mission => ({
            id, kind: 'daily', type: 'defeat-outlaw', dungeonId: 'tiny-woods', targetFloor: 2,
            client: 'Pichu', target: 'Zubat', difficulty: 1, reward,
        });

        async function rowsOf(...missions: Mission[]): Promise<HTMLElement[]> {
            const el = await render();
            fixture.componentInstance['missions'].set(missions);
            fixture.detectChanges();
            return [...el.querySelectorAll<HTMLElement>('li.mission')];
        }

        it('names the item in Spanish and draws it, decoratively, beside the name; a posting with none draws nothing', async () => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: esInstant } });
            const [paying, plain] = await rowsOf(
                posting('daily-x-1', { money: 10, rp: 5, item: 'oran_berry' }),
                posting('daily-x-2', { money: 10, rp: 5 }),
            );
            expect(paying.querySelector('.bonus')!.textContent).toBe('+ 🎁 Baya Aranja');
            expect(paying.querySelector('.bonus app-item-icon img')!.getAttribute('alt')).toBe('');
            expect(plain.querySelector('app-item-icon')).toBeNull();
        });

        it('keeps the name alone when the picture will not load', async () => {
            const [row] = await rowsOf(posting('daily-x-1', { money: 10, rp: 5, item: 'oran_berry' }));
            row.querySelector('app-item-icon img')!.dispatchEvent(new Event('error'));
            fixture.detectChanges();
            expect(row.querySelector('app-item-icon img')).toBeNull();
            expect(row.querySelector<HTMLElement>('app-item-icon')!.style.display).toBe('contents');
            expect(row.querySelector('.bonus')!.textContent).toBe('+ 🎁 Oran Berry');
        });
    });

    it("opened for one posting (the gate's request row, doc 69 G4) starts on its tab with the cursor on it", async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-05T01:30:00Z'));
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const board = generateDailyBoard(gameDayKey(new Date()));
        const wanted = board[board.length - 1];
        TestBed.overrideProvider(DIALOG_DATA, { useValue: { tab: 'daily', missionId: wanted.id } });
        const el = await render();
        const current = el.querySelector('.missions li button[aria-current="true"]')!;
        expect(current.closest('li')!.textContent).toContain(fixture.componentInstance['rows']().find(
            (row: { id: string }) => row.id === wanted.id,
        )!.title);
    });

    /**
     * The pinned notes are the one genuinely prose part of this dialog. They
     * must stay OUT of the list: a wrapped note among windowed rows is
     * exactly the variable-height row that makes one measured stride a lie.
     */
    /**
     * A short screen (hub UI audit 2026-11-06: one posting showed on an
     * 844x390 phone): the notes fold behind one disclosure so the list
     * takes the panel, and open by themselves only when this visit shows
     * something the story counts as seen.
     */
    describe('on a short screen', () => {
        let media: FakeMediaMatcher;

        beforeEach(() => {
            media = new FakeMediaMatcher({ [UI_SHORT_SCREEN_QUERY]: true });
            TestBed.overrideProvider(MediaMatcher, { useValue: media });
        });

        function withBeats(beats: Record<string, boolean>): void {
            const before = PROFILE.story.beats;
            PROFILE.story.beats = beats;
            onTestFinished(() => {
                PROFILE.story.beats = before;
            });
        }

        it('folds the notes behind a closed disclosure over the list', async () => {
            // The charter notice is a standing one, not `once`.
            withBeats({ 'act1.guild-induction': true });
            const el = await render();
            const details = el.querySelector<HTMLDetailsElement>('details.notices')!;
            expect(details).not.toBeNull();
            expect(details.hasAttribute('libdisclosure')).toBe(true);
            expect(details.open).toBe(false);
            // The notes live inside it, the list beside it, in the panel.
            expect(details.querySelector('.notes .post-notice')).not.toBeNull();
            const summary = details.querySelector<HTMLElement>(':scope > summary')!;
            // A pad stop: the dialog walk only lands on what has a tabindex.
            expect(summary.getAttribute('tabindex')).toBe('0');
            expect(summary.textContent).toContain('Notices (');
            expect(el.querySelector('.tab-panel > .pane .missions')).not.toBeNull();
            expect(el.classList).toContain('short');
        });

        it('counts every note in the summary', async () => {
            withBeats({ 'act1.guild-induction': true });
            const el = await render();
            const component = fixture.componentInstance as unknown as { noticeCount(): number };
            // The Trade Post notice and the charter's.
            expect(component.noticeCount()).toBe(2);
            expect(el.querySelectorAll('details.notices [role="note"]')).toHaveLength(2);
        });

        it("starts open on the visit that shows a once-only notice (it is marked seen as it shows)", async () => {
            withBeats({ [getTownFeature('pond').beat]: true });
            const el = await render();
            expect(el.querySelector<HTMLDetailsElement>('details.notices')!.open).toBe(true);
        });

        it('is the plain stack again once the screen is tall', async () => {
            const el = await render();
            expect(el.querySelector('details.notices')).not.toBeNull();
            media.set(UI_SHORT_SCREEN_QUERY, false);
            fixture.detectChanges();
            expect(el.querySelector('details.notices')).toBeNull();
            expect(el.querySelector('.tab-panel > app-pmd-scroll-shell .notes')).not.toBeNull();
        });
    });

    it('keeps the pinned notes outside the windowed list', async () => {
        const el = await render();
        expect(el.querySelector('.notes')).not.toBeNull();
        expect(el.querySelector('.missions .post-notice')).toBeNull();
        expect(el.querySelector('.missions .wrongness-note')).toBeNull();
    });

    /**
     * The two stacked sections (#3392 step 4, and the component doc's
     * findings): the notes YIELD and scroll as the one marked prose region,
     * the list HOLDS. Structure here; jsdom lays nothing out, so the floors'
     * numbers are read from the source below and the layout itself was
     * measured in a browser (the PR's screenshots).
     */
    it('stacks the notes as the yielding scroll region over the list that holds its floor', async () => {
        const el = await render();
        const panel = el.querySelector('.tab-panel')!;
        const [shell, pane, ...rest] = Array.from(panel.children);
        expect(rest).toEqual([]);

        // The notes: a scroll shell around the one appPmdDialogScroll region,
        // scrolled by the directive on the y axis, named.
        expect(shell.tagName.toLowerCase()).toBe('app-pmd-scroll-shell');
        expect(shell.classList.contains('stacked-section')).toBe(true);
        expect(shell.classList.contains('stacked-section--floor')).toBe(false);
        const notes = shell.querySelector<HTMLElement>(':scope > .notes')!;
        expect(notes.hasAttribute('data-pmd-scroll-region')).toBe(true);
        expect(notes.classList.contains('pmd-autoscroll-y')).toBe(true);
        expect(notes.style.overflowY).toBe('auto');
        expect(notes.getAttribute('role')).toBe('region');
        const labelId = notes.getAttribute('aria-labelledby')!;
        expect(el.querySelector(`[id="${labelId}"]`)!.textContent!.trim()).toBe('Announcements');
        expect(el.querySelectorAll('[data-pmd-scroll-region]')).toHaveLength(1);

        // The list: the section that holds, with the window and the rail
        // as its two children, so its floor is one row plus the rail.
        expect(pane.classList.contains('pane')).toBe(true);
        expect(pane.classList.contains('stacked-section')).toBe(true);
        expect(pane.classList.contains('stacked-section--floor')).toBe(true);
        expect(Array.from(pane.children).map(child => child.tagName.toLowerCase() + (child.className ? `.${child.className}` : '')))
            .toEqual(['div.window', 'app-pmd-cursor-rail']);
        expect(pane.querySelector(':scope > .window > .missions')).not.toBeNull();
        expect(pane.hasAttribute('data-pmd-scroll-region')).toBe(false);

        // The other tabs have no announcements: the stack is the list alone.
        clickTab(el, 'Story');
        expect(el.querySelector('.notes')).toBeNull();
        expect(Array.from(el.querySelector('.tab-panel')!.children).map(child => child.className))
            .toEqual(['pane stacked-section stacked-section--floor']);
    });

    /**
     * The floors are arithmetic, the same way a row's height is: the notes
     * keep one line of their first note and never more than half the panel,
     * and the list's window keeps exactly one .mission stride — the row's
     * own min-height plus its margin — so a change to the row that is not
     * carried to the floor fails here rather than clipping the last row.
     */
    it('floors the notes at one note line under a cap, and the list at one row stride', () => {
        const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
        const source = readFileSync(join(nodeProcess?.cwd() ?? '',
            'src/app/features/town/ui/dialog/bulletin-board-dialog/bulletin-board-dialog.component.ts'), 'utf8');
        const rule = (selector: string) => {
            const match = new RegExp(`\\n\\s*${selector.replace(/[.-]/g, m => `\\${m}`)} \\{([^}]*)\\}`).exec(source);
            expect(match, selector).not.toBeNull();
            return match![1];
        };
        const decl = (body: string, property: string) => new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+);`).exec(body)?.[1].trim();

        const yielding = rule('.stacked-section');
        expect(decl(yielding, 'flex')).toBe('0 1 auto');
        expect(decl(yielding, 'min-height')).toBe(
            'calc(max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))) * 1.45 + 14px)',
        );
        expect(decl(yielding, 'max-height')).toBe('50%');
        // The notes' line: the floor's 11px (held to the phone text floor)
        // and 1.45 are the first note's.
        const firstNote = rule('.post-notice');
        expect(decl(firstNote, 'font-size')).toBe('max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)))');
        expect(decl(firstNote, 'line-height')).toBe('1.45');
        expect(decl(firstNote, 'padding')).toBe('6px 8px');

        const holding = rule('.stacked-section--floor');
        expect(decl(holding, 'flex')).toBe('1 1 auto');
        expect(decl(holding, 'min-height')).toBe('auto');
        expect(decl(holding, 'max-height')).toBe('none');

        const row = rule('.mission');
        expect(decl(row, 'min-height')).toBe('calc(38px * var(--ui-font-scale, 1))');
        expect(decl(row, 'margin-bottom')).toBe('4px');
        expect(decl(rule('.window'), 'min-height')).toBe('calc(38px * var(--ui-font-scale, 1) + 4px)');
        // Nothing in the board states its own scroller: the notes' overflow
        // is the directive's host binding (dialog-scroll-ownership.spec.ts).
        expect(source.slice(source.indexOf('styles: ['))).not.toMatch(/overflow(?:-y)?\s*:\s*(?:auto|hidden)/);
    });

    /**
     * Once the notes overflow, the scroll shell's bar is their keyboard and
     * pad stop: a real scrollbar control naming the notes, which
     * DialogService scrolls on Up/Down. jsdom has no layout, so the
     * overflow is stubbed and the region re-measured, as the region's own
     * spec does.
     */
    it('gives overflowing notes a named scrollbar stop', async () => {
        const el = await render();
        const notes = el.querySelector<HTMLElement>('.notes')!;
        expect(el.querySelector('[data-pmd-scrollbar-control]')).toBeNull();
        Object.defineProperty(notes, 'scrollHeight', { configurable: true, get: () => 300 });
        Object.defineProperty(notes, 'clientHeight', { configurable: true, get: () => 60 });
        fixture.debugElement.query(By.css('.notes')).injector.get(PmdDialogScrollDirective).remeasure();
        fixture.detectChanges();
        const bar = el.querySelector<HTMLElement>('app-pmd-scroll-shell.stacked-section [data-pmd-scrollbar-control]')!;
        expect(bar).not.toBeNull();
        expect(bar.getAttribute('role')).toBe('scrollbar');
        expect(bar.getAttribute('tabindex')).toBe('0');
        expect(bar.getAttribute('aria-controls')).toBe(notes.id);
        expect(bar.getAttribute('aria-label')).toBe('Announcements');
    });

    /**
     * The frame's header X is the board's one Close (#3392): no footer
     * button, so the footer collapses and nothing on the board is named
     * Close but the X.
     */
    it('has no footer Close; the frame X is the one Close', async () => {
        const el = await render();
        expect(el.querySelector('[pmdDialogFooter]')).toBeNull();
        expect(el.querySelector('.action.close')).toBeNull();
        const closes = Array.from(el.querySelectorAll('button')).filter(button =>
            (button.getAttribute('aria-label') ?? button.textContent ?? '').trim().toLowerCase().includes('close'));
        expect(closes).toEqual([el.querySelector('[data-pmd-frame-close]')]);
    });

    const rescueJob = (extra: Partial<RescueJob> = {}): RescueJob => ({
        id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 2, seed: '123',
        teamName: 'Public team', leaderSpecies: 'Pikachu', status: 'claimed',
        createdAt: '2026-10-14T00:00:00Z', ...extra,
    });
    function rescueProviders(jobs: RescueJob[], states: unknown[] = []) {
        TestBed.overrideProvider(ProgressionService, { useValue: { refresh: async () => ({ dungeons: new Set(['tiny-woods']) }) } });
        const cancel = vi.fn().mockResolvedValue(null);
        const complete = vi.fn().mockResolvedValue({ kind: 'unavailable' });
        const lapsedClaimState = vi.fn().mockResolvedValue('gone');
        const claimOutcome = vi.fn().mockResolvedValue({ kind: 'gone' });
        const release = vi.fn().mockResolvedValue({ kind: 'unavailable' });
        const drop = vi.fn().mockResolvedValue({ kind: 'unavailable' });
        const listMine = vi.fn(async () => jobs);
        const confirm = vi.fn().mockResolvedValue(true);
        const closed = new Subject<void>();
        TestBed.overrideProvider(DialogRef, { useValue: { close: vi.fn(), closed } });
        TestBed.overrideProvider(PmdAuthService, { useValue: { isSignedIn: () => true, user: () => ({ id: 1 }) } });
        TestBed.overrideProvider(RescueService, { useValue: { listOpen: async () => openJobs, listMine, cancel, complete, lapsedClaimState, claimOutcome, release, drop } });
        TestBed.overrideProvider(DialogService, { useValue: { confirm, open: vi.fn() } });
        TestBed.overrideProvider(TranslationService, { useValue: { instant: (key: string, params?: { name?: string; time?: string; team?: string; title?: string }) =>
            key === 'story.rescue.waiting-set-out' ? `Waiting for ${params?.name} to set out` :
                key === 'story.rescue.set-out-within' ? `Enter the dungeon within ${params?.time}` :
                    key === 'story.rescue.time-left' ? `${params?.time} left` :
                        /^story\.rescue\.(release|give-up|given-up|on-the-way)/.test(key) && params
                            ? `${key}(${Object.values(params).filter(value => value != null).join(',')})`
                            : boardInstant(key, params) } });
        const clearRunState = vi.fn();
        TestBed.overrideProvider(DatabaseService, { useValue: { listRunStates: async () => states, clearRunState,
            getProgress: async () => ({ clearedIds: [], highestUnlockedIndex: 1 }) } });
        return { cancel, complete, confirm, closed, clearRunState, lapsedClaimState, claimOutcome, release, drop, listMine };
    }
    /** What the board's open list answers, for the claim tests; empty unless a test seeds it. */
    let openJobs: RescueJob[] = [];
    beforeEach(() => { openJobs = []; });
    const buttonNamed = (el: HTMLElement, text: string) =>
        [...el.querySelectorAll<HTMLButtonElement>('.missions button')].find(button => button.textContent?.trim() === text);
    const noticeOf = () => (fixture.componentInstance as unknown as { notice: () => string }).notice();
    const settle = async () => {
        for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    };

    it.each([
        [true, false, true], [false, true, false], [undefined, true, true], [undefined, false, false],
    ] as const)('uses postedByMe=%s with local SOS=%s for owner controls', async (postedByMe, local, own) => {
        rescueProviders([rescueJob({ postedByMe })], local ? [{ id: 'run', status: 'awaiting-rescue', rescueJobId: 42 }] : []);
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.textContent!.includes('story.rescue.my-sos')).toBe(own);
        expect([...el.querySelectorAll('button')].some(button => button.textContent?.trim() === 'story.rescue.withdraw')).toBe(own);
    });

    it('joins accepted jobs to private mine names and renders countdown outside live regions', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(new Date('2026-10-14T12:00:00Z'));
        onTestFinished(() => { vi.useRealTimers(); });
        const h = rescueProviders([rescueJob({ postedByMe: false, claimedByName: 'Brave Badge', claimExpiresAt: '2026-10-14T12:01:00Z' })]);
        missionDocs = [{ id: 'player-rescue-42', status: 'accepted', missionJson: rescueJobToMission(rescueJob()), progress: {} }];
        const el = await render();
        clickTab(el, 'Accepted');
        expect(el.textContent).toContain('Enter the dungeon within 1m');
        expect(el.querySelector('.mission-detail')!.closest('[role="status"], [aria-live]')).toBeNull();
        await vi.advanceTimersByTimeAsync(60_000);
        fixture.detectChanges();
        expect(el.textContent).toContain('story.rescue.revalidate');
        const now = (fixture.componentInstance as unknown as { now: { set(value: number): void } }).now;
        const writes = vi.spyOn(now, 'set');
        h.closed.next();
        fixture.detectChanges();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(writes).not.toHaveBeenCalled();
        fixture.destroy();
    });

    it('uses a generic claim without deriving a name or a deadline', async () => {
        rescueProviders([rescueJob({ postedByMe: true, claimedAt: '2026-10-14T12:00:00Z' })]);
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.textContent).toContain('story.rescue.waiting-set-out-unnamed');
        expect(el.textContent).toContain('story.rescue.time-unavailable');
        expect(el.textContent).not.toContain('Public team');
    });

    it('awaits cancellation and leaves local frozen loot untouched on unavailable or refused cancellation', async () => {
        const state = { id: 'run', status: 'awaiting-rescue', rescueJobId: 42, dungeonId: 'tiny-woods', inventory: [{ itemKey: 'joy_seed', count: 4 }], walletAtCollapse: 200 };
        const h = rescueProviders([rescueJob({ postedByMe: true, claimedByName: 'Badge' })], [state]);
        const el = await render();
        clickTab(el, 'Rescues');
        const button = [...el.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'story.rescue.withdraw')!;
        button.focus();
        button.click();
        await fixture.whenStable();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultTo: 'cancel', body: expect.stringContaining('withdraw-claimed-held') }));
        expect(h.cancel).toHaveBeenCalledWith(42);
        expect(h.clearRunState).not.toHaveBeenCalled();
        expect(state.inventory).toEqual([{ itemKey: 'joy_seed', count: 4 }]);
        h.cancel.mockResolvedValue(rescueJob({ status: 'claimed' }));
        button.click();
        await fixture.whenStable();
        expect(h.clearRunState).not.toHaveBeenCalled();
    });

    it('refreshes authoritative ownership after cross-device cancellation rather than replacing it with the cancel DTO', async () => {
        const jobs = [rescueJob({ postedByMe: true })];
        const h = rescueProviders(jobs);
        h.cancel.mockImplementation(async () => {
            jobs[0] = rescueJob({ postedByMe: true, status: 'cancelled' });
            return rescueJob({ status: 'cancelled' });
        });
        const el = await render();
        clickTab(el, 'Rescues');
        [...el.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'story.rescue.withdraw')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        // The re-read list, not the DTO, decides: the withdrawn call is over,
        // so it leaves the board rather than lingering as "Cancelled".
        expect(el.textContent).not.toContain('story.rescue.my-sos');
        expect(el.textContent).not.toContain('story.rescue.status-cancelled');
        expect(h.clearRunState).not.toHaveBeenCalled();
    });

    it.each(['expired', 'rescued', 'cancelled'] as const)('drops a finished (%s) SOS of my own instead of a dead Withdraw', async status => {
        rescueProviders([
            rescueJob({ id: 41, postedByMe: true, status }),
            rescueJob({ id: 42, postedByMe: true, status: 'open' }),
        ], [{ id: 'run', status: 'awaiting-rescue', rescueJobId: 41 }]);
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.textContent).not.toContain(`story.rescue.status-${status}`);
        const withdraws = [...el.querySelectorAll<HTMLButtonElement>('button')]
            .filter(button => button.textContent?.trim() === 'story.rescue.withdraw');
        expect(withdraws).toHaveLength(1);
        expect(withdraws[0].disabled).toBe(false);
        expect(withdraws[0].getAttribute('aria-disabled')).not.toBe('true');
        expect(el.textContent).toContain('story.rescue.status-open');
    });

    it('routes withdrawn frozen loot through one real durable Hub review despite concurrent callers', async () => {
        const jobs = [rescueJob({ postedByMe: true })];
        const state = { id: 'tiny-woods', runSeed: 42, updatedAt: 'frozen', status: 'awaiting-rescue',
            rescueJobId: 42, dungeonId: 'tiny-woods', inventory: [{ itemKey: 'oran_berry', count: 4 }], rescueRewardItem: 'joy_seed' };
        const h = rescueProviders(jobs, [state]);
        const financial = fakeDatabaseService({ profile: [{ ...PROFILE, id: 'main', money: 200, storyFlags: {} }], runStates: [state] });
        TestBed.overrideProvider(DatabaseService, { useValue: financial.service });
        TestBed.overrideProvider(SaveService, { useFactory: () => new SaveService() });
        const save = TestBed.inject(SaveService);
        vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 64, home: 64, materials: 64, exclusive: 64 });
        let releaseMoney!: () => void;
        let releaseStorage!: () => void;
        const moneyGate = new Promise<void>(resolve => { releaseMoney = resolve; });
        const storageGate = new Promise<void>(resolve => { releaseStorage = resolve; });
        const mutate = save.mutateProfile.bind(save);
        let profileWrites = 0;
        const mutateProfile = vi.spyOn(save, 'mutateProfile').mockImplementation(async change => {
            if (++profileWrites === 1) await moneyGate;
            return mutate(change);
        });
        const database: DatabaseService = financial.service;
        const write = database.withSaveMutation.bind(database);
        let mutations = 0;
        vi.spyOn(database, 'withSaveMutation').mockImplementation((generation, active, mutation) =>
            write(generation, active, async owned => {
                // The wallet's hold, the settlement's identity, its debit, then its goods.
                if (++mutations === 4) await storageGate;
                return mutation(owned);
            }));
        const cleared = vi.spyOn(database, 'clearFrozenCollapse');
        h.cancel.mockImplementation(async () => { jobs[0] = rescueJob({ status: 'cancelled', postedByMe: true }); return jobs[0]; });
        const el = await render();
        const hub = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, auth: TestBed.inject(PmdAuthService), scene: { isActive: () => true },
            run: { isActive: () => false }, awaitRejoinFollow: async () => {}, rescueOffers: { reconcile: async () => {} }, db: financial.service, save,
            gatheringLine: { during: (work: Promise<unknown>) => work }, rescue: TestBed.inject(RescueService), rescueCodes: { finishAllClear: async () => 'none' }, dialogService: { confirm: async () => true }, trans: { instant: (key: string) => key },
        }) as HubWorldScene;
        const review = () => HubWorldScene.prototype['resolveFrozenRun'].call(hub);
        const eventReviews: Promise<void>[] = [];
        const emit = vi.spyOn(EventBus, 'emit').mockImplementation(event => {
            if (event === AppEvents.OPEN_EXPEDITION_REVIEW) eventReviews.push(review());
            return true;
        });
        clickTab(el, 'Rescues');
        const withdrawing = fixture.componentInstance['withdrawSos'](jobs[0]);
        await new Promise(resolve => setTimeout(resolve, 0));
        const concurrent = review();
        await new Promise(resolve => setTimeout(resolve, 0));
        try {
            expect(mutateProfile).toHaveBeenCalledTimes(1);
            expect(cleared).not.toHaveBeenCalled();
            expect(emit).toHaveBeenCalledWith(AppEvents.OPEN_EXPEDITION_REVIEW, {});
            releaseMoney(); await new Promise(resolve => setTimeout(resolve, 0));
            expect((await save.getStorage()).reduce((sum, row) => sum + row.qty, 0)).toBe(0);
            expect(cleared).not.toHaveBeenCalled();
        } finally {
            releaseMoney(); releaseStorage();
            await Promise.all([withdrawing, concurrent, ...eventReviews]); emit.mockRestore();
        }
        expect((await save.getProfile()).money).toBe(200 * (1 - BALANCE.collapseMoneyLossPct));
        expect(Object.fromEntries((await save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty])))
            .toEqual({ oran_berry: 2, joy_seed: 1 });
        expect(cleared).toHaveBeenCalledTimes(1);
    });

    it.each(['closed', 'account'] as const)('does not dispatch late withdrawal settlement after %s replacement', async change => {
        const jobs = [rescueJob({ postedByMe: true })];
        const states = [{ id: 'run', status: 'awaiting-rescue', rescueJobId: 42 }];
        const h = rescueProviders(jobs, states);
        let release!: (job: RescueJob) => void;
        h.cancel.mockImplementation(() => new Promise<RescueJob>(resolve => { release = resolve; }));
        let account = 1;
        TestBed.overrideProvider(PmdAuthService, { useValue: { isSignedIn: () => true, user: () => ({ id: account }), get accountVersion() { return account; } } });
        await render();
        const emit = vi.spyOn(EventBus, 'emit');
        try {
            const withdrawal = fixture.componentInstance['withdrawSos'](jobs[0]);
            await new Promise(resolve => setTimeout(resolve, 0));
            if (change === 'closed') h.closed.next();
            else account++;
            release(rescueJob({ status: 'cancelled' }));
            await withdrawal;
            expect(emit).not.toHaveBeenCalledWith(AppEvents.OPEN_EXPEDITION_REVIEW, {});
            expect(h.clearRunState).not.toHaveBeenCalled();
            expect(states).toHaveLength(1);
        } finally { emit.mockRestore(); }
    });

    it.each(['rescue-withdrawn', 'claim-expired'])('revalidates an old eager completed rescue before any reward writes: %s', async code => {
        const h = rescueProviders([]);
        h.complete.mockResolvedValue({ kind: 'refused', code });
        const abandonMission = vi.fn();
        const setMissionStatus = vi.fn();
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs, expireBoardMissions: async () => [],
            abandonMission, setMissionStatus } });
        missionDocs = [{ id: 'player-rescue-42', status: 'completed', missionJson: rescueJobToMission(rescueJob({ rewardItemId: 'joy_seed' })), progress: {} }];
        const el = await render();
        clickTab(el, 'Accepted');
        el.querySelector<HTMLButtonElement>('.missions button')!.click();
        await fixture.whenStable();
        expect(h.complete).toHaveBeenCalledWith(42);
        expect(abandonMission).toHaveBeenCalledWith('player-rescue-42');
        expect(TestBed.inject(ItemGrantService).grant).not.toHaveBeenCalled();
        expect(setMissionStatus).not.toHaveBeenCalled();
    });

    // Owner 2026-12-02: the SOS offer is the rescuer's on success, paid from
    // the server's copy of the job at the completion, never the claim-time
    // snapshot the mission carries.
    it.each([
        ['joy_seed', 'oran_berry', 'oran_berry'],
        ['joy_seed', null, null],
        [null, 'no_such_item', null],
    ] as const)('pays the offer the completion names (claimed %s, completed %s)', async (atClaim, atCompletion, paid) => {
        const h = rescueProviders([]);
        h.complete.mockResolvedValue({ kind: 'success', job: rescueJob({ status: 'rescued', rewardItemId: atCompletion }), reward: 'full' });
        const setMissionStatus = vi.fn().mockResolvedValue(true);
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
            expireBoardMissions: async () => [], setMissionStatus, claimMissionReward: vi.fn().mockResolvedValue({ claimed: true, crossed: [] }),
            clearMissionClaimReceipts: vi.fn(), mutateProfile: vi.fn() } });
        missionDocs = [{ id: 'player-rescue-42', status: 'completed', missionJson: rescueJobToMission(rescueJob({ rewardItemId: atClaim })), progress: {} }];
        const el = await render();
        clickTab(el, 'Accepted');
        el.querySelector<HTMLButtonElement>('.missions button')!.click();
        for (let i = 0; i < 3; i++) await new Promise(resolve => setTimeout(resolve, 0));
        const grant = TestBed.inject(ItemGrantService).grant as ReturnType<typeof vi.fn>;
        const bonus = grant.mock.calls.map(([request]) => request as { id: string; itemId: string }).filter(request => request.id.endsWith(':bonus'));
        expect(bonus.map(request => request.itemId)).toEqual(paid ? [paid] : []);
        expect(setMissionStatus).toHaveBeenCalledWith('player-rescue-42', 'claimed', expect.objectContaining({ via: 'board' }));
    });

    /** A completed board rescue turned in, the server refusing it; what the board then did. */
    async function turnInRefused(setup: (h: ReturnType<typeof rescueProviders>) => void) {
        const h = rescueProviders([]);
        setup(h);
        const abandonMission = vi.fn();
        const setMissionStatus = vi.fn();
        const updateMissionProgress = vi.fn(async (id: string, patch: Record<string, boolean>) => {
            missionDocs = (missionDocs as PmdMissionDoc[]).map(doc => doc.id === id ? { ...doc, progress: { ...doc.progress, ...patch } } : doc);
        });
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs, expireBoardMissions: async () => [],
            abandonMission, setMissionStatus, updateMissionProgress } });
        missionDocs = [{ id: 'player-rescue-42', status: 'completed', missionJson: rescueJobToMission(rescueJob()), progress: {} }];
        const el = await render();
        clickTab(el, 'Accepted');
        el.querySelector<HTMLButtonElement>('.missions button')!.click();
        for (let i = 0; i < 3; i++) await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        const notice = (fixture.componentInstance as unknown as { notice: () => string }).notice();
        return { ...h, abandonMission, setMissionStatus, notice };
    }

    // api-time #552: a completion under a minute after its claim keeps the
    // claim, so the job stays completed here and turns in a little later.
    it('keeps a too-soon turn-in and pays nothing yet', async () => {
        const h = await turnInRefused(h => h.complete.mockResolvedValue({ kind: 'refused', code: 'rescue-too-soon' }));
        expect(h.notice).toBe('story.rescue.too-soon');
        expect(h.abandonMission).not.toHaveBeenCalled();
        expect(h.setMissionStatus).not.toHaveBeenCalled();
        expect(h.lapsedClaimState).not.toHaveBeenCalled();
        expect(TestBed.inject(ItemGrantService).grant).not.toHaveBeenCalled();
    });

    it('offers a lapsed claim again at the turn-in and keeps the job when it is claimed', async () => {
        const h = await turnInRefused(h => {
            h.complete.mockResolvedValue({ kind: 'refused', code: 'claim-expired' });
            h.lapsedClaimState.mockResolvedValue('claimable');
            h.claimOutcome.mockResolvedValue({ kind: 'claimed', job: rescueJob() });
        });
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'story.rescue.reclaim-title' }), undefined);
        expect(h.claimOutcome).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.notice).toBe('story.rescue.reclaimed');
        expect(h.abandonMission).not.toHaveBeenCalled();
        expect(h.setMissionStatus).not.toHaveBeenCalled();
    });

    // The new claim lapses 20 minutes after it is made (api-time's
    // `RESCUE_CLAIM_START_WINDOW_MS`), so somebody has to ask again before
    // that. Nobody did: a rescuer who came back later was asked to claim the
    // same rescue again, every time, and it never turned in.
    it('keeps asking for the confirmation of a rescue claimed again, as its notice promises', async () => {
        const h = await turnInRefused(h => {
            h.complete.mockResolvedValueOnce({ kind: 'refused', code: 'claim-expired' })
                .mockResolvedValue({ kind: 'refused', code: 'rescue-too-soon' });
            h.lapsedClaimState.mockResolvedValue('claimable');
            h.claimOutcome.mockResolvedValue({ kind: 'claimed', job: rescueJob() });
        });
        expect(h.notice).toBe('story.rescue.reclaimed');
        expect(h.complete).toHaveBeenCalledTimes(2);
        expect(TestBed.inject(RescueConfirmService).retrying(42)).toBe(true);
        // The square may ask for it again after a reload: there is a claim.
        expect(rescueClaimLapsed(missionDocs[0] as PmdMissionDoc)).toBe(false);
    });

    it('says so when a turn-in breaks, and leaves the job on the list', async () => {
        const h = await turnInRefused(h => h.complete.mockRejectedValue(new Error('broken')));
        expect(h.notice).toBe('story.turn-in-summary.failed');
        expect(h.abandonMission).not.toHaveBeenCalled();
        expect(h.setMissionStatus).not.toHaveBeenCalled();
    });

    it('says a finished rescue needs a sign-in, and keeps it', async () => {
        const h = await turnInRefused(h => h.complete.mockResolvedValue({ kind: 'unavailable', signedOut: true }));
        expect(h.notice).toBe('story.rescue.turn-in-signed-out');
        expect(h.abandonMission).not.toHaveBeenCalled();
    });

    it('says on the row that a finished rescue waits, and that it holds no place', async () => {
        rescueProviders([]);
        missionDocs = [
            { id: 'player-rescue-42', status: 'completed', missionJson: rescueJobToMission(rescueJob()), progress: {} },
            { id: 'player-rescue-43', status: 'accepted', missionJson: rescueJobToMission(rescueJob({ id: 43 })), progress: {} },
        ];
        const el = await render();
        clickTab(el, 'Accepted');
        const rows = [...el.querySelectorAll<HTMLElement>('.missions .mission')];
        expect(rows.map(row => row.textContent?.includes('story.rescue.finished-waiting'))).toEqual([true, false]);
    });

    it('takes a new rescue while finished ones still wait for the guild', async () => {
        const h = rescueProviders([]);
        openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Fallen' })];
        h.claimOutcome.mockResolvedValue({ kind: 'gone' });
        missionDocs = Array.from({ length: BOARD.maxAcceptedMissions }, (_, i) => ({
            id: `player-rescue-${100 + i}`, boardDate: '', status: 'completed', progress: { reached: true },
            missionJson: rescueJobToMission(rescueJob({ id: 100 + i })), acceptedAt: '2026-12-26T08:00:00.000Z',
        }));
        TestBed.overrideProvider(ProgressService, { useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => false } });
        const el = await render();
        clickTab(el, 'Rescues');
        [...el.querySelectorAll<HTMLButtonElement>('.missions button')]
            .find(button => button.getAttribute('aria-label')?.includes('Team Fallen'))!.click();
        await settle();
        expect(h.claimOutcome).toHaveBeenCalledExactlyOnceWith(77);
    });

    it.each([
        ['declined', 'claimable', false, 'story.rescue.claim-expired', true],
        ['no longer open', 'gone', true, 'story.rescue.claim-taken', true],
        ['unreachable', 'unreachable', true, 'story.rescue.reclaim-unavailable', false],
    ] as const)('settles a lapsed claim that is %s', async (_case, state, agree, notice, abandons) => {
        const h = await turnInRefused(h => {
            h.complete.mockResolvedValue({ kind: 'refused', code: 'claim-expired' });
            h.lapsedClaimState.mockResolvedValue(state);
            h.confirm.mockResolvedValue(agree);
        });
        expect(h.notice).toBe(notice);
        expect(h.abandonMission).toHaveBeenCalledTimes(abandons ? 1 : 0);
        // A job the list leaves out is still asked for: the claim is the last word.
        expect(h.claimOutcome).toHaveBeenCalledTimes(state === 'gone' ? 1 : 0);
        expect(rescueClaimLapsed(missionDocs[0] as PmdMissionDoc)).toBe(true);
        expect(h.setMissionStatus).not.toHaveBeenCalled();
    });

    // ─── Parent #5694: set-out, Give up, Release, claim-barred ───

    it('tells the poster their rescuer is on the way once the server stamps startedAt', async () => {
        rescueProviders([rescueJob({ postedByMe: true, claimedByName: 'Badge', startedAt: '2026-10-14T12:00:00Z', claimExpiresAt: '2099-01-01T00:00:00Z' })]);
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.textContent).toContain('story.rescue.on-the-way(Badge)');
        expect(el.textContent).not.toContain('to set out');
    });

    it("puts a Release row under my claimed SOS, aria-disabled until the server's releasableAt, saying when it opens", async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
        onTestFinished(() => { vi.useRealTimers(); });
        const h = rescueProviders([rescueJob({ postedByMe: true, claimedByName: 'Badge', startedAt: '2026-12-08T11:30:00Z',
            claimExpiresAt: '2026-12-08T17:30:00Z', releasableAt: '2026-12-08T12:30:00Z' })]);
        const el = await render();
        clickTab(el, 'Rescues');
        // Withdraw keeps its row and its penalty; Release is a row of its own.
        expect(buttonNamed(el, 'story.rescue.withdraw')).toBeDefined();
        const release = buttonNamed(el, 'story.rescue.release')!;
        expect(release.getAttribute('aria-disabled')).toBe('true');
        expect(release.disabled).toBe(false); // focusable, like every board row
        expect(release.getAttribute('aria-label')).toBe('story.rescue.release-name(Badge): story.rescue.release-locked(30m)');
        expect(el.textContent).toContain('story.rescue.release-name(Badge)');
        release.click();
        await settle();
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.release).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(30 * 60_000);
        fixture.detectChanges();
        const open = buttonNamed(el, 'story.rescue.release')!;
        expect(open.getAttribute('aria-disabled')).toBeNull();
        expect(open.getAttribute('aria-label')).toBe('story.rescue.release-name(Badge)');
        expect(el.textContent).toContain('story.rescue.release-ready');
        fixture.destroy();
    });

    it('offers no Release on an open SOS, nor on a rescue I claimed', async () => {
        rescueProviders([rescueJob({ id: 41, postedByMe: true, status: 'open' }), rescueJob({ id: 42, postedByMe: false })]);
        const el = await render();
        clickTab(el, 'Rescues');
        expect(buttonNamed(el, 'story.rescue.release')).toBeUndefined();
    });

    it('releases after a confirm that sets it apart from Withdraw, then re-reads the board', async () => {
        const jobs = [rescueJob({ postedByMe: true, claimedByName: 'Badge', releasableAt: null })];
        const h = rescueProviders(jobs);
        h.release.mockImplementation(async () => {
            jobs[0] = rescueJob({ postedByMe: true, status: 'open', claimedByName: null });
            return { kind: 'released', job: rescueJob({ status: 'open' }) };
        });
        const el = await render();
        clickTab(el, 'Rescues');
        const reads = h.listMine.mock.calls.length;
        buttonNamed(el, 'story.rescue.release')!.click();
        await settle();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.rescue.release-title(Badge)', body: 'story.rescue.release-body',
            confirmLabel: 'story.rescue.release', defaultTo: 'cancel' }));
        expect(h.release).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.cancel).not.toHaveBeenCalled();
        expect(h.clearRunState).not.toHaveBeenCalled();
        expect(noticeOf()).toBe('story.rescue.released');
        expect(h.listMine.mock.calls.length).toBeGreaterThan(reads);
        expect(buttonNamed(el, 'story.rescue.release')).toBeUndefined();
        expect(el.textContent).toContain('story.rescue.status-open');
    });

    it.each([
        [{ kind: 'too-soon' }, 'story.rescue.release-too-soon'],
        [{ kind: 'refused' }, 'story.rescue.release-refused'],
        [{ kind: 'unavailable' }, 'story.rescue.release-unavailable'],
    ] as const)('says what a refused release (%o) means, and changes nothing', async (answer, notice) => {
        const h = rescueProviders([rescueJob({ postedByMe: true, claimedByName: 'Badge' })]);
        h.release.mockResolvedValue(answer);
        const el = await render();
        clickTab(el, 'Rescues');
        buttonNamed(el, 'story.rescue.release')!.click();
        await settle();
        expect(noticeOf()).toBe(notice);
        expect(h.cancel).not.toHaveBeenCalled();
        expect(buttonNamed(el, 'story.rescue.release')).toBeDefined();
    });

    function claimedRescueDoc(extra: Partial<RescueJob> = {}) {
        const abandonMission = vi.fn().mockResolvedValue(undefined);
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
            expireBoardMissions: async () => [], abandonMission } });
        missionDocs = [{ id: 'player-rescue-42', status: 'accepted', missionJson: rescueJobToMission(rescueJob({ teamName: 'Team Fallen', ...extra })), progress: {} }];
        return abandonMission;
    }

    it('gives up a claimed rescue on the server, then says the SOS is back and cannot be taken again', async () => {
        const h = rescueProviders([rescueJob({ postedByMe: false })]);
        const abandonMission = claimedRescueDoc();
        h.drop.mockResolvedValue({ kind: 'dropped', job: rescueJob({ status: 'open' }) });
        const el = await render();
        clickTab(el, 'Accepted');
        const giveUp = buttonNamed(el, 'story.rescue.give-up')!;
        expect(giveUp.getAttribute('aria-label')).toMatch(/^story\.rescue\.give-up-aria\(/);
        giveUp.click();
        await settle();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.rescue.give-up-title', body: 'story.rescue.give-up-body(Team Fallen)', defaultTo: 'cancel' }));
        expect(h.drop).toHaveBeenCalledExactlyOnceWith(42);
        expect(abandonMission).toHaveBeenCalledExactlyOnceWith('player-rescue-42');
        expect(noticeOf()).toBe('story.rescue.given-up(Team Fallen)');
    });

    it('keeps the rescue when the player backs out, or the guild cannot be reached', async () => {
        const h = rescueProviders([]);
        const abandonMission = claimedRescueDoc();
        h.confirm.mockResolvedValueOnce(false);
        const el = await render();
        clickTab(el, 'Accepted');
        buttonNamed(el, 'story.rescue.give-up')!.click();
        await settle();
        expect(h.drop).not.toHaveBeenCalled();
        buttonNamed(el, 'story.rescue.give-up')!.click();
        await settle();
        expect(h.drop).toHaveBeenCalledOnce();
        expect(abandonMission).not.toHaveBeenCalled();
        expect(noticeOf()).toBe('story.rescue.give-up-unavailable');
    });

    it('takes a rescue whose claim had already ended off the list, saying so', async () => {
        const h = rescueProviders([]);
        const abandonMission = claimedRescueDoc();
        h.drop.mockResolvedValue({ kind: 'claim-expired' });
        const el = await render();
        clickTab(el, 'Accepted');
        buttonNamed(el, 'story.rescue.give-up')!.click();
        await settle();
        expect(abandonMission).toHaveBeenCalledExactlyOnceWith('player-rescue-42');
        expect(noticeOf()).toBe('story.rescue.give-up-ended');
    });

    it('keeps plain Abandon on a claimed rescue when signed out: there is no server to tell', async () => {
        claimedRescueDoc();
        const el = await render();
        clickTab(el, 'Accepted');
        expect(buttonNamed(el, 'story.rescue.give-up')).toBeUndefined();
        expect(el.querySelector('.missions button')!.textContent!.trim()).not.toBe('');
    });

    it('pins the Daily Descent once the Pit opens, and its button opens the gate on that run (doc 87 §4.4)', async () => {
        TestBed.overrideProvider(ProgressService, {
            useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => true },
        });
        const close = vi.fn();
        TestBed.overrideProvider(DialogRef, { useValue: { close } });
        const emit = vi.spyOn(EventBus, 'emit');
        const el = await render();
        const note = el.querySelector<HTMLElement>('[data-board-seeded]')!;
        expect(note.getAttribute('role')).toBe('note');
        expect(note.textContent).toContain(boardInstant('story.board.seeded.notice', { status: boardInstant('set_out.seeded.status.open') }));
        const open = note.querySelector<HTMLButtonElement>('[data-board-seeded-open]')!;
        expect(open.hasAttribute('libgamebtn')).toBe(true);
        open.click();
        expect(close).toHaveBeenCalledTimes(1);
        expect(emit).toHaveBeenCalledWith(AppEvents.OPEN_SEEDED_ENTRY, { mode: 'daily' });
    });

    it('says on the Daily Descent notice why a build on a newer generator cannot play today\'s run, never open (#7345)', async () => {
        TestBed.overrideProvider(ProgressService, {
            useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => true },
        });
        TestBed.overrideProvider(SEEDED_BUILD_GENERATOR, { useFactory: () => todaysGenerator(inject(ServerClock).gameDay()) + 1 });
        const day = TestBed.inject(ServerClock).gameDay();
        const release = { key: day, generatorVersion: todaysGenerator(day), seed: 1, releasedAt: '2026-10-01T07:00:00.000Z' };
        const released: SeededTodayResponse = {
            daily: { ...release, mode: 'daily' },
            weekly: { ...release, mode: 'weekly' },
            nextDayAt: '2099-01-01T07:00:00.000Z',
        };
        TestBed.inject(SeededReleaseStore).today.set(released);
        const el = await render();
        const why = seededGeneratorStatus(boardInstant, 'daily', day, released, todaysGenerator(day) + 1);
        expect(why).not.toBeNull();
        const note = el.querySelector<HTMLElement>('[data-board-seeded]')!;
        expect(note.textContent).toContain(boardInstant('story.board.seeded.notice', { status: why! }));
        expect(note.textContent).not.toContain('set_out.seeded.status.open');
        // The press still opens the gate on the run, which speaks the line.
        expect(note.querySelector('[data-board-seeded-open]')).not.toBeNull();
    });

    // ─── A notice with an action (doc 70 item 15, #6490) ───
    // No shipped notice carries one yet: these fixture rows do.

    const ACTION_ROWS: NoticeDef[] = [
        { id: 'fixture-letter', keyBase: 'story.fixture.letter', requires: {},
            action: { kind: 'read', beat: 'fixture.letter', labelKey: NOTICE_ACTION_LABELS.read } },
        { id: 'fixture-fee', keyBase: 'story.fixture.fee', requires: {},
            action: { kind: 'pay', beat: 'fixture.fee', labelKey: NOTICE_ACTION_LABELS.pay } },
        { id: 'fixture-no-scene', keyBase: 'story.fixture.no-scene', requires: {},
            action: { kind: 'read', beat: 'fixture.no-scene', labelKey: NOTICE_ACTION_LABELS.read } },
        { id: 'fixture-not-due', keyBase: 'story.fixture.not-due', requires: {},
            action: { kind: 'read', beat: 'fixture.not-due', labelKey: NOTICE_ACTION_LABELS.read } },
    ];

    function actionNotices(): void {
        const scene: BoardBeatScene = async () => true;
        TestBed.overrideProvider(BOARD_NOTICE_ROWS, { useValue: ACTION_ROWS });
        TestBed.overrideProvider(BOARD_BEAT_SCENES, { useValue: new Map([
            ['fixture.letter', scene], ['fixture.fee', scene], ['fixture.not-due', scene],
        ]) });
        TestBed.overrideProvider(StoryDirectorService, { useValue: {
            dueBeat: async (beat: string) => (beat === 'fixture.not-due' ? null : { beat: { id: beat } }),
            moment: async () => ({ due: null, nudgeKeys: [] }),
        } });
    }

    const noticeCard = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-board-notice="${id}"]`)!;
    const noticeButton = (el: HTMLElement, id: string) =>
        noticeCard(el, id).querySelector<HTMLButtonElement>('[data-board-notice-action]');

    it("puts a notice's action on its card as the game's secondary button, labeled from the pack", async () => {
        actionNotices();
        const el = await render();
        const read = noticeButton(el, 'fixture-letter')!;
        expect(noticeCard(el, 'fixture-letter').getAttribute('role')).toBe('note');
        expect(noticeCard(el, 'fixture-letter').textContent).toContain('story.fixture.letter.notice');
        expect(read.tagName).toBe('BUTTON');
        expect(read.type).toBe('button');
        expect(read.hasAttribute('libgamebtn')).toBe(true);
        expect(read.getAttribute('variant')).toBe('secondary');
        expect(read.textContent!.trim()).toBe(enInstant('story.board.notice-action.read'));
        expect(read.disabled).toBe(false);
        expect(read.hasAttribute('aria-describedby')).toBe(false);
        expect(noticeCard(el, 'fixture-letter').querySelector('.pay-hint')).toBeNull();
    });

    it('says a pay notice is paid at the counter it names, and describes its button with that', async () => {
        actionNotices();
        const el = await render();
        const pay = noticeButton(el, 'fixture-fee')!;
        expect(pay.textContent!.trim()).toBe(enInstant('story.board.notice-action.pay'));
        const hint = noticeCard(el, 'fixture-fee').querySelector<HTMLElement>('.pay-hint')!;
        expect(hint.textContent!.trim()).toBe(enInstant('story.board.notice-action.pay-hint'));
        expect(pay.getAttribute('aria-describedby')).toBe(hint.id);
        expect(el.querySelectorAll(`[id="${hint.id}"]`)).toHaveLength(1);
    });

    it('shows no button for a beat with no scene or not due, and still pins the notice', async () => {
        actionNotices();
        const el = await render();
        for (const id of ['fixture-no-scene', 'fixture-not-due']) {
            expect(noticeCard(el, id).textContent).toContain(`story.fixture.${id.slice('fixture-'.length)}.notice`);
            expect(noticeButton(el, id), id).toBeNull();
        }
    });

    it('presses the action by pointer, Enter and Space, and the summary counts its notice', async () => {
        actionNotices();
        const pressed = vi.spyOn(BulletinBoardDialogComponent.prototype as unknown as { playNoticeAction(note: unknown): Promise<void> },
            'playNoticeAction').mockResolvedValue(undefined);
        onTestFinished(() => pressed.mockRestore());
        const el = await render();
        const read = noticeButton(el, 'fixture-letter')!;
        // The pad's A presses the focused control the same way: it is a
        // native, focusable button in the notes region.
        read.focus();
        expect(document.activeElement).toBe(read);
        read.click();
        expect(pressActivationKey(read, 'Enter')).toBe(true);
        expect(pressActivationKey(read, ' ')).toBe(true);
        expect(pressed).toHaveBeenCalledTimes(3);
        for (const [note] of pressed.mock.calls) expect(note).toEqual(expect.objectContaining({ id: 'fixture-letter' }));
    });

    it('grays every action out once one is pressed: one handoff per board', async () => {
        actionNotices();
        const el = await render();
        const instance = fixture.componentInstance as unknown as { noticeActionRequested: { set(value: boolean): void } };
        instance.noticeActionRequested.set(true);
        fixture.detectChanges();
        expect(noticeButton(el, 'fixture-letter')!.disabled).toBe(true);
        expect(noticeButton(el, 'fixture-fee')!.disabled).toBe(true);
    });

    it('pins no Daily Descent before Tiny Woods is cleared', async () => {
        const el = await render();
        expect(el.querySelector('[data-board-seeded]')).toBeNull();
    });

    it('says a barred last claimer cannot take the SOS again', async () => {
        const h = rescueProviders([]);
        openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Fallen' })];
        h.claimOutcome.mockResolvedValue({ kind: 'gone', barred: true });
        TestBed.overrideProvider(ProgressService, { useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => false } });
        const el = await render();
        clickTab(el, 'Rescues');
        const claim = [...el.querySelectorAll<HTMLButtonElement>('.missions button')]
            .find(button => button.getAttribute('aria-label')?.includes('Team Fallen'))!;
        claim.click();
        await settle();
        expect(h.claimOutcome).toHaveBeenCalledExactlyOnceWith(77);
        expect(noticeOf()).toBe('story.rescue.claim-barred');
        h.claimOutcome.mockResolvedValue({ kind: 'gone' });
        claim.click();
        await settle();
        expect(noticeOf()).toBe(enInstant('story.board.notice.claim-failed'));
    });

    // ─── A rescue in a dungeon that opened since the last cloud save (production, 2026-12-31) ───

    describe('a claim the server refuses because its save is older than the unlock', () => {
        const BEYOND = { kind: 'gone', beyondUnlocks: true };
        const CLAIMED = { kind: 'claimed', job: { ...rescueJob({ id: 77 }) } };

        /** The Rescues tab with one open SOS (77), and what the claim and the push answer. */
        async function board(pushSnapshot: () => Promise<boolean>) {
            const h = rescueProviders([]);
            openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Fallen' })];
            const push = vi.fn(pushSnapshot);
            const acceptMission = vi.fn().mockResolvedValue('accepted');
            TestBed.overrideProvider(SyncService, { useValue: { markDirty: vi.fn(), pushSnapshot: push } });
            TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
                expireBoardMissions: async () => [], acceptMission } });
            allUnlocked();
            const el = await render();
            clickTab(el, 'Rescues');
            const press = () => [...el.querySelectorAll<HTMLButtonElement>('.missions button')]
                .find(button => button.getAttribute('aria-label')?.includes('Team Fallen'))!.click();
            return { ...h, push, acceptMission, press };
        }

        it('pushes the save once, claims once more, and takes the rescue on', async () => {
            const h = await board(async () => true);
            h.claimOutcome.mockResolvedValueOnce(BEYOND).mockResolvedValueOnce(CLAIMED);
            h.press();
            await settle();
            expect(h.push).toHaveBeenCalledOnce();
            expect(h.claimOutcome.mock.calls).toEqual([[77], [77]]);
            expect(h.push.mock.invocationCallOrder[0]).toBeGreaterThan(h.claimOutcome.mock.invocationCallOrder[0]);
            expect(h.push.mock.invocationCallOrder[0]).toBeLessThan(h.claimOutcome.mock.invocationCallOrder[1]);
            expect(h.acceptMission).toHaveBeenCalledOnce();
            expect(noticeOf()).toBe(enInstant('story.board.notice.rescue-claimed', { dungeon: 'Tiny Woods' }));
        });

        it('says nothing changed when the push does not land, and sends no second claim', async () => {
            const h = await board(async () => false);
            h.claimOutcome.mockResolvedValue(BEYOND);
            h.press();
            await settle();
            expect(h.push).toHaveBeenCalledOnce();
            expect(h.claimOutcome).toHaveBeenCalledOnce();
            expect(h.acceptMission).not.toHaveBeenCalled();
            expect(noticeOf()).toBe('story.rescue.release-unavailable');
        });

        it('gives up on a push with no answer after claimPushWaitMs, and Claim works again', async () => {
            const h = await board(() => new Promise<boolean>(() => undefined));
            h.claimOutcome.mockResolvedValue(BEYOND);
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            onTestFinished(() => { vi.useRealTimers(); });
            h.press();
            await vi.advanceTimersByTimeAsync(BOARD.claimPushWaitMs - 1);
            expect(noticeOf()).toBe('');
            await vi.advanceTimersByTimeAsync(1);
            expect(noticeOf()).toBe('story.rescue.release-unavailable');
            h.press();
            await vi.advanceTimersByTimeAsync(0);
            expect(h.claimOutcome).toHaveBeenCalledTimes(2);
        });

        it.each([
            ['the same refusal', BEYOND, 'claim-failed'],
            ['gone', { kind: 'gone' }, 'claim-failed'],
            ['no answer', { kind: 'unavailable' }, 'claim-failed'],
        ])('a second claim answered with %s ends there: no second push, no third claim', async (_what, second, line) => {
            const h = await board(async () => true);
            h.claimOutcome.mockResolvedValueOnce(BEYOND).mockResolvedValue(second);
            h.press();
            await settle();
            expect(h.push).toHaveBeenCalledOnce();
            expect(h.claimOutcome).toHaveBeenCalledTimes(2);
            expect(h.acceptMission).not.toHaveBeenCalled();
            expect(noticeOf()).toBe(enInstant(`story.board.notice.${line}`));
        });

        it.each([
            ['taken or closed', { kind: 'gone' }],
            ['barred', { kind: 'gone', barred: true }],
            ['no answer', { kind: 'unavailable' }],
        ])('any other refusal (%s) pushes nothing and is not retried', async (_what, answer) => {
            const h = await board(async () => true);
            h.claimOutcome.mockResolvedValue(answer);
            h.press();
            await settle();
            expect(h.push).not.toHaveBeenCalled();
            expect(h.claimOutcome).toHaveBeenCalledOnce();
        });

        it('a double press sends one claim, and so does a press while the push is out', async () => {
            let land!: (landed: boolean) => void;
            const h = await board(() => new Promise<boolean>(resolve => { land = resolve; }));
            h.claimOutcome.mockResolvedValueOnce(BEYOND).mockResolvedValueOnce(CLAIMED);
            h.press();
            h.press();
            await settle();
            h.press();
            await settle();
            expect(h.claimOutcome).toHaveBeenCalledOnce();
            expect(h.push).toHaveBeenCalledOnce();
            land(true);
            await settle();
            expect(h.claimOutcome).toHaveBeenCalledTimes(2);
            expect(h.acceptMission).toHaveBeenCalledOnce();
        });

        it('takes no claim once the board was closed during the push', async () => {
            let land!: (landed: boolean) => void;
            const h = await board(() => new Promise<boolean>(resolve => { land = resolve; }));
            h.claimOutcome.mockResolvedValue(BEYOND);
            h.press();
            await settle();
            h.closed.next();
            land(true);
            await settle();
            expect(h.claimOutcome).toHaveBeenCalledOnce();
        });
    });

    it.each([
        ['the Pit', 'the-pit', 1],
        ['another dungeon', 'mt-thunder', 1],
        ["the rescue's own dungeon", 'tiny-woods', 0],
    ])('with a run saved in %s, the SOS is claimed only when that run is elsewhere', async (_where, dungeonId, asked) => {
        const h = rescueProviders([], [{ id: dungeonId, dungeonId, status: 'active', floorNumber: 3, inventory: [] }]);
        openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Fallen' })];
        TestBed.overrideProvider(ProgressService, { useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => false } });
        const el = await render();
        clickTab(el, 'Rescues');
        [...el.querySelectorAll<HTMLButtonElement>('.missions button')]
            .find(button => button.getAttribute('aria-label')?.includes('Team Fallen'))!.click();
        await settle();
        expect(h.claimOutcome).toHaveBeenCalledTimes(asked);
        expect(noticeOf()).toBe(asked
            ? enInstant('story.board.notice.claim-failed')
            : 'You have a saved expedition in Tiny Woods. Finish or abandon it before taking jobs there.');
    });

    it.each([
        ['elsewhere', 'mt-thunder', []],
        ["in the rescue's own dungeon", 'tiny-woods', []],
        ['elsewhere, a Pit run saved beside it', 'mt-thunder', ['the-pit']],
        ['elsewhere, an expedition saved beside it', 'mt-thunder', ['mt-blaze']],
    ])('with the own team waiting for a rescue %s, no SOS is claimed', async (_where, downIn, savedToo) => {
        const h = rescueProviders([], [
            ...savedToo.map(dungeonId => ({ id: dungeonId, dungeonId, status: 'active', floorNumber: 3, inventory: [] })),
            { id: downIn, dungeonId: downIn, status: 'awaiting-rescue', floorNumber: 2, rescueJobId: 41, inventory: [] },
        ]);
        openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Fallen' })];
        h.claimOutcome.mockResolvedValue({ kind: 'claimed', job: rescueJob({ id: 77 }) });
        const acceptMission = vi.fn().mockResolvedValue('accepted');
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
            expireBoardMissions: async () => [], acceptMission } });
        TestBed.overrideProvider(ProgressService, { useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => false } });
        const el = await render();
        clickTab(el, 'Rescues');
        [...el.querySelectorAll<HTMLButtonElement>('.missions button')]
            .find(button => button.getAttribute('aria-label')?.includes('Team Fallen'))!.click();
        await settle();
        expect(h.claimOutcome).not.toHaveBeenCalled();
        expect(acceptMission).not.toHaveBeenCalled();
        expect(noticeOf()).toBe('story.rescue_code.mission.refusal.sos');
    });

    it('refuses a rescue past the rescue cap before it locks the SOS for anyone else', async () => {
        const h = rescueProviders([]);
        openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Fallen' })];
        h.claimOutcome.mockResolvedValue({ kind: 'claimed', job: rescueJob({ id: 77 }) });
        missionDocs = Array.from({ length: BOARD.maxAcceptedRescues }, (_, i) => ({
            id: `player-rescue-${100 + i}`,
            boardDate: '',
            missionJson: {
                id: `player-rescue-${100 + i}`, kind: 'player-rescue', type: 'rescue', dungeonId: 'tiny-woods', targetFloor: 2,
                client: 'Team', target: 'Pikachu', difficulty: 1, reward: { money: 0, rp: 30 },
            },
            status: 'accepted',
            progress: {},
            acceptedAt: '2026-12-19T08:00:00.000Z',
        }));
        TestBed.overrideProvider(ProgressService, { useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => false } });
        const el = await render();
        clickTab(el, 'Rescues');
        const claim = [...el.querySelectorAll<HTMLButtonElement>('.missions button')]
            .find(button => button.getAttribute('aria-label')?.includes('Team Fallen'))!;
        claim.click();
        await settle();
        expect(h.claimOutcome).not.toHaveBeenCalled();
        expect(noticeOf()).toBe(enInstant('story.board.notice.rescues-full', { count: BOARD.maxAcceptedRescues }));
    });

    // ─── Parent #6019: a shared SOS, one reward winner ───

    /** The open board reads unlocks to list a job; every dungeon here is open. */
    const allUnlocked = () => TestBed.overrideProvider(ProgressService,
        { useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => false } });
    /** The board's rescue rows, in the order the tab lists them (the codes row first). */
    const rescueRows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.missions .mission')]
        .filter(row => row.querySelector('button')?.getAttribute('aria-label')?.includes('Team '));

    it('labels an SOS whose reward a first rescue took, shows it no offer item, and lists it after the rest', async () => {
        rescueProviders([]);
        allUnlocked();
        openJobs = [
            rescueJob({ id: 1, status: 'open', floor: 1, teamName: 'Team Late', rewardClaimed: true, rewardItemId: 'oran_berry' }),
            rescueJob({ id: 2, status: 'open', floor: 4, teamName: 'Team Open', rewardClaimed: false, rewardItemId: 'joy_seed' }),
            // An older server sends no rewardClaimed: the reward is still there.
            rescueJob({ id: 3, status: 'open', floor: 5, teamName: 'Team Old' }),
        ];
        const el = await render();
        clickTab(el, 'Rescues');
        const rows = rescueRows(el);
        expect(rows.map(row => row.querySelector('button')!.getAttribute('aria-label'))).toEqual([
            enInstant('story.board.aria.claim-rescue', { team: 'Team Open' }),
            enInstant('story.board.aria.claim-rescue', { team: 'Team Old' }),
            enInstant('story.board.aria.claim-rescue-points-only', { team: 'Team Late' }),
        ]);
        const late = rows[2];
        expect(late.querySelector('.reward-note')!.textContent!.trim()).toBe('Reward claimed: rescue points only');
        expect(late.querySelector('.bonus')).toBeNull();
        expect(late.textContent).not.toContain(getItemDef('oran_berry')!.name);
        expect(rows[0].querySelector('.bonus')!.textContent).toContain(getItemDef('joy_seed')!.name);
        expect(rows[0].querySelector('.reward-note')).toBeNull();
        expect(rows[1].querySelector('.reward-note')).toBeNull();
    });

    it("reads an SOS's time left from the server's closesAt when it sends one", async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-14T12:00:00Z'));
        onTestFinished(() => { vi.useRealTimers(); });
        rescueProviders([]);
        allUnlocked();
        openJobs = [rescueJob({ status: 'open', teamName: 'Team Late', rewardClaimed: true, closesAt: '2026-10-14T15:30:00Z' })];
        const el = await render();
        clickTab(el, 'Rescues');
        expect(rescueRows(el)[0].textContent).toContain('3h 30m left');
    });

    it('accepts a points-only SOS as points only, even when the claim answer leaves rewardClaimed out', async () => {
        const h = rescueProviders([]);
        openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Late', rewardClaimed: true, rewardItemId: 'joy_seed' })];
        h.claimOutcome.mockResolvedValue({ kind: 'claimed', job: rescueJob({ id: 77, status: 'claimed', rewardItemId: 'joy_seed' }) });
        const acceptMission = vi.fn().mockResolvedValue('accepted');
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
            expireBoardMissions: async () => [], acceptMission } });
        TestBed.overrideProvider(ProgressService, { useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => false } });
        const el = await render();
        clickTab(el, 'Rescues');
        rescueRows(el)[0].querySelector('button')!.click();
        await settle();
        const accepted = acceptMission.mock.calls[0][0] as Mission;
        expect(accepted.reward.item).toBeUndefined();
        expect(accepted.reward.bonusItem).toBeUndefined();
        expect(accepted.reward.rp).toBe(rescueRewardRp(accepted.targetFloor));
    });

    it.each([
        [2, 'story.rescue.rescuers-on-the-way-many'],
        [1, 'story.rescue.rescuers-on-the-way-one'],
        [0, null],
        [undefined, null],
    ] as const)('shows the poster %s rescuers on the way on their SOS row (nothing at none or from an older server)', async (count, key) => {
        rescueProviders([rescueJob({ postedByMe: true, status: 'open', rescuersOnTheWay: count })]);
        const el = await render();
        clickTab(el, 'Rescues');
        const mine = [...el.querySelectorAll<HTMLElement>('.missions .mission')]
            .find(row => row.textContent!.includes('story.rescue.my-sos'))!;
        expect(mine.textContent!.includes('rescuers-on-the-way')).toBe(key !== null);
        if (key) expect(mine.textContent).toContain(key);
    });

    // ─── Parent #6297: other rescuers already on the way, on the board's own rows ───

    it.each([
        // count, rewardClaimed, the detail's count, the note, the Claim button's name
        [undefined, false, null, null, ['story.board.aria.claim-rescue', {}]],
        [0, false, null, null, ['story.board.aria.claim-rescue', {}]],
        [undefined, true, null, 'Reward claimed: rescue points only', ['story.board.aria.claim-rescue-points-only', {}]],
        [1, false, '1 rescuer already on the way', 'Only the first rescue to land gets the item. Everyone else who set out before that still gets their points',
            ['story.board.aria.claim-rescue-in-time-one', {}]],
        [3, false, '3 rescuers already on the way', 'Only the first rescue to land gets the item. Everyone else who set out before that still gets their points',
            ['story.board.aria.claim-rescue-in-time-many', { count: 3 }]],
        [1, true, '1 rescuer already on the way', 'Reward claimed: rescue points only',
            ['story.board.aria.claim-rescue-points-only-on-the-way-one', {}]],
        [3, true, '3 rescuers already on the way', 'Reward claimed: rescue points only',
            ['story.board.aria.claim-rescue-points-only-on-the-way-many', { count: 3 }]],
    ] as const)('with %s rescuers on the way and rewardClaimed %s, the row reads %s / %s', async (count, rewardClaimed, onTheWay, note, [ariaKey, ariaParams]) => {
        rescueProviders([]);
        allUnlocked();
        openJobs = [rescueJob({ id: 7, status: 'open', teamName: 'Team Race', rewardClaimed, rewardItemId: 'joy_seed', rescuersOnTheWay: count })];
        const el = await render();
        clickTab(el, 'Rescues');
        const [row] = rescueRows(el);
        const detail = row.querySelector('.mission-detail')!.textContent!;
        if (onTheWay) expect(detail).toContain(` · ${onTheWay}`);
        else expect(detail).not.toContain('on the way');
        if (note) expect(row.querySelector('.reward-note')!.textContent!.trim()).toBe(note);
        else expect(row.querySelector('.reward-note')).toBeNull();
        // The offer chip goes only with the reward itself, count or no count.
        expect(row.querySelector('.bonus') !== null).toBe(!rewardClaimed);
        const button = row.querySelector('button')!;
        const aria = button.getAttribute('aria-label')!;
        expect(aria).toBe(enInstant(ariaKey, { team: 'Team Race', ...ariaParams }));
        // The name replaces the row text, so it says what the row says.
        if (onTheWay) expect(aria).toContain(onTheWay);
        if (count && !rewardClaimed) expect(aria).toContain('Only the first rescue to land gets the item. Everyone else who set out before that still gets their points');
        if (rewardClaimed) expect(aria).toContain('reward claimed, rescue points only');
        // Accept stays enabled in every case.
        expect(button.getAttribute('aria-disabled')).toBeNull();
    });

    it('never reorders the board for rescuers on the way', async () => {
        rescueProviders([]);
        allUnlocked();
        openJobs = [
            rescueJob({ id: 1, status: 'open', floor: 1, teamName: 'Team One', rescuersOnTheWay: 4 }),
            rescueJob({ id: 2, status: 'open', floor: 2, teamName: 'Team Two' }),
            rescueJob({ id: 3, status: 'open', floor: 3, teamName: 'Team Three', rescuersOnTheWay: 1 }),
        ];
        const el = await render();
        clickTab(el, 'Rescues');
        expect(rescueRows(el).map(row => row.querySelector('.mission-title')!.textContent)).toEqual([
            expect.stringContaining('Team One'), expect.stringContaining('Team Two'), expect.stringContaining('Team Three'),
        ]);
    });

    // ─── Doc 102 §4 idea 4: a guildmate's SOS first, with the guild's emblem ───

    describe("a guildmate's SOS", () => {
        const guild = signal<{ emblem: GuildEmblem } | null>(null);
        const loadMine = vi.fn(async () => { guild.set({ emblem: LAMPKEEPERS_EMBLEM }); });
        const titles = (el: HTMLElement) => rescueRows(el).map(row => /Team \w+/.exec(row.querySelector('.mission-title')!.textContent!)![0]);
        const board = [
            rescueJob({ id: 1, status: 'open', floor: 1, teamName: 'Team One', fromGuildmate: false }),
            rescueJob({ id: 2, status: 'open', floor: 6, teamName: 'Team Six', fromGuildmate: true }),
            rescueJob({ id: 3, status: 'open', floor: 2, teamName: 'Team Two', fromGuildmate: false }),
            rescueJob({ id: 4, status: 'open', floor: 5, teamName: 'Team Five', fromGuildmate: true, rescuersOnTheWay: 1 }),
        ];
        beforeEach(() => {
            guild.set(null);
            loadMine.mockClear();
            rescueProviders([]);
            allUnlocked();
            TestBed.overrideProvider(GuildRollService, { useValue: { myGuild: guild, loadMine } });
        });

        it('stands first, with the emblem, the words and the same words in the button name', async () => {
            openJobs = board;
            const el = await render();
            clickTab(el, 'Rescues');
            expect(titles(el)).toEqual(['Team Five', 'Team Six', 'Team One', 'Team Two']);
            const rows = rescueRows(el);
            expect(rows.map(row => row.querySelector('.guildmate')?.textContent)).toEqual(['Your guildmate', 'Your guildmate', undefined, undefined]);
            expect(rows.map(row => row.querySelector('app-guild-emblem') !== null)).toEqual([true, true, false, false]);
            const names = rows.map(row => row.querySelector('button')!.getAttribute('aria-label')!);
            expect(names[0]).toBe('Your guildmate. Claim rescue for Team Five: 1 rescuer already on the way. ' +
                'Only the first rescue to land gets the item. Everyone else who set out before that still gets their points');
            expect(names[1]).toBe('Your guildmate. Claim rescue for Team Six');
            expect(names[2]).toBe('Claim rescue for Team One');
            expect(loadMine).toHaveBeenCalledOnce();
        });

        it('keeps the words when the guild cannot be read, and draws no emblem', async () => {
            loadMine.mockImplementationOnce(async () => undefined);
            openJobs = board;
            const el = await render();
            clickTab(el, 'Rescues');
            expect(rescueRows(el)[0].querySelector('.guildmate')!.textContent).toBe('Your guildmate');
            expect(el.querySelector('app-guild-emblem')).toBeNull();
        });

        it('leaves the board as it was for an older server, and asks for no guild', async () => {
            openJobs = board.map(({ fromGuildmate: _, ...job }) => job);
            const el = await render();
            clickTab(el, 'Rescues');
            expect(titles(el)).toEqual(['Team One', 'Team Two', 'Team Five', 'Team Six']);
            expect(el.querySelector('.guildmate, app-guild-emblem')).toBeNull();
            expect(loadMine).not.toHaveBeenCalled();
        });
    });

    it.each([false, true])('accepts an SOS with rescuers already on the way (rewardClaimed %s)', async rewardClaimed => {
        const h = rescueProviders([]);
        openJobs = [rescueJob({ id: 77, status: 'open', teamName: 'Team Race', rewardClaimed, rewardItemId: 'joy_seed', rescuersOnTheWay: 3 })];
        h.claimOutcome.mockResolvedValue({ kind: 'claimed', job: rescueJob({ id: 77, status: 'claimed', rewardClaimed, rewardItemId: 'joy_seed' }) });
        const acceptMission = vi.fn().mockResolvedValue('accepted');
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
            expireBoardMissions: async () => [], acceptMission } });
        allUnlocked();
        const el = await render();
        clickTab(el, 'Rescues');
        rescueRows(el)[0].querySelector('button')!.click();
        await settle();
        expect(h.claimOutcome).toHaveBeenCalledExactlyOnceWith(77);
        const accepted = acceptMission.mock.calls[0][0] as Mission;
        expect(accepted.reward.rp).toBe(rescueRewardRp(accepted.targetFloor));
        expect(accepted.reward.item === undefined).toBe(rewardClaimed);
    });

    /** A completed board rescue turned in at the board, the server confirming it with `reward`. */
    async function turnInConfirmed(job: RescueJob, reward: 'full' | 'points-only') {
        const h = rescueProviders([]);
        h.complete.mockResolvedValue({ kind: 'success', job, reward });
        const setMissionStatus = vi.fn().mockResolvedValue(true);
        const claimMissionReward = vi.fn().mockResolvedValue({ claimed: true, crossed: [] });
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
            expireBoardMissions: async () => [], setMissionStatus, claimMissionReward, clearMissionClaimReceipts: vi.fn(), mutateProfile: vi.fn() } });
        const mission = rescueJobToMission(rescueJob({ rewardItemId: 'joy_seed' }));
        missionDocs = [{ id: 'player-rescue-42', status: 'completed', missionJson: mission, progress: {} }];
        const el = await render();
        clickTab(el, 'Accepted');
        el.querySelector<HTMLButtonElement>('.missions button')!.click();
        await settle();
        const grant = TestBed.inject(ItemGrantService).grant as ReturnType<typeof vi.fn>;
        const grants = grant.mock.calls.map(([request]) => (request as { id: string }).id);
        return { mission, grants, claimMissionReward, setMissionStatus, notice: noticeOf() };
    }

    it('keeps a rescue whose offered item is past the day’s limit finished, unpaid, and says to come back another day', async () => {
        goods.left = 0;
        const r = await turnInConfirmed(rescueJob({ status: 'rescued', rewardItemId: 'joy_seed' }), 'full');
        expect(r.grants).toEqual([]);
        expect(r.claimMissionReward).not.toHaveBeenCalled();
        expect(r.setMissionStatus).not.toHaveBeenCalled();
        expect(r.notice).toBe(enInstant('story.board.notice.goods-limit', { item: getItemDef('joy_seed')!.name, max: 50 }));
    });

    it('pays a points-only rescue its RP alone and says the reward went to the rescuer who reached the team first', async () => {
        const lost = rescueJob({ status: 'rescued', rewardWon: false, rewardClaimed: true, rewardItemId: null });
        const r = await turnInConfirmed(lost, 'points-only');
        expect(r.grants).toEqual([]);
        expect(r.claimMissionReward).toHaveBeenCalledExactlyOnceWith('player-rescue-42', { money: 0, rp: r.mission.reward.rp, flags: [] });
        expect(r.setMissionStatus).toHaveBeenCalledWith('player-rescue-42', 'claimed', expect.objectContaining({ via: 'board' }));
        expect(r.notice).toBe(enInstant('story.board.notice.claimed-points-only', { rp: r.mission.reward.rp }));
    });

    it('tells a rescuer past the daily limit that the item stays on offer, on the board and after the scene', async () => {
        const play = vi.fn(async (_scene: unknown) => ({ granted: true, accepted: [] }));
        TestBed.overrideProvider(RewardSceneService, { useValue: { play } });
        const capped = rescueJob({ status: 'rescued', rewardWon: false, rpWon: true, rewardClaimed: false, rewardItemId: null });
        const r = await turnInConfirmed(capped, 'points-only');
        const line = enInstant('story.board.notice.claimed-past-daily-limit', { rp: r.mission.reward.rp });
        expect(line).toBe(`Claimed ${r.mission.reward.rp} RP! You are past today's limit for rescue rewards, so the item stays on offer.`);
        expect(r.grants).toEqual([]);
        expect(r.claimMissionReward).toHaveBeenCalledExactlyOnceWith('player-rescue-42', { money: 0, rp: r.mission.reward.rp, flags: [] });
        expect(r.notice).toBe(line);
        expect(play).toHaveBeenCalledTimes(2);
        expect(play.mock.calls[1][0]).toEqual({ thankers: [], narration: [line], rewards: [] });
    });

    it('pays a completion past the pair caps (#6390) its items and no RP, and says why', async () => {
        const capped = rescueJob({ status: 'rescued', rewardWon: true, rpWon: false, rewardItemId: 'joy_seed' });
        const r = await turnInConfirmed(capped, 'full');
        expect(r.grants).toEqual(['mission:player-rescue-42:reward', 'mission:player-rescue-42:bonus']);
        expect(r.claimMissionReward).toHaveBeenCalledExactlyOnceWith('player-rescue-42', expect.objectContaining({ rp: 0 }));
        expect(r.notice).toContain(enInstant('story.board.notice.rp-withheld'));
        expect(r.notice).toContain(getItemDef('joy_seed')!.name);
    });

    it('pays a shared SOS past the pair caps nothing, and says the rescue counted', async () => {
        const capped = rescueJob({ status: 'rescued', rewardWon: false, rpWon: false, rewardClaimed: true, rewardItemId: null });
        const r = await turnInConfirmed(capped, 'points-only');
        expect(r.grants).toEqual([]);
        expect(r.claimMissionReward).toHaveBeenCalledExactlyOnceWith('player-rescue-42', { money: 0, rp: 0, flags: [] });
        expect(r.setMissionStatus).toHaveBeenCalledWith('player-rescue-42', 'claimed', expect.objectContaining({ via: 'board' }));
        expect(r.notice).toBe(
            `${enInstant('story.board.notice.rescue-confirmed')} ${enInstant('story.board.notice.rp-withheld')}`,
        );
    });

    it.each<[string, RescueJob['postCredit'], string]>([
        ['what it paid', { paid: 750, reason: null }, enInstant('story.board.vault-credit', { poke: 750 })],
        ['why it paid nothing', { paid: 0, reason: 'pair-cap' }, enInstant('story.board.no-credit.pair-cap')],
        ['nothing, from an older server', undefined, ''],
    ])('says of the vault after a rescue turned in at the board (doc 100 §6): %s', async (_case, postCredit, line) => {
        const r = await turnInConfirmed(rescueJob({ status: 'rescued', postCredit }), 'full');
        if (line) expect(r.notice.endsWith(` ${line}`)).toBe(true);
        else expect(r.notice).not.toMatch(/vault|Post credit/);
    });

    it("pays an older server's completion (no rewardWon) in full, and names what it paid", async () => {
        const old = rescueJob({ status: 'rescued', rewardItemId: 'joy_seed' });
        const r = await turnInConfirmed(old, 'full');
        expect(r.grants).toEqual(['mission:player-rescue-42:reward', 'mission:player-rescue-42:bonus']);
        expect(r.claimMissionReward).toHaveBeenCalledOnce();
        expect(r.notice).toContain(getItemDef('joy_seed')!.name);
        expect(r.notice).not.toBe(enInstant('story.board.notice.claimed-points-only', { rp: r.mission.reward.rp }));
    });

    // The board's Turn in and the square's automatic turn-in
    // (`RescueTurnInService`) racing over one completed rescue: the turn-in
    // receipt and the ledger's one `completed → claimed` flip pay the RP
    // once, and the grant ids, keyed by the mission id (so by the SOS id),
    // owe each item once.
    it.each([
        ['full', 2],
        ['points-only', 0],
    ] as const)('pays a %s rescue turned in at the board and in the square at once exactly once', async (reward, items) => {
        const h = rescueProviders([]);
        const job = reward === 'full'
            ? rescueJob({ status: 'rescued', rewardWon: true, rewardClaimed: true, rewardItemId: 'joy_seed' })
            : rescueJob({ status: 'rescued', rewardWon: false, rewardClaimed: true, rewardItemId: null });
        h.complete.mockResolvedValue({ kind: 'success', job, reward });
        const mission = rescueJobToMission(rescueJob({ rewardItemId: 'joy_seed' }));
        let status = 'completed';
        const docs = () => [{ id: mission.id, status, missionJson: mission, progress: {} }];
        // `claimMissionReward` as the save holds it: only a completed doc
        // pays, and its receipt pays it once.
        const awardRp = vi.fn();
        const receipts = new Set<string>();
        const flips: boolean[] = [];
        TestBed.overrideProvider(SaveService, { useValue: {
            getProfile: async () => PROFILE, profileChanges: () => NEVER, expireBoardMissions: async () => [], mutateProfile: vi.fn(),
            getMissions: async () => docs(),
            claimMissionReward: async (id: string, paid: { rp: number }) => {
                await Promise.resolve();
                if (status !== 'completed') return null;
                if (receipts.has(id)) return { claimed: false, crossed: [] };
                receipts.add(id);
                awardRp(paid.rp);
                return { claimed: true, crossed: [] };
            },
            clearMissionClaimReceipts: async (id: string) => void receipts.delete(id),
            setMissionStatus: async (_id: string, next: string) => {
                await Promise.resolve();
                const took = status === 'completed';
                if (took) status = next;
                flips.push(took);
                return took;
            },
        } });
        // The pending-grant store keeps one row per grant id: a second
        // request under the same id owes nothing more.
        const owed = new Map<string, string>();
        const grant = vi.fn(async (request: { id: string; itemId: string }) => {
            await Promise.resolve();
            if (!owed.has(request.id)) owed.set(request.id, request.itemId);
            return 'bag';
        });
        TestBed.overrideProvider(ItemGrantService, { useValue: { grant, drain: vi.fn(async () => []) } });
        TestBed.overrideProvider(RewardSceneService, { useValue: { play: vi.fn(async () => ({ granted: true, accepted: [] })) } });
        TestBed.overrideProvider(CrashReportService, { useValue: { reportRejection: () => () => undefined } });
        missionDocs = docs();
        const el = await render();
        clickTab(el, 'Accepted');
        const square = TestBed.inject(RescueTurnInService).turnInCompleted(() => true);
        el.querySelector<HTMLButtonElement>('.missions button')!.click();
        await square;
        await settle();
        expect(status).toBe('claimed');
        expect(flips.filter(Boolean)).toHaveLength(1);
        expect(awardRp).toHaveBeenCalledExactlyOnceWith(mission.reward.rp);
        expect([...owed.keys()].filter(id => id.endsWith(':reward'))).toHaveLength(items ? 1 : 0);
        expect(owed.size).toBe(items);
        // Every request either path made named one of those ids.
        for (const [request] of grant.mock.calls) expect(owed.has(request.id)).toBe(true);
    });

    /**
     * A region map's board (doc 68 §5, #6491): the square's postings scoped
     * to that region's dungeons, under the region's name. The Expeditions
     * tab, the rescue codes and the Daily Descent stay on the square's board.
     */
    describe('scoped to one region', () => {
        const regionOf = (mission: Mission) => placementFor(mission.dungeonId)?.regionId;
        let board: Mission[];

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date('2026-10-05T01:30:00Z'));
            onTestFinished(() => {
                vi.useRealTimers();
            });
            board = generateDailyBoard(gameDayKey(new Date()));
            // The region's short name is read too, as a player reads it.
            TestBed.overrideProvider(TranslationService, {
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        key.startsWith('dungeon_select.region.') ? enInstant(key, params) : boardInstant(key, params),
                },
            });
        });

        function openFor(regionId: string): void {
            TestBed.overrideProvider(DIALOG_DATA, { useValue: { regionId } });
        }

        const rowIds = (): string[] => fixture.componentInstance['rows']().map((row: { id: string }) => row.id);
        const tabLabels = (el: HTMLElement) => [...el.querySelectorAll('.tab')].map(tab => tab.textContent!.trim());

        it("lists only the day's postings in the region, under the region's name", async () => {
            const regionId = regionOf(board[0])!;
            const region = REGIONS.find(r => r.id === regionId)!;
            openFor(regionId);
            const el = await render();
            const short = enInstant(`${region.keyBase}.short`);
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe(`${short} Notice Board`);
            expect(rowIds()).toEqual(board.filter(m => regionOf(m) === regionId).map(m => m.id));
            expect(rowIds().length).toBeLessThanOrEqual(board.length);
        });

        it('leaves the square board unchanged with no region', async () => {
            const el = await render();
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('Bulletin Board');
            expect(rowIds()).toEqual(board.map(m => m.id));
            expect(tabLabels(el)).toContain('Expeditions');
        });

        it('says a region with nothing posted has nothing, in its own line inside the list', async () => {
            const bare = REGIONS.find(r => !board.some(m => regionOf(m) === r.id))!;
            expect(bare, 'every region has a posting today: pick another day').toBeDefined();
            openFor(bare.id);
            const el = await render();
            const rows = el.querySelectorAll('.missions li');
            expect(rows).toHaveLength(1);
            expect(rows[0].classList.contains('empty')).toBe(true);
            expect(rows[0].textContent!.trim()).toBe(`Nothing is posted for ${enInstant(`${bare.keyBase}.short`)} right now.`);
        });

        it('scopes the Accepted tab by the posting\'s dungeon', async () => {
            const inside = board[0];
            const regionId = regionOf(inside)!;
            const outside = board.find(m => regionOf(m) !== regionId);
            expect(outside, "today's board is one region's").toBeDefined();
            missionDocs = [inside, outside!].map(mission => ({
                id: mission.id,
                boardDate: gameDayKey(new Date()),
                missionJson: mission,
                status: 'accepted',
                progress: {},
                acceptedAt: '2026-10-05T01:00:00.000Z',
            }));
            openFor(regionId);
            const el = await render();
            clickTab(el, 'Accepted');
            expect(rowIds()).toEqual([inside.id]);
        });

        it('scopes the "Turned in" section by the job\'s dungeon, like the rest of the tab', async () => {
            const inside = board[0];
            const regionId = regionOf(inside)!;
            const outside = board.find(m => regionOf(m) !== regionId)!;
            missionDocs = [inside, outside].map(mission => ({
                id: mission.id,
                boardDate: gameDayKey(new Date()),
                missionJson: mission,
                status: 'claimed',
                progress: {},
                acceptedAt: '2026-10-05T01:00:00.000Z',
                claim: { at: '2026-10-05T01:20:00.000Z', via: 'arrival', money: 10, rp: 1, rewardItemIds: [] },
            }));
            openFor(regionId);
            const el = await render();
            clickTab(el, 'Accepted');
            const turnedIn = fixture.componentInstance['turnedInRows']().map((row: { id: string }) => row.id);
            expect(turnedIn).toEqual([inside.id]);
            expect(el.querySelectorAll('.turned-in-row')).toHaveLength(1);
        });

        it('keeps the Expeditions tab, the rescue codes and the Daily Descent on the square', async () => {
            TestBed.overrideProvider(ProgressService, {
                useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set(), isUnlocked: () => true, isCleared: () => true },
            });
            openFor(regionOf(board[0])!);
            const el = await render();
            expect(tabLabels(el)).toEqual(['Daily', 'Story', 'Rescues', 'Accepted']);
            expect(el.querySelector('[data-board-seeded]')).toBeNull();
            clickTab(el, 'Rescues');
            expect(rowIds()).not.toContain('rescue-codes');
            // Signed out, the reason is still the rescue board's own.
            expect(el.querySelector('.missions li.empty')!.textContent).toContain('Sign in');
        });
    });

    /**
     * Kirlia's board at Lastlight (doc 71 §15 item 16): a place's own board
     * posts only the story quests homed there, open and accepted, under its
     * own title. No daily missions, rescues, expeditions or notes, and the
     * square's board no longer offers them until they are taken.
     */
    describe("a place's own board (Lastlight's)", () => {
        const RUMOR = 'loyal-three-rumor';
        let beats: Record<string, boolean>;
        let listOpen: ReturnType<typeof vi.fn>;
        let markBeat: ReturnType<typeof vi.fn>;
        let setStoryFlag: ReturnType<typeof vi.fn>;

        beforeEach(() => {
            beats = { 'spine.act1.tutorial': true, 'spine.act4.lastlight': true };
            listOpen = vi.fn(async () => []);
            markBeat = vi.fn(async () => undefined);
            setStoryFlag = vi.fn(async () => undefined);
            TestBed.overrideProvider(ProgressionService, {
                useValue: { refresh: async () => ({ dungeons: new Set(['tiny-woods', 'rock-path', 'forest-path']) }) },
            });
            TestBed.overrideProvider(SaveService, {
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ ...PROFILE, story: { v: 3, beats } }),
                    getMissions: async () => missionDocs,
                    expireBoardMissions: async () => [],
                    setStoryFlag,
                    acceptMission: async () => 'accepted',
                },
            });
            TestBed.overrideProvider(PmdAuthService, { useValue: { isSignedIn: () => true, user: () => ({ id: 1 }) } });
            TestBed.overrideProvider(RescueService, { useValue: { listOpen, listMine: async () => [] } });
            TestBed.overrideProvider(StoryStateService, { useValue: { hasBeat: async () => false, markBeat } });
            // The empty line is the region prop's own, read as a player reads it.
            TestBed.overrideProvider(TranslationService, {
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        key.startsWith('story.region.') ? enInstant(key, params) : boardInstant(key, params),
                },
            });
        });

        const atLastlight = () => TestBed.overrideProvider(DIALOG_DATA, { useValue: { board: 'lastlight' } });
        const rowIds = (): string[] => fixture.componentInstance['rows']().map((row: { id: string }) => row.id);
        const tabLabels = (el: HTMLElement) => [...el.querySelectorAll('.tab')].map(tab => tab.textContent!.trim());
        const acceptedDoc = (mission: Mission) => ({
            id: mission.id,
            boardDate: '2026-10-05',
            missionJson: mission,
            status: 'accepted',
            progress: {},
            acceptedAt: '2026-10-05T01:00:00.000Z',
        });

        it("opens on its own title and Story tab, with Kirlia's first quest and nothing of the square's", async () => {
            atLastlight();
            const el = await render();
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('Lastlight Notice Board');
            expect(tabLabels(el)).toEqual(['Story', 'Accepted']);
            expect(rowIds()).toEqual([RUMOR]);
            // No notes pinned, so none read or marked seen, and no rescues asked for.
            expect(el.querySelector('.notes')).toBeNull();
            expect(listOpen).not.toHaveBeenCalled();
            expect(markBeat).not.toHaveBeenCalled();
            expect(setStoryFlag).not.toHaveBeenCalled();
        });

        it("says the board's own empty line before A4-2a", async () => {
            delete beats['spine.act4.lastlight'];
            atLastlight();
            const el = await render();
            const rows = el.querySelectorAll('.missions li');
            expect(rows).toHaveLength(1);
            expect(rows[0].textContent!.trim()).toBe(enInstant('story.region.lastlight.board.1'));
        });

        it("leaves Kirlia's quests off the square's Story tab", async () => {
            const el = await render();
            clickTab(el, 'Story');
            expect(rowIds()).toContain('whismur-lost-sibling');
            expect(rowIds()).not.toContain(RUMOR);
        });

        const daily = generateDailyBoard(gameDayKey(new Date()))[0];
        const rumor = storyQuestToMission(getStoryQuest(RUMOR)!);

        it('lists only its own quests as accepted, and no longer offers one taken', async () => {
            missionDocs = [acceptedDoc(daily), acceptedDoc(rumor)];
            atLastlight();
            const el = await render();
            expect(rowIds()).toEqual([]);
            clickTab(el, 'Accepted');
            expect(rowIds()).toEqual([rumor.id]);
        });

        it("lists a taken Lastlight quest on the square's Accepted tab as any job", async () => {
            missionDocs = [acceptedDoc(daily), acceptedDoc(rumor)];
            const el = await render();
            clickTab(el, 'Accepted');
            expect(rowIds()).toEqual([daily.id, rumor.id]);
        });

        it('says nothing is taken from it in its own words', async () => {
            atLastlight();
            const el = await render();
            clickTab(el, 'Accepted');
            expect(el.querySelector('.missions li.empty')!.textContent!.trim()).toBe(
                "You haven't accepted anything from this board.",
            );
        });
    });
});
