import { onTestFinished } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, NEVER } from 'rxjs';
import { LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatService } from '../../services/chat.service';
import { PhoneLayoutService } from '../../../dungeon/services/phone-layout/phone-layout.service';
import { PartySessionService } from '../../services/party-session.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { EnterClaimService } from '../../../../core/services/input/enter-claim.service';
import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { PICTURE_LOG_ID, PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { TouchDeckYieldService } from '../../../../core/services/touch-device/touch-deck-yield.service';
import { UprightLayoutService } from '../../../../core/services/touch-device/upright-layout.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { FeatureGateService } from '../../../town/services/feature-gate.service';
import { fakeFeatureGates } from '../../../../../testing/fake-feature-gates';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    MIN_UI_MAGNIFICATION,
    UI_PHONE_LAYOUT_QUERY,
    UI_SHORT_SCREEN_QUERY,
} from '../../../../shared/config/ui-scale.config';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { MediaMatcher } from '@angular/cdk/layout';
import { PORTRAIT_QUERY } from '../../../dungeon/services/phone-layout/phone-layout.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { HUD_ICON_PATHS } from '../../../../shared/components/hud-icon/hud-icon.component';
import { ChatWidgetComponent } from './chat-widget.component';
import { baseQuickChatIds } from '../../config/quick-chat.config';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PlayerProfileService, type WorldPeerProfileResult } from '../../services/player-profile.service';
import { FriendsService, type FriendsActionResult } from '../../services/friends.service';
import { FriendMessagesService } from '../../services/friend-messages.service';
import { GuildMessagesService } from '../../services/guild-messages.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { FakeFriendMessages, friendCard } from '../../../../../testing/fake-friend-messages';
import { FakeGuildMessages, guildmate } from '../../../../../testing/fake-guild-messages';
import { enText } from '../../../../../testing/en-pack';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { HudDockLaneComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock-lane.component';
import { CHAT_SAID_ID, HudDockService } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { tooltipText } from '../../../../../testing/tooltip-text';
import { holdPadButton } from '../../../../../testing/hold-pad-button';

/** The panel's buttons, each by its one class that names it (the head's: chat-move, log-fold, chat-resize). */
function headButtons(root: HTMLElement): string[] {
    const names = ['chat-move', 'log-fold', 'chat-resize'];
    return Array.from(root.querySelectorAll<HTMLButtonElement>('.chat-panel button')).map(
        b => names.find(name => b.classList.contains(name)) ?? b.className,
    );
}

/** Switch the world-talk flag (doc 50 §10.4 B) for one test — read at widget construction. */
function worldTalk(on: boolean): void {
    const flags = BALANCE as { worldTeamTalk: boolean };
    const before = flags.worldTeamTalk;
    flags.worldTeamTalk = on;
    onTestFinished(() => void (flags.worldTeamTalk = before));
}


// ChatService lazy-imports the EventBus to float chat bubbles, and that
// reaches `phaser` — slow under jsdom and needing a canvas. The shared
// module mock is the repo's one answer (src/testing/phaser.mock).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The 2026-09-12 playtest report was "no way to activate text chats with
 * people, no chat appears". Nothing was broken in the transport: the entry
 * point was a bare 💬 in the corner that only existed once you were already
 * in a party, and behind it Team Talk was opt-in and default OFF — which also
 * meant a teammate's free text was dropped on RECEIVE.
 *
 * So these are discoverability tests, and they are deliberately written
 * against the states a player is actually in: standing in the hub with
 * nobody, and standing in the hub with somebody.
 */

/**
 * Echoes the key back, so assertions read the KEY and never English prose.
 * The one exception is a line's spoken channel (doc 84), a frame around the
 * line: it keeps the line's own words, so an assertion can still read them.
 */
const fakeTranslate = {
    instant: (key: string, params?: Record<string, string | number>) =>
        key === 'story.chat.channel.speech' && params ? `${params['channel']} · ${params['line']}` : key,
};

class FakeSave {
    profile: Record<string, unknown> = {
        teamName: 'Team Test',
        rankPoints: 0,
        settings: {} as Record<string, unknown>,
    };

    profileChanges() {
        return NEVER;
    }

    async getProfile() {
        return this.profile as never;
    }

    async mutateProfile(fn: (current: never) => { patch: Record<string, unknown> }) {
        const { patch } = fn(this.profile as never);
        this.profile = { ...this.profile, ...patch };
        return null as never;
    }

    /** Quick Chat unlocks live here (`pmdTownRecords.quickChatUnlocked`). */
    townRecords: Record<string, unknown> = { id: 'main' };

    async getTownRecords() {
        return this.townRecords as never;
    }

    async mutateTownRecords(fn: (current: never) => { patch: object; result: unknown }) {
        const { patch, result } = fn(this.townRecords as never);
        this.townRecords = { ...this.townRecords, ...patch };
        return result as never;
    }
}

/** Only the surface ChatService + the widget actually touch. */
class FakeSession {
    readonly shareCode = signal<string | null>(null);
    readonly isActive = signal(false);
    readonly peers = signal<{ peerId: string; name: string; badge: string; md?: number }[]>([]);
    readonly inWorld = signal(false);
    readonly worldId = signal<string | null>(null);
    readonly worldRoster = signal<{ id: string; alias: string; room: string | null }[]>([]);
    readonly hasCompany = computed(() => this.isActive() || this.inWorld());
    readonly sent: unknown[] = [];
    onChat?: (payload: unknown, fromPeerId: string, via?: 'world' | 'party') => void;

    sendChat(payload: unknown): void {
        this.sent.push(payload);
    }

    readonly reports: { peer: string; line: string }[] = [];
    reportWorldLine(peer: string, line: string): boolean {
        this.reports.push({ peer, line });
        return true;
    }

    readonly dmReports: { from: string; line: string }[] = [];
    reportWorldAccount(from: string, line: string): boolean {
        this.dmReports.push({ from, line });
        return true;
    }

    join(code: string): void {
        this.shareCode.set(code);
        this.isActive.set(true);
    }

    /** `joinWorld` + `welcome`, in one step. */
    enterWorld(id = 'zosma'): void {
        this.inWorld.set(true);
        this.worldId.set(id);
    }

    partyPeerForWorldId(): string | null {
        return null;
    }

    townPeersIn() {
        return this.peers();
    }

    localWhereabouts() {
        return { location: 'hub', floor: 0 };
    }
}

class FakePad {
    readonly events = new Subject<{ type: string; action: string; device: LibGamepadInputDevice }>();
    readonly registered = new Map<string, number[]>();
    readonly sticks = new Subject<{ leftStick: { x: number; y: number } }>();
    analog() { return this.sticks.asObservable(); }
    press(button: number) {
        for (const [action, buttons] of this.registered) {
            if (buttons.includes(button)) this.events.next({ type: 'down', action, device: LibGamepadInputDevice.GAMEPAD });
        }
    }
    release(button: number) {
        for (const [action, buttons] of this.registered) {
            if (buttons.includes(button)) this.events.next({ type: 'up', action, device: LibGamepadInputDevice.GAMEPAD });
        }
    }

    registerAction(action: string, mapping: { gamepad?: { buttons?: number[] } }): void {
        this.registered.set(action, mapping.gamepad?.buttons ?? []);
    }

    unregisterAction(action: string): void {
        this.registered.delete(action);
    }

    /** `lib-game-menu` arms its confirm grace on mount; the fake has no held buttons to wait out. */
    armConfirmGrace(): void {}

    buttonEvents() {
        return this.events.asObservable();
    }
}

/**
 * The widget as it is mounted: beside the HUD dock (#3112), which is where
 * its resting pill and transcript render. Queries on the fixture's root see
 * both, so a test reads the pill wherever it lives.
 */
@Component({
    standalone: true,
    imports: [ChatWidgetComponent, HudDockComponent],
    template: '<app-hud-dock /><app-chat-widget />',
})
class ChatWithDockHost {}

/** The channel menu's rows, in the overlay pane while it is open. */
const channelRows = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('#pmd-chat-channel-menu .lib-game-menu-item'));
const channelRow = (key: string) =>
    channelRows().find(row => row.querySelector('.name')?.textContent?.trim() === key)!;

async function setup(
    scene: string = Scenes.HubWorld,
    { chatRemembered = true, touch = false, portrait = false, short = false, realPad = false } = {},
) {
    const session = new FakeSession();
    const save = new FakeSave();
    const gates = fakeFeatureGates(chatRemembered ? ['chat'] : []);
    const sceneNow = signal<unknown>({ scene: { key: scene } });
    const canvas = document.createElement('canvas');
    const modalOpen = signal(false);
    /** Dialog panes only, and what the chat claims of the pad: read over a full view. */
    const panes = signal(false);
    const claims: DialogInputClaim[] = [];
    const ignoreHeldCancel = vi.fn();
    /** The account session, the world card and the friend request a line's Add friend goes through. */
    const signedIn = signal(false);
    const profiles = {
        result: { ok: false, reason: 'unavailable' } as WorldPeerProfileResult,
        loads: [] as string[],
        forgotten: [] as string[],
        load(worldPeerId: string) {
            this.loads.push(worldPeerId);
            return Promise.resolve(this.result);
        },
        forget(worldPeerId: string) {
            this.forgotten.push(worldPeerId);
        },
    };
    const messages = new FakeFriendMessages();
    const guild = new FakeGuildMessages();
    /** Block's question, and the answer it gets. */
    const confirm = vi.fn(async (_question: { body: string }) => true);
    const friends = {
        friends: signal([friendCard(42, 'Team Ana'), friendCard(43, 'Team Bea')]),
        sent: [] as string[],
        accepted: [] as number[],
        answer: { code: 'success', key: 'story.friends.outcome.success' } as FriendsActionResult,
        sendToWorldPeer(token: string) {
            this.sent.push(token);
            return Promise.resolve(this.answer);
        },
        accept(id: number) {
            this.accepted.push(id);
            return Promise.resolve(this.answer);
        },
        blocked: [] as number[],
        block(id: number) {
            this.blocked.push(id);
            return Promise.resolve(this.answer);
        },
    };

    TestBed.configureTestingModule({
        imports: [ChatWithDockHost],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: SaveService, useValue: save },
            { provide: FeatureGateService, useValue: gates },
            { provide: TranslationService, useValue: fakeTranslate },
            ...(realPad ? [] : [{ provide: LibGamepadService, useValue: new FakePad() }]),
            { provide: PmdAuthService, useValue: { isSignedIn: signedIn } },
            { provide: PlayerProfileService, useValue: profiles },
            { provide: FriendsService, useValue: friends },
            { provide: FriendMessagesService, useValue: messages },
            { provide: GuildMessagesService, useValue: guild },
            {
                provide: SceneService,
                useValue: {
                    currentScene: sceneNow,
                    getCurrentScene: () => ({ game: { canvas } }),
                },
            },
            {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: modalOpen,
                    hasOpenPanes: panes,
                    claimInput: (claim: DialogInputClaim) => {
                        claims.push(claim);
                        return () => claims.splice(claims.indexOf(claim), 1);
                    },
                    ignoreHeldCancel,
                    // PageOwnerService's pane: no dialog drives input here.
                    inputPane: () => null,
                    confirm,
                    open: () => ({ closed: new Subject() }),
                },
            },
            {
                provide: TouchDeviceService,
                useValue: { isTouchDevice: signal(touch), isPortraitTouch: signal(touch && portrait) },
            },
            // A phone held sideways is short (and so a phone): PhoneLayoutService's queries.
            new FakeMediaMatcher(
                short ? { [UI_SHORT_SCREEN_QUERY]: true, [UI_PHONE_LAYOUT_QUERY]: true } : {},
            ).provider(),
        ],
    });

    // The touch buttons on screen, whatever the last input was.
    if (touch) TestBed.inject(UiSettingsService).setOnScreenControls('always');
    const chat = TestBed.inject(ChatService);
    // Let the service's lazy EventBus import land INSIDE the test, or vitest
    // tears the environment down under it (see ChatService.busReady).
    await chat.busReady;
    const fixture = TestBed.createComponent(ChatWithDockHost);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    root.append(canvas);

    return {
        fixture,
        root,
        canvas,
        modalOpen,
        panes,
        claims,
        ignoreHeldCancel,
        signedIn,
        profiles,
        friends,
        messages,
        guild,
        confirm,
        hubMenu: TestBed.inject(HubMenuService),
        store: TestBed.inject(DungeonTurnStore),
        chat,
        session,
        save,
        gates,
        sceneNow,
        /**
         * The resting way in: the footer's field, or with no field (world
         * talk off, Team Talk off) the notice that says why. There is no
         * separate pill any more (owner 2026-11-06): the panel rests in
         * every scene and its footer opens the composer where it stands.
         */
        pill: () =>
            root.querySelector<HTMLElement>(
                '.chat-panel.resting .talk-input, .chat-panel.resting .talk-open',
            ),
        panel: () => root.querySelector<HTMLElement>('.chat-panel'),
        input: () => root.querySelector<HTMLInputElement>('.talk-input'),
        rows: () => Array.from(root.querySelectorAll<HTMLButtonElement>('.line')),
        /** What the field's `aria-describedby` says, each id resolved (a dangling one reads as MISSING). */
        fieldSays: () =>
            (root.querySelector('.talk-input')?.getAttribute('aria-describedby') ?? '')
                .split(' ')
                .filter(Boolean)
                .map(id => document.getElementById(id)?.textContent?.trim() ?? `MISSING ${id}`),
        /** The channel button (doc 84 §3.1), and the names on its open menu's rows. */
        channelBtn: () => root.querySelector<HTMLButtonElement>('.channel-btn'),
        channelRows,
        /** Open the channel menu and pick the row named by `key`, as a click does. */
        pickChannel(key: string) {
            root.querySelector<HTMLButtonElement>('.channel-btn')!.click();
            fixture.detectChanges();
            channelRow(key).click();
            fixture.detectChanges();
        },
        buttonLabels: () =>
            Array.from(root.querySelectorAll<HTMLButtonElement>('.chat-panel button')).map(b =>
                (b.textContent ?? '').trim(),
            ),
        detect: () => fixture.detectChanges(),
        /** A keydown the way a browser sends one: at the focused element. */
        press(key: string) {
            const target = (document.activeElement as HTMLElement | null) ?? document.body;
            target.dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
            );
            fixture.detectChanges();
        },
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('ChatWidgetComponent — the wait at the Pit’s gate (doc 97 §5.4)', () => {
    it('is a line of the town’s log beside what players say, read out once, and goes with the party', async () => {
        const ui = await setup();
        ui.session.join('QK7PW3');
        ui.session.peers.set([
            { peerId: 'a', name: 'Team Ember', badge: '🥉', md: 1 },
            { peerId: 'b', name: 'Team Tide', badge: '🥉', md: 2 },
        ]);
        ui.detect();
        const said = () => [...ui.root.querySelectorAll('.chat-log .message')].map(row => row.getAttribute('aria-label'));
        expect(said()).toEqual([expect.stringContaining('dungeon.log.party.move-wait')]);
        expect([...ui.root.querySelectorAll('[aria-live]')].some(live => live.textContent?.includes('dungeon.log.party.move-wait'))).toBe(true);

        ui.session.isActive.set(false);
        ui.session.peers.set([]);
        ui.detect();
        expect(said()).toEqual([]);
    });
});

describe('ChatWidgetComponent — finding chat without being told', () => {
    it('shows the pill in the hub with no party at all', async () => {
        // The regression: `visible` used to require session.isActive(), so a
        // solo player saw an EMPTY <app-chat-widget> and had no way to learn
        // chat existed (doc 23 §1's offline face says the opposite).
        const ui = await setup();
        expect(ui.session.isActive()).toBe(false);
        expect(ui.pill()).not.toBeNull();
        // ...and the name says what it needs while it is still shut.
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openNoParty');
    });

    it('names the log in words, not in an emoji alone', async () => {
        const ui = await setup();
        expect(ui.panel()?.querySelector('.log-title')?.textContent).toContain('story.chat.pill');
        expect(ui.panel()?.getAttribute('aria-label')).toBe('story.chat.title');
    });

    it('is not there at all until chat is on the Charter', async () => {
        // The gate is the Charter's chat row (guild induction, or Bronze
        // rank): a fresh save has no pill, no panel and no shortcut.
        const ui = await setup(Scenes.HubWorld, { chatRemembered: false });
        expect(ui.pill()).toBeNull();
        ui.press('Enter');
        expect(ui.panel()).toBeNull();

        // Remembered mid-visit (the induction just played): up, no reload.
        ui.gates.set('chat', true);
        ui.detect();
        expect(ui.pill()).not.toBeNull();
    });

    it('is there for anyone in a party, whatever their Charter row', async () => {
        // Owner report 2026-09-29: "The chat when pressing T doesn't open up
        // for the non host player." Play Together is ungated, so a friend on
        // a newer save joins the party with the row still forgotten (doc 51 §4).
        const ui = await setup(Scenes.HubWorld, { chatRemembered: false });
        expect(ui.pill()).toBeNull();

        ui.session.join('QK7PW3');
        ui.detect();
        expect(ui.pill()).not.toBeNull();

        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.panel()).not.toBeNull();
        expect(ui.input()).not.toBeNull();
    });

    it('stays out of the pre-game scenes', async () => {
        const ui = await setup(Scenes.MainMenu);
        expect(ui.pill()).toBeNull();
        expect(ui.panel()).toBeNull();
    });

    it('offers a Team Talk input the moment you are in a party — no opt-in step', async () => {
        // The other half of the regression: T1 put an "enable Team Talk"
        // button plus a confirm dialog between the player and the field, and
        // until they cleared it their teammates' text was dropped on receive.
        const ui = await setup();
        ui.session.join('QK7PW3');
        ui.detect();
        ui.pill()?.click();
        ui.detect();

        expect(ui.chat.teamTalkOn()).toBe(true);
        expect(ui.input()).not.toBeNull();
        expect(ui.buttonLabels()).not.toContain('story.chat.teamtalk.enable');
    });

    it('teaches the shortcut on the title\'s tooltip and in the field\'s description, never in a bubble over the log', async () => {
        // Owner playtest 2026-11-14: the "Press T or Enter to chat" line
        // "is not helpful and just wastes space", so it is not a line; and
        // the info button that held it is gone (owner 2026-12-26). On the
        // field its tooltip covered the log all the time (owner 2026-12-29).
        const ui = await setup();
        const title = () => ui.root.querySelector<HTMLElement>('.log-title')!;
        expect(tooltipText(title())).toContain('story.chat.hintToggleEnter');
        expect(title().tabIndex, 'no tab stop before the field').toBe(-1);
        expect(ui.fieldSays().join(' ')).toContain('story.chat.hintToggleEnter');
        expect(tooltipText(ui.input())).toBeNull();
        ui.pill()?.click();
        ui.detect();
        expect(ui.fieldSays()).toContain('story.chat.hintToggleEnter');
        ui.press('Escape');
        expect(ui.fieldSays().join(' '), 'and at rest again').toContain('story.chat.hintToggleEnter');
        expect(tooltipText(ui.input())).toBeNull();
        expect(ui.root.querySelector('.help-btn')).toBeNull();
    });
});

/**
 * W7a, owner 2026-09-15: "you should be able to create chat bubbles even if
 * you are alone and not in a party. Team Talk can just include talking to
 * yourself. Makes the world feel more lively when playing alone."
 *
 * So the field is LIVE solo. The 2026-09-14 pass rendered it disabled with
 * "Team Talk needs a party" — that was the rule then, and these tests are its
 * replacement, not its deletion: the solo copy still has to say that nobody
 * else can hear you (doc 23 §7). The way out was a Play Together button here
 * until 2026-12-26; it is the square's and the Set Out window's.
 */
