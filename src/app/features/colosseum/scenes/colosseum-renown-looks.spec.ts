import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { TestBed } from '@angular/core/testing';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ArmyMember } from '../lib/colosseum-army';
import { COLOSSEUM_RENOWN_KEY, RENOWN_FLAG_COLORS, RENOWN_FLAG_TINTS, writeRenown, type RenownRecord } from '../lib/colosseum-renown';
import { ColosseumRenownService } from '../services/colosseum-renown.service';
import { CROWD_FANS, crowdCast, crowdSeats, crowdSeed, type CrowdPlan } from './colosseum-crowd-plan';
import { APRON, PIT_WALL, TILE, arenaLayout, ringOf, type ArenaLayout } from './colosseum-layout';
import { renownFans, renownPropTint, renownWallFlags } from './colosseum-renown-looks';
import { ColosseumScene } from './colosseum.scene';

const layout = arenaLayout(...(BALANCE.colosseum.pits[0] as [number, number]));
const starter: ArmyMember = { species: 'Riolu', from: 'starter' };
const recruit: ArmyMember = { species: 'Gible', from: 'recruit' };

describe('renownPropTint: the flags alone take the chosen color', () => {
    it('tints every flag, and leaves every other prop as the layout has it', () => {
        expect(new Set(layout.props.map(p => p.role))).toContain('banner');
        for (const flags of RENOWN_FLAG_COLORS) {
            for (const p of layout.props) expect(renownPropTint(p, flags), `${p.role} ${flags}`).toBe(p.role === 'flag' ? RENOWN_FLAG_TINTS[flags] : p.tint);
        }
    });

    it('keeps the gate banners’ red and blue apart in every color', () => {
        const banners = layout.props.filter(p => p.role === 'banner');
        for (const flags of RENOWN_FLAG_COLORS) expect(new Set(banners.map(p => renownPropTint(p, flags)))).toEqual(new Set([undefined, 0x6f9bff]));
    });
});

describe('renownWallFlags: more of the same flags, where the camera looks', () => {
    it.each(BALANCE.colosseum.pits.map(p => [...p] as [number, number]))('%i×%i: four on the north wall, clear of the seats by the gong and of every other prop', (w, h) => {
        const l = arenaLayout(w, h);
        const flags = renownWallFlags(true, l);
        const art = l.props.find(p => p.role === 'flag')!.key;
        const apron = l.props.filter(p => p.tiles.y0 === l.pit.y - APRON).map(p => p.tiles.x0);
        expect(new Set(flags.map(f => f.x)).size).toBe(4);
        for (const f of flags) {
            expect(f).toMatchObject({ key: art, role: 'flag', y: (f.tiles.y0 + 1) * TILE - 2 });
            expect(f.tiles.y0).toBe(l.pit.y - PIT_WALL);
            expect(ringOf(l, f.tiles.x0, f.tiles.y0)).toBe(PIT_WALL);
            // Nothing on the apron stands in front of it.
            expect(apron).not.toContain(f.tiles.x0);
        }
        // The middle two are at the foot of a stair, not in front of a seat.
        for (const f of flags.slice(1, 3)) expect(l.aisles).toContainEqual({ tx: f.tiles.x0, ty: f.tiles.y0 - 1 });
    });

    it('is none while the look is closed', () => {
        expect(renownWallFlags(false, layout)).toEqual([]);
    });
});

describe('renownFans: the first Pokémon in the army', () => {
    it('is its species, in its coat', () => {
        expect(renownFans(true, [starter, recruit])).toEqual({ species: 'Riolu', shiny: false });
        expect(renownFans(true, [{ ...starter, shiny: true }])).toEqual({ species: 'Riolu', shiny: true });
    });

    it('is nobody with the look off, or before a starter is picked', () => {
        expect(renownFans(false, [starter])).toBeNull();
        expect(renownFans(true, [])).toBeNull();
    });
});

