import { fail, json } from '@/lib/http';
import { toCsv, csvResponse } from '@/lib/csv';
import { parseReportQuery, profitReport } from '@/lib/reports';
import { can } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

export async function GET(request: Request): Promise<Response> {
  const staff = await currentStaff();
  if (!staff) return fail('unauthorized', 401);
  if (!can(staff, 'report.view')) return fail('forbidden', 403);
  const params = new URL(request.url).searchParams;
  let query;
  try {
    query = parseReportQuery(params);
  } catch {
    return fail('bad_range', 400);
  }
  const report = await profitReport(query.range, query.group);
  if (params.get('format') === 'csv') {
    return csvResponse(`profit-${report.range.from}-${report.range.to}.csv`, toCsv(
      ['الفترة', 'المبيعات', 'المرتجعات', 'صافي المبيعات', 'تكلفة البضاعة', 'الربح', 'الهامش %', 'بنود بتكلفة غير معروفة'],
      [...report.rows.map((row) => [row.bucket, row.revenue, row.returned, row.revenue - row.returned, row.cost, row.profit, row.margin, row.unknownCost]),
        ['الإجمالي', report.totals.revenue, 0, report.totals.revenue, report.totals.cost, report.totals.profit, report.totals.margin, report.totals.unknownCost]],
    ));
  }
  return json(report);
}