describe('ChatWidgetComponent — solo talks to itself', () => {
    it('renders a LIVE Team Talk field with no party at all', async () => {
        const ui = await setup();
        ui.pill()?.click();
        ui.detect();

        const input = ui.input();
        expect(input, 'an absent input reads as broken').not.toBeNull();
        expect(input?.disabled, 'solo Team Talk is a real field now').toBe(false);
        expect(input?.getAttribute('aria-disabled')).toBeNull();
        // The label names who hears it BEFORE anything is typed...
        expect(input?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholderSolo');
        // ...and the caveat resolves to a real element, not a dangling id.
        expect(ui.fieldSays()).toEqual(['story.chat.soloHint', 'story.chat.hintToggleEnter']);
    });

    it('a solo line lands in the log and nothing goes on the wire', async () => {
        const ui = await setup();
        ui.pill()?.click();
        ui.detect();

        const input = ui.input()!;
        input.value = 'anybody out there';
        input.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
        ui.detect();

        expect(ui.chat.entries().map(e => e.text)).toEqual(['anybody out there']);
        expect(ui.session.sent, 'no party → no peers → no send').toEqual([]);
        expect(input.value, 'a sent field clears itself').toBe('');
    });

    it('carries the one-liner on the pill, before it is opened at all', async () => {
        const ui = await setup();
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openNoParty');
        expect(tooltipText(ui.root.querySelector('.log-title'))).toContain('story.chat.solo');
    });

    it('sends `/` straight to the field, solo included', async () => {
        const ui = await setup();
        ui.press('/');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.input());
    });

    it('swaps the copy — and drops the solo scaffolding — in a party', async () => {
        const ui = await setup();
        ui.session.join('QK7PW3');
        ui.detect();
        ui.pill()?.click();
        ui.detect();

        const input = ui.input();
        expect(input?.disabled).toBe(false);
        expect(input?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholder');
        expect(ui.fieldSays(), 'the solo line is gone').toEqual(['story.chat.hintToggleEnter']);
        expect(ui.pill()).toBeNull(); // composing; check the resting label on close
        ui.press('Escape');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.open');
    });
});

/**
 * Four states, one question — who hears a line said now (doc 50 §7a.4,
 * §10.4 A). Solo keeps the owner's talking-to-yourself field; the world with
 * no party has Quick Chat and emotes for strangers and NO free-text field;
 * a party gets the field, labelled as reaching the party.
 */
describe('ChatWidgetComponent — the input matches who can hear it', () => {
    async function openIn(state: 'solo' | 'world' | 'party' | 'worldParty') {
        const ui = await setup();
        if (state === 'world' || state === 'worldParty') ui.session.enterWorld();
        if (state === 'party' || state === 'worldParty') ui.session.join('QK7PW3');
        ui.detect();
        return ui;
    }

    it('solo: a live field that says nobody else hears it', async () => {
        const ui = await openIn('solo');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openNoParty');
        ui.pill()?.click();
        ui.detect();
        expect(ui.input()?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholderSolo');
        expect(ui.root.querySelector('.empty')?.textContent?.trim()).toBe('story.chat.emptySolo');
        expect(ui.root.querySelector('.world-notice')).toBeNull();
    });

    it('world talk off, no party: no Team Talk field, and a line saying what does reach', async () => {
        worldTalk(false);
        const ui = await openIn('world');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openWorld');
        expect(tooltipText(ui.root.querySelector('.log-title'))).toContain('story.chat.world');
        expect(tooltipText(ui.pill())).toBeNull();
        expect(document.getElementById(ui.pill()!.getAttribute('aria-describedby')!)?.textContent).toContain('story.chat.world');
        ui.pill()?.click();
        ui.detect();

        expect(ui.input(), 'free text needs a party (§10.4 A)').toBeNull();
        expect(ui.buttonLabels()).not.toContain('story.chat.keyboard.title');
        expect(ui.root.querySelector('.world-notice')?.textContent?.trim()).toBe('story.chat.world');
        expect(ui.root.querySelector('.empty')?.textContent?.trim()).toBe('story.chat.emptyWorld');
        // Quick Chat is still one button away.
        expect(ui.buttonLabels()).toContain('story.chat.quick');
    });

    it('world talk off, no party: Team Talk switched off still shows the world line, not the settings one', async () => {
        worldTalk(false);
        const ui = await openIn('world');
        await ui.chat.setTeamTalkOn(false);
        ui.pill()?.click();
        ui.detect();
        expect(ui.root.querySelector('.world-notice')).not.toBeNull();
        expect(ui.root.querySelector('.off-notice')).toBeNull();
    });

    it('party: the field, labelled as reaching the party', async () => {
        const ui = await openIn('party');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.open');
        ui.pill()?.click();
        ui.detect();
        const input = ui.input();
        expect(input?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholder');
        expect(input?.getAttribute('aria-label')).toBe('story.chat.teamtalk.placeholder');
        expect(ui.root.querySelector('.empty')?.textContent?.trim()).toBe('story.chat.empty');
    });

    it('world talk off, world and party: the field is back, and the empty log says who hears which', async () => {
        worldTalk(false);
        const ui = await openIn('worldParty');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.open');
        ui.pill()?.click();
        ui.detect();
        expect(ui.input()?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholder');
        expect(ui.fieldSays()).toEqual(['story.chat.hintToggleEnter']);
        expect(ui.root.querySelector('.world-notice')).toBeNull();
        expect(ui.root.querySelector('.empty')?.textContent?.trim()).toBe(
            'story.chat.emptyWorldParty',
        );
    });

    it('world talk, no party: the field is up and says everyone here reads it (owner 2026-10-21)', async () => {
        worldTalk(true);
        const ui = await openIn('world');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openWorldTalk');
        expect(tooltipText(ui.root.querySelector('.log-title'))).toContain('story.chat.worldTalk');
        ui.pill()?.click();
        ui.detect();
        expect(ui.input()?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholderWorld');
        expect(ui.input()?.getAttribute('aria-label')).toBe('story.chat.teamtalk.placeholderWorld');
        expect(ui.root.querySelector('.world-notice')).toBeNull();
        expect(ui.root.querySelector('.empty')?.textContent?.trim()).toBe('story.chat.emptyWorldTalk');
    });

    it('world talk, world and party: the field reaches everyone here, and says so', async () => {
        worldTalk(true);
        const ui = await openIn('worldParty');
        ui.pill()?.click();
        ui.detect();
        expect(ui.input()?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholderWorld');
        expect(ui.root.querySelector('.empty')?.textContent?.trim()).toBe(
            'story.chat.emptyWorldPartyTalk',
        );
    });

    it.each(['solo', 'world', 'party'] as const)('%s: one room, so no channel button', async state => {
        const ui = await openIn(state);
        ui.pill()?.click();
        ui.detect();
        expect(ui.channelBtn()).toBeNull();
    });

    it('world and party: one button with the channel in use, and a menu that says who hears each', async () => {
        worldTalk(true);
        const ui = await openIn('worldParty');
        const button = ui.channelBtn()!;
        expect(button.tabIndex, 'resting: a tab stop too (owner 2026-12-09)').toBe(0);
        expect(button.textContent?.trim()).toBe('story.chat.channel.nameTown');
        expect(tooltipText(button)).toBe('story.chat.channel.nowTown');

        ui.pill()?.click();
        ui.detect();
        expect(ui.channelBtn()!.getAttribute('aria-haspopup')).toBe('listbox');
        expect(ui.channelBtn()!.getAttribute('aria-expanded')).toBe('false');
        expect(ui.channelRows()).toEqual([]);
        ui.channelBtn()!.click();
        ui.detect();
        expect(ui.channelBtn()!.getAttribute('aria-expanded')).toBe('true');
        const menu = document.getElementById(ui.channelBtn()!.getAttribute('aria-controls')!)!;
        expect(menu.closest('.cdk-overlay-container'), 'over the game, clear of the panel').not.toBeNull();
        expect(menu.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('story.chat.channel.label');
        expect(ui.channelRows().map(row => [row.querySelector('.name')?.textContent, row.querySelector('.who')?.textContent])).toEqual([
            ['story.chat.channel.nameTeam', 'story.chat.channel.nowTeam'],
            ['story.chat.channel.nameTown', 'story.chat.channel.nowTown'],
        ]);
        expect(ui.channelRows().map(row => row.getAttribute('aria-selected'))).toEqual(['false', 'true']);

        ui.channelRows()[0].click();
        ui.detect();
        expect(ui.channelRows(), 'a pick shuts it').toEqual([]);
        expect(ui.chat.channel()).toBe('team');
        expect(ui.channelBtn()?.textContent?.trim()).toBe('story.chat.channel.nameTeam');
        expect(ui.root.querySelector('[role="status"]')?.textContent?.trim()).toBe('story.chat.channel.nowTeam');
        // The field and the empty log say the party alone hears it now.
        expect(ui.input()?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholder');
        expect(ui.root.querySelector('.empty')?.textContent?.trim()).toBe('story.chat.emptyTeamChannel');

        // A line typed now goes to the party only.
        ui.input()!.value = 'just us';
        ui.input()!.dispatchEvent(new Event('input'));
        ui.input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        ui.detect();
        expect(ui.session.sent).toEqual([expect.objectContaining({ k: 't', t: 'just us', c: 'p' })]);
    });

    it('the channel button is its name alone: the fold arrow beside it is the head\'s one chevron', async () => {
        worldTalk(true);
        const ui = await openIn('worldParty');
        for (const open of [false, true]) {
            if (open) {
                ui.channelBtn()!.click();
                ui.detect();
            }
            const button = ui.channelBtn()!;
            expect(button.querySelector('app-hud-icon, lib-game-count'), 'no icon, the menu shut or open').toBeNull();
            // Its words are its whole accessible name (2.5.3), and it still says it opens a list.
            expect(button.textContent?.trim()).toBe('story.chat.channel.nameTown');
            expect(button.hasAttribute('aria-label')).toBe(false);
            expect(button.getAttribute('aria-haspopup')).toBe('listbox');
            expect(button.getAttribute('aria-expanded')).toBe(String(open));
            expect(ui.channelRows()).toHaveLength(open ? 2 : 0);
            expect(ui.root.querySelectorAll('.log-head .log-fold app-hud-icon')).toHaveLength(1);
        }
    });

    it('names the channels as chats, but a line keeps its one word', () => {
        expect(['nameTeam', 'nameTown', 'friends', 'nameGuild'].map(key => enText(`story.chat.channel.${key}`))).toEqual([
            'Team chat',
            'Town chat',
            'Friends',
            'Guild chat',
        ]);
        expect(['team', 'town', 'guild'].map(key => enText(`story.chat.channel.${key}`))).toEqual(['Team', 'Town', 'Guild']);
    });

    it('every line says its channel, in the row and in its name', async () => {
        worldTalk(true);
        const ui = await openIn('worldParty');
        ui.session.peers.set([{ peerId: 'p-mate', name: 'Team Ember', badge: '⚪' }]);
        ui.detect();
        ui.session.onChat?.({ k: 't', p: '', t: 'just us', ts: 1, seq: 0, c: 'p' }, 'p-mate');
        ui.detect();

        const row = ui.rows()[0];
        const tag = row.querySelector('.channel');
        expect(tag?.textContent?.trim()).toBe('story.chat.channel.team');
        expect(tag?.getAttribute('data-channel')).toBe('team');
        expect(row.getAttribute('aria-label')).toMatch(/^story\.chat\.channel\.team · /);
        expect(ui.root.querySelector('[role="status"]')?.textContent).toBe('story.chat.channel.team · Team Ember: just us');
    });
});

describe('ChatWidgetComponent — keyboard round trip (WCAG 2.1.1 / 2.4.3)', () => {
    it('Y opens, Esc closes, and focus returns to the game canvas', async () => {
        const ui = await setup();
        ui.press('y');
        expect(ui.chat.panelOpen()).toBe(true);

        // Opening is immediately ready to type.
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.input());

        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.panel()?.classList).toContain('resting');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.canvas);
    });

    it('the gamepad SELECT/RB/B actions are registered', async () => {
        await setup();
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        expect([...pad.registered.keys()]).toEqual(['chatToggle', 'chatQuickWheel', 'chatClose']);
    });

    it('a held RB opens Quick Chat once: the cursor stays where the player moved it', async () => {
        const ui = await setup(Scenes.HubWorld, { realPad: true });
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();
        const rows = () => Array.from(ui.root.querySelectorAll<HTMLElement>('.quick-menu .lib-game-menu-item'));
        const at = () => rows().findIndex(row => row.classList.contains('active'));
        const seen: number[] = [];
        const pad = TestBed.inject(LibGamepadService);
        holdPadButton(pad, LibGamepadButton.RB, () => {
            ui.detect();
            if (seen.length === 0) {
                expect(at()).toBe(0);
                pad.setVirtualButton(LibGamepadButton.DPAD_DOWN, true);
                pad.setVirtualButton(LibGamepadButton.DPAD_DOWN, false);
                ui.detect();
            }
            seen.push(at());
        });
        expect(new Set(seen)).toEqual(new Set([1]));
    });

    it('a held B closes the Quick Chat list and not the panel behind it; the next B closes the panel', async () => {
        const ui = await setup(Scenes.HubWorld, { realPad: true });
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();
        const pad = TestBed.inject(LibGamepadService);
        const list = () => ui.root.querySelector('.quick-menu');
        holdPadButton(pad, LibGamepadButton.RB, ui.detect);
        expect(list()).not.toBeNull();
        holdPadButton(pad, LibGamepadButton.B, ui.detect);
        expect(list()).toBeNull();
        expect(ui.chat.panelOpen()).toBe(true);
        holdPadButton(pad, LibGamepadButton.B, ui.detect);
        expect(ui.chat.panelOpen()).toBe(false);
    });
});

describe('ChatWidgetComponent — an arrival you can hear', () => {
    it('announces a peer line that lands while the panel is shut', async () => {
        const ui = await setup();
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();

        ui.session.onChat?.({ k: 't', p: '', t: 'on my way', ts: 1000, seq: 0 }, 'peer-a');
        ui.detect();

        const status = (ui.fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
        expect(status?.textContent).toContain('Team Ember');
        expect(status?.textContent).toContain('on my way');
        expect(ui.chat.unread()).toBe(1);
    });
});

/**
 * A press on another player's line opens its actions menu (owner 2026-12-10,
 * epic #84): View profile, Add friend, Mute and Report, each only where it
 * can act. It replaced the row that WAS a mute toggle, with Report beside it,
 * which a thumb on a phone hit by accident.
 */
describe('ChatWidgetComponent — a line’s actions menu', () => {
    async function strangerSaid(text: string) {
        worldTalk(true);
        const ui = await setup();
        ui.session.enterWorld();
        ui.session.worldRoster.set([{ id: 'w-stranger', alias: 'Brave Lotad', room: 'hub' }]);
        ui.detect();
        ui.session.onChat?.({ k: 't', p: '', t: text, ts: 1000, seq: 0 }, 'w-stranger', 'world');
        ui.detect();
        const menu = () => ui.root.querySelector<HTMLElement>('app-chat-line-actions');
        const items = () =>
            Array.from(ui.root.querySelectorAll<HTMLButtonElement>('app-chat-line-actions .lib-game-menu-item'));
        const labels = () => items().map(item => item.textContent?.trim());
        const item = (label: string) => items().find(button => button.textContent?.trim() === label)!;
        const status = () => ui.root.querySelector('[role="status"]')?.textContent?.trim();
        /** Compose, then press the stranger's first row. */
        const openMenu = () => {
            ui.chat.panelOpen.set(true);
            ui.detect();
            ui.rows()[0].click();
            ui.detect();
        };
        return { ...ui, menu, items, labels, item, status, openMenu };
    }

    it('opens from the row only while composing, and the row says so', async () => {
        const ui = await strangerSaid('you are bad');
        expect(ui.rows()[0].disabled).toBe(true);
        expect(ui.rows()[0].getAttribute('aria-label')).not.toContain('story.chat.actions.open');

        ui.chat.panelOpen.set(true);
        ui.detect();
        expect(ui.rows()[0].getAttribute('aria-label')).toContain('story.chat.actions.open');
        ui.rows()[0].click();
        ui.detect();
        expect(ui.menu()).not.toBeNull();
        // The menu stands where the transcript was, the line it is about above it.
        expect(ui.root.querySelector('[role="log"]')).toBeNull();
        expect(ui.menu()!.textContent).toContain('Brave Lotad');
        expect(ui.menu()!.textContent).toContain('you are bad');
        // Nothing happened to anyone just by opening it.
        expect(ui.chat.isMuted('Brave Lotad')).toBe(false);
        expect(ui.session.reports).toEqual([]);
    });

    it('offers Mute and Report on a stranger’s typed line, and no profile or friend it cannot reach', async () => {
        const ui = await strangerSaid('you are bad');
        ui.openMenu();
        expect(ui.labels()).toEqual(['story.chat.actions.mute', 'story.chat.actions.report']);
    });

    it('mutes from the menu, says so, and the row turns into Unmute', async () => {
        const ui = await strangerSaid('you are bad');
        ui.openMenu();
        ui.item('story.chat.actions.mute').click();
        ui.detect();
        expect(ui.chat.isMuted('Brave Lotad')).toBe(true);
        expect(ui.status()).toBe('story.chat.actions.muted');
        expect(ui.labels()).toContain('story.chat.actions.unmute');
        ui.item('story.chat.actions.unmute').click();
        ui.detect();
        expect(ui.chat.isMuted('Brave Lotad')).toBe(false);
    });

    it('reports the line and says Reported locally, since the relay never answers', async () => {
        const ui = await strangerSaid('you are bad');
        ui.openMenu();
        ui.item('story.chat.actions.report').click();
        ui.detect();
        expect(ui.session.reports).toEqual([{ peer: 'w-stranger', line: 'you are bad' }]);
        expect(ui.status()).toBe('story.chat.reportedAnnounce');
        const reported = ui.item('story.chat.reported');
        // Refused, not disabled: still focusable, and a press says why.
        expect(reported.getAttribute('aria-disabled')).toBe('true');
        reported.click();
        ui.detect();
        expect(ui.session.reports).toHaveLength(1);
        expect(ui.status()).toBe('story.chat.reportedLabel');
    });

    it('offers no Report on Quick Chat, and our own line opens nothing', async () => {
        const ui = await strangerSaid('you are bad');
        ui.session.onChat?.({ k: 'q', p: baseQuickChatIds()[0], t: '', ts: 1001, seq: 1 }, 'w-stranger', 'world');
        ui.chat.sendTeamTalk('hello');
        ui.chat.panelOpen.set(true);
        ui.detect();
        expect(ui.rows()).toHaveLength(3);
        const own = ui.rows().find(row => row.classList.contains('self'))!;
        expect(own.disabled).toBe(true);
        const quick = ui.rows().find(row => !row.classList.contains('self') && !row.textContent?.includes('you are bad'))!;
        quick.click();
        ui.detect();
        expect(ui.labels()).toEqual(['story.chat.actions.mute']);
    });

    it('goes back to the line on Escape or Back, and Escape again closes chat', async () => {
        const ui = await strangerSaid('you are bad');
        ui.openMenu();
        await ui.fixture.whenStable();
        // The menu takes focus, so Escape reaches it through the panel.
        expect(ui.menu()!.contains(document.activeElement)).toBe(true);
        ui.press('Escape');
        expect(ui.menu()).toBeNull();
        expect(ui.chat.panelOpen()).toBe(true);
        await ui.fixture.whenStable();
        expect(document.activeElement).toBe(ui.rows()[0]);

        ui.rows()[0].click();
        ui.detect();
        ui.root.querySelector<HTMLButtonElement>('.actions-back')!.click();
        ui.detect();
        expect(ui.menu()).toBeNull();
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('a held Escape goes back to the line and no further', async () => {
        const ui = await strangerSaid('you are bad');
        ui.openMenu();
        await ui.fixture.whenStable();
        ui.press('Escape');
        await ui.fixture.whenStable();
        const held = new KeyboardEvent('keydown', { key: 'Escape', repeat: true, bubbles: true, cancelable: true });
        document.activeElement!.dispatchEvent(held);
        ui.detect();
        expect(held.defaultPrevented).toBe(true);
        expect(ui.chat.panelOpen()).toBe(true);
        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('leaves B to the menu while it is up: the pad’s close does not shut chat under it', async () => {
        const ui = await strangerSaid('you are bad');
        ui.openMenu();
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.B);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('View profile puts up the card on the map and hands it the player', async () => {
        const ui = await strangerSaid('you are bad');
        const opened: string[] = [];
        ui.hubMenu.setPeerCardOpener({
            has: peerId => peerId === 'w-stranger',
            open: peerId => (opened.push(peerId), true),
        });
        ui.openMenu();
        expect(ui.labels()[0]).toBe('story.chat.actions.viewProfile');
        ui.item('story.chat.actions.viewProfile').click();
        ui.detect();
        expect(opened).toEqual(['w-stranger']);
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.menu()).toBeNull();
    });

    it('Add friend, signed in: asks for the card, then sends the request with its token', async () => {
        const ui = await strangerSaid('you are bad');
        ui.signedIn.set(true);
        ui.profiles.result = {
            ok: true,
            relation: 'none',
            requestId: null,
            token: 'tok-1',
        } as unknown as WorldPeerProfileResult;
        ui.openMenu();
        expect(ui.labels()).toEqual([
            'story.chat.actions.addFriend',
            'story.chat.actions.mute',
            'story.chat.actions.report',
        ]);
        ui.item('story.chat.actions.addFriend').click();
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(ui.profiles.loads).toEqual(['w-stranger']);
        expect(ui.friends.sent).toEqual(['tok-1']);
        expect(ui.profiles.forgotten).toEqual(['w-stranger']);
        expect(ui.status()).toBe('story.chat.actions.friendSent');
    });

    it('Add friend says where we already stand rather than sending again', async () => {
        const ui = await strangerSaid('you are bad');
        ui.signedIn.set(true);
        ui.profiles.result = { ok: true, relation: 'friend', requestId: null, token: 't' } as unknown as WorldPeerProfileResult;
        ui.openMenu();
        ui.item('story.chat.actions.addFriend').click();
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(ui.friends.sent).toEqual([]);
        expect(ui.status()).toBe('story.friends.outcome.already-friends');
    });
});

describe('ChatWidgetComponent — typing and shared dungeon log', () => {
    it('click and T focus the labelled input and capture input before rendering', async () => {
        const ui = await setup();
        ui.pill()!.click();
        expect(ui.chat.inputCaptured()).toBe(true);
        ui.detect();
        await ui.fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve));
        expect(document.activeElement).toBe(ui.input());
        expect(ui.input()!.getAttribute('aria-label')).toBeTruthy();

        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
        await new Promise(resolve => setTimeout(resolve));
        ui.press('T');
        await new Promise(resolve => setTimeout(resolve));
        expect(document.activeElement).toBe(ui.input());
    });

    it('does not open from another text field, editable region, modal, or modified shortcut', async () => {
        const ui = await setup();
        for (const tag of ['input', 'textarea', 'select', 'div']) {
            const field = document.createElement(tag);
            if (tag === 'div') Object.defineProperty(field, 'isContentEditable', { value: true });
            document.body.append(field);
            onTestFinished(() => field.remove());
            field.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }));
            expect(ui.chat.panelOpen(), tag).toBe(false);
            field.remove();
        }
        ui.modalOpen.set(true);
        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(false);
        ui.modalOpen.set(false);
        for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'isComposing', 'repeat']) {
            document.body.dispatchEvent(
                new KeyboardEvent('keydown', {
                    key: 't',
                    bubbles: true,
                    [modifier]: true,
                }),
            );
            expect(ui.chat.panelOpen(), modifier).toBe(false);
        }
        ui.store.setGroundMenuOpen(true);
        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('never steals focus if a dialog opens before the input renders', async () => {
        const ui = await setup();
        ui.press('t');
        ui.modalOpen.set(true);
        const dialogField = document.createElement('input');
        document.body.append(dialogField);
        onTestFinished(() => dialogField.remove());
        dialogField.focus();
        await new Promise(resolve => setTimeout(resolve));
        expect(document.activeElement).toBe(dialogField);
    });

    it('keeps typing and panel navigation away from document/game handlers, but releases keyup', async () => {
        const ui = await setup();
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        const gameKey = vi.fn();
        const gameKeyUp = vi.fn();
        window.addEventListener('keydown', gameKey);
        window.addEventListener('keyup', gameKeyUp);
        try {
            for (const key of ['w', 'a', 's', 'd', ' ', 'ArrowUp', 'p', 't', 'Enter'])
                ui.press(key);
            expect(gameKey).not.toHaveBeenCalled();
            ui.input()!.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true }));
            expect(gameKeyUp).toHaveBeenCalledTimes(1);
            // Tab stays native, including when focus moves off the text field.
            const button = ui.root.querySelector<HTMLButtonElement>('.send-btn')!;
            button.focus();
            const clockWhileBrowsing = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 201);
            try {
                expect(ui.chat.inputCaptured()).toBe(true);
            } finally {
                clockWhileBrowsing.mockRestore();
            }
            const tab = new KeyboardEvent('keydown', {
                key: 'Tab',
                bubbles: true,
                cancelable: true,
            });
            button.dispatchEvent(tab);
            expect(tab.defaultPrevented).toBe(false);
            // The grace is 200 ms of Date.now(): freeze the clock across the
            // closing key so a busy box (2026-10-05, load ~58) cannot spend
            // the grace between the key and the check, then step past it.
            const at = Date.now();
            const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
            try {
                ui.press('Escape');
                expect(ui.chat.panelOpen()).toBe(false);
                expect(gameKey).not.toHaveBeenCalled();
                expect(ui.chat.inputCaptured(), 'closing key has a grace period').toBe(true);
                clock.mockReturnValue(at + 201);
                expect(ui.chat.inputCaptured(), 'gameplay resumes after the closing key').toBe(
                    false,
                );
            } finally {
                clock.mockRestore();
            }
        } finally {
            window.removeEventListener('keydown', gameKey);
            window.removeEventListener('keyup', gameKeyUp);
        }
    });

    it('does not send an IME composition confirmation as a chat message', async () => {
        const ui = await setup();
        ui.press('t');
        ui.input()!.value = 'こんにちは';
        ui.input()!.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Enter',
                isComposing: true,
                bubbles: true,
                cancelable: true,
            }),
        );
        expect(ui.chat.entries()).toEqual([]);
        expect(ui.input()!.value).toBe('こんにちは');
    });

    it("prints the April Fools' words on April 1, in the ordinary line's tone (doc 99)", async () => {
        const ui = await setup(Scenes.Dungeon);
        const today = vi.spyOn(TestBed.inject(GAME_CLOCK), 'gameDay').mockReturnValue('2027-04-01');
        ui.store.startDungeon();
        ui.store.addMessage('dungeon.log.floor.reinforcement');
        ui.detect();
        const line = ui.root.querySelector('.message');
        expect(line?.getAttribute('aria-label')).toBe('dungeon.log.floor.reinforcement-april-fools');
        expect(line?.textContent?.trim()).toBe('dungeon.log.floor.reinforcement-april-fools');
        expect(line?.getAttribute('data-tone')).toBe('danger');
        expect(ui.store.messages().map(message => message.key)).toEqual(['dungeon.log.floor.reinforcement']);
        today.mockRestore();
    });

    it('prints combat and chat into one quiet log, with the same panel surviving Escape', async () => {
        const ui = await setup(Scenes.Dungeon);
        ui.store.startDungeon();
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        const panel = ui.panel();
        expect(ui.root.querySelectorAll('[role="log"]')).toHaveLength(1);
        expect(panel?.textContent).toContain('Pikachu used Thunder Shock!');
        // The line is NAMED by its own text (what the retired status e2e
        // located a poison line by), not by a generic "message" label.
        expect(ui.root.querySelector('.message')?.getAttribute('aria-label')).toBe(
            'Pikachu used Thunder Shock!',
        );
        // The footer is the chat input (owner 2026-11-03), read-only at rest.
        expect(ui.input()?.readOnly).toBe(true);
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        expect(document.activeElement).toBe(ui.input());
        ui.input()!.value = 'Nice hit!';
        ui.press('Enter');
        ui.store.addMessage('The foe fainted.');
        ui.detect();
        const lines = [...ui.root.querySelectorAll('.message, .line')].map(el => el.textContent);
        expect(lines).toHaveLength(3);
        expect(lines[0]).toContain('Thunder Shock');
        expect(lines[1]).toContain('Nice hit!');
        expect(lines[2]).toContain('The foe fainted.');
        expect(ui.root.querySelector('[role="log"]')?.getAttribute('aria-live')).toBe('off');
        expect(ui.root.querySelector('[role="status"]')?.textContent).toBe('');
        ui.press('Escape');
        expect(ui.input()?.readOnly).toBe(true);
        // Back to the resting transcript in the HUD dock: on a floor the
        // panel never leaves it (owner 2026-11-03), so it is the same one.
        expect(ui.panel()).toBe(panel);
        expect(ui.panel()?.classList).toContain('resting');
        expect(ui.panel()?.classList).toContain('in-dock');
        expect(ui.panel()?.closest('app-hud-dock')).not.toBeNull();
        expect(ui.panel()?.textContent).toContain('The foe fainted.');
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('captures gameplay while reading the collapsed dungeon log and T starts typing there', async () => {
        const ui = await setup(Scenes.Dungeon);
        ui.store.startDungeon();
        ui.store.addMessage('A readable combat line');
        ui.detect();
        const log = ui.root.querySelector<HTMLElement>('[role="log"]')!;
        log.focus();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.chat.inputCaptured()).toBe(true);
        const gameKey = vi.fn();
        window.addEventListener('keydown', gameKey);
        try {
            ui.press('ArrowUp');
            expect(gameKey).not.toHaveBeenCalled();
            ui.press('t');
            await new Promise(resolve => setTimeout(resolve));
            expect(document.activeElement).toBe(ui.input());
        } finally {
            window.removeEventListener('keydown', gameKey);
        }
    });

    it('SELECT focuses the character picker, B closes, and a modal blocks the pad shortcut', async () => {
        const ui = await setup();
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.SELECT);
        ui.detect();
        await ui.fixture.whenStable();
        expect(document.activeElement).toBe(ui.root.querySelector('app-chat-keyboard button'));
        expect(ui.input()!.readOnly).toBe(true);
        pad.press(LibGamepadButton.SELECT); // service auto-repeat must not toggle closed
        expect(ui.chat.panelOpen()).toBe(true);
        pad.release(LibGamepadButton.SELECT);
        pad.events.next({ type: 'down', action: 'chatClose', device: LibGamepadInputDevice.GAMEPAD });
        ui.detect();
        await new Promise(resolve => setTimeout(resolve));
        expect(document.activeElement).toBe(ui.canvas);
        ui.modalOpen.set(true);
        pad.events.next({ type: 'down', action: 'chatToggle', device: LibGamepadInputDevice.GAMEPAD });
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('declares when its SELECT toggle is live, for the report shortcut that shares it', async () => {
        const ui = await setup();
        expect(ui.chat.selectToggleLive()).toBe(true);
        ui.modalOpen.set(true);
        ui.detect();
        expect(ui.chat.selectToggleLive()).toBe(false);
        ui.modalOpen.set(false);
        ui.sceneNow.set({ scene: { key: Scenes.MainMenu } });
        ui.detect();
        expect(ui.chat.selectToggleLive()).toBe(false);
    });

    it('falls back to the named panel when Team Talk is disabled', async () => {
        const ui = await setup();
        await ui.chat.setTeamTalkOn(false);
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        expect(ui.input()).toBeNull();
        expect(document.activeElement).toBe(ui.panel());
        expect(ui.chat.inputCaptured()).toBe(true);
        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('releases capture and cancels pending focus when the widget disappears', async () => {
        const ui = await setup();
        ui.press('t');
        ui.sceneNow.set({ scene: { key: Scenes.MainMenu } });
        ui.detect();
        await new Promise(resolve => setTimeout(resolve));
        expect(ui.panel()).toBeNull();
        expect(ui.chat.panelOpen()).toBe(false);
    });
});

describe('ChatWidgetComponent — on-screen text entry', () => {
    async function picker() {
        const ui = await setup();
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        async function tap(button: number) {
            pad.press(button);
            pad.release(button);
            ui.detect();
            await ui.fixture.whenStable();
        }
        await tap(LibGamepadButton.SELECT);
        async function edit(key: string) {
            ui.root.querySelector<HTMLButtonElement>(`[data-edit-key="${key}"]`)!.click();
            ui.detect();
            await ui.fixture.whenStable();
        }
        return { ...ui, pad, tap, edit };
    }

    it('composes and sends through the real chat service using only pad buttons and stick', async () => {
        const ui = await picker();
        expect(ui.chat.inputCaptured()).toBe(true);
        expect(ui.pad.registered.get('chatToggle')).toEqual([LibGamepadButton.SELECT]);
        await ui.tap(LibGamepadButton.A); // a
        await ui.tap(LibGamepadButton.DPAD_RIGHT);
        await ui.tap(LibGamepadButton.A); // b
        ui.pad.sticks.next({ leftStick: { x: 0, y: 1 } });
        ui.detect();
        await ui.fixture.whenStable();
        await ui.tap(LibGamepadButton.A); // h
        expect(ui.input()!.value).toBe('abh');
        // Finish by navigating to the Send key, with no pointer or typing.
        for (let row = 0; row < 6; row++) await ui.tap(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement?.getAttribute('data-edit-key')).toBe('send');
        await ui.tap(LibGamepadButton.A);
        expect(ui.chat.entries().map(entry => entry.text)).toEqual(['abh']);
        expect(ui.input()!.value).toBe('');
        await ui.tap(LibGamepadButton.B);
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.root.querySelector('app-chat-keyboard')).toBeNull();
        expect(ui.pad.registered.has('chatKeyPick')).toBe(false);
    });

    it('offers touch editing keys, retains drafts between input methods, and respects length and throttling', async () => {
        const ui = await picker();
        await ui.edit('shift');
        expect(ui.root.querySelector('app-chat-keyboard button')!.textContent).toBe('A');
        ui.root.querySelector<HTMLButtonElement>('app-chat-keyboard button')!.click();
        await ui.edit('space');
        await ui.edit('symbols');
        ui.root.querySelector<HTMLButtonElement>('app-chat-keyboard button')!.click();
        ui.detect();
        expect(ui.input()!.value).toBe('A .');
        await ui.edit('backspace');
        expect(ui.input()!.value).toBe('A ');
        ui.root.querySelector<HTMLButtonElement>('.keyboard-toggle')!.click();
        ui.detect();
        await ui.fixture.whenStable();
        expect(ui.input()!.readOnly).toBe(false);
        expect(ui.input()!.value).toBe('A ');
        ui.input()!.value = 'x'.repeat(ui.input()!.maxLength);
        ui.input()!.dispatchEvent(new Event('input', { bubbles: true }));
        ui.root.querySelector<HTMLButtonElement>('.keyboard-toggle')!.click();
        ui.detect();
        await ui.fixture.whenStable();
        await ui.tap(LibGamepadButton.A);
        expect(ui.input()!.value).toHaveLength(ui.input()!.maxLength);
        await ui.edit('send');
        expect(ui.chat.entries()).toHaveLength(1);
        await ui.tap(LibGamepadButton.A); // focused Send still; move to a character below
        ui.root.querySelector<HTMLButtonElement>('app-chat-keyboard button')!.click();
        ui.detect();
        const draft = ui.input()!.value;
        const refusal = vi.spyOn(ui.chat, 'sendTeamTalk').mockReturnValue(false);
        await ui.edit('send');
        expect(ui.input()!.value).toBe(draft);
        refusal.mockRestore();
        await ui.tap(LibGamepadButton.B);
        await ui.tap(LibGamepadButton.SELECT);
        expect(ui.input()!.value).toBe(draft);
    });

    it('keeps named grid controls keyboard accessible and removes a whole Unicode character on backspace', async () => {
        const ui = await setup();
        ui.pill()!.click();
        ui.detect();
        ui.input()!.value = 'Hi 😀';
        ui.input()!.dispatchEvent(new Event('input', { bubbles: true }));
        ui.root.querySelector<HTMLButtonElement>('.keyboard-toggle')!.click();
        ui.detect();
        await ui.fixture.whenStable();
        const grid = ui.root.querySelector('[role="grid"]')!;
        expect(grid.getAttribute('aria-label')).toBe('story.chat.keyboard.title');
        expect(grid.querySelectorAll('button[tabindex="0"]')).toHaveLength(1);
        ui.press('ArrowRight');
        await ui.fixture.whenStable();
        expect(document.activeElement!.textContent).toBe('b');
        ui.root.querySelector<HTMLButtonElement>('[data-edit-key="backspace"]')!.click();
        ui.detect();
        expect(ui.input()!.value).toBe('Hi ');
        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('yields to other overlays and Team Talk settings, and tears down with the scene', async () => {
        const ui = await picker();
        ui.modalOpen.set(true);
        ui.detect();
        await ui.tap(LibGamepadButton.A);
        expect(ui.input()!.value).toBe('');
        ui.modalOpen.set(false);
        await ui.tap(LibGamepadButton.B);
        ui.store.setGroundMenuOpen(true);
        await ui.tap(LibGamepadButton.SELECT);
        expect(ui.chat.panelOpen()).toBe(false);
        ui.store.setGroundMenuOpen(false);
        await ui.chat.setTeamTalkOn(false);
        await ui.tap(LibGamepadButton.SELECT);
        expect(ui.root.querySelector('app-chat-keyboard')).toBeNull();
        await ui.chat.setTeamTalkOn(true);
        await ui.tap(LibGamepadButton.B);
        await ui.tap(LibGamepadButton.SELECT);
        ui.sceneNow.set({ scene: { key: Scenes.MainMenu } });
        ui.detect();
        await ui.fixture.whenStable();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.pad.registered.has('chatKeyPick')).toBe(false);
    });
});

/**
 * The 2026-09-20 playtest round, in the owner's words: "the chat when closed
 * is taking up too much space… should fade away if there was no new output in
 * the last 5 seconds… doesn't autoscroll to the bottom… I can only see 2 lines
 * at a time… I thought it was T but it says Y… shouldn't be visible during
 * cutscenes like that. Unless in the hub world".
 *
 * Each of those is one test here, written against the state a player is in
 * rather than against the implementation that answers it.
 */
describe('ChatWidgetComponent — the corner it lives in', () => {
    it('teaches the key that actually works', async () => {
        const ui = await setup();
        // Both the binding and the hint now come from one constant, so this
        // is the assertion that keeps them from drifting apart again. Enter
        // is advertised too: the square stopped claiming it on 2026-11-01.
        expect(ui.pill()?.getAttribute('aria-keyshortcuts')).toBe('T Enter');
        ui.pill()!.click();
        ui.detect();
        expect(ui.fieldSays()).toContain('story.chat.hintToggleEnter');
    });

    it('closes on the same key that opened it, while a typed T stays text', async () => {
        const ui = await setup(Scenes.Dungeon);
        ui.store.startDungeon();
        ui.detect();

        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(true);
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();

        // Focus is in the composer: the letter is a letter.
        ui.input()!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }),
        );
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);

        // From the game surface, the same key is the way back out.
        (document.activeElement as HTMLElement | null)?.blur();
        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('never fades the floor\'s log: it is a HUD panel there, with its input as its footer', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const ui = await setup(Scenes.Dungeon);
            ui.store.startDungeon();
            ui.store.addMessage('Pikachu used Thunder Shock!');
            ui.detect();
            expect(ui.panel()?.classList.contains('resting')).toBe(true);

            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
            ui.detect();
            expect(ui.panel()?.classList.contains('idle')).toBe(false);
            expect(ui.input()).not.toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    /*
     * Owner local test 2026-12-17 (#6941, bug 2): "While expanded it must
     * not collapse after inactivity". Only a folded resting log fades.
     */
    describe('the idle fade: a folded log only', () => {
        const foldArrow = (ui: Awaited<ReturnType<typeof setup>>) =>
            ui.root.querySelector<HTMLButtonElement>('button.log-fold')!;
        const idle = (ui: Awaited<ReturnType<typeof setup>>) => ui.panel()!.classList.contains('idle');
        const folded = (ui: Awaited<ReturnType<typeof setup>>) => ui.panel()!.classList.contains('log-folded');

        async function squareWithALine() {
            const ui = await setup(Scenes.HubWorld);
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
            ui.detect();
            ui.session.onChat?.({ k: 't', p: '', t: 'meet at the well', ts: 1000, seq: 0 }, 'peer-a');
            ui.detect();
            return ui;
        }

        beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
        afterEach(() => vi.useRealTimers());

        it('never fades or collapses an unfolded resting log in the square, however long it is quiet', async () => {
            const ui = await squareWithALine();
            expect(ui.panel()!.classList.contains('resting')).toBe(true);
            expect(folded(ui)).toBe(false);
            expect(foldArrow(ui).getAttribute('aria-expanded')).toBe('true');

            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
            ui.detect();
            expect(idle(ui)).toBe(false);
            expect(folded(ui)).toBe(false);
            expect(foldArrow(ui).getAttribute('aria-expanded')).toBe('true');
            expect(ui.panel()!.textContent).toContain('meet at the well');
        });

        it('still fades a folded log, on a clock that starts when it is folded', async () => {
            const ui = await squareWithALine();
            // Quiet long past the fade time while expanded: nothing.
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 2);
            ui.detect();
            expect(idle(ui)).toBe(false);

            foldArrow(ui).click();
            ui.detect();
            expect(folded(ui)).toBe(true);
            // Folding started the clock: not a moment early...
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs - 1);
            ui.detect();
            expect(idle(ui), 'the clock started at the fold, not at the last line').toBe(false);
            // ...and then the footer is all that is left.
            vi.advanceTimersByTime(2);
            ui.detect();
            expect(idle(ui)).toBe(true);
            expect(foldArrow(ui).getAttribute('aria-expanded')).toBe('false');
        });

        it('unfolds a faded, folded log from the corner arrow, and it stays unfolded past the fade time', async () => {
            const ui = await squareWithALine();
            foldArrow(ui).click();
            ui.detect();
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
            ui.detect();
            expect(idle(ui)).toBe(true);

            foldArrow(ui).click();
            ui.detect();
            expect(idle(ui)).toBe(false);
            expect(folded(ui)).toBe(false);
            expect(foldArrow(ui).getAttribute('aria-expanded')).toBe('true');

            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
            ui.detect();
            expect(idle(ui), 'an expand the player asked for stays').toBe(false);
            expect(folded(ui)).toBe(false);
            expect(foldArrow(ui).getAttribute('aria-expanded')).toBe('true');
        });

        it('brings a faded log back when it is unfolded any other way (the floor\'s L key, the setting), and it stays', async () => {
            const ui = await squareWithALine();
            const settings = TestBed.inject(UiSettingsService);
            settings.toggleDungeonHudFold('log', false);
            ui.detect();
            expect(folded(ui)).toBe(true);
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
            ui.detect();
            expect(idle(ui)).toBe(true);

            settings.toggleDungeonHudFold('log', false);
            ui.detect();
            expect(folded(ui)).toBe(false);
            expect(idle(ui)).toBe(false);
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
            ui.detect();
            expect(idle(ui)).toBe(false);
            expect(foldArrow(ui).getAttribute('aria-expanded')).toBe('true');
        });
    });

    it('stays pinned to the newest line, including from a fractional scroll position', async () => {
        const ui = await setup(Scenes.Dungeon);
        ui.store.startDungeon();
        ui.store.addMessage('one');
        ui.detect();

        const log = ui.root.querySelector<HTMLElement>('[role="log"]')!;
        let scrollTop = 0;
        Object.defineProperty(log, 'scrollTop', {
            configurable: true,
            get: () => scrollTop,
            set: (value: number) => {
                scrollTop = value;
            },
        });
        Object.defineProperty(log, 'clientHeight', { configurable: true, value: 100 });
        Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 200 });

        // Scrolled all the way down, reported 1.5px short — which is what a
        // fractional device pixel ratio does, and what used to latch the log
        // off the bottom forever.
        log.scrollTop = 98.5;
        log.dispatchEvent(new Event('scroll'));
        ui.store.addMessage('two');
        ui.detect();
        await ui.fixture.whenStable();
        expect(log.scrollTop).toBe(200);

        // A deliberate scroll back through history is still respected.
        log.scrollTop = 10;
        log.dispatchEvent(new Event('scroll'));
        ui.store.addMessage('three');
        ui.detect();
        await ui.fixture.whenStable();
        expect(log.scrollTop).toBe(10);
    });

    it('leaves a dungeon cutscene alone, and keeps talking in the hub', async () => {
        const dungeon = await setup(Scenes.Dungeon);
        dungeon.store.startDungeon();
        dungeon.store.addMessage('A line');
        dungeon.detect();
        expect(dungeon.panel()).not.toBeNull();

        dungeon.store.setCutsceneActive(true);
        dungeon.detect();
        expect(dungeon.panel()).toBeNull();
        expect(dungeon.chat.panelOpen()).toBe(false);

        dungeon.store.setCutsceneActive(false);
        dungeon.detect();
        expect(dungeon.panel()).not.toBeNull();
        TestBed.resetTestingModule();

        // The hub keeps chat up through its own cutscenes on purpose: the
        // party is watching together and talking over it is the point.
        const hub = await setup(Scenes.HubWorld);
        hub.store.setCutsceneActive(true);
        hub.detect();
        expect(hub.pill()).not.toBeNull();
    });
});

