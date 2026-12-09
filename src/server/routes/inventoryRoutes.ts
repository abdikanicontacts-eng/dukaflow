import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import { AuthenticatedRequest, requireAuth, requireBusinessRole } from '../auth.ts';

export const inventoryRouter = Router();

const productSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  sku: z.string().trim().max(80).optional().nullable(),
  barcode: z.string().trim().max(80).optional().nullable(),
  categoryId: z.string().trim().optional().nullable(),
  categoryName: z.string().trim().max(80).optional().nullable(),
  supplierId: z.string().trim().optional().nullable(),
  brand: z.string().trim().max(80).optional().nullable(),
  unit: z.string().trim().min(1).max(30).default('pcs'),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  purchasePrice: z.number().min(0),
  sellingPrice: z.number().min(0),
  wholesalePrice: z.number().min(0).default(0),
  currentStock: z.number().min(0).default(0),
  minStockLevel: z.number().min(0).default(5),
  maxStockLevel: z.number().min(0).default(1000),
  expiryDate: z.string().trim().optional().nullable(),
  branchId: z.string().trim().optional(),
});

function resolveOrCreateCategory(db: ReturnType<typeof getDb>, businessId: string, categoryId?: string | null, categoryName?: string | null): string | null {
  if (categoryId) return categoryId;
  if (!categoryName || !categoryName.trim()) return null;
  const clean = categoryName.trim();
  const existing = db
    .prepare('SELECT id FROM product_categories WHERE business_id = ? AND lower(name) = lower(?)')
    .get(businessId, clean) as { id: string } | undefined;
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO product_categories (id, business_id, name) VALUES (?, ?, ?)').run(id, businessId, clean);
  return id;
}

inventoryRouter.get(
  '/businesses/:businessId/categories',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const categories = db
      .prepare('SELECT * FROM product_categories WHERE business_id = ? ORDER BY name ASC')
      .all(req.params.businessId);
    res.json({ categories });
  }
);

inventoryRouter.post(
  '/businesses/:businessId/categories',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Category name is required' });
      return;
    }
    const db = getDb();
    const id = resolveOrCreateCategory(db, req.params.businessId, null, name);
    res.status(201).json({ category: db.prepare('SELECT * FROM product_categories WHERE id = ?').get(id) });
  }
);

inventoryRouter.get(
  '/businesses/:businessId/products',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : null;
    const products = db
      .prepare(
        `SELECT p.*,
                pc.name AS category_name,
                s.name AS supplier_name,
                COALESCE(bi.stock, p.current_stock) AS branch_stock
         FROM products p
         LEFT JOIN product_categories pc ON pc.id = p.category_id
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         LEFT JOIN branch_inventory bi ON bi.product_id = p.id AND bi.branch_id = ?
         WHERE p.business_id = ? AND p.is_deleted = 0
         ORDER BY p.name ASC`
      )
      .all(branchId || '', req.params.businessId);
    res.json({ products });
  }
);

