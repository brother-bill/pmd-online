import { describe, expect, it, vi } from 'vitest';

// The co-op harness reaches the turn engine, and that reaches Phaser.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { AppEvents } from '../../../shared/events';
import { TrapType, trapObjectKey } from '../../../shared/config/trap-table';
import { BALANCE } from '../../../shared/config/balance.config';
import { DungeonStateManager } from '../lib/dungeon-state';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';

/**
 * A sprung trap gets a sprite on its tile (doc 30 §1.2; the drawing half of
 * the retired `e2e/tests/trap-step.spec.ts`). The engine half — the leader's
 * committed step springs the trap and emits TRAP_TRIGGERED with the tile — is
 * `trap-effects.spec.ts`. This is what the scene does with that event, and
 * what `__pmdTestApi.trapSpriteAt` reads back.
 *
 * The scene is the prototype over a fake (as `shop-resume.spec` does): only
 * the object manager and the bus registration are real concerns here.
 */
function fakeScene(opts: { onCamera?: boolean } = {}) {
    const drawn = new Set<string>();
    const sprites = new Map<string, { scale: number; setScale: ReturnType<typeof vi.fn>; active: boolean }>();
    const objectManager = {
        createObjectFromConfig: vi.fn((x: number, y: number, _key: string) => {
            drawn.add(`${x},${y}`);
            sprites.set(`${x},${y}`, { scale: 1, setScale: vi.fn(), active: true });
        }),
        hasObjectAt: (x: number, y: number) => drawn.has(`${x},${y}`),
        getObjectAt: (x: number, y: number) => sprites.get(`${x},${y}`),
        removeObject: vi.fn((x: number, y: number) => {
            drawn.delete(`${x},${y}`);
        }),
    };
    const handlers = new Map<string, (data: unknown) => void>();
    const dungeonState = new DungeonStateManager();
    const reportTrap = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        // The developer gate, shut: a player's floor.
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        objectManager,
        dungeonState,
        // In a party, so anything that reports a trap would be seen to
        session: { isActive: () => true, selfId: 'me' },
        floorSync: { reportTrap },
        // Only the bus registrations are under test; the keyboard is absent
        input: { keyboard: undefined },
        onBus: (event: string, handler: (data: unknown) => void) => handlers.set(event, handler),
        // The trap spring's reads (`playTrapSpring`): is the tile on camera,
        // and the clock, tweens and shutdown hook its beat runs on. Off
        // camera by default, so the drawing tests play no spring.
        cameras: { main: { worldView: { contains: () => opts.onCamera ?? false } } },
        time: { delayedCall: vi.fn(() => ({ remove: vi.fn() })) },
        tweens: { add: vi.fn() },
        events: { once: vi.fn(), off: vi.fn() },
    }) as unknown as DungeonScene;
    return { scene, objectManager, handlers, dungeonState, reportTrap, sprites };
}

describe('a sprung trap is drawn on its tile (doc 30 §1.2)', () => {
    it('TRAP_TRIGGERED puts the trap’s own sprite on that tile', () => {
        const { scene, objectManager, handlers } = fakeScene();
        (scene as unknown as { setupEventHandlers(): void }).setupEventHandlers();
        expect(scene.trapSpriteAt(2, 1)).toBe(false);

        handlers.get(AppEvents.TRAP_TRIGGERED)!({ x: 2, y: 1, trapType: TrapType.Mud });

        expect(objectManager.createObjectFromConfig).toHaveBeenCalledExactlyOnceWith(
            2,
            1,
            trapObjectKey(TrapType.Mud),
        );
        expect(scene.trapSpriteAt(2, 1)).toBe(true);
    });

    it('springing it again does not stack a second sprite on the tile', () => {
        const { scene, objectManager, handlers } = fakeScene();
        (scene as unknown as { setupEventHandlers(): void }).setupEventHandlers();
        const trigger = handlers.get(AppEvents.TRAP_TRIGGERED)!;

        trigger({ x: 2, y: 1, trapType: TrapType.Mud });
        trigger({ x: 2, y: 1, trapType: TrapType.Mud });

        expect(objectManager.createObjectFromConfig).toHaveBeenCalledOnce();
    });
});

