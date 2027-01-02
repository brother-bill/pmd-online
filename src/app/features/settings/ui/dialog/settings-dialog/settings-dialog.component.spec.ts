import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { AUTH_CONFIG, authInterceptor, provideSessionEndpoints } from '@singularity/ngx-auth';
import { PMD_AUTH_CONFIG, pmdSessionEndpoints, startPmdAuth } from '../../../../../core/services/auth/pmd-auth.providers';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { readFileSync } from 'node:fs';
import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioSettingsService } from '../../../../../core/services/audio-settings/audio-settings.service';
import type { AuthIdentity } from '@singularity/auth-contract';
import { BrobotTransferService } from '../../../../../core/services/transfer/brobot-transfer.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { PlayerAliasService } from '../../../../../core/services/alias/player-alias.service';
import { BuildVersionService } from '../../../../../core/services/build-version/build-version.service';
import { ChatService } from '../../../../multiplayer/services/chat.service';
import { FriendMessagesService } from '../../../../multiplayer/services/friend-messages.service';
import { FakeFriendMessages } from '../../../../../../testing/fake-friend-messages';
import { GuildMessagesService } from '../../../../multiplayer/services/guild-messages.service';
import { FakeGuildMessages } from '../../../../../../testing/fake-guild-messages';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { FullscreenService } from '../../../../../core/services/fullscreen/fullscreen.service';
import { TouchDeviceService } from '../../../../../core/services/touch-device/touch-device.service';
import { DEV_TOOLS_WITHOUT_FLAG, DebugToolsService } from '../../../../dev-tools/services/debug-tools.service';
import { scopePhaserKeyboardCapture } from '../../../../../shared/lib/input/scope-phaser-keyboard';
import { ControlsDialogComponent } from '../controls-dialog/controls-dialog.component';
import { CreditsDialogComponent } from '../../../../../shared/components/dialog/credits-dialog/credits-dialog.component';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { PAGE_RELOAD } from '../../../../../shared/lib/page/page-reload';
import { SettingsDialogComponent } from './settings-dialog.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { PlayDataSharingService } from '../../../../../core/services/play-numbers/play-data-sharing.service';
import { MinecraftLinkRowComponent } from './minecraft-link-row.component';
import { SaveSlotsService } from '../../../services/save-slots.service';
import { saveFileStub, saveSlotsStub } from '../../../services/save-slots.testing';
import { SaveFileService } from '../../../services/save-file.service';
import { provideCommunityLinksStub } from '../../../services/community-links/community-links.testing';
import { enText } from '../../../../../../testing/en-pack';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { SettingsTabMemory } from '../../../services/settings-tab-memory';
import { SETTINGS_TABS, settingsLayoutFor, type SettingsTab } from '../../../lib/settings-tabs';

const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as {
    accountMethods: Record<string, string>;
    story: {
        settings: {
            interface: Record<string, string>;
            language: Record<string, string>;
            dev: Record<string, string>;
            controls: {
                onScreen: Record<string, string> & { label: string; hint: string; auto: string; always: string };
                faceLayout: Record<string, string> & { label: string; hint: string; nintendo: string; xbox: string };
                touchPad: Record<string, string> & { label: string; hint: string; stick: string; dpad: string };
            };
        };
    };
};
const strings = en.story.settings.interface;
const languageStrings = en.story.settings.language;
const devStrings = en.story.settings.dev;
const onScreenStrings = en.story.settings.controls.onScreen;
const faceLayoutStrings = en.story.settings.controls.faceLayout;
const touchPadStrings = en.story.settings.controls.touchPad;


@Component({ selector: 'app-minecraft-link-row', standalone: true, template: '' })
class MinecraftLinkRowStubComponent {}

/** The Audio and Controls rows read as the English that ships (a dropped key fails here). */
const SHIPPED_ENGLISH = /^story\.settings\.(playData\.|audio\.(title|master|music|sfx|background(Label|Hint|On|Off))|controls\.(title|referenceAria|ref\.|touch(Size|Swap)\.|quickSlotsInstant\.|warnFriendlyFire\.|mouse(Walk|Attack)\.))|^story\.controls\.(pad|key)\./;

/** The pack the stubbed TranslationService reports as running. */
let activeLanguage = 'en';

/** The dialog's collaborators, stubbed; `registerAction` and `events` are the pad. */
function configureSettings(
    registerAction: ReturnType<typeof vi.fn>,
    events: Subject<{ type: string; action: string }>,
): void {
    TestBed.configureTestingModule({
        providers: [
            { provide: TranslationService, useValue: { instant: (key: string, params?: { provider?: string }) => {
                if (key === 'story.settings.controls.ref.wait.bound') {
                    return enText(key).replace('{{route}}', (params as { route?: string }).route ?? '');
                }
                if (SHIPPED_ENGLISH.test(key)) return enText(key);
                if (key.startsWith('accountMethods.discord.')) return enText(key);
                if (key.startsWith('accountMethods.')) return en.accountMethods[key.split('.').at(-1)!]?.replace('{{provider}}', params?.provider ?? '');
                if (key.startsWith('story.settings.language.')) return languageStrings[key.split('.').at(-1)!];
                if (key.startsWith('story.settings.dev.')) return devStrings[key.split('.').at(-1)!];
                if (key.startsWith('story.settings.controls.onScreen.')) return onScreenStrings[key.split('.').at(-1)!];
                if (key.startsWith('story.settings.controls.faceLayout.')) return faceLayoutStrings[key.split('.').at(-1)!];
                if (key.startsWith('story.settings.controls.touchPad.')) return touchPadStrings[key.split('.').at(-1)!];
                return key.startsWith('story.settings.interface.') ? strings[key.split('.').at(-1)!] : key;
            }, getCurrentLang: () => activeLanguage } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: BrobotTransferService, useValue: { startTwitchLink: vi.fn() } },
            { provide: LibGamepadService, useValue: {
                registerAction, unregisterAction: vi.fn(), buttonEvents: () => events,
                // The Controls tab prints pad glyphs; lib-game-glyph reads the pad family.
                deviceFamily: signal('xbox'),
            } },
            { provide: AudioSettingsService, useValue: {
                master: signal(0.5), music: signal(0.5), sfx: signal(0.5),
                muteInBackground: signal(true), setMuteInBackground: vi.fn(),
            } },
            { provide: ChatService, useValue: { chatEnabled: signal(false) } },
            { provide: FriendMessagesService, useValue: new FakeFriendMessages() },
            { provide: GuildMessagesService, useValue: new FakeGuildMessages() },
            { provide: PmdAuthService, useValue: { isSignedIn: signal(false), user: signal(null), resolving: signal(false), loadAuthProviders: vi.fn(async () => undefined) } },
            { provide: BuildVersionService, useValue: { label: () => 'test', shortRevision: () => null, runningMain: () => null } },
            // The account section's player card fetches the pseudonym (its own spec covers it).
            { provide: PlayerAliasService, useValue: { alias: signal(null), load: vi.fn(async () => null), reset: vi.fn() } },
            // The save slots section reads the save and the run (its own spec covers it).
            { provide: SaveSlotsService, useValue: saveSlotsStub() },
            { provide: SaveFileService, useValue: saveFileStub() },
        ],
    });
    // The Minecraft row talks to api-time on its own (`minecraft-link-row.component.spec.ts`);
    // here its requests would reach the HttpTestingController the account tests answer call by call.
    TestBed.overrideComponent(SettingsDialogComponent, {
        remove: { imports: [MinecraftLinkRowComponent] },
        add: { imports: [MinecraftLinkRowStubComponent] },
    });
    // jsdom has no layout. Keep the real dialog's visibility-filtered focus walk.
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
        return this.parentElement;
    });
}


/** A control's label text as a screen reader names it: aria-hidden parts left out. */
function nameFromLabel(input: HTMLInputElement): string | undefined {
    const label = input.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
    label?.querySelectorAll('[aria-hidden="true"]').forEach(node => node.remove());
    return label?.textContent?.replace(/\s+/g, ' ').trim();
}

/**
 * Settings opens on the tab the player last left it on this session
 * (`SettingsTabMemory`), so a spec starts on its rows' tab the same way.
 * Call it after any `overrideProvider`: it injects.
 */
function onTab(tab: SettingsTab): void {
    TestBed.inject(SettingsTabMemory).last.set(tab);
}

/** The strip's tab for `tab`, in the open Settings. */
function tabButton(tab: SettingsTab): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>(`app-settings-dialog [role="tab"][id$="-tab-${tab}"]`)!;
}

/** Click a tab in the open Settings, as a pointer would, and let it render. */
async function showTab(tab: SettingsTab): Promise<void> {
    tabButton(tab).click();
    await TestBed.inject(ApplicationRef).whenStable();
}

