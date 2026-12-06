import { BALANCE } from '../../../../shared/config/balance.config';
import type { DishDef, IngredientStep } from '../../../../shared/config/cafe/recipes.config';
import { getDish, isCookedStep, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import type { KitchenGrid } from './kitchen-grid';
import { cellChebyshev, isChefWay } from './kitchen-grid';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { chefCell, chefMoveSpeed, griddleDish, gridOf, initKitchen, isCooked, stepKitchen, vesselBand, vesselTimer } from './kitchen-machine';
import type { KitchenDir, KitchenIntent, TickInput } from './kitchen-protocol';
import { cookTicks } from './kitchen-recipes';
import type { CheckpointMeta } from './kitchen-run';
import type { RestaurantCheckpoint } from './kitchen-run';
import { checkpointOf } from './kitchen-run';

/**
 * A scripted kitchen crew: reads a `KitchenState`, writes the intents its
 * chefs would press this tick. It exists so a WHOLE service can be played
 * without a human — `kitchen-golden.spec.ts` pins one, and doc 45's
 * two-client probe and `measure:kitchen` (R9) drive one — and so it plays
 * only through the wire vocabulary a player has (`mv` / `ia` / `wk`): if the
 * bot can cook a dish, a player on a pad can.
 *
 * Deterministic by construction: its decisions are a function of the state
 * it is shown and its own memory, iterated in fixed orders, with no clock
 * and no randomness. Two runs of the same service produce the same inputs.
 *
 * Not clever, on purpose. One job per chef (take an order, bus and wash, or
 * cook one ticket start to finish), a reservation per station so two chefs
 * never reach for the same pot, and breadth-first walking cell to cell. It
 * cooks well enough to serve most of a service and lose a few customers —
 * which is what a golden wants: every branch of the machine exercised.
 *
 * A TIMED dish (a steak) is the one exception to "start to finish": it is
 * two jobs, as a person cooks it — put it straight on a stove (or in an
 * empty pan on a day that has them), go and do something else, and come back
 * with a plate when it nears the band the ticket asks for (`TIMED_LEAD`).
 * Which ticket each stove is cooking for is the crew's memory (`onStove`), not
 * the state's.
 */

type Cmd =
    /** Walk until standing in reach of this station cell. */
    | { go: number }
    /** Press interact on the cell; `expect` is checked the tick after. */
    | { ia: number; expect?: (s: KitchenState) => boolean }
    /** Hold work on the cell until `until`. */
    | { work: number; until: (s: KitchenState) => boolean }
    /** Stand still until `until`. */
    | { wait: (s: KitchenState) => boolean; why?: string };

type Job = Generator<Cmd, void, KitchenState>;

interface ChefMemory {
    job: Job | null;
    cmd: Cmd | null;
    /** The `ia` of the current command has been sent. */
    sent: boolean;
    /** `lagged`: the tick it was sent on, and the chef's bonk count then — a bonk says it failed. */
    sentAt: number;
    bonks: number;
    tries: number;
    /** Ticks spent on the current command. */
    age: number;
    seq: number;
    /** `lagged` only: the walk under way — pressed, and not yet seen to stop. */
    walk: Walk | null;
    /** `lagged` only: the press to go back to once a re-walk arrives (it bonked out of reach). */
    then: Cmd | null;
}

/**
 * A `lagged` walk: every turn of the path and the stop, each pressed at the
 * tick it is due — the gaps between presses are what a link preserves, where
 * the moment the first one lands is not.
 */
interface Walk {
    presses: { at: number; d: KitchenDir }[];
    /** Presses already made. */
    made: number;
    /** The `go` this walk is for (done once its stop is pressed); null for a stray stop. */
    go: number | null;
    /** The state has shown the chef walking one of its ways — it landed. */
    seen: boolean;
    /** Past this with the walk never seen, it was lost on the wire. */
    giveUpAt: number;
}

export interface KitchenBotOptions {
    /**
     * The bot's presses land a round trip late (a guest's, through a party
     * session — `KitchenAutopilot`). Steering by feedback then overshoots by
     * the lag and oscillates, and an `ia` retried the tick after it was sent
     * is a second press, so a lagged bot instead walks in open-loop legs
     * (start and stop pressed a leg's length apart, the next leg planned
     * only once the state shows the chef stopped) and waits `ACK_TICKS` for a
     * press's effect before pressing again. Everything it decides is still a
     * function of the states and its memory, so every client's copy agrees.
     * Off, the bot is the golden's, input for input.
     */
    lagged?: boolean;
}

/** Ticks a command may take before the job is abandoned (a stuck bot is a bug, not a hang). */
const COMMAND_TIMEOUT = 1200;
/**
 * A lagged crew gives up on a command sooner (20 s — any cook time), so a
 * chef waiting on a station that a given-up job left in a mess is soon free
 * to clear it (`debris`) rather than stand there for a minute.
 */
const LAGGED_COMMAND_TIMEOUT = 400;
const U = BALANCE.restaurant.cellUnits;
/** A lagged press waits this long for its effect before it is pressed again (2 s: any sane round trip). */
const ACK_TICKS = 40;
/** A lagged walk never seen to land within this many ticks of its stop was lost on the wire. */
const WALK_GIVE_UP = 40;
/**
 * A chef sets off to plate a timed dish this many ticks before it
 * reaches the ticket's band (4 s: a plate from the rack and the walk back),
 * and waits at the stove with the plate for the rest.
 */
const TIMED_LEAD = 80;

/** The machine's current straight-line step, including run movement upgrades. */
function straightSpeed(state: Pick<KitchenState, 'appliances'>): number {
    return chefMoveSpeed(state.appliances, false);
}

export class KitchenBot {
    private readonly mem: ChefMemory[] = [];
    /** Station cell → chef that reserved it. */
    private readonly reserved = new Map<number, number>();
    /** Customer group / order id → chef handling it. */
    private readonly claimed = new Map<number, number>();
    /** Stove cell → the order (and its dish) whose timed dish is cooking on it — put on by one job, plated by another. */
    private readonly onStove = new Map<number, { order: number; dish: string }>();

    private readonly lagged: boolean;

    /** @param chefs the chef indices this bot plays (default: all of them). */
    constructor(
        private readonly chefs?: readonly number[],
        options: KitchenBotOptions = {},
    ) {
        this.lagged = options.lagged === true;
    }

    /**
     * The inputs for the NEXT tick, given the state after the last one.
     * Outside a service (the countdown, a run's results, planning and its
     * end) the crew stands still and forgets its jobs — the next day's room
     * is a new room — but keeps counting its seqs, which the machine's
     * watermarks carry across the day.
     */
    plan(state: KitchenState): TickInput[] {
        if (state.phase !== 'service' && state.phase !== 'lastOrders') {
            this.forget();
            return [];
        }
        const grid = gridOf(state);
        const out: TickInput[] = [];
        const who = this.chefs ?? state.chefs.map((_, i) => i);
        for (const c of who) {
            if (!state.chefs[c] || state.chefs[c].parked) continue;
            for (const intent of this.drive(state, grid, c)) {
                const mem = this.memory(c);
                mem.seq += 1;
                out.push({ c, q: mem.seq, i: intent });
            }
        }
        return out;
    }

    /**
     * What each chef is doing, for a probe to print — `go 34`, `ia 12`,
     * `work 40`, `wait`, with the ticks spent on it; `-` with no job.
     */
    describe(): string[] {
        return this.mem.map(mem => {
            const cmd = mem?.cmd;
            if (!cmd) return '-';
            const [kind] = Object.keys(cmd).filter(key => key !== 'why' && key !== 'expect' && key !== 'until');
            const at = 'go' in cmd ? cmd.go : 'ia' in cmd ? cmd.ia : 'work' in cmd ? cmd.work : (cmd.why ?? '');
            return `${kind}${at === '' ? '' : ` ${at}`} (${mem.age})`;
        });
    }

    /** Stamp `intent` as chef `c`'s next seq — for a script that presses beside the bot (a run's planning). */
    press(c: number, intent: KitchenIntent): TickInput {
        const mem = this.memory(c);
        mem.seq += 1;
        return { c, q: mem.seq, i: intent };
    }

    private forget(): void {
        for (const mem of this.mem) {
            if (!mem) continue;
            mem.job?.return();
            mem.job = null;
            mem.cmd = null;
            mem.sent = false;
            mem.tries = 0;
            mem.age = 0;
            mem.walk = null;
            mem.then = null;
        }
        this.reserved.clear();
        this.claimed.clear();
        this.onStove.clear();
    }

    private memory(c: number): ChefMemory {
        this.mem[c] ??= {
            job: null,
            cmd: null,
            sent: false,
            sentAt: 0,
            bonks: 0,
            tries: 0,
            age: 0,
            seq: 0,
            walk: null,
            then: null,
        };
        return this.mem[c];
    }

    // ─── the per-chef driver ───

    private drive(s: KitchenState, grid: KitchenGrid, c: number): KitchenIntent[] {
        const mem = this.memory(c);
        const chef = s.chefs[c];
        const stop = (): KitchenIntent[] =>
            chef.move === 0 ? [] : [{ kind: 'mv', d: 0, x: chef.x, y: chef.y }];

        // A lagged walk's presses go out on time, whatever the job is doing.
        if (this.lagged) {
            const due = this.walkOn(s, c);
            if (due) return due;
        }

        for (let guard = 0; guard < 8; guard++) {
            if (!mem.cmd && mem.then) {
                // Walked back into reach: the press that bonked, again.
                mem.cmd = mem.then;
                mem.then = null;
                mem.sent = false;
            }
            if (!mem.cmd) {
                if (!mem.job) mem.job = this.assign(s, grid, c);
                if (!mem.job) return stop();
                const next = mem.job.next(s);
                if (next.done) {
                    mem.job = null;
                    continue;
                }
                mem.cmd = next.value;
                mem.sent = false;
                mem.tries = 0;
                mem.age = 0;
            }
            const cmd = mem.cmd;
            mem.age += 1;
            if (mem.age > (this.lagged ? LAGGED_COMMAND_TIMEOUT : COMMAND_TIMEOUT)) {
                this.abort(c, s);
                continue;
            }
            if ('go' in cmd && this.lagged) {
                const walk = mem.walk;
                if (walk) {
                    // Its stop is pressed: arrived, as far as anything this
                    // chef presses next is concerned — it lands after the stop.
                    if (walk.go === cmd.go && walk.made === walk.presses.length) {
                        mem.cmd = null;
                        continue;
                    }
                    return [];
                }
                const pressed = this.startWalk(s, grid, c, cmd.go);
                if (pressed === null) {
                    mem.cmd = null;
                    continue;
                }
                return pressed;
            }
            if ('go' in cmd) {
                const dir = this.steer(s, grid, c, cmd.go);
                if (dir === null) {
                    mem.cmd = null;
                    continue;
                }
                return chef.move === dir ? [] : [{ kind: 'mv', d: dir, x: chef.x, y: chef.y }];
            }
            if ('wait' in cmd) {
                if (cmd.wait(s)) {
                    mem.cmd = null;
                    continue;
                }
                return stop();
            }
            if ('work' in cmd) {
                if (cmd.until(s)) {
                    mem.cmd = null;
                    continue;
                }
                if (chef.work === cmd.work) return stop();
                if (this.lagged && mem.sent && s.tick - mem.sentAt < ACK_TICKS) return stop();
                mem.tries += 1;
                if (mem.tries > 40) {
                    this.abort(c, s);
                    continue;
                }
                if (this.lagged) {
                    mem.sent = true;
                    mem.sentAt = s.tick;
                }
                return [...stop(), { kind: 'wk', on: 1, c: cmd.work }];
            }
            // ia
            if (mem.sent && (!cmd.expect || cmd.expect(s))) {
                mem.cmd = null;
                continue;
            }
            if (mem.sent && this.lagged) {
                // The effect is a round trip away: wait for it — or for the
                // bonk that says it failed — before pressing again. Out of
                // reach (a walk that landed short), walk back first.
                const bonked = chef.bonk !== mem.bonks;
                if (!bonked && s.tick - mem.sentAt < ACK_TICKS) return [];
                if (bonked && !mem.walk && cellChebyshev(grid, chefCell(grid, chef), cmd.ia) > BALANCE.restaurant.reachCells) {
                    mem.tries += 1;
                    if (mem.tries > 3) {
                        this.abort(c, s);
                        continue;
                    }
                    mem.then = cmd;
                    mem.cmd = { go: cmd.ia };
                    continue;
                }
            }
            if (mem.sent) {
                mem.tries += 1;
                if (mem.tries > 3) {
                    this.abort(c, s);
                    continue;
                }
            }
            mem.sent = true;
            mem.sentAt = s.tick;
            mem.bonks = chef.bonk;
            // Lagged, a walk's own stop is already pressed ahead of this.
            return [...(this.lagged && mem.walk ? [] : stop()), { kind: 'ia', c: cmd.ia }];
        }
        return stop();
    }

    /** Give up on a job: release what it held, and tidy the chef's hands next. */
    private abort(c: number, s: KitchenState): void {
        const mem = this.memory(c);
        mem.job?.return();
        mem.cmd = null;
        mem.job = s.chefs[c].held >= 0 ? this.tidy(c) : null;
    }

    /**
     * Walk direction toward standing in reach of `target`, or null once there.
     * Breadth-first over where a chef may walk (the aisle too) to the nearest
     * cell within reach, then cell centre to cell centre, one axis at a time.
     */
    private steer(s: KitchenState, grid: KitchenGrid, c: number, target: number): KitchenDir | null {
        const chef = s.chefs[c];
        // Half a tick of travel: the window is wider than one step, so a
        // walker lands in it instead of stepping back and forth over it.
        const centreSlack = Math.floor(straightSpeed(s) / 2);
        const here = chefCell(grid, chef);
        const path = walkPath(grid, here, target);
        const cx = (here % grid.w) * U + U / 2;
        const cy = Math.floor(here / grid.w) * U + U / 2;
        const centred = Math.abs(chef.x - cx) <= centreSlack && Math.abs(chef.y - cy) <= centreSlack;
        if (path === null || path.length === 0) {
            if (centred || path === null) return null;
            return toward(chef.x, chef.y, cx, cy);
        }
        // Finish centring on this cell before turning, so a doorway never snags.
        const next = path[0];
        const nx = (next % grid.w) * U + U / 2;
        const ny = Math.floor(next / grid.w) * U + U / 2;
        if (!centred) {
            const sameRow = Math.floor(next / grid.w) === Math.floor(here / grid.w);
            if (sameRow && Math.abs(chef.y - cy) > centreSlack) return toward(chef.x, chef.y, chef.x, cy);
            if (!sameRow && Math.abs(chef.x - cx) > centreSlack) return toward(chef.x, chef.y, cx, chef.y);
        }
        return toward(chef.x, chef.y, nx, ny);
    }

    /**
     * A lagged walk under way: its next press, once due — or `[]` while one
     * is still to come (nothing else is pressed mid-walk). Null once every
     * press is made, and the walk forgotten once the state shows the chef
     * walked it and stopped (or it never landed).
     */
    private walkOn(s: KitchenState, c: number): KitchenIntent[] | null {
        const mem = this.memory(c);
        const walk = mem.walk;
        if (!walk) return null;
        const chef = s.chefs[c];
        if (chef.move !== 0 && walk.presses.some(press => press.d === chef.move)) walk.seen = true;
        if (walk.made < walk.presses.length) {
            const press = walk.presses[walk.made];
            if (s.tick < press.at) return [];
            walk.made += 1;
            return [{ kind: 'mv', d: press.d, x: chef.x, y: chef.y }];
        }
        const settled = walk.seen ? chef.move === 0 : s.tick >= walk.giveUpAt;
        if (settled) mem.walk = null;
        return null;
    }

    /**
     * Plan and make the first press of a lagged walk toward standing in reach
     * of `target` — null once there. From where the state says the chef
     * stands: centre on the cell's other axis (so a doorway never snags),
     * then each straight run of the path, turning at the centre of its last
     * cell, then stop. Every press is timed from the one before by the run's
     * length at walking speed, so the whole path is on the wire at once and
     * costs one round trip, not one per turn.
     */
    private startWalk(s: KitchenState, grid: KitchenGrid, c: number, target: number): KitchenIntent[] | null {
        const chef = s.chefs[c];
        const mem = this.memory(c);
        const speed = straightSpeed(s);
        // A whole-tick leg ends within half a step of its target. One extra
        // unit covers an odd step split that the unlagged tolerance straddles.
        const legSlack = Math.floor(speed / 2) + 1;
        if (chef.move !== 0) {
            // Still walking from before (a job given up mid-walk): stop first.
            mem.walk = { presses: [{ at: s.tick, d: 0 }], made: 0, go: null, seen: true, giveUpAt: s.tick + WALK_GIVE_UP };
            return this.walkOn(s, c);
        }
        const here = chefCell(grid, chef);
        const path = walkPath(grid, here, target);
        if (path === null) return null;
        const centreX = (cell: number) => (cell % grid.w) * U + U / 2;
        const centreY = (cell: number) => Math.floor(cell / grid.w) * U + U / 2;
        const legs: { d: KitchenDir; ticks: number }[] = [];
        let x = chef.x;
        let y = chef.y;
        const run = (axis: 'x' | 'y', to: number) => {
            const from = axis === 'x' ? x : y;
            if (Math.abs(to - from) <= legSlack) return;
            const ticks = Math.max(1, Math.round(Math.abs(to - from) / speed));
            const d: KitchenDir = axis === 'x' ? (to > from ? 3 : 7) : to > from ? 5 : 1;
            legs.push({ d, ticks });
            const at = from + Math.sign(to - from) * ticks * speed;
            if (axis === 'x') x = at;
            else y = at;
        };
        if (path.length === 0) {
            run('x', centreX(here));
            run('y', centreY(here));
        } else {
            let from = here;
            for (let i = 0; i < path.length; ) {
                const step = path[i] - from;
                const horizontal = Math.abs(step) === 1;
                // Square up on the other axis before the run, as the unlagged steer does.
                if (horizontal) run('y', centreY(from));
                else run('x', centreX(from));
                let end = path[i];
                while (i + 1 < path.length && path[i + 1] - path[i] === step) end = path[++i];
                i += 1;
                if (horizontal) run('x', centreX(end));
                else run('y', centreY(end));
                from = end;
            }
        }
        if (legs.length === 0) return null;
        const presses: { at: number; d: KitchenDir }[] = [];
        let at = s.tick;
        for (const leg of legs) {
            presses.push({ at, d: leg.d });
            at += leg.ticks;
        }
        presses.push({ at, d: 0 });
        mem.walk = { presses, made: 0, go: target, seen: false, giveUpAt: at + WALK_GIVE_UP };
        return this.walkOn(s, c);
    }

    // ─── the planner ───

    private assign(s: KitchenState, grid: KitchenGrid, c: number): Job | null {
        if (s.chefs[c].held >= 0) return this.tidy(c);

        // ½. A timed dish nearing its band: go and plate it before it overcooks.
        const due = this.stoveDue(s, grid);
        if (due) return this.finishTimed(c, due.stove, due.order, due.dish);

        // 1. A waving table: take the order.
        for (const group of s.customers) {
            if (group.phase === 'waiting' && group.table >= 0 && !this.claimed.has(group.id)) {
                return this.takeOrder(c, group.id, grid.stations[group.table].c);
            }
        }
        // 1½. Lagged: what a given-up job left behind, before anyone waits on it.
        if (this.lagged) {
            const debris = this.debris(s, grid, c);
            if (debris) return debris;
        }
        const plates = s.cells.reduce(
            (sum, cell, i) => sum + (grid.stations[i].kind === 'rack' ? cell.count : 0),
            0,
        );
        const dirty = grid.tables.find(
            t => s.cells[t].count > 0 && !this.reserved.has(grid.stations[t].c),
        );
        const sink = grid.stations.findIndex(
            (st, i) => st.kind === 'sink' && s.cells[i].count > 0 && !this.reserved.has(st.c),
        );
        // 2. Out of plates: bus and wash before anything else.
        if (plates <= 1) {
            if (sink >= 0) return this.wash(c, grid.stations[sink].c);
            if (dirty !== undefined) return this.bus(c, grid, grid.stations[dirty].c);
        }
        // 3. Cook the oldest ticket nobody has — a timed one only while a stove is free for it.
        const cooking = new Set([...this.onStove.values()].map(on => on.order));
        for (const order of s.orders) {
            if (order.served || this.claimed.has(order.id) || cooking.has(order.id)) continue;
            const dish = getDish(order.dish);
            if (!dish) continue;
            if (isTimedDish(dish)) {
                if (this.freeStove(s, grid) >= 0) return this.startTimed(c, order.id, dish);
                continue;
            }
            return this.cook(c, order.id, dish);
        }
        // 4. Nothing to cook: tidy the dining room.
        if (dirty !== undefined) return this.bus(c, grid, grid.stations[dirty].c);
        if (sink >= 0) return this.wash(c, grid.stations[sink].c);
        return null;
    }

    /**
     * A lagged crew gives up on more jobs (a press a round trip late, a walk
     * a burst short), and a job given up leaves things where it was: a pan on
     * a counter no stove job will look for, plates on counters the rack is
     * waiting for, half a drink in the press. Nobody's reservation covers
     * them, so the first free chef clears them — the vessel back on an empty
     * stove, everything else into their hands and `tidy`'s care.
     */
    private debris(s: KitchenState, grid: KitchenGrid, c: number): Job | null {
        const emptyStove = grid.stations.some((st, i) => st.kind === 'stove' && s.cells[i].holds.length === 0 && !this.reserved.has(st.c));
        for (let i = 0; i < grid.stations.length; i++) {
            const st = grid.stations[i];
            const cell = s.cells[i];
            if (this.reserved.has(st.c) || cell.holds.length === 0) continue;
            const item = s.items[cell.holds[0]];
            if (!item) continue;
            if (st.kind === 'counter' || st.kind === 'pass') {
                if (item.kind === 'pot' || item.kind === 'pan') {
                    if (emptyStove) return this.restore(c, st.c, item.kind, (item.contents ?? []).length > 0);
                    continue;
                }
                return this.clear(c, st.c);
            }
            if (st.kind === 'board' && cell.worker < 0) return this.clear(c, st.c);
            if (st.kind === 'press' && cell.progress >= cookTicks('press', cell.holds.length)) return this.clear(c, st.c);
        }
        return null;
    }

    // ─── timed dishes ───

    /**
     * Where the next steak goes, nobody's: a stove whose pan is empty (or
     * burnt) first, as a cook on a menu day reaches for the pan that is
     * there, else a bare stove or one holding burnt griddle food — a timed
     * dish cooks on the stove itself. -1 for none.
     */
    private freeStove(s: KitchenState, grid: KitchenGrid): number {
        let bare = -1;
        for (let at = 0; at < grid.stations.length; at++) {
            const st = grid.stations[at];
            if (st.kind !== 'stove' || this.reserved.has(st.c) || this.onStove.has(st.c)) continue;
            const top = s.items[s.cells[at].holds[0]];
            if (top?.kind === 'pan' && (top.burnt || (top.contents ?? []).length === 0)) return st.c;
            if (bare < 0 && (!top || (top.burnt && griddleDish(top) !== null))) bare = st.c;
        }
        return bare;
    }

    /**
     * The stove to go and plate now: the one whose dish reaches its ticket's
     * band soonest, once that is inside `TIMED_LEAD` (or it is already there).
     * A dish whose ticket has gone (they walked out) is aimed at well done and
     * goes to whoever wants it then.
     */
    private stoveDue(s: KitchenState, grid: KitchenGrid): { stove: number; order: number; dish: string } | null {
        let best: { stove: number; order: number; dish: string; left: number } | null = null;
        for (const [stove, { order: orderId, dish }] of this.onStove) {
            if (this.reserved.has(stove)) continue;
            const pan = s.items[s.cells[grid.stationAt[stove]]?.holds[0]];
            const timer = pan ? vesselTimer(s, pan) : null;
            if (!pan || !timer) {
                this.onStove.delete(stove);
                continue;
            }
            const order = s.orders.find(o => o.id === orderId && !o.served);
            const left = timer.ticks.bands[order?.done ?? 2] - pan.progress;
            if (left <= TIMED_LEAD && (!best || left < best.left)) best = { stove, order: orderId, dish, left };
        }
        return best && { stove: best.stove, order: best.order, dish: best.dish };
    }

    /** Put one timed dish on a free stove or pan — binning burnt food first — and leave it cooking. */
    private *startTimed(c: number, orderId: number, dish: DishDef): Job {
        this.claimed.set(orderId, c);
        try {
            const component = dish.components[0];
            if (!isCookedStep(component)) return;
            let stove = -1;
            yield {
                why: 'stove',
                wait: s => {
                    stove = this.freeStove(s, gridOf(s));
                    if (stove >= 0) this.reserve(stove, c);
                    return stove >= 0;
                },
            };
            const before = yield { wait: () => true };
            const grid = gridOf(before);
            const top = before.items[before.cells[grid.stationAt[stove]].holds[0]];
            if (top?.burnt) {
                const bin = grid.stations.find(st => st.kind === 'bin');
                if (!bin) return;
                const pan = top.kind === 'pan';
                yield { go: stove };
                yield { ia: stove, expect: s => s.chefs[c].held >= 0 };
                yield { go: bin.c };
                // A pan comes back empty; burnt griddle food is gone.
                yield { ia: bin.c, expect: s => (pan ? !s.items[s.chefs[c].held]?.burnt : s.chefs[c].held < 0) };
                if (pan) {
                    yield { go: stove };
                    yield { ia: stove, expect: s => s.chefs[c].held < 0 };
                }
            }
            yield* this.fetch(c, component.of[0]);
            yield { go: stove };
            yield { ia: stove, expect: s => s.chefs[c].held < 0 };
            this.onStove.set(stove, { order: orderId, dish: dish.id });
        } finally {
            this.releaseAll(c);
        }
    }

    /** A plate from the rack, to the stove, and off the heat in the ticket's band — then to its table. */
    private *finishTimed(c: number, stove: number, orderId: number, dishId: string): Job {
        this.reserve(stove, c);
        this.claimed.set(orderId, c);
        try {
            const rack = yield* this.claimStation(c, 'rack', (s, i) => s.cells[i].count > 0);
            yield { go: rack };
            yield { ia: rack, expect: s => s.items[s.chefs[c].held]?.kind === 'plate' };
            this.reserved.delete(rack);
            yield { go: stove };
            let burnt = false;
            yield {
                why: 'band',
                wait: s => {
                    const pan = s.items[s.cells[gridOf(s).stationAt[stove]].holds[0]];
                    if (!pan || pan.burnt) {
                        burnt = true;
                        return true;
                    }
                    const order = s.orders.find(o => o.id === orderId && !o.served);
                    const band = vesselBand(s, pan) ?? -1;
                    return band >= (order?.done ?? 2);
                },
            };
            this.onStove.delete(stove);
            if (burnt) {
                yield* this.tidy(c);
                return;
            }
            yield { ia: stove, expect: s => (s.items[s.chefs[c].held]?.contents ?? []).length > 0 };
            this.reserved.delete(stove);
            let table = -1;
            yield {
                why: 'serve',
                wait: s => {
                    const plate = s.items[s.chefs[c].held];
                    const band = plate ? s.items[(plate.contents ?? [])[0]]?.done : undefined;
                    const open = s.orders.filter(o => !o.served && (o.id === orderId || (o.dish === dishId && !this.claimed.has(o.id))));
                    const order =
                        open.find(o => o.id === orderId && o.done === band) ??
                        open.find(o => o.done === band) ??
                        open.find(o => o.id === orderId);
                    if (order) {
                        this.claimed.set(order.id, c);
                        table = gridOf(s).stations[order.table].c;
                    }
                    return true;
                },
            };
            if (table < 0) {
                yield* this.tidy(c);
                return;
            }
            yield { go: table };
            yield { ia: table, expect: s => s.chefs[c].held < 0 };
        } finally {
            this.releaseAll(c);
        }
    }

    /** Take what sits on `cell` into hand, then tidy it away. */
    private *clear(c: number, cell: number): Job {
        this.reserve(cell, c);
        try {
            yield { go: cell };
            yield { ia: cell, expect: s => s.chefs[c].held >= 0 };
            this.reserved.delete(cell);
            yield* this.tidy(c);
        } finally {
            this.releaseAll(c);
        }
    }

    /** A stray pot or pan back on an empty stove — emptied in the bin on the way if it is full. */
    private *restore(c: number, cell: number, vessel: 'pot' | 'pan', full: boolean): Job {
        this.reserve(cell, c);
        try {
            const stove = yield* this.claimStation(c, 'stove', (s, i) => s.cells[i].holds.length === 0);
            yield { go: cell };
            yield { ia: cell, expect: s => s.items[s.chefs[c].held]?.kind === vessel };
            this.reserved.delete(cell);
            const bin = full ? gridOf((yield { wait: () => true })).stations.find(st => st.kind === 'bin') : undefined;
            if (bin) {
                yield { go: bin.c };
                yield { ia: bin.c, expect: s => (s.items[s.chefs[c].held]?.contents ?? []).length === 0 };
            }
            yield { go: stove };
            yield { ia: stove, expect: s => s.chefs[c].held < 0 };
        } finally {
            this.releaseAll(c);
        }
    }

    private reserve(cell: number, c: number): void {
        this.reserved.set(cell, c);
    }

    private releaseAll(c: number): void {
        for (const [cell, who] of [...this.reserved]) if (who === c) this.reserved.delete(cell);
        for (const [id, who] of [...this.claimed]) if (who === c) this.claimed.delete(id);
    }

    /**
     * Wait for a free station of `kind` passing `ok` — nearest the chef (or
     * `near`), ties in scan order — and reserve it. Returns its grid cell.
     */
    private *claimStation(
        c: number,
        kind: string | readonly string[],
        ok: (s: KitchenState, at: number) => boolean,
        near?: number,
    ): Generator<Cmd, number, KitchenState> {
        const kinds = typeof kind === 'string' ? [kind] : kind;
        let found = -1;
        yield {
            why: kinds.join('/'),
            wait: s => {
                const grid = gridOf(s);
                const here = near ?? chefCell(grid, s.chefs[c]);
                let best = Infinity;
                grid.stations.forEach((st, at) => {
                    if (!kinds.includes(st.kind) || this.reserved.has(st.c) || !ok(s, at)) return;
                    const d = cellChebyshev(grid, here, st.c);
                    if (d < best) {
                        best = d;
                        found = st.c;
                    }
                });
                if (found >= 0) this.reserve(found, c);
                return found >= 0;
            },
        };
        return found;
    }

    private *takeOrder(c: number, group: number, table: number): Job {
        this.claimed.set(group, c);
        try {
            yield { go: table };
            yield {
                ia: table,
                expect: s => !s.customers.some(g => g.id === group && g.phase === 'waiting'),
            };
        } finally {
            this.releaseAll(c);
        }
    }

    private *bus(c: number, grid: KitchenGrid, table: number): Job {
        this.reserve(table, c);
        const sink = grid.stations.find(st => st.kind === 'sink');
        try {
            yield { go: table };
            yield { ia: table, expect: s => s.items[s.chefs[c].held]?.kind === 'dirty' };
            if (!sink) return;
            this.reserved.delete(table);
            yield { go: sink.c };
            yield { ia: sink.c, expect: s => s.chefs[c].held < 0 };
            yield* this.washAt(c, sink.c);
        } finally {
            this.releaseAll(c);
        }
    }

    private *wash(c: number, sink: number): Job {
        try {
            yield* this.washAt(c, sink);
        } finally {
            this.releaseAll(c);
        }
    }

    private *washAt(c: number, sink: number): Generator<Cmd, void, KitchenState> {
        this.reserve(sink, c);
        yield { go: sink };
        yield {
            work: sink,
            until: s => {
                const grid = gridOf(s);
                return s.cells[grid.stationAt[sink]].count === 0;
            },
        };
    }

    /** Bring one prepared ingredient into hand: crate, then the board if it wants chopping. */
    private *fetch(c: number, step: IngredientStep): Generator<Cmd, void, KitchenState> {
        const crate = yield* this.claimCrate(step.item);
        if (crate < 0) throw new Error(`no crate for ${step.item}`);
        yield { go: crate };
        yield { ia: crate, expect: s => s.items[s.chefs[c].held]?.kind === 'ing' };
        if (step.via.length === 0) return;
        const board = yield* this.claimStation(c, 'board', (s, i) => s.cells[i].holds.length === 0);
        yield { go: board };
        yield { ia: board, expect: s => s.chefs[c].held < 0 };
        yield {
            work: board,
            until: s => {
                const item = s.items[s.cells[gridOf(s).stationAt[board]].holds[0]];
                return (item?.via ?? []).length >= step.via.length;
            },
        };
        yield { ia: board, expect: s => s.items[s.chefs[c].held]?.kind === 'ing' };
        this.reserved.delete(board);
    }

    private *claimCrate(item: string): Generator<Cmd, number, KitchenState> {
        let cell = -1;
        yield {
            why: 'crate',
            wait: s => {
                cell = gridOf(s).stations.find(st => st.kind === 'crate' && st.crate === item)?.c ?? -1;
                return true;
            },
        };
        return cell;
    }

    /**
     * One ticket, start to finish (§1.3 step 4). Vessels first — each pot or
     * pan is filled OFF the heat at a counter by the crates, then set on its
     * stove — and only then a plate, so a chef waiting on the one pot is not
     * also sitting on a clean plate somebody else needs.
     */
    private *cook(c: number, orderId: number, dish: DishDef): Job {
        this.claimed.set(orderId, c);
        try {
            const stoves: { stove: number; vessel: 'pot' | 'pan' }[] = [];
            let press = -1;
            let pressCount = 0;
            for (const component of dish.components) {
                if (!isCookedStep(component)) continue;
                if (component.vessel === 'press') {
                    press = yield* this.claimStation(c, 'press', (s, i) => s.cells[i].holds.length === 0);
                    pressCount = component.of.length;
                    for (const step of component.of) {
                        yield* this.fetch(c, step);
                        yield { go: press };
                        yield { ia: press, expect: s => s.chefs[c].held < 0 };
                    }
                    continue;
                }
                const vessel = component.vessel;
                const stove = yield* this.fillVessel(c, vessel, component.of);
                stoves.push({ stove, vessel });
            }

            let assembly = -1;
            if (dish.served === 'plate') {
                assembly = yield* this.claimStation(c, 'counter', (s, i) => s.cells[i].holds.length === 0);
                const rack = yield* this.claimStation(c, 'rack', (s, i) => s.cells[i].count > 0);
                yield { go: rack };
                yield { ia: rack, expect: s => s.items[s.chefs[c].held]?.kind === 'plate' };
                this.reserved.delete(rack);
                yield { go: assembly };
                yield { ia: assembly, expect: s => s.chefs[c].held < 0 };
            }
            for (const { stove, vessel } of stoves) {
                const vesselOn = (s: KitchenState) => s.items[s.cells[gridOf(s).stationAt[stove]].holds[0]];
                yield { go: stove };
                let burnt = false;
                yield {
                    why: 'cooked',
                    wait: s => {
                        const v = vesselOn(s);
                        // Lagged, a chef can reach the stove too late: a burnt
                        // vessel never cooks, so give the ticket back rather
                        // than stand over it. (Unlagged, the golden's crew
                        // waits the command out, as it always has.)
                        if (this.lagged && v?.burnt) burnt = true;
                        return burnt || (!!v && isCooked(v));
                    },
                };
                if (burnt) return;
                // Take the pot to the plate, then put it back (§2.3: both directions).
                yield { ia: stove, expect: s => s.items[s.chefs[c].held]?.kind === vessel };
                yield { go: assembly };
                yield {
                    ia: assembly,
                    expect: s => (s.items[s.chefs[c].held]?.contents ?? []).length === 0,
                };
                yield { go: stove };
                yield { ia: stove, expect: s => s.chefs[c].held < 0 };
                this.reserved.delete(stove);
            }
            for (const component of dish.components) {
                if (isCookedStep(component)) continue;
                yield* this.fetch(c, component);
                yield { go: assembly };
                yield { ia: assembly, expect: s => s.chefs[c].held < 0 };
            }
            if (press >= 0) {
                yield { go: press };
                yield {
                    why: 'pressed',
                    wait: s => s.cells[gridOf(s).stationAt[press]].progress >= cookTicks('press', pressCount),
                };
                yield { ia: press, expect: s => s.items[s.chefs[c].held]?.kind === 'bottle' };
                this.reserved.delete(press);
            }
            if (dish.served === 'plate') {
                yield { go: assembly };
                yield { ia: assembly, expect: s => s.items[s.chefs[c].held]?.kind === 'plate' };
                this.reserved.delete(assembly);
            }
            // Serve: this ticket's table, or any open ticket for the same dish.
            let table = -1;
            yield {
                why: 'serve',
                wait: s => {
                    const order =
                        s.orders.find(o => o.id === orderId && !o.served) ??
                        s.orders.find(o => o.dish === dish.id && !o.served && !this.claimed.has(o.id));
                    if (order) {
                        this.claimed.set(order.id, c);
                        table = gridOf(s).stations[order.table].c;
                    }
                    return true;
                },
            };
            if (table < 0) {
                yield* this.tidy(c);
                return;
            }
            yield { go: table };
            yield { ia: table, expect: s => s.chefs[c].held < 0 };
        } finally {
            this.releaseAll(c);
        }
    }

    /**
     * Claim a stove holding an empty (or burnt) `vessel`, take the vessel off
     * the heat, fill it at a counter by the first crate — off the stove it
     * does not cook, so a long fetch can never burn it — and set it back on.
     * Returns the stove cell, still reserved.
     */
    private *fillVessel(
        c: number,
        vessel: 'pot' | 'pan',
        of: readonly IngredientStep[],
    ): Generator<Cmd, number, KitchenState> {
        const stove = yield* this.claimStation(c, 'stove', (s, i) => {
            const item = s.items[s.cells[i].holds[0]];
            return item?.kind === vessel && (item.burnt || (item.contents ?? []).length === 0);
        });
        const before = yield { wait: () => true };
        const wasBurnt = !!before.items[before.cells[gridOf(before).stationAt[stove]].holds[0]]?.burnt;
        const bin = gridOf(before).stations.find(st => st.kind === 'bin');
        yield { go: stove };
        yield { ia: stove, expect: s => s.items[s.chefs[c].held]?.kind === vessel };
        if (wasBurnt && bin) {
            // Somebody's burnt pan: empty it in the bin first.
            yield { go: bin.c };
            yield { ia: bin.c, expect: s => !s.items[s.chefs[c].held]?.burnt };
        }
        const firstCrate = yield* this.claimCrate(of[0].item);
        const prep = yield* this.claimStation(
            c,
            ['counter', 'pass'],
            (s, i) => s.cells[i].holds.length === 0,
            firstCrate,
        );
        yield { go: prep };
        yield { ia: prep, expect: s => s.chefs[c].held < 0 };
        for (const step of of) {
            yield* this.fetch(c, step);
            yield { go: prep };
            yield { ia: prep, expect: s => s.chefs[c].held < 0 };
        }
        yield { ia: prep, expect: s => s.items[s.chefs[c].held]?.kind === vessel };
        this.reserved.delete(prep);
        yield { go: stove };
        yield { ia: stove, expect: s => s.chefs[c].held < 0 };
        return stove;
    }

    /** Empty the chef's hands: bin food, rack a clean plate, sink dirties, park a pot. */
    private *tidy(c: number): Job {
        try {
            for (let i = 0; i < 3; i++) {
                const s = yield { wait: () => true };
                const held = s.items[s.chefs[c].held];
                if (!held) return;
                const grid = gridOf(s);
                const find = (kind: string, ok: (at: number) => boolean = () => true) =>
                    grid.stations.find((st, at) => st.kind === kind && ok(at))?.c ?? -1;
                let target: number;
                if (held.kind === 'dirty') target = find('sink');
                else if (held.kind === 'pot' || held.kind === 'pan') {
                    target = find('stove', at => s.cells[at].holds.length === 0);
                    if (target < 0) target = find('counter', at => s.cells[at].holds.length === 0);
                } else if (held.kind === 'plate' && (held.contents ?? []).length === 0) target = find('rack');
                else target = find('bin');
                if (target < 0) return;
                yield { go: target };
                // Lagged, the next pass must not read the hands before this lands.
                yield { ia: target, expect: this.lagged ? s => s.chefs[c].held !== held.id : undefined };
            }
        } finally {
            this.releaseAll(c);
        }
    }
}

/**
 * Day 1 of a run as this crew cooks it in the pure machine, on the first of
 * `seeds` whose day is WON — and that run's checkpoint for day 2's planning
 * (§13.4), the very one a won day saves. Null when no seed's day is won, or
 * `setup` is not a run.
 *
 * It is how the two-client probe gets past a day its bots lost over a slow
 * link (`__pmdTestApi.restaurantPlantRun`): the day is earned by the same
 * crew under the same rules on an ideal clock, so nothing in the economy
 * moves to make it — no easier card, no softer loss rule, no gift in the
 * till. `setup.resume` is ignored: this plays a day, it does not load one.
 */
export function botWonCheckpoint(
    setup: KitchenSetup,
    meta: CheckpointMeta,
    seeds: readonly number[],
): RestaurantCheckpoint | null {
    if (!setup.run) return null;
    for (const seed of seeds) {
        const bot = new KitchenBot();
        let s = initKitchen({ ...setup, seed, resume: undefined });
        while (s.phase !== 'ended') s = stepKitchen(s, bot.plan(s));
        if (s.run?.status !== 'on') continue;
        const checkpoint = checkpointOf(stepKitchen(s, [{ h: { kind: 'next' } }]), meta);
        if (checkpoint) return checkpoint;
    }
    return null;
}

// ─── walking ───

function toward(x: number, y: number, tx: number, ty: number): KitchenDir {
    const dx = tx - x;
    const dy = ty - y;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 3 : 7;
    return dy > 0 ? 5 : 1;
}

/**
 * `walkPath`'s answers, per grid. The search reads nothing but the grid,
 * which is compiled once and shared by every state that walks it
 * (`compileKitchenGrid`), and an unlagged chef steers by it every tick of
 * every walk (`steer`): repeating the same searches was 38% of the solo
 * crew's time in `kitchen-day-one.spec.ts` (profiled 2026-12-04). A path
 * is shared, so callers only read it.
 */
const walkPaths = new WeakMap<KitchenGrid, Map<number, Map<number, readonly number[] | null>>>();

/**
 * Cells to walk from `from` to the nearest cell a chef may stand on
 * (`isChefWay`: the aisle too) in reach of `target` (Chebyshev ≤ 1),
 * excluding `from`. [] = already there; null = no way.
 */
function walkPath(grid: KitchenGrid, from: number, target: number): readonly number[] | null {
    let byFrom = walkPaths.get(grid);
    if (!byFrom) {
        byFrom = new Map();
        walkPaths.set(grid, byFrom);
    }
    let byTarget = byFrom.get(from);
    if (!byTarget) {
        byTarget = new Map();
        byFrom.set(from, byTarget);
    }
    let path = byTarget.get(target);
    if (path === undefined) {
        path = searchWalkPath(grid, from, target);
        byTarget.set(target, path);
    }
    return path;
}

function searchWalkPath(grid: KitchenGrid, from: number, target: number): readonly number[] | null {
    const inReach = (c: number) => cellChebyshev(grid, c, target) <= 1;
    if (inReach(from)) return [];
    const prev = new Map<number, number>([[from, -1]]);
    const queue = [from];
    const steps: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        const x = at % grid.w;
        const y = Math.floor(at / grid.w);
        for (const [dx, dy] of steps) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= grid.w || ny < 0 || ny >= grid.h) continue;
            const next = ny * grid.w + nx;
            if (prev.has(next) || !isChefWay(grid.kinds[next])) continue;
            prev.set(next, at);
            if (inReach(next)) {
                const path: number[] = [];
                for (let p = next; p !== from; p = prev.get(p)!) path.push(p);
                return path.reverse();
            }
            queue.push(next);
        }
    }
    return null;
}
