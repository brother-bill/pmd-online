import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../core/services/dialog/dialog.service';
import { FishingService } from '../../../core/services/fishing/fishing.service';
import { TownRecordsService } from '../../../core/services/town-records/town-records.service';
import { AudioSettingsService } from '../../../core/services/audio-settings/audio-settings.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { ChatService } from '../../../core/services/chat/chat.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { PartySessionService } from '../../../core/services/party/party-session.service';
import { PortraitLoaderService } from '../../lib/dungeon/dungeon-player/portrait-loader.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { applyRosterQuery } from '../../lib/roster/roster-query';
import { emptyFishingRecord } from '../../lib/fishing/fishing-records';
import { scopePhaserKeyboardCapture } from '../../lib/input/scope-phaser-keyboard';
import { PondDialogComponent } from './pond-dialog/pond-dialog.component';
import { AudioSettingsDialogComponent } from './audio-settings-dialog/audio-settings-dialog.component';
import { TeamManagementDialogComponent } from './team-management-dialog/team-management-dialog.component';

/**
 * Checkbox keyboard operability (WCAG 2.1.1 Keyboard, 4.1.2 Name/Role/Value).
 *
 * PLAYTEST 2026-09-12: "enter/space bar don't check the checkbox". Every
 * checkbox that ships is a native `<input type="checkbox">` — the standard
 * key is SPACE and the browser already implements it. What broke it was the
 * canvas: Phaser captures SPACE for the walker and cancelled it window-wide
 * (see `shared/lib/input/scope-phaser-keyboard.ts`).
 *
 * So each control below is exercised through the SHIPPED chain, with the
 * Phaser keyboard layer standing behind it exactly as it does in the app:
 * SPACE goes in, and the assertion is on the bound state the game reads
 * back. A regression in the scoping, or a new dialog-level handler that eats
 * SPACE, fails here and not only in the unit spec for the guard.
 *
 * jsdom implements a checkbox's click → `checked` → `change` chain but not
 * the key → click step the browser's activation behaviour supplies, which is
 * what `pressSpace` models: cancelled keydown → nothing happens, exactly as
 * the player experienced it.
 */

const SPACE = 32;

/** Phaser's capture list once a scene has built its player. */
const PHASER_CAPTURES = [SPACE, 37, 38, 39, 40];

/** Phaser's `KeyboardManager.onKeyDown` tail, on window, in bubble phase. */
function installPhaserKeyboardLayer(): () => void {
    const manager = { preventDefault: true, captures: [...PHASER_CAPTURES] };
    const release = scopePhaserKeyboardCapture(manager, window);
    const listener = (event: Event): void => {
        const key = event as KeyboardEvent;
        if (key.defaultPrevented) return;
        if (manager.preventDefault && manager.captures.indexOf(key.keyCode) > -1) {
            key.preventDefault();
        }
    };
    window.addEventListener('keydown', listener, false);
    return () => {
        release();
        window.removeEventListener('keydown', listener, false);
    };
}

/**
 * A SPACE press on a focused control, as a browser performs it: dispatch the
 * keydown, and run the activation behaviour only if nobody cancelled it.
 * Returns false when the key was swallowed — the reported bug.
 */
function pressSpace(element: HTMLElement): boolean {
    element.focus();
    const event = new KeyboardEvent('keydown', {
        key: ' ',
        keyCode: SPACE,
        bubbles: true,
        cancelable: true,
    } as KeyboardEventInit);
    element.dispatchEvent(event);
    if (event.defaultPrevented) return false;
    element.click();
    return true;
}

function pressEnter(element: HTMLElement): void {
    element.focus();
    element.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
}

/** Arrow keycodes Phaser's walker captures, so the layer above sees them. */
const ARROW_KEYCODE: Record<string, number> = {
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
};

/** An arrow press on a focused control; returns the event so a spec can
 *  ask whether anyone cancelled it. */
function pressArrow(element: HTMLElement, key: keyof typeof ARROW_KEYCODE): KeyboardEvent {
    element.focus();
    const event = new KeyboardEvent('keydown', {
        key,
        keyCode: ARROW_KEYCODE[key],
        bubbles: true,
        cancelable: true,
    } as KeyboardEventInit);
    element.dispatchEvent(event);
    return event;
}