describe('Settings Always daytime', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    let box: HTMLInputElement;

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab('interface');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        box = document.querySelector<HTMLInputElement>('#always-daytime-toggle')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('exposes the native name, hint and live checked state beside reduced motion', () => {
        expect(box.type).toBe('checkbox');
        // The row (an ngx-ui choice label) also holds the On/Off state,
        // aria-hidden, so it is left out of the name as a reader leaves it.
        expect(nameFromLabel(box)).toBe('Always daytime');
        expect(box.labels?.[0].classList).toContain('lib-game-choice');
        expect(box.classList).toContain('lib-game-checkbox');
        expect(box.getAttribute('role')).toBeNull();
        expect(box.getAttribute('aria-checked')).toBeNull();
        expect(box.tabIndex).toBe(0);
        expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe(strings['daytimeHint']);
        expect(box.closest('label')?.previousElementSibling?.id).toBe('reduce-motion-hint');
        expect(box.checked).toBe(false);
        settings.setAlwaysDaytime(true);
        TestBed.tick();
        expect(box.checked).toBe(true);
        expect(box.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('On');
    });

    it('activates with Enter and leaves Space uncancelled through Phaser keyboard capture', () => {
        box.focus();
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        expect(settings.alwaysDaytime()).toBe(true);
        const manager = { preventDefault: true, captures: [32] };
        const release = scopePhaserKeyboardCapture(manager, window);
        const phaserKeydown = (event: KeyboardEvent): void => {
            if (manager.preventDefault && manager.captures.includes(event.keyCode)) event.preventDefault();
        };
        window.addEventListener('keydown', phaserKeydown);
        try {
            const space = new KeyboardEvent('keydown', { key: ' ', keyCode: 32, bubbles: true, cancelable: true });
            box.dispatchEvent(space);
            expect(space.defaultPrevented).toBe(false);
            // jsdom lacks key -> click activation; supply only the browser's uncancelled default.
            if (!space.defaultPrevented) box.click();
            expect(settings.alwaysDaytime()).toBe(false);
        } finally {
            window.removeEventListener('keydown', phaserKeydown);
            release();
        }
    });

    it('uses the existing d-pad walk, A activation and shared focus ring', () => {
        const pad = (button: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(button));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        document.querySelector<HTMLInputElement>('#reduce-motion-toggle')!.focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(box);
        pad(LibGamepadButton.A);
        expect(settings.alwaysDaytime()).toBe(true);
        pad(LibGamepadButton.DPAD_UP);
        expect(document.activeElement?.id).toBe('reduce-motion-toggle');
        // The global :focus rule covers keyboard AND programmatic gamepad focus.
        // jsdom cannot paint it; verify the shipped selector and inset ring contract.
        box.focus();
        expect(box.matches('.pmd-dialog-pane :focus:not(cdk-dialog-container, .cdk-visually-hidden)')).toBe(true);
        // The ring is ngx-ui's game-focus-ring(), included for dialog panes
        // and coloured gold by PMD's token (dialog-focus-indicator.spec.ts
        // holds the rest of its contract).
        const css = readFileSync('src/styles.scss', 'utf8');
        expect(css).toMatch(/@include theme\.game-focus-ring\(\$within: \('\.pmd-dialog-pane'/);
        expect(readFileSync('src/generated-colors.scss', 'utf8')).toMatch(/'--lib-game-ring-color': #ffd76a,/);
    });
});

/**
 * Settings' screen options: Controls → On-screen controls, and Interface →
 * Full screen. The browser halves (the Fullscreen API, the deck unmounting
 * and coming back) are `e2e/tests/screen-options.spec.ts`; here the dialog's
 * side, over stubbed services: which rows a device gets, and what a refused
 * full-screen request tells the player.
 */
describe('Settings Quick slots use instantly', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    let box: HTMLInputElement;

    beforeEach(async () => {
        events = new Subject();
        configureSettings(vi.fn(), events);
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab('controls');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        box = document.querySelector<HTMLInputElement>('#quick-slots-instant-toggle')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        localStorage.removeItem('pmd:ui-settings');
        vi.restoreAllMocks();
    });

    it('is a native checkbox on the Controls tab, off by default, named and described in shipped English', () => {
        expect(box).not.toBeNull();
        expect(box.type).toBe('checkbox');
        expect(box.classList).toContain('lib-game-checkbox');
        expect(box.labels?.[0].classList).toContain('lib-game-choice');
        expect(nameFromLabel(box)).toBe(enText('story.settings.controls.quickSlotsInstant.label'));
        expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe(enText('story.settings.controls.quickSlotsInstant.hint'));
        // On the Controls tab, after its heading
        const headings = [...document.querySelectorAll('h2.controls-title')];
        const controls = headings.find(h => h.textContent?.trim() === enText('story.settings.controls.title'))!;
        expect(controls.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(box.checked).toBe(false);
    });

    it('a press turns it on and off, and the store follows', () => {
        box.click();
        expect(settings.quickSlotsInstant()).toBe(true);
        TestBed.tick();
        expect(box.checked).toBe(true);
        expect(box.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('On');
        box.click();
        expect(settings.quickSlotsInstant()).toBe(false);
    });
});

/**
 * Settings → Controls, "Warn before moves that hit my team" (owner request
 * 2026-12-09): on by default; off, a move that catches a teammate never asks
 * (`FriendlyFireGuardService`, pinned in its own spec).
 */
describe('Settings Warn before moves that hit my team', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    let box: HTMLInputElement;

    beforeEach(async () => {
        events = new Subject();
        configureSettings(vi.fn(), events);
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab('controls');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        box = document.querySelector<HTMLInputElement>('#warn-friendly-fire-toggle')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        localStorage.removeItem('pmd:ui-settings');
        vi.restoreAllMocks();
    });

    it('is a native checkbox on the Controls tab, ON by default, named and described in shipped English', () => {
        expect(box).not.toBeNull();
        expect(box.type).toBe('checkbox');
        expect(box.classList).toContain('lib-game-checkbox');
        expect(box.labels?.[0].classList).toContain('lib-game-choice');
        expect(nameFromLabel(box)).toBe(enText('story.settings.controls.warnFriendlyFire.label'));
        expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe(enText('story.settings.controls.warnFriendlyFire.hint'));
        expect(box.checked).toBe(true);
    });

    it('a press turns it off and on, and the store follows', () => {
        box.click();
        expect(settings.warnFriendlyFire()).toBe(false);
        TestBed.tick();
        expect(box.checked).toBe(false);
        expect(box.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('Off');
        box.click();
        expect(settings.warnFriendlyFire()).toBe(true);
    });
});

/**
 * Settings → Controls, "Walk by clicking the ground" (player request, owner
 * 2026-12-29): on by default, offered on every device. What off refuses is
 * each scene's own spec (`dungeon-pointer-walk`, `district-click-walk`).
 */
describe('Settings Walk by clicking the ground', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    let box: HTMLInputElement;

    beforeEach(async () => {
        events = new Subject();
        configureSettings(vi.fn(), events);
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab('controls');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        box = document.querySelector<HTMLInputElement>('#mouse-walk-toggle')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        localStorage.removeItem('pmd:ui-settings');
        vi.restoreAllMocks();
    });

    it('is a native checkbox on the Controls tab, ON by default, named and described in shipped English', () => {
        expect(box).not.toBeNull();
        expect(box.type).toBe('checkbox');
        expect(box.classList).toContain('lib-game-checkbox');
        expect(box.labels?.[0].classList).toContain('lib-game-choice');
        expect(nameFromLabel(box)).toBe(enText('story.settings.controls.mouseWalk.label'));
        expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe(enText('story.settings.controls.mouseWalk.hint'));
        expect(box.checked).toBe(true);
    });

    it('a press turns it off and on, and the store follows', () => {
        box.click();
        expect(settings.mouseWalk()).toBe(false);
        TestBed.tick();
        expect(box.checked).toBe(false);
        expect(box.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('Off');
        box.click();
        expect(settings.mouseWalk()).toBe(true);
    });

    it('has the mouse attack under it: on by default, named, and the store follows (owner 2026-12-30)', () => {
        const attack = document.querySelector<HTMLInputElement>('#mouse-attack-toggle')!;
        expect(nameFromLabel(attack)).toBe(enText('story.settings.controls.mouseAttack.label'));
        expect(document.getElementById(attack.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe(enText('story.settings.controls.mouseAttack.hint'));
        expect(attack.checked).toBe(true);
        attack.click();
        expect(settings.mouseAttack()).toBe(false);
        expect(settings.mouseWalk()).toBe(true);
        attack.click();
        expect(settings.mouseAttack()).toBe(true);
    });
});

/**
 * Settings → Chat, Show / Hide (owner 2026-12-06: "Some users just don't
 * want it at all"). Offered to every player, chat unlocked or not, because
 * Hide also takes the dungeon's battle log, which every floor shows.
 */
describe('Settings Chat Show / Hide', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    const choices = () => [...document.querySelectorAll<HTMLInputElement>('input[name="pmd-chat-ui"]')];

    async function open(chatEnabled: boolean): Promise<void> {
        events = new Subject();
        configureSettings(vi.fn(), events);
        TestBed.overrideProvider(ChatService, { useValue: {
            chatEnabled: signal(chatEnabled), teamTalkOn: signal(true), setTeamTalkOn: vi.fn(async () => undefined),
        } });
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab('interface');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
    }

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is on the Interface tab, under the Chat heading before chat unlocks: a labelled, described native radio group, Show by default', async () => {
        await open(false);
        expect(choices().map(radio => radio.value)).toEqual(['show', 'hide']);
        expect(choices().find(radio => radio.checked)?.value).toBe('show');
        expect(choices().every(radio => radio.classList.contains('lib-game-radio'))).toBe(true);
        const group = choices()[0].closest<HTMLElement>('[role="radiogroup"]')!;
        expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent?.trim())
            .toBe('story.chat.ui.label');
        expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe('story.chat.ui.hint');
        const heading = [...document.querySelectorAll('h2.controls-title')]
            .find(h => h.textContent?.trim() === 'story.chat.settingsTitle')!;
        expect(heading).toBeDefined();
        expect(heading.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        // No chat yet, so no Team Talk switch.
        expect(document.querySelector('#team-talk-toggle')).toBeNull();
    });

    it('a pick of Hide persists at once, and takes the Team Talk switch with it', async () => {
        await open(true);
        expect(document.querySelector('#team-talk-toggle')).not.toBeNull();
        // What is kept, and what a tap on a line does: the chat's own help said it until 2026-12-26.
        expect(document.querySelector('.chat-session-notice')?.textContent).toBe('story.chat.sessionNotice');
        choices()[1].click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.chatUi()).toBe('hide');
        expect(JSON.parse(localStorage.getItem('pmd:ui-settings')!)).toMatchObject({ chatUi: 'hide' });
        expect(document.querySelector('#team-talk-toggle')).toBeNull();

        choices()[0].click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.chatUi()).toBe('show');
        expect(document.querySelector('#team-talk-toggle')).not.toBeNull();
    });
});

/**
 * Settings → Chat, "Friends can message me" (doc 84 §4.2, §4.4): the opt-in,
 * its warning and Clear. The three words a player acts on are read in the
 * English that ships.
 */
describe('Settings Friends chat', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;
    let messages: FakeFriendMessages;
    const toggle = () => document.querySelector<HTMLInputElement>('#friend-messages-toggle');
    const clear = () => document.querySelector<HTMLButtonElement>('.friend-messages-clear')!;
    const said = () => [...document.querySelectorAll('app-settings-dialog [role="status"]')].map(node => node.textContent?.trim());
    const stable = () => TestBed.inject(ApplicationRef).whenStable();

    async function open(signedIn: boolean): Promise<void> {
        events = new Subject();
        configureSettings(vi.fn(), events);
        TestBed.overrideProvider(PmdAuthService, { useValue: {
            isSignedIn: signal(signedIn), user: signal(signedIn ? { id: 7, email: 'me@example.test' } : null),
            resolving: signal(false), accountVersion: 1, loadAuthProviders: vi.fn(async () => undefined),
        } });
        dialogs = TestBed.inject(DialogService);
        messages = TestBed.inject(FriendMessagesService) as unknown as FakeFriendMessages;
        onTab('interface');
        dialogs.open(SettingsDialogComponent);
        await stable();
    }

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is not offered to a guest', async () => {
        await open(false);
        expect(toggle()).toBeNull();
        expect(document.querySelector('.friend-messages-clear, #guild-chat-toggle')).toBeNull();
    });

    it('is a named checkbox, off by default, described by what it does and the warning', async () => {
        await open(true);
        expect(nameFromLabel(toggle()!)).toBe('story.chat.friends.label');
        expect(toggle()!.checked).toBe(false);
        const described = toggle()!.getAttribute('aria-describedby')!.split(' ')
            .map(id => document.getElementById(id)?.textContent?.trim());
        expect(described).toEqual(['story.chat.friends.hint', 'story.chat.friends.historyNotice']);
        expect(enText('story.chat.friends.label')).toBe('Friends can message me');
        expect(enText('story.chat.friends.historyNotice')).toBe(
            "Messages are saved on this device only. You won't see them on another device, or after clearing your browser's data.",
        );
    });

    it('has the Guild channel under it: off by default, said by its own hint, and never for a guest', async () => {
        await open(true);
        const guild = () => document.querySelector<HTMLInputElement>('#guild-chat-toggle');
        const service = TestBed.inject(GuildMessagesService) as unknown as FakeGuildMessages;
        expect(nameFromLabel(guild()!)).toBe('story.chat.guild.label');
        expect(document.getElementById(guild()!.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe('story.chat.guild.hint');
        expect(guild()!.checked).toBe(false);
        guild()!.click();
        await stable();
        expect([service.enabled(), messages.enabled()], 'apart from Friends chat').toEqual([true, false]);
        expect(guild()!.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('story.chat.on');
    });

    it('turns the service on and off, and the row follows it', async () => {
        await open(true);
        toggle()!.click();
        await stable();
        expect(messages.enabled()).toBe(true);
        expect(toggle()!.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('story.chat.on');
        toggle()!.click();
        await stable();
        expect(messages.enabled()).toBe(false);
    });

    it('clears the history only once confirmed, and says so', async () => {
        await open(true);
        messages.keep(42, { at: 1, t: 'hi' });
        const confirm = vi.spyOn(dialogs, 'confirm').mockResolvedValue(false);
        clear().click();
        await stable();
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.chat.friends.clearTitle', body: 'story.chat.friends.clearBody', defaultTo: 'cancel',
        }));
        expect(messages.conversation(42)).toHaveLength(1);
        expect(said()).not.toContain('story.chat.friends.cleared');

        confirm.mockResolvedValue(true);
        clear().click();
        await stable();
        expect(messages.conversation(42)).toEqual([]);
        expect(said()).toContain('story.chat.friends.cleared');
    });
});

