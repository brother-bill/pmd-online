import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EMPTY, Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HudArrangeService } from '../../services/hud-arrange/hud-arrange.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { UnstuckService } from '../../services/unstuck.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { TutorialSkipState } from '../../../story/services/tutorial-skip-controls.service';
import type { UnstuckReport } from '../../lib/turn-system/unstuck';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { ISSUE_REPORT_DIALOG } from '../../../../core/dialogs/issue-report.dialog';
import { FLOOR_CHAT } from '../../../multiplayer/services/floor-chat';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import type { CapRunKind } from '../../lib/progression/first-clear-cap';
import { ShareSeedDialogComponent } from '../dialog/share-seed-dialog/share-seed-dialog.component';
import { decodeRescueCode, normalizeRescueCode } from '../../lib/rescue-code/rescue-code';
import { GENERATOR_VERSION } from '../../lib/dungeon-generator/generator-version';
import type { SeededModifierId } from '@singularity/pmd-contracts';

const setFaceInPlaceToggled = vi.fn();

/**
 * The ground (Esc / START) menu's half of the 2026-10-06 co-op ticket:
 *
 *  - Esc, and pad B, with the menu CLOSED take back a buffered action
 *    first — the "existing cancel/back binding" — and only open the menu
 *    (Esc) when there is nothing to take back;
 *  - the main page lost Wait, Throw, Status and Unstuck (owner
 *    2026-11-03): Unstuck lives in Options (`unstuck-row.component.spec`),
 *    Throw in the item submenu and Status in Team;
 *  - Report a bug follows Options in a build with api-time (#6342).
 */
function render(
    opts: { canRest?: boolean; online?: boolean; share?: { kind: CapRunKind; dungeonId: string | null }; omen?: SeededModifierId; chat?: { offered: boolean; unread?: number } } = {},
) {
    const pad = new Subject<{ type: string; action: string }>();
    const report: UnstuckReport = { outcome: 'nothing', line: { key: 'dungeon.log.unstuck.nothing' }, detail: '' };
    const runner = vi.fn(() => Promise.resolve(report));
    const openDialog = vi.fn(() => ({ closed: EMPTY }));
    const openComponent = vi.fn(() => ({ closed: EMPTY }));
    const share = opts.share;
    /** What the chat widget says, and what the menu had told the store when it asked for the composer. */
    const chatOffered = signal(opts.chat?.offered ?? false);
    const setGroundMenuOpen = vi.fn();
    const openComposer = vi.fn(() => setGroundMenuOpen.mock.lastCall?.[0]);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                // The main page's purse: Poké picked up on this run
                runMoney: () => 0,
                inventory: signal([]),
                playerEntity: signal(null),
                allyEntities: signal([]),
                downedTeammates: signal([]),
                floorNumber: signal(3),
                addMessage: vi.fn(),
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
                faceInPlaceToggled: () => false, setFaceInPlaceToggled,
                setGroundMenuOpen, onShopCarpet: signal(false), shopHostile: signal(false),
            } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, openDialog, open: openComponent } },
            { provide: ONLINE_FEATURES, useValue: opts.online ?? true },
            { provide: FLOOR_CHAT, useValue: { menuOffered: chatOffered, unread: () => opts.chat?.unread ?? 0, openComposer } },
            { provide: DungeonRunService, useValue: {
                isActive: () => (opts.canRest ?? false) || !!share,
                // No dungeon, no seed to share, unless the test names one.
                capRunKind: () => share?.kind ?? 'expedition',
                dungeon: () => (share?.dungeonId ? getDungeonById(share.dungeonId) ?? null : null),
                // A salted run: the line shares its public seed, -2, never the layout seed.
                runSeeds: () => ({ publicSeed: -2, layoutSeed: 31337, layoutSource: 'salted' }),
                // The week's omen (doc 95 §1.3): none unless the test names one.
                seededModifier: () => opts.omen ?? null,
            } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, unknown>) =>
                    params ? `${key} ${JSON.stringify(params)}` : key,
            } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const actions = TestBed.inject(DungeonActionService);
    const unstuck = TestBed.inject(UnstuckService);
    unstuck.register(runner);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const key = (name: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
        fixture.detectChanges();
    };
    const press = (action: string) => {
        pad.next({ type: 'down', action });
        fixture.detectChanges();
    };
    return {
        fixture, actions, unstuck, runner, key, press, openDialog, openComponent, chatOffered, openComposer,
        open: () => host.querySelector('.ground-menu') !== null,
        rows: () => [...host.querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')],
        unstuckRow: () =>
            [...host.querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')].find(row =>
                row.textContent?.includes('dungeon.hud.menu.unstuck'),
            ),
    };
}