/**
 * Player reports, 2026-12-03 and 2026-12-04: no dungeon log on a floor. The
 * log is this widget, and the widget waited for chat, which the Charter opens
 * at the guild induction, after Tiny Woods. So the tutorial floor and Tiny
 * Woods had no combat log for anyone playing alone, and a player who never
 * walked into the guild had none anywhere. A floor now always shows the log,
 * and before the induction it is the log alone (`logOnly`).
 */
describe('ChatWidgetComponent — the dungeon log before chat unlocks', () => {
    async function lockedFloor() {
        const ui = await setup(Scenes.Dungeon, { chatRemembered: false });
        ui.store.startDungeon();
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        return ui;
    }

    it('shows the floor\'s log with chat still locked, combat lines and all', async () => {
        const ui = await lockedFloor();
        const panel = ui.panel();
        expect(panel).not.toBeNull();
        expect(panel?.classList.contains('log-only')).toBe(true);
        expect(panel?.getAttribute('aria-label')).toBe('dungeon.hud.log.panel_title');
        expect(panel?.querySelector('.log-title')?.textContent).toContain('dungeon.hud.log.title');
        expect(ui.root.querySelector('[role="log"] .message')?.getAttribute('aria-label')).toContain(
            'Pikachu used Thunder Shock!',
        );
    });

    it('has no composer: no field, no Quick Chat, no keyboard, no send, no notice', async () => {
        const ui = await lockedFloor();
        expect(ui.root.querySelector('.input-row')).toBeNull();
        expect(ui.input()).toBeNull();
        expect(ui.pill()).toBeNull();
        for (const selector of ['.quick-btn', '.talk-open', '.keyboard-toggle', '.send-btn', '.off-notice', '.channel-btn']) {
            expect(ui.root.querySelector(selector)).toBeNull();
        }
        // The head's three are the only controls (the Move handle, the fold
        // arrow and the Resize grip, #6128), and the arrow folds, never composes.
        expect(headButtons(ui.root)).toEqual(['chat-move', 'log-fold', 'chat-resize']);
        ui.root.querySelector<HTMLButtonElement>('.log-fold')!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('says in the footer\'s place when chat unlocks (Discord, 2026-12-06)', async () => {
        const ui = await lockedFloor();
        const notice = ui.root.querySelector('.unlock-notice');
        expect(notice?.textContent).toContain('story.chat.unlockNotice');
        // A line of text, not a control: the head's are still the only buttons.
        expect(notice?.closest('button')).toBeNull();
        expect(headButtons(ui.root)).toEqual(['chat-move', 'log-fold', 'chat-resize']);
    });

    it('drops that line once chat is unlocked', async () => {
        const ui = await setup(Scenes.Dungeon);
        ui.store.startDungeon();
        ui.detect();
        expect(ui.root.querySelector('.unlock-notice')).toBeNull();
    });

    it('takes no T, Enter or SELECT: those stay the game\'s', async () => {
        const ui = await lockedFloor();
        for (const key of ['t', 'Enter', 'y', '/']) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            document.body.dispatchEvent(event);
            ui.detect();
            expect(event.defaultPrevented).toBe(false);
            expect(ui.chat.panelOpen()).toBe(false);
        }
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.SELECT);
        pad.release(LibGamepadButton.SELECT);
        pad.press(LibGamepadButton.RB);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        // SELECT is not chat's to claim, so the issue report keeps it.
        expect(ui.chat.selectToggleLive()).toBe(false);
    });

    it('keeps the log\'s screen-reader behavior: a role=log region, combat not spoken', async () => {
        const ui = await lockedFloor();
        const log = ui.root.querySelector<HTMLElement>('[role="log"]')!;
        expect(log.getAttribute('aria-live')).toBe('off');
        expect(log.getAttribute('aria-label')).toBe('dungeon.hud.log.panel_title');
        expect(ui.root.querySelector('[role="status"][aria-live="polite"]')?.id).toBe(CHAT_SAID_ID);
    });

    it('says the floor is quiet, not who would hear a chat line, while empty', async () => {
        const ui = await setup(Scenes.Dungeon, { chatRemembered: false });
        ui.store.startDungeon();
        ui.detect();
        expect(ui.root.querySelector('[role="log"] .empty')?.textContent).toContain('dungeon.hud.log.empty');
    });

    it('stays hidden in town until the induction', async () => {
        const ui = await lockedFloor();
        expect(ui.panel()).not.toBeNull();
        // Back in the square: the Charter gate again.
        ui.store.endDungeon();
        ui.sceneNow.set({ scene: { key: Scenes.HubWorld } });
        ui.detect();
        expect(ui.panel()).toBeNull();
    });

    it('hides for a dungeon cutscene, as with chat unlocked', async () => {
        const ui = await lockedFloor();
        ui.store.setCutsceneActive(true);
        ui.detect();
        expect(ui.panel()).toBeNull();
        ui.store.setCutsceneActive(false);
        ui.detect();
        expect(ui.panel()?.classList.contains('log-only')).toBe(true);
    });

    it('is the full log and chat on a floor once chat is unlocked', async () => {
        const ui = await setup(Scenes.Dungeon);
        ui.store.startDungeon();
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        expect(ui.panel()?.classList.contains('log-only')).toBe(false);
        expect(ui.panel()?.getAttribute('aria-label')).toBe('story.chat.dungeonTitle');
        expect(ui.input()).not.toBeNull();
        expect(ui.root.querySelector('.quick-btn')).not.toBeNull();
        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('gives the footer back the moment the induction lands, and takes it away if a party ends', async () => {
        const ui = await lockedFloor();
        ui.session.join('QK7PW3');
        ui.detect();
        expect(ui.panel()?.classList.contains('log-only')).toBe(false);
        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(true);

        // The party ends on the floor with the row still forgotten: the
        // composer closes rather than linger with no footer under it.
        ui.session.isActive.set(false);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.panel()?.classList.contains('log-only')).toBe(true);
        expect(ui.input()).toBeNull();
    });
});

/**
 * Player report, 2026-12-19 ("Delete chat option in single player, too often
 * misclick"); owner, 2026-12-22: alone in a dungeon on a touch screen the
 * chat's button opens the log only, and the composer is the Menu's Chat row.
 * Mouse, keyboard and pad players and party runs keep the footer.
 */
describe('ChatWidgetComponent — alone on a floor, by touch', () => {
    const upright = { touch: true, portrait: true };

    async function soloFloor(device: 'touch' | 'keyboard' | 'gamepad' = 'touch', layout: Parameters<typeof setup>[1] = upright) {
        const ui = await setup(Scenes.Dungeon, layout);
        TestBed.inject(InputDeviceService).use(device);
        TestBed.inject(UiSettingsService).setDungeonHud('log', 'collapsed');
        ui.store.startDungeon();
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        return { ...ui, logButton: () => ui.root.querySelector<HTMLButtonElement>('.input-row .log-open') };
    }

    const COMPOSER = ['.talk-input', '.talk-open', '.quick-btn', '.keyboard-toggle', '.send-btn'];

    it('on its side: the newest two lines on the picture, as upright, and the field once opened', async () => {
        const ui = await soloFloor('touch', { touch: true, short: true });
        expect(ui.panel()).toBeNull();
        const open = ui.root.querySelector<HTMLButtonElement>('.hud-dock-picture .log-strip button')!;
        expect(open.getAttribute('aria-label')).toBe('dungeon.hud.log.open');
        for (const selector of COMPOSER) expect(ui.root.querySelector(selector), selector).toBeNull();
        open.click();
        ui.detect();
        expect(ui.panel()?.classList.contains('over-picture')).toBe(true);
        expect(ui.input()).not.toBeNull();
        expect(ui.chat.panelOpen(), 'the log, never the composer').toBe(false);
    });

    it('upright: the footer is one button, named for the log, and nothing to write with', async () => {
        const ui = await soloFloor('touch', upright);
        expect(ui.panel()?.classList.contains('log-only')).toBe(true);
        expect(ui.panel()?.getAttribute('aria-label')).toBe('dungeon.hud.log.panel_title');
        for (const selector of COMPOSER) expect(ui.root.querySelector(selector), selector).toBeNull();
        expect(ui.channelBtn()?.textContent?.trim(), 'no channel, only what the log shows').toBe('');
        expect(ui.root.querySelector('.unlock-notice'), 'chat is unlocked').toBeNull();
        expect(ui.logButton()?.textContent?.trim()).toBe('dungeon.hud.log.open');
        expect(ui.logButton()?.getAttribute('aria-expanded')).toBe('false');
        expect(enText('dungeon.hud.log.open')).toBe('Open the log');
    });

    it('opens and shuts the log, never the composer', async () => {
        const ui = await soloFloor();
        ui.logButton()!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.panel()?.classList.contains('log-folded')).toBe(false);
        expect(ui.logButton()?.getAttribute('aria-expanded')).toBe('true');
        expect(ui.logButton()?.textContent?.trim()).toBe('dungeon.hud.log.collapse');
        ui.logButton()!.click();
        ui.detect();
        expect(ui.panel()?.classList.contains('log-folded')).toBe(true);
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('leaves the deck\'s SELECT to the issue report', async () => {
        const ui = await soloFloor();
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.SELECT);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.chat.selectToggleLive()).toBe(false);
    });

    it('opens the whole chat for the Menu\'s Chat row, and rests as the log again', async () => {
        const ui = await soloFloor();
        expect(ui.chat.menuOffered()).toBe(true);
        ui.chat.openComposer();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.panel()?.classList.contains('log-only')).toBe(false);
        for (const selector of ['.talk-input', '.quick-btn', '.keyboard-toggle', '.send-btn']) {
            expect(ui.root.querySelector(selector), selector).not.toBeNull();
        }
        // Its field says the way in there is.
        expect(ui.fieldSays()).toContain('story.chat.hintTouchFloor');
        // Closed, the log alone.
        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.logButton()).not.toBeNull();
        expect(ui.input()).toBeNull();
    });

    it('keeps an open composer open whatever device is used in it', async () => {
        const ui = await soloFloor('gamepad');
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.SELECT);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        TestBed.inject(InputDeviceService).use('touch');
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.input()).not.toBeNull();
    });

    it('still shows a line a friend or the town says, in the log', async () => {
        const ui = await soloFloor();
        ui.chat.sendTeamTalk('hello floor');
        ui.detect();
        expect(ui.rows().some(row => row.textContent?.includes('hello floor'))).toBe(true);
    });

    it.each(['keyboard', 'gamepad'] as const)('changes nothing for a %s player on the same screen', async device => {
        const ui = await soloFloor(device);
        expect(ui.logButton()).toBeNull();
        expect(ui.input()).not.toBeNull();
        expect(ui.root.querySelector('.quick-btn')).not.toBeNull();
        expect(ui.chat.menuOffered()).toBe(false);
    });

    it('changes nothing for a touch on a desktop layout, in a party, or off a floor', async () => {
        const desktop = await soloFloor('touch', {});
        expect(desktop.logButton()).toBeNull();
        expect(desktop.input()).not.toBeNull();
        expect(desktop.chat.menuOffered()).toBe(false);

        TestBed.resetTestingModule();
        const party = await soloFloor();
        party.session.join('QK7PW3');
        party.detect();
        expect(party.logButton()).toBeNull();
        expect(party.input()).not.toBeNull();
        expect(party.chat.menuOffered()).toBe(false);

        TestBed.resetTestingModule();
        const plot = await setup(Scenes.Plot, upright);
        TestBed.inject(InputDeviceService).use('touch');
        plot.detect();
        expect(plot.input()).not.toBeNull();
        expect(plot.chat.menuOffered()).toBe(false);
    });

    it('offers no Chat row while chat is locked or hidden', async () => {
        const locked = await soloFloor('touch', { ...upright, chatRemembered: false });
        expect(locked.root.querySelector('.unlock-notice')).not.toBeNull();
        expect(locked.logButton()).toBeNull();
        expect(locked.chat.menuOffered()).toBe(false);

        TestBed.resetTestingModule();
        const hidden = await soloFloor();
        TestBed.inject(UiSettingsService).setChatUi('hide');
        hidden.detect();
        expect(hidden.panel()).toBeNull();
        expect(hidden.chat.menuOffered()).toBe(false);
    });
});

/**
 * Settings → Chat, Hide (owner 2026-12-06: "Some users just don't want it
 * at all"). The owner's correction the same day: Hide takes the WHOLE
 * widget, the dungeon's combat and event log included, because the player
 * opted into that. Show brings it all back, the lines said meanwhile too.
 */
describe('ChatWidgetComponent — Settings → Chat on Hide', () => {
    function hide(ui: Awaited<ReturnType<typeof setup>>, value: 'show' | 'hide' = 'hide') {
        TestBed.inject(UiSettingsService).setChatUi(value);
        ui.detect();
    }

    it('renders no dungeon log on a floor while hidden, and the log returns with Show', async () => {
        const ui = await onAFloor();
        expect(ui.root.querySelector('[role="log"]')).not.toBeNull();

        hide(ui);
        expect(ui.panel()).toBeNull();
        expect(ui.root.querySelector('[role="log"]'), 'no combat or event log').toBeNull();
        expect(ui.root.querySelector('.message'), 'no log line anywhere').toBeNull();
        // A line the floor writes while hidden draws nothing either.
        ui.store.addMessage('Pikachu used Quick Attack!');
        ui.detect();
        expect(ui.root.querySelector('[role="log"]')).toBeNull();

        hide(ui, 'show');
        const log = ui.root.querySelector<HTMLElement>('[role="log"]');
        expect(log).not.toBeNull();
        const lines = Array.from(log!.querySelectorAll('.message')).map(m => m.getAttribute('aria-label') ?? '');
        expect(lines.some(line => line.includes('Pikachu used Quick Attack!')), 'lines written while hidden are there').toBe(true);
    });

    it('hides the floor log before chat unlocks too', async () => {
        const ui = await setup(Scenes.Dungeon, { chatRemembered: false });
        ui.store.startDungeon();
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        expect(ui.panel()?.classList.contains('log-only')).toBe(true);

        hide(ui);
        expect(ui.panel()).toBeNull();
        expect(ui.root.querySelector('[role="log"]')).toBeNull();
    });

    // Discord 2026-12-05 (#chat): "the chat box is stuck mid-screen and I
    // cannot hide it", on a phone. Owner, dec7 review 2026-12-06: it can be
    // fully hidden on a phone, upright or on its side, on a floor and off.
    it.each([
        ['upright', { touch: true, portrait: true }],
        ['on its side', { touch: true, short: true }],
    ] as const)('leaves nothing on a phone held %s, on a floor or in the square', async (_, phone) => {
        for (const scene of [Scenes.Dungeon, Scenes.HubWorld]) {
            const ui = await setup(scene, phone);
            if (scene === Scenes.Dungeon) {
                ui.store.startDungeon();
                ui.store.addMessage('Pikachu used Thunder Shock!');
            }
            ui.detect();
            expect(ui.panel() ?? ui.root.querySelector('.chat-icon, .log-strip'), `${scene}: shown first`).not.toBeNull();

            hide(ui);
            expect(ui.panel(), scene).toBeNull();
            expect(ui.root.querySelector('.chat-icon, .log-strip'), scene).toBeNull();
            expect(ui.root.querySelector('[role="log"]'), scene).toBeNull();
            hide(ui, 'show');
            TestBed.resetTestingModule();
        }
    });

    it('puts nothing in the HUD dock in the square', async () => {
        const ui = await setup(Scenes.HubWorld);
        expect(ui.root.querySelector('app-hud-dock .chat-panel')).not.toBeNull();
        hide(ui);
        expect(ui.root.querySelector('.chat-panel')).toBeNull();
        expect(ui.root.querySelector('.chat-icon')).toBeNull();
    });

    it('takes no T, Enter, SELECT or RB while hidden: those stay the game\'s', async () => {
        const ui = await setup(Scenes.HubWorld);
        hide(ui);
        for (const key of ['t', 'Enter', 'y', '/']) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            document.body.dispatchEvent(event);
            ui.detect();
            expect(event.defaultPrevented, key).toBe(false);
            expect(ui.chat.panelOpen(), key).toBe(false);
        }
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.SELECT);
        pad.release(LibGamepadButton.SELECT);
        pad.press(LibGamepadButton.RB);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        // SELECT is not chat's to claim, so the issue report keeps it.
        expect(ui.chat.selectToggleLive()).toBe(false);
    });

    it('closes an open composer and lets go of the keys when hidden under it', async () => {
        const ui = await setup(Scenes.HubWorld);
        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(true);

        hide(ui);
        expect(ui.chat.panelOpen()).toBe(false);
        // Past the grace a field that had focus leaves behind (`inputCaptured`).
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 200);
        expect(ui.chat.inputCaptured()).toBe(false);
        clock.mockRestore();
        expect(ui.input()).toBeNull();

        hide(ui, 'show');
        expect(ui.panel()).not.toBeNull();
        ui.press('t');
        expect(ui.chat.panelOpen()).toBe(true);
    });
});

/**
 * The 2026-09-20 follow-up, in the owner's words: "The chat feels a little
 * too large. But the text feels like there is too much padding between
 * rows/spacing between text. need to compact space more".
 *
 * Two findings, and the second is the emphasised one. Measured at
 * 1920x1080 (magnification 3, so a 36px host font) before the fix, one
 * message to the next was **64.77px** of stride for ~26px of glyph — a 45px
 * line box, 14.4px of row padding and a 5.4px flex gap — inside a panel
 * spanning the full 1896px width of the monitor.
 *
 * jsdom has no layout, so the rhythm is asserted where it is authored: the
 * component's own stylesheet, in the `em` units that make it track
 * `--ui-magnification`. That is the same approach ui-scale.config.spec.ts
 * takes to the magnification wiring, and it is what keeps the two numbers
 * that produce a stride from being widened one at a time by somebody who
 * only looked at one of them.
 */
