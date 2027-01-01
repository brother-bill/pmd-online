import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { TownFaceHoldService } from '../../../../core/services/input/town-face-hold.service';
import { TouchDeckYieldService } from '../../../../core/services/touch-device/touch-deck-yield.service';
import { HudDockService } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { PICTURE_LOG_ID, PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { UprightLayoutService } from '../../../../core/services/touch-device/upright-layout.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { HUD_ICON_PATHS } from '../../../../shared/components/hud-icon/hud-icon.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { enInstant } from '../../../../../testing/en-pack';
import { claimCanvasTouches, virtualGamepad } from '../../../../shared/lib/input/virtual-pad';
import { SidewaysTrialService } from '../../services/sideways-trial/sideways-trial.service';
import {
    NOTCH_VECTORS,
    applyStickDeadZone,
    dpadArm,
    dpadChord,
    dpadNotch,
    snapStickToNotch,
    stickNotch,
    STICK_DEAD_ZONE,
    TouchControlsComponent,
} from './touch-controls.component';

/** The zone's box in client px; jsdom has no layout, so it is stubbed. */
const ZONE = { left: 0, top: 300, width: 200, height: 300 };
const STICK = 100; // base size → radius 50

describe('TouchControlsComponent floating stick', () => {
    let fixture: ComponentFixture<TouchControlsComponent>;
    let root: HTMLElement;
    let zone: HTMLElement;
    let base: HTMLElement;
    let canvas: HTMLCanvasElement;
    let virtualButtons: Map<number, boolean>;
    /** Every virtual press, in order (the menu d-pad's are taps). */
    let presses: number[];
    const onFloor = signal(false);

    beforeEach(() => {
        virtualButtons = new Map();
        presses = [];
        onFloor.set(false);
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: DungeonTurnStore,
                    useValue: {
                        dungeonActive: onFloor,
                        groundMenuOpen: signal(false),
                        moveWheelOpen: signal(false),
                        hudFocusActive: signal(false),
                        cutsceneActive: signal(false),
                    },
                },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false) } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        setVirtualButton: (b: number, p: boolean) => {
                            virtualButtons.set(b, p);
                            if (p) presses.push(b);
                        },
                        setVirtualStick: () => undefined,
                    },
                },
            ],
        });
        fixture = TestBed.createComponent(TouchControlsComponent);
        fixture.detectChanges();
        root = fixture.nativeElement as HTMLElement;
        document.body.append(root);
        zone = root.querySelector<HTMLElement>('.stick-zone')!;
        base = root.querySelector<HTMLElement>('.stick-base')!;
        vi.spyOn(zone, 'getBoundingClientRect').mockReturnValue(
            new DOMRect(ZONE.left, ZONE.top, ZONE.width, ZONE.height),
        );
        vi.spyOn(base, 'offsetWidth', 'get').mockReturnValue(STICK);
        canvas = document.createElement('canvas');
        document.body.append(canvas);
    });

    afterEach(() => {
        fixture.destroy();
        canvas.remove();
        root.remove();
    });

    const axes = () => {
        const [x, y] = virtualGamepad()!.axes;
        return { x, y };
    };

    function pointer(type: string, target: EventTarget, x: number, y: number, pointerId = 1): PointerEvent {
        const event = new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
    }

    it('plants the base centered under the first touch anywhere in the zone, at rest', () => {
        const down = pointer('pointerdown', zone, 120, 420);
        expect(down.defaultPrevented).toBe(true);
        expect(base.classList.contains('planted')).toBe(true);
        // top-left = touch - zone origin - radius
        expect(base.style.left).toBe('70px');
        expect(base.style.top).toBe('70px');
        expect(axes()).toEqual({ x: 0, y: 0 });
    });

    it('keeps its press from the page, but not from a window listener: how the chat hears the player go back to walking', () => {
        const onDocument = vi.fn();
        const onWindow = vi.fn();
        document.addEventListener('pointerdown', onDocument, { capture: true });
        window.addEventListener('pointerdown', onWindow, { capture: true });
        try {
            pointer('pointerdown', zone, 120, 420);
        } finally {
            document.removeEventListener('pointerdown', onDocument, { capture: true });
            window.removeEventListener('pointerdown', onWindow, { capture: true });
        }
        expect(onDocument).not.toHaveBeenCalled();
        expect(onWindow).toHaveBeenCalledOnce();
    });

    it('steers by the swipe from where the finger landed, not by where it is on the zone', () => {
        pointer('pointerdown', zone, 120, 420);
        pointer('pointermove', zone, 170, 420); // full radius right
        expect(axes().x).toBeCloseTo(1);
        expect(axes().y).toBeCloseTo(0);
        // One menu step, tapped: the d-pad is not left held for the lib's repeat.
        expect(presses).toEqual([LibGamepadButton.DPAD_RIGHT]);
        expect(virtualButtons.get(LibGamepadButton.DPAD_RIGHT)).toBe(false);
        pointer('pointermove', document.body, 120, 300); // far up, clamped to the rim
        expect(axes().x).toBeCloseTo(0);
        expect(axes().y).toBeCloseTo(-1);
    });

    it('ignores a wobble inside the dead zone so a tap never moves', () => {
        pointer('pointerdown', zone, 120, 420);
        pointer('pointermove', zone, 120 + 50 * STICK_DEAD_ZONE * 0.9, 420);
        expect(axes()).toEqual({ x: 0, y: 0 });
        pointer('pointerup', zone, 120 + 50 * STICK_DEAD_ZONE * 0.9, 420);
        expect(virtualButtons.get(LibGamepadButton.DPAD_RIGHT)).not.toBe(true);
    });

    it('returns the base to its resting spot and zeroes the stick on release', () => {
        pointer('pointerdown', zone, 120, 420);
        pointer('pointermove', zone, 170, 420);
        pointer('pointerup', zone, 170, 420);
        expect(base.classList.contains('planted')).toBe(false);
        expect(base.style.left).toBe('');
        expect(axes()).toEqual({ x: 0, y: 0 });
        expect(virtualButtons.get(LibGamepadButton.DPAD_RIGHT)).toBe(false);
    });

    it('lets a second finger press buttons while the stick is held, and ignores a second stick finger', () => {
        pointer('pointerdown', zone, 120, 420, 1);
        pointer('pointermove', zone, 170, 420, 1);
        const a = root.querySelector<HTMLButtonElement>('button.face-a')!;
        pointer('pointerdown', a, 500, 500, 2);
        expect(virtualGamepad()!.buttons[LibGamepadButton.A].pressed).toBe(true);
        pointer('pointerdown', zone, 40, 340, 3); // another finger in the zone
        expect(base.style.left).toBe('70px'); // still planted where finger 1 landed
        pointer('pointermove', zone, 40, 340, 3);
        expect(axes().x).toBeCloseTo(1);
        pointer('pointerup', a, 500, 500, 2);
        expect(virtualGamepad()!.buttons[LibGamepadButton.A].pressed).toBe(false);
        expect(axes().x).toBeCloseTo(1);
    });

    /**
     * Fingers as a phone sends them: each one's pointerdown, then a
     * touchstart whose `touches` are the fingers on the glass. Every pointer
     * here says it is the primary one, which the deck must not believe.
     */
    describe('which fingers are really down (in-game report 2027-01-01)', () => {
        interface Finger { id: number; pointerId: number; target: EventTarget; x: number; y: number }
        let glass: Finger[];
        let nextPointer: number;
        beforeEach(() => {
            glass = [];
            nextPointer = 100;
        });

        const send = (type: string, finger: Finger, pointerType = 'touch') => {
            finger.target.dispatchEvent(new PointerEvent(type, {
                bubbles: true, cancelable: true, clientX: finger.x, clientY: finger.y,
                pointerId: finger.pointerId, pointerType, isPrimary: true,
            }));
        };
        const touch = (type: string, changed: Finger[]) => {
            const list = (fingers: Finger[]) =>
                fingers.map(f => ({ identifier: f.id, target: f.target, clientX: f.x, clientY: f.y }));
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'changedTouches', { value: list(changed) });
            Object.defineProperty(event, 'touches', { value: list(glass) });
            changed[0].target.dispatchEvent(event);
            fixture.detectChanges();
        };
        const finger = (target: EventTarget, x: number, y: number, id = nextPointer): Finger =>
            ({ id, pointerId: nextPointer++, target, x, y });
        const down = (...fingers: Finger[]) => {
            for (const f of fingers) send('pointerdown', f);
            glass.push(...fingers);
            touch('touchstart', fingers);
            return fingers[0];
        };
        const move = (f: Finger, x: number, y: number) => {
            Object.assign(f, { x, y });
            send('pointermove', f);
            touch('touchmove', [f]);
        };
        const up = (f: Finger) => {
            send('pointerup', f);
            glass = glass.filter(other => other !== f);
            touch('touchend', [f]);
        };
        /** The finger leaves and the page is told nothing. */
        const lose = (f: Finger) => void (glass = glass.filter(other => other !== f));
        const button = (key: string) => root.querySelector<HTMLButtonElement>(`button.face-${key}`)!;
        const pressed = (index: number) => virtualGamepad()!.buttons[index].pressed;
        const twoFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const useDpad = () => {
            TestBed.inject(UiSettingsService).setTouchPad('dpad');
            vi.spyOn(base, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 400, 150, 150));
            fixture.detectChanges();
        };

        it.each([['a', LibGamepadButton.A], ['b', LibGamepadButton.B], ['y', LibGamepadButton.Y]] as const)(
            'keeps walking while a second finger taps %s', (key, index) => {
                const thumb = down(finger(zone, 120, 420));
                move(thumb, 170, 420);
                for (let tap = 0; tap < 2; tap++) {
                    const other = down(finger(button(key), 500, 500));
                    expect(pressed(index)).toBe(true);
                    expect(axes().x).toBeCloseTo(1);
                    move(thumb, 171, 420);
                    expect(pressed(index), 'the thumb moving lets go of nothing').toBe(true);
                    up(other);
                    expect(pressed(index)).toBe(false);
                    expect(axes().x).toBeCloseTo(1);
                }
                expect(base.style.left, 'still planted where the thumb landed').toBe('70px');
                up(thumb);
                expect(axes()).toEqual({ x: 0, y: 0 });
            },
        );

        it('keeps the stick under a second finger in its zone, and gives that finger nothing later', () => {
            const thumb = down(finger(zone, 120, 420));
            move(thumb, 170, 420);
            const other = down(finger(zone, 40, 340));
            expect(axes().x).toBeCloseTo(1);
            up(thumb);
            move(other, 90, 340);
            expect(axes()).toEqual({ x: 0, y: 0 });
        });

        it('on the D-pad, keeps an arm held while a second finger taps another arm or A', async () => {
            useDpad();
            const thumb = down(finger(zone, 165, 475));
            expect(axes().x).toBe(1);
            const second = down(finger(zone, 95, 405));
            expect(axes().x).toBeGreaterThan(0);
            expect(axes().y).toBeLessThan(0);
            up(second);
            await twoFrames(); // a tap stays on the pad until a frame has read it
            expect(axes()).toEqual({ x: 1, y: 0 });
            const a = down(finger(button('a'), 500, 500));
            expect([pressed(LibGamepadButton.A), axes().x]).toEqual([true, 1]);
            up(a);
            expect(axes()).toEqual({ x: 1, y: 0 });
            up(thumb);
            expect(axes()).toEqual({ x: 0, y: 0 });
        });

        it('keeps A held when the stick is taken after it', () => {
            const a = down(finger(button('a'), 500, 500));
            const thumb = down(finger(zone, 120, 420));
            move(thumb, 120, 370);
            expect(pressed(LibGamepadButton.A)).toBe(true);
            expect(axes().y).toBeCloseTo(-1);
            up(a);
            expect(axes().y).toBeCloseTo(-1);
        });

        // A browser may give the new touch a new identifier, or the lost one's again.
        it.each([['a new identifier', 7], ['the same identifier again', 0]])(
            'takes the stick from a lost finger for the next one, at once: %s', (_what, id) => {
                const lost = down(finger(zone, 120, 420, 0));
                move(lost, 170, 420);
                lose(lost);
                expect(axes().x, 'nobody has said so yet').toBeCloseTo(1);
                const next = down(finger(zone, 60, 400, id));
                expect(axes()).toEqual({ x: 0, y: 0 });
                expect(base.style.left, 'planted under the new finger').toBe('10px');
                move(next, 60, 350);
                expect(axes().y).toBeCloseTo(-1);
                up(next);
                expect(axes()).toEqual({ x: 0, y: 0 });
            },
        );

        it('takes it on the bare canvas too, and keeps that touch from the game', () => {
            lose(down(finger(canvas, 100, 500)));
            const gameSaw = vi.fn();
            canvas.addEventListener('touchstart', gameSaw);
            const next = down(finger(canvas, 60, 450));
            move(next, 110, 450);
            expect(axes().x).toBeCloseTo(1);
            expect(gameSaw).not.toHaveBeenCalled();
        });

        it('does not leave a lost Y held, which turns the walker in place and takes no step', () => {
            lose(down(finger(button('y'), 500, 500)));
            expect(pressed(LibGamepadButton.Y)).toBe(true);
            const thumb = down(finger(zone, 120, 420));
            move(thumb, 170, 420);
            expect(pressed(LibGamepadButton.Y)).toBe(false);
            expect(axes().x).toBeCloseTo(1);
        });

        it('hears it from another finger moving or lifting as well, which keeps what it holds', () => {
            for (const say of ['move', 'lift'] as const) {
                const thumb = down(finger(zone, 120, 420));
                move(thumb, 170, 420);
                const a = down(finger(button('a'), 500, 500));
                lose(down(finger(button('y'), 460, 500)));
                if (say === 'move') move(thumb, 171, 420);
                else up(a);
                expect(pressed(LibGamepadButton.Y), say).toBe(false);
                expect(axes().x, say).toBeCloseTo(1);
                expect(pressed(LibGamepadButton.A), say).toBe(say === 'move');
                for (const f of [...glass]) up(f);
            }
        });

        it('a tap on the button a lost finger held is a press of its own', async () => {
            const lost = down(finger(button('a'), 500, 500));
            lose(lost);
            const next = down(finger(button('a'), 500, 500));
            expect(pressed(LibGamepadButton.A), 'up for a frame, so a poll sees the edge').toBe(false);
            await twoFrames();
            expect(pressed(LibGamepadButton.A)).toBe(true);
            send('lostpointercapture', lost);
            expect(pressed(LibGamepadButton.A), 'the lost one ending late is not this one').toBe(true);
            up(next);
            expect(pressed(LibGamepadButton.A)).toBe(false);
        });

        it('a D-pad press after a lost one is one menu step, whichever arm it was', () => {
            useDpad();
            for (const [x, y, arm] of [
                [165, 475, LibGamepadButton.DPAD_RIGHT], // the lost one's own arm
                [25, 475, LibGamepadButton.DPAD_LEFT],
                [95, 545, LibGamepadButton.DPAD_DOWN],
            ]) {
                lose(down(finger(zone, 165, 475)));
                presses.length = 0;
                const next = down(finger(zone, x, y));
                expect(presses.filter(press => press === arm)).toEqual([arm]);
                expect(virtualButtons.get(arm)).toBe(true);
                up(next);
                expect(virtualButtons.get(arm)).toBe(false);
            }
        });

        it('two new fingers in one touchstart each keep what they took, and a lost one goes', () => {
            lose(down(finger(button('y'), 460, 500)));
            const thumb = finger(zone, 120, 420);
            const a = finger(button('a'), 500, 500);
            down(a, thumb);
            expect([pressed(LibGamepadButton.A), pressed(LibGamepadButton.Y)]).toEqual([true, false]);
            move(thumb, 170, 420);
            expect(axes().x).toBeCloseTo(1);
            expect(pressed(LibGamepadButton.A)).toBe(true);
        });

        it('two new fingers told in a touchstart for each target keep theirs too', () => {
            const thumb = finger(zone, 120, 420);
            const a = finger(button('a'), 500, 500);
            send('pointerdown', thumb);
            send('pointerdown', a);
            glass.push(thumb, a);
            touch('touchstart', [thumb]);
            expect(pressed(LibGamepadButton.A)).toBe(true);
            touch('touchstart', [a]);
            move(thumb, 170, 420);
            expect(axes().x).toBeCloseTo(1);
            expect(pressed(LibGamepadButton.A)).toBe(true);
        });

        it.each(['mouse', 'pen'])('never lets go of what a %s holds', pointerType => {
            const held = finger(zone, 120, 420);
            send('pointerdown', held, pointerType);
            if (pointerType === 'pen') {
                glass.push(held);
                touch('touchstart', [held]);
                lose(held);
            }
            Object.assign(held, { x: 170 });
            send('pointermove', held, pointerType);
            up(down(finger(button('a'), 500, 500)));
            expect(axes().x).toBeCloseTo(1);
        });

        it('lets everything go when the page is hidden, and walks again on return', () => {
            move(down(finger(zone, 120, 420)), 170, 420);
            down(finger(button('y'), 500, 500));
            const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
            document.dispatchEvent(new Event('visibilitychange'));
            hidden.mockRestore();
            fixture.detectChanges();
            expect(axes()).toEqual({ x: 0, y: 0 });
            expect(virtualGamepad()!.buttons.some(held => held.pressed)).toBe(false);
            glass = [];
            move(down(finger(zone, 120, 420)), 120, 370);
            expect(axes().y).toBeCloseTo(-1);
        });

        it('a touchcancel, and a viewport that shrinks under the thumb, both leave a stick that works', () => {
            const first = down(finger(zone, 120, 420));
            move(first, 170, 420);
            send('pointercancel', first);
            lose(first);
            touch('touchcancel', [first]);
            expect(axes()).toEqual({ x: 0, y: 0 });

            const second = down(finger(zone, 120, 420));
            vi.mocked(zone.getBoundingClientRect).mockReturnValue(new DOMRect(0, 200, 200, 120));
            window.dispatchEvent(new Event('resize'));
            move(second, 170, 420);
            expect(axes().x, 'the drag goes on').toBeCloseTo(1);
            up(second);
            move(down(finger(zone, 100, 260)), 50, 260);
            expect(axes().x).toBeCloseTo(-1);
        });
    });

    it('claims the bare canvas inside the zone box and keeps it from the game', () => {
        const down = pointer('pointerdown', canvas, 100, 500);
        expect(down.defaultPrevented).toBe(true);
        expect(base.classList.contains('planted')).toBe(true);
        pointer('pointerup', canvas, 100, 500);

        const gameSaw: string[] = [];
        canvas.addEventListener('touchstart', () => gameSaw.push('start'));
        const touch = { identifier: 7, target: canvas, clientX: 100, clientY: 500 };
        const start = new Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(start, 'changedTouches', { value: [touch] });
        canvas.dispatchEvent(start);
        expect(gameSaw).toEqual([]);
    });

    it("leaves a dialog's own picture its taps: a room walked into covers the stick", () => {
        const overlay = document.createElement('div');
        overlay.className = 'cdk-overlay-container';
        const room = overlay.appendChild(document.createElement('canvas'));
        document.body.append(overlay);
        const down = pointer('pointerdown', room, 100, 500);
        expect(down.defaultPrevented).toBe(false);
        expect(base.classList.contains('planted')).toBe(false);
        overlay.remove();
    });

    it('leaves the canvas outside the zone box, and DOM UI inside it, to their owners', () => {
        pointer('pointerdown', canvas, 600, 500); // right of the zone
        expect(base.classList.contains('planted')).toBe(false);
        const dialogButton = document.createElement('button');
        document.body.append(dialogButton);
        const down = pointer('pointerdown', dialogButton, 100, 500);
        expect(down.defaultPrevented).toBe(false);
        expect(base.classList.contains('planted')).toBe(false);
        dialogButton.remove();

        const gameSaw: string[] = [];
        canvas.addEventListener('touchstart', () => gameSaw.push('start'));
        const start = new Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(start, 'changedTouches', {
            value: [{ identifier: 8, target: canvas, clientX: 600, clientY: 500 }],
        });
        canvas.dispatchEvent(start);
        expect(gameSaw).toEqual(['start']);
    });

    it('leaves the canvas to a scene that claims its own taps, but the resting base still steers', () => {
        let editing = true;
        const release = claimCanvasTouches(() => editing);
        try {
            const down = pointer('pointerdown', canvas, 100, 500);
            expect(down.defaultPrevented).toBe(false);
            expect(base.classList.contains('planted')).toBe(false);
            pointer('pointerdown', base, 60, 540);
            expect(base.classList.contains('planted')).toBe(true);
            pointer('pointerup', base, 60, 540);
            editing = false;
            pointer('pointerdown', canvas, 100, 500);
            expect(base.classList.contains('planted')).toBe(true);
            pointer('pointerup', canvas, 100, 500);
        } finally {
            release();
        }
    });

    describe('held aside (TouchDeckYieldService.holdStick)', () => {
        /** The deck measured on a screen this size: the hold is the landscape deck's. */
        const screen = (width: number, height: number) => {
            vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(width);
            vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(height);
            window.dispatchEvent(new Event('resize'));
            fixture.detectChanges();
        };
        const hold = (held: boolean) => {
            TestBed.inject(TouchDeckYieldService).holdStick('test', held);
            fixture.detectChanges();
        };
        /** What the canvas hears of a finger at a spot in the zone's box. */
        const canvasHears = () => {
            const heard: string[] = [];
            const listen = (event: Event) => heard.push(event.type);
            for (const type of ['pointerdown', 'touchstart']) canvas.addEventListener(type, listen);
            const down = pointer('pointerdown', canvas, 100, 500);
            const start = new Event('touchstart', { bubbles: true, cancelable: true });
            Object.defineProperty(start, 'changedTouches', { value: [{ identifier: 9, target: canvas, clientX: 100, clientY: 500 }] });
            canvas.dispatchEvent(start);
            pointer('pointerup', canvas, 100, 500);
            const end = new Event('touchend', { bubbles: true, cancelable: true });
            Object.defineProperty(end, 'changedTouches', { value: [{ identifier: 9, target: canvas, clientX: 100, clientY: 500 }] });
            canvas.dispatchEvent(end);
            for (const type of ['pointerdown', 'touchstart']) canvas.removeEventListener(type, listen);
            return { heard, prevented: down.defaultPrevented };
        };

        afterEach(() => vi.restoreAllMocks());

        it.each(['stick', 'dpad'] as const)('leaves a tap on the bare canvas to the game while held, and claims it again after: %s', pad => {
            screen(844, 390);
            TestBed.inject(UiSettingsService).setTouchPad(pad);
            // The D-pad's own box, round the tap.
            vi.spyOn(base, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 450, STICK, STICK));
            fixture.detectChanges();
            expect(canvasHears()).toEqual({ heard: [], prevented: true });
            hold(true);
            expect(canvasHears()).toEqual({ heard: ['pointerdown', 'touchstart'], prevented: false });
            expect(base.classList.contains('planted')).toBe(false);
            hold(false);
            expect(canvasHears()).toEqual({ heard: [], prevented: true });
        });

        it('with the sides swapped, goes with the right edge and not with the left', () => {
            screen(844, 390);
            TestBed.inject(UiSettingsService).setTouchSidesSwapped(true);
            hold(true);
            expect(canvasHears()).toEqual({ heard: [], prevented: true });
            hold(false);
            const end = (held: boolean) => {
                TestBed.inject(TouchDeckYieldService).holdEnd('test', held);
                fixture.detectChanges();
            };
            end(true);
            expect(canvasHears()).toEqual({ heard: ['pointerdown', 'touchstart'], prevented: false });
            end(false);
            expect(canvasHears()).toEqual({ heard: [], prevented: true });
        });

        it('lets go of a stick already under a thumb when the sides are swapped', () => {
            screen(844, 390);
            pointer('pointerdown', canvas, 100, 500);
            pointer('pointermove', canvas, 150, 500);
            TestBed.inject(UiSettingsService).setTouchSidesSwapped(true);
            fixture.detectChanges();
            expect(axes()).toEqual({ x: 0, y: 0 });
            expect(base.classList.contains('planted')).toBe(false);
        });

        it('lets go of a stick already under a thumb', () => {
            screen(844, 390);
            pointer('pointerdown', canvas, 100, 500);
            pointer('pointermove', canvas, 150, 500);
            expect(axes().x).toBeCloseTo(1);
            hold(true);
            expect(axes()).toEqual({ x: 0, y: 0 });
            expect(base.classList.contains('planted')).toBe(false);
        });

        it('hides what a box drawn over the deck reaches, and only that, until it goes', () => {
            const at: Record<string, [number, number, number, number]> = {
                '.shoulder-l': [43, 174, 72, 44], '.shoulder-r': [710, 174, 72, 44], '.stick-base': [24, 268, 110, 110],
                '.diamond': [672, 230, 148, 148], '.report': [328, 338, 44, 44], '.start': [380, 338, 84, 44],
            };
            for (const [selector, box] of Object.entries(at)) {
                vi.spyOn(root.querySelector(selector)!, 'getBoundingClientRect').mockReturnValue(new DOMRect(...box));
            }
            screen(844, 390);
            const cover = (bottom: number | null) => {
                TestBed.inject(TouchDeckYieldService).cover('test', bottom === null ? null : { left: 12, top: 12, right: 832, bottom });
                fixture.detectChanges();
                return Object.keys(at).filter(selector => root.querySelector(selector)!.classList.contains('covered'));
            };
            const bar = () => document.documentElement.style.getPropertyValue('--pmd-touch-bar-left');
            const band = bar();
            expect(cover(194)).toEqual(['.shoulder-l', '.shoulder-r']);
            // The stick is still there to walk away with.
            expect(canvasHears().prevented).toBe(true);
            expect(cover(378)).toEqual(Object.keys(at));
            expect(canvasHears()).toEqual({ heard: ['pointerdown', 'touchstart'], prevented: false });
            expect(bar(), 'the HUD under the box keeps its place').toBe(band);
            expect(cover(null)).toEqual([]);
            screen(390, 844);
            // Upright only the open log is drawn over the deck: the thumbs keep theirs.
            expect(cover(378)).toEqual(['.shoulder-l', '.shoulder-r', '.report', '.start']);
        });

        it('changes nothing upright, where the stick is still drawn', () => {
            screen(390, 844);
            hold(true);
            expect(pointer('pointerdown', zone, 120, 420).defaultPrevented).toBe(true);
            expect(base.classList.contains('planted')).toBe(true);
        });
    });

    describe('on a dungeon floor: eight notches (owner, dec7 review 2026-12-06)', () => {
        const knob = () => root.querySelector<HTMLElement>('.stick-knob')!.style.transform;
        const lit = () => [...root.querySelectorAll('.notch')].findIndex(n => n.classList.contains('on'));

        it('draws no notch in town, where the stick stays analog', () => {
            expect(root.querySelectorAll('.notch')).toHaveLength(0);
            pointer('pointerdown', zone, 120, 420);
            // 30° below the horizontal, most of the way out
            pointer('pointermove', zone, 120 + 40 * Math.cos(Math.PI / 6), 420 + 40 * Math.sin(Math.PI / 6));
            expect(axes().y).toBeGreaterThan(0);
            expect(axes().y).toBeLessThan(axes().x);
        });

        it('draws them for a scene that walks in eight directions off a floor (a café shift, owner 2026-12-25), and takes them away after', () => {
            const deck = TestBed.inject(TouchDeckService);
            deck.setEightDirections(true);
            fixture.detectChanges();
            expect(root.querySelectorAll('.notch')).toHaveLength(8);
            deck.setEightDirections(false);
            fixture.detectChanges();
            expect(root.querySelectorAll('.notch')).toHaveLength(0);
        });

        it('draws the eight notches, decorative, and lights the one the stick sits on', () => {
            onFloor.set(true);
            fixture.detectChanges();
            const notches = root.querySelectorAll('.notch');
            expect(notches).toHaveLength(8);
            expect([...notches].every(n => n.getAttribute('aria-hidden') === 'true')).toBe(true);
            expect(lit()).toBe(-1);
            pointer('pointerdown', zone, 120, 420);
            pointer('pointermove', zone, 120 + 40 * Math.cos(Math.PI / 6), 420 + 40 * Math.sin(Math.PI / 6));
            expect(lit()).toBe(3); // down-right
            pointer('pointerup', zone, 120, 420);
            expect(lit()).toBe(-1);
        });

        it('feeds gameplay the notch: a thumb 30° off the horizontal steps diagonally, the knob on the notch', () => {
            onFloor.set(true);
            fixture.detectChanges();
            pointer('pointerdown', zone, 120, 420);
            pointer('pointermove', zone, 120 + 40 * Math.cos(Math.PI / 6), 420 + 40 * Math.sin(Math.PI / 6));
            expect(axes().x).toBeCloseTo(Math.SQRT1_2);
            expect(axes().y).toBeCloseTo(Math.SQRT1_2);
            // The knob rides the 45° line at the finger's distance (40px).
            const [x, y] = /translate\(([-\d.]+)px,([-\d.]+)px\)/.exec(knob())!.slice(1).map(Number);
            expect(x).toBeCloseTo(40 * Math.SQRT1_2);
            expect(y).toBeCloseTo(40 * Math.SQRT1_2);
        });

        it('takes no step short of the engage point, though the thumb is past the dead zone', () => {
            onFloor.set(true);
            fixture.detectChanges();
            pointer('pointerdown', zone, 120, 420);
            pointer('pointermove', zone, 120 + 50 * (STICK_DEAD_ZONE + 0.1), 420);
            expect(axes()).toEqual({ x: 0, y: 0 });
            expect(lit()).toBe(-1);
        });
    });

    it('puts Select (!) left of Start, as on a real controller, in reading and Tab order', () => {
        const row = [...root.querySelectorAll<HTMLButtonElement>('.top-row button')];
        expect(row.map(button => button.textContent?.trim())).toEqual(['L', '!', 'START', 'R']);
        const start = root.querySelector<HTMLButtonElement>('button.start')!;
        start.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 4 }));
        expect(virtualGamepad()!.buttons[LibGamepadButton.START].pressed).toBe(true);
        start.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 4 }));
        expect(virtualGamepad()!.buttons[LibGamepadButton.START].pressed).toBe(false);
    });

    it('on a floor, L is the move wheel and R the quick item wheel: each says so, and R presses RT (#6105)', () => {
        const l = root.querySelector<HTMLButtonElement>('button.shoulder-l')!;
        const r = root.querySelector<HTMLButtonElement>('button.shoulder-r')!;
        // Off a floor the pills are bare letters
        expect(r.querySelector('.pill-caption')).toBeNull();
        onFloor.set(true);
        fixture.detectChanges();
        expect(l.querySelector('.pill-caption')?.textContent?.trim()).toBe('touch_controls.l_caption');
        expect(r.querySelector('.pill-caption')?.textContent?.trim()).toBe('touch_controls.r_caption');
        expect(l.getAttribute('aria-label')).toBe('touch_controls.l');
        expect(r.getAttribute('aria-label')).toBe('touch_controls.r');
        // One wheel each, in words, and the caption inside the name (WCAG 2.5.3)
        expect(enInstant('touch_controls.l')).toBe('L button: Moves, opens the move wheel');
        expect(enInstant('touch_controls.r')).toBe('R button: Items, opens the quick item wheel');
        expect(enInstant('touch_controls.l')).toContain(enInstant('touch_controls.l_caption'));
        expect(enInstant('touch_controls.r')).toContain(enInstant('touch_controls.r_caption'));
        // R is the pad's RT, which holds the item wheel; L its LT, the move wheel
        pointer('pointerdown', r, 360, 200, 5);
        expect(virtualButtons.get(LibGamepadButton.RT)).toBe(true);
        expect(virtualGamepad()!.buttons[LibGamepadButton.RT].pressed).toBe(true);
        pointer('pointerup', r, 360, 200, 5);
        expect(virtualButtons.get(LibGamepadButton.RT)).toBe(false);
        pointer('pointerdown', l, 40, 200, 6);
        expect(virtualButtons.get(LibGamepadButton.LT)).toBe(true);
        pointer('pointerup', l, 40, 200, 6);
    });

    it('draws a held button pressed, and lets go of the look on release', () => {
        const a = root.querySelector<HTMLButtonElement>('button.face-a')!;
        const l = root.querySelector<HTMLButtonElement>('button.shoulder-l')!;
        pointer('pointerdown', a, 500, 500, 2);
        pointer('pointerdown', l, 40, 200, 3);
        expect(a.classList.contains('pressed')).toBe(true);
        expect(l.classList.contains('pressed')).toBe(true);
        expect(a.classList.contains('face-a'), 'the [class] binding keeps its own classes').toBe(true);
        pointer('pointerup', a, 500, 500, 2);
        expect(a.classList.contains('pressed')).toBe(false);
        expect(l.classList.contains('pressed')).toBe(true);
        pointer('pointercancel', l, 40, 200, 3);
        expect(l.classList.contains('pressed')).toBe(false);
    });

    /*
     * Player reports 2026-12-05 (#5850): the stick held the virtual d-pad
     * down, so ngx-ui's hold repeat (250ms, then every 250ms, a real pad's
     * pace) ran lists past the row the thumb wanted. A push is one step; a
     * push HELD steps again on the touch pace in BALANCE.
     */
    it('steps a menu once per push, and repeats only a held push, on the touch pace', () => {
        vi.useFakeTimers();
        try {
            const { delayMs, intervalMs } = BALANCE.touchMenuRepeat;
            const down = LibGamepadButton.DPAD_DOWN;
            pointer('pointerdown', zone, 120, 420);
            pointer('pointermove', zone, 120, 470); // full push down
            expect(presses).toEqual([down]);
            vi.advanceTimersByTime(delayMs - 1);
            expect(presses).toEqual([down]);
            vi.advanceTimersByTime(1);
            expect(presses).toEqual([down, down]);
            vi.advanceTimersByTime(intervalMs * 2);
            expect(presses).toEqual([down, down, down, down]);
            expect(virtualButtons.get(down)).toBe(false);

            // Turning is a fresh push: one step at once, the delay again.
            pointer('pointermove', zone, 170, 420);
            expect(presses.at(-1)).toBe(LibGamepadButton.DPAD_RIGHT);
            const count = presses.length;
            vi.advanceTimersByTime(delayMs - 1);
            expect(presses).toHaveLength(count);

            // Easing back ends it; a flick back and out is one more step.
            pointer('pointermove', zone, 125, 420);
            vi.advanceTimersByTime(delayMs * 4);
            expect(presses).toHaveLength(count);
            pointer('pointermove', zone, 170, 420);
            pointer('pointerup', zone, 170, 420);
            vi.advanceTimersByTime(delayMs * 4);
            expect(presses).toHaveLength(count + 1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops a held menu repeat when the controls go away', () => {
        vi.useFakeTimers();
        try {
            pointer('pointerdown', zone, 120, 420);
            pointer('pointermove', zone, 120, 470);
            fixture.destroy();
            vi.advanceTimersByTime(BALANCE.touchMenuRepeat.delayMs * 4);
            expect(presses).toEqual([LibGamepadButton.DPAD_DOWN]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('rescales past the dead zone so the output still spans 0..1', () => {
        expect(applyStickDeadZone(0.1, 0)).toEqual([0, 0]);
        expect(applyStickDeadZone(1, 0)[0]).toBeCloseTo(1);
        const [x, y] = applyStickDeadZone(0, -(STICK_DEAD_ZONE + (1 - STICK_DEAD_ZONE) / 2));
        expect(x).toBeCloseTo(0);
        expect(y).toBeCloseTo(-0.5);
    });
});

/*
 * The landscape deck over live game (hub audit 2026-11-06: L, START, the
 * stick and the diamond drawn at opacity 0.22 and nearly invisible, while !
 * was solid). One look for every control, read from the component's own
 * styles: jsdom applies no media queries, so the CSS is the subject.
 */
describe('TouchControlsComponent landscape look', () => {
    // Specs are bundled for the browser but execute in Node (vitest/jsdom),
    // so reach `process` via globalThis (the note ui-scale.config.spec.ts carries).
    const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const source = readFileSync(
        join(appRoot, 'src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts'),
        'utf8',
    );
    const css = source.slice(source.indexOf('styles: [')).replace(/\/\*[\s\S]*?\*\//g, '');
    const landscape = css.slice(css.indexOf('@media (orientation: landscape)'));
    const rule = (selector: string) => {
        const start = landscape.indexOf(`${selector} {`);
        expect(start, `${selector} in landscape`).toBeGreaterThan(-1);
        return landscape.slice(start, landscape.indexOf('}', start));
    };

    type Rgba = [number, number, number, number];
    const rgba = (value: string): Rgba => {
        const parts = /rgba?\(([^)]+)\)/.exec(value)![1].split(',').map(Number);
        return [parts[0], parts[1], parts[2], parts[3] ?? 1];
    };
    const over = ([r, g, b, a]: Rgba, bg: number[]) => [r, g, b].map((c, i) => c * a + bg[i] * (1 - a));
    const luminance = (rgb: number[]) => {
        const [r, g, b] = rgb.map(c => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: number[], b: number[]) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    };
    /** Scenes to hold the outline against: every grey, and a coarse sweep of colour. */
    const scenes: number[][] = [];
    for (let v = 0; v <= 255; v += 5) scenes.push([v, v, v]);
    for (let r = 0; r <= 255; r += 51) for (let g = 0; g <= 255; g += 51) for (let b = 0; b <= 255; b += 51) scenes.push([r, g, b]);

    it('thins no control with element opacity, ! included', () => {
        expect(landscape).not.toMatch(/(?<![-\w])opacity:/);
    });

    it('gives every control the same see-through fill, solid while held', () => {
        const rest = rule('button,\n                .stick-base');
        const fill = rgba(/background:\s*(rgba\([^)]+\))/.exec(rest)![1]);
        expect(fill[3]).toBeGreaterThan(0);
        expect(fill[3]).toBeLessThan(1);
        const held = rule('button:active,\n                button.pressed,\n                .stick-base.planted');
        expect(rgba(/background:\s*(rgba?\([^)]+\))/.exec(held)![1])[3]).toBe(1);
    });

    it('keeps one half of each paired outline at 3:1 or better against any scene (1.4.11)', () => {
        const rest = rule('button,\n                .stick-base');
        const halo = rgba(/box-shadow:\s*0 0 0 \d+px (rgba\([^)]+\))/.exec(rest)![1]);
        const rings: [string, Rgba][] = [['white', rgba(/border-color:\s*(rgba\([^)]+\))/.exec(rest)![1])]];
        for (const key of ['a', 'b', 'x', 'y']) {
            rings.push([key, rgba(/border-color:\s*(rgba?\([^)]+\))/.exec(rule(`.face-${key}`))![1])]);
        }
        for (const [name, ring] of rings) {
            for (const scene of scenes) {
                const best = Math.max(contrast(over(ring, scene), scene), contrast(over(halo, scene), scene));
                expect(best, `${name} ring over rgb(${scene.join(',')})`).toBeGreaterThanOrEqual(3);
            }
        }
    });
});

