import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot } from '../../../lib/dungeon/turn-system/entity-types';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { enNode } from '../../../../../testing/en-pack';
import { AppEvents, EventBus } from '../../../events';

/**
 * The ground menu's Party page, as far as the order goes (doc 30 §1.5):
 * Party → member → Tactics is a real single-select listbox, and choosing a
 * row WRITES THE STORE — the store the engine hands the ally AI
 * (`ally-tactics.spec.ts` pins that read and the walk that follows).
 *
 * This was the menu half of `e2e/tests/ally-tactics.spec.ts`. It runs over
 * the REAL `DungeonTurnStore` rather than a stand-in, because the round trip
 * is the thing: the row the listbox marks selected is read back out of the
 * same store the click wrote. Names come from the real en pack, so the
 * queries are the accessible names a player's screen reader hears.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

function snapshot(
    id: string,
    species: string,
    pos: { x: number; y: number },
    flags: { isPlayer?: boolean; isAlly?: boolean } = {},
): DungeonEntitySnapshot {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: pos,
        direction: 'down',
        stats: createEntityStats(species, 5),
        moves: ['Tackle'],
        isPlayer: flags.isPlayer ?? false,
        isAlly: flags.isAlly ?? false,
    };
}

const PARTNER = 'roster-partner';

function render() {
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn() } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: translations },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => pad,
                    analog: () => new Subject(),
                },
            },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.syncEntities([
        snapshot('player', 'Squirtle', { x: 5, y: 5 }, { isPlayer: true }),
        snapshot(PARTNER, 'Charmander', { x: 6, y: 5 }, { isAlly: true }),
    ]);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const key = (k: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        fixture.detectChanges();
    };
    const click = (label: string) => {
        const button = [...host().querySelectorAll('button')].find(b =>
            b.textContent?.trim().startsWith(label),
        );
        expect(button, label).toBeDefined();
        button!.click();
        fixture.detectChanges();
    };
    /** The Tactics page's listbox (every list page is one; this is named for the ally). */
    const listbox = () => host().querySelector<HTMLElement>('[role="listbox"][aria-label^="Tactics"]');
    const option = (name: RegExp) =>
        [...host().querySelectorAll<HTMLElement>('[role="option"]')].find(o =>
            name.test(o.textContent ?? ''),
        );
    const rowLabels = () =>
        [...host().querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')].map(b =>
            (b.querySelector('.item-name') ?? b).textContent?.trim(),
        );
    return { store, fixture, host, key, click, listbox, option, rowLabels };
}

describe('ground menu — Party rows after the leader joined the list (#3111)', () => {
    it('lists the leader first, then the ally', () => {
        const view = render();
        view.key('Tab');
        view.click('Party');
        expect(view.rowLabels()).toEqual(['Squirtle (you)', 'Charmander']);
    });

    it('an ally still has Tactics and Switch (then Take); the leader has neither', () => {
        const view = render();
        view.key('Tab');
        view.click('Party');
        view.click('Charmander');
        expect(view.rowLabels()).toEqual(['Tactics', 'Switch to Charmander', 'Take a held item']);

        view.key('Backspace');
        view.click('Squirtle (you)');
        expect(view.rowLabels()).toEqual(['Take a held item']);
    });

    it('Enter on the second row is still Switch for an ally', () => {
        const view = render();
        const emit = vi.spyOn(EventBus, 'emit');
        view.key('Tab');
        view.click('Party');
        view.click('Charmander');
        view.key('ArrowDown');
        view.key('Enter');
        // Either the swap was asked for, or refused with its reason logged:
        // both prove row 1 is Switch, never Take.
        const asked = emit.mock.calls.some(([event]) => event === AppEvents.SWITCH_DUNGEON_LEADER);
        const refused = view.store
            .messages()
            .some(m => m.key.startsWith('story.party.switch.refuse.'));
        expect(asked || refused).toBe(true);
        expect(view.store.messages().some(m => m.key.startsWith('dungeon.log.item.take'))).toBe(
            false,
        );
        emit.mockRestore();
    });
});

describe('ground menu — Party → Tactics writes the order the AI reads', () => {
    it('"Wait there!" chosen in the listbox is the order the store now holds', async () => {
        const view = render();
        // Nothing ordered yet: the default is what the store hands the AI.
        expect(view.store.allyTacticFor(PARTNER)).toBe('together');

        view.key('Tab');
        view.click('Party');
        view.click('Charmander');
        view.click('Tactics');
        await view.fixture.whenStable();

        // A real single-select listbox, named for the ally it orders.
        const list = view.listbox();
        expect(list).not.toBeNull();
        expect(list!.getAttribute('aria-label')).toBe('Tactics for Charmander');
        // The cursor opens on the order the ally is already under.
        expect(view.option(/let's go together/i)!.getAttribute('aria-selected')).toBe('true');

        // What a pointer click delivers: the ngListbox pattern moves its
        // cursor on `pointerdown` (jsdom has no PointerEvent, and the pattern
        // only reads `button` and the modifiers), then the click chooses.
        const waitThere = view.option(/wait there/i)!;
        waitThere.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        waitThere.click();
        view.fixture.detectChanges();
        await view.fixture.whenStable();

        expect(waitThere.getAttribute('aria-selected')).toBe('true');
        expect(view.option(/let's go together/i)!.getAttribute('aria-selected')).toBe('false');
        expect(view.store.allyTacticFor(PARTNER)).toBe('wait-there');

        // Escape leaves the page with the order standing.
        view.key('Escape');
        expect(view.listbox()).toBeNull();
        expect(view.rowLabels()).toEqual(['Tactics', 'Switch to Charmander', 'Take a held item']);
        expect(view.store.allyTacticFor(PARTNER)).toBe('wait-there');
    });
});
