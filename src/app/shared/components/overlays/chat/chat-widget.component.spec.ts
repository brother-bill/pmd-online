import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { Scenes } from '../../../enums/scenes';
import { ChatWidgetComponent } from './chat-widget.component';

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

/** Echoes the key back, so assertions read the KEY and never English prose. */
const fakeTranslate = { instant: (key: string) => key };

class FakeSave {
    profile: Record<string, unknown> = {
        teamName: 'Team Test',
        rankPoints: 0,
        settings: {} as Record<string, unknown>,
    };

    async getProfile() {
        return this.profile as never;
    }

    async mutateProfile(fn: (current: never) => { patch: Record<string, unknown> }) {
        const { patch } = fn(this.profile as never);
        this.profile = { ...this.profile, ...patch };
        return null as never;
    }
}

/** Only the surface ChatService + the widget actually touch. */
class FakeSession {
    readonly shareCode = signal<string | null>(null);
    readonly isActive = signal(false);
    readonly peers = signal<{ peerId: string; name: string; badge: string }[]>([]);
    readonly sent: unknown[] = [];
    onChat?: (payload: unknown, fromPeerId: string) => void;

    sendChat(payload: unknown): void {
        this.sent.push(payload);
    }

    join(code: string): void {
        this.shareCode.set(code);
        this.isActive.set(true);
    }
}

class FakePad {
    readonly events = new Subject<{ type: string; action: string }>();
    readonly registered = new Map<string, number[]>();

    registerAction(action: string, mapping: { gamepad?: { buttons?: number[] } }): void {
        this.registered.set(action, mapping.gamepad?.buttons ?? []);
    }

    unregisterAction(action: string): void {
        this.registered.delete(action);
    }

    buttonEvents() {
        return this.events.asObservable();
    }
}