/**
 * The band the deck leaves the story box (touch-deck-band.ts). jsdom lays
 * nothing out, so the controls' rects are stubbed with the 390x844 deck
 * measured in Chromium; the arithmetic is touch-deck-band.spec.ts's, and
 * this is the component measuring, publishing on :root and cleaning up.
 */
describe('TouchControlsComponent story band', () => {
    const RECTS: Record<string, [number, number, number, number]> = {
        '.shoulder-l': [16, 200, 72, 44],
        '.report': [121, 200, 44, 44],
        '.start': [197, 200, 72, 44],
        '.shoulder-r': [302, 200, 72, 44],
        '.stick-base': [16, 679, 133, 133],
        '.diamond': [194, 632, 180, 180],
    };

    function create(): ComponentFixture<TouchControlsComponent> {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false) } },
                { provide: LibGamepadService, useValue: { setVirtualButton: () => undefined, setVirtualStick: () => undefined } },
            ],
        });
        return TestBed.createComponent(TouchControlsComponent);
    }

    afterEach(() => vi.restoreAllMocks());

    it('publishes the band between the shoulder row and the thumbs on :root, and clears it on destroy', async () => {
        const html = document.documentElement;
        vi.spyOn(html, 'clientWidth', 'get').mockReturnValue(390);
        vi.spyOn(html, 'clientHeight', 'get').mockReturnValue(844);
        const fixture = create();
        const host = fixture.nativeElement as HTMLElement;
        for (const [selector, [x, y, width, height]] of Object.entries(RECTS)) {
            vi.spyOn(host.querySelector(selector)!, 'getBoundingClientRect').mockReturnValue(new DOMRect(x, y, width, height));
        }
        fixture.detectChanges();
        await fixture.whenStable();
        window.dispatchEvent(new Event('resize'));
        TestBed.tick();
        expect(html.style.getPropertyValue('--pmd-story-inset-top')).toBe('252px');
        expect(html.style.getPropertyValue('--pmd-story-inset-bottom')).toBe(`${844 - 632}px`);
        expect(html.style.getPropertyValue('--pmd-story-inset-left')).toBe('0px');
        fixture.destroy();
        expect(html.style.getPropertyValue('--pmd-story-inset-top')).toBe('');
        expect(html.style.getPropertyValue('--pmd-story-inset-bottom')).toBe('');
    });

    it('measures a deck that moved and kept its size: the picture over it changed (2026-12-27)', async () => {
        const html = document.documentElement;
        let height = 664;
        /** How far the window grew, once the layout has followed it. */
        let moved = 0;
        vi.spyOn(html, 'clientWidth', 'get').mockReturnValue(390);
        vi.spyOn(html, 'clientHeight', 'get').mockImplementation(() => height);
        const watched = new Map<Element, () => void>();
        vi.stubGlobal('ResizeObserver', class {
            constructor(private readonly callback: () => void) {}
            observe(element: Element) { watched.set(element, this.callback); }
            unobserve(element: Element) { watched.delete(element); }
            disconnect() { return undefined; }
        });
        const fixture = create();
        const host = fixture.nativeElement as HTMLElement;
        const picture = document.createElement('div');
        picture.id = 'game-container';
        host.parentElement!.prepend(picture);
        // 390x664 with the log hidden: the row under the picture, the buttons at the foot.
        const at: Record<string, [number, number, number, number]> = {
            '.shoulder-l': [16, 387, 72, 44], '.report': [121, 387, 44, 44], '.start': [197, 387, 72, 44],
            '.shoulder-r': [302, 387, 72, 44], '.stick-base': [16, 499, 133, 133], '.diamond': [194, 453, 180, 180],
        };
        for (const [selector, [x, y, width, tall]] of Object.entries(at)) {
            vi.spyOn(host.querySelector(selector)!, 'getBoundingClientRect').mockImplementation(() => new DOMRect(x, y + moved, width, tall));
        }
        fixture.detectChanges();
        await fixture.whenStable();
        const dock = TestBed.inject(HudDockService);
        const room = () => html.style.getPropertyValue('--pmd-touch-dock-room');
        const thumbs = () => html.style.getPropertyValue('--pmd-touch-thumb-room');

        // The window is 760 now, and says so before the deck has moved down with it.
        height = 760;
        window.dispatchEvent(new Event('resize'));
        moved = 96;
        dock.bounds.set({ left: 8, top: 311, right: 382, bottom: 475 });
        TestBed.tick();
        expect(room(), 'the 68px panel: 96 short').toBe('68px');

        // The deck kept its size, so only the picture over it says anything.
        expect(watched.has(picture)).toBe(true);
        watched.get(picture)!();
        TestBed.tick();
        expect(room()).toBe('164px');
        expect(thumbs()).toBe(`${760 - (453 + 96) + 8}px`);
        fixture.destroy();
        expect([room(), thumbs()]).toEqual(['', '']);
        picture.remove();
        vi.unstubAllGlobals();
    });

    it('gives the left side back while the stick and L are held aside, and takes it again after', async () => {
        const html = document.documentElement;
        vi.spyOn(html, 'clientWidth', 'get').mockReturnValue(844);
        vi.spyOn(html, 'clientHeight', 'get').mockReturnValue(390);
        const fixture = create();
        const host = fixture.nativeElement as HTMLElement;
        const sideways: Record<string, [number, number, number, number]> = {
            '.shoulder-l': [43, 174, 72, 44],
            '.stick-base': [24, 268, 110, 110],
            '.diamond': [672, 230, 148, 148],
        };
        for (const [selector, [x, y, width, height]] of Object.entries(sideways)) {
            vi.spyOn(host.querySelector(selector)!, 'getBoundingClientRect').mockReturnValue(new DOMRect(x, y, width, height));
        }
        fixture.detectChanges();
        await fixture.whenStable();
        window.dispatchEvent(new Event('resize'));
        TestBed.tick();
        const sides = () => ['left', 'right'].map(side => html.style.getPropertyValue(`--pmd-touch-bar-${side}`));
        expect(sides()).toEqual(['142px', '180px']);
        const deck = TestBed.inject(TouchDeckYieldService);
        deck.holdStick('test', true);
        TestBed.tick();
        expect(sides()).toEqual(['0px', '180px']);
        deck.holdStick('test', false);
        TestBed.tick();
        expect(sides()).toEqual(['142px', '180px']);
        fixture.destroy();
    });

    it('measures itself again when the sides are swapped, and a left edge held aside gives back the face buttons\' side', async () => {
        const html = document.documentElement;
        vi.spyOn(html, 'clientWidth', 'get').mockReturnValue(844);
        vi.spyOn(html, 'clientHeight', 'get').mockReturnValue(390);
        const fixture = create();
        const host = fixture.nativeElement as HTMLElement;
        const settings = TestBed.inject(UiSettingsService);
        const place = (selector: string, width: number, usual: number, swapped: number) =>
            vi.spyOn(host.querySelector(selector)!, 'getBoundingClientRect')
                .mockImplementation(() => new DOMRect(settings.touchSidesSwapped() ? swapped : usual, 378 - width, width, width));
        place('.stick-base', 110, 24, 710);
        place('.diamond', 148, 672, 24);
        fixture.detectChanges();
        await fixture.whenStable();
        window.dispatchEvent(new Event('resize'));
        TestBed.tick();
        const sides = () => ['left', 'right'].map(side => html.style.getPropertyValue(`--pmd-touch-bar-${side}`));
        expect(sides()).toEqual(['142px', '180px']);
        settings.setTouchSidesSwapped(true);
        TestBed.tick();
        expect(host.querySelector('.deck')!.classList.contains('swapped')).toBe(true);
        expect(sides()).toEqual(['180px', '142px']);
        TestBed.inject(TouchDeckYieldService).holdStick('test', true);
        TestBed.tick();
        expect(sides()).toEqual(['0px', '142px']);
        settings.setTouchSidesSwapped(false);
        fixture.destroy();
    });

    it('measures itself again when the layout on trial moves START and ! (sideways-trial.service.ts)', async () => {
        const html = document.documentElement;
        vi.spyOn(html, 'clientWidth', 'get').mockReturnValue(794);
        vi.spyOn(html, 'clientHeight', 'get').mockReturnValue(305);
        const fixture = create();
        const host = fixture.nativeElement as HTMLElement;
        vi.spyOn(host.querySelector('.stick-base')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 183, 110, 110));
        let top = 253;
        for (const [selector, x, width] of [['.report', 323, 44], ['.start', 427, 84]] as const) {
            vi.spyOn(host.querySelector(selector)!, 'getBoundingClientRect').mockImplementation(() => new DOMRect(x, top, width, 44));
        }
        fixture.detectChanges();
        await fixture.whenStable();
        window.dispatchEvent(new Event('resize'));
        TestBed.tick();
        const foot = () => html.style.getPropertyValue('--pmd-touch-bar-bottom');
        expect(foot()).toBe('60px');
        top = 4;
        TestBed.inject(SidewaysTrialService).buttonsAt.set(72);
        TestBed.tick();
        expect(foot()).toBe('0px');
        fixture.destroy();
    });
});

