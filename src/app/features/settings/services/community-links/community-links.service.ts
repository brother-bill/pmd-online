import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal, type Signal } from '@angular/core';
import type { CallableRoute } from '@singularity/ngx-utils';

import { BALANCE } from '../../../../shared/config/balance.config';
import { COMMUNITY_LINKS, type CommunityLinks } from '../../../../shared/config/community-links.config';
import { parsedBy } from '../../../../shared/lib/http/pmd-request';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * api-time's public `GET /community-links` (`getCommunityLinks`), as
 * `pmdRoute` sends it: no params, no query, no body, no session.
 *
 * Held here until `@singularity/pmd-contracts` declares it. The definition
 * api-time binds and publishes is `@singularity/contracts`'
 * `communityLinks.getCommunityLinks`, which pmd-online no longer imports
 * (epic 74), and pmd-contracts (the pmd-shared repository) has no copy yet.
 * When it does, this becomes that import and the call does not change.
 */
export const GET_COMMUNITY_LINKS = {
    operationId: 'getCommunityLinks',
    method: 'get',
    path: '/community-links',
} as const satisfies CallableRoute;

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
 * string or null, as api-time's strict schema writes it. Read here, by hand,
 * rather than through a contracts package's schema, so this reader says
 * itself what it accepts. Whether a string is a real address or invite is
 * still `minecraftHostToShow` / `discordInviteToShow`'s call, as for the
 * fallback.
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
 * `*ToShow` reads turn into nothing). The edition, the server's name and the
 * modpack and wiki pages have no API value and stay the build's.
 *
 * The request is {@link GET_COMMUNITY_LINKS} through `pmdRoute`, public, so
 * no session goes with it. Nothing is asked at
 * boot: the request leaves on the first {@link load}, which the rows call when
 * Settings first renders them, and it is the only one this session, whatever
 * it answered. A root service, so reopening Settings reuses the answer.
 */
@Injectable({ providedIn: 'root' })
export class CommunityLinksService {
    private readonly http = inject(HttpClient);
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
        // pmdRoute never rejects: every failure is a refusal, which leaves the build's links.
        const result = await pmdRoute(GET_COMMUNITY_LINKS, {}, {
            http: this.http,
            schema: parsedBy(parseCommunityLinksAnswer),
            timeoutMs: BALANCE.communityLinksTimeoutMs,
        });
        if (result.ok) this.answer.set(result.data);
    }
}
