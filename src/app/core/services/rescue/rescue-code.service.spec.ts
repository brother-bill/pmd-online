import { TestBed } from '@angular/core/testing';
import { RescueCodeService, dexNoForSpecies } from './rescue-code.service';
import { RESCUE_REWARD_RP, rescueCodeFrom, rescueJobIdFrom } from './rescue.service';
import { DatabaseService } from '../database/database.service';
import type { PmdRunState } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { encodeRescueCode } from '../../../shared/lib/rescue-code/rescue-code';
import type { Mission } from '@singularity/pmd-contracts';

/**
 * The offline rescue loop (doc 16 tier 3): mint an SOS, take it on from a
 * second save, hand back an all-clear, bring the team home — with no board,
 * no account and no server anywhere in it.
 */

const MT_THUNDER = getDungeonById('mt-thunder')!;

function runState(overrides: Partial<PmdRunState> = {}): PmdRunState {
    return {
        id: MT_THUNDER.id,
        dungeonId: MT_THUNDER.id,
        runSeed: 0x13572468,
        floorNumber: 4,
        belly: 60,
        inventory: [{ itemKey: 'oran_berry', count: 2 }],
        status: 'awaiting-rescue',
        updatedAt: '2026-09-21T00:00:00.000Z',
        ...overrides,
    };
}

/** A save with a run parked, missions accepted, and a progress row. */
function harness(seed: { states?: PmdRunState[]; unlocked?: number } = {}) {
    const states = [...(seed.states ?? [])];
    const missions: Mission[] = [];
    let acceptResult: 'accepted' | 'full' | 'duplicate' | 'expedition' = 'accepted';

    const db = {
        listRunStates: async () => states.map(s => ({ ...s })),
        getProgress: async () => ({ highestUnlockedIndex: seed.unlocked ?? 104 }),
        saveRunState: async (state: Omit<PmdRunState, 'id' | 'updatedAt'>) => {
            const next = { ...state, id: state.dungeonId, updatedAt: 'now' } as PmdRunState;
            const at = states.findIndex(s => s.dungeonId === state.dungeonId);
            if (at >= 0) states[at] = next;
            else states.push(next);
        },
    };
    const save = {
        acceptMission: async (mission: Mission) => {
            if (acceptResult === 'accepted') missions.push(mission);
            return acceptResult;
        },
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            RescueCodeService,
            { provide: DatabaseService, useValue: db },
            { provide: SaveService, useValue: save },
        ],
    });
    return {
        codes: TestBed.inject(RescueCodeService),
        states,
        missions,
        refuseWith: (result: typeof acceptResult) => (acceptResult = result),
    };
}

describe('SOS codes', () => {
    it('mints a code for a frozen run and reads it back whole', () => {
        const { codes } = harness();
        const code = codes.sosCodeFor(runState(), 'Lucario')!;
        const reading = codes.read(code);
        expect(reading.ok).toBe(true);
        if (!reading.ok) return;
        expect(reading.code.kind).toBe('sos');
        expect(reading.dungeon.id).toBe(MT_THUNDER.id);
        expect(reading.code.floor).toBe(4);
        expect(reading.seed).toBe(0x13572468);
        expect(reading.speciesName).toBe('Lucario');
        expect(reading.pretty).toMatch(/^[^-]{5}-[^-]{5}-[^-]{5}-[^-]{5}$/);
    });

    it('survives a leader with no species on file', () => {
        const { codes } = harness();
        const reading = codes.read(codes.sosCodeFor(runState(), null)!);
        expect(reading.ok && reading.speciesName).toBeNull();
    });

    it('refuses a dungeon a code cannot name (the pit, a bout)', () => {
        const { codes } = harness();
        expect(codes.sosCodeFor(runState({ dungeonId: 'the-pit' }))).toBeNull();
    });

    it('clamps a boss-floor collapse onto a floor that exists', () => {
        const { codes } = harness();
        // Tiny Woods is five floors; a collapse on the boss floor reports 6.
        const code = codes.sosCodeFor(
            runState({ dungeonId: 'tiny-woods', floorNumber: 99 }),
            'Bidoof',
        )!;
        const reading = codes.read(code);
        expect(reading.ok && reading.code.floor).toBe(6);
    });
});

