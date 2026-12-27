import { inject, type Provider } from '@angular/core';

import { WARES_SHOP } from '../../../../../core/dialogs/wares-shop';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { packsOn } from '../../../../../shared/config/pack-assets';

export function provideWaresShop(): Provider {
    return {
        provide: WARES_SHOP,
        useFactory: () => {
            const dialogs = inject(DialogService);
            return async () => {
                if (!packsOn()) return null;
                const { WARES_SHOP_DIALOG, WaresShopDialogComponent } = await import('./wares-shop-dialog.component');
                return dialogs.open(WaresShopDialogComponent, WARES_SHOP_DIALOG);
            };
        },
    };
}