describe('the ground menu\'s keys (owner 2026-12-01: one menu key for the game)', () => {
    it('opens on Esc and START, never on Tab, which stays the browser\'s and moves focus', () => {
        const view = render();
        const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        document.dispatchEvent(tab);
        view.fixture.detectChanges();
        expect(tab.defaultPrevented).toBe(false);
        expect(view.open()).toBe(false);
        view.key('Escape');
        expect(view.open()).toBe(true);
        // Tab with the menu up does not close it either.
        const again = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        document.dispatchEvent(again);
        view.fixture.detectChanges();
        expect(again.defaultPrevented).toBe(false);
        expect(view.open()).toBe(true);
        view.key('Escape');
        expect(view.open()).toBe(false);
        view.press('dungeonGroundMenuToggle');
        expect(view.open()).toBe(true);
    });
});

describe('the ground menu cancels a buffered action on Esc / pad B', () => {
    it('Esc with the menu closed takes the buffered pick back and does NOT open the menu', () => {
        const view = render();
        view.actions.park({ type: 'attack', moveName: 'Tackle' });
        view.key('Escape');
        expect(view.actions.buffered()).toBeNull();
        expect(view.actions.cancelled()?.action).toEqual({ type: 'attack', moveName: 'Tackle' });
        expect(view.open()).toBe(false);
        // Nothing left to take back: Esc is the menu key again.
        view.key('Escape');
        expect(view.open()).toBe(true);
    });

    it('pad B with the menu closed takes it back; with nothing buffered it does nothing', () => {
        const view = render();
        view.actions.park({ type: 'useItem', itemKey: 'apple' });
        view.press('dungeonGroundMenuBack');
        expect(view.actions.buffered()).toBeNull();
        expect(view.open()).toBe(false);
        view.press('dungeonGroundMenuBack');
        expect(view.open()).toBe(false);
    });

    it('with the menu OPEN, Esc closes the menu and leaves the buffered pick alone', () => {
        const view = render();
        view.key('Escape');
        expect(view.open()).toBe(true);
        view.actions.park({ type: 'wait' });
        view.key('Escape');
        expect(view.open()).toBe(false);
        expect(view.actions.buffered()).toEqual({ type: 'wait' });
    });
});

