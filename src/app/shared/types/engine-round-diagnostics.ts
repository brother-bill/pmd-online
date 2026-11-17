/** Where a turn engine's world-round ledger stands (`TurnEngine.roundDiagnostics`). */
export interface EngineRoundDiagnostics {
    /** `idle`: built, not yet running (floor reveal, cinematic). */
    state: 'idle' | 'running' | 'halted';
    lastProcessedRound: number;
    /** The round whose world tick is playing out now, if any. */
    activeRound: number | null;
    /** Completed rounds queued behind it. */
    pendingRounds: number[];
    /** Why the engine stopped taking rounds (`suspendRounds`), or null. */
    roundGap: string | null;
}
