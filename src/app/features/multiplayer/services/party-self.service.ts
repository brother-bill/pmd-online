import {
    Injectable,
    InjectionToken,
    inject,
    makeEnvironmentProviders,
    provideAppInitializer,
    type EnvironmentProviders,
} from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { mplog, sid } from '../lib/mp-debug';
import { readOwnPeerId } from '../lib/room-transport';

/** Trystero's app id: part of every party room's topic and key. */
export const PARTY_APP_ID = 'pmd-online';

/** Where this page's peer id comes from: Trystero in the app, a fake in a spec. */
export const OWN_PEER_ID = new InjectionToken<() => Promise<string>>('trystero own peer id', {
    providedIn: 'root',
    factory: () => () => readOwnPeerId(PARTY_APP_ID),
});

const ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 20;

/** An id of Trystero's shape (20 letters and digits), for a page that has no key yet. */
function provisionalId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
    return Array.from(bytes, byte => ID_ALPHABET[byte % ID_ALPHABET.length]).join('');
}

/**
 * This page's peer id in a party (`PartySessionService.selfId`).
 *
 * Trystero 0.26 made it up at import. In 0.27 it is a hash of a key WebCrypto
 * generates, so it is only known a moment later, while the game reads it
 * synchronously in some four hundred places, solo runs included: a floor's
 * seats and its author are written with it. So it is asked for once, before
 * the app starts (`providePartySelf`), and stays the same until the page
 * reloads, in a party or out of one, exactly as `selfId` did.
 *
 * Until it is known, and for good where it cannot be (no WebCrypto: a page
 * not served over HTTPS), the id is a random one of the same shape. Such a
 * page plays alone, so nobody else ever reads it. A join waits for the real
 * one (`settled`).
 */
@Injectable({ providedIn: 'root' })
export class PartySelfService {
    private readonly read = inject(OWN_PEER_ID);
    private current = provisionalId();
    private asking: Promise<void> | null = null;

    id(): string {
        return this.current;
    }

    /** Ask for the page's id, once; never rejects. */
    resolve(): Promise<void> {
        this.asking ??= this.read().then(
            id => {
                this.current = id;
                mplog('host', `this page is ${sid(id)}`);
            },
            () => mplog('host', 'no peer id for this page: it plays alone'),
        );
        return this.asking;
    }

    /** Resolves once the answer is in, or at once when nobody asked. */
    settled(): Promise<void> {
        return this.asking ?? Promise.resolve();
    }
}

/**
 * The page's peer id is known before the app starts. Provided once, in
 * `app.config.ts`. It takes a few milliseconds (one key pair, no network);
 * the wait is bounded so a browser that never answers still boots.
 */
export function providePartySelf(): EnvironmentProviders {
    return makeEnvironmentProviders([
        provideAppInitializer(async () => {
            const self = inject(PartySelfService);
            let timer: ReturnType<typeof setTimeout> | undefined;
            const bound = new Promise<void>(resolve => {
                timer = setTimeout(resolve, BALANCE.partySelfIdWaitMs);
            });
            await Promise.race([self.resolve(), bound]);
            clearTimeout(timer);
        }),
    ]);
}
