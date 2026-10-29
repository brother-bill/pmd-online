import type Phaser from 'phaser';
import { StadiumSpriteDiagnostics, stadiumSpriteProblem, evictStadiumTestSprites, stadiumSpeciesLoads, type StadiumSpriteSnapshot } from './stadium-sprite-diagnostics';

const actor = (overrides: Partial<StadiumSpriteSnapshot> = {}): StadiumSpriteSnapshot => ({
    id: 1, visit: 1, name: 'club-peer', visible: true, rendered: true,
    texture: 'Idle_Anim_0311_normal', frame: 'Idle-Anim_000_000', liveFrame: true,
    registeredFrame: true, intendedFrame: true, sourceId: null, ...overrides,
});

function harness() {
    const listeners = new Set<() => void>();
    const texture = { key: 'Idle_Anim_0311_normal' };
    const frame = { name: 'Idle-Anim_000_000', texture, data: {}, source: {} };
    const sprite = { name: 'club-peer', texture, frame, visible: true, alpha: 1, anims: { currentAnim: { frames: [{ frame }] } } };
    const club = {
        scene: { key: 'ClubScene' }, clubVisitId: 1, reflections: [],
        children: { list: [sprite] }, cameras: { cameras: [{ renderList: [sprite] }] },
    };
    let active = true;
    const game = {
        events: { on: vi.fn((_event: string, fn: () => void) => listeners.add(fn)), off: vi.fn((_event: string, fn: () => void) => listeners.delete(fn)) },
        scene: { getScenes: () => active ? [club] : [] },
        textures: { exists: () => true, getFrame: () => frame },
    } as unknown as Phaser.Game;
    return { game, club, sprite, frame, listeners, render: () => { for (const listener of listeners) listener(); }, leave: () => { active = false; } };
}