describe('ChatWidgetComponent — the rhythm of the transcript', () => {
    // Specs are bundled for the browser but execute in Node (vitest/jsdom),
    // so reach `process` via globalThis — a bare one fails the bundle step
    // (the same note ui-scale.config.spec.ts carries).
    const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const source = readFileSync(
        join(appRoot, 'src/app/features/multiplayer/ui/chat/chat-widget.component.ts'),
        'utf8',
    );
    /** The dungeon line's own sheet: its row (`.message`) is that component's host. */
    const dungeonLine = readFileSync(
        join(appRoot, 'src/app/features/multiplayer/ui/chat/dungeon-log-line.component.ts'),
        'utf8',
    );

    /**
     * Every top-level declaration block written against exactly this
     * selector, concatenated. The media-query copies are indented deeper
     * and are deliberately out of reach here.
     */
    function rule(selector: string, sheet = source): string {
        const anchor = `\n            ${selector} {`;
        const blocks: string[] = [];
        for (let at = sheet.indexOf(anchor); at > -1; at = sheet.indexOf(anchor, at + 1)) {
            const open = sheet.indexOf('{', at);
            blocks.push(sheet.slice(open + 1, sheet.indexOf('}', open)));
        }
        expect(blocks.length, `no rule for ${selector}`).toBeGreaterThan(0);
        return blocks.join('\n');
    }

    /** A combat line's row: DungeonLogLineComponent's host, a `.message`. */
    const messageRule = (): string => rule(':host', dungeonLine);

    /**
     * A single `em` length out of one declaration, as a number. The leading
     * `[;\s]` is what keeps `width` from reading `max-width` (and is a
     * character class rather than a lookbehind so the bundler's target
     * cannot come into it).
     */
    function em(block: string, property: string, occurrence = 0): number {
        const declaration = new RegExp(`[;\\s]${property}:([^;]+);`).exec(block);
        expect(declaration, `${property} not declared`).not.toBeNull();
        const lengths = [...declaration![1].matchAll(/(-?[\d.]+)em/g)].map(m => Number(m[1]));
        expect(lengths.length, `${property} has no em length`).toBeGreaterThan(occurrence);
        return lengths[occurrence];
    }

    it('states the transcript line box explicitly, and tighter than the chrome', () => {
        const log = rule('.chat-log');
        const host = rule(':host');
        const lineBox = Number(/line-height:\s*([\d.]+);/.exec(log)?.[1]);
        const chromeBox = Number(/line-height:\s*([\d.]+);/.exec(host)?.[1]);

        // Unitless and stated — `normal` is re-resolved AND re-rounded to
        // whole device pixels at every used font size, and this widget's
        // used size varies with the player's setting, so a `normal` here
        // would stop tracking the viewport (ui-scale.config.ts,
        // UI_FONT_LINE_HEIGHT's note).
        expect(log).not.toMatch(/line-height:\s*normal/);
        expect(lineBox).toBeGreaterThan(0);
        expect(lineBox).toBeLessThan(chromeBox);

        // ...and NOT squeezed down to the game font's own 0.625 box. Every
        // row carries a rank badge and those are emoji (rank.config.ts), so
        // the row is laid out by the fallback face and needs the taller box.
        expect(lineBox).toBeGreaterThanOrEqual(1.1);

        // The <p> combat line and the <button> chat line are consecutive
        // rows of ONE transcript: same leading, or the log reads ragged.
        expect(rule('.line')).toMatch(/line-height:\s*1\.15;/);
    });

    it('keeps the per-row stride inside a compact budget', () => {
        const log = rule('.chat-log');
        const line = rule('.line');
        const message = messageRule();

        const lineBox = Number(/line-height:\s*([\d.]+);/.exec(log)?.[1]);
        const gap = em(log, 'gap');
        const padBlock = em(line, 'padding');
        const stride = lineBox + 2 * padBlock + gap;

        // 1.8em was the shipped stride and is what "too much padding between
        // rows" measured. Under 1.4em keeps a 36px host font under ~50px per
        // message; over 1.05em keeps consecutive emoji badges from touching.
        expect(stride).toBeLessThanOrEqual(1.4);
        expect(stride).toBeGreaterThanOrEqual(1.05);
        // The dungeon line pays the same padding, so one kind of row cannot
        // drift away from the other.
        expect(em(message, 'padding')).toBeCloseTo(padBlock, 5);
    });

    it('holds the 24px target floor on a chat row at the smallest magnification', () => {
        // Every row is a button — it toggles mute on that speaker — so WCAG
        // 2.2 SC 2.5.8 floors its RENDERED height. At MIN_UI_MAGNIFICATION
        // the host font is 1.3 x 12px = 15.6px, and the tightened box above
        // is 19.8px there: real px, not em, is the whole point.
        const line = rule('.line');
        expect(line).toMatch(/min-height:\s*24px;/);

        const hostFontPx = MIN_UI_MAGNIFICATION * 12;
        const lineBox = Number(/line-height:\s*([\d.]+);/.exec(rule('.chat-log'))?.[1]);
        const naturalPx = hostFontPx * (lineBox + 2 * em(line, 'padding'));
        expect(naturalPx).toBeLessThan(24);
    });

    it('does not let an overflowing log squash the rows it is meant to scroll', () => {
        // The trap that the 24px floor above opens, and the reason these two
        // declarations have to travel together. A row is a flex item of
        // `.chat-log`, so it shipped with flex's automatic minimum size
        // (`min-height: auto`) — which is the only thing that made an
        // over-full log SCROLL rather than compress. Stating any min-height
        // replaces that, and the floor silently becomes a squash target:
        // measured at 1920x1080, rows fell 44px at six messages -> 36 at
        // eight -> 28 at ten -> 24 at fourteen.
        for (const [selector, block] of [
            ['.line', rule('.line')],
            ['.message', messageRule()],
        ]) {
            expect(block, `${selector} must not shrink`).toMatch(/flex-shrink:\s*0;/);
        }
        // Belt and braces on the pairing itself: whichever row type states a
        // min-height must also state the flex-shrink that keeps it honest.
        expect(rule('.line')).toMatch(/min-height:\s*24px;/);
    });

    it('gives touch its own log cap, because the target floor costs it rows', () => {
        // A phone sits at MIN_UI_MAGNIFICATION, where `.line` is pinned at
        // the 24px floor while the font is 15.6px — so a row costs 1.60em
        // there against 1.27em on a desktop, and one `em` cap cannot buy the
        // same number of messages in both places. Without this the phone
        // dropped from six visible messages to five, which is a regression
        // on the complaint the cap was last raised to answer.
        const touchCap = /@media \(hover: none\) and \(pointer: coarse\) \{\s*\.chat-log \{\s*max-height: min\(([\d.]+)em/.exec(
            source,
        );
        expect(touchCap, 'no orientation-agnostic touch cap for .chat-log').not.toBeNull();

        const desktopCap = em(rule('.chat-log'), 'max-height');
        expect(Number(touchCap![1])).toBeGreaterThan(desktopCap);
    });

    it('sizes the panel to a reading measure instead of to the monitor', () => {
        const panel = rule('.chat-panel');
        // `left: 12px` + `right: 12px` made this 1896px wide on a 1920
        // desktop. A width bound in `em` shrinks with the magnification, so
        // it is a measure rather than a breakpoint, and `min()` hands the
        // whole viewport back on anything narrower.
        expect(panel).toMatch(/width:\s*min\([\d.]+em,\s*calc\(100dvw - 24px\)\);/);
        expect(em(panel, 'width')).toBeLessThanOrEqual(32);
        // Bottom-left (owner 2026-11-06), and load-bearing: a fixed box
        // given left + right + width drops one inset, so `right` is released.
        expect(panel).toMatch(/left:\s*12px;/);
        expect(panel).toMatch(/bottom:\s*12px;/);
        expect(panel).toMatch(/right:\s*auto;/);
        // Both touch layouts dock off their own insets and must keep doing
        // so — they restate `width: auto` for exactly that reason.
        expect([...source.matchAll(/width:\s*auto;/g)]).toHaveLength(2);
    });
});

/**
 * The 2026-09-21 report, in the owner's words: "The chat in the dungeon is
 * still intrusive. The chat dialog should be much more transparent. and the
 * chat/log dialog needs to be draggable around the screen and saves its
 * preferred spot for the user. The default state for the chat should be its
 * transparent view, with no search input. Pressing 'Enter' when no menu is
 * open (in game and in angular), or pressing 'T' (existing button control),
 * should open the chat input, and once you send the input, it should close
 * the text input and go back to the very transparent background view."
 *
 * So: two states, and the resting one is not a control surface at all.
 * These are written against the states a player is in — standing on a
 * dungeon floor watching the log, and standing on one about to type.
 */

/** A dungeon floor with one combat line and one peer line in the log. */
async function onAFloor() {
    const ui = await setup(Scenes.Dungeon);
    ui.session.join('QK7PW3');
    ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
    // Let the party land BEFORE the line does: ChatService wipes the log
    // on a share-code change (session log only, doc 23), and that effect
    // runs on the next change detection — so a line sent in the same tick
    // as the join is swept away by it.
    ui.detect();
    ui.store.startDungeon();
    ui.store.addMessage('Pikachu used Thunder Shock!');
    ui.session.onChat?.({ k: 't', p: '', t: 'on my way', ts: 1000, seq: 0 }, 'peer-a');
    ui.detect();
    return ui;
}

describe('ChatWidgetComponent — resting, composing, and the way between them', () => {
    it('rests as the transcript in the hub too, once a line has been said', async () => {
        // Owner 2026-09-29: chat "should be viewable in the logs … especially
        // in multiplayer rooms like in the hub world". Shut, the square used
        // to show only the pill, so a teammate's line survived as a bubble
        // and an unread count and nothing else.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const ui = await setup(Scenes.HubWorld);
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
            ui.detect();
            // Nothing said yet: the same panel, with its empty line and its
            // footer (there is no separate pill any more, owner 2026-11-06).
            expect(ui.panel()?.classList.contains('resting')).toBe(true);
            expect(ui.root.querySelector('.empty')).not.toBeNull();

            ui.session.onChat?.({ k: 't', p: '', t: 'meet at the well', ts: 1000, seq: 0 }, 'peer-a');
            ui.detect();
            const panel = ui.panel()!;
            expect(panel.classList.contains('resting')).toBe(true);
            expect(panel.textContent).toContain('meet at the well');
            // Read-only, exactly like the dungeon's resting log: the footer
            // field is the way in, and Tab reaches it (owner 2026-12-09).
            expect(ui.input()!.readOnly).toBe(true);
            expect(ui.input()!.hasAttribute('tabindex')).toBe(false);
            for (const row of ui.rows()) expect(row.disabled).toBe(true);

            // ...and off a floor, folded, it fades to its footer, the way
            // back in (expanded it stays: owner 2026-12-17, #6941).
            ui.root.querySelector<HTMLButtonElement>('button.log-fold')!.click();
            ui.detect();
            expect(ui.panel()?.classList.contains('log-folded')).toBe(true);
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
            ui.detect();
            expect(ui.panel()?.classList.contains('idle')).toBe(true);
            expect(ui.pill()).not.toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('rests over the dungeon with history, a read-only footer, and the log as one tab stop', async () => {
        const ui = await onAFloor();
        const panel = ui.panel()!;

        expect(panel.classList.contains('resting')).toBe(true);
        // The footer is the chat input (owner 2026-11-03): read-only at
        // rest, and a tab stop (owner 2026-12-09), whose focus, like a
        // click or the chat key, opens the composer from it.
        expect(ui.input()!.readOnly).toBe(true);
        expect(ui.input()!.hasAttribute('tabindex')).toBe(false);

        // The history IS there — that is the point of the resting view.
        expect(panel.textContent).toContain('Pikachu used Thunder Shock!');
        expect(panel.textContent).toContain('on my way');

        // The log is ONE tab stop (a scrollable region the arrows scroll),
        // and every row is disabled and out of the tab order.
        expect(ui.root.querySelector('[role="log"]')!.getAttribute('tabindex')).toBe('0');
        expect(ui.rows()).not.toHaveLength(0);
        for (const row of ui.rows()) {
            expect(row.disabled).toBe(true);
            expect(row.getAttribute('tabindex')).toBe('-1');
        }
        // ...and a disabled row must not keep offering an action it cannot
        // perform (4.1.2) — the resting name is the line, nothing more.
        //
        // The tier leads it, because the row's badge is an image inside a
        // LABELLED button and a label replaces everything under it: this
        // string is the only place a screen reader can get the sender's
        // rank (doc 04 §Badges). Note this peer sends the glyph and NO
        // rankTier — an older build — and is still named Bronze, which is
        // `rankBadgeView`'s back-compat path running through the widget.
        expect(ui.rows()[0].getAttribute('aria-label')).toBe(
            'story.chat.channel.team · Bronze Rank Team Ember: on my way',
        );
    });

    /**
     * Doc 86 §6 row 7: at rest no row is a control, so the arrows scroll the
     * log here, not by the browser: the pad's d-pad reaches the log as a
     * synthesized arrow (the HUD's focus pad), which scrolls nothing on its
     * own. An end leaves the arrow unanswered, so the pad's step moves on;
     * LT / RT (the page owner) page it while focus is on it.
     */
    it('at rest, the arrows, Home, End and a page scroll the log, by key and by the pad alike', async () => {
        const ui = await onAFloor();
        const log = ui.root.querySelector<HTMLElement>('[role="log"]')!;
        // A 60px log over rows 30px tall, 10px apart.
        let scrollTop = 0;
        Object.defineProperty(log, 'scrollTop', {
            configurable: true,
            get: () => scrollTop,
            set: (value: number) => void (scrollTop = Math.max(0, Math.min(value, 240 - 60))),
        });
        Object.defineProperty(log, 'clientHeight', { configurable: true, value: 60 });
        Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 240 });
        log.getBoundingClientRect = () => ({ top: 0, bottom: 60 }) as DOMRect;
        const rows = Array.from(log.children) as HTMLElement[];
        expect(rows.length).toBeGreaterThan(0);
        for (let i = 0; i < 6; i++) {
            const row = rows[i] ?? log.appendChild(document.createElement('p'));
            row.getBoundingClientRect = () => ({ top: i * 40 - scrollTop, bottom: i * 40 + 30 - scrollTop }) as DOMRect;
        }
        log.focus();
        expect(ui.rows().every(row => row.disabled)).toBe(true);
        const press = (key: string) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            log.dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(press('ArrowUp'), 'at the top: the pad steps on').toBe(false);
        expect(press('ArrowDown')).toBe(true);
        // The second row (40-70) was cut off at 60.
        expect(log.scrollTop).toBe(10);
        expect(press('End')).toBe(true);
        expect(log.scrollTop).toBe(180);
        expect(press('ArrowDown'), 'at the bottom: the pad steps on').toBe(false);
        expect(press('Home')).toBe(true);
        expect(log.scrollTop).toBe(0);

        // LT / RT (and PageUp / PageDown) reach it through the one page owner.
        const pages = TestBed.inject(PageOwnerService);
        expect(pages.active()?.element).toBe(log);
        expect(pages.turn(1)).toBe(true);
        expect(log.scrollTop).toBe(60);
        expect(pages.turn(-1)).toBe(true);
        expect(log.scrollTop).toBe(0);
    });

    it('turns every row back into a press that opens its actions once it is composing', async () => {
        const ui = await onAFloor();
        ui.press('t');
        ui.detect();

        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.root.querySelector('[role="log"]')!.getAttribute('tabindex')).toBe('0');
        const peerRow = ui.rows().find(row => row.textContent?.includes('on my way'))!;
        expect(peerRow.disabled).toBe(false);
        expect(peerRow.getAttribute('aria-label')).toContain('story.chat.actions.open');
        peerRow.click();
        ui.detect();
        // The press opens the menu; muting is a choice in it, never the press itself.
        expect(ui.chat.isMuted('Team Ember')).toBe(false);
        ui.root.querySelector<HTMLButtonElement>('app-chat-line-actions .lib-game-menu-item:last-child')!.click();
        ui.detect();
        expect(ui.chat.isMuted('Team Ember')).toBe(true);
    });

    it('opens the composer on Enter, from the game surface, with no menu open', async () => {
        const ui = await onAFloor();
        // The player is standing in the dungeon with focus on the canvas —
        // "in game", the half that has to reach Angular through the
        // document listener.
        ui.canvas.tabIndex = -1;
        ui.canvas.focus();

        const reachedPhaser = vi.fn();
        window.addEventListener('keydown', reachedPhaser);
        try {
            const enter = new KeyboardEvent('keydown', {
                key: 'Enter',
                bubbles: true,
                cancelable: true,
            });
            ui.canvas.dispatchEvent(enter);
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
            // Taken, not shared: the walker must not also act on it.
            expect(enter.defaultPrevented).toBe(true);
            expect(reachedPhaser).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener('keydown', reachedPhaser);
        }

        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.input());
    });

    it('opens the composer on Enter from the Angular side too', async () => {
        const ui = await onAFloor();
        // Focus on a plain non-interactive element in the overlay world —
        // not a control, so nothing else is going to act on the key.
        const region = document.createElement('div');
        document.body.append(region);
        try {
            region.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
            );
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
        } finally {
            region.remove();
        }
    });

    it('sends, keeps the composer open, and leaves focus in the field for the next line', async () => {
        // Owner 2026-12-17 (#6941 bug 3): after Enter sends, the next
        // message must not need a click.
        const ui = await onAFloor();
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();

        const input = ui.input()!;
        input.value = 'behind you';
        ui.press('Enter');
        ui.detect();

        expect(ui.chat.entries().map(e => e.text)).toContain('behind you');
        // Still composing: the field empty and live, the line in the log.
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.panel()!.classList.contains('resting')).toBe(false);
        expect(ui.input()!.value).toBe('');
        expect(ui.input()!.readOnly).toBe(false);
        expect(ui.panel()!.textContent).toContain('behind you');

        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.input());
    });

    it('sends two lines in a row by Enter alone, with no click between them', async () => {
        const ui = await onAFloor();
        // Each send a throttle interval after the last: the throttle is not the rule under test.
        let now = Date.now();
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += BALANCE.chatRateLimitMs + 1));
        onTestFinished(() => clock.mockRestore());
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();

        for (const line of ['left', 'now right']) {
            expect(document.activeElement).toBe(ui.input());
            ui.input()!.value = line;
            ui.input()!.dispatchEvent(new Event('input'));
            ui.press('Enter');
            await new Promise(resolve => setTimeout(resolve));
            ui.detect();
        }

        expect(ui.chat.entries().map(e => e.text).slice(-2)).toEqual(['left', 'now right']);
        expect(ui.chat.panelOpen()).toBe(true);
        expect(document.activeElement).toBe(ui.input());
    });

    it('a press on Send puts focus back in the field', async () => {
        const ui = await onAFloor();
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();

        ui.input()!.value = 'on my way';
        ui.input()!.dispatchEvent(new Event('input'));
        // A pointer press moves focus to the button before its click.
        const send = ui.root.querySelector<HTMLButtonElement>('.send-btn')!;
        send.focus();
        send.click();
        ui.detect();

        expect(ui.chat.entries().map(e => e.text)).toContain('on my way');
        expect(ui.chat.panelOpen()).toBe(true);
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.input());
        expect(ui.input()!.value).toBe('');
    });

    it('Escape after a send still rests and hands focus to the game', async () => {
        const ui = await onAFloor();
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();

        ui.input()!.value = 'behind you';
        ui.press('Enter');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.input());

        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.input()!.readOnly).toBe(true);
        expect(ui.panel()!.classList.contains('resting')).toBe(true);
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.canvas);
    });

    it('keeps the composer open when the send is refused', async () => {
        // Throttled, filtered or empty: closing on a line that never went
        // anywhere is how a player loses a message without being told.
        const ui = await onAFloor();
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();

        const refused = vi.spyOn(ui.chat, 'sendTeamTalk').mockReturnValue(false);
        try {
            ui.input()!.value = 'swallowed';
            ui.press('Enter');
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
            expect(ui.input()!.value).toBe('swallowed');
        } finally {
            refused.mockRestore();
        }
    });

    it('Escape cancels back to resting without sending', async () => {
        const ui = await onAFloor();
        ui.press('t');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();

        ui.input()!.value = 'never mind';
        ui.press('Escape');
        ui.detect();

        expect(ui.chat.entries().map(e => e.text)).not.toContain('never mind');
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.panel()!.classList.contains('resting')).toBe(true);
    });

    it('opens the composer on Enter in the square, where the gate used to take it', async () => {
        // Owner 2026-11-01: Enter in the plaza opened the dungeon gate's map
        // "no matter where I am", and Enter is chat's. The hub no longer
        // claims the key (scene-registry.ts), so the same press that opens
        // the composer on a floor opens it in the square — and it is TAKEN,
        // not shared: nothing in Phaser may hear it.
        const ui = await setup(Scenes.HubWorld);
        expect(ui.pill()?.getAttribute('aria-keyshortcuts')).toBe('T Enter');
        ui.canvas.tabIndex = -1;
        ui.canvas.focus();

        const reachedPhaser = vi.fn();
        window.addEventListener('keydown', reachedPhaser);
        try {
            const enter = new KeyboardEvent('keydown', {
                key: 'Enter',
                bubbles: true,
                cancelable: true,
            });
            ui.canvas.dispatchEvent(enter);
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
            expect(enter.defaultPrevented).toBe(true);
            expect(reachedPhaser).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener('keydown', reachedPhaser);
        }

        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.input());

        // ...and the field keeps its own Enter: the line SENDS, the composer
        // stays for the next one, and no gate opened along the way.
        ui.input()!.value = 'anyone at the gate?';
        ui.press('Enter');
        ui.detect();
        expect(ui.chat.entries().map(e => e.text)).toContain('anyone at the gate?');
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('leaves Enter to the Stadium at a walk-up, which uses what is in front of you with it', async () => {
        // The collision the owner's "when no menu is open" is doing
        // load-bearing work around, decided once in scene-registry.ts. While
        // the club holds its claim (a walk-up in range) chat must not even
        // preventDefault, or the club never hears the press.
        const ui = await setup(Scenes.Club);
        const claimant = {};
        TestBed.inject(EnterClaimService).set(claimant, true);
        ui.detect();
        const reachedPhaser = vi.fn();
        window.addEventListener('keydown', reachedPhaser);
        try {
            const enter = new KeyboardEvent('keydown', {
                key: 'Enter',
                bubbles: true,
                cancelable: true,
            });
            document.body.dispatchEvent(enter);
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(false);
            expect(enter.defaultPrevented).toBe(false);
            expect(reachedPhaser).toHaveBeenCalledTimes(1);
        } finally {
            window.removeEventListener('keydown', reachedPhaser);
            TestBed.inject(EnterClaimService).set(claimant, false);
        }
    });

    it('advertises Enter in the Stadium only while it opens chat there', async () => {
        const ui = await setup(Scenes.Club);
        const claim = TestBed.inject(EnterClaimService);
        const claimant = {};
        expect(ui.pill()?.getAttribute('aria-keyshortcuts')).toBe('T Enter');
        claim.set(claimant, true);
        ui.detect();
        // ...it does not advertise a key it does not take.
        expect(ui.pill()?.getAttribute('aria-keyshortcuts')).toBe('T');
        claim.set(claimant, false);
        ui.detect();
        expect(ui.pill()?.getAttribute('aria-keyshortcuts')).toBe('T Enter');
    });

    it('opens the composer on Enter in the Stadium away from a walk-up (player report 2026-12-06)', async () => {
        // "In the stadium Enter does not open chat, only T." With no walk-up
        // in range the club holds no claim, so Enter is chat's as in the
        // square: TAKEN, so the club's own Enter handler never hears it.
        const ui = await setup(Scenes.Club);
        ui.canvas.tabIndex = -1;
        ui.canvas.focus();
        const reachedPhaser = vi.fn();
        window.addEventListener('keydown', reachedPhaser);
        try {
            const enter = new KeyboardEvent('keydown', {
                key: 'Enter',
                bubbles: true,
                cancelable: true,
            });
            ui.canvas.dispatchEvent(enter);
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
            expect(enter.defaultPrevented).toBe(true);
            expect(reachedPhaser).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener('keydown', reachedPhaser);
        }
    });

    it('ignores a claim held by a scene that does not claim Enter', async () => {
        // A claim the club failed to let go of (or one taken by the incoming
        // scene a frame early) must not take Enter away from the square.
        const ui = await setup(Scenes.HubWorld);
        const claimant = {};
        TestBed.inject(EnterClaimService).set(claimant, true);
        try {
            ui.detect();
            expect(ui.pill()?.getAttribute('aria-keyshortcuts')).toBe('T Enter');
        } finally {
            TestBed.inject(EnterClaimService).set(claimant, false);
        }
    });

    it('advertises Enter exactly where it works', async () => {
        const ui = await onAFloor();
        expect(
            ui.input()?.getAttribute('aria-keyshortcuts'),
        ).toBe('T Enter');
    });

    it('refuses Enter while any menu owns the input', async () => {
        const ui = await onAFloor();
        const blockers: [string, () => void, () => void][] = [
            ['dialog', () => ui.modalOpen.set(true), () => ui.modalOpen.set(false)],
            [
                'ground menu',
                () => ui.store.setGroundMenuOpen(true),
                () => ui.store.setGroundMenuOpen(false),
            ],
            [
                'move wheel',
                () => ui.store.setMoveWheelOpen(true),
                () => ui.store.setMoveWheelOpen(false),
            ],
            [
                'emote wheel',
                () => ui.chat.emoteWheelOpen.set(true),
                () => ui.chat.emoteWheelOpen.set(false),
            ],
        ];
        for (const [name, open, close] of blockers) {
            open();
            ui.detect();
            ui.press('Enter');
            expect(ui.chat.panelOpen(), name).toBe(false);
            close();
            ui.detect();
        }
        // With all of them shut, the same press works — so the refusals
        // above are the menus talking and not a broken binding.
        ui.press('Enter');
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('lets a focused control keep its own Enter', async () => {
        // domOwnsKey (scope-phaser-keyboard.ts) is the existing answer to
        // "whose key is this", and it is what stops Enter on a HUD button
        // both activating the button and opening chat.
        const ui = await onAFloor();
        const button = document.createElement('button');
        const activated = vi.fn();
        button.addEventListener('click', activated);
        document.body.append(button);
        try {
            button.focus();
            ui.press('Enter');
            expect(ui.chat.panelOpen()).toBe(false);
        } finally {
            button.remove();
        }
    });
});

/**
 * One look in every scene (owner 2026-11-06: "the chat in the dungeon log
 * looks much nicer than the black, dark chat log panel in the hub plaza").
 * The panel is the dungeon HUD's family everywhere: its gradient, frame and
 * radius come from the --dhud-* tokens and the chrome partial, and the rows
 * sit on it with no scrims of their own. The dark town panel is gone.
 *
 * Read off the stylesheet Angular actually put in the document, so the
 * question is "which rules match this element", not "does the source say so".
 */
describe('ChatWidgetComponent — one HUD panel, in the square and on a floor', () => {
    /** Every style rule in the widget's emitted sheet, media blocks included. */
    function widgetRules(): CSSStyleRule[] {
        const rules: CSSStyleRule[] = [];
        const walk = (list: CSSRuleList) => {
            for (const rule of Array.from(list)) {
                if (rule instanceof CSSStyleRule) rules.push(rule);
                else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
            }
        };
        for (const sheet of Array.from(document.styleSheets)) {
            const owner = sheet.ownerNode?.textContent ?? '';
            if (owner.includes('.talk-open')) walk(sheet.cssRules);
        }
        expect(rules.length, 'the chat widget emitted no stylesheet').toBeGreaterThan(0);
        return rules;
    }

    /** The declarations of every rule that matches `el` and paints a --dhud-* token. */
    function dhudDeclarations(el: Element): string {
        return widgetRules()
            .filter(rule => rule.style.cssText.includes('--dhud-') && el.matches(rule.selectorText))
            .map(rule => rule.style.cssText)
            .join('\n');
    }

    /** The square, with a peer line in its log. */
    async function inTheSquare() {
        const ui = await setup(Scenes.HubWorld);
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();
        ui.session.onChat?.({ k: 't', p: '', t: 'meet at the well', ts: 1000, seq: 0 }, 'peer-a');
        ui.detect();
        return ui;
    }

    function expectHudPanel(panel: HTMLElement): void {
        const paint = dhudDeclarations(panel);
        expect(paint).toMatch(/linear-gradient\([^)]*var\(--dhud-panel-top\)[^)]*var\(--dhud-panel-bg\)/);
        expect(paint).toMatch(/border:[^;]*var\(--dhud-frame-soft\)/);
        expect(paint).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-text\)/);
        expect(paint).toMatch(/border-radius:/);
    }

    it('paints the floor log as a HUD panel, its rows on it with no scrims', async () => {
        const ui = await onAFloor();
        const panel = ui.panel()!;
        expect(panel.classList).toContain('resting');
        expect(panel.classList).toContain('in-dungeon');
        expectHudPanel(panel);

        const combat = panel.querySelector('.message')!;
        const peer = ui.rows().find(row => row.textContent?.includes('on my way'))!;
        expect(combat.textContent).toContain('Pikachu used Thunder Shock!');
        for (const row of [combat, peer]) {
            expect(dhudDeclarations(row)).not.toMatch(/background:/);
        }
    });

    it('paints the square\'s log with exactly the same panel', async () => {
        const floor = await onAFloor();
        const floorPaint = dhudDeclarations(floor.panel()!);
        TestBed.resetTestingModule();

        const ui = await inTheSquare();
        const panel = ui.panel()!;
        expect(panel.classList).toContain('resting');
        expect(panel.classList).not.toContain('in-dungeon');
        expectHudPanel(panel);
        expect(dhudDeclarations(panel)).toBe(floorPaint);
        // ...and none of the retired dark panel's own fill.
        const all = widgetRules()
            .filter(rule => panel.matches(rule.selectorText))
            .map(rule => rule.style.cssText)
            .join('\n');
        expect(all).not.toMatch(/--hud-panel-bg|rgba\(0,\s*0,\s*0,\s*0\.[5-9]/);
    });

    it('marks each row with its tone and an aria-hidden glyph, the sentence still its name (H8)', async () => {
        const ui = await onAFloor();
        const row = ui.panel()!.querySelector('.message')!;
        expect(row.getAttribute('data-tone')).toBeTruthy();
        expect(row.getAttribute('aria-label')).toBe('Pikachu used Thunder Shock!');
        const glyph = row.querySelector('svg.tone-glyph')!;
        expect(glyph.getAttribute('aria-hidden')).toBe('true');
    });

    it('folds the resting log to its newest two lines from its own button, with aria-expanded (H8)', async () => {
        const ui = await onAFloor();
        const fold = () => ui.root.querySelector<HTMLButtonElement>('button.log-fold')!;
        expect(fold()).not.toBeNull();
        const was = fold().getAttribute('aria-expanded');
        expect(fold().getAttribute('aria-label')).toBe(
            was === 'true' ? 'dungeon.hud.log.collapse' : 'dungeon.hud.log.expand',
        );
        fold().click();
        ui.detect();
        expect(fold().getAttribute('aria-expanded')).not.toBe(was);
        expect(ui.panel()!.classList.contains('log-folded')).toBe(was === 'true');
        // The fold is a CSS rule: only the newest two rows stay drawn
        const css = Array.from(document.querySelectorAll('style'), s => s.textContent ?? '').join('\n');
        expect(css).toMatch(/\.chat-panel\.log-folded[^{]*\.chat-log[^{]*>[^{]*:not\(:nth-last-child\(-n\s*\+\s*2\)\)/);
    });

    it('folds in the square too: one fold for the one log', async () => {
        const ui = await inTheSquare();
        const fold = ui.root.querySelector<HTMLButtonElement>('button.log-fold')!;
        expect(fold).not.toBeNull();
        const was = ui.panel()!.classList.contains('log-folded');
        fold.click();
        ui.detect();
        expect(ui.panel()!.classList.contains('log-folded')).toBe(!was);
    });

    it('keeps the family while the composer is open', async () => {
        const ui = await inTheSquare();
        ui.press('t');
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        expectHudPanel(ui.panel()!);
    });

    it('gives the resting log two controls: its fold and its footer', async () => {
        for (const ui of [await onAFloor(), (TestBed.resetTestingModule(), await inTheSquare())]) {
            const panel = ui.panel()!;
            expect(panel.querySelector('.close-btn')).toBeNull();
            const fold = panel.querySelector<HTMLButtonElement>('.log-head .log-fold')!;
            expect(fold.hasAttribute('libgamebtn')).toBe(true);
            expect(panel.querySelector('.input-row .quick-btn')).not.toBeNull();
            expect(panel.querySelector('.input-row .keyboard-toggle')).not.toBeNull();
            // The panel takes the pointer at rest (the wheel scrolls the
            // log, never the camera), so its controls are reachable by pointer.
            const restingRules = widgetRules().filter(rule => panel.matches(rule.selectorText));
            expect(restingRules.map(rule => rule.style.cssText).join('\n')).toMatch(
                /pointer-events:\s*auto/,
            );
        }
    });
});

/**
 * #3112: the pill used to be `position: fixed` against the VIEWPORT, so on a
 * window wider than the game it straddled the pillarbox bar, and the house's
 * Decorate dock and the 3D walk view's "2D view" sat on top of it in the
 * same corner. The panel is the HUD dock's corner item now, bottom-left on
 * a desktop in every scene, resting and composing (owner 2026-11-06). A
 * touch screen rests it in the dock's other corner (the stick owns the
 * bottom-left) and composes in screen space where the deck leaves room.
 */

describe('ChatWidgetComponent — the HUD dock is where it lives', () => {
    const inDock = (el: Element | null | undefined) => !!el?.closest('app-hud-dock');
    const inWidget = (el: Element | null | undefined) => !!el?.closest('app-chat-widget');

    it('rests in the dock\'s bottom-left lane in the square, the same as on a floor', async () => {
        for (const scene of [Scenes.HubWorld, Scenes.Dungeon]) {
            const ui = await setup(scene);
            if (scene === Scenes.Dungeon) ui.store.startDungeon();
            ui.detect();
            const panel = ui.panel()!;
            expect(inDock(panel), scene).toBe(true);
            expect(panel.classList, scene).toContain('in-dock');
            expect(panel.classList, scene).toContain('dock-start');
            // The desktop head (name tab and control strip on the top edge).
            expect(panel.classList, scene).toContain('tabbed');
            // The live region is the widget's, not the dock's: it must
            // outlive the panel leaving the dock on a touch composer.
            expect(inWidget(ui.root.querySelector('[role="status"]'))).toBe(true);
            expect(ui.root.querySelector('app-hud-dock')?.getAttribute('role')).toBe('group');
            TestBed.resetTestingModule();
        }
    });

    it('composes where it stands on a desktop, and the panel never leaves the dock', async () => {
        const ui = await setup();
        const panel = ui.panel()!;
        ui.pill()!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.panel()).toBe(panel);
        expect(inDock(ui.panel())).toBe(true);
        expect(ui.panel()?.classList).not.toContain('resting');

        ui.press('Escape');
        expect(ui.chat.panelOpen()).toBe(false);
        expect(inDock(ui.panel())).toBe(true);
        expect(ui.panel()?.classList).toContain('resting');
    });

    it('on a touch screen on its side, rests and composes in the top-left lane in town (owner 2026-12-23)', async () => {
        const ui = await setup(Scenes.HubWorld, { touch: true });
        const lane = () => ui.root.querySelector('app-hud-dock .hud-dock-start');
        expect(lane()?.contains(ui.panel()!)).toBe(true);
        expect(ui.panel()?.classList).toContain('dock-left');
        expect(ui.panel()?.classList).not.toContain('dock-start');
        expect(ui.panel()?.classList).not.toContain('tabbed');

        ui.pill()!.click();
        ui.detect();
        expect(lane()?.contains(ui.panel()!), 'opened where it stood').toBe(true);
        expect(ui.panel()?.classList).not.toContain('resting');

        ui.press('Escape');
        expect(inDock(ui.panel())).toBe(true);
    });

    it('takes the desktop\'s bottom-left corner while the touch buttons are hidden (owner 2026-12-23)', async () => {
        const ui = await setup(Scenes.HubWorld, { touch: true });
        TestBed.inject(UiSettingsService).setTouchButtonsHidden(true);
        ui.detect();
        expect(ui.panel()?.classList).toContain('dock-start');
        expect(ui.panel()?.classList).toContain('tabbed');
        expect(ui.panel()?.classList).not.toContain('deck-corners');
        ui.store.startDungeon();
        ui.detect();
        expect(ui.panel()?.classList, 'on a floor too').toContain('dock-start');
    });

    it('held upright, composes in screen space, out of the dock', async () => {
        const ui = await setup(Scenes.Dungeon, { touch: true, portrait: true });
        ui.pill()!.click();
        ui.detect();
        expect(inWidget(ui.panel())).toBe(true);
        expect(ui.panel()?.classList).not.toContain('in-dock');
        expect(ui.root.querySelector('app-hud-dock')?.children).toHaveLength(0);
    });

    /*
     * Owner 2026-12-09: top-right, sideways, the floor's log sat over the
     * minimap and pushed it down. On a floor it takes the dock's start lane,
     * which the dock's touch landscape rule places top-left between the party
     * column and HP / Belly; upright it stays in the band under the canvas.
     */
    it('on a touch screen on its side, rests a floor\'s log on the picture, never the minimap\'s corner', async () => {
        const ui = await setup(Scenes.Dungeon, { touch: true, short: true });
        ui.store.startDungeon();
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        const on = (selector: string) => ui.root.querySelector(`app-hud-dock .hud-dock-picture ${selector}`);
        expect(on('.log-strip')).not.toBeNull();
        expect(ui.root.querySelector('app-hud-dock .hud-dock-start .chat-icon')).toBeNull();
        // Composing stays there too, and Escape puts the lines back.
        ui.press('t');
        ui.detect();
        expect(on('.chat-panel')).toBe(ui.panel());
        ui.press('Escape');
        ui.detect();
        expect([ui.panel(), on('.log-strip') !== null]).toEqual([null, true]);
    });

    it('on a touch screen held upright, keeps a floor\'s log under the canvas, in the end row', async () => {
        const ui = await setup(Scenes.Dungeon, { touch: true, portrait: true });
        ui.store.startDungeon();
        ui.detect();
        expect(inDock(ui.panel())).toBe(true);
        expect(ui.root.querySelector('app-hud-dock .hud-dock-start')).toBeNull();
        expect(ui.panel()?.classList).not.toContain('dock-left');
        expect(ui.panel()?.classList).not.toContain('dock-start');
    });

    it('rests the transcript in the dock once a line exists', async () => {
        const ui = await setup();
        expect(ui.chat.sendTeamTalk('hello there')).toBe(true);
        ui.detect();
        const panel = ui.panel();
        expect(panel?.classList).toContain('resting');
        expect(inDock(panel)).toBe(true);
        expect(panel?.textContent).toContain('hello there');
    });
});

/**
 * One history (owner 2026-11-06): "Messages carry over between hub and
 * dungeon (one history, not two), with the same scrollback … unread
 * handling and system or log lines." The widget is mounted once for the
 * page and `ChatService` holds the entries, so a scene switch changes what
 * the log interleaves (a floor's combat lines), never what was said.
 */
describe('ChatWidgetComponent — one history across scene switches', () => {
    /** The square, in a party with Team Ember. */
    async function inAParty() {
        const ui = await setup(Scenes.HubWorld);
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();
        return ui;
    }

    function enterFloor(ui: Awaited<ReturnType<typeof setup>>): void {
        ui.sceneNow.set({ scene: { key: Scenes.Dungeon } });
        ui.store.startDungeon();
        ui.detect();
    }

    function backToTheSquare(ui: Awaited<ReturnType<typeof setup>>): void {
        ui.store.endDungeon();
        ui.sceneNow.set({ scene: { key: Scenes.HubWorld } });
        ui.detect();
    }

    const logText = (ui: Awaited<ReturnType<typeof setup>>) =>
        [...ui.root.querySelectorAll('[role="log"] .message, [role="log"] .line')].map(
            el => el.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        );

    it('carries the square\'s lines onto the floor, interleaves the combat log, and brings the chat back', async () => {
        const ui = await inAParty();
        const panel = ui.panel()!;
        ui.session.onChat?.({ k: 't', p: '', t: 'meet at the well', ts: 1000, seq: 0 }, 'peer-a');
        expect(ui.chat.sendTeamTalk('on my way')).toBe(true);
        ui.detect();

        enterFloor(ui);
        // The same panel: nothing was torn down and rebuilt for the floor.
        expect(ui.panel()).toBe(panel);
        expect(ui.panel()!.classList).toContain('in-dungeon');
        // One arrival per tick, the way they land in play: within one
        // change detection the transcript has no clock to order them by.
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        ui.session.onChat?.({ k: 't', p: '', t: 'nice hit', ts: 2000, seq: 1 }, 'peer-a');
        ui.detect();
        ui.store.addMessage('The foe fainted.');
        ui.detect();
        const onTheFloor = logText(ui);
        expect(onTheFloor).toHaveLength(5);
        expect(onTheFloor[0]).toContain('meet at the well');
        expect(onTheFloor[1]).toContain('on my way');
        expect(onTheFloor[2]).toContain('Thunder Shock');
        expect(onTheFloor[3]).toContain('nice hit');
        expect(onTheFloor[4]).toContain('The foe fainted.');

        backToTheSquare(ui);
        expect(ui.panel()).toBe(panel);
        expect(ui.panel()!.classList).not.toContain('in-dungeon');
        // Every chat line survives, the floor's said one included; the
        // combat lines were the floor's and stay with it.
        const back = logText(ui);
        expect(back).toHaveLength(3);
        expect(back.join('|')).toContain('meet at the well');
        expect(back.join('|')).toContain('on my way');
        expect(back.join('|')).toContain('nice hit');
        expect(back.join('|')).not.toContain('Thunder Shock');
    });

    it('keeps the unread count, and its name on the footer, across the switch', async () => {
        const ui = await inAParty();
        ui.session.onChat?.({ k: 't', p: '', t: 'meet at the well', ts: 1000, seq: 0 }, 'peer-a');
        ui.detect();
        expect(ui.chat.unread()).toBe(1);
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openUnread');

        enterFloor(ui);
        expect(ui.chat.unread()).toBe(1);
        expect(ui.root.querySelector('.unread')?.textContent?.trim()).toBe('1');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openUnread');

        // Reading it on the floor reads it for the square too.
        ui.press('t');
        ui.press('Escape');
        backToTheSquare(ui);
        expect(ui.chat.unread()).toBe(0);
        expect(ui.root.querySelector('.unread')).toBeNull();
    });

    it('keeps a scrolled-back read position when the scene changes under it', async () => {
        const ui = await inAParty();
        for (let i = 0; i < 3; i++) {
            ui.session.onChat?.({ k: 't', p: '', t: `line ${i}`, ts: 1000 + i, seq: i }, 'peer-a');
        }
        ui.detect();
        const log = ui.root.querySelector<HTMLElement>('[role="log"]')!;
        let scrollTop = 0;
        Object.defineProperty(log, 'scrollTop', {
            configurable: true,
            get: () => scrollTop,
            set: (value: number) => void (scrollTop = value),
        });
        Object.defineProperty(log, 'clientHeight', { configurable: true, value: 100 });
        Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 300 });
        log.scrollTop = 20;
        log.dispatchEvent(new Event('scroll'));

        enterFloor(ui);
        ui.store.addMessage('A combat line');
        ui.detect();
        await ui.fixture.whenStable();
        // The same element, still where the player left it.
        expect(ui.root.querySelector('[role="log"]')).toBe(log);
        expect(log.scrollTop).toBe(20);
    });

    it('a speaker muted in the square stays muted on the floor', async () => {
        const ui = await inAParty();
        ui.session.onChat?.({ k: 't', p: '', t: 'meet at the well', ts: 1000, seq: 0 }, 'peer-a');
        ui.detect();
        ui.press('t');
        ui.detect();
        ui.rows().find(row => row.textContent?.includes('meet at the well'))!.click();
        ui.detect();
        ui.root.querySelector<HTMLButtonElement>('app-chat-line-actions .lib-game-menu-item:last-child')!.click();
        ui.press('Escape');
        ui.press('Escape');
        expect(ui.chat.isMuted('Team Ember')).toBe(true);

        enterFloor(ui);
        ui.session.onChat?.({ k: 't', p: '', t: 'can you hear me', ts: 2000, seq: 1 }, 'peer-a');
        ui.detect();
        expect(logText(ui).join('|')).not.toContain('can you hear me');
    });

    it('announces a peer line politely in either scene, and never a combat line', async () => {
        const ui = await inAParty();
        const status = () => ui.root.querySelector('[role="status"]')?.textContent ?? '';
        ui.session.onChat?.({ k: 't', p: '', t: 'meet at the well', ts: 1000, seq: 0 }, 'peer-a');
        ui.detect();
        expect(status()).toContain('meet at the well');

        enterFloor(ui);
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        expect(status()).not.toContain('Thunder Shock');
        ui.session.onChat?.({ k: 't', p: '', t: 'nice hit', ts: 2000, seq: 1 }, 'peer-a');
        ui.detect();
        expect(status()).toContain('nice hit');
        expect(ui.root.querySelectorAll('[role="status"]')).toHaveLength(1);
    });
});

