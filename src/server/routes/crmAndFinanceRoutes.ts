import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import { AuthenticatedRequest, requireAuth, requireBusinessRole } from '../auth.ts';
import { roundMoney } from '../../lib/currency.ts';

export const crmFinanceRouter = Router();

// ================= CUSTOMERS & DEBT REPAYMENTS =================

crmFinanceRouter.get(
  '/businesses/:businessId/customers',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'accountant']),
  (req, res) => {
    const db = getDb();
    const customers = db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.status != 'voided') AS total_orders,
                (SELECT COALESCE(SUM(s.total_amount), 0) FROM sales s WHERE s.customer_id = c.id AND s.status != 'voided') AS lifetime_spend
         FROM customers c
         WHERE c.business_id = ? AND c.is_deleted = 0
         ORDER BY c.full_name ASC`
      )
      .all(req.params.businessId);
    res.json({ customers });
  }
);

crmFinanceRouter.post(
  '/businesses/:businessId/customers',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier']),
  (req, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(1).max(120),
      phone: z.string().trim().max(32).optional().nullable(),
      email: z.string().trim().max(160).optional().nullable(),
      address: z.string().trim().max(240).optional().nullable(),
      category: z.string().trim().max(50).default('regular'),
      notes: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customer payload' });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO customers (id, business_id, full_name, phone, email, address, category, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.params.businessId, d.fullName, d.phone || null, d.email || null, d.address || null, d.category, d.notes || null);
    res.status(201).json({ customer: db.prepare('SELECT * FROM customers WHERE id = ?').get(id) });
  }
);

crmFinanceRouter.patch(
  '/businesses/:businessId/customers/:customerId',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier']),
  (req, res) => {
    const d = req.body || {};
    const db = getDb();
    db.prepare(
      `UPDATE customers
       SET full_name = COALESCE(?, full_name),
           phone = COALESCE(?, phone),
           email = COALESCE(?, email),
           address = COALESCE(?, address),
           category = COALESCE(?, category),
           notes = COALESCE(?, notes),
           updated_at = datetime('now')
       WHERE id = ? AND business_id = ? AND is_deleted = 0`
    ).run(
      d.fullName ?? null,
      d.phone ?? null,
      d.email ?? null,
      d.address ?? null,
      d.category ?? null,
      d.notes ?? null,
      req.params.customerId,
      req.params.businessId
    );
    res.json({ ok: true });
  }
);

crmFinanceRouter.delete(
  '/businesses/:businessId/customers/:customerId',
  requireAuth,
  requireBusinessRole(['owner', 'manager']),
  (req, res) => {
    const db = getDb();
    const cust = db
      .prepare('SELECT outstanding_debt FROM customers WHERE id = ? AND business_id = ?')
      .get(req.params.customerId, req.params.businessId) as { outstanding_debt: number } | undefined;
    if (!cust) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    if (cust.outstanding_debt > 0) {
      res.status(400).json({ error: 'Cannot delete a customer with an outstanding debt balance' });
      return;
    }
    db.prepare(`UPDATE customers SET is_deleted = 1, updated_at = datetime('now') WHERE id = ?`).run(
      req.params.customerId
    );
    res.json({ ok: true });
  }
);

crmFinanceRouter.get(
  '/businesses/:businessId/customers/:customerId/ledger',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'accountant']),
  (req, res) => {
    const db = getDb();
    const sales = db
      .prepare(
        `SELECT * FROM sales WHERE business_id = ? AND customer_id = ? AND status != 'voided' ORDER BY created_at DESC`
      )
      .all(req.params.businessId, req.params.customerId);
    const repayments = db
      .prepare(
        `SELECT cp.*, pr.full_name AS recorded_by_name
         FROM customer_payments cp
         LEFT JOIN profiles pr ON pr.user_id = cp.recorded_by_user_id
         WHERE cp.business_id = ? AND cp.customer_id = ?
         ORDER BY cp.created_at DESC`
      )
      .all(req.params.businessId, req.params.customerId);
    res.json({ sales, repayments });
  }
);

crmFinanceRouter.post(
  '/businesses/:businessId/customers/:customerId/repayments',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'accountant']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      amount: z.number().positive(),
      paymentMethod: z.enum(['cash', 'mpesa', 'bank_transfer', 'card', 'mobile_money']),
      referenceCode: z.string().trim().max(120).optional().nullable(),
      verificationMode: z.enum(['cash_tendered', 'provider_callback', 'manual_verified']).optional(),
      saleId: z.string().optional().nullable(),
      notes: z.string().trim().max(300).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid repayment payload' });
      return;
    }
    const { amount, paymentMethod, referenceCode, verificationMode, saleId, notes } = parsed.data;
    if (paymentMethod !== 'cash' && (!referenceCode || !verificationMode || verificationMode === 'cash_tendered')) {
      res.status(400).json({ error: 'Electronic repayments require confirmation mode and reference code' });
      return;
    }

    const db = getDb();
    const paymentId = crypto.randomUUID();
    const receiptNo = `REP-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    withTransaction(db, () => {
      const customer = db
        .prepare('SELECT id, full_name, outstanding_debt FROM customers WHERE id = ? AND business_id = ? AND is_deleted = 0')
        .get(req.params.customerId, req.params.businessId) as
        | { id: string; full_name: string; outstanding_debt: number }
        | undefined;
      if (!customer) throw Object.assign(new Error('Customer not found'), { status: 404 });
      if (amount > customer.outstanding_debt + 0.001) {
        throw Object.assign(
          new Error(`Repayment (${amount}) exceeds customer's outstanding debt (${customer.outstanding_debt})`),
          { status: 400 }
        );
      }

      db.prepare(
        `INSERT INTO customer_payments
          (id, business_id, customer_id, sale_id, amount, payment_method, reference_code, verification_mode, receipt_number, notes, recorded_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        paymentId,
        req.params.businessId,
        customer.id,
        saleId || null,
        amount,
        paymentMethod,
        referenceCode || null,
        verificationMode || 'cash_tendered',
        receiptNo,
        notes || null,
        req.user!.id
      );

      // Apply repayment to specific sale or oldest unpaid/partial sales FIFO
      let remaining = amount;
      const openSales = saleId
        ? (db
            .prepare(`SELECT id, amount_paid, balance_due, total_amount FROM sales WHERE id = ? AND customer_id = ? AND balance_due > 0`)
            .all(saleId, customer.id) as Array<{ id: string; amount_paid: number; balance_due: number; total_amount: number }>)
        : (db
            .prepare(
              `SELECT id, amount_paid, balance_due, total_amount FROM sales
               WHERE business_id = ? AND customer_id = ? AND status != 'voided' AND balance_due > 0
               ORDER BY created_at ASC`
            )
            .all(req.params.businessId, customer.id) as Array<{
              id: string;
              amount_paid: number;
              balance_due: number;
              total_amount: number;
            }>);

      for (const s of openSales) {
        if (remaining <= 0) break;
        const applied = Math.min(remaining, s.balance_due);
        const newPaid = roundMoney(s.amount_paid + applied, 4);
        const newBalance = roundMoney(Math.max(0, s.balance_due - applied), 4);
        const newPayStatus = newBalance <= 0.001 ? 'paid' : 'partial';
        db.prepare(`UPDATE sales SET amount_paid = ?, balance_due = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?`).run(
          newPaid,
          newBalance,
          newPayStatus,
          s.id
        );
        remaining = roundMoney(remaining - applied, 4);
      }

      db.prepare(
        `UPDATE customers SET outstanding_debt = MAX(0, ROUND(outstanding_debt - ?, 4)), updated_at = datetime('now') WHERE id = ?`
      ).run(amount, customer.id);

      db.prepare(
        `INSERT INTO payments (id, business_id, sale_id, customer_id, method, amount, currency, original_currency, original_amount, exchange_rate, reference_code, verification_mode, status, recorded_by_user_id, notes)
         VALUES (?, ?, ?, ?, ?, ?, (SELECT currency FROM businesses WHERE id = ?), (SELECT currency FROM businesses WHERE id = ?), ?, 1, ?, ?, 'confirmed', ?, ?)`
      ).run(
        crypto.randomUUID(),
        req.params.businessId,
        saleId || null,
        customer.id,
        paymentMethod,
        amount,
        req.params.businessId,
        req.params.businessId,
        amount,
        referenceCode || null,
        verificationMode || 'cash_tendered',
        req.user!.id,
        `Debt repayment ${receiptNo}`
      );
    });

    res.status(201).json({
      repayment: db.prepare('SELECT * FROM customer_payments WHERE id = ?').get(paymentId),
    });
  }
);

// ================= SUPPLIERS & PURCHASES =================

crmFinanceRouter.get(
  '/businesses/:businessId/suppliers',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const suppliers = db
      .prepare('SELECT * FROM suppliers WHERE business_id = ? AND is_deleted = 0 ORDER BY name ASC')
      .all(req.params.businessId);
    res.json({ suppliers });
  }
);

crmFinanceRouter.post(
  '/businesses/:businessId/suppliers',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(1).max(140),
      contactPerson: z.string().trim().max(120).optional().nullable(),
      phone: z.string().trim().max(32).optional().nullable(),
      email: z.string().trim().max(160).optional().nullable(),
      address: z.string().trim().max(240).optional().nullable(),
      notes: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid supplier payload' });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO suppliers (id, business_id, name, contact_person, phone, email, address, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.params.businessId, d.name, d.contactPerson || null, d.phone || null, d.email || null, d.address || null, d.notes || null);
    res.status(201).json({ supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) });
  }
);

crmFinanceRouter.get(
  '/businesses/:businessId/purchases',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const purchases = db
      .prepare(
        `SELECT p.*, s.name AS supplier_name, b.name AS branch_name
         FROM purchases p
         JOIN suppliers s ON s.id = p.supplier_id
         JOIN branches b ON b.id = p.branch_id
         WHERE p.business_id = ?
         ORDER BY p.created_at DESC
         LIMIT 200`
      )
      .all(req.params.businessId) as Array<Record<string, unknown>>;

    const itemStmt = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?');
    res.json({ purchases: purchases.map((p) => ({ ...p, items: itemStmt.all(p.id as string) })) });
  }
);

crmFinanceRouter.post(
  '/businesses/:businessId/purchases',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      supplierId: z.string().min(1),
      branchId: z.string().optional(),
      invoiceNumber: z.string().trim().max(80).optional().nullable(),
      markReceived: z.boolean().default(true),
      amountPaid: z.number().min(0).default(0),
      dueDate: z.string().optional().nullable(),
      notes: z.string().trim().max(500).optional().nullable(),
      items: z
        .array(
          z.object({
            productId: z.string().min(1),
            quantity: z.number().positive(),
            unitCost: z.number().min(0),
          })
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid purchase payload' });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const purchaseId = crypto.randomUUID();

    withTransaction(db, () => {
      const mainBr = db
        .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_main DESC LIMIT 1')
        .get(req.params.businessId) as { id: string } | undefined;
      const branchId = d.branchId || mainBr?.id;
      if (!branchId) throw Object.assign(new Error('Branch required'), { status: 400 });

      let totalAmount = 0;
      const lines: Array<{ productId: string; name: string; qty: number; unitCost: number; lineTotal: number }> = [];
      for (const item of d.items) {
        const prod = db
          .prepare('SELECT id, name FROM products WHERE id = ? AND business_id = ? AND is_deleted = 0')
          .get(item.productId, req.params.businessId) as { id: string; name: string } | undefined;
        if (!prod) throw Object.assign(new Error(`Product ${item.productId} not found`), { status: 404 });
        const lineTotal = roundMoney(item.quantity * item.unitCost, 2);
        totalAmount += lineTotal;
        lines.push({ productId: prod.id, name: prod.name, qty: item.quantity, unitCost: item.unitCost, lineTotal });
      }

      const paid = Math.min(totalAmount, d.amountPaid);
      const balanceDue = roundMoney(Math.max(0, totalAmount - paid), 2);
      const status = d.markReceived ? 'received' : 'ordered';

      db.prepare(
        `INSERT INTO purchases (id, business_id, branch_id, supplier_id, invoice_number, status, total_amount, amount_paid, balance_due, due_date, notes, created_by_user_id, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        purchaseId,
        req.params.businessId,
        branchId,
        d.supplierId,
        d.invoiceNumber || `PO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        status,
        totalAmount,
        paid,
        balanceDue,
        d.dueDate || null,
        d.notes || null,
        req.user!.id,
        d.markReceived ? new Date().toISOString() : null
      );

      for (const line of lines) {
        db.prepare(
          `INSERT INTO purchase_items (id, purchase_id, business_id, product_id, product_name, quantity, unit_cost, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), purchaseId, req.params.businessId, line.productId, line.name, line.qty, line.unitCost, line.lineTotal);

        if (d.markReceived) {
          const brRow = db
            .prepare('SELECT stock FROM branch_inventory WHERE branch_id = ? AND product_id = ?')
            .get(branchId, line.productId) as { stock: number } | undefined;
          const before = brRow?.stock ?? 0;
          const after = before + line.qty;
          db.prepare(
            `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock, updated_at)
             VALUES (?, ?, ?, ?, datetime('now'))`
          ).run(branchId, line.productId, req.params.businessId, after);
          db.prepare(
            `UPDATE products SET current_stock = current_stock + ?, purchase_price = ?, updated_at = datetime('now') WHERE id = ?`
          ).run(line.qty, line.unitCost, line.productId);
          db.prepare(
            `INSERT INTO inventory_movements (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reference_id, reason, performed_by_user_id)
             VALUES (?, ?, ?, ?, 'purchase', ?, ?, ?, ?, 'Stock purchase received', ?)`
          ).run(
            crypto.randomUUID(),
            req.params.businessId,
            branchId,
            line.productId,
            line.qty,
            before,
            after,
            purchaseId,
            req.user!.id
          );
        }
      }

      if (balanceDue > 0) {
        db.prepare(`UPDATE suppliers SET outstanding_balance = ROUND(outstanding_balance + ?, 4) WHERE id = ?`).run(
          balanceDue,
          d.supplierId
        );
      }

      if (paid > 0) {
        db.prepare(
          `INSERT INTO supplier_payments (id, business_id, supplier_id, purchase_id, amount, payment_method, notes, recorded_by_user_id)
           VALUES (?, ?, ?, ?, ?, 'cash', 'Initial purchase payment', ?)`
        ).run(crypto.randomUUID(), req.params.businessId, d.supplierId, purchaseId, paid, req.user!.id);
      }

      if (d.markReceived) {
        db.prepare(
          `INSERT INTO notifications (id, business_id, type, title, message, severity)
           VALUES (?, ?, 'completed_purchase', 'Purchase stock received', ?, 'info')`
        ).run(
          crypto.randomUUID(),
          req.params.businessId,
          `Received ${lines.length} product line(s) totaling ${totalAmount.toFixed(2)}.`
        );
      }
    });

    res.status(201).json({ purchase: db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) });
  }
);

