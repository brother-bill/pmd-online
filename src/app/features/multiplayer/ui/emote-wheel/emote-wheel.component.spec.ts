import { onTestFinished } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { EmoteService } from '../../services/emote.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS, PLOT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import type { InputAction } from '../../../../shared/config/input-bindings.config';
import { HudDockLaneComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock-lane.component';
import { HudDockService, type HudDockView } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { Scenes } from '../../../../shared/enums/scenes';
import { getEmoteDef, starterEmoteIds } from '../../../../shared/config/emotes/emote-registry';
import { EMOTE_SLOT_COUNT, defaultSlots } from '../../lib/emote/emote-slots';
import { EmoteWheelComponent, isEmoteKey } from './emote-wheel.component';

/**
 * The wheel's keyboard loop (doc 23 §11.2/§11.5), driven with NO POINTER AT
 * ALL — which is the whole point of the ask's "keyboard and touch operate it
 * as a listbox, never pointer-only".
 *
 * The radial arrangement is presentation. What is asserted here is the
 * listbox: one tab stop, `aria-activedescendant` roving over eight named
 * options, Enter committing, Esc cancelling without sending.
 */

/** Echoes the key back, so assertions read the KEY, never English prose. */
const fakeTranslate = {
    instant: (key: string, params?: Record<string, string>) =>
        params ? `${key}:${Object.values(params).join(',')}` : key,
};

class FakePad {
    readonly events = new Subject<{ type: string; action: string }>();
    readonly analog$ = new Subject<{ leftStick: { x: number; y: number } }>();
    readonly registered = new Map<string, number[]>();
    readonly repeats = new Map<string, unknown>();

    readonly armConfirmGrace = vi.fn();

    registerAction(action: string, mapping: { gamepad?: { buttons?: number[] }; repeat?: unknown }): void {
        this.registered.set(action, mapping.gamepad?.buttons ?? []);
        this.repeats.set(action, mapping.repeat);
    }
    unregisterAction(action: string): void {
        this.registered.delete(action);
    }
    buttonEvents() {
        return this.events.asObservable();
    }
    analog() {
        return this.analog$.asObservable();
    }
}

/** `DialogService` as the wheel reads it, and the claim it takes over a full view. */
class FakeDialogs {
    readonly fullViewCovered = signal(false);
    readonly ignoreHeldCancel = vi.fn();
    readonly ignoreHeldDirections = vi.fn();
    readonly claims: { element: HTMLElement; selfDriven?: boolean }[] = [];
    constructor(readonly hasOpenDialogs: () => boolean) {}
    claimInput(claim: { element: HTMLElement; selfDriven?: boolean }): () => void {
        this.claims.push(claim);
        return () => void this.claims.splice(this.claims.indexOf(claim), 1);
    }
}

/** Only the surface the component touches — the service itself is specced. */
class FakeEmotes {
    readonly enabled = signal(true);
    readonly wheelOpen = signal(false);
    readonly composing = signal(false);
    readonly slotCount = EMOTE_SLOT_COUNT;
    readonly owned = signal<ReadonlySet<string>>(new Set(starterEmoteIds()));
    readonly slots = signal(defaultSlots(new Set(starterEmoteIds())));
    readonly played: number[] = [];
    /** What playSlot returns — false models the chat throttle refusing. */
    accept = true;

    readonly spokes = () => this.slots().map(id => (id ? (getEmoteDef(id) ?? null) : null));
    readonly ownedDefs = () =>
        [...this.owned()]
            .map(id => getEmoteDef(id)!)
            .sort((a, b) => a.id.localeCompare(b.id));

    /** A face bought for someone else: on the wheel, not playable now. */
    readonly notTheirs = signal<string | null>(null);
    readonly speakerName = signal('Pikachu');
    readonly syncSpeaker = vi.fn(async () => undefined);
    readonly canPlay = (id: string) => id !== this.notTheirs();

    readonly assigned: { index: number; id: string | null }[] = [];

    async setSlot(index: number, id: string | null): Promise<void> {
        this.assigned.push({ index, id });
        this.slots.update(rows => rows.map((cur, i) => (i === index ? id : cur)));
    }

    playSlot(index: number): boolean {
        if (!this.slots()[index]) return false;
        this.played.push(index);
        return this.accept;
    }
}

function setup(
    options: { scene?: string; dialogs?: boolean; moveWheel?: boolean; touch?: boolean } = {},
) {
    const emotes = new FakeEmotes();
    const pad = new FakePad();
    const dialogs = new FakeDialogs(() => !!options.dialogs);

    TestBed.configureTestingModule({
        imports: [EmoteWheelComponent],
        providers: [
            { provide: EmoteService, useValue: emotes },
            { provide: TranslationService, useValue: fakeTranslate },
            { provide: LibGamepadService, useValue: pad },
            {
                provide: SceneService,
                useValue: {
                    getCurrentScene: () => ({
                        scene: { key: options.scene ?? Scenes.HubWorld },
                        sound: { play: () => undefined },
                    }),
                },
            },
            { provide: DialogService, useValue: dialogs },
            {
                provide: DungeonTurnStore,
                useValue: {
                    moveWheelOpen: signal(!!options.moveWheel),
                    groundMenuOpen: signal(false),
                    hudFocusActive: signal(false),
                },
            },
        ],
    });

    TestBed.inject(InputDeviceService).use(options.touch ? 'touch' : 'keyboard');
    const fixture = TestBed.createComponent(EmoteWheelComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;

    const press = (key: string) => {
        const box = root.querySelector<HTMLElement>('.wheel');
        box?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        fixture.detectChanges();
    };
    /** The `V` hold, as the document-level listener sees it. */
    const holdV = () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true }));
        fixture.detectChanges();
    };
    const releaseV = () => {
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'v', bubbles: true }));
        fixture.detectChanges();
    };

    return {
        fixture,
        emotes,
        dialogs,
        pad,
        root,
        press,
        holdV,
        releaseV,
        pressPad: (button: number, type = 'down') => {
            TestBed.inject(InputDeviceService).use('gamepad');
            for (const [action, buttons] of pad.registered) {
                if (buttons.includes(button)) pad.events.next({ type, action });
            }
            fixture.detectChanges();
        },
        pressPicker: (key: string) => {
            root
                .querySelector<HTMLElement>('.picker')
                ?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            fixture.detectChanges();
        },
        box: () => root.querySelector<HTMLElement>('.wheel'),
        picker: () => root.querySelector<HTMLElement>('.picker'),
        choices: () => [...root.querySelectorAll<HTMLElement>('.picker [role="option"]')],
        pickActive: () =>
            root.querySelector<HTMLElement>('.picker')?.getAttribute('aria-activedescendant'),
        options: () => [...root.querySelectorAll<HTMLElement>('[role="option"]')],
        active: () => root.querySelector<HTMLElement>('.wheel')?.getAttribute('aria-activedescendant'),
    };
}

