import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { query } from '../db/index.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export type UserRole =
  | 'procurement_officer'
  | 'supplier'
  | 'warehouse_operator'
  | 'production_planner'
  | 'quality_inspector'
  | 'finance_officer'
  | 'executive';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  plantId: string | null;
  departmentId: string | null;
  supplierId: string | null;
  approvalLimit: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function getAccessSecret(): string {
  return process.env.JWT_ACCESS_SECRET || 'dev-supplysphere-access-secret-32chars';
}

export function getRefreshSecret(): string {
  return process.env.JWT_REFRESH_SECRET || 'dev-supplysphere-refresh-secret-32chars';
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid Authorization header');
    }

    const token = authHeader.slice(7).trim();
    const payload = jwt.verify(token, getAccessSecret()) as { sub: string; role: UserRole };

    const userRes = await query<{
      id: string;
      email: string;
      full_name: string;
      role: UserRole;
      plant_id: string | null;
      department_id: string | null;
      supplier_id: string | null;
      approval_limit: string;
      is_active: boolean;
    }>(
      `SELECT id, email, full_name, role, plant_id, department_id, supplier_id, approval_limit::text, is_active
       FROM users WHERE id = $1`,
      [payload.sub]
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedError('User account is inactive or does not exist');
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      plantId: user.plant_id,
      departmentId: user.department_id,
      supplierId: user.supplier_id,
      approvalLimit: Number(user.approval_limit),
    };

    next();
  } catch (err) {
    if (err instanceof UnauthorizedError) return next(err);
    return next(new UnauthorizedError('Invalid or expired access token'));
  }
}

export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(
          `Role '${req.user.role}' is not authorized to perform this operation`
        )
      );
    }
    next();
  };
}

export async function assertWarehousePermission(
  user: AuthUser,
  warehouseId: string,
  level: 'read' | 'write' | 'adjust'
): Promise<void> {
  if (user.role === 'executive') return;

  const permRes = await query<{
    can_read: boolean;
    can_write: boolean;
    can_adjust: boolean;
  }>(
    `SELECT can_read, can_write, can_adjust
     FROM user_warehouse_permissions
     WHERE user_id = $1 AND warehouse_id = $2`,
    [user.id, warehouseId]
  );

  const perm = permRes.rows[0];
  if (!perm) {
    // Allow read for non-supplier internal roles if no explicit restriction, but require explicit write/adjust
    if (level === 'read' && user.role !== 'supplier') return;
    throw new ForbiddenError(`No ${level} permission for warehouse ${warehouseId}`);
  }

  if (level === 'read' && !perm.can_read) {
    throw new ForbiddenError('Warehouse read permission denied');
  }
  if (level === 'write' && !perm.can_write) {
    throw new ForbiddenError('Warehouse write permission denied');
  }
  if (level === 'adjust' && !perm.can_adjust) {
    throw new ForbiddenError('Warehouse stock adjustment permission denied');
  }
}