crmFinanceRouter.post(
  '/businesses/:businessId/suppliers/:supplierId/payments',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'accountant']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      amount: z.number().positive(),
      paymentMethod: z.string().trim().min(2).max(40),
      referenceCode: z.string().trim().max(120).optional().nullable(),
      purchaseId: z.string().optional().nullable(),
      notes: z.string().trim().max(300).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid supplier payment' });
      return;
    }
    const { amount, paymentMethod, referenceCode, purchaseId, notes } = parsed.data;
    const db = getDb();

    withTransaction(db, () => {
      const sup = db
        .prepare('SELECT id, outstanding_balance FROM suppliers WHERE id = ? AND business_id = ?')
        .get(req.params.supplierId, req.params.businessId) as { id: string; outstanding_balance: number } | undefined;
      if (!sup) throw Object.assign(new Error('Supplier not found'), { status: 404 });
      if (amount > sup.outstanding_balance + 0.001) {
        throw Object.assign(new Error('Payment exceeds unpaid supplier balance'), { status: 400 });
      }
      db.prepare(
        `INSERT INTO supplier_payments (id, business_id, supplier_id, purchase_id, amount, payment_method, reference_code, notes, recorded_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        req.params.businessId,
        sup.id,
        purchaseId || null,
        amount,
        paymentMethod,
        referenceCode || null,
        notes || null,
        req.user!.id
      );
      db.prepare(`UPDATE suppliers SET outstanding_balance = MAX(0, ROUND(outstanding_balance - ?, 4)) WHERE id = ?`).run(
        amount,
        sup.id
      );
      if (purchaseId) {
        db.prepare(
          `UPDATE purchases SET amount_paid = amount_paid + ?, balance_due = MAX(0, balance_due - ?) WHERE id = ?`
        ).run(amount, amount, purchaseId);
      }
    });
    res.json({ ok: true });
  }
);

// ================= EXPENSES & SECURE RECEIPT UPLOAD =================

crmFinanceRouter.get(
  '/businesses/:businessId/expenses',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const expenses = db
      .prepare(
        `SELECT e.*, b.name AS branch_name, pr.full_name AS recorded_by_name
         FROM expenses e
         LEFT JOIN branches b ON b.id = e.branch_id
         LEFT JOIN profiles pr ON pr.user_id = e.recorded_by_user_id
         WHERE e.business_id = ? AND e.is_deleted = 0
         ORDER BY e.expense_date DESC, e.created_at DESC`
      )
      .all(req.params.businessId);
    const categories = db
      .prepare('SELECT * FROM expense_categories WHERE business_id = ? ORDER BY name ASC')
      .all(req.params.businessId);
    res.json({ expenses, categories });
  }
);

crmFinanceRouter.post(
  '/businesses/:businessId/expenses',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'accountant']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(160),
      categoryName: z.string().trim().min(1).max(80),
      amount: z.number().positive(),
      expenseDate: z.string().trim().min(8).max(30),
      paymentMethod: z.string().trim().min(2).max(40).default('cash'),
      branchId: z.string().optional(),
      description: z.string().trim().max(500).optional().nullable(),
      receiptAttachmentUrl: z.string().trim().max(400).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid expense payload' });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const mainBr = db
      .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_main DESC LIMIT 1')
      .get(req.params.businessId) as { id: string } | undefined;
    const branchId = d.branchId || mainBr?.id;
    if (!branchId) {
      res.status(400).json({ error: 'Branch required' });
      return;
    }

    const id = crypto.randomUUID();
    withTransaction(db, () => {
      db.prepare(`INSERT OR IGNORE INTO expense_categories (id, business_id, name) VALUES (?, ?, ?)`).run(
        crypto.randomUUID(),
        req.params.businessId,
        d.categoryName
      );
      db.prepare(
        `INSERT INTO expenses (id, business_id, branch_id, category_name, title, amount, expense_date, payment_method, description, receipt_attachment_url, recorded_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        req.params.businessId,
        branchId,
        d.categoryName,
        d.title,
        d.amount,
        d.expenseDate,
        d.paymentMethod,
        d.description || null,
        d.receiptAttachmentUrl || null,
        req.user!.id
      );
      db.prepare(
        `INSERT INTO notifications (id, business_id, type, title, message, severity)
         VALUES (?, ?, 'expense_recorded', ?, ?, 'info')`
      ).run(
        crypto.randomUUID(),
        req.params.businessId,
        `Expense recorded: ${d.title}`,
        `${d.categoryName} · ${d.amount.toFixed(2)}`
      );
    });
    res.status(201).json({ expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) });
  }
);

