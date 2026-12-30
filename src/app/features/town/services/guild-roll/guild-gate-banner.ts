import { inject, type Provider } from '@angular/core';
import { GATE_BANNERS, type GateBanner, type GateBanners } from '../../../home/services/gate-banner';
import type { VisitState } from '../../../home/services/home-visit.store';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { isCornerGuildmateHere } from '../../lib/guild-corner/guild-corner';
import { guildBannerCanvas, guildBannerKey, paintGuildGateBanner } from '../../ui/guild-emblem/guild-banner';
import { GuildEmblemSheetService } from '../../ui/guild-emblem/guild-emblem-sheet.service';
import { GuildHomesService, type GuildHomesView } from './guild-homes.service';
import { GuildRollService } from './guild-roll.service';

/**
 * The Guild's banner stands at the gate of its home of the week (doc 102 §4
 * idea 6), for its members: on a visit there, and on the player's own plot in
 * their own week. Whose week it is comes from `GuildHomesService`, as in the
 * hall. Called once, in `app.config.ts`.
 */
export function provideGuildGateBanner(): Provider {
    return {
        provide: GATE_BANNERS,
        useFactory: (): GateBanners => {
            const guilds = inject(GuildRollService);
            const homes = inject(GuildHomesService);
            const sheet = inject(GuildEmblemSheetService);
            const session = inject(PartySessionService);
            /** The last one painted: a member sees one Guild's. */
            let painted: GateBanner | null = null;
            return {
                at: visit => {
                    const week = homes.view()?.week;
                    const emblem = guilds.mine()?.membership?.guild.emblem;
                    if (!week || !emblem || !isWeekHome(week, visit, session) || !sheet.ready()) return null;
                    const key = `${guildBannerKey(emblem)}:gate`;
                    if (painted?.key === key) return painted;
                    const picture = guildBannerCanvas(sheet, emblem, paintGuildGateBanner);
                    return (painted = picture && { key, picture });
                },
                load: async () => {
                    if (!guilds.signedIn()) return;
                    if (guilds.mine() === null) await guilds.loadMine();
                    await homes.load();
                },
            };
        },
    };
}

/**
 * Is this the home of the week? A copy from the server says whose it is. A
 * party-mate's own plot has no account id, so they are told by team name, as
 * in the hall's corner. A model home is nobody's.
 */
function isWeekHome(week: NonNullable<GuildHomesView['week']>, visit: VisitState | null, session: Pick<PartySessionService, 'peers'>): boolean {
    if (!visit) return week.own;
    if (visit.kind === 'async') return visit.owner?.userId === week.player.userId;
    return visit.kind === 'live' && isCornerGuildmateHere(week.player, session.peers().filter(peer => peer.peerId === visit.plotKey));
}