/** The name a screen reader computes for a native checkbox. */
function accessibleName(box: HTMLInputElement): string {
    const aria = box.getAttribute('aria-label');
    if (aria) return aria.trim();
    const wrapping = box.closest('label');
    if (wrapping) return (wrapping.textContent ?? '').trim();
    const forLabel = box.id
        ? document.querySelector<HTMLElement>(`label[for="${box.id}"]`)
        : null;
    return (forLabel?.textContent ?? '').trim();
}

/**
 * Can a keyboard reach this control at all (2.1.1)?
 *
 * A plain tab stop qualifies. So does `tabindex="-1"` INSIDE a widget that
 * owns a roving tabindex — the register's roster rows are an `@angular/aria`
 * grid, where -1 on the non-cursor controls is the entire point: it is what
 * turns ~300 tab stops into one, and the arrows reach the rest. The check
 * for that case is the grid's own invariant (exactly one stop), because
 * "some other element has tabindex 0" would pass on a broken grid too.
 */
function isKeyboardReachable(control: HTMLElement): boolean {
    if (control.tabIndex >= 0) return true;
    const grid = control.closest('[role="grid"]');
    return !!grid && grid.querySelectorAll('[tabindex="0"]').length === 1;
}

/**
 * Name, Role, Value for a NATIVE checkbox: the role and the checked state
 * are the element's own, so the contract is that nothing has overridden
 * them with a conflicting explicit role or a stale `aria-checked`.
 */
function expectCheckboxSemantics(box: HTMLInputElement): void {
    expect(box.tagName).toBe('INPUT');
    expect(box.type).toBe('checkbox');
    // A native checkbox already IS role=checkbox with an implicit
    // aria-checked mirroring `checked`; re-declaring either is how these
    // drift apart, so the contract is that neither is re-declared.
    expect(box.getAttribute('role')).toBeNull();
    expect(box.getAttribute('aria-checked')).toBeNull();
    expect(box.disabled ? true : isKeyboardReachable(box)).toBe(true);
    expect(accessibleName(box).length).toBeGreaterThan(0);
}

const transStub = { instant: (key: string) => key };

function tick(): void {
    TestBed.inject(ApplicationRef).tick();
}

/** Let the dialogs' constructor-time loads settle, then re-render. */
async function settle(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    tick();
}

function openIn<T>(component: new (...args: never[]) => T): T {
    const ref = TestBed.inject(DialogService).open(
        component as unknown as Parameters<DialogService['open']>[0],
    );
    tick();
    return ref.componentInstance as T;
}

function boxes(selector = 'input[type="checkbox"]'): HTMLInputElement[] {
    return Array.from(document.querySelectorAll<HTMLInputElement>(`cdk-dialog-container ${selector}`));
}

