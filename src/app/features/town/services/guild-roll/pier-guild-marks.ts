import { inject, type Provider } from '@angular/core';
import { PIER_GUILD_MARKS, type PierGuildMarks } from '../../../fishing/services/pier-guild-marks';
import { GuildEmblemComponent } from '../../ui/guild-emblem/guild-emblem.component';
import { GuildMarkService } from './guild-mark.service';

/** The anglers on the shared pier wear their Guilds as the districts' walkers do. */
export function providePierGuildMarks(): Provider {
    return {
        provide: PIER_GUILD_MARKS,
        useFactory: (): PierGuildMarks => {
            const marks = inject(GuildMarkService);
            return { of: peer => marks.of(peer), emblem: GuildEmblemComponent };
        },
    };
}