/**
 * Friend requests waiting (owner 2026-12-02): START opens the town menu,
 * whose Friends row they are on, so START carries the count while the menu
 * is shut, as the menu publishes it (`HubMenuService.friendRequests`, 0 off
 * the town). The badge is decorative; START's name says the count in words.
 */
describe('TouchControlsComponent START badge', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('shows the waiting count on START and names it, and nothing at 0', () => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false) } },
                { provide: LibGamepadService, useValue: { setVirtualButton: () => undefined, setVirtualStick: () => undefined } },
            ],
        });
        const hubMenu = TestBed.inject(HubMenuService);
        const fixture = TestBed.createComponent(TouchControlsComponent);
        fixture.detectChanges();
        const start = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.pill.start')!;
        expect(start.querySelector('.lib-game-count')).toBeNull();
        expect(start.getAttribute('aria-label')).toBe('Start button: toggle menu');

        hubMenu.setFriendRequests(2);
        fixture.detectChanges();
        expect(start.querySelector('.lib-game-count')?.textContent?.trim()).toBe('2');
        expect(start.querySelector('lib-game-count')?.getAttribute('aria-hidden')).toBe('true');
        expect(start.getAttribute('aria-label')).toBe('Start button: toggle menu. 2 friend requests waiting');

        hubMenu.setFriendRequests(1);
        fixture.detectChanges();
        expect(start.getAttribute('aria-label')).toBe('Start button: toggle menu. 1 friend request waiting');

        hubMenu.setFriendRequests(0);
        fixture.detectChanges();
        expect(start.querySelector('.lib-game-count')).toBeNull();
        fixture.destroy();
    });
});

