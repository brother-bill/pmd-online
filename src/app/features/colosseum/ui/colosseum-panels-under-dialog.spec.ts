import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { enTranslation } from '../../../../testing/fakes/translation';
import { holdPadButton } from '../../../../testing/hold-pad-button';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { ArmyMember } from '../lib/colosseum-army';
import { settleArmyRun, startArmyRun } from '../lib/colosseum-army-run';
import { openFormation } from '../lib/colosseum-formation';
import { FINAL_BOUT } from '../lib/colosseum-opponents';
import { HANDBOOK } from '../../../core/services/handbook/handbook';
import {
    ColosseumHudStore,
    type ColosseumHopPrompt,
    type ColosseumHudActions,
    type ColosseumItemPrompt,
    type ColosseumWatch,
} from '../services/colosseum-hud.store';
import { ColosseumPlacementStore } from '../services/colosseum-placement.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudComponent } from './colosseum-hud.component';
import { ColosseumPlacementComponent } from './placement/colosseum-placement.component';

/**
 * A dialog that is up keeps the focus, the keys and the pad when a Colosseum
 * panel appears behind it (a party invite, a notice): every panel waits, and
 * takes both as it closes, as the main menu does
 * (`menu-overlay-focus.spec.ts`). The rule is `takeWhenNoDialog`'s. The real dialog layer and the real gamepad
 * service run here; the pad is pressed through the touch deck's own buttons,
 * which the service reads as a pad's.
 */

@Component({
    standalone: true,
    template: `<button type="button" class="dialog-one" (click)="pressed.push('one')">one</button
        ><button type="button" class="dialog-two" (click)="pressed.push('two')">two</button>`,
})
class TwoButtonDialogComponent {
    readonly pressed: string[] = [];
}

const ARMY: ArmyMember[] = [{ species: 'Machop', from: 'starter' }, { species: 'Pikachu', from: 'recruit' }];
const pit = { w: 18, h: 12 };
const SIDE = { standing: 1, total: 1, hp: 90, maxHp: 90 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 1, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };
const PILOT = { id: 'r0', species: 'Machop', label: 'Machop', hp: 30, maxHp: 30 };
const FOE = { id: 'b0', species: 'Meowth', label: 'Meowth', hp: 30, maxHp: 30, reach: 'hit', distance: 1, face: 'left' } as const;
const PICK: ColosseumHopPrompt = { phase: 'pick', turn: 1, fighters: [{ ...PILOT, n: 1 }], current: null };
const ORDER: ColosseumHopPrompt = {
    phase: 'order',
    turn: 1,
    pilot: PILOT,
    moves: [{ move: 'Tackle', usable: true, pp: 1, self: false, targets: [FOE] }],
    facing: 'right',
    canSwitch: false,
};
const POUCH: ColosseumItemPrompt = { phase: 'pouch', turn: 0, stacks: [{ item: 'blast_seed', count: 1 }], used: 0, cap: 2 };

const settle = async () => {
    for (let i = 0; i < 3; i++) {
        TestBed.tick();
        await new Promise<void>(resolve => setTimeout(resolve));
    }
};
const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