describe('ChatWidgetComponent — the floor’s log is one panel, bottom-left (owner 2026-11-03)', () => {
    it('rests with its footer as the chat input, the fold arrow top-right, and no close button', async () => {
        const ui = await onAFloor();
        const panel = ui.panel()!;
        expect(panel.classList.contains('resting')).toBe(true);
        expect(panel.closest('app-hud-dock')).not.toBeNull();
        // The footer is there at rest, read-only and a tab stop.
        const input = ui.input()!;
        expect(input).not.toBeNull();
        expect(input.readOnly).toBe(true);
        expect(input.hasAttribute('tabindex')).toBe(false);
        expect(panel.querySelector('.log-head .log-fold')).not.toBeNull();
        expect(panel.querySelector('.close-btn')).toBeNull();
        // The keyboard and send controls are small icons named in words.
        expect(panel.querySelector('.keyboard-toggle')!.getAttribute('aria-label')).toBe('story.chat.keyboard.title');
        expect(panel.querySelector('.keyboard-toggle')!.textContent!.trim()).toBe('');
    });

    it('a click on the resting footer opens the composer where it stands', async () => {
        const ui = await onAFloor();
        ui.input()!.dispatchEvent(new FocusEvent('focus'));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.panel()!.closest('app-hud-dock')).not.toBeNull();
        expect(ui.panel()!.querySelector('.close-btn')).toBeNull();
        // The corner arrow is the way out.
        expect(ui.panel()!.querySelector('.log-head .log-fold')).not.toBeNull();
    });

    it('a typed line lands in the log, and the panel stays', async () => {
        const ui = await onAFloor();
        ui.canvas.tabIndex = -1;
        ui.canvas.focus();
        ui.press('Enter');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        const input = ui.input()!;
        input.value = 'hello team';
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        const panel = ui.panel()!;
        expect(panel.querySelector('[role="log"]')!.textContent).toContain('hello team');
        expect(panel.querySelector('.input-row')).not.toBeNull();
    });

    it('takes pointer events at rest, so a wheel scrolls it instead of reaching the canvas', async () => {
        const ui = await onAFloor();
        const panel = ui.panel()!;
        expect(panel.classList).toContain('resting');
        expect(getComputedStyle(panel).pointerEvents).toBe('auto');
        const sheet = Array.from(document.styleSheets)
            .map(s => s.ownerNode?.textContent ?? '')
            .find(text => text.includes('.talk-open'))!;
        expect(sheet).toMatch(/\.chat-log[^{]*\{[^}]*scrollbar-width:\s*thin/);
    });
});

/**
 * Owner, 2026-11-04: the floor's log "needs a little more space", and its
 * "Collapse arrow ... and the scrollbar are overflowing ontop of each
 * other". Pinned on the stylesheet, since jsdom lays nothing out; the
 * layout itself is measured by the dungeon HUD (HUD_BAR_INLINE_START_VAR).
 */
