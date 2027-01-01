import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot, MoveSlotSnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { enNode } from '../../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../../testing/forme-move-cases';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { MOVE_BOX_LINES } from '../../../../shared/components/move-box/move-box.component';
import { MOVE_BOX_SIZE } from '../../../../shared/config/list-rows.config';

/**
 * The move box under the ground menu's move pages (doc 85 §3, BM-2): it
 * takes the info line's place on the leader's Moves and a partner's Moves,
 * follows the list's cursor on a key or a pad step (never hover alone), is
 * the cursor row's `aria-describedby`, and gives the info line back to the
 * rows past the moves (Link moves, Reorder moves). Over the REAL store and
 * the en pack.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

const PARTNER = 'roster-partner';

function snapshot(id: string, species: string, isPlayer: boolean, moveSlots: MoveSlotSnapshot[]): DungeonEntitySnapshot {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: isPlayer ? { x: 5, y: 5 } : { x: 6, y: 5 },
        direction: 'down',
        stats: createEntityStats(species, 5),
        moves: moveSlots.map(slot => slot.name),
        moveSlots,
        isPlayer,
        isAlly: !isPlayer,
    };
}

const LEADER: MoveSlotSnapshot[] = [
    { name: 'Thunderbolt', currentPp: 10, maxPp: 15, rankPoints: 32 },
    { name: 'Growl', currentPp: 20, maxPp: 20, rankPoints: 0 },
];
const ALLY: MoveSlotSnapshot[] = [
    { name: 'Ember', currentPp: 20, maxPp: 25, rankPoints: 50 },
    { name: 'Scratch', currentPp: 35, maxPp: 35, rankPoints: 0 },
];

async function render(team = [snapshot('player', 'Pikachu', true, LEADER), snapshot(PARTNER, 'Charmander', false, ALLY)]) {
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn() } },
            { provide: DungeonRunService, useValue: { isActive: () => false, isPit: () => false, isDojo: () => false } },
            { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
            { provide: TranslationService, useValue: translations },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.syncEntities(team);
    store.setPhase('player');
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    const host = () => fixture.nativeElement as HTMLElement;
    /** Render, then let the list's focus (a microtask) land and re-render. */
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        await Promise.resolve();
        fixture.detectChanges();
    };
    await settle();
    const focused = () => document.activeElement as HTMLElement | null;
    const box = () => host().querySelector<HTMLElement>('app-move-box.menu-info.move-box');
    /** The info line (a div), as opposed to the move box (app-move-box). */
    const info = () => host().querySelector<HTMLElement>('div.menu-info');
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    const click = async (label: string) => {
        const button = [...host().querySelectorAll('button')].find(b => b.textContent?.trim().startsWith(label));
        expect(button, label).toBeDefined();
        button!.click();
        await settle();
    };
    return {
        box,
        info,
        rows,
        focused,
        click,
        open: async () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await settle();
        },
        /** A key where the browser sends it: the focused element. */
        keyOnFocus: async (k: string) => {
            (focused() ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
            await settle();
        },
        press: async (action: string) => {
            pad.next({ type: 'down', action });
            await settle();
        },
    };
}

/** The box's move, and the row that names it as its description. */
function described(view: Awaited<ReturnType<typeof render>>) {
    const box = view.box();
    const id = box?.getAttribute('id') ?? null;
    return {
        move: box?.getAttribute('data-move') ?? null,
        describedRows: view.rows().filter(row => id && row.getAttribute('aria-describedby') === id),
    };
}

