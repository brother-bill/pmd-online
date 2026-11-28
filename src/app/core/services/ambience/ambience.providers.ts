import { inject, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import type { EnvironmentProviders } from '@angular/core';
import { AmbienceService } from './ambience.service';

/** Arms `AmbienceService` at boot: the beds follow the master and SFX sliders live. */
export function provideAmbience(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(AmbienceService).start())]);
}