/**
 * Y on a floor is face in place, a HOLD (player report 2026-12-05, #5850:
 * "Y in a dungeon only looks around"). The button says so while walking a
 * floor, and nowhere Y means something else.
 */
describe('TouchControlsComponent Y on a floor', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('captions Y as hold to turn only while the leader walks a floor', () => {
        const dialogsOpen = signal(false);
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: dialogsOpen } },
                { provide: LibGamepadService, useValue: { setVirtualButton: () => undefined, setVirtualStick: () => undefined } },
            ],
        });
        const store = TestBed.inject(DungeonTurnStore);
        const fixture = TestBed.createComponent(TouchControlsComponent);
        fixture.detectChanges();
        const y = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.face-y')!;
        const caption = () => y.querySelector('.face-caption');
        expect(caption()).toBeNull();
        expect(y.classList.contains('captioned')).toBe(false);

        store.resumeDungeon();
        fixture.detectChanges();
        expect(caption()?.textContent?.trim()).toBe('Hold: turn');
        expect(caption()?.getAttribute('aria-hidden')).toBe('true');
        expect(y.classList.contains('captioned')).toBe(true);
        expect(y.classList.contains('face-y'), 'the [class] binding keeps its own classes').toBe(true);
        expect(y.getAttribute('aria-label')).toBe('Y button: hold to aim without moving');

        store.setGroundMenuOpen(true); // Y sorts the bag in there
        fixture.detectChanges();
        expect(caption()).toBeNull();
        store.setGroundMenuOpen(false);
        dialogsOpen.set(true);
        fixture.detectChanges();
        expect(caption()).toBeNull();
        dialogsOpen.set(false);
        fixture.detectChanges();
        expect(caption()).not.toBeNull();

        store.endDungeon();
        fixture.detectChanges();
        expect(caption()).toBeNull();
        fixture.destroy();
    });

    it('captions Y in town too, while the map turns its walker on Y and the menu, a scene and a dialog are down', () => {
        const dialogsOpen = signal(false);
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: dialogsOpen } },
                { provide: LibGamepadService, useValue: { setVirtualButton: () => undefined, setVirtualStick: () => undefined } },
            ],
        });
        const hold = TestBed.inject(TownFaceHoldService);
        const hubMenu = TestBed.inject(HubMenuService);
        const fixture = TestBed.createComponent(TouchControlsComponent);
        fixture.detectChanges();
        const caption = () => (fixture.nativeElement as HTMLElement).querySelector('button.face-y .face-caption');
        expect(caption()).toBeNull();

        // The square turns on Y; the camp (whose Y is the editor) says it does not.
        const square = {};
        const camp = {};
        hold.set(square, true);
        fixture.detectChanges();
        expect(caption()?.textContent?.trim()).toBe('Hold: turn');

        hubMenu.setOpen(true);
        fixture.detectChanges();
        expect(caption()).toBeNull();
        hubMenu.setOpen(false);
        hubMenu.setCutscene(square, true);
        fixture.detectChanges();
        expect(caption()).toBeNull();
        hubMenu.setCutscene(square, false);
        dialogsOpen.set(true);
        fixture.detectChanges();
        expect(caption()).toBeNull();
        dialogsOpen.set(false);
        fixture.detectChanges();
        expect(caption()).not.toBeNull();

        // A map with no Y hold does not clear another map's: the outgoing square's shutdown does.
        hold.set(camp, false);
        fixture.detectChanges();
        expect(caption()).not.toBeNull();
        hold.set(square, false);
        fixture.detectChanges();
        expect(caption()).toBeNull();
        fixture.destroy();
    });
});