inventoryRouter.post(
  '/businesses/:businessId/products',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req: AuthenticatedRequest, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product payload' });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const productId = crypto.randomUUID();

    withTransaction(db, () => {
      const catId = resolveOrCreateCategory(db, req.params.businessId, d.categoryId, d.categoryName);
      const sku = d.sku?.trim() || `DF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const barcode = d.barcode?.trim() || `${Math.floor(100000000000 + Math.random() * 899999999999)}`;

      db.prepare(
        `INSERT INTO products
          (id, business_id, category_id, supplier_id, name, description, sku, barcode, brand, unit, image_url,
           purchase_price, selling_price, wholesale_price, current_stock, min_stock_level, max_stock_level, expiry_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        productId,
        req.params.businessId,
        catId,
        d.supplierId || null,
        d.name,
        d.description || null,
        sku,
        barcode,
        d.brand || null,
        d.unit,
        d.imageUrl || null,
        d.purchasePrice,
        d.sellingPrice,
        d.wholesalePrice,
        d.currentStock,
        d.minStockLevel,
        d.maxStockLevel,
        d.expiryDate || null
      );

      const mainBranch = db
        .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_main DESC, created_at ASC LIMIT 1')
        .get(req.params.businessId) as { id: string } | undefined;
      const targetBranchId = d.branchId || mainBranch?.id;

      if (targetBranchId) {
        const allBranches = db
          .prepare('SELECT id FROM branches WHERE business_id = ?')
          .all(req.params.businessId) as Array<{ id: string }>;
        for (const br of allBranches) {
          db.prepare(
            `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock) VALUES (?, ?, ?, ?)`
          ).run(br.id, productId, req.params.businessId, br.id === targetBranchId ? d.currentStock : 0);
        }

        if (d.currentStock > 0) {
          db.prepare(
            `INSERT INTO inventory_movements
              (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reason, performed_by_user_id)
             VALUES (?, ?, ?, ?, 'initial', ?, 0, ?, 'Initial product opening stock', ?)`
          ).run(crypto.randomUUID(), req.params.businessId, targetBranchId, productId, d.currentStock, d.currentStock, req.user!.id);
        }
      }

      if (d.currentStock <= d.minStockLevel) {
        db.prepare(
          `INSERT INTO notifications (id, business_id, type, title, message, severity)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          req.params.businessId,
          d.currentStock <= 0 ? 'out_of_stock' : 'low_stock',
          d.currentStock <= 0 ? `Out of stock: ${d.name}` : `Low stock: ${d.name}`,
          `${d.name} has ${d.currentStock} ${d.unit} remaining (minimum ${d.minStockLevel}).`,
          d.currentStock <= 0 ? 'error' : 'warning'
        );
      }
    });

    const created = db
      .prepare(
        `SELECT p.*, pc.name AS category_name FROM products p LEFT JOIN product_categories pc ON pc.id = p.category_id WHERE p.id = ?`
      )
      .get(productId);
    res.status(201).json({ product: created });
  }
);

inventoryRouter.patch(
  '/businesses/:businessId/products/:productId',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req, res) => {
    const parsed = productSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product update' });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM products WHERE id = ? AND business_id = ? AND is_deleted = 0')
      .get(req.params.productId, req.params.businessId);
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const catId = d.categoryId || d.categoryName
      ? resolveOrCreateCategory(db, req.params.businessId, d.categoryId, d.categoryName)
      : null;

    db.prepare(
      `UPDATE products
       SET name = COALESCE(?, name),
           description = COALESCE(?, description),
           sku = COALESCE(?, sku),
           barcode = COALESCE(?, barcode),
           category_id = COALESCE(?, category_id),
           supplier_id = COALESCE(?, supplier_id),
           brand = COALESCE(?, brand),
           unit = COALESCE(?, unit),
           image_url = COALESCE(?, image_url),
           purchase_price = COALESCE(?, purchase_price),
           selling_price = COALESCE(?, selling_price),
           wholesale_price = COALESCE(?, wholesale_price),
           min_stock_level = COALESCE(?, min_stock_level),
           max_stock_level = COALESCE(?, max_stock_level),
           expiry_date = COALESCE(?, expiry_date),
           updated_at = datetime('now')
       WHERE id = ? AND business_id = ?`
    ).run(
      d.name ?? null,
      d.description ?? null,
      d.sku ?? null,
      d.barcode ?? null,
      catId,
      d.supplierId ?? null,
      d.brand ?? null,
      d.unit ?? null,
      d.imageUrl ?? null,
      d.purchasePrice ?? null,
      d.sellingPrice ?? null,
      d.wholesalePrice ?? null,
      d.minStockLevel ?? null,
      d.maxStockLevel ?? null,
      d.expiryDate ?? null,
      req.params.productId,
      req.params.businessId
    );
    res.json({ ok: true });
  }
);

inventoryRouter.delete(
  '/businesses/:businessId/products/:productId',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const result = db
      .prepare(`UPDATE products SET is_deleted = 1, updated_at = datetime('now') WHERE id = ? AND business_id = ?`)
      .run(req.params.productId, req.params.businessId);
    if (!result.changes) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    db.prepare(
      `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id)
       VALUES (?, ?, ?, 'product.soft_deleted', 'product', ?)`
    ).run(crypto.randomUUID(), req.params.businessId, req.user!.id, req.params.productId);
    res.json({ ok: true });
  }
);

// Mandatory audited stock adjustment (never change stock without movement ledger + reason)
inventoryRouter.post(
  '/businesses/:businessId/inventory/adjust',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      productId: z.string().min(1),
      branchId: z.string().min(1),
      movementType: z.enum(['adjustment', 'damaged', 'expired', 'return']),
      quantityChange: z.number().refine((v) => v !== 0, 'Quantity change cannot be zero'),
      reason: z.string().trim().min(2).max(240),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid stock adjustment' });
      return;
    }
    const { productId, branchId, movementType, quantityChange, reason } = parsed.data;
    const signedDelta =
      movementType === 'damaged' || movementType === 'expired'
        ? -Math.abs(quantityChange)
        : quantityChange;

    const db = getDb();
    withTransaction(db, () => {
      const product = db
        .prepare('SELECT id, name, current_stock, min_stock_level, unit FROM products WHERE id = ? AND business_id = ? AND is_deleted = 0')
        .get(productId, req.params.businessId) as
        | { id: string; name: string; current_stock: number; min_stock_level: number; unit: string }
        | undefined;
      if (!product) {
        throw Object.assign(new Error('Product not found'), { status: 404 });
      }

      const branchRow = db
        .prepare('SELECT stock FROM branch_inventory WHERE branch_id = ? AND product_id = ?')
        .get(branchId, productId) as { stock: number } | undefined;
      const beforeBranchStock = branchRow ? branchRow.stock : product.current_stock;
      const afterBranchStock = beforeBranchStock + signedDelta;
      const afterTotalStock = Math.max(0, product.current_stock + signedDelta);

      if (afterBranchStock < 0) {
        throw Object.assign(new Error('Adjustment would result in negative branch stock'), { status: 400 });
      }

      db.prepare(
        `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))`
      ).run(branchId, productId, req.params.businessId, afterBranchStock);

      db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
        afterTotalStock,
        productId
      );

      db.prepare(
        `INSERT INTO inventory_movements
          (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reason, performed_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        req.params.businessId,
        branchId,
        productId,
        movementType,
        signedDelta,
        beforeBranchStock,
        afterBranchStock,
        reason,
        req.user!.id
      );

      if (afterTotalStock <= product.min_stock_level) {
        db.prepare(
          `INSERT INTO notifications (id, business_id, type, title, message, severity)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          req.params.businessId,
          afterTotalStock <= 0 ? 'out_of_stock' : 'low_stock',
          afterTotalStock <= 0 ? `Out of stock: ${product.name}` : `Low stock: ${product.name}`,
          `${product.name} is now at ${afterTotalStock} ${product.unit}.`,
          afterTotalStock <= 0 ? 'error' : 'warning'
        );
      }
    });

    res.json({ ok: true });
  }
);

// Inter-branch stock transfer
inventoryRouter.post(
  '/businesses/:businessId/inventory/transfer',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      productId: z.string().min(1),
      fromBranchId: z.string().min(1),
      toBranchId: z.string().min(1),
      quantity: z.number().positive(),
      notes: z.string().trim().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid transfer request' });
      return;
    }
    const { productId, fromBranchId, toBranchId, quantity, notes } = parsed.data;
    if (fromBranchId === toBranchId) {
      res.status(400).json({ error: 'Source and destination branches must be different' });
      return;
    }
    const db = getDb();
    withTransaction(db, () => {
      const fromRow = db
        .prepare('SELECT stock FROM branch_inventory WHERE branch_id = ? AND product_id = ?')
        .get(fromBranchId, productId) as { stock: number } | undefined;
      const fromStock = fromRow?.stock ?? 0;
      if (fromStock < quantity) {
        throw Object.assign(new Error(`Insufficient stock in source branch (available: ${fromStock})`), { status: 400 });
      }
      const toRow = db
        .prepare('SELECT stock FROM branch_inventory WHERE branch_id = ? AND product_id = ?')
        .get(toBranchId, productId) as { stock: number } | undefined;
      const toStock = toRow?.stock ?? 0;

      db.prepare(
        `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))`
      ).run(fromBranchId, productId, req.params.businessId, fromStock - quantity);

      db.prepare(
        `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))`
      ).run(toBranchId, productId, req.params.businessId, toStock + quantity);

      const transferId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO stock_transfers (id, business_id, from_branch_id, to_branch_id, product_id, quantity, notes, performed_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(transferId, req.params.businessId, fromBranchId, toBranchId, productId, quantity, notes || null, req.user!.id);

      db.prepare(
        `INSERT INTO inventory_movements
          (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reference_id, reason, performed_by_user_id)
         VALUES (?, ?, ?, ?, 'transfer_out', ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        req.params.businessId,
        fromBranchId,
        productId,
        -quantity,
        fromStock,
        fromStock - quantity,
        transferId,
        notes || 'Stock transfer out',
        req.user!.id
      );

      db.prepare(
        `INSERT INTO inventory_movements
          (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reference_id, reason, performed_by_user_id)
         VALUES (?, ?, ?, ?, 'transfer_in', ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        req.params.businessId,
        toBranchId,
        productId,
        quantity,
        toStock,
        toStock + quantity,
        transferId,
        notes || 'Stock transfer in',
        req.user!.id
      );
    });
    res.json({ ok: true });
  }
);

inventoryRouter.get(
  '/businesses/:businessId/inventory/movements',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager', 'accountant']),
  (req, res) => {
    const db = getDb();
    const movements = db
      .prepare(
        `SELECT im.*, p.name AS product_name, p.sku, b.name AS branch_name, pr.full_name AS performed_by_name
         FROM inventory_movements im
         JOIN products p ON p.id = im.product_id
         JOIN branches b ON b.id = im.branch_id
         LEFT JOIN profiles pr ON pr.user_id = im.performed_by_user_id
         WHERE im.business_id = ?
         ORDER BY im.created_at DESC
         LIMIT 250`
      )
      .all(req.params.businessId);
    res.json({ movements });
  }
);

inventoryRouter.post(
  '/businesses/:businessId/products/import',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'inventory_manager']),
  (req: AuthenticatedRequest, res) => {
    const rows = Array.isArray(req.body?.products) ? req.body.products : [];
    if (!rows.length) {
      res.status(400).json({ error: 'No products provided for import' });
      return;
    }
    const db = getDb();
    let importedCount = 0;

    withTransaction(db, () => {
      const mainBranch = db
        .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_main DESC LIMIT 1')
        .get(req.params.businessId) as { id: string } | undefined;

      for (const item of rows.slice(0, 500)) {
        const parsed = productSchema.safeParse({
          name: item.name,
          sku: item.sku,
          barcode: item.barcode,
          categoryName: item.categoryName || item.category,
          unit: item.unit || 'pcs',
          purchasePrice: Number(item.purchasePrice || 0),
          sellingPrice: Number(item.sellingPrice || 0),
          wholesalePrice: Number(item.wholesalePrice || 0),
          currentStock: Number(item.currentStock || 0),
          minStockLevel: Number(item.minStockLevel ?? 5),
        });
        if (!parsed.success) continue;
        const d = parsed.data;
        const pid = crypto.randomUUID();
        const catId = resolveOrCreateCategory(db, req.params.businessId, null, d.categoryName);
        db.prepare(
          `INSERT INTO products (id, business_id, category_id, name, sku, barcode, unit, purchase_price, selling_price, wholesale_price, current_stock, min_stock_level)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          pid,
          req.params.businessId,
          catId,
          d.name,
          d.sku || `DF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          d.barcode || `${Math.floor(100000000000 + Math.random() * 899999999999)}`,
          d.unit,
          d.purchasePrice,
          d.sellingPrice,
          d.wholesalePrice,
          d.currentStock,
          d.minStockLevel
        );
        if (mainBranch) {
          db.prepare(`INSERT INTO branch_inventory (branch_id, product_id, business_id, stock) VALUES (?, ?, ?, ?)`).run(
            mainBranch.id,
            pid,
            req.params.businessId,
            d.currentStock
          );
          if (d.currentStock > 0) {
            db.prepare(
              `INSERT INTO inventory_movements (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reason, performed_by_user_id)
               VALUES (?, ?, ?, ?, 'initial', ?, 0, ?, 'CSV Import', ?)`
            ).run(crypto.randomUUID(), req.params.businessId, mainBranch.id, pid, d.currentStock, d.currentStock, req.user!.id);
          }
        }
        importedCount++;
      }
    });
    res.json({ importedCount });
  }
);