/**
 * A Summon Trap is spent after `BALANCE.trapSummonUses` springs (owner
 * 2026-12-02). The engine counts our own springs and takes the trap off the
 * tile state (`summon-trap.spec.ts`); the reducer counts the party's
 * (`floor-sim.spec.ts`). This is the scene's part: the sprite goes, and a
 * teammate's springs reach our floor through the shared ledger.
 */
describe('a spent Summon Trap leaves the floor on screen too (owner 2026-12-02)', () => {
    const USES = BALANCE.trapSummonUses;
    interface Ledger {
        trapType: string;
        gone?: boolean;
        uses?: number;
    }
    interface TrapScene {
        setupEventHandlers(): void;
        applyReplicatedTrap(trap: {
            at: { x: number; y: number };
            trapType: string;
            outcome: 'sprung' | 'revealed' | 'smashed';
            ledger?: Ledger;
        }): void;
        reconcileFloorTraps(ledger: { at: { x: number; y: number }; trap: Ledger }[]): void;
    }

    function floorWithSummonTrap() {
        const fake = fakeScene();
        fake.dungeonState.setTrapAt(2, 1, TrapType.Summon);
        const scene = fake.scene as unknown as TrapScene;
        scene.setupEventHandlers();
        const trapOnTile = () => fake.dungeonState.getTileStateAt(2, 1)?.hasTrap;
        return { ...fake, scene, trapOnTile, sprite: () => fake.scene.trapSpriteAt(2, 1) };
    }

    it('TRAP_SPENT takes the sprite away and reports nothing to the party', () => {
        const { handlers, objectManager, reportTrap, sprite } = floorWithSummonTrap();
        handlers.get(AppEvents.TRAP_TRIGGERED)!({ x: 2, y: 1, trapType: TrapType.Summon });
        expect(sprite()).toBe(true);

        handlers.get(AppEvents.TRAP_SPENT)!({ x: 2, y: 1, trapType: TrapType.Summon });

        expect(objectManager.removeObject).toHaveBeenCalledExactlyOnceWith(2, 1);
        expect(sprite()).toBe(false);
        // The spring that spent it is already on the wire as `sprung`; a
        // `smashed` on top of it would be a second report of one event.
        expect(reportTrap).not.toHaveBeenCalled();
    });

    it('a teammate’s spring that leaves uses reveals the trap and counts against ours', () => {
        const { scene, dungeonState, trapOnTile, sprite } = floorWithSummonTrap();

        scene.applyReplicatedTrap({
            at: { x: 2, y: 1 },
            trapType: TrapType.Summon,
            outcome: 'sprung',
            ledger: { trapType: TrapType.Summon, uses: 1 },
        });

        expect(trapOnTile()).toEqual({ trapType: TrapType.Summon, revealed: true });
        expect(sprite()).toBe(true);
        expect(dungeonState.getTrapUses()).toEqual({ '2,1': 1 });
        // Our own next spring is therefore the floor's second
        expect(dungeonState.useTrap(2, 1)?.spent).toBe(USES === 2);
    });

    it('a teammate’s spring that spends it takes the trap off our floor', () => {
        const { scene, handlers, trapOnTile, sprite } = floorWithSummonTrap();
        handlers.get(AppEvents.TRAP_TRIGGERED)!({ x: 2, y: 1, trapType: TrapType.Summon });

        scene.applyReplicatedTrap({
            at: { x: 2, y: 1 },
            trapType: TrapType.Summon,
            outcome: 'sprung',
            ledger: { trapType: TrapType.Summon, uses: USES, gone: true },
        });

        expect(trapOnTile()).toBeUndefined();
        expect(sprite()).toBe(false);
    });

    it('a trap a teammate spent is in our quicksave as spent, and stays off a resumed floor', () => {
        // We never stepped on it: both springs were a teammate's.
        const { scene, dungeonState } = floorWithSummonTrap();

        scene.applyReplicatedTrap({
            at: { x: 2, y: 1 },
            trapType: TrapType.Summon,
            outcome: 'sprung',
            ledger: { trapType: TrapType.Summon, uses: USES, gone: true },
        });

        // What `quicksaveRun` writes as `trapUses`
        const saved = dungeonState.getTrapUses();
        expect(saved).toEqual({ '2,1': USES });
        // A resume rebuilds the floor from its seed, the trap armed again…
        const rebuilt = new DungeonStateManager();
        rebuilt.setTrapAt(2, 1, TrapType.Summon);
        rebuilt.restoreTrapUses(saved);
        // …and the saved count takes it back off
        expect(rebuilt.getTileStateAt(2, 1)?.hasTrap).toBeUndefined();
    });

    it('the ledger a joiner adopts spends, counts and reveals in one pass', () => {
        const { scene, dungeonState, sprite } = floorWithSummonTrap();
        dungeonState.setTrapAt(4, 1, TrapType.Summon);
        dungeonState.setTrapAt(6, 1, TrapType.Summon);

        scene.reconcileFloorTraps([
            { at: { x: 2, y: 1 }, trap: { trapType: TrapType.Summon, uses: USES, gone: true } },
            { at: { x: 4, y: 1 }, trap: { trapType: TrapType.Summon, uses: 1 } },
        ]);

        expect(dungeonState.getTileStateAt(2, 1)?.hasTrap).toBeUndefined();
        expect(sprite()).toBe(false);
        expect(dungeonState.getTileStateAt(4, 1)?.hasTrap).toEqual({
            trapType: TrapType.Summon,
            revealed: true,
        });
        expect(dungeonState.getTrapUses()).toEqual({ '2,1': USES, '4,1': 1 });
        // Nobody has touched the third: still hidden, all its uses left
        expect(dungeonState.getTileStateAt(6, 1)?.hasTrap).toEqual({
            trapType: TrapType.Summon,
            revealed: false,
        });
    });

    it('our own count reaching the floor’s limit through the ledger spends it here', () => {
        // Two players each sprang it once before either heard of the other:
        // ours is counted 1 locally, the floor's count comes back as 2.
        const { scene, dungeonState, handlers, trapOnTile, sprite } = floorWithSummonTrap();
        handlers.get(AppEvents.TRAP_TRIGGERED)!({ x: 2, y: 1, trapType: TrapType.Summon });
        dungeonState.useTrap(2, 1);
        expect(trapOnTile()).toBeDefined();

        scene.reconcileFloorTraps([
            { at: { x: 2, y: 1 }, trap: { trapType: TrapType.Summon, uses: USES, gone: true } },
        ]);

        expect(trapOnTile()).toBeUndefined();
        expect(sprite()).toBe(false);
    });
});