async function setup(scene: string = Scenes.HubWorld) {
    const session = new FakeSession();
    const save = new FakeSave();
    const scene$ = new BehaviorSubject<unknown>({ scene: { key: scene } });
    const opened: unknown[] = [];

    TestBed.configureTestingModule({
        imports: [ChatWidgetComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: SaveService, useValue: save },
            { provide: TranslationService, useValue: fakeTranslate },
            { provide: LibGamepadService, useValue: new FakePad() },
            { provide: SceneService, useValue: { getSceneChanges: () => scene$ } },
            {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: () => false,
                    open: (component: unknown) => {
                        opened.push(component);
                        return { closed: new Subject() };
                    },
                },
            },
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(false) } },
        ],
    });

    const chat = TestBed.inject(ChatService);
    // Let the service's lazy EventBus import land INSIDE the test, or vitest
    // tears the environment down under it (see ChatService.busReady).
    await chat.busReady;
    const fixture = TestBed.createComponent(ChatWidgetComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;

    return {
        fixture,
        chat,
        session,
        save,
        opened,
        scene$,
        pill: () => root.querySelector<HTMLButtonElement>('.chat-pill'),
        panel: () => root.querySelector<HTMLElement>('.chat-panel'),
        input: () => root.querySelector<HTMLInputElement>('.talk-input'),
        startParty: () => root.querySelector<HTMLButtonElement>('.start-party'),
        /** The element the disabled field points `aria-describedby` at. */
        inputReason: () => {
            const id = root
                .querySelector<HTMLInputElement>('.talk-input')
                ?.getAttribute('aria-describedby');
            return id ? root.querySelector<HTMLElement>(`#${id}`) : null;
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

    it('names the pill in words, not in an emoji alone', async () => {
        const ui = await setup();
        expect(ui.pill()?.textContent).toContain('story.chat.pill');
    });

    it('stays out of the pre-game scenes', async () => {
        const ui = await setup(Scenes.MainMenu);
        expect(ui.pill()).toBeNull();
        expect(ui.panel()).toBeNull();
    });

    it('with no party, the panel routes to Play Together instead of dead-ending', async () => {
        const ui = await setup();
        ui.pill()?.click();
        ui.detect();
        expect(ui.panel()).not.toBeNull();
        expect(ui.buttonLabels()).toContain('story.chat.startParty');

        const start = ui.startParty();
        start?.click();
        // The dialog component is imported lazily (it drags the spar lobby
        // in), so the open lands once that chunk resolves — poll, don't
        // guess a tick count.
        for (let i = 0; i < 200 && ui.opened.length === 0; i++) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        ui.detect();
        expect(ui.opened).toHaveLength(1);
        expect(ui.panel()).toBeNull(); // the panel got out of the dialog's way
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

    it('teaches the shortcut in the panel', async () => {
        const ui = await setup();
        ui.pill()?.click();
        ui.detect();
        expect(ui.panel()?.textContent).toContain('story.chat.hint');
    });
});

/**
 * The 2026-09-14 playtest asked "how do i even chat to my team? no input
 * box ... do i need to have someone else in my lobby?" — and the answer was
 * yes, by design (doc 23 §party room only). The defect was that the widget
 * only communicated the rule by leaving the field OUT, which reads as broken
 * rather than as a rule. So the solo state renders the field it cannot
 * offer, disabled and carrying its own reason.
 */
describe('ChatWidgetComponent — solo says what it needs, where you are looking', () => {
    it('renders the Team Talk field DISABLED with the reason on it', async () => {
        const ui = await setup();
        ui.pill()?.click();
        ui.detect();

        const input = ui.input();
        expect(input, 'an absent input reads as broken').not.toBeNull();
        // Native disabled, so Tab walks past it to the button that fixes the
        // state; aria-disabled so the state is explicit to AT (4.1.2).
        expect(input?.disabled).toBe(true);
        expect(input?.getAttribute('aria-disabled')).toBe('true');
        expect(input?.getAttribute('placeholder')).toBe('story.chat.needsParty');
        expect(input?.getAttribute('aria-label')).toBe('story.chat.teamtalk.label');
        // ...and the WHY resolves to a real element, not a dangling id.
        expect(ui.inputReason()?.textContent).toContain('story.chat.noPartyHint');
    });

    it('puts Start Party directly beneath the field, and leaves it reachable', async () => {
        const ui = await setup();
        ui.pill()?.click();
        ui.detect();

        const start = ui.startParty();
        expect(start).not.toBeNull();
        expect(start?.disabled).toBe(false);
        // "Directly beneath" is document order, which is also tab order: the
        // disabled field is skipped and the next stop is the way out.
        expect(
            ui.input()!.compareDocumentPosition(start!) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it('carries the same one-liner on the pill, before it is opened at all', async () => {
        const ui = await setup();
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.openNoParty');
        expect(ui.pill()?.getAttribute('title')).toContain('story.chat.needsParty');
    });

    it('sends `/` to Start Party rather than to a field that cannot take focus', async () => {
        const ui = await setup();
        ui.press('/');
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.startParty());
    });

    it('hands back a live field — and drops the solo scaffolding — in a party', async () => {
        const ui = await setup();
        ui.session.join('QK7PW3');
        ui.detect();
        ui.pill()?.click();
        ui.detect();

        const input = ui.input();
        expect(input?.disabled).toBe(false);
        expect(input?.getAttribute('aria-disabled')).toBeNull();
        expect(input?.getAttribute('placeholder')).toBe('story.chat.teamtalk.placeholder');
        expect(ui.startParty()).toBeNull();
        expect(ui.pill()).toBeNull(); // panel is open; check the label on close
        ui.press('Escape');
        expect(ui.pill()?.getAttribute('aria-label')).toBe('story.chat.open');
    });
});

describe('ChatWidgetComponent — keyboard round trip (WCAG 2.1.1 / 2.4.3)', () => {
    it('Y opens, Esc closes, and focus lands back on the pill', async () => {
        const ui = await setup();
        ui.press('y');
        expect(ui.panel()).not.toBeNull();

        // Focus moves INTO the panel so a screen reader reads it
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.panel());

        ui.press('Escape');
        expect(ui.panel()).toBeNull();
        await new Promise(resolve => setTimeout(resolve));
        ui.detect();
        expect(document.activeElement).toBe(ui.pill());
    });

    it('the gamepad SELECT/RB/B actions are registered', async () => {
        await setup();
        const pad = TestBed.inject(LibGamepadService) as unknown as FakePad;
        expect([...pad.registered.keys()]).toEqual([
            'chatToggle',
            'chatQuickWheel',
            'chatClose',
        ]);
    });
});

describe('ChatWidgetComponent — an arrival you can hear', () => {
    it('announces a peer line that lands while the panel is shut', async () => {
        const ui = await setup();
        ui.session.join('QK7PW3');
        ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Ember', badge: '🥉' }]);
        ui.detect();

        ui.session.onChat?.(
            { k: 't', p: '', t: 'on my way', ts: 1000, seq: 0 },
            'peer-a',
        );
        ui.detect();

        const status = (ui.fixture.nativeElement as HTMLElement).querySelector(
            '[role="status"]',
        );
        expect(status?.textContent).toContain('Team Ember');
        expect(status?.textContent).toContain('on my way');
        expect(ui.chat.unread()).toBe(1);
    });
});
