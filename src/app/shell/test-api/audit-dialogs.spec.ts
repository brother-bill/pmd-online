import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';
import { AUDIT_DIALOGS, SAMPLE_CREDITS_ROLL, SAMPLE_MOVE_REPLACE, SAMPLE_PIT_TUTOR, SAMPLE_RUN_RESULTS, isAuditDialog, sampleCafeLobbyData } from './audit-dialogs';
import { CREDITS_ROLL_DIALOG } from '../../core/dialogs/credits-roll.dialog';
import { MOVE_REPLACE_DIALOG } from '../../core/dialogs/move-replace.dialog';
import { ExpeditionResultsDialogComponent } from '../../features/dungeon/ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { PitMovesDialogComponent } from '../../features/dungeon/ui/dialog/pit-moves-dialog/pit-moves-dialog.component';
import { PitTutorDialogComponent } from '../../features/dungeon/ui/dialog/pit-tutor-dialog/pit-tutor-dialog.component';
import { MoveRelearnerDialogComponent } from '../../features/town/ui/dialog/move-relearner-dialog/move-relearner-dialog.component';
import { RestaurantLobbyDialogComponent } from '../../features/restaurant/ui/restaurant-lobby/restaurant-lobby-dialog.component';
import { STORY_DIALOG_BACKDROP } from '../../features/dungeon/scenes/story-dialog-backdrop';
import { DEFAULT_BLUEPRINT_ID } from '../../features/restaurant/config/restaurant/blueprints';
import { DEFAULT_PALETTE_DUNGEON } from '../../features/restaurant/scenes/restaurant-map';
import { getItemDef } from '../../shared/config/item-registry';

/** `__pmdTestApi.openAuditDialog`: the phone audit's dialogs no station opens. */
interface AuditHooks {
    openAuditDialog(name: string): boolean;
}

const testWindow = window as unknown as { __pmdTestApi?: AuditHooks };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

function install(fields: Record<string, unknown>): AuditHooks {
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, { installEventLogs: vi.fn().mockResolvedValue(undefined), ...fields });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return api;
}

function hooks() {
    const dialogs = { open: vi.fn(), openDialog: vi.fn() };
    const worldMap = { openGate: vi.fn().mockResolvedValue(undefined) };
    const handbook = { openJournal: vi.fn().mockResolvedValue(undefined) };
    return { dialogs, worldMap, handbook, api: install({ dialogs, worldMap, handbook }) };
}

describe('__pmdTestApi.openAuditDialog', () => {
    it('opens Set Out through the gate door, so the gate knows it is up', () => {
        const { api, worldMap, dialogs } = hooks();
        expect(api.openAuditDialog('setout')).toBe(true);
        expect(worldMap.openGate).toHaveBeenCalledTimes(1);
        expect(dialogs.open).not.toHaveBeenCalled();
    });

    it('opens the run results over the dungeon\'s transparent backdrop, with the tallest recap', () => {
        const { api, dialogs } = hooks();
        expect(api.openAuditDialog('results')).toBe(true);
        expect(dialogs.open).toHaveBeenCalledWith(ExpeditionResultsDialogComponent, {
            data: SAMPLE_RUN_RESULTS,
            ...STORY_DIALOG_BACKDROP,
        });
    });

    it('opens the chef\'s table solo, on the café\'s default room and palette', () => {
        const { api, dialogs } = hooks();
        expect(api.openAuditDialog('cafe')).toBe(true);
        expect(dialogs.open).toHaveBeenCalledWith(RestaurantLobbyDialogComponent, {
            data: { selfSpecies: '0001', blueprintId: DEFAULT_BLUEPRINT_ID, palette: DEFAULT_PALETTE_DUNGEON },
        });
        expect(sampleCafeLobbyData('0004').selfSpecies).toBe('0004');
    });

    it('opens the handbook through its door, as the menus do', () => {
        const { api, handbook, dialogs } = hooks();
        expect(api.openAuditDialog('wiki')).toBe(true);
        expect(handbook.openJournal).toHaveBeenCalledWith();
        expect(dialogs.open).not.toHaveBeenCalled();
    });

    it('opens the credits roll by its key, with a save that finished two acts and answered every vow', () => {
        const { api, dialogs } = hooks();
        expect(api.openAuditDialog('credits')).toBe(true);
        expect(dialogs.openDialog).toHaveBeenCalledWith(CREDITS_ROLL_DIALOG, { data: SAMPLE_CREDITS_ROLL });
        expect(SAMPLE_CREDITS_ROLL.acts.map(act => act.stills.length)).toEqual([3, 3]);
        expect(SAMPLE_CREDITS_ROLL.vows.map(vow => vow.ordinal)).toEqual([1, 2, 3]);
    });

    it('opens the keep-4 prompt by its key, over a full set of four', () => {
        const { api, dialogs } = hooks();
        expect(api.openAuditDialog('move-replace')).toBe(true);
        expect(dialogs.openDialog).toHaveBeenCalledWith(MOVE_REPLACE_DIALOG, { data: SAMPLE_MOVE_REPLACE });
        expect(SAMPLE_MOVE_REPLACE.currentMoves).toHaveLength(4);
    });

    it('opens the three move lists no station opens, the tutor over a stock of short and long names', () => {
        const { api, dialogs } = hooks();
        for (const name of ['relearner', 'pit-tutor', 'pit-moves']) expect(api.openAuditDialog(name), name).toBe(true);
        expect(dialogs.open).toHaveBeenCalledWith(MoveRelearnerDialogComponent);
        expect(dialogs.open).toHaveBeenCalledWith(PitTutorDialogComponent, { data: SAMPLE_PIT_TUTOR });
        expect(dialogs.open).toHaveBeenCalledWith(PitMovesDialogComponent);
        expect(SAMPLE_PIT_TUTOR.members[0].moves).toHaveLength(4);
    });

    it('is false for a name it does not know, and opens nothing', () => {
        const { api, dialogs, worldMap, handbook } = hooks();
        expect(api.openAuditDialog('shop')).toBe(false);
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(worldMap.openGate).not.toHaveBeenCalled();
        expect(handbook.openJournal).not.toHaveBeenCalled();
        expect(AUDIT_DIALOGS.every(isAuditDialog)).toBe(true);
        expect(isAuditDialog(undefined)).toBe(false);
    });

    it('fills the recap from real items, so every line renders a name', () => {
        const items = [
            SAMPLE_RUN_RESULTS.clearItem,
            SAMPLE_RUN_RESULTS.bossDrop,
            ...(SAMPLE_RUN_RESULTS.haul ?? []),
            ...SAMPLE_RUN_RESULTS.lootBanked,
        ].map(entry => entry?.itemId);
        const held = (SAMPLE_RUN_RESULTS.party ?? []).map(member => member.heldItem);
        for (const id of [...items, ...held].filter((value): value is string => typeof value === 'string')) {
            expect(getItemDef(id), id).toBeDefined();
        }
        expect(SAMPLE_RUN_RESULTS.party).toHaveLength(4);
    });
});