describe('the main page (owner, playtest 2026-11-03)', () => {
    const labels = (view: ReturnType<typeof render>) => view.rows().map(row => row.textContent?.trim() ?? '');

    it('offers Face in place, On or Off, on a touch phone on its side alone (owner 2026-12-23)', () => {
        const face = (view: ReturnType<typeof render>) => view.rows().find(row => row.textContent?.includes('dungeon.hud.toolbar.face'));
        const usual = render();
        usual.key('Escape');
        expect(face(usual)).toBeUndefined();
        TestBed.resetTestingModule();

        const view = render();
        vi.spyOn(TestBed.inject(PhoneLayoutService), 'sideways').mockReturnValue(true);
        view.key('Escape');
        expect(face(view)!.textContent).toContain('story.settings.interface.motionOff');
        face(view)!.click();
        view.fixture.detectChanges();
        expect(setFaceInPlaceToggled).toHaveBeenCalledWith(true);
        expect(view.open(), 'the floor is handed back').toBe(false);
    });

    // Owner, 2026-12-17 (#6942): Party reads Team, and Co-op folded into
    // it as the Team page's Connection row (`dungeon-ground-menu-party.spec`).
    // Wiki stands before Options, as in the town menu (doc 101 §8, ticket 13).
    it('is Moves, Items, Team, Wiki, Options, Report a bug: no Co-op, Wait, Throw, Status or Unstuck', () => {
        const view = render();
        view.key('Escape');
        const rows = labels(view);
        expect(rows.slice(0, 6)).toEqual([
            'dungeon.hud.menu.moves',
            'dungeon.hud.menu.items',
            'story.party.menu.title',
            'story.hub_menu.wiki',
            'dungeon.hud.menu.options',
            'bugReport.menu.label',
        ]);
        for (const gone of ['dungeon.hud.menu.coop', 'Wait', 'Throw', 'story.status.open', 'story.party.status.open', 'dungeon.hud.menu.unstuck']) {
            expect(rows.some(row => row.includes(gone))).toBe(false);
        }
        expect(view.unstuckRow()).toBeUndefined();
    });

    describe('Arrange HUD (doc 116 §7)', () => {
        const balance = BALANCE.hudPieces as { offered: boolean };
        const shipped = balance.offered;
        afterEach(() => void (balance.offered = shipped));
        const row = (view: ReturnType<typeof render>) => view.rows().find(each => each.textContent?.trim() === 'dungeon.hud.arrange.open');

        it('is not listed until the owner turns it on', () => {
            expect(shipped).toBe(false);
            const view = render();
            view.key('Escape');
            expect(row(view)).toBeUndefined();
        });

        it('stands over Options once it is, closes the menu and opens the mode', () => {
            balance.offered = true;
            const view = render();
            const mode = vi.spyOn(TestBed.inject(HudArrangeService), 'open').mockImplementation(() => !view.open());
            view.key('Escape');
            const rows = labels(view);
            expect(rows.indexOf('dungeon.hud.arrange.open')).toBe(rows.indexOf('dungeon.hud.menu.options') - 1);
            expect(pressActivationKey(row(view)!, 'Enter')).toBe(true);
            view.fixture.detectChanges();
            expect(view.open()).toBe(false);
            expect(mode).toHaveBeenCalledTimes(1);
        });

        it('is not listed on a phone, whose panels have one layout', () => {
            balance.offered = true;
            const view = render();
            vi.spyOn(TestBed.inject(PhoneLayoutService), 'phone').mockReturnValue(true);
            view.key('Escape');
            expect(row(view)).toBeUndefined();
        });
    });

    // Doc 95 §1.4 (RM-2): a Weekly Trial's omen, by name, on the top page.
    it('names the week\'s omen in a run line under the rows, and in the list\'s name', () => {
        const view = render({ canRest: true, omen: 'trawl' });
        view.key('Escape');
        const host = view.fixture.nativeElement as HTMLElement;
        const line = host.querySelector('.menu-info.run-info');
        expect(line?.textContent).toContain('dungeon.seeded.modifier.run_info');
        expect(line?.textContent).toContain('dungeon.seeded.modifier.name.trawl');
        expect(host.querySelector('lib-game-menu [role="listbox"], [role="listbox"]')?.getAttribute('aria-label')).toContain(
            'dungeon.seeded.modifier.menu_label',
        );
        // A run with no omen has no run line.
        const plain = render({ canRest: true });
        plain.key('Escape');
        expect((plain.fixture.nativeElement as HTMLElement).querySelector('.run-info')).toBeNull();
    });

    it('still ends on Rest when a run can be parked', () => {
        const view = render({ canRest: true });
        view.key('Escape');
        expect(labels(view)[6]).toBe('dungeon.hud.menu.rest');
        expect(labels(view)).not.toContain('story.tutorial.skip.label');
    });

    // Owner, 2026-12-03: on a tutorial floor Skip tutorial is the one way
    // out. The floor's offer is the same `TutorialSkipState` the Skip row
    // and the HUD toolbar read (R70), written here as its controls do.
    it('on a tutorial floor drops Rest and keeps Skip tutorial, the way out', () => {
        const view = render({ canRest: true });
        const skip = TestBed.inject(TutorialSkipState);
        skip.write.available(true);
        view.key('Escape');
        const rows = labels(view);
        expect(rows).not.toContain('dungeon.hud.menu.rest');
        expect(rows.at(-1)).toBe('story.tutorial.skip.label');
        // Six fixed rows and the skip: Rest leaves no placeholder behind,
        // so the cursor's order (and the list's set size) is just one shorter.
        expect(view.rows()).toHaveLength(7);

        // A skip that is working keeps Rest away too (no flicker back).
        skip.write.available(false);
        skip.write.working(true);
        view.fixture.detectChanges();
        expect(labels(view)).not.toContain('dungeon.hud.menu.rest');

        // The tutorial gone (its registration disposed), Rest is back.
        skip.write.working(false);
        view.fixture.detectChanges();
        expect(labels(view)[6]).toBe('dungeon.hud.menu.rest');
    });

    it('greys Items out while the bag is empty (Throw lives in the item submenu now)', () => {
        const view = render();
        view.key('Escape');
        const items = view.rows()[1];
        expect(items.textContent).toContain('dungeon.hud.menu.items');
        expect(items.matches('[aria-disabled="true"], :disabled, .disabled')).toBe(true);
    });
});