describe('ChatWidgetComponent — one line over the dungeon’s bar (PhoneLayoutService.logOverBar)', () => {
    /** A floor in a window short of room. */
    async function onALineFloor() {
        const ui = await onAFloor();
        TestBed.inject(PhoneLayoutService).setHudBox({ width: 1280, height: 720 });
        ui.detect();
        return ui;
    }

    it('rests folded, with a chat button that opens it on the text field', async () => {
        const ui = await onALineFloor();
        const panel = ui.panel()!;
        expect(panel.classList.contains('over-bar')).toBe(true);
        expect(panel.classList.contains('log-folded')).toBe(true);
        panel.querySelector<HTMLButtonElement>('.compact-chat')!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('Enter opens it, and a line sent puts it back to one line', async () => {
        const ui = await onALineFloor();
        ui.press('Enter');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        const input = ui.input()!;
        input.value = 'hello floor';
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.panel()!.classList.contains('log-folded')).toBe(true);
        expect(ui.panel()!.querySelector('.chat-log')!.textContent).toContain('hello floor');
    });
});

describe('ChatWidgetComponent — the floor log takes what the bar leaves (owner 2026-11-04)', () => {
    const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const source = readFileSync(
        join(appRoot, 'src/app/features/multiplayer/ui/chat/chat-widget.component.ts'),
        'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, '');
    /**
     * Every top-level rule whose selector list holds exactly `selector`: its
     * own rule and the ones it shares with others, concatenated.
     */
    const rule = (selector: string): string => {
        const bodies: string[] = [];
        for (const anchor of [`\n            ${selector} {`, `\n            ${selector},`]) {
            const start = source.indexOf(anchor);
            if (start > -1) bodies.push(source.slice(start, source.indexOf('\n            }', start)));
        }
        expect(bodies.length, `${selector} rule`).toBeGreaterThan(0);
        return bodies.join('\n');
    };

    it('grows past its floor up to where the bar starts, in em, never under the floor', () => {
        const panel = rule('.chat-panel.dock-start');
        // The floor is the lane (100% less the margin), the old width; the
        // grown width reads the bar's published start, less the panel's own
        // 16 design px inset and a 16 design px gutter (32 design px is
        // 32/36 em), capped at a reading measure in em.
        expect(panel).toMatch(
            /width:\s*max\(\s*calc\(100% - \(#\{design-em\(16px\)\} - 12px\)\),\s*min\(calc\(var\(--hud-bar-inline-start, 0px\) - #\{design-em\(32px\)\}\), ([\d.]+)em\)\s*\);/,
        );
        // A flex item of the lane, which stays at the floor width: without
        // this the lane would shrink it straight back.
        expect(panel).toMatch(/flex:\s*none;/);
        // ...and '.chat-panel.in-dock' caps a docked panel at its lane.
        expect(panel).toMatch(/max-width:\s*none;/);
    });

    it('keeps the fold arrow out of the transcript, on the panel top edge', () => {
        // .tabbed: docked in the corner (.dock-start) or moved (.floating).
        const fold = rule('.chat-panel.tabbed .log-fold');
        expect(fold).toMatch(/top:\s*calc\(var\(--chat-strip-btn\) \/ -2\);/);
        expect(rule('.chat-panel.tabbed')).toMatch(/--chat-strip-btn:\s*max\(24px, 1\.1em\);/);
        // Not a transform: the button press offset is one, and would undo it.
        expect(fold).not.toMatch(/transform:/);
        expect(fold).toMatch(/pointer-events:\s*auto;/);
        const log = rule('.chat-panel.tabbed .chat-log');
        expect(log).toMatch(/scrollbar-gutter:\s*stable;/);
        // No arrow-sized hole beside the text any more.
        expect(log).not.toMatch(/padding-inline-end:\s*max\(24px/);
    });
});

describe('ChatWidgetComponent — the café on a touch screen (#1341’s review)', () => {
    it('rests as its icon alone, which opens the composer, and only there', async () => {
        const ui = await setup(Scenes.Restaurant, { touch: true });
        const icon = () => ui.root.querySelector<HTMLButtonElement>('app-hud-dock button.chat-icon');
        expect(icon()).not.toBeNull();
        expect(ui.root.querySelector('.chat-panel')).toBeNull();
        expect(icon()!.getAttribute('aria-label')).toBe('story.chat.openNoParty');
        expect(icon()!.hasAttribute('tabindex')).toBe(false);
        icon()!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(icon()).toBeNull();
        expect(ui.panel()).not.toBeNull();
    });

    it('keeps the whole resting panel in the café on a desktop, and in the town on a touch screen on its side', async () => {
        const desk = await setup(Scenes.Restaurant);
        expect(desk.root.querySelector('button.chat-icon')).toBeNull();
        expect(desk.pill()).not.toBeNull();
        TestBed.resetTestingModule();
        const town = await setup(Scenes.HubWorld, { touch: true });
        expect(town.root.querySelector('button.chat-icon')).toBeNull();
        expect(town.pill()).not.toBeNull();
    });
});

/**
 * Polish pass 2026-11-22: on a phone held upright the town's maps fill the
 * screen above the deck like the café (PORTRAIT_FILL_SCENES), and the deck
 * keeps only the icon's band under its shoulder row.
 */
describe('ChatWidgetComponent — the town on a phone held upright', () => {
    it.each([Scenes.HubWorld, Scenes.DistrictNorth, Scenes.DistrictSouth])(
        'rests as its icon in %s, which opens the composer',
        async scene => {
            const ui = await setup(scene, { touch: true, portrait: true });
            const icon = () => ui.root.querySelector<HTMLButtonElement>('app-hud-dock button.chat-icon');
            expect(icon()).not.toBeNull();
            expect(ui.root.querySelector('.chat-panel')).toBeNull();
            icon()!.click();
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
            expect(icon()).toBeNull();
            expect(ui.panel()).not.toBeNull();
        },
    );

    it('keeps the resting panel on a floor and in a scene that does not fill', async () => {
        const plot = await setup(Scenes.Plot, { touch: true, portrait: true });
        expect(plot.root.querySelector('button.chat-icon')).toBeNull();
        expect(plot.pill()).not.toBeNull();
    });
});

/**
 * The same report's other half: a 390px window drew the resting field 20px
 * wide ("En" of its placeholder). jsdom lays nothing out, so this pins the
 * rules that hold the field open; the captures in
 * records/review/portrait-town/ show them laid out.
 */
describe('ChatWidgetComponent — the field never collapses (polish pass 2026-11-22)', () => {
    const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const styles = (file = 'chat-widget'): string =>
        readFileSync(join(appRoot, `src/app/features/multiplayer/ui/chat/${file}.component.ts`), 'utf8').replace(
            /\/\*[\s\S]*?\*\//g,
            '',
        );

    it('holds the field at 120px or more', () => {
        expect(styles()).toMatch(/\.talk-input\s*\{[^}]*min-width:\s*120px;/);
    });

    it('folds Quick Chat to its icon under a row width, keeping the words as its name', async () => {
        const css = styles();
        expect(css).toMatch(/container:\s*chat-row\s*\/\s*inline-size/);
        // The fold is the label's own (ChatQuickLabelComponent).
        const fold = styles('chat-quick-label');
        expect(fold).toMatch(/@container chat-row \(width < calc\(120px \+ 12em\)\) \{\s*:host \{/);
        const ui = await setup();
        const quick = ui.root.querySelector<HTMLButtonElement>('.quick-btn');
        const label = quick?.querySelector('.quick-label');
        expect(label?.textContent?.trim()).toBe('story.chat.quick');
        expect(tooltipText(quick)).toBe('story.chat.quick');
    });

    it('gives the panel a floor wide enough for the folded footer, never wider than the screen', () => {
        const css = styles();
        expect(css).toMatch(/min-width:\s*min\(calc\(140px \+ 10em\), calc\(100dvw - 24px\)\)/);
        expect(css).toMatch(/min-width:\s*min\(340px, calc\(100dvw - 24px\)\)/);
    });
});

/**
 * Owner, 2026-11-10: "the log chat, both in dungeons and outside, should be
 * taller. Expanding it currently scrolls to the TOP of the log." New lines
 * arrive at the bottom, so expanding (and opening) must land on the newest
 * line, unless the player had scrolled up in the expanded log to read back.
 *
 * jsdom lays nothing out and its scrollTop is a no-op, so every log box is
 * given a scroll model here: a 100px viewport over 300px of rows that the
 * fold cuts to 40px, with the browser's clamp of scrollTop into what is left
 * and the scroll event that clamp fires.
 */
describe('ChatWidgetComponent — expanding the log lands on the newest line (owner 2026-11-10)', () => {
    const FULL = 300;
    const FOLDED = 40;
    const VIEW = 100;

    function scrollModel(): void {
        const tops = new WeakMap<Element, number>();
        const isLog = (el: Element) => el.getAttribute('role') === 'log';
        const folded = (el: Element) => !!el.closest('.chat-panel.log-folded');
        const height = (el: Element) => (folded(el) ? FOLDED : FULL);
        const clamp = (el: Element, value: number) => Math.max(0, Math.min(value, height(el) - Math.min(VIEW, height(el))));
        // Own properties of HTMLElement.prototype, shadowing jsdom's on
        // Element.prototype, so deleting them puts jsdom's back.
        const proto = HTMLElement.prototype;
        Object.defineProperty(proto, 'scrollHeight', {
            configurable: true,
            get(this: HTMLElement) { return isLog(this) ? height(this) : 0; },
        });
        Object.defineProperty(proto, 'clientHeight', {
            configurable: true,
            get(this: HTMLElement) { return isLog(this) ? Math.min(VIEW, height(this)) : 0; },
        });
        Object.defineProperty(proto, 'scrollTop', {
            configurable: true,
            get(this: HTMLElement) { return isLog(this) ? clamp(this, tops.get(this) ?? 0) : 0; },
            set(this: HTMLElement, value: number) {
                if (!isLog(this)) return;
                tops.set(this, clamp(this, value));
            },
        });
        onTestFinished(() => {
            for (const key of ['scrollTop', 'scrollHeight', 'clientHeight']) {
                delete (proto as unknown as Record<string, unknown>)[key];
            }
        });
    }

    async function aBusyFloor() {
        scrollModel();
        const ui = await onAFloor();
        for (let i = 0; i < 12; i++) ui.store.addMessage(`line ${i}`);
        ui.detect();
        await ui.fixture.whenStable();
        return ui;
    }

    const log = (ui: Awaited<ReturnType<typeof setup>>) => ui.root.querySelector<HTMLElement>('[role="log"]')!;
    const fold = (ui: Awaited<ReturnType<typeof setup>>) => ui.root.querySelector<HTMLButtonElement>('button.log-fold')!;

    /** Press the fold arrow, and let the browser clamp the box and fire its scroll the way it would. */
    async function pressFold(ui: Awaited<ReturnType<typeof setup>>) {
        fold(ui).click();
        ui.detect();
        const box = log(ui);
        // The clamp into the new height: the getter clamps, the write keeps it.
        const clamped = box.scrollTop;
        box.scrollTop = clamped;
        box.dispatchEvent(new Event('scroll'));
        ui.detect();
        await ui.fixture.whenStable();
    }

    it('expands at the newest line, not the oldest', async () => {
        const ui = await aBusyFloor();
        expect(ui.panel()!.classList.contains('log-folded')).toBe(false);
        expect(log(ui).scrollTop).toBe(FULL - VIEW);

        await pressFold(ui);
        expect(ui.panel()!.classList.contains('log-folded')).toBe(true);
        // Folded, the box is too short to scroll: the browser put it at 0.
        expect(log(ui).scrollTop).toBe(0);

        await pressFold(ui);
        expect(ui.panel()!.classList.contains('log-folded')).toBe(false);
        expect(log(ui).scrollTop).toBe(FULL - VIEW);
    });

    it('expands at the newest line in the square too, and after lines arrive while folded', async () => {
        scrollModel();
        const ui = await setup(Scenes.HubWorld);
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();
        for (let seq = 0; seq < 6; seq++) {
            ui.session.onChat?.({ k: 't', p: '', t: `line ${seq}`, ts: 1000 + seq, seq }, 'peer-a');
        }
        ui.detect();
        await pressFold(ui);
        ui.session.onChat?.({ k: 't', p: '', t: 'said while folded', ts: 2000, seq: 6 }, 'peer-a');
        ui.detect();
        await ui.fixture.whenStable();

        await pressFold(ui);
        expect(log(ui).scrollTop).toBe(FULL - VIEW);
    });

    it('keeps a read position the player scrolled back to, across a fold and back', async () => {
        const ui = await aBusyFloor();
        log(ui).scrollTop = 30;
        log(ui).dispatchEvent(new Event('scroll'));
        ui.detect();

        await pressFold(ui);
        await pressFold(ui);
        expect(log(ui).scrollTop).toBe(30);

        // ...and a line arriving after does not pull them down either.
        ui.store.addMessage('a new line');
        ui.detect();
        await ui.fixture.whenStable();
        expect(log(ui).scrollTop).toBe(30);
    });

    it('opens the composer at the newest line, even from a scrolled-back log', async () => {
        const ui = await aBusyFloor();
        log(ui).scrollTop = 30;
        log(ui).dispatchEvent(new Event('scroll'));
        ui.detect();

        ui.press('t');
        await ui.fixture.whenStable();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(log(ui).scrollTop).toBe(FULL - VIEW);
    });

    it('keeps focus on the fold arrow through a keyboard fold and unfold, where its ring draws', async () => {
        const ui = await aBusyFloor();
        fold(ui).focus();
        expect(document.activeElement).toBe(fold(ui));
        // Enter or Space on a native button is its click.
        await pressFold(ui);
        expect(document.activeElement).toBe(fold(ui));
        expect(fold(ui).getAttribute('aria-expanded')).toBe('false');
        await pressFold(ui);
        expect(document.activeElement).toBe(fold(ui));
        expect(fold(ui).getAttribute('aria-expanded')).toBe('true');
        // A libGameBtn: the app's one game focus ring (styles.scss) is what
        // paints it, so no local focus style can hide it.
        expect(fold(ui).hasAttribute('libgamebtn')).toBe(true);
    });
});

/**
 * The heights behind "taller" (owner 2026-11-10), pinned on the stylesheet
 * since jsdom lays nothing out. The phone half, that the panel stops above
 * the deck's controls, is the published room (touch-deck-band.spec.ts holds
 * its arithmetic on real measured decks).
 */
describe('ChatWidgetComponent — a taller log, within limits (owner 2026-11-10)', () => {
    const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const source = readFileSync(
        join(appRoot, 'src/app/features/multiplayer/ui/chat/chat-widget.component.ts'),
        'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, '');

    /** The body of the first rule written against exactly `selector`, at any indent. */
    const rule = (selector: string, from = 0): string => {
        const match = new RegExp(`\\n( *)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{`).exec(source.slice(from));
        expect(match, `${selector} rule`).not.toBeNull();
        const start = from + match!.index;
        // Its own closing brace, at its own indent: a Sass #{} inside closes nothing.
        return source.slice(start, source.indexOf(`\n${match![1]}}`, start + 1));
    };

    it('stands the desktop log taller than the bottom bar, capped on a short window', () => {
        const height = Number(/\$log-height:\s*(\d+)px;/.exec(source)?.[1]);
        // The bar is 156 design px (_dungeon-hud-chrome.scss); the log
        // showed three lines at that height.
        expect(height).toBeGreaterThan(156);
        expect(height).toBeLessThanOrEqual(300);
        const panel = rule('.chat-panel.dock-start');
        // The old set height is the floor now (owner 2026-12-06, below):
        // the panel stands at least that tall, resting or composing, and
        // grows with its history up to --chat-dock-h at rest.
        expect(panel).toMatch(/--chat-dock-floor:\s*min\(#\{design-em\(\$log-height\)\}, 40dvh\);/);
        expect(panel).toMatch(/--chat-dock-h:\s*max\(\s*var\(--chat-dock-floor\),/);
        expect(panel).toMatch(/height:\s*auto;\s*min-height:\s*var\(--chat-dock-floor\);/);
        expect(rule('.chat-panel.dock-start.resting')).toMatch(/max-height:\s*var\(--chat-dock-h\);/);
        // Folded or faded, the floor lets go (the newest two lines, the footer).
        expect(source).toMatch(
            /\.chat-panel\.dock-start\.log-folded,\s*\.chat-panel\.dock-start\.resting\.idle \{\s*min-height:\s*0;/,
        );
    });

    it('grows with the canvas box on a desktop, up to the party column’s natural foot (owner 2026-12-06)', () => {
        // A share of the box, never more than the 40% that capped it before.
        const share = Number(/\$log-share:\s*([\d.]+);/.exec(source)?.[1]);
        expect(share).toBeGreaterThan(0.22); // 240 of 1080: the old height
        expect(share).toBeLessThanOrEqual(0.4);
        const panel = rule('.chat-panel.dock-start');
        // The box in screen px is the design box times the scale, both on :root.
        expect(panel).toMatch(/--chat-box-h:\s*calc\(var\(--ui-box-h, 1080px\) \* var\(--ui-scale, 1\)\);/);
        expect(panel).toMatch(/calc\(var\(--chat-box-h\) \* #\{\$log-share\}\)/);
        // Held short of the party column (its drop and gap: 32 design px),
        // which the dungeon HUD publishes (HUD_PARTY_BLOCK_END_VAR).
        expect(panel).toMatch(
            /calc\(var\(--chat-box-h\) - var\(--hud-party-block-end, 0px\) - #\{design-em\(32px\)\}\)/,
        );
    });

    it('lets the transcript take the deck’s whole room on a touch screen on its side', () => {
        const landscape = '@media (hover: none) and (pointer: coarse) and (orientation: landscape) {';
        const at = source.indexOf(`${landscape}\n                .chat-panel:where(.deck-corners).in-dock .chat-log {`);
        expect(at).toBeGreaterThan(-1);
        expect(source.slice(at, at + 200)).toMatch(/\.in-dock \.chat-log \{\s*max-height:\s*none;/);
    });

    it('raises the transcript caps off the desktop dock too', () => {
        expect(rule('.chat-log')).toMatch(/max-height:\s*min\(12em, 34dvh\);/);
        const touch = source.indexOf('@media (hover: none) and (pointer: coarse) {');
        expect(rule('.chat-log', touch)).toMatch(/max-height:\s*min\(14em, 36dvh\);/);
    });

    it('stops the resting panel on a touch screen at the room the deck publishes, the transcript giving way first', () => {
        const at = source.indexOf('var(--pmd-touch-dock-room');
        expect(at).toBeGreaterThan(-1);
        const block = source.slice(source.lastIndexOf('@media (hover: none) and (pointer: coarse) {', at), at + 700);
        expect(block).toMatch(/\.chat-panel\.in-dock \{\s*max-height:\s*var\(--pmd-touch-dock-room, 48dvh\);/);
        // Resting and composing (a friend's name over the log, #7270), never
        // under the on-screen keyboard, whose panel scrolls instead.
        expect(block).toMatch(/\.chat-panel:not\(\.with-keyboard\) \.chat-log \{\s*flex-shrink:\s*1;/);
    });
});

/**
 * Owner playtest 2026-11-14, on main: "when I click out of the chat log, it
 * doesn't unexpand back to the normal view. and i see no way to collapse, i
 * see the X button, when I click it, then the expand/collapse arrow button
 * appears but then it disappears … The expand/collapse icon in the corner
 * should always be there. No need for an X button on top of that … Can move
 * the chat help to an info icon where the X button used to be".
 *
 * The rules, as states a player is in: the corner arrow exists in every one
 * of them, and a pointer outside the composer puts it away with the draft
 * kept. The help behind that info icon is gone since 2026-12-26 (owner).
 */
/**
 * The landscape pass (owner 2026-11-30, an iPhone 13 Pro held sideways, at
 * 844x390 and about 844x300 with Safari's tabs: "the chat bar takes up no
 * height"). On a touch screen that short, off a floor, the chat rests as its
 * icon top left and opens in that corner, over L (owner 2026-12-24; a
 * full-height side panel on the right before 2026-12-23). It replaced the operator's one row (2026-11-23), whose composer
 * kept the transcript to nothing. The browser half (a usable height at
 * 844x300, the safe area) is `e2e/tests/camp-phone-layout.spec.ts`.
 */
/**
 * Whiscash Pond covers the canvas and the dock, and counts as an open dialog,
 * so the chat was under it and every way in stood down (owner 2026-12-26). A
 * full view that opens a `HudDockView` has the chat inside it instead.
 */
describe('ChatWidgetComponent — over a full view', () => {
    /** The view's surface: its two lanes, and the control focus goes back to. */
    @Component({
        imports: [HudDockLaneComponent],
        template: `
            <div aria-modal="true">
                <button type="button" class="cast">Cast</button>
                <app-hud-dock-lane class="over" side="view" />
                <app-hud-dock-lane class="next" side="beside" />
            </div>
        `,
    })
    class FullViewHost {}

    async function over(compact = false) {
        const ui = await setup(Scenes.HubWorld, { touch: compact, portrait: compact });
        ui.modalOpen.set(true);
        const view = TestBed.createComponent(FullViewHost);
        // TestBed takes the first component off the page for the second.
        document.body.append(ui.root);
        onTestFinished(() => ui.root.remove());
        const lanes = (view.nativeElement as HTMLElement).querySelector<HTMLElement>('[aria-modal]')!;
        const cast = lanes.querySelector<HTMLButtonElement>('.cast')!;
        const close = TestBed.inject(HudDockService).openView({ compact: signal(compact), focusBack: () => cast.focus() });
        const detect = () => {
            // The item's side is the widget's to say, its place the lanes'.
            for (let pass = 0; pass < 2; pass++) for (const fixture of [ui.fixture, view]) fixture.detectChanges();
        };
        detect();
        cast.focus();
        const key = (name: string) => {
            const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
            (document.activeElement ?? document.body).dispatchEvent(event);
            detect();
            return event;
        };
        const panel = () => lanes.querySelector<HTMLElement>('.chat-panel');
        const side = () => panel()?.closest('app-hud-dock-lane')?.className;
        return { ...ui, cast, lanes, close, detect, key, panel, side };
    }
    const timers = () => {
        vi.useFakeTimers();
        onTestFinished(() => void vi.useRealTimers());
    };

    it('draws its resting panel in the view, not in the covered dock, and T opens it there', async () => {
        const ui = await over();
        timers();
        expect(ui.root.querySelector('app-hud-dock .chat-panel')).toBeNull();
        expect(ui.panel()!.classList).toContain('resting');
        expect(ui.key('t').defaultPrevented).toBe(true);
        expect(ui.chat.panelOpen()).toBe(true);
        vi.runAllTimers();
        expect(document.activeElement).toBe(ui.lanes.querySelector('.talk-input'));
        // Escape is the composer's, never the view's too, and focus goes back to the view.
        const heard = vi.fn();
        document.addEventListener('keydown', heard);
        onTestFinished(() => document.removeEventListener('keydown', heard));
        ui.key('Escape');
        vi.runAllTimers();
        expect(heard).not.toHaveBeenCalled();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(document.activeElement).toBe(ui.cast);
    });

    it('has the field ready to type in before the key that opens it is over', async () => {
        const ui = await over();
        // No timer runs here: on a slow computer the next letters are queued ahead of one.
        timers();
        ui.cast.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }));
        const input = ui.lanes.querySelector<HTMLInputElement>('.talk-input')!;
        expect(document.activeElement).toBe(input);
        expect(input.readOnly).toBe(false);
        ui.detect();
        expect(input.readOnly).toBe(false);
        expect(document.activeElement).toBe(input);
    });

    it('takes focus with the render that draws the field, where the view is short of room', async () => {
        const ui = await over(true);
        timers();
        ui.key('t');
        TestBed.tick();
        const input = ui.lanes.querySelector<HTMLInputElement>('.talk-input');
        expect(input).not.toBeNull();
        expect(document.activeElement).toBe(input);
    });

    it('sends what is typed and lets none of it reach the page', async () => {
        const ui = await over();
        timers();
        ui.key('t');
        vi.runAllTimers();
        const heard = vi.fn();
        document.addEventListener('keydown', heard);
        onTestFinished(() => document.removeEventListener('keydown', heard));
        for (const name of ['e', ' ', 't']) ui.key(name);
        expect(heard).not.toHaveBeenCalled();
        const input = ui.lanes.querySelector<HTMLInputElement>('.talk-input')!;
        input.value = 'nice catch';
        input.dispatchEvent(new Event('input'));
        ui.key('Enter');
        expect(ui.chat.entries().at(-1)?.text).toBe('nice catch');
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('leaves Enter to the view, and its hints name T', async () => {
        const ui = await over();
        ui.cast.blur();
        expect(ui.key('Enter').defaultPrevented).toBe(false);
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.lanes.querySelector('.talk-input')?.getAttribute('aria-keyshortcuts')).toBe('T');
    });

    it('stands down under a dialog raised over the view, and with no place in it', async () => {
        const ui = await over();
        ui.panes.set(true);
        ui.key('t');
        expect(ui.chat.panelOpen()).toBe(false);
        ui.panes.set(false);
        ui.close();
        ui.detect();
        expect(ui.panel()).toBeNull();
        ui.key('t');
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('rests as its icon where the view is short of room, and composes beside the scene', async () => {
        const ui = await over(true);
        timers();
        const icon = () => ui.lanes.querySelector<HTMLButtonElement>('.chat-icon');
        expect(ui.panel()).toBeNull();
        icon()!.click();
        ui.detect();
        expect(ui.side()).toBe('next');
        expect(icon()).toBeNull();
        vi.runAllTimers();
        ui.key('Escape');
        vi.runAllTimers();
        expect(icon()).not.toBeNull();
        expect(document.activeElement).toBe(ui.cast);
    });

    it('ignores a place the player dragged the town\'s panel to, and offers no handles', async () => {
        const ui = await over();
        TestBed.inject(UiSettingsService).setChatLayout({ x: 0.5, y: 0.5, widthEm: 20, heightEm: 12 });
        ui.detect();
        expect(ui.panel()!.classList).not.toContain('floating');
        expect(ui.lanes.querySelector('.log-handle')).toBeNull();
    });

    it('takes the pad while composing, with the on-screen keyboard, and B gives it back', async () => {
        const ui = await over();
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        expect(ui.claims).toHaveLength(0);
        pad.press(LibGamepadButton.SELECT);
        ui.detect();
        expect(ui.claims).toHaveLength(1);
        expect(ui.claims[0].selfDriven).toBe(true);
        expect(ui.claims[0].element).toBe(ui.panel());
        expect(ui.lanes.querySelector('app-chat-keyboard')).not.toBeNull();
        pad.press(LibGamepadButton.B);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        // The held B's repeats must not leave the view.
        expect(ui.ignoreHeldCancel).toHaveBeenCalled();
        expect(ui.claims.filter(claim => claim.selfDriven)).toHaveLength(0);
    });

    it('lets the walk go on from its resting controls, and B there goes back to the view', async () => {
        const ui = await over();
        ui.lanes.querySelector<HTMLElement>('.chat-log')!.focus();
        ui.detect();
        expect(ui.claims).toHaveLength(1);
        expect(ui.claims[0].selfDriven).toBe(false);
        expect(ui.claims[0].element).toBe(ui.lanes);
        ui.claims[0].cancel();
        ui.detect();
        expect(document.activeElement).toBe(ui.cast);
        expect(ui.claims).toHaveLength(0);
    });

    it('waits for a press outside to finish before it goes, so what was pressed is still there to click', async () => {
        const ui = await over();
        timers();
        ui.key('t');
        vi.runAllTimers();
        ui.cast.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
        // The browser moves focus on the mousedown, before the click.
        ui.cast.focus();
        vi.advanceTimersByTime(5_000);
        expect(ui.chat.panelOpen()).toBe(true);
        ui.cast.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
        ui.cast.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        vi.advanceTimersByTime(1);
        expect(ui.chat.panelOpen()).toBe(false);
        vi.runAllTimers();
        expect(document.activeElement).toBe(ui.cast);
        // A press with no click (a drag) puts it away too, a little later.
        ui.key('t');
        vi.runAllTimers();
        ui.cast.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
        ui.cast.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
        vi.advanceTimersByTime(BALANCE.touchDeckTapSettleMs);
        expect(ui.chat.panelOpen()).toBe(false);
    });
});

describe('ChatWidgetComponent — a phone on its side: the icon, then the panel over L', () => {
    const icon = (ui: Awaited<ReturnType<typeof setup>>) =>
        ui.root.querySelector<HTMLButtonElement>('app-hud-dock button.chat-icon');
    const corner = (ui: Awaited<ReturnType<typeof setup>>) =>
        ui.root.querySelector<HTMLButtonElement>('.log-head button.log-fold');

    it.each([Scenes.Plot, Scenes.HubWorld, Scenes.HomeRoom])('rests as its icon in %s, with no resting panel', async scene => {
        const ui = await setup(scene, { touch: true, short: true });
        expect(icon(ui)).not.toBeNull();
        expect(ui.panel()).toBeNull();
        expect(icon(ui)!.getAttribute('aria-label')).toBeTruthy();
    });

    it('opens the composer from the icon in the same lane, and the corner arrow puts it back to the icon', async () => {
        const ui = await setup(Scenes.Plot, { touch: true, short: true });
        icon(ui)!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        const panel = ui.panel()!;
        expect(panel.classList.contains('dock-left')).toBe(true);
        expect(ui.root.querySelector('app-hud-dock .hud-dock-start')?.contains(panel)).toBe(true);
        // The transcript is there to read, not folded away.
        expect(panel.querySelector('.chat-log')).not.toBeNull();
        expect(corner(ui)!.getAttribute('aria-expanded')).toBe('true');
        corner(ui)!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.panel()).toBeNull();
        expect(icon(ui)).not.toBeNull();
    });

    it('is only for a short touch screen off a floor', async () => {
        const tall = await setup(Scenes.HubWorld, { touch: true });
        expect(tall.panel()).not.toBeNull();
        expect(icon(tall)).toBeNull();
        TestBed.resetTestingModule();
        const desk = await setup(Scenes.Plot, { short: true });
        expect(icon(desk)).toBeNull();
        TestBed.resetTestingModule();
        const floor = await setup(Scenes.Dungeon, { touch: true, short: true });
        floor.store.startDungeon();
        floor.detect();
        expect(icon(floor)).toBeNull();
        // The floor rests as the log's newest lines, which open the log.
        expect(floor.panel()).toBeNull();
        floor.store.addMessage('Pikachu used Thunder Shock!');
        floor.detect();
        expect(floor.root.querySelector('.log-strip')).not.toBeNull();
    });

    it('stands beside L for what is taller than a few lines: Quick Chat and the on-screen keyboard', async () => {
        const ui = await setup(Scenes.HubWorld, { touch: true, short: true });
        icon(ui)!.click();
        ui.detect();
        expect(ui.panel()!.classList).not.toContain('tall');
        ui.root.querySelector<HTMLButtonElement>('.keyboard-toggle')!.click();
        ui.detect();
        expect(ui.panel()!.classList).toContain('tall');
        ui.root.querySelector<HTMLButtonElement>('.keyboard-toggle')!.click();
        ui.detect();
        expect(ui.panel()!.classList).not.toContain('tall');
        ui.root.querySelector<HTMLButtonElement>('.quick-btn')!.click();
        ui.detect();
        expect(ui.panel()!.classList).toContain('tall');
    });

    it('opens in the dock\'s own left inset over L, and beside L only where that has no height', () => {
        const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const read = (path: string) => readFileSync(join(appRoot, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        const dock = read('src/app/shared/components/overlays/hud-dock/hud-dock.component.ts');
        const at = dock.indexOf('.hud-dock-start:has(.chat-panel:not(.resting, .in-dungeon)) {');
        expect(at).toBeGreaterThan(-1);
        const rule = dock.slice(at, dock.indexOf('}', at));
        expect(rule).toMatch(/--lane-over: calc\(var\(--pmd-touch-shoulder-room, 48dvh\) - var\(--hud-dock-host-top\)\);/);
        // 0 while 120px or more is free over L, else right of L and the stick.
        expect(rule).toMatch(/left: clamp\(0px, \(120px - var\(--lane-over\)\) \* 1000, var\(--lane-beside\)\);/);
        expect(rule).toMatch(/--lane-beside: max\(0px, calc\(var\(--pmd-touch-bar-left, 0px\) - var\(--hud-dock-host-left\)\)\);/);
        expect(rule).toMatch(/--lane-room: min\(max\(var\(--lane-over\), \(120px - var\(--lane-over\)\) \* 1000\), var\(--lane-down\)\);/);
        const chat = read('src/app/features/multiplayer/ui/chat/chat-widget.component.ts');
        expect(chat).toMatch(/\.dock-left:not\(\.resting, \.in-dungeon\) \{\s*max-height: var\(--lane-room, 48dvh\);/);
    });
});

/**
 * Player feedback 2026-12-04 (an Ayn Thor, an iPhone 16e after rotating):
 * "the corner arrow does not collapse the log" on a touch screen held
 * sideways. The chevron flipped and the panel did not change, because the
 * fold drew the newest two lines and the deck's room had already capped the
 * panel at about that. On its side the log is on the picture now, and the
 * touch row's button opens and closes it (owner 2026-12-27).
 *
 * jsdom lays nothing out, so this reads which of the widget's emitted rules
 * apply to each element on a given screen (its media blocks evaluated
 * against that screen), and counts the rows a player would see. The pixel
 * half, the panel's real height before and after each tap on a phone turned
 * both ways, is `e2e/tests/ui-scale-probe.spec.ts`'s portrait phone.
 */
describe('ChatWidgetComponent — the corner arrow on a touch screen turned either way (player feedback 2026-12-04)', () => {
    type Screen = Readonly<Record<string, string>>;
    const SIDEWAYS: Screen = { hover: 'none', pointer: 'coarse', orientation: 'landscape' };
    const UPRIGHT: Screen = { hover: 'none', pointer: 'coarse', orientation: 'portrait' };

    /** A media list against a screen: every feature of one of its queries must be the screen's. */
    const mediaApplies = (mediaText: string, screen: Screen): boolean =>
        mediaText.split(',').some(query =>
            query
                .trim()
                .split(/\s+and\s+/)
                .every(part => {
                    const feature = /^\(\s*([\w-]+)\s*:\s*([\w-]+)\s*\)$/.exec(part.trim());
                    return !!feature && screen[feature[1]] === feature[2];
                }),
        );

    /** The widget's style rules that apply on `screen`, in source order. */
    function rulesOn(screen: Screen): CSSStyleRule[] {
        const rules: CSSStyleRule[] = [];
        const walk = (list: CSSRuleList) => {
            for (const rule of Array.from(list)) {
                if (rule instanceof CSSStyleRule) rules.push(rule);
                else if (rule instanceof CSSMediaRule && mediaApplies(rule.media.mediaText, screen)) walk(rule.cssRules);
            }
        };
        for (const sheet of Array.from(document.styleSheets)) {
            if ((sheet.ownerNode?.textContent ?? '').includes('.talk-open')) walk(sheet.cssRules);
        }
        expect(rules.length, 'the chat widget emitted no stylesheet').toBeGreaterThan(0);
        return rules;
    }

    /** The last value `property` is given on `el` by a rule that applies on `screen`. */
    function declared(el: Element, property: string, screen: Screen): string {
        let value = '';
        for (const rule of rulesOn(screen)) {
            const own = rule.style.getPropertyValue(property);
            if (own && el.matches(rule.selectorText)) value = own;
        }
        return value;
    }

    /** How many transcript rows a player sees on `screen`. */
    function drawnRows(ui: Awaited<ReturnType<typeof setup>>, screen: Screen): number {
        const log = ui.panel()?.querySelector('.chat-log');
        if (!log || declared(log, 'display', screen) === 'none') return 0;
        return Array.from(log.children).filter(row => declared(row, 'display', screen) !== 'none').length;
    }

    /** A phone held sideways (short), on a floor with five lines in its log. */
    async function sidewaysOnAFloor() {
        const ui = await setup(Scenes.Dungeon, { touch: true, short: true });
        ui.store.startDungeon();
        for (const line of ['One', 'Two', 'Three', 'Four', 'Five']) ui.store.addMessage(`${line} happened.`);
        ui.detect();
        const media = TestBed.inject(MediaMatcher) as unknown as FakeMediaMatcher;
        const touch = TestBed.inject(TouchDeviceService) as unknown as {
            isPortraitTouch: ReturnType<typeof signal<boolean>>;
        };
        /** Turn the phone: upright it is no longer short, and the deck's band is under the canvas. */
        const turn = (screen: Screen) => {
            const upright = screen === UPRIGHT;
            media.set(PORTRAIT_QUERY, upright);
            media.set(UI_SHORT_SCREEN_QUERY, !upright);
            touch.isPortraitTouch.set(upright);
            ui.detect();
        };
        return { ui, turn };
    }

    const arrow = (ui: Awaited<ReturnType<typeof setup>>) =>
        ui.root.querySelector<HTMLButtonElement>('.log-head button.log-fold')!;

    it('tells the touch deck where the open log is, on its side, until it closes', async () => {
        const BOX = { left: 12, top: 12, right: 832, bottom: 194 };
        const drawn = vi
            .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
            .mockImplementation(() => new DOMRect(BOX.left, BOX.top, BOX.right - BOX.left, BOX.bottom - BOX.top));
        try {
            const { ui } = await sidewaysOnAFloor();
            const deck = TestBed.inject(TouchDeckYieldService);
            expect(deck.covers(), 'the resting lines take no control\'s place').toEqual([]);
            for (const open of [() => TestBed.inject(PictureLogService).toggle(), () => ui.press('t')]) {
                open();
                ui.detect();
                expect(deck.covers()).toEqual([BOX]);
                ui.press('Escape');
                ui.detect();
                expect(deck.covers()).toEqual([]);
            }
            ui.press('t');
            ui.detect();
            ui.fixture.destroy();
            expect(deck.covers(), 'nothing is left behind').toEqual([]);
        } finally {
            drawn.mockRestore();
        }
    });

    it('rests as one line on its side, and steps aside for the open quick items', async () => {
        const { ui } = await sidewaysOnAFloor();
        const lines = () => [...ui.root.querySelectorAll('.log-strip-lines > *')].map(line => line.textContent?.trim());
        const layout = TestBed.inject(PhoneLayoutService);
        expect(lines()).toEqual(['Five happened.']);
        const under = () => ui.root.querySelector('.under-wheel') !== null;
        expect(under()).toBe(false);
        layout.itemsPanelOpen.set(true);
        ui.detect();
        expect(under()).toBe(true);
    });

    it('before chat unlocks the log opened on its side has the line saying when', async () => {
        const ui = await setup(Scenes.Dungeon, { touch: true, short: true, chatRemembered: false });
        ui.store.startDungeon();
        ui.store.addMessage('Pikachu used Thunder Shock!');
        ui.detect();
        expect(ui.root.querySelector('.log-strip')).not.toBeNull();
        TestBed.inject(PictureLogService).toggle();
        ui.detect();
        expect(ui.panel()!.querySelector('.chat-log .message')).not.toBeNull();
        expect(ui.root.querySelectorAll('.unlock-notice')).toHaveLength(1);
        expect(ui.input()).toBeNull();
    });

    it('keeps the two-line fold upright, where the band under the canvas has room for it', async () => {
        const { ui, turn } = await sidewaysOnAFloor();
        turn(UPRIGHT);
        const total = ui.panel()!.querySelector('.chat-log')!.children.length;
        expect(ui.panel()!.classList.contains('log-folded')).toBe(true);
        expect(drawnRows(ui, UPRIGHT)).toBe(2);
        expect(declared(ui.panel()!, 'flex-direction', UPRIGHT)).toBe('column');
        arrow(ui).click();
        ui.detect();
        expect(drawnRows(ui, UPRIGHT)).toBe(total);
    });

    it('collapses and expands on every press upright, however often the phone was turned', async () => {
        const { ui, turn } = await sidewaysOnAFloor();
        for (let round = 0; round < 3; round++) {
            turn(SIDEWAYS);
            expect(ui.root.querySelector('.log-strip'), 'on its side: the lines').not.toBeNull();
            turn(UPRIGHT);
            const total = ui.panel()!.querySelector('.chat-log')!.children.length;
            for (let press = 0; press < 2; press++) {
                const was = arrow(ui).getAttribute('aria-expanded');
                arrow(ui).click();
                ui.detect();
                const expanded = arrow(ui).getAttribute('aria-expanded');
                expect(expanded, `round ${round}, press ${press}`).not.toBe(was);
                expect(drawnRows(ui, UPRIGHT)).toBe(expanded === 'true' ? total : 2);
            }
        }
    });
});

describe('ChatWidgetComponent — the corner arrow and the click away (owner playtest 2026-11-14)', () => {
    const corner = (ui: Awaited<ReturnType<typeof setup>>) =>
        ui.root.querySelector<HTMLButtonElement>('.log-head button.log-fold');
    /** A pointer going down on `target`, the way a mouse or a finger does. */
    const pointerDown = (target: EventTarget) =>
        target.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    const turn = () => new Promise(resolve => setTimeout(resolve));

    /** Every rule the widget emitted that matches `el` and would hide it. */
    function hidingRules(el: Element): string[] {
        const found: string[] = [];
        const walk = (list: CSSRuleList) => {
            for (const rule of Array.from(list)) {
                if (rule instanceof CSSStyleRule) {
                    if (
                        el.matches(rule.selectorText) &&
                        /visibility:\s*hidden|display:\s*none|opacity:\s*0(?:[;\s]|$)/.test(rule.style.cssText)
                    )
                        found.push(rule.selectorText);
                } else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
            }
        };
        for (const sheet of Array.from(document.styleSheets)) {
            if ((sheet.ownerNode?.textContent ?? '').includes('.talk-open')) walk(sheet.cssRules);
        }
        return found;
    }

    async function composing(scene: string = Scenes.HubWorld) {
        const ui = await setup(scene);
        if (scene === Scenes.Dungeon) {
            ui.store.startDungeon();
            ui.detect();
        }
        ui.press('t');
        await turn();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        return ui;
    }

    it('keeps the arrow in every state, resting, composing, folded and faded, and the fade never hides it', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const ui = await setup(Scenes.HubWorld);
            const expectArrow = (state: string, expanded: 'true' | 'false') => {
                const arrow = corner(ui);
                expect(arrow, state).not.toBeNull();
                expect(arrow!.getAttribute('aria-expanded'), state).toBe(expanded);
                expect(arrow!.getAttribute('aria-label'), state).toBeTruthy();
                // A real control in every state: never disabled, never out
                // of the tab order, never hidden by a state's rule.
                expect(arrow!.disabled, state).toBe(false);
                expect(arrow!.getAttribute('tabindex'), state).toBeNull();
                for (const el of [arrow!, arrow!.parentElement!]) {
                    expect(hidingRules(el), state).toEqual([]);
                }
            };

            expectArrow('resting', 'true');

            ui.press('t');
            vi.advanceTimersByTime(0);
            ui.detect();
            expectArrow('composing', 'true');
            expect(corner(ui)!.getAttribute('aria-label')).toBe('story.chat.collapse');

            // Composing, the arrow is the way out: the composer goes back to
            // the resting log.
            corner(ui)!.click();
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(false);
            expectArrow('resting again', 'true');

            // Resting, it folds and unfolds the log.
            corner(ui)!.click();
            ui.detect();
            expect(ui.panel()!.classList.contains('log-folded')).toBe(true);
            expectArrow('folded', 'false');
            corner(ui)!.click();
            ui.detect();
            expectArrow('unfolded', 'true');

            // Unfolded, it never fades (owner 2026-12-17, #6941)…
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
            ui.detect();
            expect(ui.panel()!.classList.contains('idle')).toBe(false);
            expectArrow('unfolded and quiet', 'true');

            // …folded and faded off a floor: the log goes, the arrow stays
            // and says so…
            corner(ui)!.click();
            ui.detect();
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
            ui.detect();
            expect(ui.panel()!.classList.contains('log-folded')).toBe(true);
            expect(ui.panel()!.classList.contains('idle')).toBe(true);
            expectArrow('folded and faded', 'false');

            // …and one press brings the whole log back, to stay.
            corner(ui)!.click();
            ui.detect();
            expect(ui.panel()!.classList.contains('idle')).toBe(false);
            expect(ui.panel()!.classList.contains('log-folded')).toBe(false);
            expectArrow('woken', 'true');
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
            ui.detect();
            expectArrow('woken and quiet', 'true');
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps it on a floor too, where the composer has it as well', async () => {
        const ui = await composing(Scenes.Dungeon);
        expect(corner(ui)!.getAttribute('aria-expanded')).toBe('true');
        corner(ui)!.click();
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(corner(ui)).not.toBeNull();
    });

    it('puts the composer away on a click or tap outside it, keeps the draft, and gives focus back to the game', async () => {
        const ui = await composing();
        const field = ui.input()!;
        field.value = 'half a thought';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        ui.detect();

        // Inside the panel is not away: the log, the field, the footer.
        for (const inside of [ui.panel()!.querySelector('.chat-log')!, field, ui.panel()!]) {
            pointerDown(inside);
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
        }

        pointerDown(ui.canvas);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.panel()!.classList.contains('resting')).toBe(true);
        await turn();
        expect(document.activeElement).toBe(ui.canvas);

        // The unsent line is still there when the composer comes back.
        ui.press('t');
        await turn();
        ui.detect();
        expect(ui.input()!.value).toBe('half a thought');
    });

    it('leaves focus on the control a click away landed on', async () => {
        const ui = await composing();
        const elsewhere = document.createElement('button');
        ui.root.append(elsewhere);
        pointerDown(elsewhere);
        elsewhere.focus(); // the browser's own focus move on that press
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        await turn();
        expect(document.activeElement).toBe(elsewhere);
    });

    it('does nothing on a click while resting, or while a dialog is up over the composer', async () => {
        const ui = await setup();
        pointerDown(ui.canvas);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);

        ui.press('t');
        await turn();
        ui.detect();
        ui.modalOpen.set(true);
        pointerDown(ui.canvas);
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('has neither a close button nor an info button beside Send', async () => {
        const ui = await composing();
        expect(ui.root.querySelector('.close-btn, .help-btn')).toBeNull();
        const footer = Array.from(ui.root.querySelectorAll<HTMLButtonElement>('.input-row button')).at(-1);
        expect(footer?.classList.contains('send-btn')).toBe(true);
    });
});

/**
 * The channel menu (doc 84 §3.1, owner 2026-12-26: one button for the row of
 * toggles). What it does to focus, keys, the pad and the composer around it;
 * what it lists and says is "the input matches who can hear it" above.
 */
describe('ChatWidgetComponent — the channel menu', () => {
    const turn = () => new Promise(resolve => setTimeout(resolve));
    const pointerDown = (target: EventTarget) =>
        target.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));

    async function inTown({ composing = true } = {}) {
        worldTalk(true);
        const ui = await setup();
        ui.session.enterWorld();
        ui.session.join('QK7PW3');
        ui.detect();
        if (composing) ui.press('t');
        await turn();
        ui.detect();
        const settle = async () => {
            ui.detect();
            await turn();
            ui.detect();
        };
        return {
            ...ui,
            settle,
            async open() {
                ui.channelBtn()!.click();
                await settle();
                expect(ui.channelRows()).toHaveLength(2);
            },
        };
    }

    it('opens on the channel in use, and the arrows and Enter are the menu\'s', async () => {
        const ui = await inTown();
        await ui.open();
        const [team, town] = ui.channelRows();
        expect(document.activeElement).toBe(town);
        ui.press('ArrowUp');
        await ui.settle();
        expect(document.activeElement).toBe(team);
        // A browser clicks the focused row on Enter.
        team.click();
        await ui.settle();
        expect(ui.chat.channel()).toBe('team');
    });

    it('a mouse keeps the half-typed line, and focus is back in the field', async () => {
        const ui = await inTown();
        ui.input()!.value = 'half a li';
        ui.input()!.dispatchEvent(new Event('input'));
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        ui.channelBtn()!.dispatchEvent(press);
        expect(press.defaultPrevented, 'a press moves no focus').toBe(true);
        await ui.open();
        expect(ui.chat.panelOpen(), 'focus in the menu is not leaving the chat').toBe(true);
        ui.channelRows()[0].click();
        await ui.settle();
        expect(document.activeElement).toBe(ui.input());
        expect(ui.input()!.value).toBe('half a li');
        expect(ui.chat.panelOpen()).toBe(true);
    });

    it('from the keyboard, focus is back on the button', async () => {
        const ui = await inTown();
        ui.channelBtn()!.focus();
        await ui.open();
        ui.channelRows()[0].click();
        await ui.settle();
        expect(document.activeElement).toBe(ui.channelBtn());
    });

    it.each(['Escape', 'B', 'the button'] as const)('%s shuts it alone: nothing picked, focus back, the composer up', async way => {
        const ui = await inTown();
        await ui.open();
        const gameKey = vi.fn();
        window.addEventListener('keydown', gameKey);
        onTestFinished(() => window.removeEventListener('keydown', gameKey));
        if (way === 'Escape') ui.press('Escape');
        else if (way === 'B') (TestBed.inject(LibGamepadService) as unknown as FakePad).press(LibGamepadButton.B);
        else ui.channelBtn()!.click();
        // The press that shut it is not the game's as well.
        expect(ui.chat.inputCaptured()).toBe(true);
        expect(gameKey).not.toHaveBeenCalled();
        await ui.settle();
        expect(ui.channelRows()).toEqual([]);
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.chat.channel()).toBe('town');
        expect(document.activeElement).toBe(ui.input());
    });

    it('a press elsewhere in the panel shuts it alone, one on the game takes the composer too', async () => {
        const ui = await inTown();
        await ui.open();
        pointerDown(ui.channelRows()[1].querySelector('.who')!);
        await ui.settle();
        expect(ui.channelRows(), 'its own rows keep it').toHaveLength(2);
        pointerDown(ui.panel()!.querySelector('.chat-log')!);
        await ui.settle();
        expect(ui.channelRows()).toEqual([]);
        expect(ui.chat.panelOpen()).toBe(true);

        await ui.open();
        pointerDown(ui.canvas);
        await ui.settle();
        expect(ui.channelRows()).toEqual([]);
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('at rest it holds the walker while it is up, and leaves the panel resting', async () => {
        const ui = await inTown({ composing: false });
        expect(ui.chat.inputCaptured()).toBe(false);
        await ui.open();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.chat.inputCaptured()).toBe(true);
        pointerDown(ui.canvas);
        await ui.settle();
        expect(ui.channelRows()).toEqual([]);
        const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
        onTestFinished(() => later.mockRestore());
        expect(ui.chat.inputCaptured(), 'the game has its keys back').toBe(false);
    });

    it('goes with the choice: a party ending leaves one channel, no button and no menu', async () => {
        const ui = await inTown();
        await ui.open();
        ui.session.isActive.set(false);
        await ui.settle();
        expect(ui.channelBtn()).toBeNull();
        expect(ui.channelRows()).toEqual([]);
        expect(ui.chat.wheelOpen()).toBe(false);
        expect(document.activeElement, 'focus is not lost with it').toBe(ui.input());
    });
});

/**
 * Owner 2026-12-06, a floor on local1: a click on the chat log put focus on
 * it, a click anywhere else left it there, and the leader could not move
 * until Escape. The log is click-focusable, its `focusin` raises chat's
 * input gate (`inputCaptured`, which every scene's movement reads), and the
 * panel's keydown handler keeps keys off the window, where Phaser listens.
 * A click on the game never moved focus: Phaser cancels the canvas's
 * mousedown. jsdom moves no focus on a dispatched press either, so a press
 * here is exactly what the browser did there.
 */
describe('ChatWidgetComponent — the log never keeps the keys after a click away (owner 2026-12-06)', () => {
    const pointerDown = (target: EventTarget) =>
        target.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    const turn = () => new Promise(resolve => setTimeout(resolve));
    const log = (ui: Awaited<ReturnType<typeof setup>>) => ui.panel()!.querySelector<HTMLElement>('.chat-log')!;

    /** A click on the resting log: the press, then the browser's own focus move. */
    function clickLog(ui: Awaited<ReturnType<typeof setup>>): void {
        pointerDown(log(ui));
        log(ui).focus();
        ui.detect();
        expect(document.activeElement).toBe(log(ui));
        expect(ui.chat.inputCaptured()).toBe(true);
    }

    /** An arrow key pressed at whatever has focus: did it reach the window, where Phaser's keyboard listens? */
    function arrowReachesGame(ui: Awaited<ReturnType<typeof setup>>): boolean {
        let reached = false;
        const listener = (event: KeyboardEvent) => {
            if (event.key === 'ArrowRight') reached = true;
        };
        window.addEventListener('keydown', listener);
        try {
            ui.press('ArrowRight');
        } finally {
            window.removeEventListener('keydown', listener);
        }
        return reached && !ui.chat.inputCaptured();
    }

    it('click log, click canvas, arrow key moves: on a floor', async () => {
        const ui = await onAFloor();
        expect(ui.chat.panelOpen()).toBe(false);
        clickLog(ui);
        // The bug: focus stays on the log, and the arrow stops at the panel.
        expect(arrowReachesGame(ui)).toBe(false);

        pointerDown(ui.canvas);
        ui.detect();
        expect(document.activeElement).toBe(ui.canvas);
        // At once: no key is in flight on a pointer press, so no grace.
        expect(ui.chat.inputCaptured()).toBe(false);
        expect(arrowReachesGame(ui)).toBe(true);
        // Still resting: a click away never opens or closes anything.
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('does the same in the square, and on a floor before chat unlocks (the log alone)', async () => {
        const town = await setup();
        town.chat.sendTeamTalk('hello square');
        town.detect();
        clickLog(town);
        pointerDown(town.canvas);
        town.detect();
        expect(document.activeElement).toBe(town.canvas);
        expect(arrowReachesGame(town)).toBe(true);
        TestBed.resetTestingModule();

        const locked = await setup(Scenes.Dungeon, { chatRemembered: false });
        locked.store.startDungeon();
        locked.store.addMessage('Pikachu used Thunder Shock!');
        locked.detect();
        clickLog(locked);
        pointerDown(locked.canvas);
        locked.detect();
        expect(document.activeElement).toBe(locked.canvas);
        expect(arrowReachesGame(locked)).toBe(true);
    });

    /**
     * The touch deck's stick: it claims its press on window, in the capture
     * phase, and stops it there (`TouchControlsComponent.onPointerDown`), so
     * nothing below window ever hears that press.
     */
    function pushStick(ui: Awaited<ReturnType<typeof setup>>): void {
        const claim = (event: Event) => event.stopPropagation();
        window.addEventListener('pointerdown', claim, { capture: true });
        try {
            pointerDown(ui.canvas);
        } finally {
            window.removeEventListener('pointerdown', claim, { capture: true });
        }
        ui.detect();
    }

    it('gives the walker back on a push of the touch stick, whose press goes no further than window (in-game report 2026-12-25)', async () => {
        const town = await setup();
        town.chat.sendTeamTalk('hello square');
        town.detect();
        clickLog(town);
        pushStick(town);
        expect(document.activeElement).toBe(town.canvas);
        expect(town.chat.inputCaptured()).toBe(false);
        expect(town.chat.panelOpen()).toBe(false);
    });

    it('puts an open composer away on a push of the touch stick, as any press outside it does', async () => {
        const town = await setup();
        town.chat.panelOpen.set(true);
        town.detect();
        pushStick(town);
        expect(town.chat.panelOpen()).toBe(false);
    });

    it('lets a press on another control keep the focus it takes', async () => {
        const ui = await onAFloor();
        clickLog(ui);
        const elsewhere = document.createElement('button');
        ui.root.append(elsewhere);
        pointerDown(elsewhere);
        elsewhere.focus(); // the browser's own focus move on that press
        ui.detect();
        expect(document.activeElement).toBe(elsewhere);
        expect(ui.chat.inputCaptured()).toBe(false);
    });

    it('keeps the focus a press inside the panel leaves, and leaves focus elsewhere alone', async () => {
        const ui = await onAFloor();
        clickLog(ui);
        pointerDown(ui.panel()!);
        ui.detect();
        expect(document.activeElement).toBe(log(ui));
        expect(ui.chat.inputCaptured()).toBe(true);

        // Focus that was never the chat's is not the chat's to move.
        const elsewhere = document.createElement('button');
        ui.root.append(elsewhere);
        elsewhere.focus();
        ui.detect();
        pointerDown(ui.canvas);
        expect(document.activeElement).toBe(elsewhere);
    });

    it('lets Escape, Tab and the pad’s B leave the log too', async () => {
        const ui = await onAFloor();
        clickLog(ui);
        ui.press('Escape');
        await turn();
        ui.detect();
        expect(document.activeElement).toBe(ui.canvas);
        expect(ui.chat.panelOpen()).toBe(false);

        clickLog(ui);
        // Tab: the browser moves focus out, and focusout drops the gate.
        const next = document.createElement('button');
        ui.root.append(next);
        next.focus();
        ui.detect();
        expect(document.activeElement).toBe(next);
        // Down once the 200ms grace after a key release has run (it is there
        // for Escape, which a later listener sees on the same event).
        const now = Date.now();
        const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 250);
        expect(ui.chat.inputCaptured()).toBe(false);
        clock.mockRestore();

        clickLog(ui);
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.B);
        pad.release(LibGamepadButton.B);
        ui.detect();
        expect(document.activeElement).toBe(ui.canvas);
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('keeps the log a focus stop with its ring for keyboard players (HUD focus mode)', async () => {
        const ui = await onAFloor();
        ui.store.setHudFocusActive(true);
        ui.detect();
        expect(log(ui).getAttribute('tabindex')).toBe('0');
        // The ring is the app's one ring, drawn on any [data-lib-cursor] with focus.
        expect(log(ui).hasAttribute('data-lib-cursor')).toBe(true);
        // A click on the game from there hands focus to the canvas, which
        // is what ends the HUD's focus mode (its own document focusin).
        log(ui).focus();
        pointerDown(ui.canvas);
        ui.detect();
        expect(document.activeElement).toBe(ui.canvas);
    });
});

describe('ChatWidgetComponent — the HUD tab order (owner 2026-12-09: "I can\'t tab through the HUD")', () => {
    /** A hub with three peer lines in the transcript. */
    async function threeLines() {
        const ui = await setup(Scenes.HubWorld);
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();
        for (const [seq, t] of ['one', 'two', 'three'].entries()) {
            ui.session.onChat?.({ k: 't', p: '', t, ts: 1000 + seq, seq }, 'peer-a');
        }
        ui.detect();
        return ui;
    }

    const log = (ui: Awaited<ReturnType<typeof setup>>) => ui.root.querySelector<HTMLElement>('[role="log"]')!;

    it('resting: every control in the panel is a tab stop, and the log is one', async () => {
        const ui = await threeLines();
        const panel = ui.panel()!;
        expect(panel.classList).toContain('resting');
        const tabbable = Array.from(panel.querySelectorAll<HTMLElement>('button, input, [tabindex]')).filter(
            el => el.getAttribute('tabindex') !== '-1' && !(el as HTMLButtonElement).disabled,
        );
        const names = tabbable.map(el => el.classList[0] === 'lib-game-btn' ? el.className : el.className.split(' ')[0]);
        expect(names.some(n => n.includes('log-fold'))).toBe(true);
        expect(tabbable).toContain(log(ui));
        expect(names.some(n => n.includes('quick-btn'))).toBe(true);
        expect(tabbable).toContain(ui.input());
        expect(names.some(n => n.includes('keyboard-toggle'))).toBe(true);
        expect(names.some(n => n.includes('send-btn'))).toBe(true);
        // The rows are never stops of their own.
        for (const row of ui.rows()) expect(row.getAttribute('tabindex')).toBe('-1');
    });

    it('composing: the rows stay out of the Tab order, and the arrows walk them from the log', async () => {
        const ui = await threeLines();
        ui.chat.panelOpen.set(true);
        ui.detect();
        const rows = ui.rows();
        expect(rows).toHaveLength(3);
        for (const row of rows) {
            expect(row.disabled).toBe(false);
            expect(row.getAttribute('tabindex')).toBe('-1');
        }
        expect(log(ui).getAttribute('tabindex')).toBe('0');

        log(ui).focus();
        ui.press('ArrowUp');
        expect(document.activeElement, 'the first arrow lands on the newest row, the one in view').toBe(rows[2]);
        ui.press('ArrowUp');
        expect(document.activeElement).toBe(rows[1]);
        ui.press('ArrowDown');
        expect(document.activeElement).toBe(rows[2]);
        ui.press('Home');
        expect(document.activeElement).toBe(rows[0]);
        ui.press('End');
        expect(document.activeElement).toBe(rows[2]);
    });

    it('resting: the arrows on the log are the browser\'s scroll, not a row walk', async () => {
        const ui = await threeLines();
        log(ui).focus();
        const event = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
        log(ui).dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(log(ui));
    });

    it('Tab out of the composer rests it, the draft kept; the window losing focus does not', async () => {
        const ui = await setup();
        ui.pill()!.click();
        ui.detect();
        await new Promise(resolve => setTimeout(resolve));
        expect(ui.chat.panelOpen()).toBe(true);
        ui.input()!.value = 'half a line';
        ui.input()!.dispatchEvent(new Event('input'));

        // The window losing focus: no relatedTarget, and the field is still
        // the page's focused element.
        expect(document.activeElement).toBe(ui.input());
        ui.input()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);

        // Tab on to a control after the panel.
        const after = document.createElement('button');
        ui.root.append(after);
        ui.input()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: after }));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.input()!.value).toBe('half a line');
        expect(ui.chat.inputCaptured()).toBe(true); // the grace window only
    });

    it('Tab past the page\'s last control (focus going nowhere) rests the composer too', async () => {
        const ui = await setup();
        ui.pill()!.click();
        ui.detect();
        await new Promise(resolve => setTimeout(resolve));
        expect(document.activeElement).toBe(ui.input());
        ui.input()!.blur();
        expect(ui.chat.panelOpen(), 'read once the dispatch is over').toBe(true);
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(false);
    });

    it('a tap on the resting field of a touch screen opens the composer, which stays open when the panel moves out of the dock', async () => {
        // On touch the composer opens in screen space, not in the dock
        // (`docked`), so opening it removes the focused resting field with
        // its panel. Chromium fires a focusout with no relatedTarget for that
        // removal, from inside the `removeChild`, while the old panel's
        // listener is still on it; it read as focus going nowhere and closed
        // the composer the tap had just opened (e2e camp-phone-layout,
        // nightly 2026-12-13). jsdom fires none, so the removal does it here.
        const ui = await setup(Scenes.Plot, { touch: true, portrait: true });
        const resting = ui.pill() as HTMLInputElement;
        expect(resting.classList).toContain('talk-input');
        const restingPanel = resting.closest('.chat-panel')!;
        expect(restingPanel.classList).toContain('in-dock');
        const remove = Element.prototype.remove;
        let firedOnRemoval = 0;
        const spy = vi.spyOn(Element.prototype, 'remove').mockImplementation(function (this: Element) {
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && this.contains(focused)) {
                firedOnRemoval++;
                focused.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
            }
            remove.call(this);
        });
        try {
            resting.focus();
            expect(ui.chat.panelOpen()).toBe(true);
            ui.detect();
        } finally {
            spy.mockRestore();
        }
        expect(restingPanel.isConnected, 'the docked surface is gone').toBe(false);
        expect(firedOnRemoval, 'the focused field went with it').toBe(1);
        await new Promise(resolve => setTimeout(resolve));
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.panel()!.classList).not.toContain('in-dock');
        expect(document.activeElement, 'focus put back into the composer').toBe(ui.input());
    });

    it('focus coming into the panel wakes the faded log and holds the fade off until it leaves', async () => {
        vi.useFakeTimers();
        try {
            const ui = await threeLines();
            // Only a folded log fades (owner 2026-12-17, #6941).
            ui.panel()!.querySelector<HTMLButtonElement>('.log-fold')!.click();
            ui.detect();
            expect(ui.panel()!.classList).toContain('log-folded');
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
            ui.detect();
            expect(ui.panel()!.classList).toContain('idle');

            const fold = ui.panel()!.querySelector<HTMLElement>('.log-fold')!;
            fold.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            ui.detect();
            expect(ui.panel()!.classList).not.toContain('idle');
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
            ui.detect();
            expect(ui.panel()!.classList, 'held while focus is inside').not.toContain('idle');

            fold.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: ui.canvas }));
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
            ui.detect();
            expect(ui.panel()!.classList).toContain('idle');
        } finally {
            vi.useRealTimers();
        }
    });
});

/**
 * The Friends channel in the widget (doc 84 §4.3, #7270): the menu's third
 * row, the picker, the conversation the log shows, and what is said aloud.
 * The routing and the lines themselves are `chat.service.spec.ts`'s.
 */
describe('ChatWidgetComponent — the Friends channel', () => {
    const NAMED = ['toYou', 'youTo', 'to', 'toLabel', 'unreachable', 'placeholder', 'rowNew', 'waiting', 'with'].map(
        key => `story.chat.friends.${key}`,
    );

    const FRIENDS = 'story.chat.channel.friends';

    /** In Zosma with Friends chat on and both friends online, composing. */
    async function onFriends({ online = [42, 43], scene = Scenes.HubWorld as string } = {}) {
        worldTalk(true);
        const instant = vi.spyOn(fakeTranslate, 'instant');
        const plain = instant.getMockImplementation() ?? ((key: string) => key);
        // The Friends keys carry a name or a count, which is what is asserted.
        instant.mockImplementation((key, params) => {
            if (key === 'story.chat.channel.speech' && params) return `${params['channel']} · ${params['line']}`;
            if (params && (NAMED.includes(key) || key === 'story.chat.channel.nowFriends')) {
                return `${key.split('.').at(-1)}(${Object.values(params).join(',')})`;
            }
            return plain(key, params);
        });
        onTestFinished(() => instant.mockRestore());
        const ui = await setup(scene);
        ui.session.enterWorld();
        ui.messages.enabled.set(true);
        ui.messages.onlineFriendIds.set(online);
        ui.detect();
        ui.press('t');
        const settle = async () => {
            ui.detect();
            await new Promise(resolve => setTimeout(resolve));
            ui.detect();
        };
        await settle();
        return {
            ...ui,
            settle,
            picker: () => ui.root.querySelector<HTMLElement>('app-chat-friend-picker'),
            pickerRows: () => Array.from(ui.root.querySelectorAll<HTMLButtonElement>('app-chat-friend-picker .lib-game-menu-item')),
            friendBtn: () => ui.root.querySelector<HTMLButtonElement>('.friend-btn'),
            status: () => ui.root.querySelector('app-chat-widget > [role="status"]')?.textContent?.trim(),
            /** The log top to bottom: a notice's text, or a line's channel, name and words. */
            logText: () =>
                Array.from(ui.root.querySelectorAll('.chat-log > p, .chat-log > .line')).map(row => {
                    const parts = Array.from(row.querySelectorAll('.channel, .name, .text'));
                    return (parts.length > 0 ? parts : [row]).map(part => part.textContent?.trim()).join(' ');
                }),
            type: (text: string) => {
                ui.input()!.value = text;
                ui.input()!.dispatchEvent(new Event('input'));
                ui.input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
                ui.detect();
            },
            /** Friends, then Ana. */
            async talkToAna() {
                ui.pickChannel(FRIENDS);
                await settle();
                this.pickerRows()[0].click();
                await settle();
            },
        };
    }

    it('shows only the channels there are', async () => {
        const ui = await onFriends();
        const shown = () => ui.channelRows().map(row => row.querySelector('.name')?.textContent);
        ui.channelBtn()!.click();
        await ui.settle();
        expect(shown()).toEqual(['story.chat.channel.nameTown', FRIENDS]);
        ui.session.join('QK7PW3');
        ui.detect();
        expect(shown()).toEqual(['story.chat.channel.nameTeam', 'story.chat.channel.nameTown', FRIENDS]);
    });

    it('switching keeps focus and the half-typed line, says who hears, and asks which friend', async () => {
        const ui = await onFriends();
        ui.input()!.value = 'half a li';
        ui.input()!.dispatchEvent(new Event('input'));
        expect(document.activeElement).toBe(ui.input());
        ui.pickChannel(FRIENDS);
        await ui.settle();
        expect(document.activeElement).toBe(ui.input());
        expect(ui.input()!.value).toBe('half a li');
        expect(ui.status()).toBe('story.chat.channel.nowFriendsPick');
        expect(ui.pickerRows().map(row => row.textContent?.trim())).toEqual(['Team Ana', 'Team Bea']);
        expect(ui.input()?.getAttribute('placeholder')).toBe('story.chat.friends.pickFirst');

        // Nobody picked: nothing is sent, the line stays, and it says why.
        ui.type('half a line');
        expect(ui.messages.sent).toEqual([]);
        expect(ui.input()!.value).toBe('half a line');
        expect(ui.status()).toBe('story.chat.friends.pickFirst');
    });

    it('Message from the friends list opens the resting composer on that friend, ready to type, and says who hears', async () => {
        const ui = await onFriends();
        ui.press('Escape');
        await ui.settle();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.chat.openFriendChat(43)).toBe(true);
        await ui.settle();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(ui.picker()).toBeNull();
        expect(document.activeElement).toBe(ui.input());
        expect(ui.status()).toBe('nowFriends(Team Bea)');
        ui.type('hi Bea');
        expect(ui.messages.sent.map(({ to }) => to)).toEqual([43]);
    });

    it('says so when nobody is online', async () => {
        const ui = await onFriends({ online: [] });
        ui.pickChannel(FRIENDS);
        await ui.settle();
        expect(ui.pickerRows()).toEqual([]);
        expect(ui.picker()?.textContent?.trim()).toBe('story.chat.friends.noneOnline');
        expect(ui.status()).toBe('story.chat.channel.nowFriendsPick story.chat.friends.noneOnline');
    });

    it('a picked friend’s log is the warning, what was kept, then the live lines, and a line goes to them', async () => {
        const ui = await onFriends();
        ui.session.worldRoster.set([{ id: 'w-a', alias: 'Brave Lotad', room: 'hub' }]);
        ui.session.onChat?.({ k: 't', p: '', t: 'hello town', ts: 1, seq: 0 }, 'w-a', 'world');
        ui.messages.keep(42, { at: 5, t: 'yesterday' });
        await ui.talkToAna();
        expect(document.activeElement, 'ready to type').toBe(ui.input());
        expect(ui.input()?.getAttribute('placeholder')).toBe('placeholder(Team Ana)');
        ui.type('hi Ana');
        expect(ui.messages.sent.map(({ to, payload }) => [to, payload.t])).toEqual([[42, 'hi Ana']]);
        expect(ui.logText()).toEqual([
            'story.chat.friends.historyNotice',
            'story.chat.friends.earlier',
            'story.chat.channel.friends Team Ana yesterday',
            'story.chat.friends.now',
            'story.chat.channel.friends to(Team Ana) hi Ana',
        ]);
        expect(ui.root.querySelector('.chat-log app-rank-badge'), 'no rank drawn that the name leaves out').toBeNull();
        expect(ui.rows().at(-1)?.getAttribute('aria-label')).toBe('story.chat.channel.friends · youTo(Team Ana): hi Ana');

        ui.pickChannel('story.chat.channel.nameTown');
        await ui.settle();
        expect(ui.logText()[0], 'Town shows the whole log').toContain('hello town');
    });

    it('an unreachable answer puts one line under ours, and says it', async () => {
        const ui = await onFriends();
        await ui.talkToAna();
        ui.type('are you there');
        ui.messages.refuse(42);
        ui.detect();
        expect(ui.root.querySelector('.chat-log .undelivered')?.textContent?.trim()).toBe('unreachable(Team Ana)');
        expect(ui.status()).toBe('unreachable(Team Ana)');
        expect(enText('story.chat.friends.unreachable')).toBe("{{name}} can't get messages right now.");
    });

    it('on Town, a friend’s line still shows, tagged Friends, and is announced', async () => {
        const ui = await onFriends();
        ui.messages.arrive(42, 'come to the pond');
        ui.detect();
        const row = ui.rows().at(-1)!;
        expect(row.querySelector('.channel')?.getAttribute('data-channel')).toBe('friends');
        expect(row.querySelector('.channel')?.textContent).toBe('story.chat.channel.friends');
        expect(row.getAttribute('aria-label')).toMatch(/^story\.chat\.channel\.friends · toYou\(Team Ana\): come to the pond/);
        expect(ui.status()).toBe('story.chat.channel.friends · toYou(Team Ana): come to the pond');
        // In the English that ships: "Friends chat, Team Ana to you: ...".
        expect(enText('story.chat.channel.speech')).toBe('{{channel}} chat, {{line}}');
        expect(enText('story.chat.friends.toYou')).toBe('{{name}} to you');
    });

    it('a line from somebody else is counted on the friend button and on their row', async () => {
        const ui = await onFriends();
        await ui.talkToAna();
        ui.messages.arrive(43, 'psst');
        ui.detect();
        expect(ui.logText().join(' ')).not.toContain('psst');
        expect(ui.friendBtn()?.getAttribute('aria-label')).toBe('toLabel(Team Ana) waiting(1)');
        ui.friendBtn()!.click();
        await ui.settle();
        expect(ui.friendBtn()?.getAttribute('aria-expanded')).toBe('true');
        expect(ui.pickerRows().map(row => row.textContent?.trim())).toEqual(['Team Ana', 'rowNew(Team Bea,1)']);
        expect(ui.picker()?.contains(document.activeElement), 'opened on purpose, it takes focus').toBe(true);

        // Escape goes back to the conversation, not out of the chat.
        ui.press('Escape');
        await ui.settle();
        expect(ui.picker()).toBeNull();
        expect(ui.chat.panelOpen()).toBe(true);
        expect(document.activeElement).toBe(ui.input());
    });

    it('the cursor stays on its friend when somebody else comes online above them', async () => {
        const ui = await onFriends({ online: [43] });
        ui.pickChannel(FRIENDS);
        await ui.settle();
        ui.messages.onlineFriendIds.set([42, 43]);
        await ui.settle();
        expect(ui.pickerRows().find(row => row.classList.contains('active'))?.textContent?.trim()).toBe('Team Bea');
    });

    it('Report on a friend’s line names them to the relay, and a kept line offers none', async () => {
        const ui = await onFriends();
        ui.messages.keep(42, { at: 5, t: 'old and rude' });
        await ui.talkToAna();
        ui.messages.arrive(42, 'rude');
        ui.detect();
        const actions = () =>
            Array.from(ui.root.querySelectorAll<HTMLButtonElement>('app-chat-line-actions .lib-game-menu-item'));
        ui.rows()[0].click();
        await ui.settle();
        expect(actions().map(row => row.textContent?.trim())).toEqual(['story.chat.actions.mute']);
        ui.press('Escape');
        await ui.settle();
        expect(ui.chat.panelOpen()).toBe(true);
        ui.rows()[1].click();
        await ui.settle();
        expect(actions().map(row => row.textContent?.trim())).toEqual(['story.chat.actions.mute', 'story.chat.actions.report']);
        actions()[1].click();
        ui.detect();
        expect(ui.session.dmReports).toEqual([{ from: '42', line: 'rude' }]);
    });

    it('Friends going away sends nothing: the line stays, and the next press goes where it now says', async () => {
        const ui = await onFriends();
        await ui.talkToAna();
        ui.messages.reachable.set(false);
        ui.detect();
        expect(ui.status()).toBe('story.chat.friends.lost');
        expect(ui.root.querySelector('.chat-panel > .undelivered')?.textContent?.trim()).toBe('story.chat.friends.lost');
        ui.type('for Ana');
        expect(ui.session.sent).toEqual([]);
        expect(ui.input()!.value).toBe('for Ana');
        expect(ui.status()).toBe('story.chat.friends.notSent story.chat.channel.nowTownAlone');
    });

    it('a pad picks the channel and the friend from the Quick Chat menu', async () => {
        const ui = await onFriends();
        TestBed.inject(InputDeviceService).use('gamepad');
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        const row = (label: string) =>
            Array.from(ui.root.querySelectorAll<HTMLButtonElement>('.quick-menu .lib-game-menu-item'))
                .find(item => item.textContent?.trim() === label)!;
        pad.press(LibGamepadButton.RB);
        await ui.settle();
        row('story.chat.channel.pick').click();
        await ui.settle();
        // The one channel menu, on its button; the Quick Chat menu is gone.
        expect(ui.root.querySelector('.quick-menu')).toBeNull();
        expect(ui.channelRows()).toHaveLength(2);
        // B leaves it with the keyboard up, as SELECT opens the chat.
        pad.press(LibGamepadButton.B);
        await ui.settle();
        expect(ui.channelRows()).toEqual([]);
        expect(ui.root.querySelector('app-chat-keyboard')).not.toBeNull();
        pad.press(LibGamepadButton.RB);
        await ui.settle();
        row('story.chat.channel.pick').click();
        await ui.settle();
        pad.press(LibGamepadButton.DPAD_DOWN);
        await ui.settle();
        pad.press(LibGamepadButton.A);
        await ui.settle();
        expect(ui.chat.channel()).toBe('friends');
        expect(ui.picker()?.contains(document.activeElement)).toBe(true);
        ui.pickerRows()[1].click();
        await ui.settle();
        expect(ui.chat.friend()?.name).toBe('Team Bea');
        expect(ui.root.querySelector('app-chat-keyboard'), 'and can type at once').not.toBeNull();
    });

    it('on a floor the resting log stays the battle log, with the friend’s line in it', async () => {
        const ui = await onFriends({ scene: Scenes.Dungeon });
        ui.store.startDungeon();
        await ui.talkToAna();
        ui.messages.arrive(42, 'good luck');
        ui.detect();
        expect(ui.root.querySelector('.history-notice')).not.toBeNull();
        ui.press('Escape');
        await ui.settle();
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.root.querySelector('.history-notice')).toBeNull();
        expect(ui.rows().at(-1)?.textContent).toContain('good luck');
    });
});

/** The Guild channel in the widget (doc 102 §4, idea 3): the menu's fourth row, in the one transcript. */
describe('ChatWidgetComponent — the Guild channel', () => {
    const noor = guildmate(42, 'Brave Totodile #0042');

    async function onGuild(screen: Parameters<typeof setup>[1] = {}) {
        worldTalk(true);
        const ui = await setup(Scenes.HubWorld, screen);
        ui.session.enterWorld();
        ui.guild.enabled.set(true);
        ui.signedIn.set(true);
        ui.detect();
        ui.press('t');
        const settle = async () => {
            ui.detect();
            await new Promise(resolve => setTimeout(resolve));
            ui.detect();
        };
        ui.pickChannel('story.chat.channel.nameGuild');
        await settle();
        return {
            ...ui,
            settle,
            status: () => ui.root.querySelector('app-chat-widget > [role="status"]')?.textContent?.trim(),
            tags: () => Array.from(ui.root.querySelectorAll('.chat-log .channel')).map(tag => [tag.getAttribute('data-channel'), tag.textContent?.trim()]),
            menu: () => Array.from(ui.root.querySelectorAll<HTMLButtonElement>('app-chat-line-actions .lib-game-menu-item')),
            type: (text: string) => {
                ui.input()!.value = text;
                ui.input()!.dispatchEvent(new Event('input'));
                ui.input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
                ui.detect();
            },
        };
    }

    it('says who hears, aloud, in the field and in the empty log, and sends there', async () => {
        const ui = await onGuild();
        expect(ui.status()).toBe('story.chat.channel.nowGuild');
        expect(ui.input()?.getAttribute('placeholder')).toBe('story.chat.guild.placeholder');
        expect(ui.root.querySelector('.chat-log .empty')?.textContent?.trim()).toBe('story.chat.guild.empty');
        ui.type('raid tonight?');
        expect(ui.guild.sent.map(({ t }) => t)).toEqual(['raid tonight?']);
        expect(ui.session.sent).toEqual([]);
        expect(ui.tags()).toEqual([['guild', 'story.chat.channel.guild']]);
    });

    it('with all four channels on a phone held upright, the log keeps its name beside the one button', async () => {
        const ui = await onGuild({ touch: true, portrait: true });
        ui.session.join('QK7PW3');
        ui.messages.enabled.set(true);
        ui.detect();
        ui.channelBtn()!.click();
        await ui.settle();
        expect(ui.channelRows()).toHaveLength(4);
        expect(ui.root.querySelector('.log-title')).not.toBeNull();
    });

    it('announces a guildmate’s line once, its channel first, whatever channel is up', async () => {
        const ui = await onGuild();
        ui.chat.setChannel('town');
        ui.guild.arrive(noor, 'yes!');
        await ui.settle();
        expect(ui.status()).toBe('story.chat.channel.guild · Brave Totodile #0042: yes!');
        expect(ui.rows()[0].getAttribute('aria-label')).toContain('story.chat.channel.guild · ');
    });

    it('puts one line under ours when nobody was there to hear it, and says it', async () => {
        const ui = await onGuild();
        ui.type('anyone?');
        ui.guild.unheard.next();
        ui.detect();
        expect(ui.root.querySelector('.chat-log .undelivered')?.textContent?.trim()).toBe('story.chat.guild.unheard');
        expect(ui.status()).toBe('story.chat.guild.unheard');
    });

    it('the channel going away sends nothing: the line stays, and the next press goes where it now says', async () => {
        const ui = await onGuild();
        ui.guild.reachable.set(false);
        ui.detect();
        expect(ui.status()).toBe('story.chat.guild.lost');
        ui.type('for the Guild');
        expect(ui.session.sent).toEqual([]);
        expect(ui.input()!.value).toBe('for the Guild');
        expect(ui.status()).toBe('story.chat.friends.notSent story.chat.channel.nowTownAlone');
    });

    it('a guildmate’s line can be reported by account, and its sender blocked, after a question', async () => {
        const ui = await onGuild();
        ui.guild.arrive(noor, 'rude');
        await ui.settle();
        ui.rows()[0].click();
        await ui.settle();
        expect(ui.menu().map(row => row.textContent?.trim())).toEqual([
            'story.chat.actions.mute', 'story.chat.actions.report', 'story.friends.block.label',
        ]);
        ui.menu()[1].click();
        ui.detect();
        expect(ui.session.dmReports).toEqual([{ from: '42', line: 'rude' }]);

        ui.confirm.mockResolvedValueOnce(false);
        ui.menu()[2].click();
        await ui.settle();
        expect(ui.friends.blocked, 'the answer was no').toEqual([]);
        expect(ui.menu(), 'still on the line').toHaveLength(3);
        ui.menu()[2].click();
        await ui.settle();
        // Noor is on the friends list here, so the question says that ends.
        expect(ui.confirm.mock.lastCall![0].body).toBe('story.friends.block.body');
        expect(ui.friends.blocked).toEqual([42]);
        expect(ui.chat.isMuted(noor.name)).toBe(true);
        expect(ui.menu(), 'back in the log').toEqual([]);
    });
});

describe('ChatWidgetComponent — a floor on a phone held upright (owner 2026-12-27)', () => {
    async function floor({ chatRemembered = true, height = 664 } = {}) {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
        onTestFinished(() => void vi.restoreAllMocks());
        const ui = await setup(Scenes.Dungeon, { touch: true, portrait: true, chatRemembered });
        TestBed.inject(InputDeviceService).use('touch');
        TestBed.inject(UprightLayoutService).start();
        ui.store.startDungeon();
        for (const line of ['One.', 'Two.', 'Three.']) ui.store.addMessage(line);
        ui.detect();
        const log = TestBed.inject(PictureLogService);
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        return {
            ...ui,
            log,
            strip: () => ui.root.querySelector<HTMLElement>('app-hud-dock .hud-dock-picture .log-strip'),
            sheet: () => ui.root.querySelector<HTMLElement>('app-hud-dock .hud-dock-picture .chat-panel.over-picture'),
            /** The row's button, which the touch deck draws. */
            toggle: () => { log.toggle(); ui.detect(); },
            padB: () => { pad.press(LibGamepadButton.B); pad.release(LibGamepadButton.B); ui.detect(); },
        };
    }

    it('rests as the newest two lines, in one button that opens the log', async () => {
        for (const height of [640, 873]) {
            const ui = await floor({ height });
            expect(ui.sheet()).toBeNull();
            expect([...ui.strip()!.querySelectorAll('.log-strip-lines > *')].map(line => line.textContent?.trim())).toEqual(['Two.', 'Three.']);
            const open = ui.strip()!.querySelectorAll<HTMLButtonElement>('button');
            expect(open).toHaveLength(1);
            expect(open[0].getAttribute('aria-label')).toBe('dungeon.hud.log.open');
            expect(document.getElementById(open[0].getAttribute('aria-describedby')!)?.textContent).toContain('Three.');
            open[0].click();
            ui.detect();
            expect(ui.log.open()).toBe(true);
            expect(ui.strip()).toBeNull();
            expect(ui.sheet()!.querySelectorAll('.chat-log > .message')).toHaveLength(3);
            TestBed.resetTestingModule();
        }
    });

    it('open it is the log to read, with the chat field, and does not hold the player still', async () => {
        const ui = await floor();
        ui.toggle();
        expect(ui.sheet()!.id).toBe(PICTURE_LOG_ID);
        // Alone, too: the log is opened on purpose here.
        expect(ui.input()).not.toBeNull();
        expect(ui.input()!.readOnly, 'one tap brings the phone\'s keyboard').toBe(false);
        expect(ui.chat.panelOpen()).toBe(false);
        expect(ui.chat.inputCaptured()).toBe(false);
        // A press on the game: the log stays.
        ui.canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        ui.detect();
        expect(ui.sheet()).not.toBeNull();
    });

    it('has no arrow and no handles of its own while the row has the button, and an arrow when it has not', async () => {
        const ui = await floor();
        ui.toggle();
        expect(ui.sheet()!.querySelector('.log-fold, .chat-move, .chat-resize')).toBeNull();
        TestBed.inject(UiSettingsService).setTouchButtonsHidden(true);
        ui.detect();
        ui.sheet()!.querySelector<HTMLButtonElement>('.log-fold')!.click();
        ui.detect();
        expect([ui.sheet(), ui.strip() !== null]).toEqual([null, true]);
    });

    it('closes on B, on Escape and on the button, a line half written in it too', async () => {
        const ui = await floor();
        for (const close of [ui.padB, () => ui.press('Escape'), ui.toggle]) {
            ui.toggle();
            ui.input()!.dispatchEvent(new Event('focus'));
            ui.detect();
            expect(ui.chat.panelOpen()).toBe(true);
            close();
            ui.detect();
            expect([ui.sheet(), ui.chat.panelOpen(), ui.log.open()]).toEqual([null, false, false]);
            expect(ui.strip()).not.toBeNull();
        }
        ui.toggle();
        ui.padB();
        expect(ui.sheet(), 'B while only reading').toBeNull();
        expect(ui.chat.inputCaptured(), 'the same B is not the leader\'s').toBe(true);
    });

    /**
     * In-game report 2027-01-01 (an iPhone held upright, the Guild Grounds):
     * "I Cant move in town". The log read on the floor had focus when the
     * run ended, and the panel went with it. jsdom takes focus off a removed
     * element in silence, as the HTML standard has it (Chromium alone sends
     * a focusout), so nothing ever told the gate the chat had let go, and
     * the map came up with a walker no stick could move.
     */
    it('a log taken away with focus in it does not hold the walker in the next place', async () => {
        for (const away of ['the run ends', 'a dialog opens over the floor'] as const) {
            const ui = await floor();
            ui.toggle();
            ui.sheet()!.focus();
            ui.detect();
            expect(ui.chat.inputCaptured(), 'reading it holds the leader').toBe(true);

            if (away === 'a dialog opens over the floor') {
                ui.modalOpen.set(true);
                ui.detect();
                ui.modalOpen.set(false);
            }
            ui.store.endDungeon();
            ui.sceneNow.set({ scene: { key: Scenes.DistrictNorth } });
            ui.detect();
            expect(ui.sheet()).toBeNull();
            expect(document.activeElement).toBe(document.body);
            expect(ui.chat.inputCaptured(), away).toBe(false);
            TestBed.resetTestingModule();
        }
    });

    it('a press away from the field ends the writing, not the reading', async () => {
        const ui = await floor();
        ui.toggle();
        ui.input()!.dispatchEvent(new Event('focus'));
        ui.detect();
        ui.canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        ui.detect();
        expect([ui.chat.panelOpen(), ui.log.open()]).toEqual([false, true]);
        expect(ui.sheet()).not.toBeNull();
    });

    it('opens for a key that writes, and T from the game', async () => {
        const ui = await floor();
        TestBed.inject(InputDeviceService).use('keyboard');
        ui.press('t');
        expect([ui.chat.panelOpen(), ui.log.open(), ui.sheet() !== null]).toEqual([true, true, true]);
    });

    it('counts what is said while it rests, and reads it by opening', async () => {
        const ui = await floor();
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'p1', name: 'Mika', badge: '' }]);
        ui.detect();
        ui.session.onChat?.({ v: 1, seq: 1, kind: 't', text: 'hello' }, 'p1');
        ui.detect();
        const unread = ui.chat.unread();
        expect(ui.log.unread()).toBe(unread);
        ui.toggle();
        expect([ui.chat.unread(), ui.log.unread()]).toEqual([0, 0]);
    });

    it('is put away by the ground menu and a scene, and cannot open under them', async () => {
        const ui = await floor();
        const under: [string, () => void, () => void][] = [
            ['the menu', () => ui.store.setGroundMenuOpen(true), () => ui.store.setGroundMenuOpen(false)],
            ['a scene', () => ui.store.setCutsceneActive(true), () => ui.store.setCutsceneActive(false)],
        ];
        for (const [name, begin, end] of under) {
            ui.toggle();
            expect(ui.log.open(), name).toBe(true);
            begin();
            ui.detect();
            expect([ui.sheet(), ui.log.open(), ui.log.live()], name).toEqual([null, false, false]);
            ui.toggle();
            expect(ui.log.open(), `${name}: the button`).toBe(false);
            end();
            ui.detect();
            expect(ui.strip(), `${name}: over`).not.toBeNull();
        }
    });

    it('on Hide rests nowhere, and the button still opens it and puts it away (owner 2026-12-29)', async () => {
        const ui = await floor();
        TestBed.inject(UiSettingsService).setChatUi('hide');
        ui.detect();
        ui.chat.sendTeamTalk('hello', true);
        ui.detect();
        expect([ui.sheet(), ui.strip(), ui.log.unread(), ui.log.live()]).toEqual([null, null, 0, true]);
        ui.toggle();
        expect(ui.sheet()!.querySelectorAll('.chat-log > .message').length).toBeGreaterThanOrEqual(3);
        ui.toggle();
        expect([ui.sheet(), ui.strip(), ui.log.open()]).toEqual([null, null, false]);
        ui.store.setCutsceneActive(true);
        ui.detect();
        ui.toggle();
        expect(ui.log.open(), 'a scene has the screen').toBe(false);
    });

    it('is not there while a run is entered or left, though chat has lines', async () => {
        const ui = await floor();
        ui.chat.sendTeamTalk('bye', true);
        ui.toggle();
        ui.store.endDungeon();
        ui.detect();
        expect([ui.sheet(), ui.strip(), ui.panel(), ui.log.open(), ui.log.live()]).toEqual([null, null, null, false, false]);
    });

    it('opens on the newest line, and stays where the player reads while lines land', async () => {
        const ui = await floor();
        ui.toggle();
        const box = ui.sheet()!.querySelector<HTMLElement>('.chat-log')!;
        /** Rows of 20px in a box of 40; jsdom has no layout. */
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
            return Array.from(this.parentElement?.children ?? []).indexOf(this) * 20;
        });
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20);
        Object.defineProperty(box, 'clientHeight', { configurable: true, value: 40 });
        Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => box.children.length * 20 });
        const say = (text: string) => { ui.store.addMessage(text); ui.detect(); };
        for (let i = 0; i < 6; i++) say(`Line ${i}.`);
        box.scrollTop = 20;
        box.dispatchEvent(new Event('scroll'));
        ui.session.join('QK7PW3');
        ui.chat.sendTeamTalk('and a chat line', true);
        say('Newest.');
        expect(box.scrollTop, 'older lines, held').toBe(20);
        // The log full: its oldest line goes as the next one lands.
        const reading = box.children[1];
        box.children[0].remove();
        say('And another.');
        expect(box.children[0]).toBe(reading);
        expect(box.scrollTop, 'the same line at the top').toBe(0);
        ui.input()!.dispatchEvent(new Event('focus'));
        ui.detect();
        expect(box.scrollTop, 'and while writing').toBe(0);
        ui.toggle();
        ui.toggle();
        expect(TestBed.inject(PictureLogService).open()).toBe(true);
        const again = ui.sheet()!.querySelector<HTMLElement>('.chat-log')!;
        Object.defineProperty(again, 'scrollHeight', { configurable: true, value: 400 });
        ui.store.addMessage('One more.');
        ui.detect();
        expect(again.scrollTop, 'opened again: the newest').toBe(400);
    });

    it('has Quick Chat as an icon of its own, named, with no words', async () => {
        const ui = await floor();
        ui.toggle();
        const quick = ui.sheet()!.querySelector<HTMLButtonElement>('.quick-btn')!;
        expect(quick.textContent?.trim()).toBe('');
        expect(quick.getAttribute('aria-label')).toBe('story.chat.quick');
        expect(quick.querySelector('path')!.getAttribute('d')).toBe(HUD_ICON_PATHS['quick-chat']);
        expect(new Set([HUD_ICON_PATHS['quick-chat'], HUD_ICON_PATHS.log, HUD_ICON_PATHS.chat]).size).toBe(3);
    });

    it('before chat unlocks the open log is the log and the line saying when', async () => {
        const ui = await floor({ chatRemembered: false });
        ui.toggle();
        expect(ui.input()).toBeNull();
        expect(ui.sheet()!.querySelector('.unlock-notice')).not.toBeNull();
        expect(ui.sheet()!.querySelectorAll('.chat-log > .message')).toHaveLength(3);
    });

    it('is see-through on the one scrim every log color is held to 4.5:1 on, resting and open', () => {
        for (const file of ['chat-log-strip', 'chat-log-sheet']) {
            const css = readFileSync(join(process.cwd(), `src/app/features/multiplayer/ui/chat/${file}.component.ts`), 'utf8');
            expect(css, file).toContain('background: var(--dhud-log-bg);');
        }
    });
});

