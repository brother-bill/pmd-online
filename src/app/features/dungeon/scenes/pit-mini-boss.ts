import type { Scene } from 'phaser';
import type { LogParams } from '../../../shared/lib/log-line/log-line';
import { entityRef, logLine } from '../../../shared/lib/log-line/log-line';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { PMDAnimationDriver, sceneStillLive } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { BALANCE } from '../../../shared/config/balance.config';
import { pitMiniBossLevel } from '../../../shared/config/pit-config';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import { itemNameLine } from '../../../shared/lib/items/item-name';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { scaledBossMaxHp } from '../../multiplayer/lib/run-entrants';
import type { SharedEnemyRoster } from '../../multiplayer/lib/enemy-roster';
import { PIT_MINI_BOSS_DRAW, type PmdRecruitAsk } from '../../../shared/lib/recruit-ask/recruit-ask';
import type { RecruitModifiers } from '../lib/progression';
import {
    isPitMiniBossId,
    pitMiniBossAsks,
    pitMiniBossHpScale,
    pitMiniBossId,
    pitMiniBossItems,
    pitMiniBossShiny,
    pitMiniBossSpecies,
} from '../lib/pit-mini-boss';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { loadSpawnSprite, spawnArtDeadline } from '../lib/turn-system/enemy-spawner';
import { createFoeStats, getDefaultMoveset } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStats, FoeStrength } from '../lib/turn-system/entity-types';
import type { GridPosition } from '../../../shared/types/grid';
import type { TurnEngine } from '../lib/turn-system/turn-engine';

type Board = Pick<TurnEngine, 'findEnemyBody' | 'addEnemy' | 'stairsGuard'>;

/** What the mini boss borrows from `DungeonScene`, as live reads. */
export interface PitMiniBossHost {
    readonly stage: Scene;
    readonly pokemonLoader: Pick<PokemonLoaderService, 'loadPokemon'>;
    /** This floor's engine, or undefined between floors. */
    board(): Board | undefined;
    floor(): number;
    dungeonLevel(): number;
    runSeed(): number;
    /** The salt that floor's coats roll on. */
    coatSalt(floor: number): number;
    /** Every body beyond one player alone (`bossCrowd`). */
    crowd(): number;
    /** What the floor makes of its wild Pokémon, which the mini boss is one of. */
    strength(): FoeStrength | undefined;
    /** The party's word on who stands on this floor and who fell, or null solo. */
    partyRoster(): SharedEnemyRoster | null;
    /** Its tile in the arena, before the stairs, or null when this floor is none. */
    tile(): GridPosition | null;
    /** The staircase drawn again: locked while it stands, open once it fell. */
    drawStairs(): void;
    /** The team is still on its feet in the run: nothing is paid into one that ended. */
    running(): boolean;
    /** Did it already fall for this player on this run (`DungeonScene.bossTaken`)? */
    alreadyDown(): Promise<boolean>;
    /** It fell: on the run at once, which the next park writes. */
    markDown(): void;
    /** Into the run's bag for good, or false when it has no room. */
    keepItem(itemId: string, qty: number): boolean;
    /** Poké into what the run carries, kept by the next park with the mark beside it. */
    earn(poke: number): void;
    /** Owed in town instead, once however often it is asked. */
    oweItem(id: string, itemId: string, qty: number): void;
    /** This player's rank and leader's held item, as a boss's recruit roll reads them. */
    recruitMods(): Pick<RecruitModifiers, 'rankBonus' | 'itemBonus'>;
    /** It will ask to join: on the run, which the next park writes, until it is answered. */
    openAsk(ask: PmdRecruitAsk): void;
    /** Save the run as it stands, and the mark that outlives it. */
    park(): void;
    /** Put the open question to the player now (`askPitMiniBoss`). */
    raiseAsk(): void;
    say(key: string, params?: LogParams): void;
    /** The Pit bosses' line, over this body and in the log (`pit-boss-shout.ts`). */
    shout(species: string, entityId: string): void;
}

interface Guard {
    readonly floor: number;
    readonly species: string;
    readonly level: number;
    readonly board: Board;
    /** The body as last seen on this client's board: solo, its HP says whether it fell. */
    body?: DungeonEntity;
    /** Its fall is behind this player, paid or not. */
    settled: boolean;
}