/**
 * Settings → Chat, "Reset chat position and size" (#6128 item 4): puts a
 * moved or resized chat panel back in its corner, and says so.
 */
describe('Settings Reset chat position and size', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    const reset = () => document.querySelector<HTMLButtonElement>('button.chat-layout-reset');
    const status = () => document.querySelector<HTMLElement>('.chat-layout-reset-status');
    const stable = () => TestBed.inject(ApplicationRef).whenStable();

    async function open(): Promise<void> {
        events = new Subject();
        configureSettings(vi.fn(), events);
        TestBed.overrideProvider(ChatService, { useValue: {
            chatEnabled: signal(false), teamTalkOn: signal(true), setTeamTalkOn: vi.fn(async () => undefined),
        } });
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab('interface');
        dialogs.open(SettingsDialogComponent);
        await stable();
    }

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is a described secondary game button under Show / Hide, disabled while the layout is the default and enabled once one is stored', async () => {
        await open();
        const button = reset()!;
        expect(button).not.toBeNull();
        expect(button.classList.contains('lib-game-btn')).toBe(true);
        expect(button.textContent?.trim()).toBe('story.chat.layoutReset.label');
        expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe('story.chat.layoutReset.hint');
        const group = document.querySelector('input[name="pmd-chat-ui"]')!.closest('[role="radiogroup"]')!;
        expect(group.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(settings.chatLayout()).toBeUndefined();
        expect(button.disabled).toBe(true);
        expect(status()?.getAttribute('role')).toBe('status');
        expect(status()?.textContent?.trim()).toBe('');

        settings.setChatLayout({ x: 0.25, y: 0.5, widthEm: 34, heightEm: 20 });
        await stable();
        expect(reset()!.disabled).toBe(false);

        settings.resetChatLayout();
        await stable();
        expect(reset()!.disabled).toBe(true);
    });

    it('a press resets the stored layout, announces it politely and keeps focus in the Chat section', async () => {
        await open();
        settings.setChatLayout({ x: 0.25, y: 0.5, widthEm: 34, heightEm: 20 });
        await stable();
        reset()!.focus();
        reset()!.click();
        await stable();

        expect(settings.chatLayout()).toBeUndefined();
        expect(JSON.parse(localStorage.getItem('pmd:ui-settings')!)).not.toHaveProperty('chatLayout');
        expect(reset()!.disabled).toBe(true);
        expect(status()?.getAttribute('aria-live')).toBe('polite');
        expect(status()?.textContent?.trim()).toBe('story.chat.layoutReset.done');
        expect(document.activeElement).toBe(document.querySelector('input[name="pmd-chat-ui"]:checked'));

        // A new layout after the reset makes the announcement stale: it goes.
        settings.setChatLayout({ x: 1, y: 1, widthEm: 30, heightEm: 18 });
        await stable();
        expect(status()?.textContent?.trim()).toBe('');
    });

    it('the café’s order slips have their own way back beside it, off until they are moved, sized or folded', async () => {
        await open();
        const slips = () => document.querySelector<HTMLButtonElement>('button.cafe-slips-reset')!;
        const said = () => document.querySelector('.cafe-slips-reset-status')?.textContent?.trim();
        expect(slips().disabled).toBe(true);
        expect(document.getElementById(slips().getAttribute('aria-describedby')!)?.textContent?.trim()).toBe('story.restaurant.hud.slips.reset.hint');
        settings.setPanelLayout('cafe-upright', { x: 0.25, y: 0.5, widthEm: 20, heightEm: 8 });
        settings.setPanelFolded('cafe-rail', true);
        settings.setChatLayout({ x: 0.25, y: 0.5, widthEm: 34, heightEm: 20 });
        await stable();
        slips().click();
        await stable();
        expect(settings.panel('cafe-upright')).toEqual({});
        expect(settings.panel('cafe-rail')).toEqual({});
        expect(settings.chatLayout(), 'the chat keeps its own').toBeDefined();
        expect([slips().disabled, said()]).toEqual([true, 'story.restaurant.hud.slips.reset.done']);
        expect(document.activeElement).toBe(document.querySelector('input[name="pmd-chat-ui"]:checked'));
    });

    it('the dungeon’s move bar has its own way back beside it, off until it is made narrow, whether the chat shows or not', async () => {
        await open();
        const bar = () => document.querySelector<HTMLButtonElement>('button.move-bar-reset')!;
        const said = () => document.querySelector('.move-bar-reset-status[role="status"]')?.textContent?.trim();
        expect([bar().disabled, said()]).toEqual([true, '']);
        settings.setChatUi('hide');
        const place = { x: 'left', dxEm: 0, y: 'bottom', dyEm: 0 } as const;
        settings.setHudPiece('move-bar', { widthEm: 9, place });
        settings.setChatLayout({ x: 0.25, y: 0.5, widthEm: 34, heightEm: 20 });
        await stable();
        bar().click();
        await stable();
        expect(settings.hudPiece('move-bar'), 'its width, as the button says').toEqual({ place });
        settings.resetHudPiece('move-bar');
        expect(settings.chatLayout(), 'the chat keeps its own').toBeDefined();
        expect(bar().disabled).toBe(true);
        expect(said()).toBeTruthy();
        expect(document.activeElement).toBe(document.querySelector('input[name="pmd-chat-ui"]:checked'));
        settings.resetChatLayout();
        settings.setChatUi('show');
    });

    describe('one for the whole HUD, once the arrange mode is offered (doc 116 §7)', () => {
        const balance = BALANCE.hudPieces as { offered: boolean };
        const shipped = balance.offered;
        afterEach(() => void (balance.offered = shipped));
        const hud = () => document.querySelector<HTMLButtonElement>('button.hud-layout-reset');
        const said = () => document.querySelector('.hud-layout-reset-status[role="status"]')?.textContent?.trim();

        it('is not there until the owner turns it on', async () => {
            expect(shipped).toBe(false);
            await open();
            expect(hud()).toBeNull();
        });

        it('has the moves bar\'s Show or Hide beside it, the arrange mode\'s own choice (doc 116 §10)', async () => {
            const radios = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[name="pmd-moves-bar"]'));
            await open();
            expect(radios()).toEqual([]);
            settings.setHudHidden('move-bar', true);
            await stable();
            expect(radios().map(each => each.checked), 'a way back even while the mode is not offered').toEqual([false, true]);
            expect(document.getElementById(radios()[0].closest('[role="radiogroup"]')!.getAttribute('aria-describedby')!)?.textContent?.trim())
                .toBe('dungeon.hud.arrange.settings.moves_hint');
            radios()[0].click();
            await stable();
            expect([settings.hudHidden('move-bar'), radios()]).toEqual([false, []]);
        });

        it('takes the place of the chat\'s and the moves bar\'s, and is its own undo until Settings closes', async () => {
            balance.offered = true;
            await open();
            expect([reset(), document.querySelector('.move-bar-reset')]).toEqual([null, null]);
            expect(document.querySelector('.cafe-slips-reset')).not.toBeNull();
            expect([hud()!.disabled, hud()!.textContent?.trim(), said()]).toEqual([true, 'dungeon.hud.arrange.settings.reset', '']);
            expect(document.getElementById(hud()!.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe('dungeon.hud.arrange.settings.hint');

            const chat = { x: 0.25, y: 0.5, widthEm: 34, heightEm: 20 };
            settings.setChatLayout(chat);
            settings.setHudPiece('move-bar', { widthEm: 9 });
            settings.setChatUi('hide');
            await stable();
            hud()!.focus();
            hud()!.click();
            await stable();
            expect([settings.chatLayout(), settings.hudPieces(), settings.chatUi()]).toEqual([undefined, {}, 'show']);
            expect([hud()!.disabled, hud()!.textContent?.trim(), said()]).toEqual([false, 'dungeon.hud.arrange.settings.undo', 'dungeon.hud.arrange.settings.done']);
            expect(document.activeElement).toBe(hud());

            hud()!.click();
            await stable();
            expect([settings.chatLayout(), settings.hudPieces()]).toEqual([chat, { 'move-bar': { widthEm: 9 } }]);
            expect([hud()!.textContent?.trim(), said()]).toEqual(['dungeon.hud.arrange.settings.reset', 'dungeon.hud.arrange.said.undone']);
            expect(settings.chatUi()).toBe('hide');
            settings.resetHudLayout();
        });
    });

    it('is not offered while the chat is hidden: there is no panel to put back', async () => {
        await open();
        settings.setChatUi('hide');
        await stable();
        expect(reset()).toBeNull();
        expect(status()).toBeNull();
    });
});