/**
 * The face diamond's two layouts (#6009): the full Nintendo layout by
 * default (X top, Y left, A right, B bottom) and the Xbox one when
 * Settings says so (Y top, X left, B right, A bottom). Only the places
 * move: each button keeps its letter, pad index and name, and the DOM
 * (Tab) order follows the places. jsdom lays out no grid, so the areas are
 * read from the stylesheet and the class from the DOM.
 */
describe('TouchControlsComponent face layout', () => {
    const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const source = readFileSync(
        join(appRoot, 'src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts'),
        'utf8',
    );
    const css = source.slice(source.indexOf('styles: [')).replace(/\/\*[\s\S]*?\*\//g, '');
    /** The grid areas of the first rule with exactly this selector, one string per row. */
    const areas = (selector: string): string[] => {
        const start = css.indexOf(`${selector} {`);
        expect(start, selector).toBeGreaterThan(-1);
        const body = css.slice(start, css.indexOf('}', start));
        const value = /grid-template-areas:([^;]+);/.exec(body);
        expect(value, `${selector} grid-template-areas`).not.toBeNull();
        return [...value![1].matchAll(/'([^']*)'/g)].map(match => match[1]);
    };

    let fixture: ComponentFixture<TouchControlsComponent>;
    let root: HTMLElement;
    let settings: UiSettingsService;
    let presses: number[];

    beforeEach(() => {
        presses = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false) } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        setVirtualButton: (b: number, p: boolean) => {
                            if (p) presses.push(b);
                        },
                        setVirtualStick: () => undefined,
                    },
                },
            ],
        });
        settings = TestBed.inject(UiSettingsService);
        fixture = TestBed.createComponent(TouchControlsComponent);
        fixture.detectChanges();
        root = fixture.nativeElement as HTMLElement;
    });

    afterEach(() => {
        fixture.destroy();
        TestBed.resetTestingModule();
    });

    const diamond = () => root.querySelector<HTMLElement>('.diamond')!;
    const faces = () => [...diamond().querySelectorAll<HTMLButtonElement>('button.face')];
    const letters = () => faces().map(button => button.firstChild?.textContent?.trim());
    const tap = (button: HTMLButtonElement, pointerId: number) => {
        button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId }));
        button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId }));
    };

    it('places the full Nintendo layout by default, and the Xbox one under .xbox', () => {
        expect(areas('.diamond')).toEqual(['. x .', 'y . a', '. b .']);
        expect(areas('.diamond.xbox')).toEqual(['. y .', 'x . b', '. a .']);
    });

    it('puts .xbox on the diamond only while the setting says Xbox', () => {
        expect(settings.touchFaceLayout()).toBe('nintendo');
        expect(diamond().classList.contains('xbox')).toBe(false);
        settings.setTouchFaceLayout('xbox');
        fixture.detectChanges();
        expect(diamond().classList.contains('xbox')).toBe(true);
        settings.setTouchFaceLayout('nintendo');
        fixture.detectChanges();
        expect(diamond().classList.contains('xbox')).toBe(false);
    });

    it('orders the buttons as they read (top, left, right, bottom) in either layout', () => {
        expect(letters()).toEqual(['X', 'Y', 'A', 'B']);
        settings.setTouchFaceLayout('xbox');
        fixture.detectChanges();
        expect(letters()).toEqual(['Y', 'X', 'B', 'A']);
    });

    it('keeps each button its own letter, area, name, color and pad index in either layout', () => {
        const expected = {
            a: { index: LibGamepadButton.A, aria: 'touch_controls.a' },
            b: { index: LibGamepadButton.B, aria: 'touch_controls.b' },
            x: { index: LibGamepadButton.X, aria: 'touch_controls.x' },
            y: { index: LibGamepadButton.Y, aria: 'touch_controls.y' },
        } as const;
        for (const layout of ['nintendo', 'xbox'] as const) {
            settings.setTouchFaceLayout(layout);
            fixture.detectChanges();
            let pointerId = 10;
            for (const key of ['a', 'b', 'x', 'y'] as const) {
                const button = diamond().querySelector<HTMLButtonElement>(`button.face-${key}`)!;
                expect(button.firstChild?.textContent?.trim(), `${layout} ${key}`).toBe(key.toUpperCase());
                expect(button.style.gridArea.split(' ')[0], `${layout} ${key}`).toBe(key);
                expect(button.getAttribute('aria-label'), `${layout} ${key}`).toBe(enInstant(expected[key].aria));
                presses = [];
                tap(button, pointerId++);
                expect(presses, `${layout} ${key}`).toEqual([expected[key].index]);
            }
        }
    });
});