/**
 * The Pit's mini boss, in its arena (doc 103 §2, §6): alone before the
 * stairs, which are shut until it falls. The rules of who and how strong are
 * `lib/pit-mini-boss.ts`, and the arena is `lib/boss/pit-mini-arena.ts`.
 *
 * **In a party** the floor host's roster is the word on it, as on any foe: it
 * stands, or is down, for everybody at once, whoever landed the last hit, and
 * each player on the floor is paid by their own client. Somebody who arrives
 * after the fall finds the stairs open and is paid nothing (`arrivedLate`).
 *
 * **A reload** before the fall starts the floor over, the mini boss with it.
 * The fall saves the run at once: the items in the bag, the Poké and the floor
 * marked (`PmdRunState.bossTakenFloor`, the mark a trial's prize leaves) are
 * one write, so a reload after it finds nobody, open stairs and nothing to be
 * given twice.
 *
 * **It may ask to join** (doc 103 §2.3): the question is opened in that same
 * save and put to the player by `pit-mini-boss-ask.ts`, so a page that closes
 * before the answer asks again on the resume.
 */
export class PitMiniBoss {
    private guard: Guard | null = null;

    constructor(private readonly host: PitMiniBossHost) {}

    /**
     * A floor it guards was built, or built again (`rebuilt`, the same floor
     * going on): stand it up from the floor's own `pool`, or take back the
     * body the rebuild carried over.
     */
    async arm(pool: readonly string[], rebuilt = false): Promise<void> {
        await this.standUp(pool, rebuilt);
        if (this.stands()) this.host.drawStairs();
    }

    private async standUp(pool: readonly string[], rebuilt: boolean): Promise<void> {
        const before = this.guard;
        this.guard = null;
        const board = this.host.board();
        const floor = this.host.floor();
        const species = pitMiniBossSpecies(this.host.runSeed(), floor, pool);
        if (!board || !species) return;
        const settled = (rebuilt && before?.floor === floor && before.settled) || (await this.host.alreadyDown());
        if (this.host.board() !== board) return;
        const guard: Guard = { floor, species, level: pitMiniBossLevel(floor), board, settled };
        this.guard = guard;
        board.stairsGuard = () => (this.stands() ? entityRef('foe', species) : null);
        if (settled) return;
        const carried = board.findEnemyBody(pitMiniBossId(floor));
        if (carried) {
            guard.body = carried;
            this.dress(carried);
            return;
        }
        if (rebuilt) return;
        const body = await this.build(guard);
        if (!body) return;
        guard.body = body;
        this.host.say('dungeon.log.floor.mini-boss', { name: entityRef('foe', species) });
    }

    /** Every frame: it fell, so this player is paid, once. */
    poll(): void {
        const guard = this.guard;
        if (!guard || guard.settled || this.host.board() !== guard.board || !this.host.running()) return;
        if (this.fate(guard) !== 'fell') return;
        guard.settled = true;
        this.host.drawStairs();
        this.pay(guard);
    }

    /**
     * We came onto a floor the party was already on (`adoptSharedFloor`), and
     * these had fallen by then. Its item is for whoever was here.
     */
    arrivedLate(fallen: readonly string[]): void {
        const guard = this.guard;
        if (!guard || guard.settled || !fallen.includes(pitMiniBossId(guard.floor))) return;
        guard.settled = true;
        this.host.drawStairs();
        this.host.markDown();
        this.host.park();
    }

    /** The party has just come in by the stairs, and the floor is in view: it says so. */
    greet(): void {
        const guard = this.guard;
        if (guard?.body && this.stands()) this.host.shout(guard.species, pitMiniBossId(guard.floor));
    }

    /** Its body on this client's board, while it is up. */
    body(): DungeonEntity | null {
        return this.stands() ? (this.guard?.body ?? null) : null;
    }

    /** Is it still up, so that the stairs are shut? */
    stands(): boolean {
        const guard = this.guard;
        return !!guard && !guard.settled && this.fate(guard) === 'stands';
    }

    /** Who this floor's mini boss is, for the list of what a foe here may pay (`floorFoes`). */
    foe(): { species: string; level: number } | null {
        return this.guard && { species: this.guard.species, level: this.guard.level };
    }