describe('checkbox keyboard operability', () => {
    let releasePhaser: () => void;

    beforeEach(() => {
        releasePhaser = installPhaserKeyboardLayer();
    });

    afterEach(() => {
        releasePhaser();
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    describe('Whiscash Pond — Patient Fishing, Simple Reel', () => {
        const patient = signal(false);
        const simpleReel = signal(false);
        let setPatient: ReturnType<typeof vi.fn>;
        let setSimpleReel: ReturnType<typeof vi.fn>;

        beforeEach(() => {
            patient.set(false);
            simpleReel.set(false);
            setPatient = vi.fn((on: boolean) => {
                patient.set(on);
                return Promise.resolve();
            });
            setSimpleReel = vi.fn((on: boolean) => {
                simpleReel.set(on);
                return Promise.resolve();
            });
            TestBed.configureTestingModule({
                providers: [
                    { provide: DialogRef, useValue: { close: () => undefined } },
                    { provide: TranslationService, useValue: transStub },
                    {
                        provide: FishingService,
                        useValue: {
                            patientFishing: patient.asReadonly(),
                            simpleReel: simpleReel.asReadonly(),
                            setPatientFishing: setPatient,
                            setSimpleReel: setSimpleReel,
                            loadSettings: () => Promise.resolve(),
                            contestSpeciesToday: () => null,
                            gateContext: () => Promise.resolve(null),
                            buyPrize: () => Promise.resolve('refused' as const),
                            reconcileFurniture: () => Promise.resolve(),
                            start: () => Promise.resolve(),
                        },
                    },
                    {
                        provide: TownRecordsService,
                        useValue: { getFishing: () => Promise.resolve(emptyFishingRecord()) },
                    },
                ],
            });
        });

        it('toggles Patient Fishing on SPACE', async () => {
            openIn(PondDialogComponent);
            await settle();
            const [box] = boxes();
            expect(pressSpace(box)).toBe(true);
            expect(setPatient).toHaveBeenCalledWith(true);
            expect(patient()).toBe(true);
        });

        it('toggles Simple Reel on SPACE', async () => {
            openIn(PondDialogComponent);
            await settle();
            const box = boxes()[1];
            expect(pressSpace(box)).toBe(true);
            expect(setSimpleReel).toHaveBeenCalledWith(true);
            expect(simpleReel()).toBe(true);
        });

        it('toggles back off on a second SPACE', async () => {
            openIn(PondDialogComponent);
            await settle();
            const [box] = boxes();
            pressSpace(box);
            tick();
            pressSpace(box);
            expect(setPatient).toHaveBeenLastCalledWith(false);
            expect(patient()).toBe(false);
        });

        it('also answers ENTER, the key the player reached for', async () => {
            openIn(PondDialogComponent);
            await settle();
            const [box] = boxes();
            pressEnter(box);
            expect(setPatient).toHaveBeenCalledWith(true);
        });

        /**
         * PLAYTEST 2026-09-14: "the arrow keys stop moving along the grid
         * list when it hits a checkbox". `DialogService.onKeydown` bailed on
         * `tagName === 'INPUT'`, which is right for a slider or a text field
         * and wrong for a checkbox — it has no native arrow behaviour, so the
         * declined key was handled by nobody and the roving walk simply died
         * wherever a checkbox sat in the order. Asserted here, on the
         * SHIPPED chain, and not only in the register that reported it:
         * every dialog with a checkbox had it.
         */
        it('keeps walking focus when an arrow lands on a checkbox', async () => {
            openIn(PondDialogComponent);
            await settle();
            const [box] = boxes();
            // Claiming the key IS the fix: the old tag-name bail declined it
            // and nobody else was going to handle it. (That the walk then
            // lands on the next control is asserted in dialog.service.spec.ts,
            // which patches the `offsetParent` visibility test jsdom pins to
            // null — here the shipped chain is the point, not the landing.)
            expect(pressArrow(box, 'ArrowDown').defaultPrevented).toBe(true);
            expect(pressArrow(box, 'ArrowUp').defaultPrevented).toBe(true);
            // …and the key did not toggle the box on its way past
            expect(setPatient).not.toHaveBeenCalled();
        });

        it('exposes checkbox role, checked state and a name', async () => {
            openIn(PondDialogComponent);
            await settle();
            const found = boxes();
            expect(found.length).toBe(2);
            for (const box of found) expectCheckboxSemantics(box);
            expect(found[0].checked).toBe(false);
            patient.set(true);
            tick();
            expect(found[0].checked).toBe(true);
        });
    });

    describe('Settings — Team Talk opt-in and Reduce motion', () => {
        const optIn = signal(false);
        const reduceMotion = signal(false);
        let setOptIn: ReturnType<typeof vi.fn>;
        let setReduceMotion: ReturnType<typeof vi.fn<(on: boolean) => void>>;

        beforeEach(() => {
            optIn.set(false);
            reduceMotion.set(false);
            setOptIn = vi.fn((on: boolean) => {
                optIn.set(on);
                return Promise.resolve();
            });
            setReduceMotion = vi.fn((on: boolean) => reduceMotion.set(on));
            const volume = signal(0.5);
            TestBed.configureTestingModule({
                providers: [
                    { provide: DialogRef, useValue: { close: () => undefined } },
                    { provide: TranslationService, useValue: transStub },
                    { provide: LibSoundFxService, useValue: { play: () => undefined } },
                    {
                        provide: AudioSettingsService,
                        useValue: {
                            master: volume.asReadonly(),
                            music: volume.asReadonly(),
                            sfx: volume.asReadonly(),
                            setMaster: () => undefined,
                            setMusic: () => undefined,
                            setSfx: () => undefined,
                        },
                    },
                    {
                        provide: UiSettingsService,
                        useValue: {
                            scale: signal(1).asReadonly(),
                            setScale: () => undefined,
                            reduceMotion: reduceMotion.asReadonly(),
                            setReduceMotion: (on: boolean) => setReduceMotion(on),
                        },
                    },
                    {
                        provide: ChatService,
                        useValue: {
                            chatEnabled: true,
                            teamTalkOn: optIn.asReadonly(),
                            setTeamTalkOn: setOptIn,
                        },
                    },
                ],
            });
        });

        it('toggles the opt-in on SPACE', async () => {
            openIn(AudioSettingsDialogComponent);
            await settle();
            const [box] = boxes('#team-talk-toggle');
            expect(pressSpace(box)).toBe(true);
            expect(setOptIn).toHaveBeenCalledWith(true);
            expect(optIn()).toBe(true);
        });

        it('toggles Reduce motion on SPACE', async () => {
            openIn(AudioSettingsDialogComponent);
            await settle();
            const [box] = boxes('#reduce-motion-toggle');
            expect(pressSpace(box)).toBe(true);
            expect(setReduceMotion).toHaveBeenCalledWith(true);
            expect(reduceMotion()).toBe(true);
        });

        it('exposes checkbox role, checked state and a name', async () => {
            openIn(AudioSettingsDialogComponent);
            await settle();
            const found = boxes();
            expect(found.length).toBe(2);
            for (const box of found) expectCheckboxSemantics(box);
            optIn.set(true);
            reduceMotion.set(true);
            tick();
            expect(found.every(box => box.checked)).toBe(true);
        });

        it('leaves the volume sliders their own arrow keys', async () => {
            // Same window-level capture, other end of it: the arrows are the
            // walker's too, and a focused range has to keep them.
            openIn(AudioSettingsDialogComponent);
            await settle();
            const slider = document.querySelector<HTMLInputElement>(
                'cdk-dialog-container input[type="range"]',
            )!;
            slider.focus();
            const event = new KeyboardEvent('keydown', {
                key: 'ArrowRight',
                keyCode: 39,
                bubbles: true,
                cancelable: true,
            } as KeyboardEventInit);
            slider.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(false);
        });
    });

    describe('Team register — shiny filter, per-member select', () => {
        const roster: PmdRosterEntry[] = [
            {
                id: 'mon-0001',
                species: 'Pikachu',
                dexNo: 25,
                level: 12,
                xp: 0,
                moves: [],
                heldItem: null,
                partySlot: 0,
                isBossRecruit: false,
                recruitedAt: '2026-01-01T00:00:00.000Z',
            },
            {
                id: 'mon-0002',
                species: 'Eevee',
                dexNo: 133,
                level: 9,
                xp: 0,
                moves: [],
                heldItem: null,
                partySlot: -1,
                isBossRecruit: false,
                recruitedAt: '2026-01-02T00:00:00.000Z',
            },
        ];

        beforeEach(() => {
            TestBed.configureTestingModule({
                providers: [
                    { provide: DialogRef, useValue: { close: () => undefined } },
                    { provide: TranslationService, useValue: transStub },
                    {
                        provide: SaveService,
                        useValue: {
                            getProfile: () =>
                                Promise.resolve({
                                    heroRosterId: 'mon-0001',
                                    partnerRosterId: null,
                                    rankPoints: 0,
                                }),
                            getRosterCount: () => Promise.resolve(roster.length),
                            queryRoster: (query: Parameters<typeof applyRosterQuery>[1]) =>
                                Promise.resolve(applyRosterQuery(roster, query)),
                            getBag: () => Promise.resolve([]),
                        },
                    },
                    { provide: SyncService, useValue: { markDirty: () => undefined } },
                    {
                        provide: RegistryService,
                        useValue: {
                            pendingPrizes: () => Promise.resolve([]),
                            failure: () => null,
                            syncStatus: () => ({ pending: 0, retryAt: 0 }),
                            refreshSyncStatus: () => Promise.resolve(),
                        },
                    },
                    { provide: PmdAuthService, useValue: { signedIn: () => false } },
                    {
                        provide: PartySessionService,
                        useValue: { isActive: () => false },
                    },
                    {
                        provide: PortraitLoaderService,
                        useValue: {
                            getTraitsForVariant: () => Promise.resolve({ variant: null }),
                        },
                    },
                ],
            });
        });

        it('selects a roster member with SPACE on its select box', async () => {
            const dialog = openIn(TeamManagementDialogComponent);
            await settle();
            // mon-0001 is the story anchor and its box is disabled; the
            // second row is the one a player can actually free.
            const box = boxes('.select-box:not([disabled])')[0];
            expect(box).toBeTruthy();
            expect(pressSpace(box)).toBe(true);
            tick();
            expect(
                (dialog as unknown as { selected: () => Set<string> }).selected().has('mon-0002'),
            ).toBe(true);
        });

        it('is not stolen by the dialog’s own page-turn key handler', async () => {
            // This dialog installs a CAPTURE-phase document keydown of its
            // own (PageUp/PageDown). Anything it consumed would never reach
            // the control, so SPACE has to come back out uncancelled.
            openIn(TeamManagementDialogComponent);
            await settle();
            const box = boxes('.select-box:not([disabled])')[0];
            box.focus();
            const event = new KeyboardEvent('keydown', {
                key: ' ',
                keyCode: SPACE,
                bubbles: true,
                cancelable: true,
            } as KeyboardEventInit);
            box.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(false);
        });

        it('exposes checkbox role, checked state and a name on every box', async () => {
            openIn(TeamManagementDialogComponent);
            await settle();
            const found = boxes();
            // The shiny filter + one select box per FREEABLE member. mon-0001
            // is the story anchor: its cell states the lock in words instead
            // of carrying a checkbox that can never be ticked — a natively
            // disabled control cannot take focus, and a hole in the grid's
            // first column is worse than no control at all.
            expect(found.length).toBe(2);
            expect(boxes('.select-box').length).toBe(roster.length - 1);
            for (const box of found) expectCheckboxSemantics(box);
        });
    });

    /**
     * The audit. Native is the only kind of checkbox this app has, and the
     * reason SPACE is expected to work at all — a hand-rolled `div` would
     * have to re-implement role, aria-checked, tabindex and the key handler,
     * and the playtest above is what that costs when one of them is missed.
     */
    describe('consumer audit', () => {
        const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
        const APP_DIR = join(nodeProcess?.cwd() ?? '', 'src/app');

        function sources(dir: string): string[] {
            const out: string[] = [];
            for (const entry of readdirSync(dir)) {
                const full = join(dir, entry);
                if (statSync(full).isDirectory()) out.push(...sources(full));
                else if (/\.(ts|html)$/.test(entry) && !entry.endsWith('.spec.ts')) out.push(full);
            }
            return out;
        }

        const files = sources(APP_DIR)
            .map(file => ({ file, source: readFileSync(file, 'utf8') }))
            .filter(({ source }) => /role="checkbox"|type="checkbox"/.test(source));

        it('finds the checkbox-bearing sources (audit is not scanning nothing)', () => {
            expect(files.length).toBeGreaterThanOrEqual(3);
        });

        for (const { file, source } of files) {
            const name = file.slice(APP_DIR.length + 1);

            it(`${name}: every checkbox is a native input`, () => {
                // A `role="checkbox"` on anything else is a hand-rolled
                // control: it needs its own keydown handler and aria-checked,
                // neither of which the rest of this spec covers.
                for (const [tag] of source.matchAll(/<(\w[\w-]*)\b[^>]*role="checkbox"/g)) {
                    expect(tag).toMatch(/^<input\b/);
                }
                for (const [tag] of source.matchAll(/<(\w[\w-]*)\b[^>]*type="checkbox"/g)) {
                    expect(tag).toMatch(/^<input\b/);
                }
            });
        }
    });
});