describe('EmoteWheelComponent — a face that is another Pokémon’s (owner, 2026-12-21)', () => {
    it('keeps its slot, says whose it is not, and learns who leads as it opens', () => {
        const t = setup();
        const face = t.emotes.slots()[0]!;
        t.emotes.notTheirs.set(face);
        t.holdV();
        expect(t.emotes.syncSpeaker).toHaveBeenCalled();
        const [first, second] = t.options();
        const name = getEmoteDef(face)!.nameKey;
        expect(first.getAttribute('aria-disabled')).toBe('true');
        expect(first.getAttribute('aria-label')).toBe(`story.emote.wheel.notTheirs:${name},Pikachu`);
        expect(first.querySelector('.name')!.textContent).toBe(name);
        expect(second.hasAttribute('aria-disabled')).toBe(false);
        expect(t.emotes.slots()[0]).toBe(face);
    });
});

describe('EmoteWheelComponent — opening (doc 23 §11.2)', () => {
    it('is absent until the hold opens it, and takes no space before that', () => {
        const h = setup();
        expect(h.box()).toBeNull();
        h.holdV();
        expect(h.box()).not.toBeNull();
    });

    it('stands the walker down while open, and only while open', () => {
        // EmoteService.wheelOpen IS ChatService.emoteWheelOpen, which every
        // scene's isUiCaptured closure already reads.
        const h = setup();
        expect(h.emotes.wheelOpen()).toBe(false);
        h.holdV();
        expect(h.emotes.wheelOpen()).toBe(true);
        h.press('Escape');
        expect(h.emotes.wheelOpen()).toBe(false);
    });

    // One TestBed per `it` — TestBed cannot be reconfigured once
    // instantiated, so these three states are three tests.
    it('refuses to open over a dialog (CDK already traps focus there)', () => {
        const h = setup({ dialogs: true });
        h.holdV();
        expect(h.box()).toBeNull();
    });

    it('refuses to open while the move wheel owns input', () => {
        const h = setup({ moveWheel: true });
        h.holdV();
        expect(h.box()).toBeNull();
    });

    it('refuses to open on a pre-game scene', () => {
        // A ring over the title card is noise, not an affordance.
        const h = setup({ scene: Scenes.MainMenu });
        h.holdV();
        expect(h.box()).toBeNull();
    });

    for (const key of ['j', 'k']) {
        it(`leaves the ${key.toUpperCase()} home view binding uncaptured and V exclusively opens emotes`, () => {
            const h = setup({ scene: Scenes.HomeRoom });
            const bindings = TestBed.inject(InputBindingsService);
            if (key === 'k') bindings.setBinding(INPUT_ACTIONS.HOME_VIEW_3D, { keys: [key] });
            // Observe after the wheel's real document CAPTURE listener, where
            // Phaser's window listener receives the event. No browser/GPU is
            // needed to prove the binding and chat-capture collision is gone.
            const received: { action: InputAction | null; captured: boolean }[] = [];
            const receive = (event: KeyboardEvent) => {
                received.push({
                    action: bindings.actionFor(event, PLOT_ACTIONS),
                    captured: h.emotes.wheelOpen(),
                });
            };
            window.addEventListener('keydown', receive);
            try {
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                document.body.dispatchEvent(event);
                h.fixture.detectChanges();
                expect(event.defaultPrevented).toBe(false);
                expect(h.box()).toBeNull();
                expect(received).toEqual([{ action: INPUT_ACTIONS.HOME_VIEW_3D, captured: false }]);

                h.holdV();
                expect(h.box()).not.toBeNull();
                expect(received).toEqual([
                    { action: INPUT_ACTIONS.HOME_VIEW_3D, captured: false },
                    { action: null, captured: true },
                ]);
                h.releaseV();
                expect(h.emotes.wheelOpen()).toBe(false);
            } finally {
                window.removeEventListener('keydown', receive);
            }
        });
    }

    it('never steals V from a text field', () => {
        const h = setup();
        const input = document.createElement('input');
        document.body.appendChild(input);
        onTestFinished(() => input.remove());
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true }));
        h.fixture.detectChanges();
        expect(h.box()).toBeNull();
    });
});

