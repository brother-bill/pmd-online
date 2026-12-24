/* global URL -- a Node script; docs/audit gets no Node globals from the lint config */
/**
 * Trystero's own Nostr event maker, for the signaling probes.
 *
 * Until 0.27 `trystero` exported `createEvent`. It now keeps it in the Nostr
 * strategy's `dist/protocol.mjs`, which the package does not export, so it is
 * loaded by path from the copy this app installs, patched clock included
 * (`patches/@trystero-p2p__nostr@0.27.0.patch`). The probes want this one and
 * not a copy of it: what they measure is whether a relay takes the events the
 * game really sends.
 */
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const trystero = realpathSync(fileURLToPath(new URL('../../node_modules/trystero', import.meta.url)));
const nostr = realpathSync(join(dirname(trystero), '@trystero-p2p/nostr'));
const protocol = await import(pathToFileURL(join(nostr, 'dist/protocol.mjs')).href);

/** One key for the whole probe, as one page in one room has. */
const signer = protocol.createSigner();

/** A signed event, as the frame a relay is sent. */
export const createEvent = (topic, content) => protocol.createEvent(topic, content, signer);

/** The event kind a topic travels under: 0.27 hashes it another way than 0.26 did. */
export const kindFor = protocol.topicToKind;