describe('Settings screen options', () => {
    const controls = onScreenStrings;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    let fullscreen: {
        supported: boolean;
        installedFullScreen: boolean;
        installedStandalone: boolean;
        active: ReturnType<typeof signal<boolean>>;
        start: ReturnType<typeof vi.fn>;
        toggle: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
    };

    /** Full screen is an Interface row, the deck's group a Controls one. */
    async function open(device: {
        touch: boolean;
        fullscreen?: boolean;
        installedFullScreen?: boolean;
        installedStandalone?: boolean;
    }, tab: SettingsTab = 'interface'): Promise<void> {
        configureSettings(vi.fn(), new Subject());
        fullscreen = {
            supported: device.fullscreen ?? true,
            installedFullScreen: device.installedFullScreen ?? false,
            installedStandalone: device.installedStandalone ?? false,
            active: signal(false),
            start: vi.fn(),
            toggle: vi.fn(async () => true),
        };
        TestBed.overrideProvider(TouchDeviceService, { useValue: { isTouchDevice: signal(device.touch) } });
        TestBed.overrideProvider(FullscreenService, { useValue: fullscreen });
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab(tab);
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
    }

    const controlsRadios = () =>
        Array.from(document.querySelectorAll<HTMLInputElement>('input[name="pmd-on-screen-controls"]'));
    const faceLayoutRadios = () =>
        Array.from(document.querySelectorAll<HTMLInputElement>('input[name="pmd-touch-face-layout"]'));
    const fullScreenBox = () => document.querySelector<HTMLInputElement>('#full-screen-toggle');
    const fullScreenHint = () => document.getElementById('full-screen-hint')?.textContent?.trim();
    const refusal = () => document.querySelector('.full-screen-refused')?.textContent?.trim();

    afterEach(() => {
        dialogs.closeAll();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('offers neither screen row on a desktop', async () => {
        await open({ touch: false }, 'controls');
        expect(document.querySelector('#quick-slots-instant-toggle')).not.toBeNull();
        expect(controlsRadios()).toEqual([]);
        expect(faceLayoutRadios()).toEqual([]);
        expect(document.querySelector('.touch-face-layout-row')).toBeNull();
        expect(document.querySelector('.touch-pad-row')).toBeNull();
        await showTab('interface');
        expect(document.querySelector('#always-daytime-toggle')).not.toBeNull();
        expect(fullScreenBox()).toBeNull();
        expect(fullScreenHint()).toBeUndefined();
    });

    it('picks Auto or Always for the touch deck from a named, described group', async () => {
        await open({ touch: true }, 'controls');
        const group = document.querySelector('.on-screen-controls-row [role="radiogroup"]')!;
        expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent?.trim()).toBe(controls.label);
        expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe(controls.hint);
        const [auto, always] = controlsRadios();
        expect(nameFromLabel(auto)).toBe(controls.auto);
        expect(nameFromLabel(always)).toBe(controls.always);
        expect(auto.checked).toBe(true);
        always.click();
        expect(settings.onScreenControls()).toBe('always');
        auto.click();
        expect(settings.onScreenControls()).toBe('auto');
    });

    it('checks neither while the shortcut has the touch buttons hidden, and picking Auto shows them again', async () => {
        settings.setTouchButtonsHidden(true);
        await open({ touch: true }, 'controls');
        const [auto, always] = controlsRadios();
        expect([auto.checked, always.checked]).toEqual([false, false]);
        auto.click();
        expect(settings.touchButtonsHidden()).toBe(false);
        expect(settings.onScreenControls()).toBe('auto');
    });

    it('offers the touch button layout only on a touch screen, Nintendo first and checked', async () => {
        await open({ touch: true }, 'controls');
        const [nintendo, xbox] = faceLayoutRadios();
        expect(faceLayoutRadios()).toHaveLength(2);
        expect(nameFromLabel(nintendo)).toBe(faceLayoutStrings.nintendo);
        expect(nameFromLabel(xbox)).toBe(faceLayoutStrings.xbox);
        expect(settings.touchFaceLayout()).toBe('nintendo');
        expect(nintendo.checked).toBe(true);
        expect(xbox.checked).toBe(false);
    });

    it('picks the Xbox layout through the setter, from a named, described group', async () => {
        await open({ touch: true }, 'controls');
        const group = document.querySelector('.touch-face-layout-row [role="radiogroup"]')!;
        expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent?.trim()).toBe(faceLayoutStrings.label);
        expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe(faceLayoutStrings.hint);
        const setLayout = vi.spyOn(settings, 'setTouchFaceLayout');
        const [nintendo, xbox] = faceLayoutRadios();
        xbox.click();
        expect(setLayout).toHaveBeenCalledWith('xbox');
        expect(settings.touchFaceLayout()).toBe('xbox');
        nintendo.click();
        expect(setLayout).toHaveBeenLastCalledWith('nintendo');
        expect(settings.touchFaceLayout()).toBe('nintendo');
    });

    it('picks Stick (first, the default) or D-pad for the touch controls, and the reference says which', async () => {
        await open({ touch: true }, 'controls');
        const group = document.querySelector('.touch-pad-row [role="radiogroup"]')!;
        expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent?.trim()).toBe(touchPadStrings.label);
        expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe(touchPadStrings.hint);
        const [stick, dpad] = group.querySelectorAll<HTMLInputElement>('input[type="radio"]');
        expect(nameFromLabel(stick)).toBe(touchPadStrings.stick);
        expect(nameFromLabel(dpad)).toBe(touchPadStrings.dpad);
        expect(stick.checked).toBe(true);
        TestBed.inject(InputDeviceService).use('touch');
        const move = () => document.querySelector('.controls .desc')?.textContent?.trim();
        dpad.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.touchPad()).toBe('dpad');
        expect(move()).toBe('On-screen D-pad');
        stick.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.touchPad()).toBe('stick');
        expect(move()).toBe('On-screen stick');
        localStorage.removeItem('pmd:ui-settings');
    });

    it('offers four touch button sizes and Swap sides on a touch screen, named and described, and keeps both', async () => {
        await open({ touch: true }, 'controls');
        const text = (id: string | null) => document.getElementById(id!)?.textContent?.trim();
        const group = document.querySelector('.touch-size-row [role="radiogroup"]')!;
        expect(text(group.getAttribute('aria-labelledby'))).toBe(enText('story.settings.controls.touchSize.label'));
        expect(text(group.getAttribute('aria-describedby'))).toBe(enText('story.settings.controls.touchSize.hint'));
        const sizes = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
        expect(sizes.map(nameFromLabel)).toEqual(['85%', '100%', '115%', '130%']);
        expect(sizes.map(size => size.checked)).toEqual([false, true, false, false]);
        sizes[3].click();
        expect(settings.touchButtonSize()).toBe(130);

        const swap = document.querySelector<HTMLInputElement>('#touch-swap-toggle')!;
        expect(swap.closest('label')?.querySelector('.toggle-label')?.textContent?.trim()).toBe(enText('story.settings.controls.touchSwap.label'));
        expect(text(swap.getAttribute('aria-describedby'))).toBe(enText('story.settings.controls.touchSwap.hint'));
        expect(swap.checked).toBe(false);
        swap.click();
        expect(settings.touchSidesSwapped()).toBe(true);
        swap.click();
        expect(settings.touchSidesSwapped()).toBe(false);
        localStorage.removeItem('pmd:ui-settings');
    });

    it('has no touch button size or Swap sides without a touch screen', async () => {
        await open({ touch: false }, 'controls');
        expect(document.querySelector('.touch-size-row, #touch-swap-toggle')).toBeNull();
    });

    it("starts following the browser's full screen when it opens", async () => {
        await open({ touch: false });
        expect(fullscreen.start).toHaveBeenCalledOnce();
    });

    it('says why when the browser refuses full screen, and clears it once granted', async () => {
        await open({ touch: true });
        const box = fullScreenBox()!;
        expect(nameFromLabel(box)).toBe('Full screen');
        expect(document.querySelector('.full-screen-refused')?.getAttribute('role')).toBe('status');
        expect(refusal()).toBe('');

        // A controller's press: the browser says no, and nothing changes.
        fullscreen.toggle.mockResolvedValueOnce(false);
        box.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(box.checked).toBe(false);
        expect(refusal()).toBe(strings['fullScreenRefused']);

        // A tap: granted.
        fullscreen.toggle.mockImplementationOnce(async () => {
            fullscreen.active.set(true);
            return true;
        });
        box.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(box.checked).toBe(true);
        expect(refusal()).toBe('');
    });

    it('has no full-screen row in an install Android opened full screen', async () => {
        await open({ touch: true, installedFullScreen: true });
        expect(fullScreenBox()).toBeNull();
        expect(fullScreenHint()).toBeUndefined();
    });

    it('points to the Home Screen where a page cannot go full screen', async () => {
        await open({ touch: true, fullscreen: false });
        expect(fullScreenBox()).toBeNull();
        expect(fullScreenHint()).toBe(strings['fullScreenUnsupported']);
    });

    it('says nothing about the Home Screen once the game is on it', async () => {
        await open({ touch: true, fullscreen: false, installedStandalone: true });
        expect(fullScreenHint()).toBeUndefined();
    });
});

/**
 * No developer rows in Settings (owner 2026-11-14): every developer tool is
 * in the Dev tools hub, so Settings shows none of them, gate open or not.
 */
describe('Settings has no developer section', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('with the developer gate open, still no developer row or Dev tools button', async () => {
        events = new Subject();
        configureSettings(vi.fn(), events);
        TestBed.overrideProvider(DEV_TOOLS_WITHOUT_FLAG, { useValue: true });
        expect(TestBed.inject(DebugToolsService).canUseDevTools()).toBe(true);
        dialogs = TestBed.inject(DialogService);
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(document.querySelector('app-settings-dialog')).not.toBeNull();
        // On no tab: each is built only while it is up, so each is looked at.
        for (const tab of SETTINGS_TABS) {
            await showTab(tab);
            expect(document.querySelector('[role="tabpanel"]')?.getAttribute('data-settings-tab')).toBe(tab);
            expect(document.body.textContent, tab).not.toContain(devStrings['title']);
            for (const id of ['dev-time-of-day', 'dev-save-slot-unlock']) expect(document.getElementById(id), id).toBeNull();
            for (const id of ['open-dev-tools', 'open-map-browser', 'open-story-browser', 'open-sprite-viewer']) {
                expect(document.querySelector(`[data-testid="${id}"]`), id).toBeNull();
            }
        }
    });
});