describe('EmoteWheelComponent — V on any keyboard layout (#chat 2026-12-06)', () => {
    it("opens and closes on V where the layout types no Latin letter there", () => {
        const h = setup();
        // A Russian layout's V key types м; a Japanese IME reports Process.
        for (const key of ['м', 'Process']) {
            document.dispatchEvent(new KeyboardEvent('keydown', { key, code: 'KeyV', bubbles: true }));
            h.fixture.detectChanges();
            expect(h.box()).not.toBeNull();
            document.dispatchEvent(new KeyboardEvent('keyup', { key, code: 'KeyV', bubbles: true }));
            h.fixture.detectChanges();
            expect(h.box()).toBeNull();
        }
    });

    it('reads a Latin layout by the letter it types, not the key it sits on', () => {
        // Dvorak: the V-labeled key sits where QWERTY has the period, and the
        // key in QWERTY's V place types k.
        expect(isEmoteKey({ key: 'v', code: 'Period' })).toBe(true);
        expect(isEmoteKey({ key: 'V', code: 'KeyV' })).toBe(true);
        expect(isEmoteKey({ key: 'k', code: 'KeyV' })).toBe(false);
        expect(isEmoteKey({ key: 'м', code: 'KeyV' })).toBe(true);
        expect(isEmoteKey({ key: 'м', code: 'KeyM' })).toBe(false);
    });
});

describe('EmoteWheelComponent — the listbox (doc 23 §11.2/§11.5)', () => {
    it('is ONE tab stop with eight options, not eight tab stops', () => {
        const h = setup();
        h.holdV();
        expect(h.box()?.getAttribute('role')).toBe('listbox');
        expect(h.box()?.getAttribute('tabindex')).toBe('0');
        expect(h.options()).toHaveLength(EMOTE_SLOT_COUNT);
        for (const option of h.options()) {
            expect(option.hasAttribute('tabindex')).toBe(false);
        }
    });

    it('names EVERY slot, including the empty ones', () => {
        const h = setup();
        h.holdV();
        for (const option of h.options()) {
            const label = option.getAttribute('aria-label');
            expect(label).toBeTruthy();
            expect(label).not.toBe('');
        }
        // The two unearned spokes SAY they are empty rather than being
        // unlabelled holes.
        const empties = h.options().filter(o => o.classList.contains('empty'));
        expect(empties.length).toBe(EMOTE_SLOT_COUNT - starterEmoteIds().length);
        for (const empty of empties) {
            expect(empty.getAttribute('aria-label')).toContain('story.emote.wheel.empty');
        }
    });

    it('moves aria-activedescendant with the arrows, both axes', () => {
        const h = setup();
        h.holdV();
        expect(h.active()).toBe('emote-slot-0');
        h.press('ArrowRight');
        expect(h.active()).toBe('emote-slot-1');
        h.press('ArrowDown');
        expect(h.active()).toBe('emote-slot-2');
        h.press('ArrowLeft');
        expect(h.active()).toBe('emote-slot-1');
        h.press('ArrowUp');
        expect(h.active()).toBe('emote-slot-0');
    });

    it('wraps, because a ring with ends is not a ring', () => {
        const h = setup();
        h.holdV();
        h.press('ArrowLeft');
        expect(h.active()).toBe(`emote-slot-${EMOTE_SLOT_COUNT - 1}`);
        h.press('ArrowRight');
        expect(h.active()).toBe('emote-slot-0');
    });

    it('jumps with Home and End', () => {
        const h = setup();
        h.holdV();
        h.press('End');
        expect(h.active()).toBe(`emote-slot-${EMOTE_SLOT_COUNT - 1}`);
        h.press('Home');
        expect(h.active()).toBe('emote-slot-0');
    });

    it('marks exactly one option selected, and it is the active one', () => {
        const h = setup();
        h.holdV();
        h.press('ArrowRight');
        h.press('ArrowRight');
        const selected = h.options().filter(o => o.getAttribute('aria-selected') === 'true');
        expect(selected).toHaveLength(1);
        expect(selected[0].id).toBe('emote-slot-2');
        // The cursor is a RING as well as an aria attribute — never colour
        // alone (1.4.1).
        expect(selected[0].classList.contains('active')).toBe(true);
    });
});