describe('the main page\'s Report a bug row (#6342)', () => {
    const labels = (view: ReturnType<typeof render>) => view.rows().map(row => row.textContent?.trim() ?? '');
    const settle = async (view: ReturnType<typeof render>) => {
        view.fixture.detectChanges();
        await view.fixture.whenStable();
        await Promise.resolve();
        view.fixture.detectChanges();
    };
    const reportRow = (view: ReturnType<typeof render>) =>
        view.rows().find(row => row.textContent?.trim() === 'bugReport.menu.label');

    it('follows Options, before Rest', () => {
        const view = render({ canRest: true });
        view.key('Escape');
        const rows = labels(view);
        expect(rows.indexOf('bugReport.menu.label')).toBe(rows.indexOf('dungeon.hud.menu.options') + 1);
        expect(rows.indexOf('dungeon.hud.menu.rest')).toBe(rows.indexOf('bugReport.menu.label') + 1);
    });

    it('is not listed in a build with no api-time', () => {
        const view = render({ canRest: true, online: false });
        view.key('Escape');
        const rows = labels(view);
        expect(rows).not.toContain('bugReport.menu.label');
        expect(rows.slice(4, 6)).toEqual(['dungeon.hud.menu.options', 'dungeon.hud.menu.rest']);
    });

    for (const key of ['Enter', ' '] as const) {
        it(`by keyboard: ${key === ' ' ? 'Space' : key} on the row closes the menu and opens the report by key`, async () => {
            const view = render();
            view.key('Escape');
            await settle(view);
            const row = reportRow(view);
            expect(row).toBeDefined();
            row!.focus();
            expect(pressActivationKey(row!, key)).toBe(true);
            await settle(view);
            expect(view.open()).toBe(false);
            expect(view.openDialog).toHaveBeenCalledTimes(1);
            expect(view.openDialog).toHaveBeenCalledWith(ISSUE_REPORT_DIALOG);
        });
    }

    it('by pad: Start, down to the row, the confirm button', async () => {
        const view = render();
        view.press('dungeonGroundMenuToggle');
        await settle(view);
        for (let i = 0; i < 5; i++) view.press('dungeonGroundMenuDown');
        await settle(view);
        expect(document.activeElement).toBe(reportRow(view));
        view.press('dungeonGroundMenuConfirm');
        await settle(view);
        expect(view.open()).toBe(false);
        expect(view.openDialog).toHaveBeenCalledWith(ISSUE_REPORT_DIALOG);
    });
});

describe('the main page\'s Chat row (owner 2026-12-22)', () => {
    const labels = (view: ReturnType<typeof render>) => view.rows().map(row => row.textContent?.trim() ?? '');
    const chatRow = (view: ReturnType<typeof render>) =>
        view.rows().find(row => row.textContent?.includes('story.chat.pill'));
    const settle = async (view: ReturnType<typeof render>) => {
        view.fixture.detectChanges();
        await view.fixture.whenStable();
        await Promise.resolve();
        view.fixture.detectChanges();
    };

    it('follows Team while the chat panel is the log only, and is not listed otherwise', () => {
        const solo = render({ chat: { offered: true } });
        solo.key('Escape');
        expect(labels(solo).slice(0, 6)).toEqual([
            'dungeon.hud.menu.moves',
            'dungeon.hud.menu.items',
            'story.party.menu.title',
            'story.chat.pill',
            'story.hub_menu.wiki',
            'dungeon.hud.menu.options',
        ]);
        const other = render({ chat: { offered: false } });
        other.key('Escape');
        expect(chatRow(other)).toBeUndefined();
    });

    it('is an option of the listbox, and says the unread lines in its name', () => {
        const quiet = render({ chat: { offered: true } });
        quiet.key('Escape');
        expect(chatRow(quiet)?.getAttribute('role')).toBe('option');
        expect(chatRow(quiet)?.textContent?.trim()).toBe('story.chat.pill');

        const busy = render({ chat: { offered: true, unread: 3 } });
        busy.key('Escape');
        expect(chatRow(busy)?.getAttribute('aria-label')).toBe('story.chat.openUnread {"unread":3}');
        expect(chatRow(busy)?.querySelector('.item-count')?.textContent).toBe('3');
    });

    for (const key of ['Enter', ' '] as const) {
        it(`by keyboard: ${key === ' ' ? 'Space' : key} on the row closes the menu, then opens the chat`, async () => {
            const view = render({ chat: { offered: true } });
            view.key('Escape');
            await settle(view);
            // The first key ends the offer (the player is on a keyboard now):
            // the row stays for as long as this menu does.
            view.chatOffered.set(false);
            await settle(view);
            for (let i = 0; i < 3; i++) {
                document.activeElement!.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
                );
                await settle(view);
            }
            const row = chatRow(view)!;
            expect(document.activeElement).toBe(row);
            expect(pressActivationKey(row, key)).toBe(true);
            await settle(view);
            expect(view.open()).toBe(false);
            expect(view.openComposer).toHaveBeenCalledTimes(1);
            // Shut as far as the chat can tell: it opens under no menu.
            expect(view.openComposer).toHaveReturnedWith(false);

            view.key('Escape');
            expect(chatRow(view), 'the next opening asks again').toBeUndefined();
        });
    }

    it('by pad: down to the row, the confirm button', async () => {
        const view = render({ chat: { offered: true } });
        view.press('dungeonGroundMenuToggle');
        await settle(view);
        for (let i = 0; i < 3; i++) view.press('dungeonGroundMenuDown');
        await settle(view);
        expect(document.activeElement).toBe(chatRow(view));
        view.press('dungeonGroundMenuConfirm');
        await settle(view);
        expect(view.open()).toBe(false);
        expect(view.openComposer).toHaveReturnedWith(false);
    });
});

