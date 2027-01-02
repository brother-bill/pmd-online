import { FRIEND_AREA_SLUGS } from '../../lib/camp-housing/camps.config';
import { join } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../core/services/dialog/dialog.service';
import { AudioSettingsService } from '../../../core/services/audio-settings/audio-settings.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { ChatService } from '../../../features/multiplayer/services/chat.service';
import { FriendMessagesService } from '../../../features/multiplayer/services/friend-messages.service';
import { FakeFriendMessages } from '../../../../testing/fake-friend-messages';
import { GuildMessagesService } from '../../../features/multiplayer/services/guild-messages.service';
import { FakeGuildMessages } from '../../../../testing/fake-guild-messages';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { PartySessionService } from '../../../features/multiplayer/services/party-session.service';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { applyRosterQuery } from '../../lib/roster/roster-query';
import { scopePhaserKeyboardCapture } from '../../lib/input/scope-phaser-keyboard';
import { SettingsDialogComponent } from '../../../features/settings/ui/dialog/settings-dialog/settings-dialog.component';
import { SettingsTabMemory } from '../../../features/settings/services/settings-tab-memory';
import type { SettingsTab } from '../../../features/settings/lib/settings-tabs';
import { SaveSlotsService } from '../../../features/settings/services/save-slots.service';
import { saveFileStub, saveSlotsStub } from '../../../features/settings/services/save-slots.testing';
import { SaveFileService } from '../../../features/settings/services/save-file.service';
import { TeamManagementDialogComponent } from '../../../features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component';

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
 * owns a roving tabindex — an `@angular/aria` grid, where -1 on the
 * non-cursor controls is the entire point: it is what turned the register's
 * ~300 tab stops into one, and the arrows reach the rest. The check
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