describe('EmoteWheelComponent — playing and cancelling', () => {
    it('plays the focused slot on Enter', () => {
        const h = setup();
        h.holdV();
        h.press('ArrowRight');
        h.press('Enter');
        expect(h.emotes.played).toEqual([1]);
    });

    it('plays on Space too, because a listbox option commits on both', () => {
        const h = setup();
        h.holdV();
        h.press(' ');
        expect(h.emotes.played).toEqual([0]);
    });

    it('plays the focused slot when the hold is RELEASED — the fast path', () => {
        const h = setup();
        h.holdV();
        h.press('ArrowRight');
        h.releaseV();
        expect(h.emotes.played).toEqual([1]);
        expect(h.box()).toBeNull();
    });

    it('Esc cancels: nothing is sent, and the wheel closes', () => {
        const h = setup();
        h.holdV();
        h.press('Escape');
        expect(h.emotes.played).toEqual([]);
        expect(h.box()).toBeNull();
        // ...and a later release cannot resurrect the send.
        h.releaseV();
        expect(h.emotes.played).toEqual([]);
    });

    it('plays at most once per hold, so a held key cannot machine-gun the party', () => {
        const h = setup();
        h.holdV();
        h.press('Enter');
        h.press('Enter');
        h.press('Enter');
        expect(h.emotes.played).toEqual([0]);
    });

    it('sends nothing for an empty slot, and does not consume the hold', () => {
        const h = setup();
        h.holdV();
        h.press('End'); // the last slot is unearned on a fresh save
        h.press('Enter');
        expect(h.emotes.played).toEqual([]);
        // The hold is still live — a mis-aimed press must not cost the turn.
        h.press('Home');
        h.press('Enter');
        expect(h.emotes.played).toEqual([0]);
    });

    it('lets a refused send be retried — a throttled press is not a spent one', () => {
        const h = setup();
        h.emotes.accept = false;
        h.holdV();
        h.press('Enter');
        expect(h.emotes.played).toEqual([0]);
        h.emotes.accept = true;
        h.press('Enter');
        expect(h.emotes.played).toEqual([0, 0]);
    });

    it('stops the arrow keys from also walking the player', () => {
        const h = setup();
        h.holdV();
        const box = h.box()!;
        const event = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
        box.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });

    it('leaves keys it does not handle alone', () => {
        const h = setup();
        h.holdV();
        const box = h.box()!;
        const event = new KeyboardEvent('keydown', { key: 'F5', cancelable: true });
        box.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });
});

describe('EmoteWheelComponent — the pad (doc 23 §11.2)', () => {
    it('registers its actions under emote-prefixed ids', () => {
        const h = setup();
        // The rule that stops two overlays fighting over one button.
        for (const action of h.pad.registered.keys()) {
            expect(action.startsWith('emote')).toBe(true);
        }
    });

    it('completes the whole loop on the pad alone', () => {
        const h = setup();
        h.pad.events.next({ type: 'down', action: 'emoteWheelHold' });
        h.fixture.detectChanges();
        expect(h.box()).not.toBeNull();

        h.pad.events.next({ type: 'down', action: 'emoteWheelNext' });
        h.fixture.detectChanges();
        expect(h.active()).toBe('emote-slot-1');

        h.pad.events.next({ type: 'down', action: 'emoteWheelPlay' });
        h.fixture.detectChanges();
        expect(h.emotes.played).toEqual([1]);
    });

    it('B cancels without sending', () => {
        const h = setup();
        h.pad.events.next({ type: 'down', action: 'emoteWheelHold' });
        h.fixture.detectChanges();
        h.pad.events.next({ type: 'down', action: 'emoteWheelClose' });
        h.fixture.detectChanges();
        expect(h.emotes.played).toEqual([]);
        expect(h.box()).toBeNull();
    });

    it('picks a spoke by stick ANGLE, not by stepping', () => {
        const h = setup();
        h.pad.events.next({ type: 'down', action: 'emoteWheelHold' });
        h.fixture.detectChanges();
        // Straight down is the slot opposite the top one.
        h.pad.analog$.next({ leftStick: { x: 0, y: 1 } });
        h.fixture.detectChanges();
        expect(h.active()).toBe(`emote-slot-${EMOTE_SLOT_COUNT / 2}`);
        // A stick at rest must not drag the cursor home.
        h.pad.analog$.next({ leftStick: { x: 0, y: 0 } });
        h.fixture.detectChanges();
        expect(h.active()).toBe(`emote-slot-${EMOTE_SLOT_COUNT / 2}`);
    });

    it('LATCHES on touch: the on-screen pill is a tap, not a hold', () => {
        const h = setup({ touch: true });
        h.pad.events.next({ type: 'down', action: 'emoteWheelHold' });
        h.fixture.detectChanges();
        h.pad.events.next({ type: 'up', action: 'emoteWheelHold' });
        h.fixture.detectChanges();
        // Closing on release would shut the ring before a finger arrived.
        expect(h.box()).not.toBeNull();
    });
});


