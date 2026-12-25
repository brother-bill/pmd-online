/**
 * Which of a save's runs on one seed a bag coming home is from.
 *
 * What has no room is owed under `loot:<dungeon>:<seed>:<item>`, and a seed
 * can be played twice: a shared one, or a party's run entered again. The
 * second run's loot was then refused as already paid, and lost. So the runs
 * on one seed are counted: the first keeps that id, which every receipt
 * already in a save has, and a later one adds its round (`<seed>#2`).
 *
 * The round is settled when a run is entered (`SaveService.runLootRound`),
 * before it can owe anything, and a resume keeps it: the same run asked to
 * pay again finds its own receipt.
 */

/** What a run's loot is owed under. `where` is the activity it is parked as (`SaveService.settleRunBag`). */
export function runLootKey(where: string, runSeed: number, round = 1): string {
    return `${where}:${runSeed}${round > 1 ? `#${round}` : ''}`;
}

/**
 * The round a receipt or an owed row's id belongs to, or null when it is not
 * one of `runSeed`'s. Any dungeon counts: the Pit owes under the dungeon its
 * floor borrows. A parked run's own ids carry a time (`suspendedRunKey`, the
 * `@`) and never collide.
 */
export function lootRoundOf(id: string, runSeed: number): number | null {
    const match = new RegExp(`^loot:(?:[^@]*:)?${runSeed}(?:#(\\d+))?:`).exec(id);
    return match ? Number(match[1] ?? 1) : null;
}

/** Every round flag of one activity: it has one run at a time, so one flag at most. */
export function runLootFlagPrefix(activityId: string): string {
    return `loot.run.${activityId}:`;
}

/** The story flag that remembers a run's round. Only a seed that was already paid on has one. */
export function runLootFlag(activityId: string, runSeed: number, round: number): string {
    return `${runLootFlagPrefix(activityId)}${runSeed}#${round}`;
}

/** The round remembered for this run, or null. */
export function rememberedLootRound(flags: Readonly<Record<string, boolean>>, activityId: string, runSeed: number): number | null {
    const mine = `${runLootFlagPrefix(activityId)}${runSeed}#`;
    const flag = Object.keys(flags).find(key => flags[key] && key.startsWith(mine));
    return flag ? Number(flag.slice(mine.length)) : null;
}
