import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import {
  AuthenticatedRequest,
  clearSessionCookie,
  hashPassword,
  requireAuth,
  requireBusinessRole,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signToken,
  verifyPassword,
} from '../auth.ts';

export const authRouter = Router();

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(6).max(32).optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  confirmPassword: z.string().min(8).max(128),
  preferredLanguage: z.string().trim().min(2).max(12).default('en'),
  country: z.string().trim().min(2).max(60).default('KE'),
  acceptTerms: z.literal(true),
});

authRouter.post('/auth/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }
  const { fullName, email, phone, password, confirmPassword, preferredLanguage, country } = parsed.data;
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match' });
    return;
  }

  const normalizedEmail = email.toLowerCase();
  const normalizedPhone = phone ? phone.trim() : null;
  const db = getDb();

  const existing = db
    .prepare('SELECT id FROM users WHERE email = ? OR (? IS NOT NULL AND phone = ?)')
    .get(normalizedEmail, normalizedPhone, normalizedPhone);
  if (existing) {
    res.status(409).json({ error: 'An account with this email or phone number already exists' });
    return;
  }

  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(password);
  const verificationToken = crypto.randomBytes(20).toString('hex');

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO users (id, email, phone, password_hash, email_verified, verification_token)
       VALUES (?, ?, ?, ?, 0, ?)`
    ).run(userId, normalizedEmail, normalizedPhone, passwordHash, verificationToken);

    db.prepare(
      `INSERT INTO profiles (user_id, full_name, preferred_language, country, terms_accepted_at)
       VALUES (?, ?, ?, ?, datetime('now'))`
    ).run(userId, fullName, preferredLanguage, country);

    db.prepare(
      `INSERT INTO language_preferences (id, user_id, language_code)
       VALUES (?, ?, ?)`
    ).run(crypto.randomUUID(), userId, preferredLanguage);

    // Automatically attach any pending employee invitations for this email
    const pendingInvites = db
      .prepare(`SELECT * FROM business_invitations WHERE lower(email) = ? AND status = 'pending'`)
      .all(normalizedEmail) as Array<{
        id: string;
        business_id: string;
        branch_id: string | null;
        role: string;
        permissions_json: string;
      }>;

    for (const inv of pendingInvites) {
      db.prepare(
        `INSERT OR IGNORE INTO business_members (id, business_id, user_id, branch_id, role, permissions_json, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`
      ).run(crypto.randomUUID(), inv.business_id, userId, inv.branch_id, inv.role, inv.permissions_json);
      db.prepare(`UPDATE employees SET user_id = ?, status = 'active', updated_at = datetime('now') WHERE business_id = ? AND lower(email) = ?`)
        .run(userId, inv.business_id, normalizedEmail);
      db.prepare(`UPDATE business_invitations SET status = 'accepted' WHERE id = ?`).run(inv.id);
    }
  });

  const token = signToken(userId, 'user');
  setSessionCookie(res, SESSION_COOKIE_NAME, token);
  res.status(201).json({
    token,
    verificationToken,
    user: {
      id: userId,
      email: normalizedEmail,
      phone: normalizedPhone,
      fullName,
      preferredLanguage,
      country,
      emailVerified: false,
    },
  });
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(160),
  password: z.string().min(1).max(128),
});

authRouter.post('/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email/phone and password are required' });
    return;
  }
  const { identifier, password } = parsed.data;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.phone, u.password_hash, u.email_verified, u.status,
              p.full_name, p.preferred_language, p.country, p.avatar_url
       FROM users u
       JOIN profiles p ON p.user_id = u.id
       WHERE lower(u.email) = lower(?) OR u.phone = ?`
    )
    .get(identifier, identifier) as
    | {
        id: string;
        email: string;
        phone: string | null;
        password_hash: string;
        email_verified: number;
        status: string;
        full_name: string;
        preferred_language: string;
        country: string;
        avatar_url: string | null;
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }
  if (row.status === 'suspended') {
    res.status(403).json({ error: 'Account is suspended' });
    return;
  }

  const token = signToken(row.id, 'user');
  setSessionCookie(res, SESSION_COOKIE_NAME, token);
  res.json({
    token,
    user: {
      id: row.id,
      email: row.email,
      phone: row.phone,
      fullName: row.full_name,
      preferredLanguage: row.preferred_language,
      country: row.country,
      avatarUrl: row.avatar_url,
      emailVerified: Boolean(row.email_verified),
    },
  });
});

authRouter.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res, SESSION_COOKIE_NAME);
  res.json({ ok: true });
});

authRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const profile = db
    .prepare(
      `SELECT p.*, u.email, u.phone, u.email_verified, u.status
       FROM profiles p JOIN users u ON u.id = p.user_id
       WHERE p.user_id = ?`
    )
    .get(req.user!.id) as Record<string, unknown> | undefined;
  res.json({ user: req.user, profile });
});

authRouter.post('/auth/verify-email', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE users SET email_verified = 1, verification_token = NULL, updated_at = datetime('now') WHERE id = ?`).run(
    req.user!.id
  );
  res.json({ ok: true, emailVerified: true });
});

authRouter.post('/auth/forgot-password', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email) {
    res.status(400).json({ error: 'Email is required' });
    return;
  }
  const db = getDb();
  const user = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email) as { id: string } | undefined;
  if (!user) {
    // Do not leak user existence
    res.json({ ok: true, message: 'If an account matches that email, reset instructions are ready.' });
    return;
  }
  const resetCode = crypto.randomBytes(6).toString('hex').toUpperCase();
  const resetHash = crypto.createHash('sha256').update(resetCode).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.prepare(`UPDATE users SET reset_token_hash = ?, reset_token_expires_at = ? WHERE id = ?`).run(
    resetHash,
    expiresAt,
    user.id
  );
  // In an environment without SMTP configured, return the reset reference only when explicitly testing locally or prompt SMTP setup
  res.json({
    ok: true,
    message: 'Password reset code generated.',
    devResetHint: process.env.NODE_ENV !== 'production' ? resetCode : undefined,
  });
});

authRouter.post('/auth/reset-password', (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    resetCode: z.string().min(4),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request' });
    return;
  }
  const db = getDb();
  const resetHash = crypto.createHash('sha256').update(parsed.data.resetCode.trim().toUpperCase()).digest('hex');
  const user = db
    .prepare(
      `SELECT id, reset_token_expires_at FROM users
       WHERE lower(email) = lower(?) AND reset_token_hash = ?`
    )
    .get(parsed.data.email, resetHash) as { id: string; reset_token_expires_at: string | null } | undefined;

  if (!user || !user.reset_token_expires_at || new Date(user.reset_token_expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Invalid or expired reset code' });
    return;
  }
  db.prepare(
    `UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_token_expires_at = NULL, updated_at = datetime('now') WHERE id = ?`
  ).run(hashPassword(parsed.data.newPassword), user.id);
  res.json({ ok: true });
});

authRouter.patch('/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().max(32).optional(),
    email: z.string().trim().email().max(160).optional(),
    preferredLanguage: z.string().trim().min(2).max(12).optional(),
    country: z.string().trim().min(2).max(60).optional(),
    avatarUrl: z.string().trim().max(500).optional(),
    notificationEmail: z.boolean().optional(),
    notificationPush: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    return;
  }
  const db = getDb();
  const d = parsed.data;
  withTransaction(db, () => {
    if (d.email !== undefined) {
      db.prepare(`UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?`).run(
        d.email.toLowerCase(),
        req.user!.id
      );
    }
    if (d.phone !== undefined) {
      db.prepare(`UPDATE users SET phone = ?, updated_at = datetime('now') WHERE id = ?`).run(
        d.phone || null,
        req.user!.id
      );
    }
    db.prepare(
      `UPDATE profiles
       SET full_name = COALESCE(?, full_name),
           preferred_language = COALESCE(?, preferred_language),
           country = COALESCE(?, country),
           avatar_url = COALESCE(?, avatar_url),
           notification_email = COALESCE(?, notification_email),
           notification_push = COALESCE(?, notification_push),
           updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(
      d.fullName ?? null,
      d.preferredLanguage ?? null,
      d.country ?? null,
      d.avatarUrl ?? null,
      d.notificationEmail !== undefined ? (d.notificationEmail ? 1 : 0) : null,
      d.notificationPush !== undefined ? (d.notificationPush ? 1 : 0) : null,
      req.user!.id
    );
  });
  res.json({ ok: true });
});

authRouter.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password payload' });
    return;
  }
  const db = getDb();
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as {
    password_hash: string;
  };
  if (!verifyPassword(parsed.data.currentPassword, row.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(parsed.data.newPassword),
    req.user!.id
  );
  res.json({ ok: true });
});

authRouter.post('/auth/delete-account', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare(`UPDATE users SET status = 'deletion_requested', updated_at = datetime('now') WHERE id = ?`).run(
    req.user!.id
  );
  clearSessionCookie(res, SESSION_COOKIE_NAME);
  res.json({ ok: true });
});

// ================= BUSINESSES & BRANCHES =================

const createBusinessSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60).default('retail'),
  description: z.string().trim().max(500).optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().max(160).optional(),
  country: z.string().trim().min(2).max(60).default('KE'),
  city: z.string().trim().max(80).optional(),
  address: z.string().trim().max(240).optional(),
  currency: z.string().trim().min(3).max(6).default('KES'),
  currencyDecimals: z.number().int().min(0).max(4).default(2),
  preferredLanguage: z.string().trim().min(2).max(12).default('en'),
  taxRate: z.number().min(0).max(100).default(0),
  taxInclusive: z.boolean().default(false),
  receiptFooter: z.string().trim().max(300).optional(),
});

authRouter.get('/businesses', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT b.*, m.role AS member_role, m.branch_id AS assigned_branch_id, m.permissions_json,
              s.status AS subscription_status, sp.code AS plan_code, sp.name AS plan_name
       FROM businesses b
       JOIN business_members m ON m.business_id = b.id
       LEFT JOIN subscriptions s ON s.business_id = b.id
       LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
       WHERE m.user_id = ? AND m.status = 'active' AND b.is_deleted = 0
       ORDER BY b.created_at ASC`
    )
    .all(req.user!.id);
  res.json({ businesses: rows });
});

authRouter.post('/businesses', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = createBusinessSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid business information' });
    return;
  }
  const d = parsed.data;
  const db = getDb();
  const businessId = crypto.randomUUID();
  const mainBranchId = crypto.randomUUID();

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO businesses
        (id, owner_user_id, name, description, category, owner_name, phone, email, country, city, address, currency, currency_decimals, preferred_language, tax_rate, tax_inclusive, receipt_footer)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      businessId,
      req.user!.id,
      d.name,
      d.description || null,
      d.category,
      d.ownerName || req.user!.fullName,
      d.phone || req.user!.phone || null,
      d.email || req.user!.email,
      d.country,
      d.city || null,
      d.address || null,
      d.currency.toUpperCase(),
      d.currencyDecimals,
      d.preferredLanguage,
      d.taxRate,
      d.taxInclusive ? 1 : 0,
      d.receiptFooter || 'Thank you for your business!'
    );

    db.prepare(
      `INSERT INTO branches (id, business_id, name, code, city, address, phone, is_main)
       VALUES (?, ?, 'Main Branch', 'MAIN', ?, ?, ?, 1)`
    ).run(mainBranchId, businessId, d.city || null, d.address || null, d.phone || null);

    db.prepare(
      `INSERT INTO business_members (id, business_id, user_id, branch_id, role, permissions_json, status)
       VALUES (?, ?, ?, ?, 'owner', '{}', 'active')`
    ).run(crypto.randomUUID(), businessId, req.user!.id, mainBranchId);

    db.prepare(
      `INSERT INTO employees (id, business_id, user_id, branch_id, full_name, email, phone, role, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'owner', 'active')`
    ).run(
      crypto.randomUUID(),
      businessId,
      req.user!.id,
      mainBranchId,
      d.ownerName || req.user!.fullName,
      req.user!.email,
      req.user!.phone || null
    );

    db.prepare(`INSERT INTO business_settings (business_id) VALUES (?)`).run(businessId);

    db.prepare(
      `INSERT INTO subscriptions (id, business_id, plan_id, status, current_period_start)
       VALUES (?, ?, 'plan_free', 'active', datetime('now'))`
    ).run(crypto.randomUUID(), businessId);

    // Seed standard expense categories for the new shop
    const defaultExpCats = [
      'Rent',
      'Electricity',
      'Water',
      'Transport',
      'Salaries',
      'Internet',
      'Packaging',
      'Maintenance',
      'Marketing',
      'Other Expenses',
    ];
    const insertExpCat = db.prepare(
      `INSERT INTO expense_categories (id, business_id, name) VALUES (?, ?, ?)`
    );
    for (const cat of defaultExpCats) {
      insertExpCat.run(crypto.randomUUID(), businessId, cat);
    }

    db.prepare(
      `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json)
       VALUES (?, ?, ?, 'business.created', 'business', ?, ?)`
    ).run(crypto.randomUUID(), businessId, req.user!.id, businessId, JSON.stringify({ name: d.name }));
  });

  const created = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId);
  res.status(201).json({ business: created, mainBranchId });
});

authRouter.get(
  '/businesses/:businessId/settings',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(req.params.businessId);
    const settings = db
      .prepare('SELECT * FROM business_settings WHERE business_id = ?')
      .get(req.params.businessId);
    const branches = db
      .prepare('SELECT * FROM branches WHERE business_id = ? ORDER BY is_main DESC, created_at ASC')
      .all(req.params.businessId);
    res.json({ business, settings, branches });
  }
);

authRouter.patch(
  '/businesses/:businessId/settings',
  requireAuth,
  requireBusinessRole(['owner']),
  (req: AuthenticatedRequest, res) => {
    const b = req.body || {};
    const db = getDb();
    withTransaction(db, () => {
      db.prepare(
        `UPDATE businesses
         SET name = COALESCE(?, name),
             description = COALESCE(?, description),
             category = COALESCE(?, category),
             logo_url = COALESCE(?, logo_url),
             phone = COALESCE(?, phone),
             email = COALESCE(?, email),
             country = COALESCE(?, country),
             city = COALESCE(?, city),
             address = COALESCE(?, address),
             currency = COALESCE(?, currency),
             currency_decimals = COALESCE(?, currency_decimals),
             preferred_language = COALESCE(?, preferred_language),
             tax_rate = COALESCE(?, tax_rate),
             tax_inclusive = COALESCE(?, tax_inclusive),
             tax_id = COALESCE(?, tax_id),
             receipt_header = COALESCE(?, receipt_header),
             receipt_footer = COALESCE(?, receipt_footer),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        b.name ?? null,
        b.description ?? null,
        b.category ?? null,
        b.logoUrl ?? null,
        b.phone ?? null,
        b.email ?? null,
        b.country ?? null,
        b.city ?? null,
        b.address ?? null,
        b.currency ? String(b.currency).toUpperCase() : null,
        b.currencyDecimals ?? null,
        b.preferredLanguage ?? null,
        b.taxRate ?? null,
        b.taxInclusive !== undefined ? (b.taxInclusive ? 1 : 0) : null,
        b.taxId ?? null,
        b.receiptHeader ?? null,
        b.receiptFooter ?? null,
        req.params.businessId
      );

      db.prepare(
        `UPDATE business_settings
         SET allow_negative_stock = COALESCE(?, allow_negative_stock),
             low_stock_alert_enabled = COALESCE(?, low_stock_alert_enabled),
             default_low_stock_threshold = COALESCE(?, default_low_stock_threshold),
             enabled_payment_methods_json = COALESCE(?, enabled_payment_methods_json),
             date_format = COALESCE(?, date_format),
             timezone = COALESCE(?, timezone),
             accounting_basis = COALESCE(?, accounting_basis),
             updated_at = datetime('now')
         WHERE business_id = ?`
      ).run(
        b.allowNegativeStock !== undefined ? (b.allowNegativeStock ? 1 : 0) : null,
        b.lowStockAlertEnabled !== undefined ? (b.lowStockAlertEnabled ? 1 : 0) : null,
        b.defaultLowStockThreshold ?? null,
        b.enabledPaymentMethods ? JSON.stringify(b.enabledPaymentMethods) : null,
        b.dateFormat ?? null,
        b.timezone ?? null,
        b.accountingBasis ?? null,
        req.params.businessId
      );

      db.prepare(
        `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id)
         VALUES (?, ?, ?, 'settings.updated', 'business', ?)`
      ).run(crypto.randomUUID(), req.params.businessId, req.user!.id, req.params.businessId);
    });
    res.json({ ok: true });
  }
);

