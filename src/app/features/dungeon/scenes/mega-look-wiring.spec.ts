import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import type Phaser from 'phaser';
import { DungeonScene } from './dungeon.scene';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { BALANCE } from '../../../shared/config/balance.config';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { PokemonManifest } from '../../../shared/types/sprite-manifest';
import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSets } from '../../../../testing/sprite-sets';

/**
 * The Mega look's wiring in the dungeon scene (`mega-look.ts`, owner
 * 2026-12-21): a glow on every body whose Mega has no sprite (the leader, a
 * Mega ally, a teammate's ghost), a burst on every Mega Evolution, and
 * nothing at all while `BALANCE.megaLook.enabled` is off. Driven through the scene's own
 * `syncMegaGlows` and `renderPeerCue` over a hand-built stand-in, and the
 * real `PMDAnimationDriver.megaWithoutArt` over the committed sprite-set
 * fixture (Mega Charizard Y has no art; Mega Charizard X has).
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const sets = SETS as SpriteSets;

function manifestOf(spriteId: string): PokemonManifest {
    const entry = sets.sprites[spriteId];
    const variants: PokemonManifest['variants'] = {};
    for (const [key, name] of Object.entries(entry.variants)) {
        variants[key] = { animations: {}, metadata: { id: key, name, path: key } };
    }
    return { id: spriteId, name: spriteId, default_variant: entry.default, variants };
}

/** A driver built over a manager that was asked for `variant`, with `manifest` in hand. */
function driverFor(variant: SpriteVariant, manifest: PokemonManifest | null): PMDAnimationDriver {
    const manager = { getRequestedVariant: () => variant, getManifest: () => manifest } as unknown as PokemonSpriteManager;
    return new PMDAnimationDriver({} as Phaser.Scene, manager, '0006');
}

const look = BALANCE.megaLook as { enabled: boolean };

// Each test sets the flag it is about; the game's own value is `mega-look.spec`'s.
beforeEach(() => {
    look.enabled = false;
});

afterEach(() => {
    look.enabled = true;
});

function sprite(x: number) {
    return { x, y: 100, displayHeight: 40, depth: 10.1, visible: true, alpha: 1, scene: {} };
}

function graphicsMaker() {
    const made: { destroy: ReturnType<typeof vi.fn>; active: boolean }[] = [];
    const graphics = () => {
        const g: Record<string, unknown> = { active: true };
        for (const name of ['fillStyle', 'fillEllipse', 'lineStyle', 'strokeEllipse', 'strokeCircle', 'lineBetween', 'clear',
            'setPosition', 'setScale', 'setDepth', 'setVisible', 'setAlpha']) {
            g[name] = vi.fn(() => g);
        }
        g['destroy'] = vi.fn(() => void (g['active'] = false));
        made.push(g as never);
        return g;
    };
    return { made, graphics };
}

function stage(opts: { leaderMega?: string; leaderArtless?: string; ghostArtless?: string; ally?: EnemyEntity }) {
    const { made, graphics } = graphicsMaker();
    const counters: unknown[] = [];
    const ghostSprite = sprite(60);
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        add: { graphics },
        sys: { isActive: () => true },
        tweens: { addCounter: (c: unknown) => void counters.push(c), add: vi.fn() },
        time: { now: 0 },
        player: { sprite: sprite(20), driver: { megaWithoutArt: () => opts.leaderArtless } },
        playerAdapter: { megaForme: opts.leaderMega },
        entityGrid: { getAllAllies: () => (opts.ally ? [opts.ally] : []) },
        session: { isActive: () => true, selfId: 'me', peers: () => [{ peerId: 'p1', name: 'Misty' }] },
        partyPresenceController: {
            ghosts: new Map([['p1', { sprite: ghostSprite, driver: { megaWithoutArt: () => opts.ghostArtless } }]]),
        },
        graphicsSettings: { preset: () => 'low' },
        peerMirrors: new Map(),
        playGhostPose: vi.fn(),
        dungeonTurnStore: { addMessage: vi.fn() },
    }) as DungeonScene;
    return { scene, made, counters, glows: () => (scene as unknown as { megaGlowsState?: { keys(): string[] } }).megaGlowsState?.keys() ?? [] };
}

describe('PMDAnimationDriver.megaWithoutArt: read off the sheet the body was built from', () => {
    it('Mega Charizard Y has no art of its own; Mega Charizard X has', () => {
        expect(driverFor({ mega: 'Mega-Y' }, manifestOf('0006')).megaWithoutArt()).toBe('Mega-Y');
        expect(driverFor({ mega: 'Mega-X' }, manifestOf('0006')).megaWithoutArt()).toBeUndefined();
    });

    it('no Mega asked, or no manifest in hand (a network fault), says nothing', () => {
        expect(driverFor({}, manifestOf('0006')).megaWithoutArt()).toBeUndefined();
        expect(driverFor({ mega: 'Mega-Y' }, null).megaWithoutArt()).toBeUndefined();
    });
});

describe('the Mega look in the dungeon scene', () => {
    it('is off: no glow and no burst are drawn, whatever is Mega', () => {
        const h = stage({ leaderMega: 'Mega-Y', leaderArtless: 'Mega-Y', ghostArtless: 'Mega-Y' });
        method('syncMegaGlows').call(h.scene);
        method('renderPeerCue').call(h.scene, { kind: 'peerCue', peerId: 'p1', cue: 'megaEvolve', forme: 'Mega Charizard Y' });
        expect(h.made).toEqual([]);
        expect(h.counters).toEqual([]);
    });

    it('on: the leader and a teammate\'s ghost with no Mega art glow; one with art does not', () => {
        look.enabled = true;
        const h = stage({ leaderMega: 'Mega-Y', leaderArtless: 'Mega-Y', ghostArtless: undefined });
        method('syncMegaGlows').call(h.scene);
        expect(h.glows()).toEqual(['leader']);

        const both = stage({ leaderMega: 'Mega-Y', leaderArtless: 'Mega-Y', ghostArtless: 'Mega' });
        method('syncMegaGlows').call(both.scene);
        expect(both.glows()).toEqual(['leader', 'peer:p1']);
    });

    it('on: a Mega ally with no art glows, through its own sprite', () => {
        look.enabled = true;
        const ally = Object.assign(Object.create(EnemyEntity.prototype), {
            id: 'ally-1',
            megaForme: 'Mega-Y',
            animationDriver: { megaWithoutArt: () => 'Mega-Y' },
            sprite: sprite(40),
        }) as EnemyEntity;
        const h = stage({ ally });
        method('syncMegaGlows').call(h.scene);
        expect(h.glows()).toEqual(['ally:ally-1']);
    });

    it('on: the Mega ending (the body no longer Mega) drops the glow on the next frame', () => {
        look.enabled = true;
        const h = stage({ leaderMega: 'Mega-Y', leaderArtless: 'Mega-Y' });
        method('syncMegaGlows').call(h.scene);
        expect(h.glows()).toEqual(['leader']);
        (h.scene as unknown as { playerAdapter: { megaForme?: string } }).playerAdapter.megaForme = undefined;
        method('syncMegaGlows').call(h.scene);
        expect(h.glows()).toEqual([]);
        expect(h.made[0].destroy).toHaveBeenCalled();
    });

    it('on: a teammate\'s megaEvolve cue bursts on their ghost', () => {
        look.enabled = true;
        const h = stage({});
        method('renderPeerCue').call(h.scene, { kind: 'peerCue', peerId: 'p1', cue: 'megaEvolve', forme: 'Mega Charizard X' });
        expect(h.counters).toHaveLength(1);
        expect(h.made).toHaveLength(1);
    });
});
