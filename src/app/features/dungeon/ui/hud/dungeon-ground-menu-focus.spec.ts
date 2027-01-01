import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { PartyStatusDialogComponent } from '../../../multiplayer/ui/dialog/party-status-dialog/party-status-dialog.component';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The ground menu's cursor IS DOM focus (2026-11-01 consolidation audit).
 *
 * The menu used to draw its own `.selected` row and never move focus, the
 * bug class the Colosseum HUD shipped with on 2026-10-26: whatever a player
 * sees as the cursor, a screen reader and the global focus ring
 * (styles.scss) never saw. Every list page is now one `lib-game-menu`, and
 * the bag's cursor list hands focus to its cursor row, so the cursor row is
 * `document.activeElement` on every page, after every input: the open, a pad
 * step, a key on the row, the way back from a submenu.
 *
 * Driven like the other ground-menu specs: pad actions on the pad stream,
 * keys either on the document (Tab, which opens the menu) or on the focused
 * row, which is where a browser sends them.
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

async function render(opts: { coop?: boolean } = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    const dialogs = { hasOpenDialogs: () => false, handledPadPress: () => false, open: vi.fn() };
    // Solo, the Team page lists no online teammates; in a co-op party it
    // lists one, then Connection.
    const peers = opts.coop ? [{ peerId: 'p1', name: 'Mira', species: 'Eevee' }] : [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: dialogs },
            { provide: DungeonRunService, useValue: { isActive: () => false, isPit: () => false, isDojo: () => false } },
            { provide: PARTY_ROSTER, useValue: { isActive: () => !!opts.coop, peers: () => peers } },
            { provide: TranslationService, useValue: translations },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.syncEntities([
        snapshot('player', 'Squirtle', { x: 5, y: 5 }, { isPlayer: true }),
        snapshot(PARTNER, 'Charmander', { x: 6, y: 5 }, { isAlly: true }),
    ]);
    store.setPhase('player');
    store.addToInventory('oran_berry', 1);
    store.addToInventory('pecha_berry', 1);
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
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    const bagRows = () => [...host().querySelectorAll<HTMLElement>('.menu-scroll .item-entry')];
    const focused = () => document.activeElement as HTMLElement | null;
    const label = (row: HTMLElement | null) =>
        (row?.querySelector('.item-name') ?? row)?.textContent?.trim();
    return {
        store,
        submitAction,
        dialogs,
        rows,
        info: () => host().querySelector('.menu-info')?.textContent?.trim(),
        bagRows,
        focused,
        label,
        settle,
        /** A key where the browser sends it: the focused element. */
        keyOnFocus: async (k: string) => {
            (focused() ?? document.body).dispatchEvent(
                new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
            );
            await settle();
        },
        open: async () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await settle();
        },
        press: async (action: string, times = 1) => {
            for (let i = 0; i < times; i++) pad.next({ type: 'down', action });
            await settle();
        },
    };
}

