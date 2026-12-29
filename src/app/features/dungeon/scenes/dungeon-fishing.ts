import { hashString } from '@singularity/pmd-contracts';

import type { DungeonCastOutcome, DungeonFishing } from '../../../core/services/fishing/dungeon-fishing';
import { BALANCE } from '../../../shared/config/balance.config';
import type { FishingRodId } from '../../../shared/config/fishing/fishing.config';
import { entityRef, logLine, type LogLine, type LogParams } from '../../../shared/lib/log-line/log-line';
import { mixSeed } from '../../../shared/lib/util/rng';

/**
 * Fishing in a floor's water, the scene's half (doc 27 §2.3): whether this
 * floor offers it, the cast behind `TurnEngine.onFish`, its log lines and the
 * floor's catch cap. The turn and the water beside the leader are the
 * engine's; the bite, the roll and the save are behind `DUNGEON_FISHING`.
 */

/** What a run has to say for `runAllowsFishing`. */
export interface FishingRunKind {
    isPit(): boolean;
    isDojo(): boolean;
    isTutorial?(): boolean;
    isSeeded?(): boolean;
}

/**
 * The rule wild recruiting follows (`onWildRecruit` in `dungeon.scene.ts`):
 * the Pit, the dojo, the tutorial and a seeded run write nothing to the
 * roster, so they catch nothing either.
 */
export function runAllowsFishing(run: FishingRunKind): boolean {
    return !run.isPit() && !run.isDojo() && !run.isTutorial?.() && !run.isSeeded?.();
}

export interface CastSeedParts {
    floorSeed: number;
    turnNumber: number;
    selfId: string;
    /** Casts already made on this turn: a sped-up leader acts more than once in one. */
    earlierThisTurn: number;
}

/**
 * The seed of one cast's own stream, never the floor's: two players casting
 * on the same turn roll apart, and so do two casts by one player in one turn.
 */
export function castSeed({ floorSeed, turnNumber, selfId, earlierThisTurn }: CastSeedParts): number {
    const seed = mixSeed(mixSeed(floorSeed, turnNumber), hashString(selfId));
    return earlierThisTurn === 0 ? seed : mixSeed(seed, earlierThisTurn);
}

const ROD_LINES: Readonly<Record<Exclude<FishingRodId, 'old'>, string>> = {
    good: 'dungeon.log.fish.rod-unlocked.good',
    super: 'dungeon.log.fish.rod-unlocked.super',
};

/** What the combat log says a cast came to, in order. */
export function castOutcomeLines(outcome: DungeonCastOutcome): LogLine[] {
    switch (outcome.kind) {
        case 'no-rod':
        case 'nothing':
            return [logLine('dungeon.log.fish.nothing')];
        case 'roster-full':
            // The line a wild gets at the cap, for a shiny too (doc 93 §5.3).
            return [
                logLine('story.register.cap.wild', {
                    species: entityRef('neutral', outcome.species),
                    cap: BALANCE.rosterCap,
                }),
            ];
        case 'storage-full':
            return [logLine('dungeon.log.fish.storage-full', { species: entityRef('neutral', outcome.species) })];
        case 'caught': {
            const lines = [
                logLine('dungeon.log.fish.caught', {
                    species: entityRef('neutral', outcome.species),
                    size: outcome.sizeCm,
                }),
            ];
            if (outcome.shiny) lines.push(logLine('dungeon.log.fish.shiny'));
            // The day's cap is said on the catch that reaches it and on every
            // catch it then stops from paying, as at the pond.
            const cap = BALANCE.fishTicketCapPerDay;
            if (outcome.ticketsAwarded > 0) {
                lines.push(logLine('dungeon.log.fish.tickets', { n: outcome.ticketsAwarded }));
                if (outcome.ticketCapReached) lines.push(logLine('dungeon.log.fish.ticket-cap-hit', { cap }));
            } else if (outcome.ticketCapReached) {
                lines.push(logLine('dungeon.log.fish.ticket-cap-reached', { cap }));
            }
            if (outcome.rodUnlocked) lines.push(logLine(ROD_LINES[outcome.rodUnlocked]));
            return lines;
        }
    }
}

/** What fishing borrows from the scene: live reads, never copies. */
export interface FloorFishingHost {
    readonly fishing: DungeonFishing;
    readonly run: FishingRunKind & { dungeonId(): string; floorSeed(floor: number): number };
    readonly selfId: string;
    floorNumber(): number;
    turnNumber(): number;
    /** The engine's read of the water beside the leader; false with no engine. */
    waterBeside(): boolean;
    say(key: string, params?: LogParams): void;
    report(where: string, error: unknown): void;
    /** A catch landed on the roster: its nickname (`DungeonScene.nameRecruit`). */
    name(rosterId: string): Promise<void>;
}

/** One floor's water. */
interface FishedFloor {
    readonly number: number;
    /** The run allows it and the player holds a rod: false until the rod's read lands. */
    available: boolean;
    /** Pokémon landed here. */
    landed: number;
    castTurn: number;
    castsThisTurn: number;
}

export class FloorFishing {
    private floor: FishedFloor | null = null;

    constructor(private readonly host: FloorFishingHost) {}

    /**
     * A floor's turn system is up: a new floor starts its count again and
     * reads once whether it can be fished. `continuesFloor` is a rebuild of
     * the floor already stood on (a leader switch), which keeps both.
     */
    async beginFloor(continuesFloor: boolean): Promise<void> {
        const number = this.host.floorNumber();
        if (continuesFloor && this.floor?.number === number) return;
        const floor: FishedFloor = { number, available: false, landed: 0, castTurn: -1, castsThisTurn: 0 };
        this.floor = floor;
        if (!runAllowsFishing(this.host.run)) return;
        try {
            floor.available = await this.host.fishing.hasRod();
        } catch (error) {
            this.host.report('dungeon/fishing-rod', error);
        }
    }

    /** Whether the ground menu lists Fish right now. */
    hereNow(): boolean {
        return this.floor?.available === true && this.host.waterBeside();
    }

    /** `TurnEngine.onFish`: one cast, or a free refusal once the floor's catches are spent. */
    async cast(): Promise<'spent' | 'refused'> {
        const { floor, host } = this;
        if (!floor?.available) return 'refused';
        if (floor.landed >= BALANCE.dungeonFishCatchesPerFloor) {
            host.say('dungeon.log.fish.quiet');
            return 'refused';
        }
        host.say('dungeon.log.fish.cast');
        const outcome = await this.roll(floor);
        if (outcome.kind === 'caught') floor.landed++;
        for (const line of castOutcomeLines(outcome)) host.say(line.key, line.params);
        if (outcome.kind === 'caught') await host.name(outcome.rosterId);
        return 'spent';
    }

    private async roll(floor: FishedFloor): Promise<DungeonCastOutcome> {
        const { host } = this;
        const turnNumber = host.turnNumber();
        if (floor.castTurn !== turnNumber) {
            floor.castTurn = turnNumber;
            floor.castsThisTurn = 0;
        }
        const seed = castSeed({
            floorSeed: host.run.floorSeed(floor.number),
            turnNumber,
            selfId: host.selfId,
            earlierThisTurn: floor.castsThisTurn++,
        });
        try {
            return await host.fishing.cast({ dungeonId: host.run.dungeonId(), floor: floor.number, seed });
        } catch (error) {
            // A save that failed under a cast must not take the turn loop
            // down with it: reported, and the line comes up empty.
            host.report('dungeon/fishing-cast', error);
            return { kind: 'nothing' };
        }
    }
}