const transStub = { instant: (key: string) => key, getCurrentLang: () => 'en' };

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

    describe('Settings — Team Talk opt-in, Reduce motion and Always daytime', () => {
        /** Settings opens on the tab last left this session; each test picks its rows' tab. */
        const settingsTab = (tab: SettingsTab): void => TestBed.inject(SettingsTabMemory).last.set(tab);
        const optIn = signal(false);
        const reduceMotion = signal(false);
        const alwaysDaytime = signal(false);
        const quickSlotsInstant = signal(false);
        // Background mute ships ON (owner 2026-12-10).
        const muteInBackground = signal(true);
        let setOptIn: ReturnType<typeof vi.fn>;
        let setReduceMotion: ReturnType<typeof vi.fn<(on: boolean) => void>>;
        let setAlwaysDaytime: ReturnType<typeof vi.fn<(on: boolean) => void>>;

        beforeEach(() => {
            optIn.set(false);
            reduceMotion.set(false);
            alwaysDaytime.set(false);
            quickSlotsInstant.set(false);
            muteInBackground.set(true);
            setOptIn = vi.fn((on: boolean) => {
                optIn.set(on);
                return Promise.resolve();
            });
            setReduceMotion = vi.fn((on: boolean) => reduceMotion.set(on));
            setAlwaysDaytime = vi.fn((on: boolean) => alwaysDaytime.set(on));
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
                            muteInBackground: muteInBackground.asReadonly(),
                            setMuteInBackground: (on: boolean) => muteInBackground.set(on),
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
                            alwaysDaytime: alwaysDaytime.asReadonly(),
                            setAlwaysDaytime: (on: boolean) => setAlwaysDaytime(on),
                            language: signal(undefined).asReadonly(),
                            setLanguage: () => undefined,
                            readLogAloud: signal('important').asReadonly(),
                            setReadLogAloud: () => undefined,
                            quickSlotsInstant: quickSlotsInstant.asReadonly(),
                            setQuickSlotsInstant: (on: boolean) => quickSlotsInstant.set(on),
                            chatUi: signal('show').asReadonly(),
                            hudHidden: () => false,
                            setChatUi: () => undefined,
                            // Every other setting the dialog reads, at the service's defaults.
                            resetScale: () => undefined,
                            chatLayout: signal(undefined).asReadonly(),
                            resetChatLayout: () => undefined,
                            hudPiece: () => undefined,
                            resetHudPiece: () => undefined,
                            panelsChosen: signal(false).asReadonly(),
                            resetPanels: () => undefined,
                            onScreenControls: signal('auto').asReadonly(),
                            setOnScreenControls: () => undefined,
                            touchFaceLayout: signal('nintendo').asReadonly(),
                            setTouchFaceLayout: () => undefined,
                            touchPad: signal('stick').asReadonly(),
                            setTouchPad: () => undefined,
                            touchButtonSize: signal(100).asReadonly(),
                            setTouchButtonSize: () => undefined,
                            touchSidesSwapped: signal(false).asReadonly(),
                            setTouchSidesSwapped: () => undefined,
                            warnFriendlyFire: signal(true).asReadonly(),
                            setWarnFriendlyFire: () => undefined,
                            mouseWalk: signal(true).asReadonly(),
                            mouseAttack: signal(true).asReadonly(),
                            setMouseWalk: () => undefined,
                        },
                    },
                    {
                        provide: ChatService,
                        useValue: {
                            chatEnabled: signal(true).asReadonly(),
                            teamTalkOn: optIn.asReadonly(),
                            setTeamTalkOn: setOptIn,
                        },
                    },
                    { provide: FriendMessagesService, useValue: new FakeFriendMessages() },
                    { provide: GuildMessagesService, useValue: new FakeGuildMessages() },
                    { provide: SaveSlotsService, useValue: saveSlotsStub() },
                    { provide: SaveFileService, useValue: saveFileStub() },
                ],
            });
        });

        it('toggles the opt-in on SPACE', async () => {
            settingsTab('interface');
            openIn(SettingsDialogComponent);
            await settle();
            const [box] = boxes('#team-talk-toggle');
            expect(pressSpace(box)).toBe(true);
            expect(setOptIn).toHaveBeenCalledWith(true);
            expect(optIn()).toBe(true);
        });

        it('toggles Reduce motion on SPACE', async () => {
            settingsTab('interface');
            openIn(SettingsDialogComponent);
            await settle();
            const [box] = boxes('#reduce-motion-toggle');
            expect(pressSpace(box)).toBe(true);
            expect(setReduceMotion).toHaveBeenCalledWith(true);
            expect(reduceMotion()).toBe(true);
        });

        it('toggles Always daytime on SPACE through Phaser capture', async () => {
            settingsTab('interface');
            openIn(SettingsDialogComponent);
            await settle();
            const [box] = boxes('#always-daytime-toggle');
            expect(pressSpace(box)).toBe(true);
            expect(setAlwaysDaytime).toHaveBeenCalledExactlyOnceWith(true);
            expect(alwaysDaytime()).toBe(true);
        });

        it('toggles Quick slots use instantly on SPACE', async () => {
            settingsTab('controls');
            openIn(SettingsDialogComponent);
            await settle();
            const [box] = boxes('#quick-slots-instant-toggle');
            expect(pressSpace(box)).toBe(true);
            expect(quickSlotsInstant()).toBe(true);
        });

        it('exposes checkbox role, checked state and a name', async () => {
            // Interface holds three, Controls the fourth (Settings' tabs).
            settingsTab('interface');
            openIn(SettingsDialogComponent);
            await settle();
            const found = boxes();
            expect(found.map(box => box.id)).toEqual([
                'reduce-motion-toggle',
                'always-daytime-toggle',
                'team-talk-toggle',
            ]);
            expect(found.every(box => !box.checked)).toBe(true);
            for (const box of found) expectCheckboxSemantics(box);
            optIn.set(true);
            reduceMotion.set(true);
            alwaysDaytime.set(true);
            tick();
            expect(found.every(box => box.checked)).toBe(true);

            document.querySelector<HTMLButtonElement>('cdk-dialog-container [role="tab"][id$="-tab-controls"]')!.click();
            await settle();
            const [mouseWalk, mouseAttack, quick] = boxes();
            expect(mouseWalk.id).toBe('mouse-walk-toggle');
            expect(mouseWalk.checked).toBe(true);
            expectCheckboxSemantics(mouseWalk);
            expect(mouseAttack.id).toBe('mouse-attack-toggle');
            expect(mouseAttack.checked).toBe(true);
            expectCheckboxSemantics(mouseAttack);
            expect(quick.id).toBe('quick-slots-instant-toggle');
            expect(quick.checked).toBe(false);
            expectCheckboxSemantics(quick);
            quickSlotsInstant.set(true);
            tick();
            expect(quick.checked).toBe(true);
        });

        it('toggles Mute when the tab is in the background on SPACE, off from its default on', async () => {
            settingsTab('audio');
            openIn(SettingsDialogComponent);
            await settle();
            const [box] = boxes('#mute-in-background-toggle');
            expectCheckboxSemantics(box);
            expect(box.checked).toBe(true);
            expect(pressSpace(box)).toBe(true);
            expect(muteInBackground()).toBe(false);
            expect(box.checked).toBe(false);
        });

        it('leaves the volume sliders their own arrow keys', async () => {
            // Same window-level capture, other end of it: the arrows are the
            // walker's too, and a focused range has to keep them.
            settingsTab('audio');
            openIn(SettingsDialogComponent);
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

    /**
     * The register's only checkboxes since its roster became a box of icons
     * (doc 29 §6f, 2026-10-12): the shiny and duplicates filters. Set free marks cells in a
     * select mode (toggle buttons with aria-pressed) rather than ticking a
     * checkbox per row, so the per-member boxes this block used to drive are
     * gone — the selection itself is fenced in the dialog's own spec.
     */
    describe('Team register — shiny and duplicates filters', () => {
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
                    { provide: TranslateService, useValue: transStub },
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
                            // Every camp owned: these specs are about the box, not doc 65.
                            campHousing: () => Promise.resolve({ owned: new Set(FRIEND_AREA_SLUGS), anchors: new Set<string>() }),
                            queryRoster: (query: Parameters<typeof applyRosterQuery>[1]) =>
                                Promise.resolve(applyRosterQuery(roster, query)),
                            // The duplicates filter counts the whole roster.
                            getRoster: () => Promise.resolve(roster),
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
                    { provide: PmdAuthService, useValue: { isSignedIn: () => false } },
                    {
                        provide: PartySessionService,
                        useValue: { isActive: () => false },
                    },
                    {
                        provide: PortraitLoaderService,
                        useValue: {
                            getManifest: async () => null,
                        },
                    },
                ],
            });
        });

        /** Open the filter disclosure, so its controls are on screen. */
        async function openFilters(): Promise<HTMLInputElement> {
            document
                .querySelector<HTMLElement>('cdk-dialog-container .filter-toggle')!
                .click();
            await settle();
            return boxes('.filter.check input')[0];
        }

        it('toggles the shiny filter with SPACE', async () => {
            const dialog = openIn(TeamManagementDialogComponent);
            await settle();
            const box = await openFilters();
            expect(box).toBeTruthy();
            // The box grid is a page owner (PgUp/PgDn, the triggers), and
            // anything a page handler consumed would never reach the control:
            // `pressSpace` is false when the keydown came back cancelled.
            expect(pressSpace(box)).toBe(true);
            await settle();
            expect(
                (dialog as unknown as { store: { filters: () => { shiny: boolean | null } } })
                    .store.filters().shiny,
            ).toBe(true);
        });

        it('toggles the duplicates filter on and off with SPACE', async () => {
            const dialog = openIn(TeamManagementDialogComponent) as unknown as {
                store: { filters: () => { duplicates: boolean } };
            };
            await settle();
            await openFilters();
            const [box] = boxes('[data-testid="filter-duplicates"]');
            expect(pressSpace(box)).toBe(true);
            await settle();
            expect(dialog.store.filters().duplicates).toBe(true);
            expect(box.checked).toBe(true);
            expect(pressSpace(box)).toBe(true);
            await settle();
            expect(dialog.store.filters().duplicates).toBe(false);
            expect(box.checked).toBe(false);
        });

        it('exposes checkbox role, checked state and a name on both boxes', async () => {
            openIn(TeamManagementDialogComponent);
            await settle();
            await openFilters();
            const found = boxes();
            expect(found.length).toBe(2);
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

        function sources(dir: string): readonly string[] {
            return appSourceFiles(dir, { extensions: ['.ts', '.html'] });
        }

        const files = sources(APP_DIR)
            .map(file => ({ file, source: appSourceText(file) }))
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