describe('Stadium rendered sprite diagnostics', () => {
    it('allows hidden pending bodies but rejects visible placeholders, even when culled', () => {
        expect(stadiumSpriteProblem(actor({ visible: false, rendered: false, texture: '__DEFAULT', liveFrame: false }), [], 1)).toBeNull();
        for (const texture of ['__DEFAULT', '__MISSING', 'pokemon-placeholder', '']) {
            expect(stadiumSpriteProblem(actor({ texture, rendered: false }), [], 1)).toBe('placeholder texture');
        }
    });

    it('rejects destroyed, replaced and unintended frames', () => {
        expect(stadiumSpriteProblem(actor({ liveFrame: false }), [], 1)).toBe('dead or replaced frame');
        expect(stadiumSpriteProblem(actor({ registeredFrame: false }), [], 1)).toBe('dead or replaced frame');
        expect(stadiumSpriteProblem(actor({ intendedFrame: false }), [], 1)).toBe('unintended Pokemon frame');
        expect(stadiumSpriteProblem(actor(), [], 2)).toBe('retired visit');
    });

    it('requires a reflection to match its live visible source, including accessories', () => {
        const source = actor();
        const mirror = actor({ id: 2, name: 'club-worn-reflection-club-peer', sourceId: 1 });
        expect(stadiumSpriteProblem(mirror, [source, mirror], 1)).toBeNull();
        for (const changed of [{ visible: false }, { frame: 'another' }, { texture: 'another' }, { liveFrame: false }, { registeredFrame: false }]) {
            expect(stadiumSpriteProblem(mirror, [actor(changed), mirror], 1)).toBe('reflection differs from live source');
        }
        expect(stadiumSpriteProblem(mirror, [mirror], 1)).toBe('reflection differs from live source');
    });

    it('samples real display/frame identities and retains violations over transitions', () => {
        const h = harness();
        const probe = new StadiumSpriteDiagnostics(h.game);
        h.render();
        expect(probe.report().actors[0]).toMatchObject({ rendered: true, liveFrame: true, intendedFrame: true });
        h.frame.data = null as unknown as object;
        h.render();
        h.leave();
        h.render();
        expect(probe.report()).toMatchObject({ frames: 3, actors: [], violations: [{ renderedFrame: 2, reason: 'dead or replaced frame' }] });
        probe.stop();
    });

    it('detects an object retained by a later visit and does not mutate earlier evidence', () => {
        const h = harness();
        const probe = new StadiumSpriteDiagnostics(h.game);
        h.render();
        h.club.clubVisitId++;
        h.render();
        const report = probe.report();
        expect(report.violations[0].reason).toBe('retired visit');
        report.violations[0].actor.name = 'changed';
        expect(probe.report().violations[0].actor.name).toBe('club-peer');
        probe.stop();
    });

    it('removes its only observer idempotently when stopped/reset', () => {
        const h = harness();
        const probe = new StadiumSpriteDiagnostics(h.game);
        h.render();
        probe.stop();
        probe.stop();
        h.render();
        expect(h.listeners.size).toBe(0);
        expect(h.game.events.off).toHaveBeenCalledExactlyOnceWith('postrender', expect.any(Function));
        expect(probe.report().frames).toBe(1);
        const next = new StadiumSpriteDiagnostics(h.game);
        expect(next.report().violations).toEqual([]);
        next.stop();
    });

    it('rejects a live frame outside the active animation', () => {
        const h = harness();
        h.sprite.anims.currentAnim.frames = [];
        const probe = new StadiumSpriteDiagnostics(h.game);
        h.render();
        expect(probe.report().violations[0].reason).toBe('unintended Pokemon frame');
        probe.stop();
    });

    it('evicts only selected unused species and their animations', () => {
        const removeTexture = vi.fn();
        const removeAnimation = vi.fn();
        const unload = vi.fn();
        const selected = 'Idle_Anim_0311_normal';
        const game = {
            scene: { getScenes: () => [] },
            textures: { getTextureKeys: () => [selected, 'Idle_Anim_0001_normal', '__DEFAULT'], remove: removeTexture },
            anims: { getAnimsFromTexture: () => ['0311_idle'], remove: removeAnimation },
        } as unknown as Phaser.Game;
        expect(evictStadiumTestSprites(game, unload)).toEqual([selected]);
        expect(unload.mock.calls).toEqual([['0311']]);
        expect(removeTexture).toHaveBeenCalledExactlyOnceWith(selected);
        expect(removeAnimation).toHaveBeenCalledExactlyOnceWith('0311_idle');
    });

    it('refuses eviction while a selected species still has display objects', () => {
        const h = harness();
        const unload = vi.fn();
        expect(() => evictStadiumTestSprites(h.game, unload)).toThrow('still has a display object');
        expect(unload).not.toHaveBeenCalled();
    });

    describe('one species\' loads, apart from the rest of the cast', () => {
        const file = (type: string, key: string) => ({ type, key }) as Phaser.Loader.File;
        const club = (files: { list?: Phaser.Loader.File[]; inflight?: Phaser.Loader.File[]; queue?: Phaser.Loader.File[] } = {}) => ({
            debugLifecycleVisit: 3,
            load: { list: new Set(files.list), inflight: new Set(files.inflight), queue: new Set(files.queue) },
        });
        const snapshot = (cacheKey: string, state: string, visit = 3) => ({ cacheKey, state, visit, phase: state === 'error' ? 'error' : 'variant wait' });

        it('lists only this species\' files, wherever the loader holds them', () => {
            const room = club({
                list: [file('json', 'pokemon_0311_manifest'), file('image', 'Idle_Anim_0312_0000')],
                inflight: [file('image', 'Dance_Anim_0311_0000'), file('json', 'Dance_Anim_0311_0000'), file('xml', 'animData_0025_0000')],
                queue: [file('json', 'Idle_Offsets_0311_0000'), file('xml', 'animData_0311_0000'), file('image', 'Idle_Anim_3110_0000')],
            });
            expect(stadiumSpeciesLoads(room, [], '311').files).toEqual([
                'json:pokemon_0311_manifest',
                'image:Dance_Anim_0311_0000', 'json:Dance_Anim_0311_0000',
                'json:Idle_Offsets_0311_0000', 'xml:animData_0311_0000',
            ]);
        });

        it('reports a species settled while the cast queued behind it is still loading', () => {
            // The flake: Plusle failed, Minun..Delcatty still loading.
            const room = club({ inflight: [file('image', 'Idle_Anim_0312_0000')], list: [file('json', 'pokemon_0025_manifest')] });
            const report = stadiumSpeciesLoads(room, [
                snapshot('0311:anims:Dance,Idle,Rotate,Twirl', 'error'),
                snapshot('0311:anims:Attack,Charge,Idle,Shoot,Walk', 'error'),
                snapshot('0312:anims:Dance,Idle,Rotate,Twirl', 'loading'),
            ], '0311');
            expect(report.files).toEqual([]);
            expect(report.loads.map(load => [load.cacheKey, load.state])).toEqual([
                ['0311:anims:Dance,Idle,Rotate,Twirl', 'error'],
                ['0311:anims:Attack,Charge,Idle,Shoot,Walk', 'error'],
            ]);
        });

        it('shows a re-request as loading again, and ignores an earlier visit\'s settled entry', () => {
            const report = stadiumSpeciesLoads(club({ list: [file('json', 'pokemon_0311_manifest')] }), [
                snapshot('0311:shiny:anims:Idle', 'error', 2),
                snapshot('0311:anims:Attack,Charge,Idle,Shoot,Walk', 'loading'),
            ], '0311');
            expect(report.loads).toEqual([{ cacheKey: '0311:anims:Attack,Charge,Idle,Shoot,Walk', state: 'loading', phase: 'variant wait' }]);
            expect(report.files).toEqual(['json:pokemon_0311_manifest']);
        });
    });
});