/** The scene's own prop placing and crowd casting, over the real Renown service and a save. */
describe('the arena wears the looks', () => {
    const switchable = BALANCE.colosseum as { renownOpen: boolean };
    const shipped = switchable.renownOpen;
    afterEach(() => {
        switchable.renownOpen = shipped;
    });

    async function arena(open: boolean, record: RenownRecord, run: { army: ArmyMember[]; paid?: boolean } | null) {
        switchable.renownOpen = open;
        const profile = { settings: { [COLOSSEUM_RENOWN_KEY]: writeRenown(record) } };
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { mutateProfile: async (fn: (p: unknown) => { result: unknown }) => fn(profile).result } },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: WardrobeOwnershipService, useValue: { grantMilestone: async () => [] } },
                { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
            ],
        });
        const renown = TestBed.inject(ColosseumRenownService);
        await renown.enter();
        const tints: { key: string; x: number; tint: number | undefined }[] = [];
        const plans: CrowdPlan[] = [];
        let receipt = run && { paid: !!run.paid, run: { army: run.army } };
        const scene = Object.assign(Object.create(ColosseumScene.prototype), {
            renown,
            runService: { receipt: () => receipt },
            reducedMotion: true,
            propObjects: [],
            textures: { exists: () => true },
            add: {
                image: (x: number, _y: number, key: string) => {
                    const seen = { key, x, tint: undefined as number | undefined };
                    tints.push(seen);
                    const img = { setOrigin: () => img, setDepth: () => img, setFlipX: () => img, setTint: (t: number) => ((seen.tint = t), img) };
                    return img;
                },
            },
            layout,
            visitId: 1,
            crowdCastSeq: 0,
            crowdFans: null,
            crowdBout: { id: null, finale: false },
            crowdSheets: new Map(),
            crowdSheetsFailed: new Set(),
            visitActive: () => true,
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            loadCrowdSheets: async () => undefined,
            seatCrowd: (plan: CrowdPlan) => void plans.push(plan),
        });
        const call = (name: string, ...args: unknown[]) => (Reflect.get(ColosseumScene.prototype, name) as (...a: unknown[]) => unknown).call(scene, ...args);
        return {
            tints: () => {
                const build = Object.assign(Object.create(scene), {
                    layout: null,
                    paintGround: () => undefined,
                    stampCrowd: () => undefined,
                    placeHosts: () => undefined,
                    frameCamera: () => undefined,
                });
                build.buildArena(layout.pit.w, layout.pit.h);
                return tints;
            },
            stage: (id: string) => {
                const before = plans.length;
                call('castCrowdFor', { id, bout: 0, pit: layout.pit });
                return plans.length > before ? plans.at(-1)! : null;
            },
            run: (army: ArmyMember[], paid = false) => (receipt = { paid, run: { army } }),
        };
    }

    const FULL: RenownRecord = { points: 250, flags: 'violet', fans: true };
    const plain = (id: string, l: ArenaLayout = layout) => crowdCast(crowdSeats(l, BALANCE.colosseumPresenter.crowdSpacingPx), crowdSeed(id, l.pit));
    const seated = (plan: CrowdPlan | null, species: string) => plan!.bodies.filter(b => b.species === species).length;
    const onTheWall = (tint?: number) => renownWallFlags(true, layout).map(p => ({ key: p.key, x: p.x, tint }));
    const asPainted = layout.props.map(p => ({ key: p.key, x: p.x, tint: p.tint }));

    it('tints the flags, the wall’s too, and seats the starter’s fans', async () => {
        const a = await arena(true, FULL, { army: [starter, recruit] });
        expect(a.tints()).toEqual([
            ...layout.props.map(p => ({ key: p.key, x: p.x, tint: p.role === 'flag' ? RENOWN_FLAG_TINTS.violet : p.tint })),
            ...onTheWall(RENOWN_FLAG_TINTS.violet),
        ]);
        const plan = a.stage('bout-1');
        expect(seated(plan, 'Riolu')).toBe(CROWD_FANS);
        expect(seated(plan, 'Gible')).toBe(0);
        // The same bout is not cast twice; another starter against the same opponent is.
        expect(a.stage('bout-1')).toBeNull();
        a.run([recruit]);
        expect(seated(a.stage('bout-1'), 'Gible')).toBe(CROWD_FANS);
    });

    it('seats no fans with no run, no starter yet, or a run that is over', async () => {
        const a = await arena(true, FULL, null);
        expect(a.stage('none')).toEqual(plain('none'));
        a.run([]);
        expect(a.stage('unpicked')).toEqual(plain('unpicked'));
        a.run([starter], true);
        expect(a.stage('over')).toEqual(plain('over'));
    });

    it('stands the wall flags as painted for a player who opened the look and kept the color, with no fans', async () => {
        const off = await arena(true, { points: 250, flags: 'painted', fans: false }, { army: [starter] });
        expect(off.tints()).toEqual([...asPainted, ...onTheWall()]);
        expect(off.stage('bout-1')).toEqual(plain('bout-1'));
    });

    it('changes nothing while the looks are still closed', async () => {
        const closed = await arena(true, { ...FULL, points: 9 }, { army: [starter] });
        expect(closed.tints()).toEqual(asPainted);
        expect(closed.stage('bout-1')).toEqual(plain('bout-1'));
    });

    it('changes nothing while Renown is switched off, whatever the save holds', async () => {
        const a = await arena(false, FULL, { army: [starter] });
        expect(a.tints()).toEqual(asPainted);
        expect(a.stage('bout-1')).toEqual(plain('bout-1'));
    });
});
