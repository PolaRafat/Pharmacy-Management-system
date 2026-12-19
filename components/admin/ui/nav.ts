import type { ComponentType, SVGProps } from 'react';
import {
  IconBox, IconCalendar, IconCart, IconChart, IconDashboard, IconLayers, IconPill, IconReceipt,
  IconReturn, IconSettings, IconTruck, IconUser, IconUsers, IconWallet,
} from './icons';

export interface NavItem {
  view: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

/** The admin's real pages, grouped the way the work is grouped. No dead links. */
export const NAV: NavGroup[] = [
  {
    title: 'نظرة عامة',
    items: [{ view: 'dashboard', label: 'لوحة المتابعة', icon: IconDashboard }],
  },
  {
    title: 'البيع',
    items: [
      { view: 'pos', label: 'نقطة البيع', icon: IconCart },
      { view: 'sales', label: 'المبيعات', icon: IconReceipt },
      { view: 'orders', label: 'طلبات المتجر', icon: IconTruck },
      { view: 'returns', label: 'المرتجعات', icon: IconReturn },
      { view: 'refunds', label: 'الاستردادات', icon: IconWallet },
    ],
  },
  {
    title: 'المخزون',
    items: [
      { view: 'inventory', label: 'الأصناف والمخزون', icon: IconPill },
      { view: 'batches', label: 'الدفعات', icon: IconLayers },
      { view: 'expiry', label: 'الصلاحية', icon: IconCalendar },
    ],
  },
  {
    title: 'المشتريات والموردين',
    items: [
      { view: 'purchases', label: 'المشتريات والاستلام', icon: IconBox },
      { view: 'suppliers', label: 'الموردين', icon: IconUsers },
      { view: 'supplier-returns', label: 'مرتجعات الموردين', icon: IconReturn },
      { view: 'supplier-review', label: 'مراجعة الأرصدة', icon: IconWallet },
    ],
  },
  {
    title: 'الإدارة',
    items: [
      { view: 'reports', label: 'التقارير', icon: IconChart },
      { view: 'customers', label: 'العملاء', icon: IconUser },
      { view: 'staff', label: 'الموظفين', icon: IconUsers },
      { view: 'reconcile', label: 'المطابقة', icon: IconChart },
      { view: 'settings', label: 'الإعدادات', icon: IconSettings },
      { view: 'account', label: 'بيانات الدخول', icon: IconUser },
    ],
  },
];

/** The group and label a view belongs to, for the header breadcrumb. */
export function locate(view: string): { group: string; label: string } {
  for (const group of NAV) {
    const item = group.items.find((entry) => entry.view === view);
    if (item) return { group: group.title, label: item.label };
  }
  return { group: 'نظرة عامة', label: 'لوحة المتابعة' };
}
