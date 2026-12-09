import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import {
  ADMIN_COOKIE_NAME,
  AuthenticatedRequest,
  clearSessionCookie,
  hashPassword,
  requireAuth,
  requireBusinessRole,
  requirePlatformAdmin,
  setSessionCookie,
  signToken,
  verifyPassword,
} from '../auth.ts';

export const teamAdminRouter = Router();

// ================= EMPLOYEES & INVITATIONS =================

teamAdminRouter.get(
  '/businesses/:businessId/employees',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const employees = db
      .prepare(
        `SELECT e.*, b.name AS branch_name
         FROM employees e
         LEFT JOIN branches b ON b.id = e.branch_id
         WHERE e.business_id = ?
         ORDER BY e.created_at ASC`
      )
      .all(req.params.businessId);

    const invitations = db
      .prepare(
        `SELECT i.*, b.name AS branch_name
         FROM business_invitations i
         LEFT JOIN branches b ON b.id = i.branch_id
         WHERE i.business_id = ? AND i.status = 'pending'
         ORDER BY i.created_at DESC`
      )
      .all(req.params.businessId);

    res.json({ employees, invitations });
  }
);

teamAdminRouter.post(
  '/businesses/:businessId/employees/invite',
  requireAuth,
  requireBusinessRole(['owner']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(160),
      phone: z.string().trim().max(32).optional().nullable(),
      role: z.enum(['manager', 'cashier', 'inventory_manager', 'accountant']),
      branchId: z.string().optional().nullable(),
      permissions: z.record(z.string(), z.boolean()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid employee invitation' });
      return;
    }
    const d = parsed.data;
    const normalizedEmail = d.email.toLowerCase();
    const db = getDb();
    const permsJson = JSON.stringify(d.permissions || {});

    const result = withTransaction(db, () => {
      const existingUser = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(normalizedEmail) as
        | { id: string }
        | undefined;
      const empId = crypto.randomUUID();

      if (existingUser) {
        db.prepare(
          `INSERT OR REPLACE INTO business_members (id, business_id, user_id, branch_id, role, permissions_json, status, updated_at)
           VALUES (COALESCE((SELECT id FROM business_members WHERE business_id = ? AND user_id = ?), ?), ?, ?, ?, ?, ?, 'active', datetime('now'))`
        ).run(
          req.params.businessId,
          existingUser.id,
          crypto.randomUUID(),
          req.params.businessId,
          existingUser.id,
          d.branchId || null,
          d.role,
          permsJson
        );
        db.prepare(
          `INSERT INTO employees (id, business_id, user_id, branch_id, full_name, email, phone, role, permissions_json, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
        ).run(empId, req.params.businessId, existingUser.id, d.branchId || null, d.fullName, normalizedEmail, d.phone || null, d.role, permsJson);

        db.prepare(
          `INSERT INTO notifications (id, business_id, user_id, type, title, message, severity)
           VALUES (?, ?, ?, 'employee_invitation', ?, ?, 'info')`
        ).run(
          crypto.randomUUID(),
          req.params.businessId,
          existingUser.id,
          `Added to staff team as ${d.role}`,
          `${req.user!.fullName} granted you ${d.role} access.`
        );
        return { mode: 'linked_existing_user', empId };
      } else {
        const token = crypto.randomBytes(16).toString('hex');
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        db.prepare(
          `INSERT INTO business_invitations (id, business_id, branch_id, invited_by_user_id, email, phone, role, permissions_json, token, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          req.params.businessId,
          d.branchId || null,
          req.user!.id,
          normalizedEmail,
          d.phone || null,
          d.role,
          permsJson,
          token,
          expiresAt
        );
        db.prepare(
          `INSERT INTO employees (id, business_id, user_id, branch_id, full_name, email, phone, role, permissions_json, status)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 'invited')`
        ).run(empId, req.params.businessId, d.branchId || null, d.fullName, normalizedEmail, d.phone || null, d.role, permsJson);

        db.prepare(
          `INSERT INTO notifications (id, business_id, type, title, message, severity)
           VALUES (?, ?, 'employee_invitation', ?, ?, 'info')`
        ).run(
          crypto.randomUUID(),
          req.params.businessId,
          `Invitation created for ${d.fullName}`,
          `When ${normalizedEmail} registers on DukaFlow, their ${d.role} access activates automatically.`
        );
        return { mode: 'pending_registration', empId, inviteToken: token };
      }
    });

    res.status(201).json(result);
  }
);

teamAdminRouter.patch(
  '/businesses/:businessId/employees/:employeeId',
  requireAuth,
  requireBusinessRole(['owner']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      role: z.enum(['manager', 'cashier', 'inventory_manager', 'accountant']).optional(),
      status: z.enum(['active', 'inactive']).optional(),
      branchId: z.string().nullable().optional(),
      permissions: z.record(z.string(), z.boolean()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid employee update' });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const emp = db
      .prepare('SELECT * FROM employees WHERE id = ? AND business_id = ?')
      .get(req.params.employeeId, req.params.businessId) as
      | { id: string; user_id: string | null; role: string }
      | undefined;
    if (!emp) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    if (emp.role === 'owner') {
      res.status(400).json({ error: 'Owner role cannot be downgraded here' });
      return;
    }

    withTransaction(db, () => {
      const permsJson = d.permissions ? JSON.stringify(d.permissions) : null;
      db.prepare(
        `UPDATE employees
         SET role = COALESCE(?, role),
             status = COALESCE(?, status),
             branch_id = COALESCE(?, branch_id),
             permissions_json = COALESCE(?, permissions_json),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(d.role ?? null, d.status ?? null, d.branchId ?? null, permsJson, emp.id);

      if (emp.user_id) {
        db.prepare(
          `UPDATE business_members
           SET role = COALESCE(?, role),
               status = COALESCE(?, status),
               branch_id = COALESCE(?, branch_id),
               permissions_json = COALESCE(?, permissions_json),
               updated_at = datetime('now')
           WHERE business_id = ? AND user_id = ?`
        ).run(d.role ?? null, d.status ?? null, d.branchId ?? null, permsJson, req.params.businessId, emp.user_id);
      }

      db.prepare(
        `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json)
         VALUES (?, ?, ?, 'employee.updated', 'employee', ?, ?)`
      ).run(crypto.randomUUID(), req.params.businessId, req.user!.id, emp.id, JSON.stringify(d));
    });
    res.json({ ok: true });
  }
);

teamAdminRouter.get(
  '/businesses/:businessId/audit-logs',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const logs = db
      .prepare(
        `SELECT a.*, pr.full_name AS actor_name
         FROM audit_logs a
         LEFT JOIN profiles pr ON pr.user_id = a.user_id
         WHERE a.business_id = ?
         ORDER BY a.created_at DESC
         LIMIT 150`
      )
      .all(req.params.businessId);
    res.json({ logs });
  }
);

// ================= NOTIFICATIONS =================

teamAdminRouter.get(
  '/businesses/:businessId/notifications',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const notifications = db
      .prepare(
        `SELECT * FROM notifications WHERE business_id = ? ORDER BY created_at DESC LIMIT 80`
      )
      .all(req.params.businessId);
    res.json({ notifications });
  }
);

teamAdminRouter.post(
  '/businesses/:businessId/notifications/read-all',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1 WHERE business_id = ?').run(req.params.businessId);
    res.json({ ok: true });
  }
);

// ================= SUBSCRIPTIONS & PAYMENT INTEGRATIONS =================

teamAdminRouter.get('/subscription-plans', (_req, res) => {
  const db = getDb();
  const plans = db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY monthly_price_kes ASC').all();
  res.json({ plans });
});

teamAdminRouter.get(
  '/businesses/:businessId/subscription',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const subscription = db
      .prepare(
        `SELECT s.*, sp.code AS plan_code, sp.name AS plan_name, sp.monthly_price_kes, sp.features_json
         FROM subscriptions s
         JOIN subscription_plans sp ON sp.id = s.plan_id
         WHERE s.business_id = ?
         ORDER BY s.created_at DESC LIMIT 1`
      )
      .get(req.params.businessId);
    const plans = db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY monthly_price_kes ASC').all();
    res.json({ subscription, plans });
  }
);

teamAdminRouter.post(
  '/businesses/:businessId/subscription/request-change',
  requireAuth,
  requireBusinessRole(['owner']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      planId: z.string().min(1),
      paymentReference: z.string().trim().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid subscription change request' });
      return;
    }
    const db = getDb();
    const plan = db.prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1').get(parsed.data.planId) as
      | { id: string; monthly_price_kes: number; name: string }
      | undefined;
    if (!plan) {
      res.status(404).json({ error: 'Subscription plan not found' });
      return;
    }

    if (plan.monthly_price_kes > 0 && !parsed.data.paymentReference?.trim()) {
      res.status(400).json({
        error: 'Paid plans require a verified payment transaction reference before review/activation',
      });
      return;
    }

    // Paid plans enter pending_verification until verified by provider webhook or platform admin; free downgrade activates immediately
    const newStatus = plan.monthly_price_kes === 0 ? 'active' : 'pending_verification';
    const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(
      `UPDATE subscriptions
       SET plan_id = ?,
           status = ?,
           payment_reference = ?,
           current_period_start = datetime('now'),
           current_period_end = ?,
           updated_at = datetime('now')
       WHERE business_id = ?`
    ).run(plan.id, newStatus, parsed.data.paymentReference?.trim() || null, nextMonth, req.params.businessId);

    db.prepare(
      `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json)
       VALUES (?, ?, ?, 'subscription.requested', 'subscription', ?, ?)`
    ).run(
      crypto.randomUUID(),
      req.params.businessId,
      req.user!.id,
      plan.id,
      JSON.stringify({ planName: plan.name, status: newStatus, paymentReference: parsed.data.paymentReference || null })
    );

    res.json({ ok: true, status: newStatus });
  }
);

teamAdminRouter.get(
  '/businesses/:businessId/payment-integrations',
  requireAuth,
  requireBusinessRole(['owner', 'manager']),
  (req, res) => {
    const db = getDb();
    const integrations = db
      .prepare('SELECT id, business_id, provider, country, is_enabled, is_configured, public_config_json, updated_at FROM payment_integrations WHERE business_id = ?')
      .all(req.params.businessId);
    res.json({ integrations });
  }
);

teamAdminRouter.put(
  '/businesses/:businessId/payment-integrations/:provider',
  requireAuth,
  requireBusinessRole(['owner']),
  (req, res) => {
    const schema = z.object({
      country: z.string().trim().min(2).max(40).default('KE'),
      isEnabled: z.boolean(),
      publicConfig: z.record(z.string(), z.string()).default({}),
      hasCredentials: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment integration configuration' });
      return;
    }
    const db = getDb();
    db.prepare(
      `INSERT OR REPLACE INTO payment_integrations (id, business_id, provider, country, is_enabled, is_configured, public_config_json, updated_at)
       VALUES (COALESCE((SELECT id FROM payment_integrations WHERE business_id = ? AND provider = ?), ?), ?, ?, ?, ?, ?, ?, datetime('now'))`
    ).run(
      req.params.businessId,
      req.params.provider,
      crypto.randomUUID(),
      req.params.businessId,
      req.params.provider,
      parsed.data.country,
      parsed.data.isEnabled ? 1 : 0,
      parsed.data.hasCredentials ? 1 : 0,
      JSON.stringify(parsed.data.publicConfig)
    );
    res.json({ ok: true });
  }
);

// ================= SUPPORT & ANNOUNCEMENTS =================

teamAdminRouter.get('/announcements', (_req, res) => {
  const db = getDb();
  const announcements = db
    .prepare('SELECT * FROM platform_announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 10')
    .all();
  res.json({ announcements });
});

teamAdminRouter.get('/support/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const tickets = db
    .prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id);
  res.json({ tickets });
});

teamAdminRouter.post('/support/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    businessId: z.string().optional().nullable(),
    ticketType: z.enum(['support', 'bug', 'feature_request']),
    subject: z.string().trim().min(3).max(160),
    message: z.string().trim().min(5).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid support request' });
    return;
  }
  const db = getDb();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO support_tickets (id, business_id, user_id, ticket_type, subject, message)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, parsed.data.businessId || null, req.user!.id, parsed.data.ticketType, parsed.data.subject, parsed.data.message);
  res.status(201).json({ ticket: db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id) });
});

// ================= ISOLATED PLATFORM ADMINISTRATION =================

function getPlatformAdminConfig() {
  const db = getDb();
  const envPasscode = process.env.PLATFORM_ADMIN_PASSCODE?.trim();
  const claimedHashRow = db
    .prepare(`SELECT value FROM platform_config WHERE key = 'admin_passcode_hash'`)
    .get() as { value: string } | undefined;
  return {
    envConfigured: Boolean(envPasscode),
    claimed: Boolean(claimedHashRow?.value),
    envPasscode,
    claimedHash: claimedHashRow?.value,
  };
}

teamAdminRouter.get('/admin/status', (_req, res) => {
  const cfg = getPlatformAdminConfig();
  res.json({
    configured: cfg.envConfigured || cfg.claimed,
    needsFirstRunClaim: !cfg.envConfigured && !cfg.claimed,
  });
});

// One-time bootstrap claim when PLATFORM_ADMIN_PASSCODE is unset
teamAdminRouter.post('/admin/claim', (req, res) => {
  const cfg = getPlatformAdminConfig();
  if (cfg.envConfigured || cfg.claimed) {
    res.status(409).json({ error: 'Platform administrator access is already configured' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (passcode.length < 8) {
    res.status(400).json({ error: 'Administrator passcode must be at least 8 characters' });
    return;
  }
  const db = getDb();
  const hash = hashPassword(passcode);
  db.prepare(`INSERT INTO platform_config (key, value) VALUES ('admin_passcode_hash', ?)`).run(hash);
  const token = signToken('platform_admin', 'platform_admin', 60 * 60 * 8);
  setSessionCookie(res, ADMIN_COOKIE_NAME, token, 60 * 60 * 8);
  res.status(201).json({ token });
});

teamAdminRouter.post('/admin/login', (req, res) => {
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  const cfg = getPlatformAdminConfig();
  if (!cfg.envConfigured && !cfg.claimed) {
    res.status(400).json({ error: 'Platform administrator passcode has not been initialized yet' });
    return;
  }
  let valid = false;
  if (cfg.envConfigured && cfg.envPasscode) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(cfg.envPasscode);
    valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else if (cfg.claimedHash) {
    valid = verifyPassword(passcode, cfg.claimedHash);
  }
  if (!valid) {
    res.status(401).json({ error: 'Invalid administrator passcode' });
    return;
  }
  const token = signToken('platform_admin', 'platform_admin', 60 * 60 * 8);
  setSessionCookie(res, ADMIN_COOKIE_NAME, token, 60 * 60 * 8);
  res.json({ token });
});

teamAdminRouter.post('/admin/logout', (_req, res) => {
  clearSessionCookie(res, ADMIN_COOKIE_NAME);
  res.json({ ok: true });
});

teamAdminRouter.get('/admin/overview', requirePlatformAdmin, (_req, res) => {
  const db = getDb();
  const stats = {
    totalUsers: (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c,
    totalBusinesses: (db.prepare('SELECT COUNT(*) AS c FROM businesses WHERE is_deleted = 0').get() as { c: number }).c,
    totalSalesRecorded: (db.prepare("SELECT COUNT(*) AS c FROM sales WHERE status != 'voided'").get() as { c: number }).c,
    totalProducts: (db.prepare('SELECT COUNT(*) AS c FROM products WHERE is_deleted = 0').get() as { c: number }).c,
    openTickets: (db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE status != 'resolved'").get() as { c: number }).c,
    sqliteVersion: (db.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v,
  };
  const businesses = db
    .prepare(
      `SELECT b.id, b.name, b.category, b.country, b.currency, b.owner_name, b.created_at,
              s.id AS subscription_id, s.status AS subscription_status, s.payment_reference, sp.name AS plan_name
       FROM businesses b
       LEFT JOIN subscriptions s ON s.business_id = b.id
       LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
       WHERE b.is_deleted = 0
       ORDER BY b.created_at DESC`
    )
    .all();
  const plans = db.prepare('SELECT * FROM subscription_plans ORDER BY monthly_price_kes ASC').all();
  const tickets = db
    .prepare(
      `SELECT t.*, u.email AS user_email, pr.full_name AS user_name
       FROM support_tickets t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN profiles pr ON pr.user_id = t.user_id
       ORDER BY t.created_at DESC`
    )
    .all();
  const announcements = db.prepare('SELECT * FROM platform_announcements ORDER BY created_at DESC').all();

  res.json({ stats, businesses, plans, tickets, announcements });
});

teamAdminRouter.patch('/admin/plans/:planId', requirePlatformAdmin, (req, res) => {
  const schema = z.object({
    monthlyPriceKes: z.number().min(0).optional(),
    maxBusinesses: z.number().int().min(1).optional(),
    maxBranches: z.number().int().min(1).optional(),
    maxEmployees: z.number().int().min(1).optional(),
    description: z.string().trim().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plan update' });
    return;
  }
  const d = parsed.data;
  const db = getDb();
  db.prepare(
    `UPDATE subscription_plans
     SET monthly_price_kes = COALESCE(?, monthly_price_kes),
         max_businesses = COALESCE(?, max_businesses),
         max_branches = COALESCE(?, max_branches),
         max_employees = COALESCE(?, max_employees),
         description = COALESCE(?, description),
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    d.monthlyPriceKes ?? null,
    d.maxBusinesses ?? null,
    d.maxBranches ?? null,
    d.maxEmployees ?? null,
    d.description ?? null,
    req.params.planId
  );
  res.json({ ok: true });
});

teamAdminRouter.post('/admin/subscriptions/:subId/verify', requirePlatformAdmin, (req, res) => {
  const action = req.body?.action === 'reject' ? 'cancelled' : 'active';
  const db = getDb();
  db.prepare(
    `UPDATE subscriptions SET status = ?, verified_by = 'platform_admin', updated_at = datetime('now') WHERE id = ?`
  ).run(action, req.params.subId);
  res.json({ ok: true });
});

teamAdminRouter.post('/admin/announcements', requirePlatformAdmin, (req, res) => {
  const schema = z.object({
    title: z.string().trim().min(2).max(160),
    message: z.string().trim().min(3).max(800),
    severity: z.enum(['info', 'warning', 'success']).default('info'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid announcement' });
    return;
  }
  const db = getDb();
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO platform_announcements (id, title, message, severity) VALUES (?, ?, ?, ?)`).run(
    id,
    parsed.data.title,
    parsed.data.message,
    parsed.data.severity
  );
  res.status(201).json({ ok: true });
});

teamAdminRouter.patch('/admin/tickets/:ticketId', requirePlatformAdmin, (req, res) => {
  const schema = z.object({
    status: z.enum(['open', 'in_progress', 'resolved']),
    adminResponse: z.string().trim().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ticket update' });
    return;
  }
  const db = getDb();
  db.prepare(
    `UPDATE support_tickets SET status = ?, admin_response = COALESCE(?, admin_response), updated_at = datetime('now') WHERE id = ?`
  ).run(parsed.data.status, parsed.data.adminResponse ?? null, req.params.ticketId);
  res.json({ ok: true });
});
