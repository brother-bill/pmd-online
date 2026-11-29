import { signal } from '@angular/core';
import { COMMUNITY_LINKS_CONFIG, type CommunityLinks } from '../../../../shared/config/community-links.config';
import { CommunityLinksService } from './community-links.service';

/**
 * A `CommunityLinksService` for specs that render Settings without caring
 * where the community links come from: the build's links (or `links`), and a
 * `load` that asks nothing. The real one sends GET /community-links, which a
 * spec answering its own requests in order would hand one of its answers.
 */
export function provideCommunityLinksStub(links: CommunityLinks = COMMUNITY_LINKS_CONFIG) {
    const stub: Pick<CommunityLinksService, 'links' | 'load'> = {
        links: signal(links).asReadonly(),
        load: () => Promise.resolve(),
    };
    return { provide: CommunityLinksService, useValue: stub };
}
