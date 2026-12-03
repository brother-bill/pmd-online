import type { ExpeditionResultsData } from '../../features/dungeon/ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import type { RestaurantLobbyDialogData } from '../../features/restaurant/ui/restaurant-lobby/restaurant-lobby-dialog.component';
import { DEFAULT_BLUEPRINT_ID } from '../../features/restaurant/config/restaurant/blueprints';
import { DEFAULT_PALETTE_DUNGEON } from '../../features/restaurant/scenes/restaurant-map';

/**
 * The dialogs of the owner's phone audit (2026-12-01) that no station opens:
 * `__pmdTestApi.openAuditDialog(name)` puts each up over whatever scene is
 * standing, with the component, data and options its owner opens it with,
 * so `dialog-phone-fill.spec.ts` measures them without playing to them.
 *
 * - `setout`: Set Out Exploring, through `WorldMapService.openGate` (the
 *   square's gate door, so `isOpen` holds while it is up).
 * - `results`: the dungeon's end-of-run recap, `ExpeditionResultsDialogComponent`,
 *   over the same transparent backdrop, with `SAMPLE_RUN_RESULTS` (every
 *   line it can show, and a full team, so it is as tall as it gets).
 * - `cafe`: the chef's table, `RestaurantLobbyDialogComponent`, solo, on the
 *   café's default room and palette (`sampleCafeLobbyData`).
 * - `wiki`: the handbook reader, `HANDBOOK.openJournal` (the journal dialog
 *   over the live scene, as the menus open it).
 */
export const AUDIT_DIALOGS = ['setout', 'results', 'cafe', 'wiki'] as const;
export type AuditDialog = (typeof AUDIT_DIALOGS)[number];

export function isAuditDialog(name: unknown): name is AuditDialog {
    return typeof name === 'string' && (AUDIT_DIALOGS as readonly string[]).includes(name);
}

/** A first clear with every reward line and a team of four: the recap at its tallest. */
export const SAMPLE_RUN_RESULTS: ExpeditionResultsData = {
    dungeonName: 'Tiny Woods',
    outcome: 'clear',
    firstClear: true,
    moneyEarned: 420,
    rpEarned: 30,
    clearItem: { itemId: 'oran_berry', qty: 2 },
    bossDrop: { itemId: 'apple_red', qty: 1 },
    haul: [{ itemId: 'wood', qty: 3 }],
    moneyLost: 0,
    lootBanked: [
        { itemId: 'oran_berry', qty: 3 },
        { itemId: 'apple_red', qty: 2 },
    ],
    lootLostQty: 0,
    rescuesCompleted: 1,
    missionsCompleted: [
        { key: 'story.results.mission.rescue', params: { target: 'Caterpie', client: 'Metapod' } },
        { key: 'story.results.mission.find-item', params: { target: 'Oran Berry', client: 'Shellos' } },
    ],
    party: ['Bulbasaur', 'Charmander', 'Squirtle', 'Pikachu'].map((species, i) => ({
        species,
        level: 8 + i,
        hp: 20 + i,
        maxHp: 26 + i,
        heldItem: i === 0 ? 'oran_berry' : null,
        stats: { atk: 12 + i, spAtk: 13, def: 11, spDef: 12, speed: 10 + i },
        boostedKeys: i === 0 ? ['atk'] : [],
    })),
};

/** The chef's table as the café opens it on its default room, solo. */
export function sampleCafeLobbyData(selfSpecies: string): RestaurantLobbyDialogData {
    return { selfSpecies, blueprintId: DEFAULT_BLUEPRINT_ID, palette: DEFAULT_PALETTE_DUNGEON };
}
