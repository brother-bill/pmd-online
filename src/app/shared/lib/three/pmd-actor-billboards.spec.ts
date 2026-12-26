import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../config/home-3d.config';
import { PmdActorBillboards, pmdRolePlaysOnce, type PmdBillboardActor } from './pmd-actor-billboards';
import type { PmdAnimationSheet } from './pmd-sprite-sheets';
import type { PmdBillboard } from './pmd-billboard';

/** An actor a view keys on, with a field of its own the registry must carry through untouched. */
interface Walker extends PmdBillboardActor {
    readonly animation: 'Walk' | 'Idle';
    readonly feetY: number;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function walkers(): Walker[] {
    const actor = { species: 'Pikachu', variant: { shiny: true }, animation: 'Idle' as const, feetY: 0 };
    return [{ ...actor, id: 'leader' }, { ...actor, id: 'peer:peer' }, { ...actor, id: 'roster:resident' }];
}

const billboard = () => ({ dispose: vi.fn() }) as unknown as PmdBillboard;

describe('PmdActorBillboards — live actors', () => {
    it('loads once per id, updates in place, disposes departures and frees every remaining actor', async () => {
        const actors = walkers();
        const registry = new PmdActorBillboards<Walker>();
        const load = vi.fn(async () => billboard());
        registry.sync(actors, load);
        await Promise.resolve();
        const mounted = registry.billboards();
        expect(load).toHaveBeenCalledTimes(3);
        registry.sync(actors.map(actor => ({ ...actor, animation: 'Walk', feetY: 0.5 })), load);
        expect(load).toHaveBeenCalledTimes(3);
        expect(registry.billboards()[0].billboard).toBe(mounted[0].billboard);
        expect(registry.billboards()[0].actor.animation).toBe('Walk');
        registry.sync(actors.slice(1), load);
        expect(mounted[0].billboard.dispose).toHaveBeenCalledOnce();
        registry.dispose();
        registry.dispose();
        for (const entry of mounted) expect(entry.billboard.dispose).toHaveBeenCalledOnce();
        expect(registry.ids()).toEqual([]);
    });

    it("hands each landed billboard to attach once, and walks the view's own actor type in `each`", async () => {
        const attach = vi.fn();
        const registry = new PmdActorBillboards<Walker>(attach);
        const loaded = new Map<string, PmdBillboard>();
        const load = vi.fn(async (actor: Walker) => {
            const next = billboard();
            loaded.set(actor.id, next);
            return next;
        });
        registry.sync(walkers(), load);
        await Promise.resolve();
        registry.sync(walkers().map(actor => ({ ...actor, feetY: 1.25 })), load);
        await Promise.resolve();
        expect(attach.mock.calls.map(([attached]) => attached)).toEqual([...loaded.values()]);
        const visited: [string, number, PmdBillboard][] = [];
        registry.each((actor, mounted) => visited.push([actor.id, actor.feetY, mounted]));
        expect(visited).toEqual([...loaded].map(([id, mounted]) => [id, 1.25, mounted]));
        registry.dispose();
    });

    it('a new coat or species on the same id loads a new billboard and frees the old one', async () => {
        const [actor] = walkers();
        for (const next of [
            { ...actor, variant: {} },
            { ...actor, variant: { shiny: true, mega: 'Mega' } },
            { ...actor, variant: { shiny: true, variantId: '0001' } },
            // A Spinda's own spots (doc 94 §7): another seed is another sheet.
            { ...actor, variant: { shiny: true, spots: 0x2c5e91a7 } },
            // The form it is in, and the look picked at Chansey.
            { ...actor, variant: { shiny: true, form: '0001' } },
            { ...actor, variant: { shiny: true, look: '0001' } },
            { ...actor, species: 'Raichu' },
        ]) {
            const registry = new PmdActorBillboards<Walker>();
            const first = billboard();
            const second = billboard();
            registry.sync([actor], async () => first);
            await Promise.resolve();
            registry.sync([next], async () => second);
            await Promise.resolve();
            expect(first.dispose).toHaveBeenCalledOnce();
            expect(registry.billboards().map(entry => entry.billboard)).toEqual([second]);
            registry.dispose();
        }
    });

    it('the same coat, form and look said again loads nothing', async () => {
        const [actor] = walkers();
        const registry = new PmdActorBillboards<Walker>();
        const load = vi.fn(async () => billboard());
        registry.sync([{ ...actor, variant: { form: '0001', look: '0002' } }], load);
        await Promise.resolve();
        registry.sync([{ ...actor, variant: { look: '0002', form: '0001', shiny: false } }], load);
        expect(load).toHaveBeenCalledOnce();
        registry.dispose();
    });

    it('disposes a late load after leaving, replacing a coat or disposing the registry', async () => {
        const [actor] = walkers();
        for (const action of ['leave', 'coat', 'dispose']) {
            const registry = new PmdActorBillboards<Walker>();
            let finish!: (billboard: PmdBillboard) => void;
            registry.sync([actor], () => new Promise(resolve => { finish = resolve; }));
            if (action === 'leave') registry.sync([], () => Promise.reject(new Error('unused')));
            else if (action === 'coat') registry.sync([{ ...actor, variant: {} }], () => Promise.reject(new Error('missing')));
            else registry.dispose();
            const late = billboard();
            finish(late);
            await Promise.resolve();
            expect(late.dispose).toHaveBeenCalledOnce();
            expect(registry.billboards()).toEqual([]);
            registry.dispose();
        }
    });

    it('a sync after dispose loads nothing', () => {
        const registry = new PmdActorBillboards<Walker>();
        registry.dispose();
        const load = vi.fn(async () => billboard());
        registry.sync(walkers(), load);
        expect(load).not.toHaveBeenCalled();
        expect(registry.ids()).toEqual([]);
    });
});

describe('PmdActorBillboards — a failed load', () => {
    it('drops its entry, so a later sync asks again — after the retry delay, not every frame', async () => {
        const [actor] = walkers();
        const attach = vi.fn();
        const registry = new PmdActorBillboards<Walker>(attach, 2000);
        const mounted = billboard();
        const load = vi.fn<(actor: Walker) => Promise<PmdBillboard>>()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue(mounted);
        registry.sync([actor], load, 0);
        await settle();
        expect(registry.ids()).toEqual([]);
        registry.sync([actor], load, 1000);
        expect(load).toHaveBeenCalledOnce();
        registry.sync([actor], load, 2000);
        expect(load).toHaveBeenCalledTimes(2);
        await settle();
        expect(attach).toHaveBeenCalledExactlyOnceWith(mounted);
        expect(registry.billboards().map(entry => entry.billboard)).toEqual([mounted]);
        registry.dispose();
    });

    it("waits the home's retry delay when none is given", async () => {
        const [actor] = walkers();
        const registry = new PmdActorBillboards<Walker>();
        const load = vi.fn<(actor: Walker) => Promise<PmdBillboard>>().mockRejectedValue(new Error('404'));
        registry.sync([actor], load, 0);
        await settle();
        registry.sync([actor], load, HOME_3D.actorRetryMs - 1);
        expect(load).toHaveBeenCalledOnce();
        registry.sync([actor], load, HOME_3D.actorRetryMs);
        expect(load).toHaveBeenCalledTimes(2);
        registry.dispose();
    });

    it('with no delay, the very next sync retries', async () => {
        const [actor] = walkers();
        const registry = new PmdActorBillboards<Walker>(undefined, 0);
        const load = vi.fn<(actor: Walker) => Promise<PmdBillboard>>().mockRejectedValue(new Error('404'));
        registry.sync([actor], load);
        await settle();
        registry.sync([actor], load);
        expect(load).toHaveBeenCalledTimes(2);
        registry.dispose();
    });

    it('a failure that lands after the actor was replaced leaves the replacement alone', async () => {
        const [actor] = walkers();
        const registry = new PmdActorBillboards<Walker>(undefined, 0);
        let fail!: (error: Error) => void;
        registry.sync([actor], () => new Promise((_, reject) => { fail = reject; }));
        const coat = billboard();
        registry.sync([{ ...actor, variant: {} }], async () => coat);
        fail(new Error('late'));
        await settle();
        expect(registry.billboards().map(entry => entry.billboard)).toEqual([coat]);
        registry.dispose();
    });
});

describe('PmdActorBillboards — contact shadows (opt-in)', () => {
    interface Stander extends Walker {
        readonly anchor: { readonly x: number; readonly z: number };
    }
    const standers = (): Stander[] => walkers().map((actor, n) => ({ ...actor, feetY: 0.25 * n, anchor: { x: n, z: -n } }));
    /** A billboard whose drawn shadow is `width` world units wide, shown or not. */
    const sized = (width: number, visible = true) => ({ dispose: vi.fn(), mesh: { visible }, shadowWidth: vi.fn(() => width) }) as unknown as PmdBillboard;

    it('lays one blob a shown actor, all of them one instanced mesh, on the ground the view supplies', async () => {
        const registry = new PmdActorBillboards<Stander>(undefined, {
            contactShadows: { name: 'spec-actor-shadows', feet: actor => actor.anchor, ground: actor => actor.feetY, lift: 0.01 },
        });
        const widths = [0.5, 0.05, 0.6];
        let n = 0;
        registry.sync(standers(), async actor => sized(widths[n++], actor.id !== 'peer:peer'));
        await Promise.resolve();
        registry.drawShadows();
        const mesh = registry.shadowMesh!;
        expect(registry.shadowGroup!.children).toEqual([mesh]);
        expect(mesh.name).toBe('spec-actor-shadows');
        // The hidden ghost has none; each other stands on the ground under its own feet.
        expect(mesh.count).toBe(2);
        const matrix = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const scale = new THREE.Vector3();
        mesh.getMatrixAt(0, matrix);
        matrix.decompose(at, new THREE.Quaternion(), scale);
        expect([at.x, at.y, at.z]).toEqual([0, expect.closeTo(0.01, 6), -0]);
        expect(scale.x).toBeCloseTo(0.5, 6);
        expect(scale.z).toBeCloseTo(0.5 * HOME_3D.contactShadow.actor.depthShare, 6);
        mesh.getMatrixAt(1, matrix);
        matrix.decompose(at, new THREE.Quaternion(), scale);
        expect(at.y).toBeCloseTo(0.5 + 0.01, 6);
        expect((mesh.material as THREE.MeshBasicMaterial).opacity).toBe(HOME_3D.contactShadow.actor.alpha);
        // A departed actor's blob goes with it on the next draw.
        registry.sync(standers().slice(2), async () => sized(1));
        registry.drawShadows();
        expect(mesh.count).toBe(1);
        registry.dispose();
        expect(registry.shadowGroup!.parent).toBeNull();
    });

    it('lays a small actor its small blob, and has no shadows unless asked', async () => {
        const registry = new PmdActorBillboards<Stander>(undefined, {
            contactShadows: { name: 'spec-actor-shadows', feet: actor => actor.anchor, ground: () => 0, lift: 0 },
        });
        registry.sync(standers().slice(0, 1), async () => sized(0.01));
        await Promise.resolve();
        registry.drawShadows();
        const scale = new THREE.Vector3();
        const matrix = new THREE.Matrix4();
        registry.shadowMesh!.getMatrixAt(0, matrix);
        matrix.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
        expect(scale.x).toBeCloseTo(0.01, 6);
        registry.dispose();
        const plain = new PmdActorBillboards<Walker>();
        expect([plain.shadowGroup, plain.shadowMesh]).toEqual([null, null]);
        plain.drawShadows();
        plain.dispose();
    });
});

describe('PmdActorBillboards.playRole — what the 2D body plays (gaps 5 and 12)', () => {
    /** A billboard that can play what it holds: its sheet's roles and what it adopts. */
    function playing(roles: readonly string[]) {
        const held = new Set(roles);
        let role = roles[0];
        const plays: { role: string; once: boolean | undefined }[] = [];
        const mounted = {
            dispose: vi.fn(),
            get role() { return role; },
            play: vi.fn((next: string, _at: number, opts?: { once?: boolean }) => {
                if (!held.has(next)) return false;
                role = next;
                plays.push({ role: next, once: opts?.once });
                return true;
            }),
            adopt: vi.fn((next: string) => { held.add(next); }),
        };
        return { billboard: mounted as unknown as PmdBillboard, mounted, plays };
    }

    it('plays a role the billboard holds once, from the draw it changes on, and leaves it be after', async () => {
        const registry = new PmdActorBillboards<Walker>();
        const { billboard, mounted, plays } = playing(['Idle', 'Walk']);
        registry.sync(walkers().slice(0, 1), async () => billboard);
        await settle();
        const load = vi.fn(async () => undefined);
        registry.playRole('leader', billboard, 'Walk', 10, load);
        registry.playRole('leader', billboard, 'Walk', 20, load);
        expect(mounted.play).toHaveBeenCalledOnce();
        expect(plays).toEqual([{ role: 'Walk', once: false }]);
        expect(load).not.toHaveBeenCalled();
    });

    it('asks for a role it was not mounted with ONCE, adopts it when it lands, and plays it from the next draw', async () => {
        const registry = new PmdActorBillboards<Walker>();
        const { billboard, mounted, plays } = playing(['Idle', 'Walk']);
        registry.sync(walkers().slice(0, 1), async () => billboard);
        await settle();
        const sleep = { name: 'Sleep' } as PmdAnimationSheet;
        const load = vi.fn(async (_actor: Walker, role: string) => (role === 'Sleep' ? sleep : undefined));
        registry.playRole('leader', billboard, 'Sleep', 0, load);
        registry.playRole('leader', billboard, 'Sleep', 16, load);
        expect(load).toHaveBeenCalledOnce();
        expect(load.mock.calls[0][1]).toBe('Sleep');
        await settle();
        expect(mounted.adopt).toHaveBeenCalledWith('Sleep', sleep);
        registry.playRole('leader', billboard, 'Sleep', 32, load);
        expect(plays.at(-1)).toEqual({ role: 'Sleep', once: false });
        expect(load).toHaveBeenCalledOnce();
    });

    it('does not ask again for a species that cannot play the role, and keeps what it shows', async () => {
        const registry = new PmdActorBillboards<Walker>();
        const { billboard, mounted } = playing(['Idle']);
        registry.sync(walkers().slice(0, 1), async () => billboard);
        await settle();
        const load = vi.fn(async () => { throw new Error('no Dance'); });
        registry.playRole('leader', billboard, 'Dance', 0, load);
        await settle();
        registry.playRole('leader', billboard, 'Dance', 16, load);
        expect(load).toHaveBeenCalledOnce();
        expect(mounted.adopt).not.toHaveBeenCalled();
        expect(billboard.role).toBe('Idle');
    });

    it('drops a role that lands after its actor left', async () => {
        const registry = new PmdActorBillboards<Walker>();
        const { billboard, mounted } = playing(['Idle']);
        registry.sync(walkers().slice(0, 1), async () => billboard);
        await settle();
        let land: (sheet: PmdAnimationSheet) => void = () => undefined;
        registry.playRole('leader', billboard, 'Sleep', 0, () => new Promise(resolve => { land = resolve; }));
        registry.sync([], async () => billboard);
        land({ name: 'Sleep' } as PmdAnimationSheet);
        await settle();
        expect(mounted.adopt).not.toHaveBeenCalled();
    });

    it('plays a one-shot once and holds it (an emote\'s Dance, a flourish), and loops a walk or a rest', () => {
        expect(pmdRolePlaysOnce('Dance')).toBe(true);
        expect(pmdRolePlaysOnce('Attack')).toBe(true);
        expect(pmdRolePlaysOnce('Walk')).toBe(false);
        expect(pmdRolePlaysOnce('Idle')).toBe(false);
        expect(pmdRolePlaysOnce('Sleep')).toBe(false);
    });
});