describe('the main page\'s Share seed row (owner 2026-12-12)', () => {
    const labels = (view: ReturnType<typeof render>) => view.rows().map(row => row.textContent?.trim() ?? '');
    const shareRow = (view: ReturnType<typeof render>) =>
        view.rows().find(row => row.textContent?.trim() === 'dungeon.hud.menu.share_seed');

    it('follows Report a bug on an expedition, before Rest', () => {
        const view = render({ canRest: true, share: { kind: 'expedition', dungeonId: 'tiny-woods' } });
        view.key('Escape');
        const rows = labels(view);
        expect(rows.indexOf('dungeon.hud.menu.share_seed')).toBe(rows.indexOf('bugReport.menu.label') + 1);
        expect(rows.indexOf('dungeon.hud.menu.rest')).toBe(rows.indexOf('dungeon.hud.menu.share_seed') + 1);
    });

    it('is not listed for a run whose floors a code cannot carry', () => {
        for (const kind of ['pit', 'raid', 'dojo', 'tutorial', 'story'] as const) {
            const view = render({ canRest: true, share: { kind, dungeonId: 'tiny-woods' } });
            view.key('Escape');
            expect(labels(view)).not.toContain('dungeon.hud.menu.share_seed');
        }
        // Nor with no run, or a dungeon the registry does not know.
        const free = render();
        free.key('Escape');
        expect(labels(free)).not.toContain('dungeon.hud.menu.share_seed');
        const unknown = render({ share: { kind: 'expedition', dungeonId: 'not-a-dungeon' } });
        unknown.key('Escape');
        expect(labels(unknown)).not.toContain('dungeon.hud.menu.share_seed');
    });

    it('opens Share seed with the run\'s seed, its expedition code and the versions', () => {
        const view = render({ share: { kind: 'expedition', dungeonId: 'tiny-woods' } });
        view.key('Escape');
        shareRow(view)!.click();
        view.fixture.detectChanges();
        expect(view.open()).toBe(false);
        expect(view.openComponent).toHaveBeenCalledTimes(1);
        const [component, config] = view.openComponent.mock.calls[0] as unknown as [unknown, { data: Record<string, unknown> }];
        expect(component).toBe(ShareSeedDialogComponent);
        const data = config.data;
        // The public seed -2 travels unsigned, and a salted run is not offline.
        expect(data).toMatchObject({ seed: 0xfffffffe, offline: false, version: 'dev', generator: GENERATOR_VERSION });
        expect(data['dungeon']).toBe('Tiny Woods');
        const decoded = decodeRescueCode(normalizeRescueCode(String(data['code'])));
        expect(decoded.ok && decoded.code).toMatchObject({
            kind: 'mission',
            dungeonIndex: getDungeonById('tiny-woods')!.index,
            floor: 1,
            seed: 0xfffffffe,
        });
    });
});
