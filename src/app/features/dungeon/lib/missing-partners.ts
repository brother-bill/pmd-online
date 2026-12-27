import type { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/**
 * Partners that are on the run and not in the dungeon (player report
 * 2026-12-26: "now and then the third partner disappears until Save & leave
 * brings it back"). One way to lose one is fixed (`HeldBackAlly.arriving`, and
 * one leader switch at a time). Should there be another, this says which of
 * the three it is, instead of leaving it to a player to notice:
 *
 *  - `no-place`: the run still counts it, and the save's team no longer has it,
 *    so this floor built no body for it.
 *  - `off-board`: its body has HP and is on no tile, which no faint does.
 *  - `unseen`: its body stands on its tile and is not drawn.
 *
 * Reads only: nothing here moves, heals or rebuilds a partner.
 */
export type MissingPartnerHow = 'no-place' | 'off-board' | 'unseen';

/** What this asks of a partner's body (`EnemyEntity`). */
export interface PartnerBody {
    readonly id: string;
    readonly stats: { readonly hp: number };
    /** Is there nothing of it to see? */
    isHidden(): boolean;
}

/** What is wrong with a body this floor put down, or null. A fainted one is not missing. */
export function missingBody(body: PartnerBody, onBoard: (id: string) => boolean): MissingPartnerHow | null {
    if (body.stats.hp <= 0) return null;
    if (!onBoard(body.id)) return 'off-board';
    return body.isHidden() ? 'unseen' : null;
}

/** Send the one report. No name and no id: how it went missing, when it was seen, and where. */
export function reportMissingPartner(
    reports: Pick<CrashReportService, 'captureDegradation'>,
    how: MissingPartnerHow,
    where: { readonly seenAt: 'arrival' | 'leaving'; readonly dungeonId: string; readonly floor: number; readonly slot: number | undefined },
): void {
    reports.captureDegradation('dungeon/partner-missing', `A partner on the run is not in the dungeon: ${how}`, {
        'partner.how': how,
        'partner.seen_at': where.seenAt,
        'partner.slot': String(where.slot ?? ''),
        'run.id': where.dungeonId,
        'run.floor': String(where.floor),
    });
}