/**
 * The trap spring on screen (`playTrapSpring`, the engine's `onTrapSpring`):
 * a spring the leader can see is a beat the engine waits for; one out of
 * view or in the dark is no beat at all; and a teammate's spring replays
 * here as a cosmetic. The beat's own shape is `trap-spring-animation.spec.ts`.
 */
describe('the trap spring on screen (doc 30 §1.2)', () => {
    interface SpringScene {
        setupEventHandlers(): void;
        playTrapSpring(spring: { at: { x: number; y: number }; trapType: string }): Promise<void> | undefined;
        applyReplicatedTrap(trap: {
            at: { x: number; y: number };
            trapType: string;
            outcome: 'sprung' | 'revealed' | 'smashed';
            ledger?: { trapType: string; gone?: boolean; uses?: number };
        }): void;
    }
    const springScene = (fake: ReturnType<typeof fakeScene>) => fake.scene as unknown as SpringScene & {
        time: { delayedCall: ReturnType<typeof vi.fn> };
        tweens: { add: ReturnType<typeof vi.fn> };
    };

    it('a spring on camera draws the trap, pops its sprite and hands the engine a beat', () => {
        const fake = fakeScene({ onCamera: true });
        const scene = springScene(fake);

        const beat = scene.playTrapSpring({ at: { x: 2, y: 1 }, trapType: TrapType.Mud });

        expect(beat).toBeInstanceOf(Promise);
        expect(fake.scene.trapSpriteAt(2, 1)).toBe(true);
        expect(scene.tweens.add).toHaveBeenCalledWith(expect.objectContaining({ targets: fake.sprites.get('2,1') }));
        expect(scene.time.delayedCall).toHaveBeenCalledWith(BALANCE.trapSpringMs, expect.any(Function));
    });

    it('a spring off camera costs the turn nothing', () => {
        const fake = fakeScene({ onCamera: false });
        expect(springScene(fake).playTrapSpring({ at: { x: 2, y: 1 }, trapType: TrapType.Mud })).toBeUndefined();
        expect(fake.objectManager.createObjectFromConfig).not.toHaveBeenCalled();
    });

    it('a spring in the dark, outside the leader’s sight, costs the turn nothing', () => {
        const fake = fakeScene({ onCamera: true });
        Object.assign(fake.scene, {
            turnEngine: { visibleArea: () => ({ unlimited: false, tiles: new Set(['9,9']) }) },
        });
        expect(springScene(fake).playTrapSpring({ at: { x: 2, y: 1 }, trapType: TrapType.Mud })).toBeUndefined();
    });

    it('a teammate’s spring replays here, and a spent one does not', () => {
        const fake = fakeScene({ onCamera: true });
        fake.dungeonState.setTrapAt(2, 1, TrapType.Summon);
        fake.dungeonState.setTrapAt(4, 1, TrapType.Summon);
        const scene = springScene(fake);

        scene.applyReplicatedTrap({ at: { x: 2, y: 1 }, trapType: TrapType.Summon, outcome: 'sprung' });
        expect(scene.time.delayedCall).toHaveBeenCalledOnce();

        scene.applyReplicatedTrap({
            at: { x: 4, y: 1 },
            trapType: TrapType.Summon,
            outcome: 'sprung',
            ledger: { trapType: TrapType.Summon, uses: BALANCE.trapSummonUses, gone: true },
        });
        expect(scene.time.delayedCall).toHaveBeenCalledOnce();
        expect(fake.scene.trapSpriteAt(4, 1)).toBe(false);
    });

    it('a trap a teammate only SAW plays no spring', () => {
        const fake = fakeScene({ onCamera: true });
        fake.dungeonState.setTrapAt(2, 1, TrapType.Mud);
        springScene(fake).applyReplicatedTrap({ at: { x: 2, y: 1 }, trapType: TrapType.Mud, outcome: 'revealed' });
        expect(springScene(fake).time.delayedCall).not.toHaveBeenCalled();
        expect(fake.scene.trapSpriteAt(2, 1)).toBe(true);
    });
});

