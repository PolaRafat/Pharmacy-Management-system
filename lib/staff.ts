import type { PoolClient } from 'pg';
import { query } from './db';
import { InventoryError } from './inventory-rules';
import { hashPassword } from './password';
import type { Role } from './roles';

export const ROLES: Role[] = ['Owner', 'Pharmacist', 'Cashier', 'Inventory'];

export interface StaffRow {
  id: number;
  name: string;
  nameAr: string | null;
  email: string;
  role: Role;
  active: boolean;
  createdAt: string;
  sales: number;
  movements: number;
  returns: number;
  receipts: number;
  refunds: number;
  lastSeen: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateName(value: unknown): string {
  if (typeof value !== 'string') throw new InventoryError('bad_fields', 'Name is required');
  const name = value.trim();
  if (name.length < 2 || name.length > 80) throw new InventoryError('bad_fields', 'Name must be 2 to 80 characters');
  return name;
}

export function validateEmail(value: unknown): string {
  if (typeof value !== 'string') throw new InventoryError('bad_fields', 'Email is required');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) throw new InventoryError('bad_fields', 'Enter a valid email');
  return email;
}

export function validateRole(value: unknown): Role {
  const role = ROLES.find((candidate) => candidate === value);
  if (!role) throw new InventoryError('bad_fields', 'Choose a valid role');
  return role;
}

export function validatePassword(value: unknown): string {
  if (typeof value !== 'string') throw new InventoryError('bad_password', 'Password is required');
  if (value.length < 10 || value.length > 200) throw new InventoryError('bad_password', 'Password must be 10 to 200 characters');
  if (!/[a-zA-Z]/.test(value) || !/[0-9]/.test(value)) throw new InventoryError('bad_password', 'Password must mix letters and numbers');
  return value;
}

/** Every employee with the activity the existing audit data can attribute to them. */
export async function listStaff(): Promise<StaffRow[]> {
  return query<StaffRow>(
    `select u.id, u.name, u.name_ar as "nameAr", u.email, u.role, u.active, u.created_at::text as "createdAt",
            (select count(*)::int from pharmacy.invoices i where i.user_id = u.id) as sales,
            (select count(*)::int from pharmacy.stock_movements m where m.user_id = u.id) as movements,
            (select count(*)::int from pharmacy.sales_returns r where r.user_id = u.id) as returns,
            (select count(*)::int from pharmacy.purchase_receipts p where p.user_id = u.id) as receipts,
            (select count(*)::int from pharmacy.refunds f where f.created_by = u.id or f.completed_by = u.id) as refunds,
            greatest(
              (select max(i.created_at) from pharmacy.invoices i where i.user_id = u.id),
              (select max(m.created_at) from pharmacy.stock_movements m where m.user_id = u.id),
              (select max(r.created_at) from pharmacy.sales_returns r where r.user_id = u.id)
            )::text as "lastSeen"
       from pharmacy.users u order by u.active desc, u.role, u.name`,
  );
}

/** How many active owners are left, so the last one can never be locked out. */
export async function activeOwners(client: PoolClient, excludeId?: number): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    "select count(*)::int as n from pharmacy.users where role = 'Owner' and active and ($1::int is null or id <> $1)",
    [excludeId ?? null],
  );
  return rows[0]?.n ?? 0;
}

export interface CreateStaffInput {
  name: string;
  nameAr?: string | null;
  email: string;
  role: Role;
  password: string;
}

export async function createStaff(client: PoolClient, input: CreateStaffInput): Promise<{ id: number }> {
  const { rows: [existing] } = await client.query<{ id: number }>(
    'select id from pharmacy.users where lower(email) = lower($1)', [input.email]);
  if (existing) throw new InventoryError('conflict', 'That email is already used by another employee');
  const { rows: [created] } = await client.query<{ id: number }>(
    `insert into pharmacy.users (name, name_ar, email, role, active, password_hash)
     values ($1,$2,$3,$4,true,$5) returning id`,
    [input.name, input.nameAr ?? null, input.email, input.role, hashPassword(input.password)],
  );
  if (!created) throw new Error('Cannot create the employee');
  return { id: created.id };
}

export interface UpdateStaffInput {
  id: number;
  name?: string;
  nameAr?: string | null;
  email?: string;
  role?: Role;
  active?: boolean;
  actorId: number;
  actorRole: Role;
}

/**
 * Edits an employee. The guards here are the point of the whole screen: nobody changes
 * their own role, nobody deactivates themselves, and the last active owner stays active.
 */
export async function updateStaff(client: PoolClient, input: UpdateStaffInput): Promise<{ id: number }> {
  const { rows: [user] } = await client.query<{ id: number; role: Role; active: boolean }>(
    'select id, role, active from pharmacy.users where id = $1 for update', [input.id]);
  if (!user) throw new InventoryError('not_found', 'Employee not found');
  if (input.actorId === user.id && input.role !== undefined && input.role !== user.role) {
    throw new InventoryError('forbidden', 'You cannot change your own role');
  }
  if (input.actorId === user.id && input.active === false) {
    throw new InventoryError('forbidden', 'You cannot deactivate your own account');
  }
  const nextRole = input.role ?? user.role;
  const nextActive = input.active ?? user.active;
  if (user.role === 'Owner' && (nextRole !== 'Owner' || !nextActive)) {
    const others = await activeOwners(client, user.id);
    if (others === 0) throw new InventoryError('conflict', 'This is the last active owner account');
  }
  if (input.email) {
    const { rows: [taken] } = await client.query<{ id: number }>(
      'select id from pharmacy.users where lower(email) = lower($1) and id <> $2', [input.email, user.id]);
    if (taken) throw new InventoryError('conflict', 'That email is already used by another employee');
  }
  await client.query(
    `update pharmacy.users set
       name = coalesce($2, name), name_ar = coalesce($3, name_ar),
       email = coalesce($4, email), role = $5, active = $6
     where id = $1`,
    [user.id, input.name ?? null, input.nameAr ?? null, input.email ?? null, nextRole, nextActive],
  );
  return { id: user.id };
}

/** Sets a password. The hash never leaves the database and the password is never returned. */
export async function setStaffPassword(client: PoolClient, id: number, password: string): Promise<{ id: number }> {
  const { rowCount } = await client.query('update pharmacy.users set password_hash = $2 where id = $1', [id, hashPassword(password)]);
  if (!rowCount) throw new InventoryError('not_found', 'Employee not found');
  return { id };
}