describe('EmoteWheelComponent — arranging the slots (doc 23 §11.2)', () => {
    it('opens, navigates and assigns with only the controller, keeping the destination slot fixed', () => {
        const h = setup();
        h.pressPad(LibGamepadButton.LB);
        expect(h.root.querySelector('.hint-text')?.textContent).toContain('story.emote.wheel.hintPad');
        h.pressPad(LibGamepadButton.DPAD_LEFT); // empty last slot
        h.pressPad(LibGamepadButton.X);
        expect(document.activeElement).toBe(h.picker());
        expect(h.pickActive()).toBe('emote-pick-0');
        expect(h.picker()?.getAttribute('aria-describedby')).toBe('emote-picker-hint');
        expect(h.picker()?.querySelector('#emote-picker-hint')?.textContent)
            .toBe('story.emote.wheel.hintPickerPad');

        h.pressPad(LibGamepadButton.LB, 'up'); // arranging is not a hold gesture
        h.pressPad(LibGamepadButton.DPAD_DOWN);
        expect(h.pickActive()).toBe('emote-pick-1');
        expect(h.choices()[1].getAttribute('aria-selected')).toBe('true');
        h.pad.analog$.next({ leftStick: { x: 0, y: 1 } });
        h.fixture.detectChanges();
        expect(h.active()).toBe(`emote-slot-${EMOTE_SLOT_COUNT - 1}`);
        expect(h.pickActive()).toBe('emote-pick-1');

        h.pressPad(LibGamepadButton.A);
        expect(h.emotes.assigned).toEqual([{
            index: EMOTE_SLOT_COUNT - 1,
            id: h.emotes.ownedDefs()[0].id,
        }]);
        expect(h.emotes.played).toEqual([]);
        expect(h.picker()).toBeNull();
        expect(document.activeElement).toBe(h.box());
        expect(h.emotes.wheelOpen()).toBe(true);
    });

    it('wraps in both directions on the d-pad and clears a filled slot', () => {
        const h = setup();
        h.pressPad(LibGamepadButton.LB);
        h.pressPad(LibGamepadButton.X);
        const initial = Number(h.pickActive()!.replace('emote-pick-', ''));
        for (let i = 0; i < initial; i++) h.pressPad(LibGamepadButton.DPAD_UP);
        expect(h.pickActive()).toBe('emote-pick-0');
        h.pressPad(LibGamepadButton.DPAD_LEFT);
        expect(h.pickActive()).toBe(`emote-pick-${h.choices().length - 1}`);
        h.pressPad(LibGamepadButton.DPAD_RIGHT);
        expect(h.pickActive()).toBe('emote-pick-0');
        h.pressPad(LibGamepadButton.A);
        expect(h.emotes.assigned).toEqual([{ index: 0, id: null }]);
        expect(h.emotes.played).toEqual([]);
    });

    it('B returns from the picker to the same wheel slot, then closes the wheel', () => {
        const h = setup();
        h.pressPad(LibGamepadButton.LB);
        h.pressPad(LibGamepadButton.DPAD_RIGHT);
        h.pressPad(LibGamepadButton.X);
        h.pressPad(LibGamepadButton.DPAD_DOWN);
        h.pressPad(LibGamepadButton.B);
        expect(h.picker()).toBeNull();
        expect(h.active()).toBe('emote-slot-1');
        expect(document.activeElement).toBe(h.box());
        expect(h.emotes.assigned).toEqual([]);
        expect(h.emotes.played).toEqual([]);
        expect(h.emotes.wheelOpen()).toBe(true);
        h.pressPad(LibGamepadButton.B);
        expect(h.box()).toBeNull();
        expect(h.emotes.wheelOpen()).toBe(false);
    });

    it('ignores arrange while closed and repeated arrange or button releases inside the picker', () => {
        const h = setup();
        h.pressPad(LibGamepadButton.X);
        expect(h.picker()).toBeNull();
        h.pressPad(LibGamepadButton.LB);
        h.pressPad(LibGamepadButton.X);
        h.pressPad(LibGamepadButton.DPAD_DOWN);
        const selected = h.pickActive();
        h.pressPad(LibGamepadButton.X);
        h.pressPad(LibGamepadButton.DPAD_DOWN, 'up');
        h.pressPad(LibGamepadButton.A, 'up');
        h.pressPad(LibGamepadButton.B, 'up');
        expect(h.pickActive()).toBe(selected);
        expect(h.emotes.assigned).toEqual([]);
        expect(h.emotes.played).toEqual([]);
        h.fixture.destroy();
        expect(h.pad.registered.size).toBe(0);
        expect(h.emotes.wheelOpen()).toBe(false);
    });

    it('opens a SECOND listbox rather than changing what the first one means', () => {
        const h = setup();
        h.holdV();
        h.press('e');
        expect(h.picker()).not.toBeNull();
        expect(h.picker()?.getAttribute('role')).toBe('listbox');
        // The ring is still there and still a listbox — one listbox whose
        // options changed meaning under the reader is the thing to avoid.
        expect(h.box()?.getAttribute('role')).toBe('listbox');
    });

    it('offers every owned emote plus an explicit "leave empty"', () => {
        const h = setup();
        h.holdV();
        h.press('e');
        // Empty is a real choice: eight slots and six starters means a
        // player who wants a three-spoke wheel has to be able to say so.
        expect(h.choices()).toHaveLength(starterEmoteIds().length + 1);
        expect(h.choices()[0].getAttribute('aria-label')).toContain('story.emote.wheel.clear');
    });

    it('starts on the row the slot already holds', () => {
        const h = setup();
        h.holdV();
        h.press('ArrowRight'); // slot 1
        h.press('e');
        const held = h.emotes.slots()[1]!;
        const expected = h.choices().findIndex(
            c => c.getAttribute('aria-label') === getEmoteDef(held)!.nameKey,
        );
        expect(h.pickActive()).toBe(`emote-pick-${expected}`);
    });

    it('assigns the chosen emote to the focused slot and closes the picker', () => {
        const h = setup();
        h.holdV();
        h.press('ArrowRight');
        h.press('e');
        h.pressPicker('Home'); // the "leave empty" row
        h.pressPicker('ArrowDown'); // the first owned emote
        h.pressPicker('Enter');
        expect(h.emotes.assigned).toHaveLength(1);
        expect(h.emotes.assigned[0].index).toBe(1);
        expect(h.emotes.assigned[0].id).toBeTruthy();
        expect(h.picker()).toBeNull();
    });

    it('clears a slot through the "leave empty" row', () => {
        const h = setup();
        h.holdV();
        h.press('e');
        h.pressPicker('Home');
        h.pressPicker('Enter');
        expect(h.emotes.assigned).toEqual([{ index: 0, id: null }]);
    });

    it('Esc backs out of the picker WITHOUT closing the wheel or assigning', () => {
        const h = setup();
        h.holdV();
        h.press('e');
        h.pressPicker('Escape');
        expect(h.picker()).toBeNull();
        expect(h.emotes.assigned).toEqual([]);
        // Still on the ring — a back-out is not a cancel of everything.
        expect(h.box()).not.toBeNull();
    });

    it('never fires an emote while the picker is up', () => {
        const h = setup();
        h.holdV();
        h.press('e');
        // Releasing the hold mid-arrange must not send whatever the ring
        // happened to be pointing at, nor yank the panel away.
        h.releaseV();
        expect(h.emotes.played).toEqual([]);
        expect(h.picker()).not.toBeNull();
    });

    it('wraps the picker, like the ring', () => {
        const h = setup();
        h.holdV();
        h.press('e');
        h.pressPicker('Home');
        h.pressPicker('ArrowUp');
        expect(h.pickActive()).toBe(`emote-pick-${h.choices().length - 1}`);
    });

    it('gives touch a route in, since it has no modifier key to hide one behind', () => {
        const h = setup({ touch: true });
        h.pad.events.next({ type: 'down', action: 'emoteWheelHold' });
        h.fixture.detectChanges();
        const arrange = h.root.querySelector<HTMLButtonElement>('.arrange')!;
        // Arming is a pressed state AND a word change, never a tint alone.
        expect(arrange.getAttribute('aria-pressed')).toBe('false');
        arrange.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        h.fixture.detectChanges();
        expect(
            h.root.querySelector<HTMLButtonElement>('.arrange')?.getAttribute('aria-pressed'),
        ).toBe('true');

        // Now a spoke tap ARRANGES that slot instead of playing it.
        h.options()[2].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        h.fixture.detectChanges();
        expect(h.emotes.played).toEqual([]);
        expect(h.picker()).not.toBeNull();
    });
});

