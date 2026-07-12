import { sql } from 'drizzle-orm';
import { libraryProcesses } from '@/lib/db/schema';

/**
 * Condition for the "Has workflow" smart filter: a library process with
 * developed n8n JSON — either an inline reusable_workflow_json snapshot or
 * a generated workflow artifact via its workflow spec.
 */
export const hasWorkflowCondition = () => sql`(
  ${libraryProcesses.reusableWorkflowJson} IS NOT NULL
  OR EXISTS (
    SELECT 1 FROM workflow_specs ws
    JOIN workflow_artifacts wa ON wa.spec_id = ws.id
    WHERE ws.library_process_id = ${libraryProcesses.id}
  )
)`;