describe('Settings Language', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    let reload: ReturnType<typeof vi.fn>;

    async function open(running = 'en'): Promise<void> {
        activeLanguage = running;
        events = new Subject();
        registerAction = vi.fn();
        reload = vi.fn();
        configureSettings(registerAction, events);
        TestBed.overrideProvider(PAGE_RELOAD, { useValue: reload });
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        onTab('interface');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
    }

    const radios = (): HTMLInputElement[] =>
        [...document.querySelectorAll<HTMLInputElement>('.language-options input[type="radio"]')];
    const restartButton = (): HTMLButtonElement | null =>
        document.querySelector<HTMLButtonElement>('button.language-restart');
    const pending = (): string => document.querySelector('.language-pending')?.textContent?.trim() ?? '';

    afterEach(() => {
        activeLanguage = 'en';
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('names each language in its own language, marked with its lang (SC 3.1.2)', async () => {
        await open();
        const options = radios().map(radio => ({
            name: radio.labels?.[0].textContent?.trim(),
            lang: radio.labels?.[0].getAttribute('lang'),
            value: radio.value,
        }));
        expect(options).toEqual([
            { name: 'English', lang: 'en', value: 'en' },
            { name: 'Español', lang: 'es', value: 'es' },
            { name: '日本語', lang: 'ja', value: 'ja' },
        ]);
    });

    it('is one labelled, described native radio group beneath Always daytime', async () => {
        await open();
        const group = document.querySelector<HTMLElement>('.language-options[role="radiogroup"]')!;
        expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent?.trim())
            .toBe(languageStrings['label']);
        expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe(languageStrings['hint']);
        expect(new Set(radios().map(radio => radio.name)).size).toBe(1);
        expect(group.closest('.choice-group')?.previousElementSibling?.id).toBe('always-daytime-hint');
        expect(radios().every(radio => radio.classList.contains('lib-game-radio'))).toBe(true);
    });

    it('offers "Read battle log aloud" (doc 69 §6.1, H8): Important by default, a native radio group, persisted once picked', async () => {
        await open();
        const aloud = [...document.querySelectorAll<HTMLInputElement>('input[name="pmd-read-aloud"]')];
        expect(aloud.map(radio => radio.value)).toEqual(['off', 'important', 'everything']);
        expect(aloud.find(radio => radio.checked)?.value).toBe('important');
        const group = aloud[0].closest<HTMLElement>('[role="radiogroup"]')!;
        expect(document.getElementById(group.getAttribute('aria-labelledby')!)).not.toBeNull();
        expect(group.getAttribute('aria-describedby')).toBe('read-aloud-hint');
        aloud[2].click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.readLogAloud()).toBe('everything');
        expect(JSON.parse(localStorage.getItem('pmd:ui-settings')!)).toMatchObject({ readLogAloud: 'everything' });
    });

    it('checks the running language until the player picks one, with no restart on offer', async () => {
        await open('es');
        expect(radios().find(radio => radio.checked)?.value).toBe('es');
        expect(restartButton()).toBeNull();
        expect(pending()).toBe('');
        expect(settings.language()).toBeUndefined();
    });

    it('persists a pick at once, and offers the restart that applies it', async () => {
        await open();
        radios()[2].click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.language()).toBe('ja');
        expect(JSON.parse(localStorage.getItem('pmd:ui-settings')!)).toMatchObject({ language: 'ja' });
        // The running pack is not switched under the player: a boot applies it.
        expect(activeLanguage).toBe('en');
        expect(pending()).toBe(languageStrings['pending']);
        expect(document.querySelector('.language-pending')?.getAttribute('role')).toBe('status');
        expect(restartButton()?.textContent?.trim()).toBe(languageStrings['restart']);
        restartButton()!.click();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('withdraws the restart when the pick goes back to the running language', async () => {
        await open();
        radios()[1].click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(restartButton()).not.toBeNull();
        radios()[0].click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.language()).toBe('en');
        expect(restartButton()).toBeNull();
        expect(pending()).toBe('');
    });

    it('shows a saved pick that the running game is not in yet', async () => {
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, scale: 1, language: 'es' }));
        await open('en');
        expect(radios().find(radio => radio.checked)?.value).toBe('es');
        expect(restartButton()).not.toBeNull();
    });

    it('is one row of the d-pad walk: down lands on the pick, right changes it, down leaves', async () => {
        await open();
        const pad = (button: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(button));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        document.querySelector<HTMLInputElement>('#always-daytime-toggle')!.focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(radios()[0]);
        pad(LibGamepadButton.DPAD_RIGHT);
        expect(document.activeElement).toBe(radios()[1]);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(settings.language()).toBe('es');
        // Down leaves the row: past the other languages, to the restart
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(restartButton());
        pad(LibGamepadButton.A);
        expect(reload).toHaveBeenCalledTimes(1);
    });
});

/**
 * Owner, 2026-11-04: "Using UP/DOWN LEFT/RIGHT moves the slider value. But
 * its confusing for some people who think UP/DOWN would move them to the next
 * UI row." Settings is a grid of rows: Up/Down walk the rows (DialogService's
 * roving walk, which the d-pad already used), Left/Right change the value.
 */
describe('Settings rows: Up/Down walk, Left/Right adjust', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let setMaster: ReturnType<typeof vi.fn>;

    const press = (target: Element, key: string): KeyboardEvent => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    };
    const pad = (button: number): void => {
        const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(button));
        events.next({ type: 'down', action: registration![0] });
    };

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        setMaster = vi.fn();
        TestBed.overrideProvider(AudioSettingsService, { useValue: {
            master: signal(0.5), music: signal(0.5), sfx: signal(0.5),
            muteInBackground: signal(true), setMuteInBackground: vi.fn(),
            setMaster, setMusic: vi.fn(), setSfx: vi.fn(),
        } });
        dialogs = TestBed.inject(DialogService);
        onTab('audio');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('moves between rows on Up/Down and changes the slider on Left/Right', () => {
        const master = document.querySelector<HTMLInputElement>('#vol-master')!;
        const music = document.querySelector<HTMLInputElement>('#vol-music')!;
        master.focus();

        // Up/Down: the next row, the value untouched (arrow key, S, d-pad)
        expect(press(master, 'ArrowDown').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(music);
        press(music, 'ArrowUp');
        expect(document.activeElement).toBe(master);
        press(master, 's');
        expect(document.activeElement).toBe(music);
        pad(LibGamepadButton.DPAD_UP);
        expect(document.activeElement).toBe(master);
        expect(master.value).toBe('50');
        expect(setMaster).not.toHaveBeenCalled();

        // Left/Right: the browser's own slider keys stay the slider's…
        expect(press(master, 'ArrowRight').defaultPrevented).toBe(false);
        // …and the d-pad and D nudge it one step, through the input binding
        pad(LibGamepadButton.DPAD_RIGHT);
        expect(master.value).toBe('55');
        press(master, 'd');
        expect(master.value).toBe('60');
        expect(setMaster).toHaveBeenLastCalledWith(0.6);
        expect(document.activeElement).toBe(master);
        // Still a native slider: role, value and name are the browser's
        expect(master.getAttribute('role')).toBeNull();
        expect(master.labels?.[0].textContent?.trim()).toBe('Master');
    });
});

/**
 * Settings → Audio → "Mute when the tab is in the background" (owner
 * 2026-12-10). The setting and its default are AudioSettingsService's
 * (`audio-settings.service.spec.ts`); here the row: its words, its state, and
 * that every input world reaches it in the rows' walk.
 */
describe('Settings Mute when the tab is in the background', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let muteInBackground: ReturnType<typeof signal<boolean>>;
    let setMuteInBackground: ReturnType<typeof vi.fn>;
    let box: HTMLInputElement;

    const press = (target: Element, key: string): KeyboardEvent => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    };
    const pad = (button: number): void => {
        const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(button));
        expect(registration).toBeDefined();
        events.next({ type: 'down', action: registration![0] });
    };
    const state = (): string | undefined => box.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim();

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        // The shipped default: on.
        muteInBackground = signal(true);
        setMuteInBackground = vi.fn((on: boolean) => muteInBackground.set(on));
        TestBed.overrideProvider(AudioSettingsService, { useValue: {
            master: signal(0.5), music: signal(0.5), sfx: signal(0.5),
            muteInBackground, setMuteInBackground,
            setMaster: vi.fn(), setMusic: vi.fn(), setSfx: vi.fn(),
        } });
        dialogs = TestBed.inject(DialogService);
        onTab('audio');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        box = document.querySelector<HTMLInputElement>('#mute-in-background-toggle')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is a native checkbox in a choice row, named and described in English, on by default', () => {
        expect(box).not.toBeNull();
        expect(box.type).toBe('checkbox');
        expect(box.labels?.[0].classList).toContain('lib-game-choice');
        expect(box.classList).toContain('lib-game-checkbox');
        expect(box.getAttribute('role')).toBeNull();
        expect(nameFromLabel(box)).toBe('Mute when the tab is in the background');
        expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe(
            enText('story.settings.audio.backgroundHint'),
        );
        expect(box.checked).toBe(true);
        expect(state()).toBe('On');
        // It sits under the three volumes, before the Stadium's timing.
        const rows = [...document.querySelectorAll<HTMLInputElement>('[role="tabpanel"] input')].map(input => input.id);
        expect(rows).toEqual(['vol-master', 'vol-music', 'vol-sfx', 'mute-in-background-toggle', 'rhythm-timing']);
    });

    it('turns off and on by pointer, and the row follows the setting', () => {
        box.click();
        TestBed.tick();
        expect(setMuteInBackground).toHaveBeenLastCalledWith(false);
        expect(box.checked).toBe(false);
        expect(state()).toBe('Off');
        box.click();
        TestBed.tick();
        expect(setMuteInBackground).toHaveBeenLastCalledWith(true);
        expect(state()).toBe('On');
    });

    it('is a stop in the rows walk on the keyboard and the pad, and A toggles it', () => {
        const sfx = document.querySelector<HTMLInputElement>('#vol-sfx')!;
        sfx.focus();
        press(sfx, 'ArrowDown');
        expect(document.activeElement).toBe(box);
        press(box, 'ArrowDown');
        expect(document.activeElement?.id).toBe('rhythm-timing');
        pad(LibGamepadButton.DPAD_UP);
        expect(document.activeElement).toBe(box);
        pad(LibGamepadButton.A);
        expect(setMuteInBackground).toHaveBeenLastCalledWith(false);
        pad(LibGamepadButton.DPAD_UP);
        expect(document.activeElement).toBe(sfx);
    });
});

/**
 * Settings → Account, "Share play data" (owner 2026-12-29). Its words are the
 * owner's, exactly: the game never lists what is counted.
 */
