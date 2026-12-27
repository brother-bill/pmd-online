import { inject, type Provider } from '@angular/core';
import { STADIUM_GUILD_MARKS, type StadiumGuildMarks } from '../../../rhythm/services/stadium-guild-marks';
import { GhostNameplate } from '../../scenes/district/ghost-nameplate';
import { GuildEmblemSheetService } from '../../ui/guild-emblem/guild-emblem-sheet.service';
import { GuildMarkService } from './guild-mark.service';

/** The Stadium's dancers wear their Guilds as the districts' walkers do. */
export function provideStadiumGuildMarks(): Provider {
    return {
        provide: STADIUM_GUILD_MARKS,
        useFactory: (): StadiumGuildMarks => {
            const marks = inject(GuildMarkService);
            const sheet = inject(GuildEmblemSheetService);
            return {
                of: peer => marks.of(peer),
                nameplate: (scene, words, emblem) => new GhostNameplate(scene, words, sheet, emblem),
            };
        },
    };
}