describe('taking on a rescue from a code', () => {
    function sos(overrides: Partial<PmdRunState> = {}, species = 'Lucario') {
        const { codes } = harness();
        return codes.sosCodeFor(runState(overrides), species)!;
    }

    it('accepts as a mission whose id IS the code', async () => {
        const code = sos();
        const kit = harness();
        const reading = kit.codes.read(code);
        expect(reading.ok).toBe(true);
        if (!reading.ok) return;

        expect(await kit.codes.acceptSosCode(reading)).toBe('accepted');
        const mission = kit.missions[0];
        expect(rescueCodeFrom(mission.id)).toBe(reading.normalized);
        // …and is NOT mistaken for a board job, which has a numeric id
        expect(rescueJobIdFrom(mission.id)).toBeNull();
        expect(mission.kind).toBe('player-rescue');
        expect(mission.type).toBe('rescue');
        expect(mission.dungeonId).toBe(MT_THUNDER.id);
        expect(mission.target).toBe('Lucario');
        expect(mission.reward.rp).toBe(RESCUE_REWARD_RP);
        // Paid the same ladder a board rescue pays
        expect(mission.reward.item).toBeTruthy();
        // The thank-you only exists on the board path — nothing to settle here
        expect(mission.reward.bonusItem).toBeUndefined();
    });

    it('puts the marker on a floor the mission contract can hold', async () => {
        const code = sos({ dungeonId: 'sky-tower', floorNumber: 17 }, 'Rayquaza');
        const kit = harness();
        const reading = kit.codes.read(code);
        if (!reading.ok) throw new Error('unreadable');
        await kit.codes.acceptSosCode(reading);
        expect(kit.missions[0].targetFloor).toBe(5);
    });

    it('will not send you somewhere you have not unlocked', async () => {
        const code = sos();
        const kit = harness({ unlocked: 1 });
        const reading = kit.codes.read(code);
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('locked');
        expect(kit.missions).toHaveLength(0);
    });

    it('will not let you rescue yourself', async () => {
        const frozen = runState();
        const kit = harness({ states: [frozen] });
        const code = kit.codes.sosCodeFor(frozen, 'Lucario')!;
        const reading = kit.codes.read(code);
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('own-run');
    });

    it('passes the save layer’s own refusals straight through', async () => {
        const code = sos();
        const kit = harness();
        kit.refuseWith('full');
        const reading = kit.codes.read(code);
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('full');
    });

    it('refuses an all-clear code offered as a job', async () => {
        const kit = harness();
        const aok = encodeRescueCode({
            kind: 'a-ok',
            dungeonIndex: MT_THUNDER.index,
            floor: 4,
            seed: 1,
        });
        const reading = kit.codes.read(aok);
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('wrong-kind');
    });
});

describe('the all-clear brings the team home', () => {
    it('thaws the exact run the code names', async () => {
        const frozen = runState({ rescueCode: 'X'.repeat(20), rescueJobId: null });
        const kit = harness({ states: [frozen] });
        const sos = kit.codes.read(kit.codes.sosCodeFor(frozen, 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');

        // The rescuer's client mints the reply from the SOS it took on
        const aok = kit.codes.aokCodeFor(sos.code, 'Pikachu')!;
        const reading = kit.codes.read(aok);
        if (!reading.ok) throw new Error('unreadable');
        expect(reading.code.kind).toBe('a-ok');
        expect(reading.speciesName).toBe('Pikachu');

        expect(await kit.codes.redeemAokCode(reading)).toBe('revived');
        const revived = kit.states.find(s => s.dungeonId === MT_THUNDER.id)!;
        expect(revived.status).toBe('active');
        // Everything the run was carrying survives the thaw
        expect(revived.inventory).toEqual(frozen.inventory);
        expect(revived.floorNumber).toBe(frozen.floorNumber);
        expect(revived.runSeed).toBe(frozen.runSeed);
    });

    it('does not thaw a run from a different seed', async () => {
        const kit = harness({ states: [runState()] });
        const stranger = kit.codes.read(
            encodeRescueCode({
                kind: 'a-ok',
                dungeonIndex: MT_THUNDER.index,
                floor: 4,
                seed: 999,
            }),
        );
        if (!stranger.ok) throw new Error('unreadable');
        expect(await kit.codes.redeemAokCode(stranger)).toBe('no-match');
        expect(kit.states[0].status).toBe('awaiting-rescue');
    });

    it('does not thaw a run that is merely parked', async () => {
        const kit = harness({ states: [runState({ status: 'active' })] });
        const sos = kit.codes.read(kit.codes.sosCodeFor(runState(), 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');
        const aok = kit.codes.read(kit.codes.aokCodeFor(sos.code, 'Pikachu')!);
        if (!aok.ok) throw new Error('unreadable');
        expect(await kit.codes.redeemAokCode(aok)).toBe('no-match');
    });

    it('refuses an SOS code offered as an all-clear', async () => {
        const kit = harness({ states: [runState()] });
        const sos = kit.codes.read(kit.codes.sosCodeFor(runState(), 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');
        expect(await kit.codes.redeemAokCode(sos)).toBe('wrong-kind');
    });
});

describe('the outbox of codes still to send', () => {
    it('keeps them across reads and forgets them when sent', () => {
        const { codes } = harness();
        codes.rememberAok({ code: 'A'.repeat(20), dungeonId: 'mt-thunder', floor: 4, rescued: 'Lucario' });
        codes.rememberAok({ code: 'B'.repeat(20), dungeonId: 'tiny-woods', floor: 2, rescued: null });
        expect(codes.outbox().map(e => e.code)).toEqual(['B'.repeat(20), 'A'.repeat(20)]);
        codes.forgetAok('B'.repeat(20));
        expect(codes.outbox().map(e => e.code)).toEqual(['A'.repeat(20)]);
    });

    it('never doubles an entry', () => {
        const { codes } = harness();
        const entry = { code: 'C'.repeat(20), dungeonId: 'mt-thunder', floor: 1, rescued: null };
        codes.rememberAok(entry);
        codes.rememberAok(entry);
        expect(codes.outbox()).toHaveLength(1);
    });
});

describe('species numbers', () => {
    it('maps names to national dex numbers and back through a code', () => {
        expect(dexNoForSpecies('Pikachu')).toBe(25);
        expect(dexNoForSpecies('Lucario')).toBe(448);
        expect(dexNoForSpecies('Not A Pokemon')).toBe(0);
        expect(dexNoForSpecies(null)).toBe(0);

        const { codes } = harness();
        for (const name of ['Bulbasaur', 'Celebi', 'Rayquaza', 'Zacian', 'Miraidon']) {
            const code = codes.sosCodeFor(runState(), name)!;
            const reading = codes.read(code);
            expect(reading.ok && reading.speciesName).toBe(name);
        }
    });
});
