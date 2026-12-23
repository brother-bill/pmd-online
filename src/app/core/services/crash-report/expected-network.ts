import { SAVE_CLOSED_BY_VERSIONCHANGE_REPORT, SAVE_CLOSED_REPORT, SAVE_REOPENED_REPORT } from '../database/save-database-closed';

/**
 * The degradations that are what a network does, not bugs (owner,
 * 2026-12-03). Sentry's free tier is 5,000 events a period, and over 21 days
 * ~860 of pmd-online's ~3,000 accepted events were these: party links that
 * dropped or failed to pair, a link that went slow, a sprite whose CDN file
 * did not arrive. Each one is real, and none says anything new after the
 * first few hundred, so they are sent on a budget (`CrashReportService
 * .admitDegradation`):
 *
 *  - an `info`-level degradation is never an event, only a breadcrumb on the
 *    next real report (the save's own reports excepted, `ALWAYS_SENT_WHERES`);
 *  - a kind below sends at most ONE event per kind per session, and only on a
 *    sampled share of devices' days (`BALANCE.crashReportExpectedNetworkSampleRate`,
 *    the event's `sample_rate` tag, so a count scales back up);
 *  - except a link that keeps dropping and a party service that cannot be
 *    reached (`sentFromEveryDevice`): every device sends it, at most `BALANCE.crashReportRepeatedDropsPerDay` times a day;
 *  - every occurrence of a kind is still counted, per device and UTC day, and
 *    that day's counts ride on the existing daily summary
 *    (`ForeignReportTally`, "filtered N foreign reports").
 *
 * Real errors (exceptions, `level: 'error'`) and every degradation NOT listed
 * here send as they always did.
 *
 * THE LIST. One row per kind: the `where` its call site reports under and the
 * start of its message (the whole message when it carries no variable part).
 * The strings are the call sites' own, repeated here because `core/` may not
 * import a feature; `expected-network-kinds.spec.ts` in the multiplayer
 * feature holds its rows to the messages the party code and the Zosma report
 * build, `webgl-support.spec.ts` the render-failure row to
 * `renderFailureReport`, and `expected-network.spec.ts` the sprite rows to
 * `spriteFallbackMessage`. Adding a kind is adding a row; a kind that turns
 * out to hide a bug comes off the list.
 *
 * Not every row is the network's (2026-12-12, the "handled warnings that are
 * not faults" cut): a browser with no WebGL, and the save retired by a newer
 * build, are states of the player's device or of a deploy. The list is the
 * one budget for every expected degradation; the name stayed.
 */