authRouter.get(
  '/businesses/:businessId/branches',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const branches = db
      .prepare('SELECT * FROM branches WHERE business_id = ? ORDER BY is_main DESC, created_at ASC')
      .all(req.params.businessId);
    res.json({ branches });
  }
);

authRouter.post(
  '/businesses/:businessId/branches',
  requireAuth,
  requireBusinessRole(['owner']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      code: z.string().trim().max(20).optional(),
      phone: z.string().trim().max(32).optional(),
      city: z.string().trim().max(80).optional(),
      address: z.string().trim().max(200).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid branch details' });
      return;
    }
    const db = getDb();
    const id = crypto.randomUUID();
    const d = parsed.data;
    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO branches (id, business_id, name, code, phone, city, address, is_main)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(id, req.params.businessId, d.name, d.code || null, d.phone || null, d.city || null, d.address || null);

      // Initialize branch_inventory rows at 0 for existing products
      const products = db
        .prepare('SELECT id FROM products WHERE business_id = ? AND is_deleted = 0')
        .all(req.params.businessId) as Array<{ id: string }>;
      const ins = db.prepare(
        `INSERT OR IGNORE INTO branch_inventory (branch_id, product_id, business_id, stock) VALUES (?, ?, ?, 0)`
      );
      for (const p of products) {
        ins.run(id, p.id, req.params.businessId);
      }
    });
    res.status(201).json({ branch: db.prepare('SELECT * FROM branches WHERE id = ?').get(id) });
  }
);
