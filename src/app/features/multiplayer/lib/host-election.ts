/**
 * Deterministic host election (doc 10 §2): the lowest peer id present wins,
 * and an empty list elects nobody (`''`).
 *
 * ONE function for every channel that elects — the floor
 * (`FloorSyncService`), the Play Yard tables and the dojo lobby, the café,
 * the spar betting pool. It used to be written once per channel
 * (`electHost` in `floor-host.ts`, `electTableHost` in `seq-table.ts`, an
 * inline sort in `PartySessionService` and two more in the betting pool);
 * they agreed, but nothing made them, and a party whose floor and table
 * disagreed on a tie-break would split-brain in one channel only (audit
 * 2026-09-11 F7).
 *
 * Its own module rather than either protocol file because neither owns it:
 * `floor-host.ts` is the combat-authority validator the golden pins, and
 * `seq-table.ts` is the table protocol — the dojo, café and betting pool
 * imported it for this one line. What each channel DOES own is the
 * candidate set (peers on this floor, peers who said `tblHello`, seated
 * chefs); that stays with the caller.
 */
export function electHost(peerIds: readonly string[]): string {
    return [...peerIds].sort()[0] ?? '';
}