// Confined upload endpoint accepting base64 image/pdf up to 4MB with strict path traversal & MIME checks
crmFinanceRouter.post(
  '/businesses/:businessId/uploads',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager', 'accountant']),
  (req, res) => {
    const schema = z.object({
      dataUrl: z.string().min(20).max(6_000_000),
      filename: z.string().trim().min(1).max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload payload or file too large (max 4MB)' });
      return;
    }
    const match = /^data:(image\/png|image\/jpeg|image\/webp|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(
      parsed.data.dataUrl
    );
    if (!match) {
      res.status(400).json({ error: 'Only PNG, JPEG, WEBP, and PDF files are permitted' });
      return;
    }
    const mime = match[1];
    const ext = mime === 'application/pdf' ? 'pdf' : mime.split('/')[1];
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'File exceeds 4MB limit' });
      return;
    }

    const baseDir = path.resolve(process.cwd(), 'public', 'uploads');
    const bizSafeId = req.params.businessId.replace(/[^a-zA-Z0-9_-]/g, '');
    const targetDir = path.resolve(baseDir, bizSafeId);
    if (!targetDir.startsWith(baseDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload directory' });
      return;
    }
    fs.mkdirSync(targetDir, { recursive: true });
    const fileName = `${crypto.randomUUID()}.${ext}`;
    const fullPath = path.resolve(targetDir, fileName);
    if (!fullPath.startsWith(targetDir + path.sep)) {
      res.status(400).json({ error: 'Invalid file path' });
      return;
    }
    fs.writeFileSync(fullPath, buf);
    res.status(201).json({ url: `/uploads/${bizSafeId}/${fileName}` });
  }
);

