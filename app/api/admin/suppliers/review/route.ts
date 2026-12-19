import { fail, json } from '@/lib/http';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';
import { supplierReview } from '@/lib/suppliers';

/** Read-only: this endpoint never writes a balance. */
export async function GET(): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  /* The review exposes calculated financial positions, so it follows the same
     permission as the reports rather than the supplier list. */
  if (!can(staff, 'report.view')) return fail('forbidden', 403);
  return json({ suppliers: await supplierReview() });
}
