import type Phaser from 'phaser';
import { StadiumSpriteDiagnostics, stadiumSpriteProblem, evictStadiumTestSprites, type StadiumSpriteSnapshot } from './stadium-sprite-diagnostics';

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
});
