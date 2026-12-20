export type Role = 'Owner' | 'Pharmacist' | 'Cashier' | 'Inventory' | 'Viewer';

export type Action =
  | 'medicine.create'
  | 'medicine.update'
  | 'medicine.price'
  | 'medicine.delete'
  | 'batch.create'
  | 'batch.update'
  | 'stock.writeoff'
  | 'sale.create'
  | 'staff.manage'
  | 'return.view'
  | 'return.create'
  | 'refund.view'
  | 'refund.create'
  | 'refund.complete'
  | 'supplier.view'
  | 'supplier.payment.create'
  | 'purchase.view'
  | 'purchase.return.create'
  | 'purchase.receive'
  | 'report.view';

export interface StaffUser {
  id: number;
  name: string;
  name_ar: string | null;
  email: string;
  role: Role;
}

export function can(user: Pick<StaffUser, 'role'> | null, action: Action): boolean {
  if (!user) return false;
  if (user.role === 'Owner') return true;
  /* The published reviewer account sees every screen and changes nothing. */
  switch (action) {
    case 'medicine.create':
    case 'medicine.update':
    case 'batch.create':
    case 'batch.update':
    case 'stock.writeoff':
      return user.role === 'Pharmacist' || user.role === 'Inventory';
    case 'sale.create':
    case 'return.create':
      return user.role === 'Pharmacist' || user.role === 'Cashier';
    /* Money leaving the till, and the supplier balance, stay with the pharmacist. */
    case 'refund.create':
    case 'refund.complete':
    case 'supplier.payment.create':
      return user.role === 'Pharmacist';
    case 'purchase.return.create':
    case 'purchase.receive':
      return user.role === 'Pharmacist' || user.role === 'Inventory';
    case 'report.view':
      return user.role === 'Pharmacist' || user.role === 'Viewer';
    case 'return.view':
    case 'refund.view':
    case 'supplier.view':
    case 'purchase.view':
      return true;
    default:
      return false;
  }
}