/**
 * A trap the leader's regular attack found (owner 2026-12-22;
 * `attack-reveals-trap.spec.ts` is the engine's half) is news to the whole
 * party: `TRAP_REVEALED` on one screen, over two real FloorSyncs on one wire,
 * to the other player's tile, sprite and minimap.
 */
describe('a trap one player finds is seen by the other (doc 30 §1.2)', () => {
    const HOST = 'aaa-host';
    const GUEST = 'bbb-guest';

    function party() {
        const net = new FakeNet();
        const player = (id: string, partner: string) => {
            const { session, sync } = net.client(id);
            session.presence = [dungeonPresence(partner, 1)];
            sync.startFloor(1);
            sync.seedExpectedPeers([
                { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
                { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
            ]);
            const fake = fakeScene();
            fake.dungeonState.setTrapAt(2, 1, TrapType.Mud);
            const refreshMinimap = vi.fn();
            Object.assign(fake.scene, {
                floorSync: sync,
                session: { isActive: () => true, selfId: id },
                turnEngine: { refreshMinimap },
            });
            const scene = fake.scene as unknown as {
                setupEventHandlers(): void;
                applyReplicatedTrap(trap: unknown): void;
            };
            scene.setupEventHandlers();
            sync.onTrapResolved = trap => scene.applyReplicatedTrap(trap);
            return { ...fake, sync, refreshMinimap, trap: () => fake.dungeonState.getTileStateAt(2, 1)?.hasTrap };
        };
        return { net, host: player(HOST, GUEST), guest: player(GUEST, HOST) };
    }

    for (const [finder, other] of [['host', 'guest'], ['guest', 'host']] as const) {
        it(`the ${finder} finds it, and the ${other} sees it, unsprung`, () => {
            vi.useFakeTimers();
            const pair = party();
            try {
                pair.net.flush();
                expect(pair[other].trap()).toEqual({ trapType: TrapType.Mud, revealed: false });

                pair[finder].handlers.get(AppEvents.TRAP_REVEALED)!({ x: 2, y: 1, trapType: TrapType.Mud });
                pair.net.flush();

                expect(pair[other].trap()).toEqual({ trapType: TrapType.Mud, revealed: true });
                expect(pair[other].scene.trapSpriteAt(2, 1)).toBe(true);
                expect(pair[other].refreshMinimap).toHaveBeenCalled();
            } finally {
                pair.host.sync.stopFloor();
                pair.guest.sync.stopFloor();
                vi.useRealTimers();
            }
        });
    }
});