describe('ChatWidgetComponent — what a floor\'s log shows, in the channel menu (owner 2026-12-29)', () => {
    /** A party's floor with one chat line under a flood of combat. */
    async function floor(phone = false) {
        if (phone) {
            vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390);
            vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(844);
            onTestFinished(() => void vi.restoreAllMocks());
        }
        const ui = await setup(Scenes.Dungeon, phone ? { touch: true, portrait: true } : {});
        if (phone) TestBed.inject(UprightLayoutService).start();
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'p1', name: 'Mika', badge: '' }]);
        ui.store.startDungeon();
        ui.detect();
        let seq = 0;
        const hear = (text: string) => {
            ui.session.onChat?.({ k: 't', p: '', t: text, ts: 1000 + ++seq, seq }, 'p1');
            ui.detect();
        };
        hear('wait for me');
        for (const line of ['One.', 'Two.', 'Three.']) ui.store.addMessage(line);
        ui.detect();
        const settle = async () => {
            ui.detect();
            await new Promise(resolve => setTimeout(resolve));
            ui.detect();
        };
        const lists = () => [...document.querySelectorAll('#pmd-chat-channel-menu [role="listbox"]')];
        const choices = () => [...(lists().at(-1)?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
        return {
            ...ui,
            hear,
            settle,
            lists,
            choices,
            log: TestBed.inject(PictureLogService),
            open: async () => { ui.channelBtn()!.click(); await settle(); },
            pick: async (choice: 0 | 1 | 2) => {
                ui.channelBtn()!.click();
                await settle();
                choices()[choice].click();
                await settle();
            },
            lines: () => [...ui.root.querySelectorAll('.chat-log > .line .text, .chat-log > .message')].map(el => el.textContent?.trim()),
            strip: () => [...ui.root.querySelectorAll('.log-strip-lines > *')].map(el => el.textContent?.replace(/\s+/g, ' ').trim()),
            badge: () => ui.root.querySelector('.channel-btn lib-game-count')?.textContent?.trim() ?? null,
        };
    }

    it('shows Everything, Only chat or Only the dungeon, in the open panel and at rest, and is remembered', async () => {
        const ui = await floor();
        const settings = TestBed.inject(UiSettingsService);
        for (const open of [false, true]) {
            ui.chat.panelOpen.set(open);
            ui.detect();
            const seen: unknown[] = [];
            for (const choice of [1, 2, 0] as const) {
                await ui.pick(choice);
                seen.push([settings.chatLogFilter(), ui.channelBtn()!.querySelector('app-hud-icon') !== null, ui.lines()]);
            }
            expect(seen).toEqual([
                ['chat', true, ['wait for me']],
                ['dungeon', true, ['One.', 'Two.', 'Three.']],
                ['all', false, ['wait for me', 'One.', 'Two.', 'Three.']],
            ]);
        }
    });

    it('is two named lists in one menu, each with its own choice marked, on one button that names the channel', async () => {
        const ui = await floor();
        expect(ui.channelBtn()!.textContent?.trim()).toBe('story.chat.channel.nameTeam');
        expect(ui.channelBtn()!.getAttribute('aria-label')).toBe('story.chat.channel.nameTeam. story.chat.filter.label');
        expect(ui.root.querySelector('.log-title')?.textContent).toBe('dungeon.hud.log.title');
        await ui.pick(2);
        await ui.open();
        const menu = document.getElementById('pmd-chat-channel-menu')!;
        expect([menu.getAttribute('role'), ui.channelBtn()!.getAttribute('aria-haspopup')]).toEqual(['dialog', 'dialog']);
        expect(menu.getAttribute('aria-label')).toBeTruthy();
        expect(ui.lists().map(list => list.getAttribute('aria-label'))).toEqual(['story.chat.channel.label', 'story.chat.filter.title']);
        expect(ui.choices().map(row => row.textContent?.trim())).toEqual([
            'story.chat.filter.all', 'story.chat.filter.chat', 'story.chat.filter.dungeon',
        ]);
        const marked = (list: Element) => [...list.querySelectorAll('[role="option"]')].map(row => [row.getAttribute('aria-selected'), row.querySelector('.check') !== null]);
        expect(ui.lists().map(marked)).toEqual([[['true', true]], [['false', false], ['false', false], ['true', true]]]);
    });

    it.each(['the arrows', 'the d-pad'] as const)('%s walk from one list into the other and back, one step a press', async way => {
        const ui = await floor();
        ui.channelBtn()!.focus();
        await ui.open();
        const [team] = ui.channelRows();
        const [all, chat] = ui.choices();
        expect(document.activeElement).toBe(team);
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        const step = async (down: boolean) => {
            if (way === 'the arrows') ui.press(down ? 'ArrowDown' : 'ArrowUp');
            else pad.press(down ? LibGamepadButton.DPAD_DOWN : LibGamepadButton.DPAD_UP);
            await ui.settle();
        };
        await step(true);
        expect(document.activeElement).toBe(all);
        await step(true);
        expect(document.activeElement).toBe(chat);
        await step(false);
        await step(false);
        expect(document.activeElement).toBe(team);
        await step(false);
        expect(document.activeElement, 'round to the end').toBe(ui.choices()[2]);
        ui.choices()[2].click();
        await ui.settle();
        expect(document.activeElement, 'focus is back on the button').toBe(ui.channelBtn());
    });

    it('a composing pad reaches it from the Quick Chat menu, and is back at the keyboard after the pick', async () => {
        const ui = await floor();
        TestBed.inject(InputDeviceService).use('gamepad');
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        pad.press(LibGamepadButton.RB);
        await ui.settle();
        [...ui.root.querySelectorAll<HTMLButtonElement>('.quick-menu .lib-game-menu-item')]
            .find(item => item.textContent?.trim() === 'story.chat.channel.nameTeam. story.chat.filter.label')!.click();
        await ui.settle();
        for (const button of [LibGamepadButton.DPAD_DOWN, LibGamepadButton.DPAD_DOWN, LibGamepadButton.A]) {
            pad.press(button);
            await ui.settle();
        }
        expect(TestBed.inject(UiSettingsService).chatLogFilter()).toBe('chat');
        expect(ui.root.querySelector('app-chat-keyboard')).not.toBeNull();
    });

    it('alone, with nobody to talk to, the button is the funnel and the menu the one list', async () => {
        const ui = await setup(Scenes.Dungeon);
        ui.store.startDungeon();
        ui.detect();
        expect(ui.channelBtn()!.textContent?.trim()).toBe('');
        expect(ui.channelBtn()!.getAttribute('aria-label')).toBe('story.chat.filter.label');
        ui.channelBtn()!.click();
        ui.detect();
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect([...document.querySelectorAll('#pmd-chat-channel-menu [role="listbox"]')].map(list => list.getAttribute('aria-label')))
            .toEqual(['story.chat.filter.title']);
        expect(document.activeElement).toBe(ui.channelRows()[0]);
    });

    it('on Dungeon an open log leaves a new chat line unread and counts it, until the chat is shown', async () => {
        const ui = await floor();
        ui.chat.markRead();
        TestBed.inject(UiSettingsService).setChatLogFilter('dungeon');
        ui.pill()!.click();
        await ui.settle();
        expect([ui.chat.panelOpen(), ui.badge()]).toEqual([true, null]);
        ui.hear('help!');
        expect([ui.chat.unread(), ui.badge(), ui.channelBtn()!.getAttribute('aria-label')]).toEqual([1, '1', 'story.chat.channel.nameTeam. story.chat.filter.unread']);
        expect(ui.chat.sendTeamTalk('coming')).toBe(true);
        ui.detect();
        expect(ui.chat.unread(), 'our own line is no news').toBe(1);
        await ui.pick(0);
        expect([ui.chat.unread(), ui.badge(), ui.lines()]).toEqual([0, null, ['wait for me', 'One.', 'Two.', 'Three.', 'help!', 'coming']]);
    });

    it('on Dungeon at rest the footer has the count, and opening the log does not read it', async () => {
        const ui = await floor();
        TestBed.inject(UiSettingsService).setChatLogFilter('dungeon');
        ui.detect();
        const unread = ui.chat.unread();
        expect(unread).toBeGreaterThan(0);
        expect([ui.root.querySelector('.input-row .unread') !== null, ui.badge()]).toEqual([true, null]);
        ui.pill()!.click();
        ui.detect();
        expect([ui.chat.unread(), ui.badge()]).toEqual([unread, String(unread)]);
    });

    it('a phone\'s two resting lines follow it, and with no chat yet there is no strip', async () => {
        const ui = await floor(true);
        const settings = TestBed.inject(UiSettingsService);
        expect(ui.strip()).toEqual(['Two.', 'Three.']);
        settings.setChatLogFilter('chat');
        ui.detect();
        expect(ui.strip()).toEqual([expect.stringContaining('wait for me')]);
        ui.hear('behind you');
        ui.hear('run');
        expect(ui.strip()).toEqual([expect.stringContaining('behind you'), expect.stringContaining('run')]);
        ui.chat.resetSession();
        ui.detect();
        expect(ui.root.querySelector('.log-strip')).toBeNull();
        ui.log.toggle();
        ui.detect();
        expect(ui.root.querySelector('.chat-log .empty')?.textContent, 'says chat is empty, not the floor').toContain('story.chat.empty');
    });

    it('a phone on Dungeon: the touch row counts at rest, the channel button while open, the strip with no touch row', async () => {
        const ui = await floor(true);
        ui.chat.markRead();
        TestBed.inject(UiSettingsService).setChatLogFilter('dungeon');
        ui.hear('help!');
        expect([ui.log.unread(), ui.root.querySelector('.log-strip-unread')]).toEqual([1, null]);
        ui.log.toggle();
        ui.detect();
        expect([ui.chat.unread(), ui.log.unread(), ui.badge()]).toEqual([1, 0, '1']);
        expect(ui.root.querySelector('.input-row .unread'), 'said once').toBeNull();
        ui.log.toggle();
        TestBed.inject(UiSettingsService).setTouchButtonsHidden(true);
        ui.detect();
        expect(ui.root.querySelector('.log-strip-unread')?.textContent?.trim()).toBe('1');
    });

    it('is not there in town, where the choice hides nothing, nor before chat unlocks', async () => {
        const town = await setup();
        TestBed.inject(UiSettingsService).setChatLogFilter('dungeon');
        town.chat.sendTeamTalk('hello');
        town.detect();
        expect(town.channelBtn()).toBeNull();
        expect(town.root.querySelector('.chat-log')?.textContent).toContain('hello');
        TestBed.resetTestingModule();

        const locked = await setup(Scenes.Dungeon, { chatRemembered: false });
        TestBed.inject(UiSettingsService).setChatLogFilter('chat');
        locked.store.startDungeon();
        locked.store.addMessage('One.');
        locked.detect();
        expect(locked.channelBtn()).toBeNull();
        expect(locked.root.querySelector('.log-title')).not.toBeNull();
        expect(locked.root.querySelector('.chat-log')?.textContent).toContain('One.');
    });
});