// ================= DASHBOARD & FINANCIAL REPORTS =================

crmFinanceRouter.get(
  '/businesses/:businessId/analytics/overview',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const businessId = req.params.businessId;
    const branchId = typeof req.query.branchId === 'string' && req.query.branchId ? req.query.branchId : null;
    const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : null;
    const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : null;

    const branchFilter = branchId ? 'AND branch_id = ?' : '';
    const dateFilter = startDate && endDate ? `AND date(created_at) BETWEEN date(?) AND date(?)` : '';
    const params: Array<string | number | null> = [businessId];
    if (branchId) params.push(branchId);
    if (startDate && endDate) params.push(startDate, endDate);

    const todayRow = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) AS total, COUNT(*) AS count
         FROM sales WHERE business_id = ? AND status != 'voided' AND date(created_at) = date('now') ${branchFilter}`
      )
      .get(...(branchId ? [businessId, branchId] : [businessId])) as { total: number; count: number };

    const weekRow = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) AS total
         FROM sales WHERE business_id = ? AND status != 'voided' AND date(created_at) >= date('now', '-7 days') ${branchFilter}`
      )
      .get(...(branchId ? [businessId, branchId] : [businessId])) as { total: number };

    const monthRow = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) AS total
         FROM sales WHERE business_id = ? AND status != 'voided' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now') ${branchFilter}`
      )
      .get(...(branchId ? [businessId, branchId] : [businessId])) as { total: number };

    const totalsRow = db
      .prepare(
        `SELECT COALESCE(SUM(net_revenue), 0) AS net_revenue,
                COALESCE(SUM(total_cogs), 0) AS total_cogs,
                COALESCE(SUM(amount_paid), 0) AS cash_collected,
                COALESCE(SUM(balance_due), 0) AS credit_outstanding,
                COALESCE(SUM(tax_amount), 0) AS tax_collected,
                COALESCE(SUM(total_amount), 0) AS gross_sales,
                COUNT(*) AS tx_count
         FROM sales
         WHERE business_id = ? AND status != 'voided' ${branchFilter} ${dateFilter}`
      )
      .get(...params) as {
        net_revenue: number;
        total_cogs: number;
        cash_collected: number;
        credit_outstanding: number;
        tax_collected: number;
        gross_sales: number;
        tx_count: number;
      };

    const expDateFilter = startDate && endDate ? `AND date(expense_date) BETWEEN date(?) AND date(?)` : '';
    const expRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total_expenses
         FROM expenses WHERE business_id = ? AND is_deleted = 0 ${branchFilter} ${expDateFilter}`
      )
      .get(...params) as { total_expenses: number };

    const invRow = db
      .prepare(
        `SELECT COUNT(*) AS total_products,
                COALESCE(SUM(current_stock * purchase_price), 0) AS inventory_value,
                SUM(CASE WHEN current_stock <= min_stock_level THEN 1 ELSE 0 END) AS low_stock_count
         FROM products WHERE business_id = ? AND is_deleted = 0`
      )
      .get(businessId) as { total_products: number; inventory_value: number; low_stock_count: number };

    const debtRow = db
      .prepare(
        `SELECT COUNT(*) AS total_customers, COALESCE(SUM(outstanding_debt), 0) AS customer_debt
         FROM customers WHERE business_id = ? AND is_deleted = 0`
      )
      .get(businessId) as { total_customers: number; customer_debt: number };

    const supDebtRow = db
      .prepare(`SELECT COALESCE(SUM(outstanding_balance), 0) AS supplier_debt FROM suppliers WHERE business_id = ? AND is_deleted = 0`)
      .get(businessId) as { supplier_debt: number };

    const dailyTrend = db
      .prepare(
        `SELECT date(created_at) AS day,
                COALESCE(SUM(net_revenue), 0) AS revenue,
                COALESCE(SUM(net_revenue - total_cogs), 0) AS gross_profit,
                COUNT(*) AS transactions
         FROM sales
         WHERE business_id = ? AND status != 'voided' ${branchFilter}
         GROUP BY date(created_at)
         ORDER BY day DESC
         LIMIT 14`
      )
      .all(...(branchId ? [businessId, branchId] : [businessId]))
      .reverse();

    const dailyExpenses = db
      .prepare(
        `SELECT expense_date AS day, COALESCE(SUM(amount), 0) AS expenses
         FROM expenses
         WHERE business_id = ? AND is_deleted = 0 ${branchFilter}
         GROUP BY expense_date
         ORDER BY day DESC
         LIMIT 14`
      )
      .all(...(branchId ? [businessId, branchId] : [businessId]));

    const topProducts = db
      .prepare(
        `SELECT si.product_id, si.product_name,
                SUM(si.quantity) AS units_sold,
                COALESCE(SUM(si.line_total), 0) AS revenue
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE si.business_id = ? AND s.status != 'voided'
         GROUP BY si.product_id, si.product_name
         ORDER BY revenue DESC
         LIMIT 6`
      )
      .all(businessId);

    const paymentBreakdown = db
      .prepare(
        `SELECT method, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
         FROM payments
         WHERE business_id = ? AND status = 'confirmed'
         GROUP BY method`
      )
      .all(businessId);

    const categoryBreakdown = db
      .prepare(
        `SELECT COALESCE(pc.name, 'Uncategorized') AS category,
                COALESCE(SUM(si.line_total), 0) AS revenue
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         JOIN products p ON p.id = si.product_id
         LEFT JOIN product_categories pc ON pc.id = p.category_id
         WHERE si.business_id = ? AND s.status != 'voided'
         GROUP BY category
         ORDER BY revenue DESC
         LIMIT 6`
      )
      .all(businessId);

    const salesByEmployee = db
      .prepare(
        `SELECT pr.full_name AS employee_name, s.cashier_user_id,
                COUNT(*) AS sales_count,
                COALESCE(SUM(s.total_amount), 0) AS total_sales
         FROM sales s
         LEFT JOIN profiles pr ON pr.user_id = s.cashier_user_id
         WHERE s.business_id = ? AND s.status != 'voided'
         GROUP BY s.cashier_user_id
         ORDER BY total_sales DESC`
      )
      .all(businessId);

    const branchComparison = db
      .prepare(
        `SELECT b.id, b.name,
                COALESCE((SELECT SUM(s.total_amount) FROM sales s WHERE s.branch_id = b.id AND s.status != 'voided'), 0) AS total_sales,
                COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.branch_id = b.id AND e.is_deleted = 0), 0) AS total_expenses
         FROM branches b
         WHERE b.business_id = ?`
      )
      .all(businessId);

    const recentTransactions = db
      .prepare(
        `SELECT s.id, s.receipt_number, s.total_amount, s.payment_method, s.payment_status, s.status, s.created_at,
                c.full_name AS customer_name
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         WHERE s.business_id = ? ${branchFilter}
         ORDER BY s.created_at DESC
         LIMIT 8`
      )
      .all(...(branchId ? [businessId, branchId] : [businessId]));

    const grossProfit = roundMoney(totalsRow.net_revenue - totalsRow.total_cogs, 2);
    const netProfit = roundMoney(grossProfit - expRow.total_expenses, 2);

    res.json({
      metrics: {
        salesToday: todayRow.total,
        salesTodayCount: todayRow.count,
        salesWeek: weekRow.total,
        salesMonth: monthRow.total,
        grossSales: totalsRow.gross_sales,
        netRevenue: totalsRow.net_revenue,
        cogs: totalsRow.total_cogs,
        grossProfit,
        operatingExpenses: expRow.total_expenses,
        netProfit,
        taxCollected: totalsRow.tax_collected,
        cashCollected: totalsRow.cash_collected,
        creditSalesOutstanding: totalsRow.credit_outstanding,
        totalProducts: invRow.total_products,
        inventoryValue: invRow.inventory_value,
        lowStockCount: invRow.low_stock_count || 0,
        totalCustomers: debtRow.total_customers,
        customerDebt: debtRow.customer_debt,
        supplierDebt: supDebtRow.supplier_debt,
        transactionCount: totalsRow.tx_count,
      },
      charts: {
        dailyTrend,
        dailyExpenses,
        topProducts,
        paymentBreakdown,
        categoryBreakdown,
      },
      salesByEmployee,
      branchComparison,
      recentTransactions,
    });
  }
);