describe('EmoteWheelComponent — over a full view that allows it (Whiscash Pond, doc 108 §4)', () => {
    /** The pond as the wheel knows it: a view in the dock, and its Cast button. */
    function overPond(options: { emotes?: boolean; offered?: boolean; touch?: boolean; compact?: boolean; takes?: number } = {}) {
        // The pond's own full view is what counts as an open dialog here.
        const h = setup({ dialogs: true, touch: options.touch });
        const cast = document.createElement('button');
        const log = document.createElement('button');
        document.body.append(h.root, cast, log);
        onTestFinished(() => [h.root, cast, log].forEach(el => el.remove()));
        cast.focus();
        const allowed = signal(options.emotes ?? true);
        const view: HudDockView = {
            compact: signal(options.compact ?? false),
            focusBack: vi.fn(() => cast.focus()),
            takesPadButton: button => button === options.takes,
            ...(options.offered === false ? {} : { emotes: allowed }),
        };
        const closeView = TestBed.inject(HudDockService).openView(view);
        h.fixture.detectChanges();
        /** The Emotes button, drawn as the view's lane draws it. */
        const lane = TestBed.createComponent(HudDockLaneComponent);
        lane.componentRef.setInput('side', 'view');
        document.body.append(h.root, lane.nativeElement);
        const detect = () => [h.fixture, lane, h.fixture].forEach(fixture => fixture.detectChanges());
        detect();
        const button = () => (lane.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button');
        const tapButton = async () => {
            button()!.click();
            await Promise.resolve();
            detect();
        };
        return { ...h, cast, log, allowed, view, closeView, detect, button, tapButton };
    }

    const backdrop = (root: HTMLElement) => root.querySelector<HTMLElement>('.wheel-backdrop')!;

    it('opens on V, above the view, as a modal of its own that takes focus and the pad', () => {
        const h = overPond();
        h.holdV();
        expect(document.activeElement).toBe(h.box());
        expect(backdrop(h.root).classList).toContain('over-view');
        expect(backdrop(h.root).getAttribute('role')).toBe('dialog');
        expect(backdrop(h.root).getAttribute('aria-modal')).toBe('true');
        expect(h.dialogs.claims).toEqual([expect.objectContaining({ element: h.root, selfDriven: true })]);
    });

    it('is not a dialog and claims nothing over a map', () => {
        const h = setup();
        h.holdV();
        expect(backdrop(h.root).classList).not.toContain('over-view');
        expect(backdrop(h.root).hasAttribute('role')).toBe(false);
        expect(h.dialogs.claims).toEqual([]);
        h.releaseV();
        expect(h.dialogs.ignoreHeldCancel).not.toHaveBeenCalled();
    });

    it('plays on the release, then gives the pad and focus back to the view', () => {
        const h = overPond();
        h.holdV();
        h.press('ArrowRight');
        h.releaseV();
        expect(h.emotes.played).toEqual([1]);
        expect(h.box()).toBeNull();
        expect(h.dialogs.claims).toEqual([]);
        expect(document.activeElement).toBe(h.cast);
    });

    it('does the same on the pad: LB holds, the d-pad picks, A plays, B cancels', () => {
        const h = overPond();
        h.pressPad(LibGamepadButton.LB);
        h.pressPad(LibGamepadButton.DPAD_RIGHT);
        h.pressPad(LibGamepadButton.A);
        h.pressPad(LibGamepadButton.LB, 'up');
        expect(h.emotes.played).toEqual([1]);
        expect(document.activeElement).toBe(h.cast);

        h.pressPad(LibGamepadButton.LB);
        h.pressPad(LibGamepadButton.B);
        expect(h.box()).toBeNull();
        expect(h.emotes.played).toEqual([1]);
        // A held B or d-pad is the wheel's press, not the pond's next one.
        expect(h.dialogs.ignoreHeldCancel).toHaveBeenCalledTimes(2);
        expect(h.dialogs.ignoreHeldDirections).toHaveBeenCalledTimes(2);
        // And a held LB does not come round again and reopen it.
        expect(h.pad.repeats.get('emoteWheelHold')).toBe(false);
    });

    it.each([
        ['the view does not allow it now', (h: ReturnType<typeof overPond>) => h.allowed.set(false)],
        ['something else is open over the view', (h: ReturnType<typeof overPond>) => h.dialogs.fullViewCovered.set(true)],
        ['the chat there is being written in', (h: ReturnType<typeof overPond>) => h.emotes.composing.set(true)],
        ['the view has gone from the dock', (h: ReturnType<typeof overPond>) => h.closeView()],
    ])('stays shut, and closes without sending, when %s', (_, stop) => {
        const open = overPond();
        open.holdV();
        expect(open.box()).not.toBeNull();
        stop(open);
        open.fixture.detectChanges();
        expect(open.box()).toBeNull();
        open.releaseV();
        expect(open.emotes.played).toEqual([]);
        expect(open.dialogs.claims).toEqual([]);

        open.holdV();
        open.pressPad(LibGamepadButton.LB);
        expect(open.box()).toBeNull();
    });

    it('has an Emotes button where the chat rests as its icon, only while the view allows the wheel', () => {
        expect(overPond().button()).toBeNull();
        TestBed.resetTestingModule();
        const h = overPond({ compact: true });
        expect(h.button()!.textContent!.trim()).toBe('story.emote.wheel.open');
        for (const [off, on] of [
            [() => h.allowed.set(false), () => h.allowed.set(true)],
            [() => h.emotes.composing.set(true), () => h.emotes.composing.set(false)],
            [() => h.emotes.enabled.set(false), () => h.emotes.enabled.set(true)],
        ]) {
            off();
            h.detect();
            expect(h.button()).toBeNull();
            on();
            h.detect();
            expect(h.button()).not.toBeNull();
        }
        h.closeView();
        h.detect();
        expect(h.button()).toBeNull();
    });

    it('opens on a tap of it, and a tapped emote plays, closes, and clicks nothing underneath', async () => {
        const h = overPond({ compact: true, touch: true });
        await h.tapButton();
        expect(document.activeElement).toBe(h.box());
        const down = new Event('touchstart', { bubbles: true, cancelable: true });
        const spoke = h.options()[2];
        spoke.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        // The same finger's touch, before the wheel leaves the page.
        spoke.dispatchEvent(down);
        h.detect();
        expect(h.emotes.played).toEqual([2]);
        expect(h.box()).toBeNull();
        expect(down.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(h.cast);
    });

    it('cancels on a tap outside, which clicks nothing underneath, and lets a finger scroll the arrange list', async () => {
        const h = overPond({ compact: true, touch: true });
        const touch = (el: HTMLElement) => {
            const event = new Event('touchstart', { bubbles: true, cancelable: true });
            el.dispatchEvent(event);
            return event.defaultPrevented;
        };
        await h.tapButton();
        h.press('e');
        expect(touch(h.choices()[0])).toBe(false);
        h.pressPicker('Escape');
        const outside = backdrop(h.root);
        outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        expect(touch(outside)).toBe(true);
        h.detect();
        expect(h.box()).toBeNull();
        expect(h.emotes.played).toEqual([]);
    });

    it('opened by its button it waits for a play from any device, and ignores a hold let go', async () => {
        const h = overPond({ compact: true });
        await h.tapButton();
        h.releaseV();
        h.pressPad(LibGamepadButton.LB, 'up');
        expect(h.box()).not.toBeNull();
        // Enter opened it and is still down.
        h.box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true }));
        expect(h.emotes.played).toEqual([]);
        h.press('ArrowRight');
        h.press('Enter');
        expect(h.emotes.played).toEqual([1]);
        expect(h.box()).toBeNull();

        await h.tapButton();
        TestBed.inject(InputDeviceService).use('keyboard');
        h.detect();
        h.options()[3].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        h.detect();
        expect(h.emotes.played).toEqual([1, 3]);
        expect(h.box()).toBeNull();
        expect(document.activeElement).toBe(h.cast);
    });

    it('leaves LB alone, down and up, while the view has given it to something of its own', () => {
        const h = overPond({ takes: LibGamepadButton.LB });
        h.pressPad(LibGamepadButton.LB);
        expect(h.box()).toBeNull();
        h.holdV();
        h.pressPad(LibGamepadButton.LB);
        h.pressPad(LibGamepadButton.LB, 'up');
        expect(h.box()).not.toBeNull();
        expect(h.emotes.played).toEqual([]);
        // The next place's LB is the wheel's again.
        h.press('Escape');
        h.closeView();
        TestBed.inject(HudDockService).openView({ ...h.view, takesPadButton: undefined });
        h.pressPad(LibGamepadButton.LB);
        expect(h.box()).not.toBeNull();
    });

    it('stays shut over a view that never offers it', () => {
        const h = overPond({ offered: false });
        h.holdV();
        h.pressPad(LibGamepadButton.LB);
        expect(h.box()).toBeNull();
    });

    it('sends nothing when the view stops allowing it and the key comes up in the same moment', () => {
        const h = overPond();
        h.holdV();
        h.allowed.set(false);
        // No change detection between the two: the effect has not run yet.
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'v', bubbles: true }));
        expect(h.emotes.played).toEqual([]);
        expect(document.activeElement).toBe(h.cast);
    });

    it('goes, sends nothing and leaves focus alone when the player clicks back into the view', () => {
        const h = overPond();
        h.holdV();
        h.log.focus();
        h.fixture.detectChanges();
        expect(h.box()).toBeNull();
        expect(document.activeElement).toBe(h.log);
        expect(h.view.focusBack).not.toHaveBeenCalled();
        h.releaseV();
        expect(h.emotes.played).toEqual([]);
    });

    it('keeps the arrange list inside it: focus moving between the two closes nothing', () => {
        const h = overPond();
        h.holdV();
        h.press('e');
        expect(document.activeElement).toBe(h.picker());
        h.pressPicker('Escape');
        expect(document.activeElement).toBe(h.box());
        h.press('Escape');
        expect(document.activeElement).toBe(h.cast);
    });

    it('never takes focus off a dialog that opened over it', () => {
        const h = overPond();
        h.holdV();
        const prompt = document.createElement('button');
        document.body.append(prompt);
        onTestFinished(() => prompt.remove());
        prompt.focus();
        h.dialogs.fullViewCovered.set(true);
        h.fixture.detectChanges();
        expect(h.box()).toBeNull();
        expect(document.activeElement).toBe(prompt);
    });
});
