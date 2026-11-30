import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import { query, withTransaction } from '../../db/index.js';
import { authenticate, getAccessSecret, getRefreshSecret, UserRole } from '../../middleware/auth.js';
import { ConflictError, UnauthorizedError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/errors.js';
import { recordAudit } from '../audit/audit.service.js';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const registerSupplierSchema = z.object({
  companyName: z.string().min(2).max(160),
  contactName: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().optional(),
  address: z.string().optional(),
  category: z.string().default('Raw Materials'),
});

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function issueTokens(user: { id: string; role: UserRole; email: string }) {
  const accessToken = jwt.sign(
    { sub: user.id, role: user.role, email: user.email },
    getAccessSecret(),
    { expiresIn: (process.env.JWT_ACCESS_EXPIRES_IN || '15m') as jwt.SignOptions['expiresIn'] }
  );
  const refreshToken = jwt.sign(
    { sub: user.id, jti: crypto.randomUUID() },
    getRefreshSecret(),
    { expiresIn: (process.env.JWT_REFRESH_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'] }
  );
  return { accessToken, refreshToken };
}

router.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const userRes = await query<{
      id: string;
      email: string;
      password_hash: string;
      full_name: string;
      role: UserRole;
      plant_id: string | null;
      supplier_id: string | null;
      approval_limit: string;
      is_active: boolean;
    }>(
      `SELECT id, email, password_hash, full_name, role, plant_id, supplier_id, approval_limit::text, is_active
       FROM users WHERE LOWER(email) = LOWER($1)`,
      [body.email]
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await bcrypt.compare(body.password, user.password_hash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const { accessToken, refreshToken } = issueTokens(user);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [user.id, hashToken(refreshToken), expiresAt]
    );

    await recordAudit({
      correlationId: res.locals.requestId,
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      entityType: 'user',
      entityId: user.id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        plantId: user.plant_id,
        supplierId: user.supplier_id,
        approvalLimit: Number(user.approval_limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const decoded = jwt.verify(refreshToken, getRefreshSecret()) as { sub: string };
    const tokenHash = hashToken(refreshToken);

    const tokenRes = await query<{
      id: string;
      user_id: string;
      expires_at: string;
      revoked_at: string | null;
    }>(
      `SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1`,
      [tokenHash]
    );

    const stored = tokenRes.rows[0];
    if (!stored || stored.revoked_at || new Date(stored.expires_at) < new Date()) {
      throw new UnauthorizedError('Refresh token is invalid, expired, or revoked');
    }

    const userRes = await query<{
      id: string;
      email: string;
      role: UserRole;
      is_active: boolean;
    }>(`SELECT id, email, role, is_active FROM users WHERE id = $1`, [decoded.sub]);
    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedError('User account inactive');
    }

    // Rotate refresh token
    await query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [stored.id]);
    const tokens = issueTokens(user);
    await query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [user.id, hashToken(tokens.refreshToken), new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)]
    );

    return sendSuccess(res, tokens);
  } catch (err) {
    if (err instanceof UnauthorizedError) return next(err);
    next(new UnauthorizedError('Invalid refresh token'));
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const { refreshToken } = z
      .object({ refreshToken: z.string().optional() })
      .parse(req.body || {});

    if (refreshToken) {
      await query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1`, [
        hashToken(refreshToken),
      ]);
    } else if (req.user) {
      await query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [
        req.user.id,
      ]);
    }

    return sendSuccess(res, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

router.post('/register-supplier', async (req, res, next) => {
  try {
    const body = registerSupplierSchema.parse(req.body);
    const existing = await query(`SELECT id FROM users WHERE LOWER(email) = LOWER($1)`, [body.email]);
    if (existing.rows[0]) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const result = await withTransaction(async (client) => {
      const code = `SUP-${Math.floor(1000 + Math.random() * 9000)}`;
      const supRes = await client.query<{ id: string }>(
        `INSERT INTO suppliers (code, name, contact_name, contact_email, phone, address, category, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending') RETURNING id`,
        [code, body.companyName, body.contactName, body.email, body.phone || null, body.address || null, body.category]
      );
      const supplierId = supRes.rows[0].id;

      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name, role, supplier_id, approval_limit)
         VALUES ($1, $2, $3, 'supplier', $4, 0) RETURNING id`,
        [body.email, passwordHash, body.contactName, supplierId]
      );

      await recordAudit(
        {
          correlationId: res.locals.requestId,
          actorId: userRes.rows[0].id,
          actorRole: 'supplier',
          action: 'SUPPLIER_REGISTERED',
          entityType: 'supplier',
          entityId: supplierId,
          newValues: { code, companyName: body.companyName },
        },
        client
      );

      return { supplierId, userId: userRes.rows[0].id, code };
    });

    return sendSuccess(res, result, 201);
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const perms = await query<{ warehouse_id: string; can_read: boolean; can_write: boolean; can_adjust: boolean }>(
      `SELECT warehouse_id, can_read, can_write, can_adjust FROM user_warehouse_permissions WHERE user_id = $1`,
      [req.user!.id]
    );
    return sendSuccess(res, {
      ...req.user,
      warehousePermissions: perms.rows,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
