/**
 * May this client put its OWN allies on the floor — the saved party, a
 * wild recruit's body? (doc 10 §1, doc 51 §3 E.)
 *
 * Party runs are leader-only: each player brings just their leader. A local
 * ally exists on one screen only, yet it takes tiles, fights and shifts the
 * enemy roster the next floor rolls, so one would desync every client.
 *
 * `partyRun` is `DungeonRunService.partyRun()`, the run's latch: set when a
 * party with peers was present at the run's start or at any point since.
 * The live pair (`sessionActive`, `peerCount`) still counts on its own, for
 * a party that forms before the latch hears of it. The latch alone is what
 * holds through a link blip — `peers()` is presence, and a floor built
 * while it reads empty used to field the saved party on this screen.
 *
 * Solo (no latch, no party with peers) is the only yes.
 */
export function mayFieldLocalAllies(state: {
    partyRun: boolean;
    sessionActive: boolean;
    peerCount: number;
}): boolean {
    if (state.partyRun) return false;
    return !(state.sessionActive && state.peerCount > 0);
}
