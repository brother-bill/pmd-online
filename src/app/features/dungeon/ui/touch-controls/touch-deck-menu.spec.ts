import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { provideTouchMenuStick } from '../../../../core/services/input/touch-menu-stick';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { MenuOverlayComponent } from '../../../../shared/components/menu/menu-overlay/menu-overlay.component';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { TouchControlsComponent } from './touch-controls.component';

/**
 * The on-screen stick walks the personality quiz's answers one row a push
 * (player report 2026-12-22, a new guest on an upright phone: "Bro el
 * joystick no me quiere dejar bajar"). ngx-ui's menu heard a push twice, as
 * the deck's d-pad tap and as the raw stick, and its list wraps: on the two
 * rows of the first screen, Standard or Long, the cursor never moved, and of
 * four answers the second and the fourth could not be reached.
 *
 * The real pieces end to end: the deck, ngx-ui's pad service with the app's
 * config, its menu, and the overlay the quiz and the main menu share.
 */
describe('the on-screen stick on a menu', () => {
    let deck: ComponentFixture<TouchControlsComponent>;
    let menu: ComponentFixture<MenuOverlayComponent>;
    let picked: number[];

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        picked = [];
        TestBed.configureTestingModule({
            providers: [
                provideTouchMenuStick(),
                {
                    provide: DungeonTurnStore,
                    useValue: {
                        dungeonActive: signal(false), groundMenuOpen: signal(false), moveWheelOpen: signal(false),
                        hudFocusActive: signal(false), cutsceneActive: signal(false),
                    },
                },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: DialogService, useValue: { hasOpenDialogs: signal(false), promptWaiting: () => false } },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        deck = TestBed.createComponent(TouchControlsComponent);
        deck.detectChanges();
        vi.spyOn(control('.stick-base'), 'offsetWidth', 'get').mockReturnValue(100);
    });

    afterEach(() => {
        TestBed.inject(MenuControllerService).clear();
        menu.destroy();
        deck.destroy();
        (menu.nativeElement as HTMLElement).remove();
        (deck.nativeElement as HTMLElement).remove();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const control = (selector: string): HTMLElement => (deck.nativeElement as HTMLElement).querySelector(selector)!;
    const rows = (): HTMLElement[] => [...(menu.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="option"]')];
    /** The row the cursor is on, which is also the one with the focus (what scrolls it into view). */
    const cursor = (): number => {
        const at = rows().findIndex(row => row.classList.contains('active'));
        expect(document.activeElement).toBe(rows()[at]);
        return at;
    };

    /** Change detection and the menu's own focus microtask. */
    async function settle(): Promise<void> {
        TestBed.tick();
        await Promise.resolve();
        TestBed.tick();
    }

    async function ask(count: number): Promise<void> {
        TestBed.inject(MenuControllerService).openMenu(Array.from({ length: count }, (_, i) => ({
            label: `Respuesta ${i + 1}`, description: '¿Qué haces?', action: () => picked.push(i),
        })));
        menu = TestBed.createComponent(MenuOverlayComponent);
        menu.componentRef.setInput('dock', 'above-description');
        // Both after the second createComponent, which takes the first one's root off the page.
        document.body.append(menu.nativeElement as HTMLElement, deck.nativeElement as HTMLElement);
        menu.detectChanges();
        await settle();
    }

    const finger = (type: string, y: number): void => {
        control('.stick-base').dispatchEvent(
            new PointerEvent(type, { bubbles: true, cancelable: true, clientX: 80, clientY: y, pointerId: 1 }));
    };
    async function push(dy: number): Promise<number> {
        finger('pointerdown', 570);
        finger('pointermove', 570 + dy);
        finger('pointerup', 570 + dy);
        await settle();
        return cursor();
    }

    it.each([2, 3, 4])('of %i answers, down visits each in turn and so does up', async count => {
        await ask(count);
        expect(cursor()).toBe(0);
        const down = [...Array(count).keys()].slice(1);
        const seen: number[] = [];
        for (const _ of down) seen.push(await push(50));
        expect(seen).toEqual(down);
        const back: number[] = [];
        for (const _ of down) back.push(await push(-50));
        expect(back).toEqual([...down].reverse().map(row => row - 1));
    });

    it('A answers with the row the stick stopped on', async () => {
        await ask(4);
        await push(50);
        const face = control('.face-a');
        face.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 2 }));
        face.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2 }));
        expect(picked).toEqual([1]);
    });

    it('a held push steps again on the touch pace alone', async () => {
        const { delayMs, intervalMs } = BALANCE.touchMenuRepeat;
        await ask(4);
        finger('pointerdown', 570);
        finger('pointermove', 620);
        await settle();
        expect(cursor()).toBe(1);
        vi.advanceTimersByTime(delayMs - 1);
        await settle();
        expect(cursor()).toBe(1);
        vi.advanceTimersByTime(1);
        await settle();
        expect(cursor()).toBe(2);
        vi.advanceTimersByTime(intervalMs);
        await settle();
        expect(cursor()).toBe(3);
        finger('pointerup', 620);
    });
});
