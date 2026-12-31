/**
 * The game the static pages describe: the production build's. Its art packs
 * are switched on in `src/main.ts`, before the app loads, and nothing here
 * runs that file, so the pages were built from the tables of a game with the
 * packs off: the old home editor, and recipes nobody can make any more.
 *
 * The switches are read as those tables are built, so this module has to be
 * evaluated before any of them: it is the first import of `build.ts`, and
 * `pnpm run test:site-pages` and `test:dir` load it ahead of each spec
 * (`--import`), for a spec imports the wiki's content itself.
 * `shipped-game.spec.ts` fails where it came too late.
 */
import { convertFurniture, usePacks, useYardPieces } from '../../../src/app/shared/config/pack-assets.ts';
import { environment } from '../../../src/environments/environment.prod.ts';

if (environment.packsUrl) usePacks();
if (environment.furnitureConversion) convertFurniture();
if (environment.yardPieces) useYardPieces();
