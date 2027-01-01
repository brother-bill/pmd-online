import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService, type PmdRunState } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { RescueOfferEscrowService } from '../../../../core/services/save/rescue-offer-escrow.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { LayoutSeedService } from '../../../dungeon/services/layout-seed.service';
import { RescueCodeService } from '../../../dungeon/services/rescue-code.service';
import { RescueService, type RescueJob } from '../../../dungeon/services/rescue.service';

/**
 * An all-clear for an SOS that is also on the board takes the board's job
 * down first and thaws the run after (`RescueCodeService.redeemBoardSos`).
 * Cut short in between (the answer lost, the page closed), the square read
 * the job as withdrawn, and a team its friend had brought home lost half its
 * bag and the wallet it held.
 */

const CRATER = getDungeonById('deep-dark-crater')!;

function game(over: Partial<PmdRunState> = {}) {
    let row = {
        id: CRATER.id, dungeonId: CRATER.id, runSeed: 42, floorNumber: 4, belly: 0,
        inventory: [{ itemKey: 'oran_berry', count: 4 }], status: 'awaiting-rescue', rescueJobId: 7,
        rescueCode: 'X'.repeat(20), collapseSettlementId: 'settle-1', walletAtCollapse: 200,
        updatedAt: '2026-12-29T00:00:00.000Z', ...over,
    } as PmdRunState;
    const flags: Record<string, boolean> = {};
    let onBoard: RescueJob['status'] = 'open';
    const server = { answers: true, cancels: true };
    const db = {
        listRunStates: async () => [{ ...row }],
        saveRunState: vi.fn(async (next: PmdRunState) => { row = { ...next, id: next.dungeonId, updatedAt: 'now' }; }),
    };
    const save = {
        holdSosWallets: async () => undefined,
        getStoryFlag: async (flag: string) => flags[flag] === true,
        setStoryFlag: async (flag: string) => void (flags[flag] = true),
        settleFrozenCollapse: vi.fn(async () => true),
    };
    const rescue = {
        cancel: async () => {
            if (server.cancels) onBoard = 'cancelled';
            return server.answers ? { id: 7, status: onBoard } as RescueJob : null;
        },
        listMine: async () => [{ id: 7, status: onBoard } as RescueJob],
    };
    const rescueOffers = {
        setOffer: vi.fn(async () => { row = { ...row, rescueRewardItem: null }; return 'offered'; }),
    };
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: db },
        { provide: SaveService, useValue: save },
        { provide: RescueService, useValue: rescue },
        { provide: RescueOfferEscrowService, useValue: rescueOffers },
        { provide: PmdAuthService, useValue: { accountVersion: 1 } },
        // Read by the codes' other halves: taking a rescue on, starting a shared run
        ...[ProgressService, DungeonRunService, SceneService, DialogService, LayoutSeedService].map(provide => ({ provide, useValue: {} })),
    ] });
    const rescueCodes = TestBed.inject(RescueCodeService);
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 1, auth: { accountVersion: 1 }, scene: { isActive: () => true },
        db, save, rescue, rescueCodes, gatheringLine: { during: (work: Promise<unknown>) => work },
        dialogService: { confirm: async () => true },
        trans: { instant: (key: string) => key },
    }) as unknown as HubWorldScene;
    const redeem = () => {
        const sos = rescueCodes.read(rescueCodes.sosCodeFor(row, 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');
        const aok = rescueCodes.read(rescueCodes.aokCodeFor(sos.code, 'Pikachu')!);
        if (!aok.ok) throw new Error('unreadable');
        return rescueCodes.redeemAokCode(aok);
    };
    return {
        redeem, server, db, save, rescueOffers, row: () => row,
        /** What the square makes of the SOS on the next visit. */
        nextVisit: () => HubWorldScene.prototype['resolveRescueStatus'].call(hub, row),
        expire: () => { onBoard = 'expired'; },
    };
}

describe('an all-clear cut short after the board took the SOS down', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('the answer is lost: the next visit brings the team home, bag and wallet', async () => {
        const at = game({ rescueRewardItem: 'joy_seed' });
        at.server.answers = false;
        expect(await at.redeem()).toBe('board-unreachable');
        expect(at.row().status).toBe('awaiting-rescue');
        expect(await at.nextVisit()).toBe('revived');
        expect(at.save.settleFrozenCollapse).not.toHaveBeenCalled();
        expect(at.row()).toMatchObject({ status: 'active', rescueJobId: null, rescueRewardItem: null, walletAtCollapse: 200,
            rescueCode: 'X'.repeat(20), inventory: [{ itemKey: 'oran_berry', count: 4 }] });
        expect(at.rescueOffers.setOffer).toHaveBeenCalledOnce();
    });

    it('the page closes before the thaw is written: the same', async () => {
        const at = game();
        at.db.saveRunState.mockRejectedValueOnce(new Error('closed'));
        await expect(at.redeem()).rejects.toThrow('closed');
        expect(await at.nextVisit()).toBe('revived');
        expect(at.save.settleFrozenCollapse).not.toHaveBeenCalled();
        expect(at.row().status).toBe('active');
    });

    it('the request never arrived and the SOS ran out since: the all-clear still counts', async () => {
        const at = game();
        Object.assign(at.server, { answers: false, cancels: false });
        expect(await at.redeem()).toBe('board-unreachable');
        expect(await at.nextVisit()).toBe('waiting');
        at.expire();
        expect(await at.nextVisit()).toBe('revived');
        expect(at.save.settleFrozenCollapse).not.toHaveBeenCalled();
    });

    it('its offer cannot come back yet: the run waits, and is never settled', async () => {
        const at = game({ rescueRewardItem: 'joy_seed' });
        at.server.answers = false;
        await at.redeem();
        at.rescueOffers.setOffer.mockResolvedValueOnce('not-owned');
        expect(await at.nextVisit()).toBe('waiting');
        expect(at.save.settleFrozenCollapse).not.toHaveBeenCalled();
        expect(at.row()).toMatchObject({ status: 'awaiting-rescue', rescueRewardItem: 'joy_seed' });
    });

    it('without an all-clear, a withdrawn SOS is settled as before', async () => {
        const at = game();
        at.expire();
        expect(await at.nextVisit()).toBe('expired');
        expect(at.save.settleFrozenCollapse).toHaveBeenCalledOnce();
    });
});