/**
 * Settings, Touch controls: D-pad (player request #7600). A fixed cross in
 * the stick's box: a plain tap is a step, a hold is a real pad's held d-pad
 * button (ngx-ui's repeat, 250 / 250), and gameplay reads the left stick at
 * full tilt, so walking, turning and running keep the stick's rules.
 */
describe('TouchControlsComponent D-pad', () => {
    /** The drawn pad on a phone on its side: 110px, its center at (79, 317). */
    const PAD = { left: 24, top: 262, size: 110 };
    const CENTER = { x: 79, y: 317 };
    const { DPAD_UP, DPAD_RIGHT, DPAD_DOWN, DPAD_LEFT } = LibGamepadButton;

    let fixture: ComponentFixture<TouchControlsComponent>;
    let root: HTMLElement;
    let base: HTMLElement;
    let canvas: HTMLCanvasElement;
    let settings: UiSettingsService;
    /** What the UI world heard, in order: +button, -button. */
    let events: string[];
    let uiStick: [number, number];
    let menuSteps: number;
    /** Frames the game has asked for; `frame()` draws one. */
    let frames: Map<number, FrameRequestCallback>;
    const frame = () => {
        const due = [...frames.values()];
        frames.clear();
        for (const callback of due) callback(0);
    };

    function create(gamepad?: object): void {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false) } },
                ...(gamepad ? [{ provide: LibGamepadService, useValue: gamepad }] : []),
            ],
        });
        settings = TestBed.inject(UiSettingsService);
        settings.setTouchPad('dpad');
        fixture = TestBed.createComponent(TouchControlsComponent);
        fixture.detectChanges();
        root = fixture.nativeElement as HTMLElement;
        base = root.querySelector<HTMLElement>('.stick-base')!;
        vi.spyOn(base, 'getBoundingClientRect').mockReturnValue(new DOMRect(PAD.left, PAD.top, PAD.size, PAD.size));
        canvas = document.createElement('canvas');
        document.body.append(root, canvas);
    }

    beforeEach(() => {
        events = [];
        uiStick = [0, 0];
        menuSteps = 0;
        frames = new Map();
        let id = 0;
        vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => (frames.set(++id, callback), id));
        vi.stubGlobal('cancelAnimationFrame', (handle: number) => frames.delete(handle));
    });

    afterEach(() => {
        fixture.destroy();
        canvas.remove();
        root.remove();
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    const stub = () => ({
        setVirtualButton: (b: number, p: boolean) => events.push(`${p ? '+' : '-'}${b}`),
        setVirtualStick: (x: number, y: number) => (uiStick = [x, y]),
    });
    const axes = () => virtualGamepad()!.axes.slice(0, 2);
    /** A pointer `dx`, `dy` px from the pad's center. */
    const pointer = (type: string, dx: number, dy: number, target: EventTarget = base, pointerId = 1) => {
        const event = new PointerEvent(type, {
            bubbles: true, cancelable: true, clientX: CENTER.x + dx, clientY: CENTER.y + dy, pointerId,
        });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
    };
    const litArms = () => [...root.querySelectorAll('.arm')].map((arm, i) => (arm.classList.contains('on') ? i : -1)).filter(i => i >= 0);

    it('draws the cross in the stick box, and swaps with the stick at once', () => {
        create(stub());
        expect(base.classList.contains('dpad')).toBe(true);
        expect(root.querySelectorAll('.arm')).toHaveLength(4);
        expect(root.querySelector('.stick-knob')).toBeNull();
        expect(base.getAttribute('aria-label')).toBe('Move');
        settings.setTouchPad('stick');
        fixture.detectChanges();
        expect(root.querySelector('.cross')).toBeNull();
        expect(root.querySelector('.stick-knob')).not.toBeNull();
        expect(root.querySelector('.stick-base')).toBe(base);
    });

    it('steps on a plain tap, with no swipe, and does not move to the finger', () => {
        create(stub());
        const down = pointer('pointerdown', 0, 40);
        expect(down.defaultPrevented).toBe(true);
        expect(events).toEqual([`+${DPAD_DOWN}`]);
        expect(axes()).toEqual([0, 1]);
        expect(uiStick).toEqual([0, 1]);
        expect(base.classList.contains('planted')).toBe(false);
        expect(base.style.left).toBe('');
        expect(litArms()).toEqual([2]);
        frame();
        frame();
        pointer('pointerup', 0, 40);
        expect(events).toEqual([`+${DPAD_DOWN}`, `-${DPAD_DOWN}`]);
        expect(axes()).toEqual([0, 0]);
        expect(uiStick).toEqual([0, 0]);
        expect(litArms()).toEqual([]);
    });

    it('keeps a tap shorter than a frame on the pad until gameplay has polled it, and no longer', () => {
        create(stub());
        pointer('pointerdown', 40, 0);
        pointer('pointerup', 40, 0);
        expect(events).toEqual([`+${DPAD_RIGHT}`, `-${DPAD_RIGHT}`]);
        expect(axes()).toEqual([1, 0]);
        frame();
        expect(axes()).toEqual([1, 0]);
        frame();
        expect(axes()).toEqual([0, 0]);
        // Two quick taps: the second press owns the pad, not the first's release.
        pointer('pointerdown', 40, 0);
        pointer('pointerup', 40, 0);
        pointer('pointerdown', -40, 0);
        frame();
        frame();
        expect(axes()).toEqual([-1, 0]);
        pointer('pointerup', -40, 0);
        expect(axes()).toEqual([0, 0]);
    });

    it('repeats a held arm in a menu like a real pad: 250ms, then every 250ms', () => {
        vi.useFakeTimers();
        try {
            create();
            const pad = TestBed.inject(LibGamepadService);
            pad.registerAction('menuDown', { gamepad: { buttons: [DPAD_DOWN] } });
            pad.onAction('menuDown').subscribe(() => menuSteps++);
            vi.advanceTimersByTime(1000); // past any confirm grace
            pointer('pointerdown', 0, 40);
            expect(menuSteps).toBe(1);
            vi.advanceTimersByTime(249);
            expect(menuSteps).toBe(1);
            vi.advanceTimersByTime(1);
            expect(menuSteps).toBe(2);
            vi.advanceTimersByTime(500);
            expect(menuSteps).toBe(4);
            pointer('pointerup', 0, 40);
            vi.advanceTimersByTime(2000);
            expect(menuSteps).toBe(4);
        } finally {
            vi.useRealTimers();
        }
    });

    it('slides from one arm to the next without lifting, off the pad included', () => {
        create(stub());
        pointer('pointerdown', 0, -40);
        pointer('pointermove', 40, 0);
        expect(events).toEqual([`+${DPAD_UP}`, `-${DPAD_UP}`, `+${DPAD_RIGHT}`]);
        expect(axes()).toEqual([1, 0]);
        pointer('pointermove', 300, 20, document.body);
        expect(axes()).toEqual([1, 0]);
        expect(events).toHaveLength(3);
        pointer('pointermove', -40, 0);
        expect(events.slice(3)).toEqual([`-${DPAD_RIGHT}`, `+${DPAD_LEFT}`]);
    });

    it('walks diagonally from a corner, lighting both arms, while a menu gets one arm', () => {
        create(stub());
        pointer('pointerdown', 45, 40);
        expect(axes()[0]).toBeCloseTo(Math.SQRT1_2);
        expect(axes()[1]).toBeCloseTo(Math.SQRT1_2);
        expect(litArms()).toEqual([1, 2]);
        expect(events).toEqual([`+${DPAD_RIGHT}`]);
        pointer('pointerup', 45, 40);
        // Sliding from an arm into the corner beside it is no extra step.
        events = [];
        pointer('pointerdown', 0, 40);
        pointer('pointermove', 45, 40);
        expect(events).toEqual([`+${DPAD_DOWN}`]);
    });

    // [notch, dx sign, dy sign, the two arms lit, the two menu buttons]
    const CORNERS = [
        ['up-right', 1, -1, [0, 1], [DPAD_UP, DPAD_RIGHT]],
        ['down-right', 1, 1, [1, 2], [DPAD_RIGHT, DPAD_DOWN]],
        ['down-left', -1, 1, [2, 3], [DPAD_DOWN, DPAD_LEFT]],
        ['up-left', -1, -1, [0, 3], [DPAD_UP, DPAD_LEFT]],
    ] as const;

    // 18px off each way is right between two arrows, inside the middle third; 60 is past the drawn cross.
    it.each(CORNERS)('goes %s from a tap between the two arrows, lights both, and steps a menu once', (_, sx, sy, arms, buttons) => {
        create(stub());
        for (const reach of [18, 40, 60]) {
            events = [];
            expect(pointer('pointerdown', sx * reach, sy * reach, reach > 55 ? canvas : base).defaultPrevented).toBe(true);
            expect(axes().map(Math.sign), `${reach}px`).toEqual([sx, sy]);
            expect(axes().every(axis => Math.abs(axis) > 0.3)).toBe(true); // `padDirection`'s threshold, each axis
            expect(litArms(), `${reach}px`).toEqual(arms);
            frame();
            frame();
            pointer('pointerup', sx * reach, sy * reach);
            expect(axes()).toEqual([0, 0]);
            expect(litArms()).toEqual([]);
            expect(events).toHaveLength(2);
            expect(buttons.map(button => `+${button}`)).toContain(events[0]);
            expect(events[1]).toBe(events[0].replace('+', '-'));
        }
    });

    it.each(CORNERS)('goes %s from a finger on each arm, and back to one arm when either lets go', (_, sx, sy, arms) => {
        create(stub());
        for (const [first, second] of [[[sx * 40, 0], [0, sy * 40]], [[0, sy * 40], [sx * 40, 0]]]) {
            for (const lifted of [1, 2]) {
                events = [];
                pointer('pointerdown', first[0], first[1], base, 1);
                const before = [...events];
                expect(pointer('pointerdown', second[0], second[1], base, 2).defaultPrevented).toBe(true);
                expect(axes().map(Math.sign)).toEqual([sx, sy]);
                expect(litArms()).toEqual(arms);
                expect(events).toEqual(before); // a menu took its step from the first finger
                frame();
                frame();
                const [gone, left] = lifted === 1 ? [first, second] : [second, first];
                pointer('pointerup', gone[0], gone[1], base, lifted);
                expect(axes()).toEqual(left.map(Math.sign));
                expect(litArms()).toHaveLength(1);
                // The finger left does not resend its place as a menu step.
                pointer('pointermove', left[0], left[1], base, 3 - lifted);
                expect(events.filter(event => event.startsWith('+'))).toEqual(before);
                pointer('pointerup', left[0], left[1], base, 3 - lifted);
                expect(axes()).toEqual([0, 0]);
                expect(events).toEqual([before[0], before[0].replace('+', '-')]);
            }
        }
    });

    it('steps a menu again when the finger left turns, or a new one lands', () => {
        create(stub());
        const chordThenRight = () => {
            events = [];
            pointer('pointerdown', 0, -40, base, 1);
            pointer('pointerdown', 40, 0, base, 2);
            pointer('pointerup', 0, -40, base, 1);
            expect(events).toEqual([`+${DPAD_UP}`, `-${DPAD_UP}`]);
        };
        chordThenRight();
        pointer('pointermove', 0, 40, base, 2);
        expect(events.slice(2)).toEqual([`+${DPAD_DOWN}`]);
        pointer('pointerup', 0, 40, base, 2);
        chordThenRight();
        pointer('pointerdown', 0, -40, base, 3);
        expect(events.slice(2)).toEqual([`+${DPAD_UP}`]);
        expect(axes().map(Math.sign)).toEqual([1, -1]);
        pointer('pointerup', 40, 0, base, 2);
        pointer('pointerup', 0, -40, base, 3);
        expect(events.slice(2)).toEqual([`+${DPAD_UP}`, `-${DPAD_UP}`]);
    });

    it('keeps a second finger tapped within a frame as a diagonal until gameplay has polled it', () => {
        create(stub());
        pointer('pointerdown', 0, -40, base, 1);
        frame();
        frame();
        pointer('pointerdown', 40, 0, base, 2);
        pointer('pointerup', 40, 0, base, 2);
        expect(axes().map(Math.sign)).toEqual([1, -1]);
        frame();
        frame();
        expect(axes()).toEqual([0, -1]);
    });

    it('draws no disc behind the cross and keeps the box square to a touch', () => {
        create(stub());
        // Read as CSS (jsdom lays nothing out): one two-class rule clears the
        // disc, and no other rule for the D-pad brings one back.
        const css = readFileSync(
            join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '',
                'src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts'), 'utf8',
        ).replace(/\/\*[\s\S]*?\*\//g, '');
        const rules = [...css.matchAll(/\.stick-base\.dpad[^{]*\{([^}]*)\}/g)];
        expect(rules).toHaveLength(1);
        for (const line of ['border-color: transparent', 'border-radius: 0', 'background: none', 'box-shadow: none']) {
            expect(rules[0][1]).toContain(`${line};`);
        }
        expect(root.querySelector('.cross-halo')).not.toBeNull();
        expect(root.querySelector('.cross-body')).not.toBeNull();
    });

    it('takes an arm of 44px though a phone on its side draws 110px, and leaves the rest to the game', () => {
        create(stub());
        const edge = (3 * BALANCE.touchDpad.armMinPx) / 2;
        expect(BALANCE.touchDpad.armMinPx).toBeGreaterThanOrEqual(44);
        const past = pointer('pointerdown', edge - 1, 0, canvas); // past the drawn rim, on the canvas
        expect(past.defaultPrevented).toBe(true);
        expect(axes()).toEqual([1, 0]);
        frame();
        frame();
        pointer('pointerup', edge - 1, 0, canvas);
        for (const [dx, dy, target] of [[edge + 2, 0, canvas], [0, -edge - 2, canvas], [edge + 2, 0, base.parentElement!]] as const) {
            expect(pointer('pointerdown', dx, dy, target).defaultPrevented).toBe(false);
            expect(axes()).toEqual([0, 0]);
        }
        // A HUD button drawn over the rim keeps its own tap.
        const hud = document.createElement('button');
        document.body.append(hud);
        expect(pointer('pointerdown', edge - 1, 0, hud).defaultPrevented).toBe(false);
        hud.remove();
    });

    it('reaches onto the deck\'s own padding, where a small pad upright has its 44px arm, and no further', () => {
        create(stub());
        const deck = root.querySelector<HTMLElement>('.deck')!;
        const edge = (3 * BALANCE.touchDpad.armMinPx) / 2;
        expect(pointer('pointerdown', -edge + 1, 0, deck).defaultPrevented).toBe(true);
        expect(axes()).toEqual([-1, 0]);
        frame();
        frame();
        pointer('pointerup', -edge + 1, 0, deck);
        expect(pointer('pointerdown', -edge - 2, 0, deck).defaultPrevented).toBe(false);
        expect(axes()).toEqual([0, 0]);
    });

    it('lets go of a held arm when the setting changes or the deck goes away', () => {
        create(stub());
        pointer('pointerdown', 0, 40);
        settings.setTouchPad('stick');
        fixture.detectChanges();
        expect(events).toEqual([`+${DPAD_DOWN}`, `-${DPAD_DOWN}`]);
        expect(axes()).toEqual([0, 0]);
        settings.setTouchPad('dpad');
        fixture.detectChanges();
        // A tap gameplay has not read yet does not stay held either.
        pointer('pointerdown', 40, 0);
        pointer('pointerup', 40, 0);
        settings.setTouchPad('stick');
        fixture.detectChanges();
        expect(axes()).toEqual([0, 0]);
        settings.setTouchPad('dpad');
        fixture.detectChanges();
        pointer('pointerdown', 40, 0);
        fixture.destroy();
        expect(events.at(-1)).toBe(`-${DPAD_RIGHT}`);
        expect(virtualGamepad()).toBeNull();
    });
});

