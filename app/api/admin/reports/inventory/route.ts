import { fail, json } from '@/lib/http';
import { toCsv, csvResponse } from '@/lib/csv';
import { inventoryReport, parseReportQuery } from '@/lib/reports';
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
  const report = await inventoryReport(query.range);
  if (params.get('format') === 'csv') {
    return csvResponse(`inventory-${report.valuation.units}-${report.activeMedicines}.csv`, toCsv(
      ['البند', 'القيمة'],
      [['إجمالي الوحدات', report.totalUnits],
        ['الأصناف النشطة', report.activeMedicines],
        ['قيمة المخزون الصالح', report.valuation.sellable],
        ['قيمة المنتهي', report.valuation.expired],
        ['وحدات منتهية', report.expiredUnits],
        ['أصناف تحت الحد الأدنى', report.lowStock.length],
        ['أصناف خلصت', report.outOfStock.length],
        ['دفعات قرب الانتهاء (٩٠ يوم)', report.nearExpiry.length]],
    ));
  }
  return json(report);
}