describe('ground menu — the cursor row holds DOM focus', () => {
    it('opens with focus on the first row, the cursor', async () => {
        const view = await render();
        await view.open();
        expect(view.focused()).toBe(view.rows()[0]);
        expect(view.rows()[0].classList).toContain('active');
        expect(view.label(view.focused())).toBe('Moves');
    });

    it('moves focus with every pad step', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown', 3);
        expect(view.label(view.focused())).toBe('Wiki');
        await view.press('dungeonGroundMenuUp');
        expect(view.label(view.focused())).toBe('Team');
    });

    it('a key on the focused row steps the listbox once, not twice', async () => {
        const view = await render();
        await view.open();
        await view.keyOnFocus('ArrowDown');
        expect(view.label(view.focused())).toBe('Items');
        await view.keyOnFocus('ArrowDown');
        expect(view.label(view.focused())).toBe('Team');
    });

    it('left and right on a list page step nothing (they only ever turn the bag)', async () => {
        const view = await render();
        await view.open();
        await view.keyOnFocus('ArrowRight');
        await view.keyOnFocus('ArrowLeft');
        await view.press('dungeonGroundMenuRight');
        expect(view.label(view.focused())).toBe('Moves');
    });

    it('Enter on the focused row is the row’s own click: the menu does not run it a second time', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown', 2);
        // jsdom synthesises no click from a keydown, so a page change here
        // could only have come from the menu's own document handler.
        await view.keyOnFocus('Enter');
        expect(view.label(view.focused())).toBe('Team');
        view.focused()!.click();
        await view.settle();
        expect(view.rows().map(row => view.label(row))).toEqual(['Squirtle (you)', 'Charmander', 'New recruits']);
    });

    // Owner, 2026-11-06: Space did nothing here while Enter worked, because
    // the listbox's typeahead cancelled the Space keydown, and a browser
    // does not click a button whose Space keydown was cancelled.
    it('Space on the focused row presses it, by the browser\'s own rule, as Enter does', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown', 2);
        expect(view.label(view.focused())).toBe('Team');
        expect(pressActivationKey(view.focused()!, ' ')).toBe(true);
        await view.settle();
        expect(view.rows().map(row => view.label(row))).toEqual(['Squirtle (you)', 'Charmander', 'New recruits']);
        await view.press('dungeonGroundMenuBack');
        expect(pressActivationKey(view.focused()!, 'Enter')).toBe(true);
        await view.settle();
        expect(view.rows().map(row => view.label(row))).toEqual(['Squirtle (you)', 'Charmander', 'New recruits']);
    });

    it('back from a submenu restores focus to the row it came from, and the next key steps from there', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown', 2);
        expect(view.label(view.focused())).toBe('Team');
        await view.press('dungeonGroundMenuConfirm');
        expect(view.label(view.focused())).toBe('Squirtle (you)');
        await view.press('dungeonGroundMenuBack');
        expect(view.label(view.focused())).toBe('Team');
        await view.keyOnFocus('ArrowDown');
        expect(view.label(view.focused())).toBe('Wiki');
    });

    // Owner, 2026-12-17 (#6942): Co-op is the Team page's last row,
    // Connection, and the pad and keyboard reach it as they reach a member.
    it('in a co-op party, the pad steps past the members to Connection, and confirm opens the party status screen', async () => {
        const view = await render({ coop: true });
        await view.open();
        await view.press('dungeonGroundMenuDown', 2);
        await view.press('dungeonGroundMenuConfirm'); // Team
        expect(view.rows().map(row => view.label(row))).toEqual([
            'Squirtle (you)',
            'Charmander',
            'Mira (Eevee)',
            'New recruits',
            'Connection',
        ]);
        expect(view.info()).toBe(enNode('story.party.menu.hint'));
        await view.press('dungeonGroundMenuDown', 4);
        expect(view.label(view.focused())).toBe('Connection');
        expect(view.focused()).toBe(view.rows().at(-1));
        expect(view.info()).toBe(enNode('dungeon.hud.party.connection_hint'));
        await view.press('dungeonGroundMenuConfirm');
        expect(view.dialogs.open).toHaveBeenCalledOnce();
        expect(view.dialogs.open.mock.calls[0][0]).toBe(PartyStatusDialogComponent);
    });

    for (const key of ['Enter', ' '] as const) {
        it(`in a co-op party, the keyboard reaches Connection and ${key === ' ' ? 'Space' : key} presses it`, async () => {
            const view = await render({ coop: true });
            await view.open();
            await view.keyOnFocus('ArrowDown');
            await view.keyOnFocus('ArrowDown');
            expect(pressActivationKey(view.focused()!, 'Enter')).toBe(true); // Team
            await view.settle();
            for (let i = 0; i < 4; i++) await view.keyOnFocus('ArrowDown');
            expect(view.label(view.focused())).toBe('Connection');
            expect(pressActivationKey(view.focused()!, key)).toBe(true);
            await view.settle();
            expect(view.dialogs.open).toHaveBeenCalledOnce();
            expect(view.dialogs.open.mock.calls[0][0]).toBe(PartyStatusDialogComponent);
        });
    }

    it('on Tactics, a pad step moves focus AND the standing order (the radio read)', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown', 2);
        await view.press('dungeonGroundMenuConfirm'); // Team
        await view.press('dungeonGroundMenuDown');
        await view.press('dungeonGroundMenuConfirm'); // Charmander
        await view.press('dungeonGroundMenuDown'); // past Status
        await view.press('dungeonGroundMenuConfirm'); // Tactics
        const before = view.store.allyTacticFor(PARTNER);
        const start = view.rows().indexOf(view.focused()!);
        expect(view.focused()!.getAttribute('aria-selected')).toBe('true');

        await view.press('dungeonGroundMenuDown');
        expect(view.rows().indexOf(view.focused()!)).toBe(start + 1);
        expect(view.focused()!.getAttribute('aria-selected')).toBe('true');
        expect(view.store.allyTacticFor(PARTNER)).not.toBe(before);
    });

    it('the bag hands focus to its cursor row, on entry and after a step', async () => {
        const view = await render();
        await view.open();
        await view.press('dungeonGroundMenuDown');
        await view.press('dungeonGroundMenuConfirm'); // Items
        expect(view.focused()).toBe(view.bagRows()[0]);
        await view.press('dungeonGroundMenuDown');
        expect(view.focused()).toBe(view.bagRows()[1]);
        expect(view.focused()!.getAttribute('aria-current')).toBe('true');
    });
});