describe('Settings Share play data', () => {
    let dialogs: DialogService;
    let signedIn: ReturnType<typeof signal<boolean>>;
    const box = () => document.querySelector<HTMLInputElement>('#share-play-data-toggle');
    const hint = () => document.getElementById(box()!.getAttribute('aria-describedby')!)?.textContent?.trim();
    const open = async (online = true) => {
        localStorage.clear();
        configureSettings(vi.fn(), new Subject());
        signedIn = signal(false);
        TestBed.overrideProvider(PmdAuthService, { useValue: {
            isSignedIn: signedIn, user: signal(null), resolving: signal(false), identities: signal(null), twitchLink: signal(null),
            logoutState: signal('idle'), googleLinkAvailable: signal(false), flowResult: signal(null), discordAvailable: signal(false),
            loadAuthProviders: vi.fn(async () => undefined),
        } });
        TestBed.overrideProvider(ONLINE_FEATURES, { useValue: online });
        dialogs = TestBed.inject(DialogService);
        onTab('account');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
    };

    afterEach(() => {
        dialogs.closeAll();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is on, and says the owner\'s words: for a guest, and once signed in', async () => {
        await open();
        expect(box()?.checked).toBe(true);
        expect(box()?.classList).toContain('lib-game-checkbox');
        expect(nameFromLabel(box()!)).toBe('Share play data');
        expect(hint()).toBe('Helps us find what is too hard or broken. Not linked to you.');
        signedIn.set(true);
        TestBed.tick();
        expect(hint()).toBe('Helps us find what is too hard or broken. Linked to your account for 90 days.');
    });

    it('turns off and on, and the row says which', async () => {
        await open();
        const sharing = TestBed.inject(PlayDataSharingService).sharing;
        const state = () => box()!.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent?.trim();
        expect(state()).toBe('On');
        box()!.click();
        TestBed.tick();
        expect(sharing()).toBe(false);
        expect(state()).toBe('Off');
        box()!.click();
        TestBed.tick();
        expect(sharing()).toBe(true);
    });

    it('links the Privacy page under the line, in a new tab', async () => {
        await open();
        const link = document.querySelector<HTMLAnchorElement>('[data-testid="settings-privacy-link"]');
        expect(link?.getAttribute('href')).toBe('/privacy/');
        expect(link?.target).toBe('_blank');
        expect(link?.firstChild?.textContent?.trim()).toBe('Privacy');
    });

    it('is not offered by the community build, which sends nothing', async () => {
        await open(false);
        expect(box()).toBeNull();
        expect(document.querySelector('[data-testid="settings-privacy-link"]')).toBeNull();
    });
});

/**
 * One height for every tab where the rail sits beside the rows (owner
 * 2026-12-10: the dialog changed height, and the rail and footer moved, on
 * every tab switch). jsdom has no layout, so this pins the contract the
 * browser measures (the numbers are in the rule's comment): the frame is
 * marked in the wide layout, and the mark's rule is the frame's own
 * viewport cap, as a height, outside phone fill mode only.
 */
describe('Settings keeps one height across its tabs', () => {
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;

    const frame = (): HTMLElement => document.querySelector<HTMLElement>('app-settings-dialog app-pmd-dialog-frame')!;

    beforeEach(async () => {
        events = new Subject();
        configureSettings(vi.fn(), events);
        dialogs = TestBed.inject(DialogService);
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('marks the frame in the wide layout on every tab, and keeps the panel the one scroller', async () => {
        // jsdom measures no frame, so the dialog keeps its wide layout.
        for (const tab of SETTINGS_TABS) {
            await showTab(tab);
            expect(frame().classList.contains('settings-wide'), tab).toBe(true);
            expect(frame().classList.contains('scroll-child'), tab).toBe(true);
            expect(document.querySelector('app-settings-dialog [role="tabpanel"]')!.hasAttribute('data-pmd-scroll-region'), tab).toBe(true);
        }
    });

    it("sizes that layout to the frame's own viewport cap, and leaves phone fill mode alone", () => {
        const source = readFileSync('src/app/features/settings/ui/dialog/settings-dialog/settings-dialog.component.ts', 'utf8');
        const frameSource = readFileSync('src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts', 'utf8');
        const rule = /app-pmd-dialog-frame\.settings-wide:not\(\.pmd-frame-fill\)\s*\{\s*height:\s*([^;]+);\s*\}/.exec(source);
        expect(rule).not.toBeNull();
        // The same expression as the frame's max-height, so the two cannot disagree.
        const cap = /:host \{[\s\S]*?max-height:\s*([^;]+);/.exec(frameSource)![1].trim();
        expect(rule![1].trim()).toBe(cap);
        expect(source).toMatch(/\[class\.settings-wide\]="layout\(\) === 'wide'"/);
    });
});

describe('Settings Change controls', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let button: HTMLButtonElement;

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        dialogs = TestBed.inject(DialogService);
        onTab('controls');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        button = document.querySelector<HTMLButtonElement>('button.change-controls')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('sits under the control reference, keyed, as a real button', () => {
        expect(button).not.toBeNull();
        expect(button.type).toBe('button');
        expect(button.classList).toContain('lib-game-btn');
        expect(button.textContent?.trim()).toBe('story.settings.controls.change');
        expect(button.closest('.report-row')?.previousElementSibling?.classList).toContain('controls');
    });

    it('opens ControlsDialogComponent through DialogService, over Settings', async () => {
        const open = vi.spyOn(dialogs, 'open');
        button.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][0]).toBe(ControlsDialogComponent);
        expect(document.querySelector('app-controls-dialog')).not.toBeNull();
        // Settings is still mounted underneath, so closing Controls lands back in it.
        expect(document.querySelector('app-settings-dialog')).not.toBeNull();
        expect(document.querySelectorAll('.pmd-dialog-pane')).toHaveLength(2);
    });

    it('is in the d-pad walk and A activates it', async () => {
        const open = vi.spyOn(dialogs, 'open');
        const pad = (which: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(which));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        const focusables = [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane button, .pmd-dialog-pane input, .pmd-dialog-pane [href]')];
        focusables[focusables.indexOf(button) - 1].focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(button);
        expect(button.matches('.pmd-dialog-pane :focus:not(cdk-dialog-container, .cdk-visually-hidden)')).toBe(true);
        pad(LibGamepadButton.A);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(open.mock.calls[0]?.[0]).toBe(ControlsDialogComponent);
    });
});

describe('Settings Credits', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let button: HTMLButtonElement;

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        dialogs = TestBed.inject(DialogService);
        onTab('help');
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        button = document.querySelector<HTMLButtonElement>('button.credits-open')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is a keyed button on the Help tab, after Report an issue', () => {
        expect(button).not.toBeNull();
        expect(button.closest('.report-row')?.previousElementSibling?.querySelector('button')?.classList).toContain('issue-report');
        expect(button.type).toBe('button');
        expect(button.classList).toContain('lib-game-btn');
        expect(button.textContent?.trim()).toBe('story.settings.credits.open');
    });

    it('opens the Credits screen over Settings, which its X lands back in', async () => {
        button.click();
        // The credits dialog loads on demand (a dynamic import): wait for it to
        // arrive, however long module loading takes on a busy machine.
        await vi.waitFor(() => expect(document.querySelector('app-credits-dialog')).not.toBeNull(), {
            timeout: 10_000,
        });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(document.querySelectorAll('.pmd-dialog-pane')).toHaveLength(2);
        document.querySelector<HTMLButtonElement>('app-credits-dialog [data-pmd-frame-close]')!.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(document.querySelector('app-credits-dialog')).toBeNull();
        expect(document.querySelector('app-settings-dialog')).not.toBeNull();
    });

    it('is in the d-pad walk and A activates it', async () => {
        const open = vi.spyOn(dialogs, 'open');
        const pad = (which: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(which));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        const focusables = [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane button, .pmd-dialog-pane input, .pmd-dialog-pane [href]')];
        focusables[focusables.indexOf(button) - 1].focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(button);
        pad(LibGamepadButton.A);
        await TestBed.inject(ApplicationRef).whenStable();
        // The credits dialog loads on demand (a dynamic import), so the open lands a tick later.
        await vi.waitFor(() => expect(open).toHaveBeenCalled(), { timeout: 10_000 });
        expect(open.mock.calls[0]?.[0]).toBe(CreditsDialogComponent);
    });
});


