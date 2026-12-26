import { computed, inject, type Provider } from '@angular/core';
import { GUILD_ROSTER, type GuildRoster } from '../../../multiplayer/services/guild-roster';
import { GuildRollService } from './guild-roll.service';

/**
 * The Guild channel's roster (doc 102 §4, idea 3) is the Guild Roll's own
 * standing (`GuildRollService.mine`), by the names its card shows. Called
 * once, in `app.config.ts`.
 */
export function provideGuildRoster(): Provider {
    return {
        provide: GUILD_ROSTER,
        useFactory: (): GuildRoster => {
            const guilds = inject(GuildRollService);
            return {
                guild: computed(() => {
                    const mine = guilds.mine();
                    if (mine === null) return undefined;
                    const guild = mine.membership?.guild;
                    if (!guild) return null;
                    return {
                        id: guild.id,
                        members: guild.members.map(({ player }) => ({
                            userId: player.userId,
                            name: player.alias,
                            teamName: player.teamName,
                            rankTier: player.rankTier,
                        })),
                    };
                }),
                read: async () => (await guilds.loadMine()).ok,
            };
        },
    };
}
