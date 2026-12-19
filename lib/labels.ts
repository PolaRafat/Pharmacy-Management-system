/** Arabic labels shared by the server-rendered admin pages and the client components. */
export const MOVEMENT_LABELS: Record<string, string> = {
  PURCHASE_RECEIVED: 'استلام مشتريات',
  POS_SALE: 'بيع نقطة بيع',
  ONLINE_ORDER_ACCEPTED: 'قبول طلب أونلاين',
  ONLINE_ORDER_CANCELLED: 'إلغاء طلب أونلاين',
  MANUAL_ADJUSTMENT: 'تسوية يدوية',
  CUSTOMER_RETURN: 'مرتجع عميل',
  SUPPLIER_RETURN: 'مرتجع مورد',
  STOCK_CORRECTION: 'تصحيح مخزون',
  OPENING_BALANCE: 'رصيد افتتاحي',
};

export const REFERENCE_LABELS: Record<string, string> = {
  invoice: 'فاتورة',
  purchase: 'طلب شراء',
  order: 'طلب',
  medicine: 'صنف',
  adjustment: 'تسوية',
  migration: 'ترحيل',
};