describe('Settings Discord', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let link: HTMLAnchorElement;

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        dialogs = TestBed.inject(DialogService);
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        link = document.querySelector<HTMLAnchorElement>('[data-testid="settings-discord-link"]')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('follows the Minecraft section, as a real link', () => {
        expect(link).not.toBeNull();
        expect(link.getAttribute('href')).toMatch(/^https:\/\/discord\.gg\//);
        const minecraft = document.querySelector('app-minecraft-link-row')!;
        expect(minecraft.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('is in the d-pad walk and A follows it', () => {
        const followed = vi.fn((event: Event) => event.preventDefault());
        link.addEventListener('click', followed);
        const pad = (which: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(which));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        const focusables = [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane button, .pmd-dialog-pane input, .pmd-dialog-pane [href]')];
        focusables[focusables.indexOf(link) - 1].focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(link);
        pad(LibGamepadButton.A);
        expect(followed).toHaveBeenCalledTimes(1);
    });
});

describe('Settings private sign-in methods', () => {
    const google: AuthIdentity = { provider: 'google', displayName: 'Private Google name',
        email: 'private@example.com', emailVerified: true, linkedAt: '2026-10-14' };
    const twitch: AuthIdentity = { ...google, provider: 'twitch', displayName: 'Streamer', email: null };
    let events: Subject<{ type: string; action: string }>;
    let dialogs: DialogService;
    let settings: SettingsDialogComponent;
    let account: {
        accountVersion: number;
        isSignedIn: ReturnType<typeof signal<boolean>>;
        user: ReturnType<typeof signal<{ id: number; email: string } | null>>;
        resolving: ReturnType<typeof signal<boolean>>;
        logoutState: ReturnType<typeof signal<'idle' | 'signing-out' | 'failed'>>;
        identities: ReturnType<typeof signal<readonly AuthIdentity[] | null>>;
        twitchLink: ReturnType<typeof signal<null>>;
        googleLinkAvailable: ReturnType<typeof signal<boolean>>;
        twitchAvailable: ReturnType<typeof signal<boolean>>;
        discordAvailable: ReturnType<typeof signal<boolean>>;
        linkDiscord: ReturnType<typeof vi.fn>;
        loadAuthProviders: ReturnType<typeof vi.fn>;
        unlinkProvider: ReturnType<typeof vi.fn>;
        linkGoogle: ReturnType<typeof vi.fn>;
        flowResult: ReturnType<typeof signal<null | 'provider_unavailable'>>;
    };
    let transfer: { startTwitchLink: ReturnType<typeof vi.fn> };
    const settle = async (): Promise<void> => {
        TestBed.tick();
        await TestBed.inject(ApplicationRef).whenStable();
        TestBed.tick();
        await TestBed.inject(ApplicationRef).whenStable();
    };
    const unlinkButtons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.identity-list button')];
    const linkButton = (provider: string): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('app-settings-dialog button')]
        .find(button => button.textContent?.trim() === `Link ${provider}` || button.getAttribute('aria-label') === `Link ${provider}`);

    beforeEach(async () => {
        events = new Subject();
        configureSettings(vi.fn(), events);
        // CDK's focus trap checks actual box dimensions; jsdom has no layout.
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
        account = { accountVersion: 0, isSignedIn: signal(true), user: signal({ id: 7, email: 'private@example.com' }), resolving: signal(false), logoutState: signal<'idle' | 'signing-out' | 'failed'>('idle'),
            identities: signal<readonly AuthIdentity[] | null>([google, twitch]), twitchLink: signal(null),
            googleLinkAvailable: signal(true), twitchAvailable: signal(true), discordAvailable: signal(false), linkDiscord: vi.fn(async () => 'navigating'),
            loadAuthProviders: vi.fn(async () => undefined),
            unlinkProvider: vi.fn(async () => 'unlinked'), linkGoogle: vi.fn(() => undefined), flowResult: signal(null) };
        transfer = { startTwitchLink: vi.fn(async () => 'offline') };
        TestBed.overrideProvider(PmdAuthService, { useValue: account });
        TestBed.overrideProvider(BrobotTransferService, { useValue: transfer });
        dialogs = TestBed.inject(DialogService);
        settings = dialogs.open(SettingsDialogComponent).componentInstance!;
        await settle();
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('lists private provider details with list semantics and provider-named native buttons', () => {
        const list = document.querySelector('.identity-list')!;
        expect(list.tagName).toBe('UL');
        expect(list.getAttribute('aria-labelledby')).toBe('signin-methods-title');
        expect(list.querySelectorAll('li')).toHaveLength(2);
        expect(list.textContent).toContain('Private Google name');
        expect(list.textContent).toContain('private@example.com');
        expect(unlinkButtons().map(button => button.textContent?.trim())).toEqual(['Unlink Google', 'Unlink Twitch']);
        expect(unlinkButtons().every(button => button.type === 'button' && button.tabIndex === 0)).toBe(true);
        expect(linkButton('Google')).toBeUndefined();
        expect(linkButton('Twitch')).toBeDefined();
    });

    it('gives Discord its own row, out of the generic list, after Link Google', async () => {
        const discord: AuthIdentity = { ...google, provider: 'discord', displayName: 'Discord name', email: 'discord@example.com' };
        expect(document.querySelector('app-discord-account-row [data-testid="settings-discord-account"]')).toBeNull();
        account.discordAvailable.set(true);
        await settle();
        const row = document.querySelector<HTMLElement>('[data-testid="settings-discord-account"]')!;
        expect(row.textContent).toContain('Discord: not linked');
        expect(document.querySelector('.identity-list')!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        account.identities.set([google, twitch, discord]);
        await settle();
        expect(document.querySelectorAll('.identity-list li')).toHaveLength(2);
        expect(document.querySelector('.identity-list')!.textContent).not.toContain('Discord');
        expect(document.querySelector('[data-testid="settings-discord-account-status"]')?.textContent?.trim()).toBe('Discord: linked');
        // Discord alone: no empty list, no generic last-method line; the row says it when pressed.
        account.identities.set([discord]);
        await settle();
        expect(document.querySelector('.identity-list')).toBeNull();
        expect(document.getElementById('last-identity-reason')).toBeNull();
        expect(document.querySelector('[data-testid="settings-discord-account"]')).not.toBeNull();
    });

    it('disables the last identity with a visible and associated reason', async () => {
        account.identities.set([google]);
        await settle();
        const button = unlinkButtons()[0];
        expect(button.disabled).toBe(true);
        expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toContain(en.accountMethods['lastIdentity']);
        button.click();
        expect(document.querySelector('app-confirm-dialog')).toBeNull();
        expect(account.unlinkProvider).not.toHaveBeenCalled();
    });

    it('hides identity actions for unknown identities and all links when signed out', async () => {
        account.identities.set(null);
        await settle();
        expect(unlinkButtons()).toHaveLength(0);
        expect(linkButton('Google')).toBeUndefined();
        expect(linkButton('Twitch')).toBeDefined();
        expect(document.body.textContent).toContain(en.accountMethods['unknown']);
        account.isSignedIn.set(false);
        await settle();
        expect(document.body.textContent).toContain(en.accountMethods['signedOut']);
    });

    it('keeps the legacy transfer link during absent/false bearer readiness and an unresolved restored profile', async () => {
        account.twitchAvailable.set(false);
        account.googleLinkAvailable.set(false);
        account.identities.set(null);
        account.user.set(null);
        await settle();
        expect(linkButton('Google')).toBeUndefined();
        expect(unlinkButtons()).toHaveLength(0);
        const legacy = linkButton('Twitch');
        expect(legacy).toBeDefined();
        legacy!.click();
        await settle();
        expect(transfer.startTwitchLink).toHaveBeenCalledOnce();
        expect(document.querySelector('app-settings-dialog .chat-hint[role=status]')?.textContent).toBe('transfer.link.start.offline');
    });
    it('gates Google identity linking and retains transfer linking when Twitch sign-in is disabled', async () => {
        account.identities.set([google]);
        account.twitchAvailable.set(false);
        await settle();
        expect(linkButton('Twitch')).toBeDefined();
        linkButton('Twitch')!.click();
        await settle();
        expect(transfer.startTwitchLink).toHaveBeenCalledOnce();
        expect(document.querySelector('app-settings-dialog .chat-hint[role=status]')?.textContent).toBe('transfer.link.start.offline');
        account.identities.set([twitch]);
        account.googleLinkAvailable.set(false);
        await settle();
        expect(linkButton('Google')).toBeUndefined();
        account.googleLinkAvailable.set(true);
        await settle();
        linkButton('Google')!.click();
        await settle();
        expect(account.linkGoogle).toHaveBeenCalledOnce();
    });

    it('opens the shared Aria confirmation on keyboard activation and returns focus on cancel', async () => {
        const button = unlinkButtons()[1];
        button.focus();
        const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        button.dispatchEvent(enter);
        // jsdom has no native key-to-button activation; supply the uncancelled default.
        expect(enter.defaultPrevented).toBe(false);
        if (!enter.defaultPrevented) button.click();
        await settle();
        const confirm = document.querySelector('app-confirm-dialog')!;
        expect(confirm).not.toBeNull();
        expect(confirm.closest('[role=alertdialog]')).not.toBeNull();
        const cancel = confirm.querySelectorAll<HTMLButtonElement>('button')[1];
        expect(document.activeElement).toBe(cancel);
        cancel.click();
        await settle();
        expect(document.activeElement).toBe(button);
        expect(account.unlinkProvider).not.toHaveBeenCalled();
        expect(button.matches('.pmd-dialog-pane :focus:not(cdk-dialog-container, .cdk-visually-hidden)')).toBe(true);
    });

    for (const [result, key] of [['twitch_pokemon_away', 'pokemonAway'], ['last_identity', 'lastIdentity'], ['unavailable', 'unavailable']]) {
        it(`announces ${result} without changing the list, restores focus and permits repeated actions`, async () => {
            account.unlinkProvider.mockResolvedValue(result);
            for (let attempt = 0; attempt < 2; attempt++) {
                const button = unlinkButtons()[1];
                button.focus();
                button.click();
                button.click();
                await settle();
                expect(document.querySelectorAll('app-confirm-dialog')).toHaveLength(1);
                document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!.click();
                await settle();
                expect(document.activeElement).toBe(button);
                expect(unlinkButtons()).toHaveLength(2);
                const status = document.querySelector('app-settings-dialog .chat-hint[role=status]')!;
                expect(status.getAttribute('aria-live')).toBe('polite');
                expect(status.textContent).toContain(en.accountMethods[key]);
            }
            expect(account.unlinkProvider).toHaveBeenCalledTimes(2);
        });
    }

    it('announces success and moves focus to the section when unlink removes the trigger', async () => {
        account.unlinkProvider.mockImplementation(async () => { account.identities.set([google]); return 'unlinked'; });
        const button = unlinkButtons()[1];
        button.focus(); button.click();
        await settle();
        document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!.click();
        await settle();
        expect(document.activeElement?.id).toBe('signin-methods-title');
        expect(document.querySelector('app-settings-dialog .chat-hint[role=status]')?.textContent).toContain('Twitch unlinked.');
        expect(unlinkButtons()[0].disabled).toBe(true);
    });

    it.each(['account', 'action'] as const)('a queued focus callback cannot steal focus after a newer %s', async replacement => {
        vi.spyOn(dialogs, 'confirm').mockResolvedValue(true);
        account.unlinkProvider.mockImplementation(async () => { account.identities.set([google]); return 'unlinked'; });
        const trigger = unlinkButtons()[1];
        await settings['unlink']('twitch', { currentTarget: trigger } as unknown as Event);
        const heading = document.querySelector<HTMLElement>('#signin-methods-title')!;
        const focus = vi.spyOn(heading, 'focus');
        const nextFocus = document.createElement('button');
        document.body.append(nextFocus);
        nextFocus.focus();
        let release!: () => void;
        let next: Promise<void> | undefined;
        try {
            if (replacement === 'account') {
                account.accountVersion++;
                account.user.set({ id: 8, email: 'new@example.com' });
            } else {
                transfer.startTwitchLink.mockImplementation(() => new Promise(resolve => { release = () => resolve('offline'); }));
                next = settings['linkTwitch']();
            }
            await settle();
            expect(trigger.isConnected).toBe(false);
            expect(focus).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(nextFocus);
        } finally {
            if (next) { release(); await next; }
            nextFocus.remove();
        }
    });
    it('puts the Minecraft row straight after the Twitch one', () => {
        const row = document.querySelector('app-settings-dialog app-minecraft-link-row')!;
        const before: string[] = [];
        for (let node = row.previousElementSibling; node; node = node.previousElementSibling) {
            if (node.matches('h2')) before.push(node.textContent!.trim());
        }
        expect(before[0]).toBe('transfer.settings.title');
        // …and Discord straight after it, then the save slots: the Account tab's end.
        expect(row.nextElementSibling?.tagName).toBe('APP-DISCORD-LINK-ROW');
        expect(row.nextElementSibling?.nextElementSibling?.tagName).toBe('APP-SAVE-SLOTS-SECTION');
    });

    it('does not schedule focus or unlink after Settings closes during confirmation', async () => {
        unlinkButtons()[1].click();
        await settle();
        dialogs.closeAll();
        await settle();
        expect(account.unlinkProvider).not.toHaveBeenCalled();
    });

    it.each([7, 8])('real accepted session %s keeps unlink controls usable while old unlink waits, with owned late cleanup', async userId => {
        dialogs.closeAll();
        TestBed.resetTestingModule();
        configureSettings(vi.fn(), events);
        // The real cookie session: ngx-auth's SessionStore and interceptor
        // over its route definitions, answered by HttpTestingController.
        TestBed.configureTestingModule({ providers: [
            provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(),
            // The Minecraft and Discord rows read the community links; this test verifies only its own requests.
            provideCommunityLinksStub(),
            { provide: AUTH_CONFIG, useValue: PMD_AUTH_CONFIG },
            provideSessionEndpoints(pmdSessionEndpoints),
        ] });
        TestBed.overrideProvider(PmdAuthService, { useFactory: () => new PmdAuthService() });
        const oldAccount = { id: 7, email: 'old@example.com', identities: [google, twitch] };
        const actual = TestBed.inject(PmdAuthService);
        const http = TestBed.inject(HttpTestingController);
        TestBed.runInInjectionContext(startPmdAuth);
        http.expectOne('/api/auth/current-user').flush(oldAccount);
        await actual.sessionReady;
        dialogs = TestBed.inject(DialogService);
        dialogs.open(SettingsDialogComponent);
        http.expectOne('/api/auth/providers').flush({ google: true, twitch: true });
        await settle();
        // Cookie flows need no bearer-redemption readiness flag.
        expect(actual.twitchAvailable()).toBe(true);
        expect(linkButton('Twitch')).toBeDefined();
        const nextAccount = { ...oldAccount, id: userId, email: 'new@example.com' };
        const signin = (actual as unknown as { exchangeCredential(token: string): Promise<void> }).exchangeCredential('new-login');
        const idToken = http.expectOne('/api/auth/google/id-token');
        expect(idToken.request.body).toEqual({ idToken: 'new-login', includeAuthResult: true });
        // Old account remains visible while the new interactive request waits.
        unlinkButtons()[1].click();
        await settle();
        document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!.click();
        const oldRequest = await vi.waitFor(() => http.expectOne('/api/auth/identities/twitch'));
        let oldSettled = false;
        try {
            // api-time sets the cookies; the session is restored from them.
            idToken.flush({ accessToken: 'discarded', refreshToken: 'discarded' });
            await vi.waitFor(() => http.expectOne('/api/auth/current-user').flush(nextAccount));
            await signin;
            await settle();
            const newButton = unlinkButtons()[0];
            expect(newButton.getAttribute('aria-disabled')).not.toBe('true');
            newButton.click();
            await settle();
            expect(document.querySelector('app-confirm-dialog')).not.toBeNull();
            document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!.click();
            const currentRequest = await vi.waitFor(() => http.expectOne('/api/auth/identities/google'));
            expect(currentRequest.request.headers.has('Authorization')).toBe(false);
            expect(currentRequest.request.withCredentials).toBe(true);
            oldRequest.flush({ ...oldAccount, identities: [google] });
            oldSettled = true;
            await settle();
            expect(actual.user()?.id).toBe(userId);
            expect(actual.identities()).toEqual([google, twitch]);
            expect(unlinkButtons()[0].getAttribute('aria-disabled')).toBe('true');
            expect(document.querySelector('app-settings-dialog .chat-hint[role=status]')?.textContent).toBe('');
            currentRequest.flush({ ...nextAccount, identities: [twitch] });
            await settle();
            expect(actual.identities()).toEqual([twitch]);
            expect(document.querySelector('app-settings-dialog .chat-hint[role=status]')?.textContent).toBe('Google unlinked.');
            http.verify();
        } finally {
            if (!oldSettled) oldRequest.flush(oldAccount);
            localStorage.clear();
        }
    });
    // Linking Google no longer waits on anything (a cookie-session navigation
    // leaves the page or says why at once), so it has no old reply to drop.
    it.each(['transfer', 'unlink'] as const)('does not announce an old %s action after explicit account replacement', async action => {
        let release!: (value?: string) => void;
        const pending = new Promise<string | undefined>(resolve => { release = resolve; });
        if (action === 'transfer') {
            transfer.startTwitchLink.mockImplementation(() => pending);
            linkButton('Twitch')!.click();
        } else {
            account.unlinkProvider.mockImplementation(() => pending);
            unlinkButtons()[1].click();
            await settle();
            document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!.click();
        }
        await settle();
        account.accountVersion++;
        account.user.set({ id: 8, email: 'new@example.com' });
        account.identities.set([google]);
        release(action === 'unlink' ? 'unlinked' : 'offline');
        await settle();
        expect(document.querySelector('app-settings-dialog .chat-hint[role=status]')?.textContent).toBe('');
    });
    it('does not unlink a different account after replacement while confirmation is open', async () => {
        unlinkButtons()[1].click();
        await settle();
        account.identities.set([twitch]);
        document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!.click();
        await settle();
        expect(account.unlinkProvider).not.toHaveBeenCalled();
    });
});

/**
 * Settings' tabs (owner 2026-12-06: "organize the settings menu options into
 * tabs (Video, Audio, etc.); easier to navigate than scrolling one long
 * list"). Account stays first (owner, 2026-11-10: account state at a glance,
 * first in focus order); the section's own states are
 * `account-settings-section.component.spec.ts`, this is its place in the
 * dialog. The strip itself (roles, arrows, the cue) is `pmd-tab-strip.spec.ts`.
 */
describe('Settings tabs', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;

    const pad = (which: number): void => {
        const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(which));
        expect(registration).toBeDefined();
        events.next({ type: 'down', action: registration![0] });
    };
    const panel = (): HTMLElement => document.querySelector<HTMLElement>('app-settings-dialog [role="tabpanel"]')!;
    const selected = (): string | undefined =>
        document.querySelector('app-settings-dialog [role="tab"][aria-selected="true"]')?.id.replace(/^.*-tab-/, '');
    const open = async (): Promise<void> => {
        dialogs.open(SettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
    };

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        dialogs = TestBed.inject(DialogService);
        await open();
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is one labelled tablist of six, Account first, and opens on it', () => {
        const list = document.querySelector('app-settings-dialog [role="tablist"]')!;
        expect(list.getAttribute('aria-label')).toBe('story.settings.tabs.label');
        const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        expect(tabs.map(tab => tab.id.replace(/^.*-tab-/, ''))).toEqual([...SETTINGS_TABS]);
        expect(tabs.map(tab => tab.textContent?.trim())).toEqual([
            'story.settings.account.title', 'story.settings.video.title', 'Audio', 'Interface', 'Controls', 'story.settings.tabs.help',
        ]);
        // One tab stop: the selected tab.
        expect(tabs.map(tab => tab.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
        expect(selected()).toBe('account');
        expect(panel().getAttribute('aria-labelledby')).toBe(tabs[0].id);
        expect(tabs[0].getAttribute('aria-controls')).toBe(panel().id);
        // The panel is the one scroller, keyboard and pad included.
        expect(panel().hasAttribute('data-pmd-scroll-region')).toBe(true);
    });

    it('builds only the selected tab, each row on its own tab', async () => {
        const rows: Record<SettingsTab, string> = {
            account: '[data-testid="settings-account-action"]',
            video: 'app-video-settings-section',
            audio: '#vol-master',
            interface: '#ui-scale',
            controls: 'ul.controls',
            help: 'button.issue-report',
        };
        for (const tab of SETTINGS_TABS) {
            await showTab(tab);
            expect(selected()).toBe(tab);
            for (const [other, selector] of Object.entries(rows)) {
                expect(!!panel().querySelector(selector), `${selector} on ${tab}`).toBe(other === tab);
            }
        }
        // The build line is Help's, beside the report it is for.
        expect(panel().querySelector('[data-testid="settings-build-version"]')).not.toBeNull();
    });

    it("puts the account's action first among the panel's controls", () => {
        const controls = [...panel().querySelectorAll<HTMLElement>('button, input')];
        expect(controls[0].dataset['testid']).toBe('settings-account-action');
        expect(document.querySelector('#account-section-title')).not.toBeNull();
    });

    it('cycles on the shoulders from inside the panel, lands focus in the new one, and wraps', async () => {
        document.querySelector<HTMLButtonElement>('[data-testid="settings-account-action"]')!.focus();
        pad(LibGamepadButton.RB);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(selected()).toBe('video');
        expect(panel().contains(document.activeElement)).toBe(true);
        pad(LibGamepadButton.LB);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(selected()).toBe('account');
        pad(LibGamepadButton.LB);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(selected()).toBe('help');
        expect(panel().querySelector('button.issue-report')).not.toBeNull();
    });

    it('cycles on the keyboard shoulders too, and the panel starts at its top', async () => {
        panel().scrollTop = 120;
        const next = new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true, cancelable: true });
        document.querySelector<HTMLButtonElement>('[data-testid="settings-account-action"]')!.dispatchEvent(next);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(next.defaultPrevented).toBe(true);
        expect(selected()).toBe('video');
        expect(panel().scrollTop).toBe(0);
    });

    it('opens again on the tab left this session', async () => {
        await showTab('controls');
        dialogs.closeAll();
        await TestBed.inject(ApplicationRef).whenStable();
        await open();
        expect(selected()).toBe('controls');
        expect(panel().querySelector('ul.controls')).not.toBeNull();
    });

    it('walks from the rail into the panel and back on the d-pad, and A on the account action opens sign-in', async () => {
        const open = vi.spyOn(dialogs, 'open').mockReturnValue(undefined as never);
        const action = document.querySelector<HTMLButtonElement>('[data-testid="settings-account-action"]')!;
        // jsdom measures no frame, so the dialog keeps its wide layout: the rail.
        expect(document.querySelector('app-settings-dialog [role="tablist"]')?.getAttribute('aria-orientation')).toBe('vertical');
        tabButton('account').focus();
        // Right leaves the rail for the panel beside it; Up comes back.
        pad(LibGamepadButton.DPAD_RIGHT);
        expect(document.activeElement).toBe(action);
        pad(LibGamepadButton.DPAD_UP);
        expect(document.activeElement).toBe(tabButton('account'));
        // Down on the rail is the next tab, as Up/Down are on any rail.
        pad(LibGamepadButton.DPAD_DOWN);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(selected()).toBe('video');
        expect(document.activeElement).toBe(tabButton('video'));
        pad(LibGamepadButton.DPAD_UP);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(selected()).toBe('account');
        document.querySelector<HTMLButtonElement>('[data-testid="settings-account-action"]')!.focus();
        pad(LibGamepadButton.A);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(open.mock.calls[0]?.[0]).toBe(SignInDialogComponent);
    });

    it('reads the Controls reference from the pack, bindings for the device in hand', async () => {
        await showTab('controls');
        const list = document.querySelector('app-settings-dialog ul.controls')!;
        expect(list.getAttribute('aria-label')).toBe('Control reference');
        const rows = () =>
            [...list.querySelectorAll('li')].map(li => [
                li.querySelector('.ctrl')?.textContent?.trim(),
                li.querySelector('.desc')?.textContent?.trim(),
            ]);
        TestBed.inject(InputDeviceService).use('keyboard');
        await TestBed.inject(ApplicationRef).whenStable();
        expect(rows()).toEqual([
            ['Move', 'Arrow keys / WASD'],
            ['Attack', 'Space'],
            ['Talk / Interact', 'E or Space, or click the prompt'],
            ['Walk on the map', 'Click a spot, or Shift+M → arrows → Enter'],
            ['Quick moves', 'Hold Q → direction'],
            ['Quick items', 'Shift+1–8 · Page Up / Page Down on the bar for the rest of the bag'],
            ['Menu / Items', 'Esc · I or B opens the bag'],
            ['Aim / target', 'Hold Z / C / R'],
            ['Run', 'Shift'],
            ['Wait / Rest', 'Shift + Space · keep holding to rest turn after turn'],
            ['Message history', 'T'],
            ['Mute', 'Ctrl + M (⌘ Cmd + M on a Mac)'],
            ['Show performance', 'Ctrl + Shift + F'],
        ]);
        TestBed.inject(InputDeviceService).use('gamepad');
        await TestBed.inject(ApplicationRef).whenStable();
        expect(rows().map(([, binding]) => binding)).toEqual([
            'Left stick / d-pad',
            'Ⓐ',
            'Ⓧ in town · Ⓐ in a dungeon',
            'L3 → d-pad → Ⓐ',
            'Hold LT → stick / d-pad / Ⓐ Ⓑ Ⓧ Ⓨ',
            'Hold RT → Ⓨ Ⓑ Ⓐ Ⓧ / d-pad · LT / RT on the bar for the rest of the bag',
            'START / Ⓧ',
            'Ⓨ',
            'Ⓑ',
            'B button + A button · keep holding to rest turn after turn',
            '',
            'No button until you set one in Change controls',
            'Settings → Video → Show performance',
        ]);
        // The two quick wheels by touch (#6105): L the moves, R the items.
        TestBed.inject(InputDeviceService).use('touch');
        await TestBed.inject(ApplicationRef).whenStable();
        expect(rows().slice(4, 6)).toEqual([
            ['Quick moves', 'L → tap a move'],
            ['Quick items', 'Hold R → tap an item, or tap a slot · swipe the bar for the rest of the bag'],
        ]);
        // How to rest (player report 2026-12-27), under Run, whose button it
        // holds. On touch the deck's own two buttons, whatever is bound.
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DUNGEON_REST, { keys: ['n'] });
        await TestBed.inject(ApplicationRef).whenStable();
        expect(rows().slice(8, 10)).toEqual([
            ['Run', 'B'],
            ['Wait / Rest', 'Hold B → tap A · keep holding both to rest turn after turn'],
        ]);
        // A keyboard reads the key it was changed to (owner 2026-12-30).
        TestBed.inject(InputDeviceService).use('keyboard');
        await TestBed.inject(ApplicationRef).whenStable();
        expect(rows()[9]).toEqual(['Wait / Rest', 'N · keep holding to rest turn after turn']);
        TestBed.inject(InputBindingsService).reset();
    });
});

describe('settingsLayoutFor', () => {
    it('is a rail with the width and the height for it, a strip on a phone either way up', () => {
        expect(settingsLayoutFor(560, 1080)).toBe('wide');
        expect(settingsLayoutFor(480, 520)).toBe('wide');
        // A phone held upright: the frame is capped near the screen's width.
        expect(settingsLayoutFor(360, 844)).toBe('narrow');
        // A phone held sideways: the width, but not the height for six tabs.
        expect(settingsLayoutFor(560, 390)).toBe('narrow');
    });
});
