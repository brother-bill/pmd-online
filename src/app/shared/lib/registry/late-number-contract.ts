import { ACQUISITION_LIMITS, RunNumberRequestSchema, RunNumberSchema, pmdRegister } from '@singularity/pmd-contracts';
import { z } from 'zod';

/**
 * `fromFloor` on the run number's request and answer (doc 28 §3.1.4).
 *
 * REMOVE when `libs/pmd-shared` is moved to a pmd-contracts that has the field
 * itself (its `fleet/job-12599`): use `pmdRegister.pmdCreateRunNumber` and
 * `RunNumberSchema` as they are. A server that does not know the field leaves
 * it out of its answer, and its number is as good.
 */
const FromFloorSchema = z.number().int().min(2).max(ACQUISITION_LIMITS.maxPitFloor).optional();

export const LateRunNumberSchema = RunNumberSchema.extend({ fromFloor: FromFloorSchema });

export const lateRunNumberRoute = {
    ...pmdRegister.pmdCreateRunNumber,
    body: RunNumberRequestSchema.extend({ fromFloor: FromFloorSchema }),
};