describe('dpadNotch / dpadArm', () => {
    it('gives the arms their sides, and the corners and the way to them to the diagonals', () => {
        const cells: [number, number, number | null][] = [
            [0, -0.9, 0], [0.9, -0.9, 1], [0.9, 0, 2], [0.9, 0.9, 3], [0, 0.9, 4], [-0.9, 0.9, 5], [-0.9, 0, 6], [-0.9, -0.9, 7],
            [0.3, 0.1, 2], [-0.1, -0.3, 0],
            [0.3, -0.3, 1], [0.3, 0.2, 3], [-0.27, -0.27, 7], [0.36, -0.5, 1], // between two arrows, the middle included
            [0.2, -0.64, 0], [0.64, 0.2, 2], // an arrow's own edge is its arm
            [0, 0, null], [0.05, 0.05, null],
            [0.32, -0.9, 0], [0.35, -0.9, 1], // an arm is a third of the pad wide
            [6, 1, 2], [6, 6, 3], // slid off the pad
        ];
        for (const [x, y, notch] of cells) expect(dpadNotch(x, y), `${x},${y}`).toBe(notch);
    });

    it('adds up several fingers as buttons do, the newer of two opposite arms winning', () => {
        expect(dpadChord([])).toBeNull();
        expect(dpadChord([null, 2])).toBe(2);
        expect(dpadChord([0, 2])).toBe(1);
        expect(dpadChord([6, 4])).toBe(5);
        expect(dpadChord([0, 1])).toBe(1);
        expect(dpadChord([0, 4])).toBe(4);
        expect(dpadChord([4, 0])).toBe(0);
        expect(dpadChord([2, 0, 6])).toBe(7);
    });

    it('holds a direction a little past its line, so a resting thumb does not flicker', () => {
        expect(dpadNotch(0.36, -0.9)).toBe(1);
        expect(dpadNotch(0.36, -0.9, 0)).toBe(0);
        expect(dpadNotch(0.5, -0.9, 0)).toBe(1);
        expect(dpadNotch(0.31, -0.9, 1)).toBe(1);
    });

    it('steps a menu by the arm already held on a diagonal, or the one further along', () => {
        expect(dpadArm(4, 0, 1, null)).toBe(4);
        expect(dpadArm(3, 0.9, 0.5, 4)).toBe(4);
        expect(dpadArm(3, 0.9, 0.5, 0)).toBe(2);
        expect(dpadArm(3, 0.5, 0.9, null)).toBe(4);
        expect(dpadArm(7, -0.5, -0.9, null)).toBe(0);
        expect(dpadArm(7, -0.9, -0.5, null)).toBe(6);
    });
});