describe('the Colosseum\'s panels under an open dialog', () => {
    const portrait = signal(false);
    /** The run's step, null between runs. */
    const phase = signal<'starter' | 'recruit' | 'over' | null>('over');
    const openJournal = vi.fn(async (): Promise<void> => undefined);
    let dialogs: DialogService;
    let pad: LibGamepadService;
    let undoVisible: () => void;

    const press = (button: number) => {
        pad.setVirtualButton(button, true);
        pad.setVirtualButton(button, false);
    };
    /** A key pressed where the focus is, as a browser sends it. */
    const key = (k: string) => {
        const target = () => document.activeElement ?? document.body;
        // The CDK tells Escape by its `keyCode`.
        const init = { key: k, keyCode: k === 'Escape' ? 27 : 0, bubbles: true, cancelable: true };
        target().dispatchEvent(new KeyboardEvent('keydown', init));
        // Where the focus is by then: the press may have closed a dialog.
        target().dispatchEvent(new KeyboardEvent('keyup', init));
    };
    const openDialog = async () => {
        const ref = dialogs.open(TwoButtonDialogComponent);
        await settle();
        document.querySelector<HTMLElement>('.dialog-one')!.focus();
        return ref;
    };
    const focused = () => (document.activeElement as HTMLElement | null)?.dataset['testid'] ?? document.activeElement?.className;

    beforeEach(() => {
        undoVisible = makeElementsVisible();
        portrait.set(false);
        phase.set('over');
        openJournal.mockReset();
        const run = settleArmyRun({ ...startArmyRun(ARMY[0]!), army: ARMY, bout: FINAL_BOUT, purse: 1900 }, 'win', false);
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                { provide: TranslationService, useValue: enTranslation() },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TouchDeviceService, useValue: { isPortraitTouch: portrait, isPhoneSideways: signal(false), isTouchDevice: portrait } },
                { provide: PortraitLoaderService, useValue: { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' } },
                {
                    provide: ColosseumRunService,
                    useValue: {
                        receipt: signal({ run, paid: true }), money: signal(500), nextMatchup: () => null, phase, book: () => 'open',
                        refusal: () => null, pouch: () => [], gateOpen: () => true, dailyStatus: () => 'open', dailyToday: () => null,
                        dailyLatest: () => null, dailyBest: () => null, starterOffer: () => ARMY, recruitOffer: () => ({ offers: ARMY, defeated: [] }),
                        nextOpponent: () => null, ownSeat: () => false, armyFighter: (species: string) => ({ species, level: 20, moves: ['Tackle'] }),
                    },
                },
                { provide: HANDBOOK, useValue: { openJournal } },
            ],
        });
        dialogs = TestBed.inject(DialogService);
        pad = TestBed.inject(LibGamepadService);
    });

    afterEach(() => {
        dialogs.closeAll();
        TestBed.resetTestingModule();
        undoVisible();
        document.body.innerHTML = '';
    });

    describe('the placement', () => {
        const place = async (finalBet: number | null = null) => {
            const store = TestBed.inject(ColosseumPlacementStore);
            const fixture = TestBed.createComponent(ColosseumPlacementComponent);
            document.body.appendChild(fixture.nativeElement);
            const outcome = vi.fn();
            void store.open(openFormation('red', 3, pit), ['Rattata', 'Pidgey', 'Zubat'], { finalBet }).then(outcome);
            fixture.autoDetectChanges();
            await settle();
            return { store, outcome };
        };

        for (const upright of [false, true]) {
            describe(upright ? 'as the sheet of an upright phone' : 'over the arena', () => {
                beforeEach(() => portrait.set(upright));

                it('leaves the focus with the dialog, and Start has it once that closes', async () => {
                    const ref = await openDialog();
                    await place();
                    expect(at('colosseum-placement')).not.toBeNull();
                    expect(focused()).toBe('dialog-one');
                    ref.close();
                    await settle();
                    expect(focused()).toBe('colosseum-place-start');
                });

                it('leaves the pad and the arrows with the dialog, and has them once that closes', async () => {
                    const ref = await openDialog();
                    const { store } = await place();
                    document.querySelector<HTMLElement>('.dialog-one')!.focus();
                    press(LibGamepadButton.DPAD_DOWN);
                    expect(focused()).toBe('dialog-two');
                    key('ArrowUp');
                    expect(focused()).toBe('dialog-one');
                    press(LibGamepadButton.A);
                    expect((ref.componentInstance as TwoButtonDialogComponent).pressed).toEqual(['one']);
                    // B closes the dialog, not the placement behind it.
                    press(LibGamepadButton.B);
                    expect(dialogs.hasOpenDialogs()).toBe(false);
                    expect(store.edit()).not.toBeNull();
                    await settle();
                    press(LibGamepadButton.DPAD_DOWN);
                    expect(focused()).toBe('colosseum-place-move');
                    key('ArrowUp');
                    expect(focused()).toBe('colosseum-place-start');
                    press(LibGamepadButton.B);
                    expect(store.edit()).toBeNull();
                });
            });
        }

        it('waits for the last of two dialogs', async () => {
            const first = await openDialog();
            const second = await openDialog();
            await place();
            second.close();
            await settle();
            expect(at('colosseum-placement')!.contains(document.activeElement)).toBe(false);
            first.close();
            await settle();
            expect(focused()).toBe('colosseum-place-start');
        });

        it('a pad\'s A held on the dialog\'s own close does not start the bout', async () => {
            const ref = await openDialog();
            const { store } = await place();
            const one = document.querySelector<HTMLElement>('.dialog-one')!;
            one.addEventListener('click', () => ref.close());
            one.focus();
            vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
            try {
                pad.setVirtualButton(LibGamepadButton.A, true);
                TestBed.tick();
                await Promise.resolve();
                expect(focused()).toBe('colosseum-place-start');
                vi.advanceTimersByTime(3000);
                expect(store.edit()).not.toBeNull();
                pad.setVirtualButton(LibGamepadButton.A, false);
            } finally {
                vi.useRealTimers();
            }
        });

        it('a pad\'s B held on the dialog it closes does not leave the placement, and its next press does', async () => {
            await openDialog();
            const { store } = await place();
            vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
            try {
                pad.setVirtualButton(LibGamepadButton.B, true);
                expect(dialogs.hasOpenDialogs()).toBe(false);
                TestBed.tick();
                vi.advanceTimersByTime(3000);
                expect(store.edit()).not.toBeNull();
                pad.setVirtualButton(LibGamepadButton.B, false);
            } finally {
                vi.useRealTimers();
            }
            press(LibGamepadButton.B);
            expect(store.edit()).toBeNull();
        });

        it('a dialog opened from it hands the focus back to the button that opened it, not to Start', async () => {
            await place(2700);
            const bet = at('colosseum-place-bet')!;
            bet.focus();
            bet.click();
            await settle();
            expect(dialogs.hasOpenDialogs()).toBe(true);
            dialogs.closeAll();
            await settle();
            expect(focused()).toBe('colosseum-place-bet');
            press(LibGamepadButton.DPAD_DOWN);
            expect(focused()).toBe('colosseum-place-back');
        });

        it('a phone turned under a dialog gives the redrawn menu both as the dialog closes', async () => {
            await place();
            const ref = await openDialog();
            portrait.set(true);
            await settle();
            expect(focused()).toBe('dialog-one');
            press(LibGamepadButton.DPAD_DOWN);
            expect(focused()).toBe('dialog-two');
            ref.close();
            await settle();
            expect(focused()).toBe('colosseum-place-start');
            press(LibGamepadButton.DPAD_DOWN);
            expect(focused()).toBe('colosseum-place-move');
        });

        describe('with the grid up as the dialog opens', () => {
            const grid = async () => {
                const placed = await place();
                at('colosseum-place-move')!.click();
                await settle();
                expect(placed.store.mode()).toBe('grid');
                return placed;
            };

            it('the pad and the keys are the dialog\'s, and the grid\'s again after', async () => {
                const { store } = await grid();
                const ref = await openDialog();
                const before = store.edit();
                press(LibGamepadButton.DPAD_LEFT);
                press(LibGamepadButton.A);
                key('Enter');
                key(' ');
                expect(store.edit()).toBe(before);
                ref.close();
                await settle();
                press(LibGamepadButton.DPAD_LEFT);
                expect(store.edit()!.cursor.x).toBe(before!.cursor.x - 1);
                key('ArrowRight');
                expect(store.edit()!.cursor.x).toBe(before!.cursor.x);
            });

            it('a key held on the dialog\'s close is not the grid\'s when it repeats, and its next press is', async () => {
                const { store } = await grid();
                const ref = await openDialog();
                const before = store.edit();
                vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
                try {
                    pad.setVirtualButton(LibGamepadButton.DPAD_LEFT, true);
                    ref.close();
                    TestBed.tick();
                    vi.advanceTimersByTime(3000);
                    expect(store.edit()).toBe(before);
                    pad.setVirtualButton(LibGamepadButton.DPAD_LEFT, false);
                } finally {
                    vi.useRealTimers();
                }
                press(LibGamepadButton.DPAD_LEFT);
                expect(store.edit()!.cursor.x).toBe(before!.cursor.x - 1);
            });

            for (const [how, close] of [
                ['B', () => press(LibGamepadButton.B)],
                ['Escape', () => key('Escape')],
            ] as const) {
                it(`the ${how} that closes the dialog is not the grid's Back as well`, async () => {
                    const { store } = await grid();
                    await openDialog();
                    close();
                    expect(dialogs.hasOpenDialogs()).toBe(false);
                    await settle();
                    expect(store.mode()).toBe('grid');
                    close();
                    expect(store.mode()).toBe('menu');
                });
            }
        });
    });

    describe('the Champion screen', () => {
        const won = async () => {
            const store = TestBed.inject(ColosseumHudStore);
            const continued = vi.fn();
            store.bind({ continueAfterSettle: continued } as Partial<ColosseumHudActions> as ColosseumHudActions);
            const fixture = TestBed.createComponent(ColosseumHudComponent);
            document.body.appendChild(fixture.nativeElement);
            fixture.autoDetectChanges();
            await settle();
            const ref = await openDialog();
            store.setSettled({ bout: FINAL_BOUT, matchupId: 'spec', winner: 'red', outcome: 'win', prize: 0 });
            store.setStage('settled');
            await settle();
            expect(at('colosseum-champion')).not.toBeNull();
            return { store, continued, ref };
        };

        for (const upright of [false, true]) {
            describe(upright ? 'as the sheet of an upright phone' : 'over the arena', () => {
                beforeEach(() => portrait.set(upright));

                it('leaves the focus and the pad with the dialog, and Continue has both once that closes', async () => {
                    const { continued, ref } = await won();
                    expect(focused()).toBe('dialog-one');
                    press(LibGamepadButton.DPAD_DOWN);
                    expect(focused()).toBe('dialog-two');
                    press(LibGamepadButton.A);
                    expect((ref.componentInstance as TwoButtonDialogComponent).pressed).toEqual(['two']);
                    expect(continued).not.toHaveBeenCalled();
                    ref.close();
                    await settle();
                    expect(focused()).toBe('colosseum-continue');
                    await new Promise(resolve => setTimeout(resolve, BALANCE.confirmGraceMs + 20));
                    press(LibGamepadButton.A);
                    expect(continued).toHaveBeenCalledTimes(1);
                });
            });
        }

        it('a dialog opened and closed over it leaves the focus where it was', async () => {
            const { store, ref } = await won();
            ref.close();
            await settle();
            store.togglePanel('kit');
            await settle();
            expect(focused()).toBe('colosseum-kit-close');
            const next = await openDialog();
            next.close();
            await settle();
            expect(focused()).toBe('colosseum-kit-close');
        });
    });

    describe('the HUD', () => {
        const mountHud = async (actions: Partial<ColosseumHudActions> = {}) => {
            const store = TestBed.inject(ColosseumHudStore);
            store.bind({ hopPreview: () => undefined, hopAimHits: () => [], itemPreview: () => undefined, ...actions } as Partial<ColosseumHudActions> as ColosseumHudActions);
            const fixture = TestBed.createComponent(ColosseumHudComponent);
            document.body.appendChild(fixture.nativeElement);
            fixture.autoDetectChanges();
            await settle();
            return store;
        };
        const watch = (store: ColosseumHudStore) => {
            store.setWatch(WATCH);
            store.setStage('watching');
        };
        const settled = (store: ColosseumHudStore, bout: number, outcome: 'win' | 'lose') => {
            store.setSettled({ bout, matchupId: 'spec', winner: outcome === 'win' ? 'red' : 'blue', outcome, prize: 0 });
            store.setStage('settled');
        };
        const step = (store: ColosseumHudStore, now: 'starter' | 'recruit' | null) => {
            phase.set(now);
            store.setStage('ready');
        };

        /** What appears under the dialog, and the button it gives the focus to. */
        const PANELS: [string, string, (store: ColosseumHudStore) => void, before?: (store: ColosseumHudStore) => void][] = [
            ['the result of an ordinary bout', 'colosseum-continue', store => settled(store, 0, 'win')],
            ['the result of a Final not won', 'colosseum-continue', store => settled(store, FINAL_BOUT, 'lose')],
            ['the run\'s step panel', 'colosseum-start', store => step(store, null)],
            ['the starter picker', 'army-picker-offer-o0', store => step(store, 'starter')],
            ['the recruit picker', 'army-picker-offer-o0', store => step(store, 'recruit')],
            ['a bout starting', 'colosseum-pause-toggle', watch],
            ['the hop-in\'s pick', 'colosseum-hop-fighter-0', store => store.setHop(PICK), watch],
            ['the hop-in\'s order', 'colosseum-hop-move-0', store => store.setHop(ORDER), watch],
            ['the item panel', 'colosseum-items-stack-0', store => store.setItem(POUCH), watch],
            ['the pause card', 'colosseum-resume', store => store.setPaused(true), watch],
            ['an opened Kit', 'colosseum-kit-close', store => store.togglePanel('kit'), watch],
        ];

        for (const upright of [false, true]) {
            describe(upright ? 'on an upright phone' : 'over the arena', () => {
                beforeEach(() => portrait.set(upright));

                it.each(PANELS)('%s leaves the focus and the pad with the dialog, and %s has the focus once that closes', async (_name, id, appear, before) => {
                    const store = await mountHud();
                    store.setStage('placing');
                    before?.(store);
                    await settle();
                    const ref = await openDialog();
                    appear(store);
                    await settle();
                    expect(at(id)).not.toBeNull();
                    expect(focused()).toBe('dialog-one');
                    press(LibGamepadButton.DPAD_DOWN);
                    expect(focused()).toBe('dialog-two');
                    press(LibGamepadButton.A);
                    expect((ref.componentInstance as TwoButtonDialogComponent).pressed).toEqual(['two']);
                    ref.close();
                    await settle();
                    expect(focused()).toBe(id);
                });

                it.each(PANELS)('%s does not take the focus again as a dialog opened over it closes', async (_name, id, appear, before) => {
                    const store = await mountHud();
                    store.setStage('placing');
                    before?.(store);
                    await settle();
                    appear(store);
                    await settle();
                    expect(focused()).toBe(id);
                    at('colosseum-how-to')!.focus();
                    const ref = await openDialog();
                    ref.close();
                    await settle();
                    expect(focused()).toBe('colosseum-how-to');
                });

                it('appearing under an open dialog leaves it the pad and the arrows, and has both once that closes', async () => {
                    const ref = await openDialog();
                    TestBed.inject(ColosseumHudStore).setStage('ready');
                    phase.set(null);
                    await mountHud();
                    document.querySelector<HTMLElement>('.dialog-one')!.focus();
                    press(LibGamepadButton.DPAD_DOWN);
                    expect(focused()).toBe('dialog-two');
                    key('ArrowUp');
                    expect(focused()).toBe('dialog-one');
                    press(LibGamepadButton.A);
                    expect((ref.componentInstance as TwoButtonDialogComponent).pressed).toEqual(['one']);
                    press(LibGamepadButton.B);
                    expect(dialogs.hasOpenDialogs()).toBe(false);
                    await settle();
                    expect(focused()).toBe('colosseum-start');
                    press(LibGamepadButton.DPAD_UP);
                    expect(focused()).toMatch(/^colosseum-/);
                    expect(focused()).not.toBe('colosseum-start');
                });
            });
        }

        it.each([
            ['the result', 'colosseum-continue', (store: ColosseumHudStore) => settled(store, 0, 'win')],
            ['the starter picker', 'army-picker-offer-o0', (store: ColosseumHudStore) => step(store, 'starter')],
            ['a bout playing', 'colosseum-pause-toggle', watch],
        ] as const)('%s, redrawn as the phone is turned under a dialog, has the focus once that closes', async (_name, id, appear) => {
            const store = await mountHud();
            appear(store);
            await settle();
            expect(focused()).toBe(id);
            const ref = await openDialog();
            portrait.set(true);
            await settle();
            expect(focused()).toBe('dialog-one');
            ref.close();
            await settle();
            expect(focused()).toBe(id);
        });

        it('a prompt that closes the Log under a dialog leaves the focus there, and has it after', async () => {
            portrait.set(true);
            const store = await mountHud();
            watch(store);
            await settle();
            at('colosseum-log-toggle')!.focus();
            at('colosseum-log-toggle')!.click();
            await settle();
            expect(focused()).toBe('colosseum-log-close');
            const ref = await openDialog();
            store.setItem(POUCH);
            await settle();
            expect(store.panel()).toBeNull();
            expect(focused()).toBe('dialog-one');
            ref.close();
            await settle();
            expect(focused()).toBe('colosseum-items-stack-0');
        });

        it('the pilot is not turned by the pad\'s Y or the Z key while a dialog is open, and is after', async () => {
            const hopPreview = vi.fn();
            const store = await mountHud({ hopPreview });
            watch(store);
            store.setHop(ORDER);
            await settle();
            const ref = await openDialog();
            hopPreview.mockClear();
            press(LibGamepadButton.Y);
            key('z');
            expect(hopPreview).not.toHaveBeenCalled();
            ref.close();
            await settle();
            press(LibGamepadButton.Y);
            expect(hopPreview).toHaveBeenCalledTimes(1);
            key('z');
            expect(hopPreview).toHaveBeenCalledTimes(2);
        });

        describe('a press that a dialog had is not the HUD\'s as well', () => {
            /** Hold a pad button as the dialog closes, long enough to repeat, then let it go. */
            const holdThrough = (button: number, close: () => void) => {
                vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
                try {
                    pad.setVirtualButton(button, true);
                    close();
                    expect(dialogs.hasOpenDialogs()).toBe(false);
                    TestBed.tick();
                    vi.advanceTimersByTime(3000);
                    pad.setVirtualButton(button, false);
                } finally {
                    vi.useRealTimers();
                }
            };

            it('a pad\'s Y held as the dialog closes does not turn the pilot, and its next press does', async () => {
                const hopPreview = vi.fn();
                const store = await mountHud({ hopPreview });
                watch(store);
                store.setHop(ORDER);
                await settle();
                const ref = await openDialog();
                hopPreview.mockClear();
                holdThrough(LibGamepadButton.Y, () => ref.close());
                expect(hopPreview).not.toHaveBeenCalled();
                press(LibGamepadButton.Y);
                expect(hopPreview).toHaveBeenCalledTimes(1);
            });

            it.each(['KIT', 'LOG', 'CONTROL', 'ITEM', 'PAUSE'] as const)('the %s button held as the dialog closes does nothing, and its next press does', async name => {
                const asked: string[] = [];
                const store = await mountHud({ setPaused: () => asked.push('pause'), hopToggle: () => asked.push('control'), itemToggle: () => asked.push('item') });
                watch(store);
                await settle();
                vi.spyOn(store, 'togglePanel').mockImplementation(panel => void asked.push(panel ?? 'none'));
                const button = TestBed.inject(InputBindingsService).buttonsFor(INPUT_ACTIONS[`COLOSSEUM_${name}`])[0]!;
                const ref = await openDialog();
                holdThrough(button, () => ref.close());
                expect(asked).toEqual([]);
                press(button);
                expect(asked).toHaveLength(1);
            });

            it('the pad\'s B held on the dialog it closes does not hand back the pilot, and its next press does', async () => {
                const hopOrder = vi.fn();
                const store = await mountHud({ hopOrder });
                watch(store);
                store.setHop(ORDER);
                await settle();
                await openDialog();
                holdThrough(LibGamepadButton.B, () => undefined);
                expect(hopOrder).not.toHaveBeenCalled();
                press(LibGamepadButton.B);
                expect(hopOrder).toHaveBeenCalledExactlyOnceWith('release');
            });

            describe('and does not skip the hold on the winners', () => {
                const hold = async () => {
                    const skipHold = vi.fn();
                    const store = await mountHud({ skipHold });
                    watch(store);
                    await settle();
                    return { store, skipHold };
                };
                const tap = (target: HTMLElement) => {
                    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
                    target.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
                    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
                };
                const WAYS: [string, () => void][] = [
                    ['Escape', () => key('Escape')],
                    ['a held Escape', () => {
                        key('Escape');
                        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', repeat: true, bubbles: true, cancelable: true }));
                    }],
                    ['the pad\'s B', () => press(LibGamepadButton.B)],
                    ['the pad\'s A on its button', () => press(LibGamepadButton.A)],
                    ['a held B', () => holdThrough(LibGamepadButton.B, () => undefined)],
                    ['a held A', () => holdThrough(LibGamepadButton.A, () => undefined)],
                    ['a tap on its button', () => tap(document.querySelector<HTMLElement>('.dialog-one')!)],
                    ['a tap beside it', () => tap(document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!)],
                ];
                for (const begins of ['before the dialog opens', 'under the dialog'] as const) {
                    it.each(WAYS)(`%s that closes the dialog, the hold begun ${begins}; the next press does`, async (_way, close) => {
                        const { store, skipHold } = await hold();
                        if (begins === 'before the dialog opens') store.setHolding(true);
                        const ref = await openDialog();
                        store.setHolding(true);
                        await settle();
                        document.querySelector<HTMLElement>('.dialog-one')!.addEventListener('click', () => ref.close());
                        document.querySelector<HTMLElement>('.dialog-one')!.focus();
                        close();
                        expect(dialogs.hasOpenDialogs()).toBe(false);
                        await settle();
                        expect(skipHold).not.toHaveBeenCalled();
                        press(LibGamepadButton.X);
                        expect(skipHold).toHaveBeenCalledTimes(1);
                    });
                }
            });
        });

        describe('a held button or key is one press, with no dialog open', () => {
            const ACTIONS = ['KIT', 'LOG', 'CONTROL', 'ITEM', 'PAUSE'] as const;
            const bout = async () => {
                const asked: string[] = [];
                const store = await mountHud({ setPaused: () => asked.push('PAUSE'), hopToggle: () => asked.push('CONTROL'), itemToggle: () => asked.push('ITEM') });
                watch(store);
                await settle();
                vi.spyOn(store, 'togglePanel').mockImplementation(panel => void asked.push(panel?.toUpperCase() ?? 'none'));
                return asked;
            };

            it.each(ACTIONS)('the pad\'s %s button', async name => {
                const asked = await bout();
                const button = TestBed.inject(InputBindingsService).buttonsFor(INPUT_ACTIONS[`COLOSSEUM_${name}`])[0]!;
                holdPadButton(pad, button);
                expect(asked).toEqual([name]);
                press(button);
                expect(asked).toEqual([name, name]);
            });

            it.each(ACTIONS)('the %s key', async name => {
                const asked = await bout();
                const held = TestBed.inject(InputBindingsService).keysFor(INPUT_ACTIONS[`COLOSSEUM_${name}`])[0]!;
                for (const repeat of [false, true, true, true]) {
                    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: held, repeat, bubbles: true, cancelable: true }));
                }
                expect(asked).toEqual([name]);
            });
        });

        it('How to play, which pauses the bout, gives the focus back to its button and not to Resume', async () => {
            const store = await mountHud({ setPaused: paused => store.setPaused(paused) });
            watch(store);
            await settle();
            openJournal.mockImplementation(() => new Promise(resolve => dialogs.open(TwoButtonDialogComponent).closed.subscribe(() => resolve())));
            at('colosseum-how-to')!.focus();
            at('colosseum-how-to')!.click();
            await settle();
            expect(dialogs.hasOpenDialogs()).toBe(true);
            expect(store.paused()).toBe(true);
            dialogs.closeAll();
            await settle();
            expect(focused()).toBe('colosseum-how-to');
        });

        it('How to play gives the focus back to its button, not to the step panel a turned phone redrew under it', async () => {
            const store = await mountHud();
            step(store, null);
            await settle();
            openJournal.mockImplementation(() => new Promise(resolve => dialogs.open(TwoButtonDialogComponent).closed.subscribe(() => resolve())));
            at('colosseum-how-to')!.focus();
            at('colosseum-how-to')!.click();
            await settle();
            portrait.set(true);
            await settle();
            expect(dialogs.hasOpenDialogs()).toBe(true);
            dialogs.closeAll();
            await settle();
            expect(focused()).toBe('colosseum-how-to');
        });
    });
});