describe('the move box under the ground menu’s move pages (doc 85 §3)', () => {
    it('takes the info line’s place on the Moves page and shows the cursor row’s move', async () => {
        const view = await render();
        await view.open();
        await view.click('Moves');
        expect(view.info()).toBeNull();
        const box = view.box()!;
        expect(box.getAttribute('data-move')).toBe('Thunderbolt');
        expect(box.querySelector('[data-stat="pp"] .value')!.textContent!.trim()).toBe('10/15');
        expect(box.querySelector('.rank')!.textContent!.trim()).toMatch(/^Rank 2 \(32 \/ 50\)/);
        // The focused row, and only it, is described by the box.
        const { describedRows } = described(view);
        expect(describedRows).toEqual([view.focused()]);
    });

    it('follows a keyboard step and a pad step, and the described row moves with it', async () => {
        const view = await render();
        await view.open();
        await view.click('Moves');
        await view.keyOnFocus('ArrowDown');
        expect(described(view).move).toBe('Growl');
        expect(described(view).describedRows).toEqual([view.focused()]);
        expect(view.focused()!.querySelector('app-move-row .name')!.textContent!.trim()).toBe('Growl');
        await view.press('dungeonGroundMenuUp');
        expect(described(view).move).toBe('Thunderbolt');
        expect(described(view).describedRows).toEqual([view.focused()]);
    });

    it('gives the Link moves row the info line’s own text, and no row is described by a box that is gone', async () => {
        const view = await render();
        await view.open();
        await view.click('Moves');
        await view.press('dungeonGroundMenuDown');
        await view.press('dungeonGroundMenuDown');
        expect(view.focused()!.textContent!.trim()).toBe(translations.instant('story.moves.link.open'));
        expect(view.box()).toBeNull();
        // The link hint, then what a link costs (linkHint).
        expect(view.info()!.textContent!.trim().startsWith(translations.instant('story.moves.link.hint'))).toBe(true);
        expect(view.rows().some(row => row.hasAttribute('aria-describedby'))).toBe(false);
        // The slot keeps the move box's height, so the step does not resize the menu.
        expect(view.info()!.classList).toContain('move-box');
        expect(view.info()!.style.getPropertyValue('--move-box-lines')).toBe(String(MOVE_BOX_LINES[MOVE_BOX_SIZE]));
    });

    it('shows a partner’s move under its Moves page, with the page’s On / Off rule', async () => {
        const view = await render();
        await view.open();
        await view.click('Team');
        await view.click('Charmander');
        await view.click('Moves');
        const box = view.box()!;
        expect(box.getAttribute('data-move')).toBe('Ember');
        expect(box.querySelector('[data-stat="pp"] .value')!.textContent!.trim()).toBe('20/25');
        expect(box.querySelector('.rank')!.textContent!.trim()).toMatch(/^Rank 3 \(50 \/ 120\)/);
        expect(box.querySelector('.hint')!.textContent!.trim()).toBe(
            translations.instant('story.party.moves.hint', { name: 'Charmander' }),
        );
        await view.keyOnFocus('ArrowDown');
        expect(described(view).move).toBe('Scratch');
        expect(described(view).describedRows).toEqual([view.focused()]);
    });
});

describe.each(FORME_MOVES)('$move used by $forme (doc 109 §11)', ({ species, forme, move, type, plain }) => {
    const slots: MoveSlotSnapshot[] = [{ name: move, currentPp: 5, maxPp: 10 }, { name: 'Growl', currentPp: 20, maxPp: 20 }];
    const masked = (id: string, isPlayer: boolean) => ({ ...snapshot(id, species, isPlayer, slots), formeSpecies: forme });
    /** The row's badge, the type in its accessible name, and the box's chip: one answer. */
    const shown = (view: Awaited<ReturnType<typeof render>>) => {
        const row = view.rows().find(r => r.querySelector('app-move-row')?.getAttribute('data-move') === move)!;
        return [
            row.querySelector('app-type-icon')!.getAttribute('data-type'),
            row.getAttribute('aria-label')!.split(', ')[1],
            view.box()?.querySelector('app-type-chip')?.textContent?.trim(),
        ];
    };

    it('the leader’s Moves page and its box say the form’s type, and Link moves too', async () => {
        const view = await render([masked('player', true), snapshot(PARTNER, species, false, slots)]);
        await view.open();
        await view.click('Moves');
        expect(shown(view)).toEqual([type, type, type]);
        await view.click(translations.instant('story.moves.link.open'));
        expect(shown(view).slice(0, 2)).toEqual([type, type]);
    });

    it('a partner’s page goes by the partner’s own form, not the leader’s', async () => {
        const view = await render([snapshot('player', 'Pikachu', true, LEADER), masked(PARTNER, false)]);
        await view.open();
        await view.click('Team');
        await view.click(species);
        await view.click('Moves');
        expect(shown(view)).toEqual([type, type, type]);
        await view.click(translations.instant('story.moves.link.open'));
        expect(shown(view).slice(0, 2)).toEqual([type, type]);
    });

    it('a partner without the item keeps the move’s own type beside a leader who has it', async () => {
        const view = await render([masked('player', true), { ...snapshot(PARTNER, species, false, slots), nickname: 'Twin' }]);
        await view.open();
        await view.click('Team');
        await view.click('Twin');
        await view.click('Moves');
        expect(shown(view)).toEqual([plain, plain, plain]);
    });
});