    /**
     * The stats of a body the party's roster names by its id
     * (`placeSharedEnemy`), or null for any other foe: the ones it was built
     * with on the host.
     */
    statsFor(enemyId: string, species: string, level: number): EntityStats | null {
        if (!isPitMiniBossId(enemyId)) return null;
        const stats = createFoeStats(species, level, this.host.strength());
        stats.maxHp = scaledBossMaxHp(stats.maxHp, pitMiniBossHpScale(this.host.crowd()));
        stats.hp = stats.maxHp;
        return stats;
    }

    /** What makes a body on this board the mini boss rather than a wild Pokémon of its species. */
    dress(body: DungeonEntity): void {
        // Statuses wear off it as off a boss, and it takes no wild recruit roll
        body.isBoss = true;
        body.holdsPost = true;
        if (body instanceof EnemyEntity) body.showNameplate(true);
    }

    private fate(guard: Guard): 'stands' | 'fell' | 'gone' {
        const id = pitMiniBossId(guard.floor);
        const roster = this.host.partyRoster();
        if (roster?.defeated.includes(id)) return 'fell';
        // Up on the host while our copy still loads
        if (roster?.enemies[id]) return 'stands';
        const body = guard.board.findEnemyBody(id);
        if (body) {
            guard.body = body;
            return 'stands';
        }
        return !roster && guard.body && guard.body.stats.hp <= 0 ? 'fell' : 'gone';
    }

    private pay(guard: Guard): void {
        const { host } = this;
        const run = { runSeed: host.runSeed(), coatSalt: host.coatSalt(guard.floor) };
        const { poke } = BALANCE.pitMiniBoss;
        // The mark first: the one save below holds it and all that is paid
        host.markDown();
        const items = pitMiniBossItems(run, guard.floor, host.dungeonLevel())
            .map(item => ({ ...item, kept: host.keepItem(item.itemId, item.qty) }));
        host.earn(poke);
        const asks = pitMiniBossAsks(run, guard.floor, host.recruitMods());
        if (asks) host.openAsk(this.question(guard));
        host.park();
        if (poke > 0) host.say('dungeon.log.item.pay-day-dropped', { name: entityRef('foe', guard.species), amount: poke });
        for (const { itemId, qty, kept } of items) {
            if (!kept) host.oweItem(`pit-mini:${run.runSeed}:${run.coatSalt}:${guard.floor}:${itemId}`, itemId, qty);
            host.say(kept ? 'story.gift.items.toBag' : 'story.gift.items.owed', {
                items: logLine('story.gift.items.row', { item: itemNameLine(itemId), qty }),
            });
        }
        if (asks) host.raiseAsk();
    }

    /** Its moves are left out: it joins with its level-up moves, as any boss does (`offerBossRecruit`). */
    private question({ floor, species, level, body }: Guard): PmdRecruitAsk {
        const { x, y } = body?.position ?? { x: 0, y: 0 };
        return { floor, draw: PIT_MINI_BOSS_DRAW, species, level, moves: [], x, y };
    }

    private async build(guard: Guard): Promise<EnemyEntity | null> {
        const { species, level, board, floor } = guard;
        const id = pitMiniBossId(floor);
        const moves = await getDefaultMoveset(species, level);
        const { spriteId } = getPMDSpriteInfo(species);
        const shiny = pitMiniBossShiny({ runSeed: this.host.runSeed(), coatSalt: this.host.coatSalt(floor) }, floor);
        const manager = await loadSpawnSprite(
            () => this.host.pokemonLoader.loadPokemon(this.host.stage, spriteId, species, { shiny, animations: animationsForMoves(moves) }),
            spawnArtDeadline(),
        );
        // The floor can go while its sprite loads
        if (this.host.board() !== board || this.guard !== guard) return null;
        if (!manager && !sceneStillLive(this.host.stage)) return null;
        const tile = this.host.tile();
        if (!tile) return null;
        // Art that will not come is worn by the Substitute, never an unguarded floor
        const driver = manager ? new PMDAnimationDriver(this.host.stage, manager) : PMDAnimationDriver.standIn(this.host.stage, spriteId);
        const stats = this.statsFor(id, species, level)!;
        const body = new EnemyEntity(id, species, spriteId, tile, this.host.stage, driver, stats, moves);
        body.isShiny = shiny;
        this.dress(body);
        // Refused, it is destroyed there
        return board.addEnemy(body) ? body : null;
    }
}
