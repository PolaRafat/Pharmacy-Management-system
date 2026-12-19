export type Role = 'Owner' | 'Pharmacist' | 'Cashier' | 'Inventory';

export type Action =
  | 'medicine.create'
  | 'medicine.update'
  | 'medicine.price'
  | 'medicine.delete'
  | 'batch.create'
  | 'batch.update'
  | 'stock.writeoff'
  | 'sale.create'
  | 'staff.manage';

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
  switch (action) {
    case 'medicine.create':
    case 'medicine.update':
    case 'batch.create':
    case 'batch.update':
    case 'stock.writeoff':
      return user.role === 'Pharmacist' || user.role === 'Inventory';
    case 'sale.create':
      return user.role === 'Pharmacist' || user.role === 'Cashier';
    default:
      return false;
  }
}
