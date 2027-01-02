import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { Scene } from 'phaser';
import { Subject } from 'rxjs';
import { AppUpdateService, type StaleChunkReloadHooks } from '../../core/services/app-update/app-update.service';
import { CrashReportService } from '../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../core/services/database/database.service';
import { SaveDatabaseClosedService } from '../../core/services/database/save-database-closed';
import { StoryDevStateService } from '../../core/services/dev-state/story-dev-state.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { PlaytimeService } from '../../core/services/playtime/playtime.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneLoadingService } from '../../core/services/scene/scene-loading.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { HubMenuService } from '../../core/services/town-menu/hub-menu.service';
import { DungeonRunService } from '../../features/dungeon/services/dungeon-run.service';
import { PartySessionService } from '../../features/multiplayer/services/party-session.service';
import { TableSessionService } from '../../features/multiplayer/services/table-session.service';
import { TradeSessionService } from '../../features/multiplayer/services/trade-session.service';
import { RestaurantSessionService } from '../../features/restaurant/services/restaurant-session.service';
import { GatheringLineService } from '../../features/town/services/gathering-line.service';
import { BALANCE } from '../../shared/config/balance.config';
import { SCENE_REGISTRY } from '../../shared/config/scene-registry';
import { Scenes } from '../../shared/enums/scenes';
import { AppUpdateWindowService, UPDATE_MOMENTS } from './app-update-window.service';

/**
 * The update window (owner 2027-01-02, #8125) over the real `DialogService`:
 * when it goes up, what closes it, and what a press of Reload now does. What
 * the game is doing is stood in for; `AppUpdateService` has its own spec.
 */

/** Two quiet looks: when the window goes up. */
const QUIET_MS = BALANCE.appUpdate.quietCheckMs * 2;

