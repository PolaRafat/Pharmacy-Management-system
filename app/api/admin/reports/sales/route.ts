import { fail, json } from '@/lib/http';
import { toCsv, csvResponse } from '@/lib/csv';
import { parseReportQuery, salesReport } from '@/lib/reports';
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
  const report = await salesReport(query.range, query.group);
  if (params.get('format') === 'csv') {
    return csvResponse(`sales-${report.range.from}-${report.range.to}.csv`, toCsv(
      ['الفترة', 'المبيعات', 'عدد الفواتير', 'كاش', 'آجل', 'مرتجعات', 'استردادات', 'الصافي', 'متوسط الفاتورة'],
      [...report.rows.map((row) => [row.bucket, row.revenue, row.count, row.cash, row.credit, row.returned, row.refunded, row.net, row.average]),
        ['الإجمالي', report.totals.revenue, report.totals.count, report.totals.cash, report.totals.credit,
          report.totals.returned, report.totals.refunded, report.totals.net, report.totals.average]],
    ));
  }
  return json(report);
}
