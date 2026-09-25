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
 * keeps the first five (`getRelays`, `redundancy` 5). For `pmd-online` on
 * 0.25.2 those five are `LEGACY_DERIVED_RELAYS`. A probe on 2026-09-25
 * (`pnpm run probe:signaling`) found that only ONE of them carried a
 * signaling event:
 *
 * - `strfry.openhoofd.nl`: TLS fails with `unrecognized_name`. The host
 *   no longer serves a certificate for that name.
 * - `relay.nostr.place`: `pow: insufficient leading-zero bits`.
 * - `relay.libernet.app`: `blocked: ephemeral events not accepted`.
 * - `relay.mostro.network`: accepts the socket, then never answers. No
 *   `OK`, no `EOSE`, no delivery.
 * - `nostr.data.haus`: works.
 *
 * Every pairing therefore depended on one volunteer relay. The derived set
 * would also have moved on its own: 0.25.4 prunes the default list, and the
 * same seed then picks a set that shares only `relay.mostro.network` with
 * 0.25.2. A lockfile refresh within `^0.25.2` would have split mixed-version
 * parties over the one relay that relays nothing.
 *
 * Mixed-version rule: an older build still signals on `LEGACY_DERIVED_RELAYS`.
 * This list keeps `nostr.data.haus`, the one legacy relay that works, so an
 * old client and a new one still share a working relay. Remove it only once
 * no older build is expected in a party.
 *
 * A relay that dies later needs no code change. Trystero opens each relay
 * separately, announces on each one as soon as it is ready, and retries a
 * closed socket with jittered backoff (3.3s, doubling to a 60s cap). One
 * working relay is enough to pair. Stale entries still cost a socket and a
 * console warning each, so re-probe the list and prune it.
 */
export const PARTY_SIGNALING_RELAYS: readonly string[] = [
    // The legacy bridge (see above). strfry.
    'wss://nostr.data.haus',
    'wss://bucket.coracle.social',
    'wss://nostr-01.uid.ovh',
    'wss://nostr-relay.corb.net',
    'wss://relay-can.zombi.cloudrodion.com',
    'wss://schnorr.me',
];

/**
 * What Trystero 0.25.2 derives for app id `pmd-online` when given no relay
 * list. This is the set every build before 2026-09-25 signals on. It is kept
 * as a record so the overlap rule above can be tested. Nothing connects to
 * this list.
 */
export const LEGACY_DERIVED_RELAYS: readonly string[] = [
    'wss://strfry.openhoofd.nl',
    'wss://relay.mostro.network',
    'wss://relay.nostr.place',
    'wss://nostr.data.haus',
    'wss://relay.libernet.app',
];

/**
 * Probed on 2026-09-25 and unable to carry a Trystero signaling event (the
 * reasons are listed above). A relay goes here once it is PROVEN broken, not
 * just slow, so it cannot be added back without someone re-probing it.
 */
export const KNOWN_BROKEN_SIGNALING_RELAYS: readonly string[] = [
    'wss://strfry.openhoofd.nl',
    'wss://relay.mostro.network',
    'wss://relay.nostr.place',
    'wss://relay.libernet.app',
];