function setup() {
    const state = {
        prompting: signal(true),
        mayPutOff: false,
        worth: true,
        run: signal(false),
        table: signal(false),
        kitchen: { active: false },
        inCutscene: signal(0),
        trade: signal<object | null>(null),
        gathering: signal<'party' | 'rescue' | null>(null),
        replaying: signal(false),
        curtain: signal<object | null>(null),
        cutscene: signal(false),
        menuAllowed: true,
        lost: false,
    };
    let hooks!: StaleChunkReloadHooks;
    const order: string[] = [];
    const updates = {
        prompting: state.prompting,
        mayPutOff: () => state.mayPutOff,
        worthReloading: vi.fn(async () => state.worth),
        later: vi.fn(() => state.prompting.set(false)),
        reload: vi.fn(async () => void order.push('reload')),
        reloadForStaleChunksWith: (given: StaleChunkReloadHooks) => (hooks = given),
    };
    const saveNow = vi.fn(async () => {
        order.push('play time');
        return true;
    });
    const mutateTownRecords = vi.fn(async (): Promise<unknown> => void order.push('town writes'));
    const saveSettled = vi.fn(async () => void order.push('settled'));
    TestBed.configureTestingModule({
        providers: [
            { provide: AppUpdateService, useValue: updates },
            { provide: PartySessionService, useValue: {
                worldSelfId: () => null,
                worldRoster: () => [],
                localPresence: () => ({ inCutscene: state.inCutscene() }),
            } },
            { provide: DungeonRunService, useValue: { isActive: state.run, sparring: () => null } },
            { provide: TableSessionService, useValue: { isOpen: state.table } },
            { provide: RestaurantSessionService, useValue: state.kitchen },
            { provide: TradeSessionService, useValue: { live: state.trade } },
            { provide: GatheringLineService, useValue: { line: state.gathering } },
            { provide: StoryDevStateService, useValue: { replaying: state.replaying } },
            { provide: SceneLoadingService, useValue: { curtain: state.curtain } },
            { provide: HubMenuService, useValue: { cutscene: state.cutscene, sceneAllows: () => state.menuAllowed } },
            { provide: PlaytimeService, useValue: { saveNow } },
            { provide: SaveService, useValue: { mutateTownRecords } },
            { provide: DatabaseService, useValue: { openFailure: () => null, saveSettled } },
            { provide: SaveDatabaseClosedService, useValue: { isLost: () => state.lost } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const pad = new Subject<unknown>();
    vi.spyOn(TestBed.inject(LibGamepadService), 'buttonEvents').mockReturnValue(pad as never);
    const stand = (key: string): void =>
        TestBed.inject(SceneService).setCurrentScene({ scene: { key } } as unknown as Scene);
    stand(Scenes.HubWorld);
    TestBed.inject(AppUpdateWindowService).start();
    return { state, updates, saveNow, mutateTownRecords, saveSettled, order, pad, stand, hooks: () => hooks };
}

const wait = async (ms: number): Promise<void> => {
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
};
const panel = (): HTMLElement | null => document.querySelector('app-confirm-dialog');
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('app-confirm-dialog .actions button')];
const labels = (): string[] => buttons().map(button => button.textContent?.trim() ?? '');

describe('AppUpdateWindowService', () => {
    beforeEach(() => vi.useFakeTimers({ now: 5_000_000 }));
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        TestBed.resetTestingModule();
        document.querySelectorAll('input').forEach(input => input.remove());
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('goes up in town with the existing words and Reload now alone, and reloads nothing by itself', async () => {
        const { updates } = setup();
        await wait(QUIET_MS - 1);
        expect(panel()).toBeNull();
        await wait(1);
        expect(panel()?.textContent).toContain('app_update.title');
        expect(panel()?.textContent).toContain('app_update.description');
        expect(labels()).toEqual(['app_update.reload']);
        await wait(4 * 60 * 60_000);
        expect(panel()).not.toBeNull();
        expect(updates.reload).not.toHaveBeenCalled();
    });

    it('is not up with no update waiting, and goes when the update does', async () => {
        const { state } = setup();
        state.prompting.set(false);
        await wait(QUIET_MS * 3);
        expect(panel()).toBeNull();
        state.prompting.set(true);
        await wait(QUIET_MS);
        expect(panel()).not.toBeNull();
        state.prompting.set(false);
        await wait(0);
        expect(panel()).toBeNull();
    });

    it('Escape, the pad\'s B and a click outside leave it up', async () => {
        const { pad, updates } = setup();
        await wait(QUIET_MS);
        panel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
        pad.next({ type: 'down', action: 'pmdDialogCancel' });
        document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
        await wait(0);
        expect(panel()).not.toBeNull();
        expect(document.querySelector('[data-pmd-frame-close]')).toBeNull();
        expect(updates.later).not.toHaveBeenCalled();
    });

    describe('where it may go up', () => {
        it('on the main menu, in town, at home and on the region maps; nowhere else', async () => {
            const asked = Object.entries(UPDATE_MOMENTS).filter(([, moment]) => moment === 'ask').map(([key]) => key);
            // Every scene with the town's menu, but the Stadium, and the main menu.
            const expected = SCENE_REGISTRY.filter(row => row.hubMenu && row.key !== Scenes.Club).map(row => row.key as string)
                .filter(key => key !== Scenes.SetHideout && key !== Scenes.SetTemporalSummit);
            expect([...asked].sort()).toEqual([...expected, Scenes.MainMenu].sort());
        });

        it.each([Scenes.Dungeon, Scenes.Colosseum, Scenes.Club, Scenes.PersonalityQuiz, Scenes.BeachIntro])(
            'never on %s, where a missing chunk does not reload either; back in town it goes up',
            async key => {
                const { stand, hooks } = setup();
                stand(key);
                await wait(QUIET_MS * 5);
                expect(panel()).toBeNull();
                expect(hooks().held()).toBe(true);
                stand(Scenes.HubWorld);
                await wait(QUIET_MS);
                expect(panel()).not.toBeNull();
            },
        );

        it('not while the game boots, where a missing chunk may still reload', async () => {
            const { stand, hooks } = setup();
            stand(Scenes.Preloader);
            await wait(QUIET_MS * 2);
            expect(panel()).toBeNull();
            expect(hooks().held()).toBe(false);
        });

        type State = ReturnType<typeof setup>['state'];
        const UNDER_WAY: [string, (state: State, on: boolean) => void][] = [
            ['a run', (s, on) => s.run.set(on)],
            ['a table', (s, on) => s.table.set(on)],
            ['a café shift', (s, on) => (s.kitchen.active = on)],
            ['a cutscene the party sees', (s, on) => s.inCutscene.set(on ? 1 : 0)],
            ['a scripted scene on this map', (s, on) => s.cutscene.set(on)],
            ['a trade', (s, on) => s.trade.set(on ? {} : null)],
            ['a party setting out', (s, on) => s.gathering.set(on ? 'party' : null)],
            ['a scene replay', (s, on) => s.replaying.set(on)],
        ];

        it.each(UNDER_WAY)('waits for %s to end, and no missing chunk reloads over it', async (_what, set) => {
            const { state, hooks } = setup();
            set(state, true);
            await wait(QUIET_MS * 5);
            expect(panel()).toBeNull();
            expect(hooks().held()).toBe(true);
            set(state, false);
            expect(hooks().held()).toBe(false);
            await wait(QUIET_MS);
            expect(panel()).not.toBeNull();
        });

        it.each(UNDER_WAY)('steps aside, unanswered, when %s starts over it', async (_what, set) => {
            const { state, updates } = setup();
            await wait(QUIET_MS);
            set(state, true);
            await wait(BALANCE.appUpdate.quietCheckMs);
            expect(panel()).toBeNull();
            expect(updates.later).not.toHaveBeenCalled();
            set(state, false);
            await wait(QUIET_MS);
            expect(panel()).not.toBeNull();
        });

        it('waits for an open dialog, the loading curtain, the scene\'s own veto and a line being typed', async () => {
            const { state } = setup();
            const other = TestBed.inject(DialogService).ask({ title: 'other', body: '' });
            await wait(QUIET_MS * 2);
            expect(panel()?.textContent).toContain('other');
            expect(document.querySelectorAll('app-confirm-dialog')).toHaveLength(1);
            other.ref.close();

            state.curtain.set({});
            await wait(QUIET_MS * 2);
            expect(panel()).toBeNull();
            state.curtain.set(null);

            state.menuAllowed = false;
            await wait(QUIET_MS * 2);
            expect(panel()).toBeNull();
            state.menuAllowed = true;

            const line = document.body.appendChild(document.createElement('input'));
            line.focus();
            await wait(QUIET_MS * 2);
            expect(panel()).toBeNull();
            line.blur();
            await wait(QUIET_MS);
            expect(panel()?.textContent).toContain('app_update.title');
        });

        it('a home being decorated is an open dialog, and a missing chunk does not reload it away', async () => {
            const { stand, hooks } = setup();
            stand(Scenes.Plot);
            expect(hooks().held()).toBe(false);
            const release = TestBed.inject(DialogService).holdModal();
            await wait(QUIET_MS * 2);
            expect(panel()).toBeNull();
            expect(hooks().held()).toBe(true);
            release();
            await wait(QUIET_MS);
            expect(panel()).not.toBeNull();
        });

        it('comes back after a scene handoff closed every dialog', async () => {
            const { updates } = setup();
            await wait(QUIET_MS);
            TestBed.inject(DialogService).closeAll();
            await wait(0);
            expect(panel()).toBeNull();
            expect(updates.later).not.toHaveBeenCalled();
            await wait(QUIET_MS);
            expect(panel()).not.toBeNull();
        });
    });

    describe('offline', () => {
        it('no window while the server does not answer, asked again only now and then', async () => {
            const { state, updates } = setup();
            state.worth = false;
            await wait(QUIET_MS);
            expect(updates.worthReloading).toHaveBeenCalledTimes(1);
            await wait(BALANCE.appUpdate.offlineRetryMs - BALANCE.appUpdate.quietCheckMs);
            expect(updates.worthReloading).toHaveBeenCalledTimes(1);
            expect(panel()).toBeNull();
            state.worth = true;
            await wait(QUIET_MS);
            expect(panel()).not.toBeNull();
        });

        it('a window already up goes when the connection does', async () => {
            setup();
            await wait(QUIET_MS);
            vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
            await wait(BALANCE.appUpdate.quietCheckMs);
            expect(panel()).toBeNull();
        });
    });

    describe('Reload now', () => {
        it('stores everything first, holding the game\'s input, and then reloads', async () => {
            const { updates, saveNow, order } = setup();
            let stored!: () => void;
            saveNow.mockImplementationOnce(() => new Promise(resolve => {
                stored = () => {
                    order.push('play time');
                    resolve(true);
                };
            }));
            await wait(QUIET_MS);
            buttons()[0]!.click();
            await wait(0);
            expect(TestBed.inject(DialogService).hasOpenDialogs()).toBe(true);
            expect(updates.reload).not.toHaveBeenCalled();
            stored();
            await wait(0);
            expect(order).toEqual(['play time', 'town writes', 'settled', 'reload']);
            // The page is on its way out: still held, and no second window.
            await wait(QUIET_MS * 2);
            expect(TestBed.inject(DialogService).hasOpenDialogs()).toBe(true);
            expect(panel()).toBeNull();
        });

        it.each<[string, (made: ReturnType<typeof setup>) => void]>([
            ['the play time was not written', made => made.saveNow.mockResolvedValue(false)],
            ['an earlier write fails', made => made.mutateTownRecords.mockRejectedValue(new Error('QuotaExceededError'))],
            ['the save never answers', made => made.mutateTownRecords.mockReturnValue(new Promise(() => undefined))],
            ['the save is closed', made => (made.state.lost = true)],
        ])('when %s, says so and reloads nothing; Later lets the player go on', async (_what, fail) => {
            const made = setup();
            fail(made);
            await wait(QUIET_MS);
            buttons()[0]!.click();
            await wait(BALANCE.appUpdate.windowSaveMs);
            expect(made.updates.reload).not.toHaveBeenCalled();
            expect(panel()?.textContent).toContain('app_update.save_failed');
            expect(panel()?.textContent).not.toContain('app_update.description');
            expect(labels()).toEqual(['app_update.reload', 'app_update.later']);
            buttons()[1]!.click();
            await wait(QUIET_MS);
            expect(made.updates.later).toHaveBeenCalledOnce();
            expect(panel()).toBeNull();
            expect(TestBed.inject(DialogService).hasOpenDialogs()).toBe(false);
        });

        it('pressed again once the save works, it reloads', async () => {
            const { updates, saveNow } = setup();
            saveNow.mockResolvedValueOnce(false);
            await wait(QUIET_MS);
            buttons()[0]!.click();
            await wait(0);
            buttons()[0]!.click();
            await wait(0);
            expect(updates.reload).toHaveBeenCalledOnce();
        });

        it('does not reload once the connection went, or the party set off, while it saved', async () => {
            const offline = setup();
            await wait(QUIET_MS);
            offline.state.worth = false;
            buttons()[0]!.click();
            await wait(0);
            expect(offline.updates.reload).not.toHaveBeenCalled();
            expect(TestBed.inject(DialogService).hasOpenDialogs()).toBe(false);
            TestBed.resetTestingModule();

            const away = setup();
            await wait(QUIET_MS);
            away.saveNow.mockImplementationOnce(async () => {
                away.state.run.set(true);
                return true;
            });
            buttons()[0]!.click();
            await wait(0);
            expect(away.updates.reload).not.toHaveBeenCalled();
        });
    });

    it('offers Later once a reload came back on the same build, and asks again when the service does', async () => {
        const { state, updates } = setup();
        state.mayPutOff = true;
        await wait(QUIET_MS);
        expect(panel()?.textContent).toContain('app_update.description');
        expect(labels()).toEqual(['app_update.reload', 'app_update.later']);
        buttons()[1]!.click();
        await wait(QUIET_MS * 3);
        expect(updates.later).toHaveBeenCalledOnce();
        expect(updates.reload).not.toHaveBeenCalled();
        expect(panel()).toBeNull();
        state.prompting.set(true);
        await wait(QUIET_MS);
        expect(panel()).not.toBeNull();
    });
});
