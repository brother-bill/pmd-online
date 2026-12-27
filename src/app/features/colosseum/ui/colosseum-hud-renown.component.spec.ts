import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { enTranslation } from '../../../../testing/fakes/translation';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { ArmySettled } from '../lib/colosseum-army-receipt';
import { settleArmyRun, startArmyRun, type BoutOutcome } from '../lib/colosseum-army-run';
import { FINAL_BOUT } from '../lib/colosseum-opponents';
import { COLOSSEUM_RENOWN_KEY, readRenown, writeRenown } from '../lib/colosseum-renown';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumRenownService } from '../services/colosseum-renown.service';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * Renown on the arena's screen (doc 64 §17.4), over the real Renown service
 * and the real dialog layer: nothing at all with the switch off; with it on,
 * the start step's line and button, what a win earned on the result box, the
 * Champion screen and the live region, and the dialog opened, worked and
 * left by keyboard and by pad.
 */

const switchable = BALANCE.colosseum as { renownOpen: boolean };
const shipped = switchable.renownOpen;

const q = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
const text = (id: string) => q(id)?.textContent?.trim() ?? null;
const said = () => document.querySelector('.sr-only[aria-live=polite]')!.textContent;

async function mount(points: number | string, { open = true, upright = false } = {}) {
    switchable.renownOpen = open;
    let profile = {
        settings: { [COLOSSEUM_RENOWN_KEY]: typeof points === 'string' ? points : writeRenown({ points, flags: 'painted', fans: false }) },
    } as unknown as PmdProfile;
    const buttons = new Subject<{ type: 'down' | 'up'; action: string }>();
    const isPortraitTouch = signal(upright);
    const receipt = signal<unknown>(null);
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch, isPhoneSideways: signal(false), isTouchDevice: signal(upright) } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: () => undefined, unregisterAction: () => undefined, armConfirmGrace: () => undefined, buttonEvents: () => buttons.asObservable() },
            },
            {
                provide: SaveService,
                useValue: {
                    mutateProfile: async (fn: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: unknown }) => {
                        const out = fn(profile);
                        profile = { ...profile, ...out.patch };
                        return out.result;
                    },
                },
            },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: WardrobeOwnershipService, useValue: { grantMilestone: async () => [] } },
            {
                provide: ColosseumRunService,
                useValue: {
                    receipt, money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null, pouch: () => [],
                    gateOpen: () => true, dailyStatus: () => 'open', dailyToday: () => null, dailyLatest: () => null, dailyBest: () => null,
                },
            },
        ],
    });
    const renown = TestBed.inject(ColosseumRenownService);
    await renown.enter();
    const store = TestBed.inject(ColosseumHudStore);
    store.bind({} as ColosseumHudActions);
    store.setStage('ready');
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    const settle = async () => {
        for (let i = 0; i < 4; i++) {
            fixture.detectChanges();
            TestBed.tick();
            await fixture.whenStable();
        }
    };
    await settle();
    /** A bout ends as the run service and the scene end it: the save, then the screen. */
    const finish = async (outcome: BoutOutcome, bout: number) => {
        const last: ArmySettled = { bout, matchupId: 'spec', winner: outcome === 'win' ? 'red' : outcome === 'lose' ? 'blue' : null, outcome, prize: outcome === 'win' ? 50 : 0 };
        const starter = { species: 'Machop', from: 'starter' as const };
        if (bout === FINAL_BOUT) receipt.set({ run: settleArmyRun({ ...startArmyRun(starter), bout, purse: 1900 }, outcome, false), paid: true });
        const settled = renown.settle(profile, last);
        if (settled) {
            profile = { ...profile, settings: { ...profile.settings, ...settled.settings } };
            renown.settled(settled);
        }
        store.setSettled(last);
        store.setStage('settled');
        await settle();
    };
    const pad = async (action: string) => {
        buttons.next({ type: 'down', action });
        await settle();
        buttons.next({ type: 'up', action });
    };
    const press = async (key: string, keyCode = 0) => {
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));
        await settle();
    };
    return { settle, finish, pad, press, isPortraitTouch, dialogs: TestBed.inject(DialogService), record: () => readRenown(profile.settings) };
}

