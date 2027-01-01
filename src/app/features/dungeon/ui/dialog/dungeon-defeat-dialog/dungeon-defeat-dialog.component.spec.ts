import { Dex } from '@pkmn/dex';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EMPTY } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { DungeonTurnStore } from '../../../lib/turn-system/dungeon-turn.store';
import { DungeonResultOverlayComponent } from '../../hud/dungeon-result-overlay.component';
import { EventBus, AppEvents } from '../../../../../shared/events';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { setReducedMotionOverride } from '../../../../../shared/lib/motion/reduced-motion';
import { enNode, esInstant } from '../../../../../../testing/en-pack';
import { ITEM_REGISTRY } from '../../../../../shared/config/item-registry';

vi.mock('phaser', async () =>
    (await import('../../../../../../testing/phaser.mock')).phaserModuleMock(),
);

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        // ngx-translate hands back the key it could not resolve; the log
        // relies on that (doc 30 §1.7), so the fake has to do it too.
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

describe('defeat dialog', () => {
    let dialogs: DialogService;
    let restoreVisibility: () => void;
    const tick = () => TestBed.inject(ApplicationRef).tick();
    const pane = () => document.querySelector<HTMLElement>('cdk-dialog-container')!;
    const named = (name: string) => [...pane().querySelectorAll<HTMLButtonElement>('button')]
        .find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name)!;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [
            { provide: TranslationService, useValue: translations },
            // The log reader follows language switches; this page has none.
            { provide: TranslateService, useValue: { onLangChange: EMPTY } },
        ] });
        dialogs = TestBed.inject(DialogService);
        const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true, get(this: HTMLElement) { return this.parentElement; },
        });
        restoreVisibility = () => {
            if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        };
    });

    afterEach(() => {
        setReducedMotionOverride(undefined);
        dialogs.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        restoreVisibility();
    });

    /** A blow felled the leader, with no spin to wait for unless `spin`. */
    function open(spin = false) {
        setReducedMotionOverride(!spin);
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        for (let i = 1; i <= 12; i++) { store.advanceTurn(); store.addMessage(`Event ${i}`); }
        store.setEndReason('defeat', { source: 'Kecleon', move: 'Sucker Punch', damage: 84, hpBefore: 12, maxHp: 40, statuses: ['paralysis'] });
        store.endDungeon();
        const fixture = TestBed.createComponent(DungeonResultOverlayComponent);
        fixture.detectChanges();
        tick();
        return fixture;
    }

    function pad(button: number) {
        const gamepad = TestBed.inject(LibGamepadService);
        gamepad.setVirtualButton(button, true);
        gamepad.setVirtualButton(button, false);
        tick();
    }

    it('names and describes the modal with the cause, damage and pre-hit state', () => {
        open();
        expect(pane().getAttribute('role')).toBe('dialog');
        expect(pane().getAttribute('aria-labelledby')).toBe('defeat-title');
        expect(pane().getAttribute('aria-describedby')).toBe('defeat-status');
        // In the frame's header: on a phone its band hid a title in the body.
        expect(pane().querySelector('.frame-head h2')?.textContent).toContain('Kecleon (Sucker Punch, 84 damage)');
        expect(pane().querySelector('#defeat-status')?.textContent).toContain('12/40');
        expect(pane().querySelector('#defeat-status')?.textContent).toContain('Paralysis');
        expect(named('Recent turns').getAttribute('aria-expanded')).toBe('false');
        expect(pane().querySelectorAll('li')).toHaveLength(0);
    });

    it("names a thrown item in the player's language, and leaves the thrower's name alone", () => {
        const spoken = vi.spyOn(translations, 'instant').mockImplementation(esInstant);
        try {
            setReducedMotionOverride(true);
            const store = TestBed.inject(DungeonTurnStore);
            store.startDungeon();
            // What `ItemUseHandler` records: the item's English name as the move.
            store.setEndReason('defeat', { source: 'Apple', move: 'Oran Berry', damage: 5, hpBefore: 2, maxHp: 40, statuses: [] });
            store.endDungeon();
            TestBed.createComponent(DungeonResultOverlayComponent).detectChanges();
            tick();
            expect(pane().querySelector('h2')?.textContent).toBe('Derrota por Apple (Baya Aranja, 5 de daño)');
        } finally {
            spoken.mockRestore();
        }
    });

    it('can tell a thrown item from a move: no item has a move\'s name', () => {
        const moves = new Set<string>(Dex.moves.all().map(move => move.name));
        expect(moves.has('Sucker Punch')).toBe(true);
        expect(Object.values(ITEM_REGISTRY).map(item => item.name).filter(name => moves.has(name))).toEqual([]);
    });

    it('lets the leader’s faint spin play before it covers it, and never opens once the page has gone', () => {
        vi.useFakeTimers();
        try {
            const gone = open(true);
            expect(pane()).toBeNull();
            gone.destroy();
            vi.advanceTimersByTime(BALANCE.faintSpin.maxMs);
            expect(pane()).toBeNull();

            open(true);
            vi.advanceTimersByTime(BALANCE.faintSpin.maxMs);
            tick();
            expect(pane().getAttribute('role')).toBe('dialog');
        } finally {
            vi.useRealTimers();
        }
    });

    it('opens with the keyboard and pages with the shared gamepad controls', () => {
        open();
        const trigger = named('Recent turns');
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        trigger.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
        tick();
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        expect(pane().querySelector('ol')?.textContent).toContain('Event 12');
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(named('Older'));
        pad(LibGamepadButton.A);
        expect(pane().querySelector('ol')?.textContent).toContain('Event 6');
        expect(pane().querySelector('ol')?.textContent).not.toContain('Event 12');
        pad(LibGamepadButton.DPAD_RIGHT);
        expect(document.activeElement).toBe(named('Newer'));
        pad(LibGamepadButton.A);
        expect(pane().querySelector('ol')?.textContent).toContain('Event 12');
    });

    it('a wind eject puts up this same modal — a defeat with no blow to name', () => {
        // The floor turn limit ends the run as `setEndReason('defeat')` with no
        // fatal hit (doc 30 §1.3 — no second ending). Was the last step of
        // `e2e/tests/floor-turn-limit.spec.ts`; the engine half is
        // `floor-turn-limit.spec.ts`.
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.addMessage('story.dungeon.wind.blew-out');
        store.setEndReason('defeat');
        store.endDungeon();
        const fixture = TestBed.createComponent(DungeonResultOverlayComponent);
        fixture.detectChanges();
        tick();

        expect(pane().getAttribute('role')).toBe('dialog');
        expect(pane().querySelector('h2')?.textContent?.trim()).toBe('You were defeated…');
    });

    it('a co-op party that fell together gets this modal and its Return to town (#5850)', () => {
        // A downed player whose whole party is down (`checkStrandedDown`,
        // host or not) ends the run as a defeat with no blow of its own to
        // name: the faint was earlier, and the run ends on the stranded line.
        const returned = vi.fn();
        EventBus.on(AppEvents.RETURN_TO_HUB, returned);
        try {
            const store = TestBed.inject(DungeonTurnStore);
            store.startDungeon();
            store.addMessage('dungeon.log.party.leader-down');
            store.addMessage('dungeon.log.party.stranded');
            store.setEndReason('defeat');
            store.endDungeon();
            const fixture = TestBed.createComponent(DungeonResultOverlayComponent);
            fixture.detectChanges();
            tick();

            expect(pane().getAttribute('role')).toBe('dialog');
            expect(pane().querySelector('h2')?.textContent?.trim()).toBe('You were defeated…');
            const trigger = named('Recent turns');
            trigger.focus();
            trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            trigger.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
            tick();
            expect(pane().querySelector('ol')?.textContent).toContain('Nobody on your team is left standing');
            named('Return').click();
            expect(returned).toHaveBeenCalledTimes(1);
        } finally {
            EventBus.off(AppEvents.RETURN_TO_HUB, returned);
        }
    });

    it('returns only on an explicit Return and closes silently on a revive', () => {
        const returned = vi.fn();
        EventBus.on(AppEvents.RETURN_TO_HUB, returned);
        try {
            const fixture = open();
            fixture.destroy();
            tick();
            expect(returned).not.toHaveBeenCalled();
            open();
            named('Return').focus();
            pad(LibGamepadButton.A);
            expect(returned).toHaveBeenCalledTimes(1);
        } finally {
            EventBus.off(AppEvents.RETURN_TO_HUB, returned);
        }
    });
});
