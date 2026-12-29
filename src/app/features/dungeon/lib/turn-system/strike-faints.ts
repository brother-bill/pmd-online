/** One foe's faint, playing or due to. */
export interface StrikeFaint {
    /** Resolves when the faint has played. It starts by itself. */
    readonly played: Promise<void>;
    /** When it started, on the engine's clock; null until then. */
    startedAt(): number | null;
}

/**
 * The foes one strike felled faint together (doc 07 §3.5), like the hits
 * that felled them: each starts `staggerMs` after the one before it,
 * or as soon as that one is done (a faint off screen takes no time).
 *
 * Only the pictures overlap. The engine still settles the foes one at a
 * time, in order, and each waits here for its own faint before it leaves the
 * board, so its experience, Aftermath, removal, recruit question and drops
 * come when they always did, and so do the draws they make.
 *
 * The first foe to ask starts the row, itself first: what its defeat does
 * before its faint (the EXP, a move to learn) still comes before any falls.
 */
export class StrikeFaints<Foe extends object> {
    private row: Map<Foe, StrikeFaint> | null = null;

    /**
     * @param foes the felled foes, in the order they settle.
     * @param play starts one body's faint, or does nothing for a body that has left the board.
     */
    constructor(
        private readonly foes: readonly Foe[],
        private readonly clock: { now(): number; delay(ms: number): Promise<void> },
        private readonly play: (foe: Foe) => Promise<void> | undefined,
        /** How long after one faint the next starts, asked as each starts. */
        private readonly staggerMs: () => number,
    ) {}

    /** `foe`'s faint; undefined for a body that is not in the row, whose faint is its own. */
    of(foe: Foe): StrikeFaint | undefined {
        const at = this.foes.indexOf(foe);
        if (at < 0) return undefined;
        this.row ??= this.start(this.foes.slice(at));
        return this.row.get(foe);
    }

    private start(foes: readonly Foe[]): Map<Foe, StrikeFaint> {
        const row = new Map<Foe, StrikeFaint>();
        let due: Promise<void> | undefined;
        for (const foe of foes) {
            let startedAt: number | null = null;
            const begin = async () => {
                startedAt = this.clock.now();
                await this.play(foe);
            };
            const played = due ? due.then(begin) : begin();
            // One that fails still fails its own foe's wait, and holds up nobody else's.
            const over = played.catch(() => undefined);
            const stagger = () => this.clock.delay(this.staggerMs());
            due = Promise.race([over, due ? due.then(stagger) : stagger()]);
            row.set(foe, { played, startedAt: () => startedAt });
        }
        return row;
    }
}
