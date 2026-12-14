/**
 * Share seed (the Discord thread on sharing seeds, owner 2026-12-12): what
 * the dungeon menu's Share seed row offers for the run in play.
 *
 * Only an expedition's seed is shareable: a registry dungeon entered as
 * itself, a rescue and a party run included (`capRunKind() ===
 * 'expedition'`). The seed travels as an expedition code
 * (`mintMissionCode`, as `RescueCodeService.missionCodeFor`), the one way a player can start a
 * run on somebody else's seed, and that code carries the generator version
 * (`GENERATOR_VERSION`), so a game whose floors moved refuses it by name. The
 * pit, a raid, the tutorial, a story run and a dojo bout build their floors
 * on rules a code cannot carry, so they have nothing to share.
 *
 * What a shared seed fixes is `floor-contents.ts`'s rule: the layout, the
 * wild Pokémon and the pool each item tile draws from; the items themselves
 * and every shiny coat are rolled again on every run.
 *
 * The seed shown and carried is the run's PUBLIC seed (doc 87 §9.2.1), never
 * the layout seed the server's salt turned it into. An offline run's line
 * says "offline seed" and its code carries the offline bit, so it plays the
 * same floors with no server. A run that knows only its layout seed (a board
 * rescue, a follower whose starter predates the field) is offline in the
 * same way: it shares that seed, which is the same floors.
 *
 * Free of Angular and Phaser.
 */
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import type { CapRunKind } from './progression/first-clear-cap';
import { codeSeedOf, type RunSeeds } from '../../../shared/lib/run-seeds/run-seeds';
import { GENERATOR_VERSION } from './dungeon-generator/generator-version';
import { formatRescueCode } from './rescue-code/rescue-code';
import { mintMissionCode } from './rescue-code/mint';

/** Everything the Share seed line says, already in the player's words. */
export interface SharedSeed {
    /** The dungeon's name in the player's language. */
    dungeon: string;
    /** The run's public seed, unsigned, as the code carries it. */
    seed: number;
    /** The seed is its own layout seed: the line says "offline seed" (doc 87 §9.2.3). */
    offline: boolean;
    /** The expedition code that starts a run on the seed, grouped for reading. */
    code: string;
    /** The game build (`BuildVersionService.label()`: `v2026.12.13+abc1234`, `dev` locally). */
    version: string;
    /** The floor generator's version the code was minted under. */
    generator: number;
}

/** The parts of `DungeonRunService` the share reads. */
export interface ShareSeedRun {
    capRunKind(): CapRunKind;
    dungeon(): DungeonDef | null;
    runSeeds(): RunSeeds;
}

/**
 * The run's seed to share, or null when this run has none to share (not an
 * expedition, or a dungeon the code cannot name). `name` is the dungeon's
 * name in the player's language, `version` the build's.
 */
export function sharedSeedFor(
    run: ShareSeedRun,
    name: (dungeon: DungeonDef) => string,
    version: string,
): SharedSeed | null {
    if (run.capRunKind() !== 'expedition') return null;
    const dungeon = run.dungeon();
    if (!dungeon) return null;
    const seed = codeSeedOf(run.runSeeds());
    const code = mintMissionCode(dungeon.id, seed);
    if (!code) return null;
    return {
        dungeon: name(dungeon),
        seed: seed.seed,
        offline: seed.offline,
        code: formatRescueCode(code),
        version,
        generator: GENERATOR_VERSION,
    };
}