describe('ColosseumHudComponent: Renown (doc 64 §17.4)', () => {
    let restoreLayout = () => {};
    beforeEach(() => {
        restoreLayout = makeElementsVisible();
        // The CDK opens a dialog on its `cdkFocusInitial` only where that has a size.
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    });
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        TestBed.resetTestingModule();
        restoreLayout();
        vi.restoreAllMocks();
        switchable.renownOpen = shipped;
        document.body.innerHTML = '';
    });

    it('shows nothing with the switch off: not on the start step, a result or the Champion screen', async () => {
        const m = await mount(39, { open: false });
        expect(q('colosseum-start')).not.toBeNull();
        expect(q('colosseum-renown')).toBeNull();
        await m.finish('win', 2);
        expect(text('colosseum-result-prize')).toBe('+50 P to the purse.');
        expect(said()).toBe('Victory!');
        await m.finish('win', FINAL_BOUT);
        expect(q('colosseum-champion')).not.toBeNull();
        expect(document.body.textContent).not.toMatch(/renown/i);
    });

    it.each([
        [0, 'Renown 0. Flag colors at 10.'],
        [37, 'Renown 37. Arena Medal at 40.'],
        [40, "Renown 40. Your starter's fans at 100."],
        [249, "Renown 249. Champion's Laurel at 250."],
        [250, 'Renown 250.'],
        ['not json', "Your Renown can't be read."],
    ])('the start step says what %s points are and what comes next', async (points, line) => {
        await mount(points);
        expect(text('colosseum-renown-line')).toBe(line);
    });

    it('has a secondary Renown button, and Start keeps the footer and the focus', async () => {
        await mount(37);
        const button = q('colosseum-renown-open')!;
        expect(button.textContent!.trim()).toBe('Renown');
        expect(button.dataset['variant']).toBe('secondary');
        expect(button.getAttribute('aria-haspopup')).toBe('dialog');
        expect(q('colosseum-start')!.dataset['variant']).toBe('primary');
        expect(document.activeElement).toBe(q('colosseum-start'));
    });

    it('a win says what it earned, under the prize, and the live region reads it', async () => {
        const m = await mount(4);
        await m.finish('win', 2);
        expect(text('colosseum-result-renown')).toBe('+3 Renown');
        expect(q('colosseum-result-prize')!.nextElementSibling).toBe(q('colosseum-result-renown'));
        expect(q('colosseum-result-look')).toBeNull();
        expect(said()).toBe('Victory! +3 Renown.');
        expect(document.activeElement).toBe(q('colosseum-continue'));
    });

    it('a win that opens a look names it', async () => {
        const m = await mount(38);
        await m.finish('win', 1);
        expect(text('colosseum-result-renown')).toBe('+2 Renown');
        expect(text('colosseum-result-look')).toBe('New: Arena Medal');
        expect(said()).toBe('Victory! +2 Renown. New: Arena Medal.');
    });

    it.each(['lose', 'draw'] as const)('a %s says nothing of Renown, after a win that did', async outcome => {
        const m = await mount(38);
        await m.finish('win', 1);
        await m.finish(outcome, 2);
        expect(q('colosseum-result')).not.toBeNull();
        expect(q('colosseum-result-renown')).toBeNull();
        expect(said()).not.toContain('Renown');
    });

    it('a record that cannot be read earns nothing and says nothing on the result', async () => {
        const m = await mount('not json');
        await m.finish('win', 1);
        expect(q('colosseum-result-renown')).toBeNull();
    });

    it.each([false, true])('the Final says it on the Champion screen (an upright phone: %s)', async upright => {
        const m = await mount(240, { upright });
        await m.finish('win', FINAL_BOUT);
        expect(q('colosseum-result')).toBeNull();
        expect(text('colosseum-champion-renown')).toBe('+10 Renown');
        expect(text('colosseum-champion-look')).toBe("New: Champion's Laurel");
        expect(said()).toMatch(/^Champion! .* paid out\. \+10 Renown\. New: Champion's Laurel\.$/);
        expect(document.activeElement).toBe(q('colosseum-continue'));
    });

    for (const key of ['Enter', ' '] as const) {
        it(`by keyboard, ${key === ' ' ? 'Space' : key} opens the dialog, makes both choices, and Escape gives the button back`, async () => {
            const m = await mount(100);
            const button = q('colosseum-renown-open')!;
            button.focus();
            pressActivationKey(button, key);
            await m.settle();
            expect(q('renown-dialog')).not.toBeNull();
            // It opened over the HUD's claim, on the color in use.
            expect(document.activeElement).toBe(q('renown-flag-painted'));
            expect(m.dialogs.drivesInput(q('renown-flag-painted')!)).toBe(true);
            expect(m.dialogs.drivesInput(button)).toBe(false);

            await m.press('ArrowRight');
            expect(document.activeElement).toBe(q('renown-flag-gold'));
            pressActivationKey(q('renown-flag-gold')!, key);
            q('renown-fans')!.focus();
            pressActivationKey(q('renown-fans')!, key);
            await m.settle();
            expect(m.record()).toEqual({ points: 100, flags: 'gold', fans: true });

            await m.press('Escape', 27);
            expect(q('renown-dialog')).toBeNull();
            expect(document.activeElement).toBe(button);
            expect(m.dialogs.drivesInput(button)).toBe(true);
        });
    }

    it('by pad, A opens it and chooses, and B gives the button back', async () => {
        const m = await mount(10);
        const button = q('colosseum-renown-open')!;
        button.focus();
        await m.pad('pmdDialogConfirm');
        expect(document.activeElement).toBe(q('renown-flag-painted'));
        await m.pad('pmdDialogRight');
        expect(document.activeElement).toBe(q('renown-flag-gold'));
        await vi.waitFor(async () => {
            await m.pad('pmdDialogConfirm');
            expect(m.record()?.flags).toBe('gold');
        });
        await m.pad('pmdDialogCancel');
        expect(q('renown-dialog')).toBeNull();
        expect(document.activeElement).toBe(button);
    });

    it('gives focus to the button drawn anew when the phone is turned under the dialog', async () => {
        const m = await mount(10, { upright: true });
        const button = q('colosseum-renown-open')!;
        button.click();
        await m.settle();
        m.isPortraitTouch.set(false);
        await m.settle();
        expect(button.isConnected).toBe(false);
        await m.press('Escape', 27);
        expect(document.activeElement).toBe(q('colosseum-renown-open'));
    });
});
