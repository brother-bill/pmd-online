import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Subject } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import {
    DungeonRunService,
    LAST_RUN_LOG_KEY,
    LAST_RUN_LOG_PAGE_SIZE,
} from '../../../services/dungeon-run.service';
import { indefiniteItem } from '../../../../../shared/lib/items/indefinite-item';
import { entityRef } from '../../../../../shared/lib/log-line/log-line';
import { DungeonTurnStore } from '../../../lib/turn-system/dungeon-turn.store';
import { provideLastRunLogDialog } from './last-run-log-dialog.component';
import { LAST_RUN_LOG_DIALOG } from '../../../../../core/dialogs/last-run-log.dialog';

vi.mock('phaser', async () =>
    (await import('../../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The hub's "Last Expedition" page, end to end below the scene: the store's
 * run close → the run service's one bounded slot → the dialog that reads it.
 * The engine and scene halves (which exit calls `endDungeon`, and when) are
 * the store's contract; this pins what the player can read afterwards.
 */

function pack(lang: string): Record<string, unknown> {
    const file = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
        .map(path => join(process.cwd(), path)).find(existsSync)!;
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
}
const PACKS: Record<string, Record<string, unknown>> = { en: pack('en'), es: pack('es') };

/** ngx-translate, as far as the page uses it: `instant` plus the switch stream. */
function translations() {
    let lang = 'en';
    const onLangChange = new Subject<{ lang: string }>();
    const service = {
        instant(key: string, params?: Record<string, unknown>) {
            let value: unknown = PACKS[lang];
            for (const part of key.split('.')) {
                value = typeof value === 'object' && value !== null
                    ? (value as Record<string, unknown>)[part]
                    : undefined;
            }
            if (typeof value !== 'string') return key;
            return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
        },
    };
    return {
        service,
        onLangChange,
        use(next: string) {
            lang = next;
            onLangChange.next({ lang: next });
        },
    };
}

describe('the hub "Last Expedition" log', () => {
    let dialogs: DialogService;
    let lang: ReturnType<typeof translations>;
    let restoreVisibility: () => void;
    const tick = () => TestBed.inject(ApplicationRef).tick();
    const pane = () => document.querySelector<HTMLElement>('cdk-dialog-container')!;
    const named = (name: string) => [...pane().querySelectorAll<HTMLButtonElement>('button')]
        .find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name)!;
    const items = () => [...pane().querySelectorAll('li')].map(li => li.textContent?.trim());

    beforeEach(() => {
        lang = translations();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: lang.service },
                { provide: TranslateService, useValue: { onLangChange: lang.onLangChange } },
                // Opened by key, as the Team Log opens it.
                provideLastRunLogDialog(),
            ],
        });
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
        dialogs.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        restoreVisibility();
    });

    /** Play a run of `count` logged turns and close it the way `reason` would. */
    function playRun(
        name: string | null,
        count: number,
        reason: 'defeat' | 'clear' | 'escape' | null,
        floor = 1,
    ) {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon(name);
        for (let floorNo = 2; floorNo <= floor; floorNo++) store.advanceFloor();
        for (let i = 1; i <= count; i++) {
            store.advanceTurn();
            store.addMessage('dungeon.log.combat.fainted', { name: `${name ?? 'Spar'} foe ${i}` });
        }
        if (reason) store.setEndReason(reason);
        // The engine's stop and the scene's shutdown BOTH close the store.
        store.endDungeon();
        store.endDungeon();
        return store;
    }

    function open() {
        dialogs.openDialog(LAST_RUN_LOG_DIALOG);
        tick();
    }

    function pad(button: number) {
        const gamepad = TestBed.inject(LibGamepadService);
        gamepad.setVirtualButton(button, true);
        gamepad.setVirtualButton(button, false);
        tick();
    }

    it("reads April Fools' words on April 1 over a log that keeps the ordinary key (doc 99)", () => {
        const today = vi.spyOn(TestBed.inject(GAME_CLOCK), 'gameDay').mockReturnValue('2027-04-01');
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon('Tiny Woods');
        store.addMessage('dungeon.log.floor.reinforcement');
        store.endDungeon();
        open();
        expect(items().at(-1)).toContain('your taking too long');
        expect(TestBed.inject(DungeonRunService).lastRunLog()!.lines.map(line => line.key))
            .toEqual(['dungeon.log.floor.reinforcement']);
        dialogs.closeAll();
        today.mockReturnValue('2027-04-02');
        open();
        expect(items().at(-1)).toContain('Something is stirring...');
        today.mockRestore();
    });

    it('opens on an empty state before any run, with a way out', () => {
        open();
        expect(pane().getAttribute('role')).toBe('dialog');
        expect(pane().querySelector('h2')?.textContent?.trim()).toBe('Last Expedition');
        expect(pane().textContent).toContain('No expedition log yet.');
        expect(pane().querySelector('ol')).toBeNull();
        pane().querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!.click();
        tick();
        expect(dialogs.hasOpenDialogs()).toBe(false);
    });

    it('keeps a normal exit: the dungeon, how it ended, and the newest page first', () => {
        playRun('Tiny Woods', 12, 'escape', 3);
        open();
        expect(pane().textContent).toContain('Tiny Woods');
        expect(pane().textContent).toContain('Escaped from B3F.');
        expect(items()).toHaveLength(12 - LAST_RUN_LOG_PAGE_SIZE);
        expect(items().at(-1)).toBe('Turn 12: Tiny Woods foe 12 fainted!');
        expect(pane().querySelector('[role="status"]')?.textContent).toContain('2 / 2');
    });

    it('keeps a Rest (no end reason) and a clear, worded as what happened', () => {
        playRun('Tiny Woods', 1, null, 2);
        open();
        expect(pane().textContent).toContain('Left on B2F.');
        dialogs.closeAll();
        playRun('Tiny Woods', 1, 'clear', 4);
        open();
        expect(pane().textContent).toContain('Cleared on B4F.');
    });

    it('keeps a defeat whole — not just the defeat dialog\'s last thirty lines', () => {
        const store = playRun('Mt. Steel', 45, 'defeat');
        expect(store.defeatMessages()).toHaveLength(30);
        expect(TestBed.inject(DungeonRunService).lastRunLog()!.lines).toHaveLength(45);
        open();
        expect(pane().textContent).toContain('Defeated on B1F.');
    });

    it('is replaced by the next run only when that run closes', () => {
        playRun('Tiny Woods', 3, 'escape');
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon('Mt. Steel');
        store.addMessage('dungeon.log.combat.fainted', { name: 'Mt. Steel foe' });
        // Mid-run: the page still shows the finished run, not the live one.
        expect(TestBed.inject(DungeonRunService).lastRunLog()!.dungeonName).toBe('Tiny Woods');
        store.setEndReason('defeat');
        store.endDungeon();
        open();
        expect(pane().textContent).toContain('Mt. Steel');
        expect(pane().textContent).not.toContain('Tiny Woods');
        expect(items()).toEqual(['Turn 0: Mt. Steel foe fainted!']);
    });

    it('a co-op revive reopens the run, and its later close keeps the fuller log', () => {
        const store = playRun('Tiny Woods', 2, 'defeat');
        store.resumeDungeon();
        store.addMessage('dungeon.log.combat.fainted', { name: 'after the revive' });
        store.setEndReason('clear');
        store.endDungeon();
        const log = TestBed.inject(DungeonRunService).lastRunLog()!;
        expect(log.outcome).toBe('clear');
        expect(log.lines).toHaveLength(3);
    });

    it('re-translates in place when the language changes with the page open', () => {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon('Tiny Woods');
        store.advanceFloor();
        store.advanceFloor();
        store.advanceTurn();
        store.addMessage('dungeon.log.status.nightmare.expired', { name: 'Pikachu' });
        store.setEndReason('escape');
        store.endDungeon();
        open();
        expect(items()).toEqual(['Turn 1: Pikachu shook off the nightmare.']);
        lang.use('es');
        tick();
        // Stored as key + params, so the SAME line re-renders in Spanish.
        expect(items()).toEqual(['Turno 1: Pikachu se libró de la pesadilla.']);
        expect(pane().querySelector('h2')?.textContent?.trim()).toBe('Última expedición');
        expect(pane().textContent).toContain('Huida desde el piso S3.');
        expect(named('Anteriores')).toBeTruthy();
    });

    it('re-translates the item in a line with the line, and leaves a nickname that equals one alone', () => {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon('Tiny Woods');
        store.addMessage('dungeon.log.tile.item-picked-up', { item: indefiniteItem('oran_berry') });
        store.addMessage('dungeon.log.item.heal-hp', { name: entityRef('self', 'Apple'), item: 'Oran Berry', amount: 40 });
        store.endDungeon();
        open();
        expect(items()).toEqual([
            'Turn 0: You picked up an Oran Berry!',
            'Turn 0: Apple ate the Oran Berry! Restored 40 HP.',
        ]);
        lang.use('es');
        tick();
        expect(items()).toEqual([
            'Turno 0: ¡Recogiste Baya Aranja!',
            'Turno 0: ¡Apple se comió Baya Aranja! Recuperó 40 PS.',
        ]);
    });

    it('pages with the pad, the keyboard and a tap', () => {
        playRun('Tiny Woods', LAST_RUN_LOG_PAGE_SIZE * 2 + 1, 'escape');
        open();
        expect(items()).toEqual([`Turn ${LAST_RUN_LOG_PAGE_SIZE * 2 + 1}: Tiny Woods foe ${LAST_RUN_LOG_PAGE_SIZE * 2 + 1} fainted!`]);
        const middle = `Turn ${LAST_RUN_LOG_PAGE_SIZE + 1}: Tiny Woods foe ${LAST_RUN_LOG_PAGE_SIZE + 1} fainted!`;
        // Pad: A presses the focused Older.
        named('Older').focus();
        pad(LibGamepadButton.A);
        expect(items()[0]).toBe(middle);
        // Keyboard: the dialog's arrow walk moves between the page buttons
        // (a native button then takes Enter/Space itself).
        named('Older').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        tick();
        expect(document.activeElement).toBe(named('Newer'));
        // Pad d-pad walks back, A pages to the oldest lines.
        pad(LibGamepadButton.DPAD_LEFT);
        expect(document.activeElement).toBe(named('Older'));
        pad(LibGamepadButton.A);
        expect(items()[0]).toBe('Turn 1: Tiny Woods foe 1 fainted!');
        expect(named('Older').disabled).toBe(true);
        // Touch: a tap is a click on the same button.
        named('Newer').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        tick();
        expect(items()[0]).toBe(middle);
    });

    it('persists across a reload, and a dojo spar with no dungeon still reads', () => {
        playRun(null, 1, null);
        expect(localStorage.getItem(LAST_RUN_LOG_KEY)).toContain('dungeon.log.combat.fainted');
        open();
        expect(pane().textContent).toContain('An expedition');
    });
});
