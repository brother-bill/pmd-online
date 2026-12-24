/**
 * The kitchen chef's pace, read off the machine's own ticks
 * (`__pmdTestApi.restaurantChefTrail`). No Playwright here, so
 * `src/testing/chef-pace.spec.ts` drives it; `kitchen-click.ts` records.
 */

/** The local chef on one applied tick: `move` is its direction (0 standing), `run` whether it sprints. */
export interface ChefTrailRow {
    tick: number;
    x: number;
    move: number;
    run: boolean;
}

/** The chef's pace: units a tick, and whether it ran. */
export interface ChefPace {
    unitsPerTick: number;
    sprinting: boolean;
}

/** The walk to measure: the direction and gait asked for, where it started, its clear run in units, and how many ticks. */
export interface PaceWalk {
    dir: number;
    run: boolean;
    x0: number;
    room: number;
    ticks: number;
}

/**
 * The pace over up to `ticks` ticks after the first one that moved the chef
 * as asked (it has stepped on that tick, so each tick after it is a whole
 * step of the machine's table). A tick ending at the run's end is left out:
 * what is there may have cut it short. Throws rather than read a pace off a
 * walk with fewer than two whole ticks, or one that stopped.
 */
export function chefPaceOver(trail: readonly ChefTrailRow[], { dir, run, x0, room, ticks }: PaceWalk): ChefPace {
    const from = trail.findIndex(row => row.move === dir && row.run === run);
    const walked = from < 0 ? [] : trail.slice(from);
    const rows = walked.filter(row => row.tick <= walked[0].tick + ticks && Math.abs(row.x - x0) < room);
    const first = rows[0];
    const last = rows[rows.length - 1];
    if (!first || last.tick - first.tick < 2) {
        throw new Error(`chefPace: fewer than two whole ticks before the chef from ${x0} reached the end of its ${room}-unit run: ${JSON.stringify(walked)}`);
    }
    for (let i = 1; i < rows.length; i++) {
        if (rows[i].x === rows[i - 1].x || rows[i].move === 0) {
            throw new Error(`chefPace: the chef stood still on tick ${rows[i].tick}: ${JSON.stringify(rows)}`);
        }
    }
    return { unitsPerTick: Math.abs(last.x - first.x) / (last.tick - first.tick), sprinting: rows.every(row => row.run) };
}
