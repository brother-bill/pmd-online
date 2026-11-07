import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { IssueReportInputService } from '../../../../core/services/input/issue-report-input.service';
import { claimCanvasTouches, virtualGamepad } from '../../../lib/input/virtual-pad';
import { applyStickDeadZone, STICK_DEAD_ZONE, TouchControlsComponent } from './touch-controls.component';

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

    beforeEach(() => {
        virtualButtons = new Map();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        setVirtualButton: (b: number, p: boolean) => virtualButtons.set(b, p),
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

    it('steers by the swipe from where the finger landed, not by where it is on the zone', () => {
        pointer('pointerdown', zone, 120, 420);
        pointer('pointermove', zone, 170, 420); // full radius right
        expect(axes().x).toBeCloseTo(1);
        expect(axes().y).toBeCloseTo(0);
        expect(virtualButtons.get(LibGamepadButton.DPAD_RIGHT)).toBe(true);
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

    it('puts Select (!) left of Start, as on a real controller, in reading and Tab order', () => {
        const row = [...root.querySelectorAll<HTMLButtonElement>('.top-row button')];
        expect(row.map(button => button.textContent?.trim())).toEqual(['L', '!', 'START', 'R']);
        const start = root.querySelector<HTMLButtonElement>('button.start')!;
        start.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 4 }));
        expect(virtualGamepad()!.buttons[LibGamepadButton.START].pressed).toBe(true);
        start.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 4 }));
        expect(virtualGamepad()!.buttons[LibGamepadButton.START].pressed).toBe(false);
    });

    it('rescales past the dead zone so the output still spans 0..1', () => {
        expect(applyStickDeadZone(0.1, 0)).toEqual([0, 0]);
        expect(applyStickDeadZone(1, 0)[0]).toBeCloseTo(1);
        const [x, y] = applyStickDeadZone(0, -(STICK_DEAD_ZONE + (1 - STICK_DEAD_ZONE) / 2));
        expect(x).toBeCloseTo(0);
        expect(y).toBeCloseTo(-0.5);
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
});