export const EXPECTED_NETWORK_KINDS = [
    // A join no teammate answered, or a teammate answered and no route
    // connected (`MpEventLogService.pairingFailure`, PMD-ONLINE-Y and -1S).
    // `password`, `join-error` and `unavailable` are not the network's: they
    // stay ordinary degradations.
    { kind: 'party-failed:no-peer', where: 'party/connectivity', prefix: 'Party connection failed: no-peer' },
    // No signaling relay delivered anything for the room (doc 49 §6 item 5).
    { kind: 'party-failed:no-signaling', where: 'party/connectivity', prefix: 'Party connection failed: no-signaling' },
    { kind: 'party-failed:pairing', where: 'party/connectivity', prefix: 'Party connection failed: pairing' },
    // A live link lost its transport (`MpEventLogService.reportLinkDrop`,
    // PMD-ONLINE-23). A graceful drop is already a breadcrumb only.
    { kind: 'party-drop:ice-disconnected', where: 'party/connectivity', prefix: 'Party link dropped: ice-disconnected' },
    { kind: 'party-drop:ice-failed', where: 'party/connectivity', prefix: 'Party link dropped: ice-failed' },
    { kind: 'party-drop:unbound', where: 'party/connectivity', prefix: 'Party link dropped: unbound' },
    { kind: 'party-drop:stalled', where: 'party/connectivity', prefix: 'Party link dropped: stalled' },
    // A link that dropped and was connected again by an ICE restart before
    // Trystero closed it (`MpEventLogService.noteDropRestart`, doc 49 §7.2
    // item 5): counted on the drops' own budget, so the two compare.
    { kind: 'party-held:ice-restart', where: 'party/connectivity', prefix: 'Party link held: ice-restart' },
    // A link that stayed bad (`PartyLinkHealthService`, PMD-ONLINE-46, -48,
    // -4G, -4C): slow pings, a full send buffer, repeated rejoins, a state
    // hash mismatch.
    { kind: 'link-degraded:ping', where: 'party/link-health', prefix: 'Party link degraded: ping' },
    { kind: 'link-degraded:buffer', where: 'party/link-health', prefix: 'Party link degraded: buffer' },
    { kind: 'link-degraded:rejoins', where: 'party/link-health', prefix: 'Party link degraded: rejoins' },
    { kind: 'link-degraded:hash', where: 'party/link-health', prefix: 'Party link degraded: hash' },
    // A sprite drawn from its fallback because its art did not arrive
    // (`provideSpriteFallback` in the game host, PMD-ONLINE-3 and -A). The
    // message goes on to name the species and coat, so the prefix ends at
    // the reason. `destroyed-manager` is never reported at all.
    { kind: 'sprite-fallback:no-manager', where: 'sprite-fallback', prefix: 'sprite fallback: no-manager ' },
    { kind: 'sprite-fallback:manifest-missing', where: 'sprite-fallback', prefix: 'sprite fallback: manifest-missing ' },
    { kind: 'sprite-fallback:missing-variant', where: 'sprite-fallback', prefix: 'sprite fallback: missing-variant ' },
    { kind: 'sprite-fallback:no-playable-animation', where: 'sprite-fallback', prefix: 'sprite fallback: no-playable-animation ' },
    // Zosma read "unavailable" because of the weather (`WorldAvailabilityService`,
    // 54 events by 2026-12-12): the world socket gave up, the directory
    // request failed outright or timed out, or the browser said it was
    // offline, whatever the cause (`worldUnavailableBudgetMessage`). The
    // relay restarting past its window, a ban, a directory 5xx and an answer
    // that is not the contract are the server's and stay off the list. The
    // report itself is still "Town world unavailable", grouped per cause;
    // these messages are only what it asks the budget with.
    { kind: 'world-unavailable:socket-lost', where: 'world/availability', prefix: 'Town world unavailable: socket-lost' },
    { kind: 'world-unavailable:directory-network', where: 'world/availability', prefix: 'Town world unavailable: directory-network' },
    { kind: 'world-unavailable:directory-timeout', where: 'world/availability', prefix: 'Town world unavailable: directory-timeout' },
    { kind: 'world-unavailable:offline', where: 'world/availability', prefix: 'Town world unavailable: offline' },
    // A browser that cannot give the game a WebGL context
    // (`renderFailureReport`, 168 events by 2026-12-12): the player is
    // already on the render-failure page, and the sampled event keeps its
    // `reason` and `gpu_renderer` tags. A browser that BLOCKS texture uploads
    // (a fingerprinting protection) has its own message and stays a warning.
    { kind: 'render-failure:no-webgl', where: 'render-failure', prefix: 'Game could not start: WebGL is unavailable' },
    // The save closed by a `versionchange`, a newer build retiring the old
    // database: one tab outliving a deploy. Sent at `info`, so it is only
    // ever counted here and left as a breadcrumb. A close the browser made,
    // and a failed write, are still `SAVE_CLOSED_REPORT` warnings.
    { kind: 'save-closed:versionchange', where: SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.where, prefix: SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.message },
] as const satisfies readonly { kind: string; where: string; prefix: string }[];

export type ExpectedNetworkKind = (typeof EXPECTED_NETWORK_KINDS)[number]['kind'];

/** Every kind, for a reader that validates stored counts. */
export const EXPECTED_NETWORK_KIND_IDS: readonly ExpectedNetworkKind[] = EXPECTED_NETWORK_KINDS.map(row => row.kind);

/**
 * A kind every device sends, not a sampled share (owner, 2026-12-20). A
 * party link that rejoined three times in five minutes is what a player
 * calls "constant disconnects", and sampling hid it: Firefox dropped its
 * relayed players every 30 s for 17 days, and each drop read as one of a
 * few, recovered in seconds. It is rare enough to send whole (about 8 a day
 * across all players, 2026-12); the single drops behind it stay sampled.
 *
 * So is a room no signaling relay delivered anything for: whether the project
 * runs a relay of its own is decided on this count (owner 2026-12-23, doc 49
 * §5), and one join in ten would hide the few it is about.
 */
export function sentFromEveryDevice(kind: ExpectedNetworkKind): boolean {
    return kind === 'link-degraded:rejoins' || kind === 'party-failed:no-signaling';
}

/** The kind a degradation is, or null when it is not on the list (and so sends as before). */
export function expectedNetworkKind(where: string, message: string): ExpectedNetworkKind | null {
    for (const row of EXPECTED_NETWORK_KINDS) {
        if (row.where === where && message.startsWith(row.prefix)) return row.kind;
    }
    return null;
}

/**
 * Degradations sent whatever their level: the save database closing under
 * the tab and reopening (#3123, PMD-ONLINE-G). The reopen is `info`, an
 * outcome, and how often it works is the one thing worth counting there.
 * A report under one of these that IS a kind above (the close by a
 * `versionchange`) is budgeted as that kind instead.
 */
export const ALWAYS_SENT_WHERES: readonly string[] = [SAVE_CLOSED_REPORT.where, SAVE_REOPENED_REPORT.where];
