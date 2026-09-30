/**
 * Where parties FIND each other: the Nostr relays Trystero signals through
 * (design doc 49).
 *
 * Signaling is only the pairing step. Trystero publishes the room's offers and
 * answers as ephemeral Nostr events (kinds 20000-29999), and after the WebRTC
 * data channel opens, no game traffic goes through a relay. So a slow or dead
 * relay makes JOINING slow or impossible. It does not make play laggy.
 *
 * The list is pinned here, not left to Trystero's default. Given no list,
 * Trystero shuffles its bundled defaults with a seed taken from the app id and
 * keeps the first five. On 2026-09-25 only one of those five for `pmd-online`
 * could carry a signaling event, and a lockfile refresh within `^0.25.2`
 * would have moved the set on its own (doc 49 §2).
 *
 * Every relay here delivered 5/5 in the most recent probe
 * (`pnpm run probe:signaling`, 2026-09-30). They are chosen on that result
 * alone. Older builds are not supported in a party (owner's call, doc 52),
 * so nothing is kept to overlap with the list a previous build used. The six
 * run four relay implementations (NIP-11 `software`) on six domains.
 *
 * A relay that dies later needs no code change. Trystero opens each relay
 * separately, announces on each one as soon as it is ready, and retries a
 * closed socket with jittered backoff (3.3s, doubling to a 60s cap). One
 * working relay is enough to pair. Stale entries still cost a socket and a
 * console warning each, so re-probe the list and prune it.
 */
export const PARTY_SIGNALING_RELAYS: readonly string[] = [
    'wss://nostr.data.haus', // strfry
    'wss://bucket.coracle.social', // bucket
    'wss://nostr-01.uid.ovh', // nogringo/nostr-relay
    'wss://nostr-relay.corb.net', // nostr-rs-relay
    'wss://relay-can.zombi.cloudrodion.com', // nostr-rs-relay
    'wss://schnorr.me', // strfry
];

/**
 * Relays a probe showed CANNOT carry a Trystero signaling event, not merely
 * slow or down that day. Each one failed the same way on 2026-09-25 and
 * 2026-09-30. A relay goes here once it is proven broken, so it cannot be
 * added back without someone re-probing it.
 *
 * `relay.mostro.network` was on this list after 2026-09-25, when it accepted
 * the socket and then said nothing. It delivered 10/10 on 2026-09-30, so it
 * was taken off. It is not pinned either: it serves the Mostro app, and one
 * clean day does not outweigh the silent one.
 */
export const KNOWN_BROKEN_SIGNALING_RELAYS: readonly string[] = [
    // TLS `unrecognized_name`: the host no longer serves a certificate for it.
    'wss://strfry.openhoofd.nl',
    // `pow: insufficient leading-zero bits`.
    'wss://relay.nostr.place',
    // `blocked: ephemeral events not accepted`.
    'wss://relay.libernet.app',
    // `blocked: ephemeral kinds are not accepted on this relay`.
    'wss://relay-rpi.edufeed.org',
    // Rejects the event: an unregistered kind (09-25), write access denied (09-30).
    'wss://hornetstorage.net/relay',
];