describe('stickNotch / snapStickToNotch', () => {
    it('numbers the notches from up, clockwise, as unit vectors', () => {
        expect(NOTCH_VECTORS[0]).toEqual([0, -1]);
        expect(NOTCH_VECTORS[2]).toEqual([1, 0]);
        expect(NOTCH_VECTORS[4]).toEqual([0, 1]);
        expect(NOTCH_VECTORS[6]).toEqual([-1, 0]);
        for (const [x, y] of NOTCH_VECTORS) expect(Math.hypot(x, y)).toBeCloseTo(1);
    });

    it('splits the circle into eight equal 45° arcs', () => {
        const at = (deg: number) => {
            const rad = (deg * Math.PI) / 180;
            return stickNotch(Math.sin(rad), -Math.cos(rad));
        };
        expect([0, 22, 23, 67, 68, 90, 180, 270, 337, 338].map(at)).toEqual([0, 0, 1, 1, 2, 2, 4, 6, 7, 0]);
    });

    it('is null below the engage point, and snaps to full tilt past it', () => {
        const engage = BALANCE.touchStickNotchEngage;
        expect(stickNotch(engage * 0.9, 0)).toBeNull();
        expect(snapStickToNotch(engage * 0.9, 0)).toEqual([0, 0]);
        expect(snapStickToNotch(engage, 0)).toEqual([1, 0]);
        const [x, y] = snapStickToNotch(0.5, 0.3);
        expect(x).toBeCloseTo(Math.SQRT1_2);
        expect(y).toBeCloseTo(Math.SQRT1_2);
    });
});

describe('TouchControlsComponent: the log\'s button in the row (owner 2026-12-27)', () => {
    const plan = signal<{ place: 'floor' | 'town' } | null>({ place: 'floor' });

    function create() {
        plan.set({ place: 'floor' });
        TestBed.configureTestingModule({
            providers: [
                { provide: UprightLayoutService, useValue: { plan } },
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false) } },
                { provide: LibGamepadService, useValue: { setVirtualButton: () => undefined, setVirtualStick: () => undefined } },
            ],
        });
        const fixture = TestBed.createComponent(TouchControlsComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const log = TestBed.inject(PictureLogService);
        const row = () => [...root.querySelectorAll('.top-row > button')].map(b => ['shoulder-l', 'report', 'log', 'start', 'shoulder-r'].find(c => b.classList.contains(c)));
        return { fixture, root, log, row, button: () => root.querySelector<HTMLButtonElement>('.pill.log')! };
    }

    it('stands in the middle of the row on a floor, whatever the log is doing, and nowhere else', () => {
        const { fixture, log, row } = create();
        const five = ['shoulder-l', 'report', 'log', 'start', 'shoulder-r'];
        expect(row()).toEqual(five);
        log.live.set(true);
        log.open.set(true);
        fixture.detectChanges();
        expect(row()).toEqual(five);
        plan.set({ place: 'town' });
        fixture.detectChanges();
        expect(row()).toEqual(five.filter(name => name !== 'log'));
        plan.set({ place: 'floor' });
        TestBed.inject(UiSettingsService).setChatUi('hide');
        fixture.detectChanges();
        expect(row(), 'hidden in Settings: still the way to open it').toEqual(five);
        fixture.destroy();
    });

    it('is the one toggle: named for the log, with its own icon and the unread lines in words', () => {
        const { fixture, log, button } = create();
        const icon = () => button().querySelector('app-hud-icon path')!.getAttribute('d');
        expect(icon()).toBe(HUD_ICON_PATHS.log);
        expect(HUD_ICON_PATHS.log).not.toBe(HUD_ICON_PATHS.chat);
        expect(button().getAttribute('aria-disabled'), 'a scene has the screen').toBe('true');
        log.live.set(true);
        log.unread.set(3);
        fixture.detectChanges();
        expect(button().getAttribute('aria-disabled')).toBeNull();
        expect(button().getAttribute('aria-label')).toBe('Battle log, 3 unread');
        expect(button().querySelector('lib-game-count')?.textContent?.trim()).toBe('3');
        button().click();
        log.unread.set(0);
        fixture.detectChanges();
        expect([log.open(), button().getAttribute('aria-expanded'), button().getAttribute('aria-controls')]).toEqual([true, 'true', PICTURE_LOG_ID]);
        expect(button().getAttribute('aria-label')).toBe('Battle log');
        expect(icon()).toBe(HUD_ICON_PATHS['chevron-down']);
        button().click();
        fixture.detectChanges();
        expect([log.open(), button().getAttribute('aria-expanded'), button().getAttribute('aria-controls')]).toEqual([false, 'false', null]);
        fixture.destroy();
    });

    it('stays over the panel it opened, in its place, and is a finger wide', () => {
        const css = readFileSync(join(process.cwd(), 'src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts'), 'utf8');
        expect(css).toMatch(/\.pill\.log\.open \{\s*z-index: var\(--pmd-z-touch-deck\);/);
        expect(css).toMatch(/\.pill\.log \{\s*position: relative;\s*width: 44px;/);
    });
});
