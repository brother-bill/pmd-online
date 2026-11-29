import { Injectable, computed, inject, signal, type Signal } from '@angular/core';

import { COMMUNITY_LINKS, type CommunityLinks } from '../../../../shared/config/community-links.config';
import { pmdApiFetch } from '../../../../shared/lib/http/pmd-api';
import { isRecord } from '../../../../shared/lib/util/is-record';

/** api-time's public route for the two links (`getCommunityLinks`). */
export const COMMUNITY_LINKS_PATH = '/community-links';

/**
 * The body of GET /community-links: staff change both links on the admin
 * page without a deploy, and a null link is one they hid.
 */
export interface CommunityLinksAnswer {
    readonly minecraftHost: string | null;
    readonly discordInvite: string | null;
}

const ANSWER_KEYS = ['minecraftHost', 'discordInvite'] as const;

const stringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string';

/**
 * The answer, or null for any other shape. Exactly the two keys, each a
 * string or null, as api-time's strict schema writes it. Read here rather
 * than through a shared contracts package (pmd-online is moving off it,
 * epic 74). Whether a string is a real address or invite is still
 * `minecraftHostToShow` / `discordInviteToShow`'s call, as for the fallback.
 */
export function parseCommunityLinksAnswer(body: unknown): CommunityLinksAnswer | null {
    if (!isRecord(body)) return null;
    const keys = Object.keys(body);
    if (keys.length !== ANSWER_KEYS.length || !ANSWER_KEYS.every((key) => keys.includes(key))) return null;
    const { minecraftHost, discordInvite } = body;
    if (!stringOrNull(minecraftHost) || !stringOrNull(discordInvite)) return null;
    return { minecraftHost, discordInvite };
}

/**
 * The links Settings' Minecraft and Discord rows show.
 *
 * Until api-time answers, and whenever it cannot (offline, an error status,
 * a malformed body, the community build with no server), they are the
 * build's own `COMMUNITY_LINKS`. Once it answers, its two values replace
 * those, and a null one hides its row (it becomes empty, which the rows'
 * `*ToShow` reads turn into nothing). The edition and the server's name have
 * no API value and stay the build's.
 *
 * Nothing is asked at boot: the request leaves on the first {@link load},
 * which the rows call when Settings first renders them, and it is the only
 * one this session, whatever it answered. A root service, so reopening
 * Settings reuses the answer.
 */
@Injectable({ providedIn: 'root' })
export class CommunityLinksService {
    private readonly fallback = inject(COMMUNITY_LINKS);
    private readonly answer = signal<CommunityLinksAnswer | null>(null);
    private request: Promise<void> | null = null;

    readonly links: Signal<CommunityLinks> = computed(() => {
        const answer = this.answer();
        if (!answer) return this.fallback;
        return {
            ...this.fallback,
            minecraftHost: answer.minecraftHost ?? '',
            discordInvite: answer.discordInvite ?? '',
        };
    });

    /** Ask api-time once per session; later calls return the same settled promise. Never rejects. */
    load(): Promise<void> {
        this.request ??= this.fetchAnswer();
        return this.request;
    }

    private async fetchAnswer(): Promise<void> {
        try {
            const res = await pmdApiFetch(COMMUNITY_LINKS_PATH, { headers: { Accept: 'application/json' } });
            if (!res.ok) return;
            const answer = parseCommunityLinksAnswer(await res.json());
            if (answer) this.answer.set(answer);
        } catch {
            // Offline, a refused fetch or a body that is not JSON: the build's
            // links stay, which is what the rows showed before the request.
        }
    }
}
