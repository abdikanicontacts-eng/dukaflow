import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import { AuthenticatedRequest, requireAuth, requireBusinessRole } from '../auth.ts';
import { convertCurrency, roundMoney } from '../../lib/currency.ts';

export const posRouter = Router();

const saleItemInputSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0).optional(),
  discountAmount: z.number().min(0).default(0),
});

const splitLegSchema = z.object({
  method: z.enum(['cash', 'mpesa', 'bank_transfer', 'card', 'mobile_money']),
  amount: z.number().positive(),
  referenceCode: z.string().trim().optional(),
  verificationMode: z.enum(['cash_tendered', 'provider_callback', 'manual_verified']).optional(),
});

export const createSaleSchema = z.object({
  clientMutationId: z.string().trim().min(4).max(120).optional(),
  branchId: z.string().optional(),
  customerId: z.string().optional().nullable(),
  items: z.array(saleItemInputSchema).min(1),
  discountAmount: z.number().min(0).default(0),
  paymentMethod: z.enum(['cash', 'mpesa', 'bank_transfer', 'card', 'mobile_money', 'credit', 'split']),
  amountPaid: z.number().min(0).default(0),
  verificationMode: z
    .enum(['cash_tendered', 'provider_callback', 'manual_verified', 'credit_account'])
    .optional(),
  referenceCode: z.string().trim().max(120).optional(),
  splitPayments: z.array(splitLegSchema).optional(),
  originalCurrency: z.string().trim().min(3).max(6).optional(),
  exchangeRate: z.number().positive().default(1),
  dueDate: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export function createSaleCore(
  db: ReturnType<typeof getDb>,
  businessId: string,
  userId: string,
  rawInput: unknown
) {
  const parsed = createSaleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw Object.assign(new Error(parsed.error.issues[0]?.message || 'Invalid sale payload'), { status: 400 });
  }
  const input = parsed.data;
  const mutationId = input.clientMutationId || crypto.randomUUID();

  // 1. Idempotency check before entering heavy mutation
  const existingSale = db
    .prepare('SELECT * FROM sales WHERE business_id = ? AND client_mutation_id = ?')
    .get(businessId, mutationId) as Record<string, unknown> | undefined;
  if (existingSale) {
    const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(existingSale.id as string);
    return { duplicate: true, sale: { ...existingSale, items } };
  }

  return withTransaction(db, () => {
    const business = db
      .prepare('SELECT * FROM businesses WHERE id = ? AND is_deleted = 0')
      .get(businessId) as
      | {
          id: string;
          currency: string;
          currency_decimals: number;
          tax_rate: number;
          tax_inclusive: number;
        }
      | undefined;
    if (!business) {
      throw Object.assign(new Error('Business not found'), { status: 404 });
    }
    const settings = db
      .prepare('SELECT allow_negative_stock FROM business_settings WHERE business_id = ?')
      .get(businessId) as { allow_negative_stock: number } | undefined;
    const allowNegative = Boolean(settings?.allow_negative_stock);

    // Resolve branch
    let branchId = input.branchId;
    if (!branchId) {
      const mainBr = db
        .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_main DESC, created_at ASC LIMIT 1')
        .get(businessId) as { id: string } | undefined;
      branchId = mainBr?.id;
    }
    if (!branchId) {
      throw Object.assign(new Error('No active branch found for this business'), { status: 400 });
    }

    const decimals = business.currency_decimals ?? 2;
    let subtotal = 0;
    let totalLineDiscounts = 0;
    let totalCogs = 0;

    interface PreparedLine {
      productId: string;
      productName: string;
      sku: string | null;
      unit: string;
      quantity: number;
      unitPrice: number;
      costPrice: number;
      discountAmount: number;
      lineTotal: number;
      minStockLevel: number;
      currentTotalStock: number;
      branchStockBefore: number;
    }
    const preparedLines: PreparedLine[] = [];

    for (const item of input.items) {
      const product = db
        .prepare(
          `SELECT id, name, sku, unit, selling_price, purchase_price, current_stock, min_stock_level
           FROM products WHERE id = ? AND business_id = ? AND is_deleted = 0`
        )
        .get(item.productId, businessId) as
        | {
            id: string;
            name: string;
            sku: string | null;
            unit: string;
            selling_price: number;
            purchase_price: number;
            current_stock: number;
            min_stock_level: number;
          }
        | undefined;
      if (!product) {
        throw Object.assign(new Error(`Product ${item.productId} not found`), { status: 404 });
      }

      const brRow = db
        .prepare('SELECT stock FROM branch_inventory WHERE branch_id = ? AND product_id = ?')
        .get(branchId, product.id) as { stock: number } | undefined;
      const branchStockBefore = brRow ? brRow.stock : product.current_stock;

      if (!allowNegative && branchStockBefore < item.quantity) {
        throw Object.assign(
          new Error(`Insufficient stock for "${product.name}" (available: ${branchStockBefore})`),
          { status: 409 }
        );
      }

      const unitPrice = item.unitPrice !== undefined ? item.unitPrice : product.selling_price;
      const grossLine = roundMoney(unitPrice * item.quantity, decimals);
      const lineDisc = Math.min(grossLine, roundMoney(item.discountAmount || 0, decimals));
      const lineNet = roundMoney(grossLine - lineDisc, decimals);
      const lineCogs = roundMoney(product.purchase_price * item.quantity, decimals);

      subtotal += grossLine;
      totalLineDiscounts += lineDisc;
      totalCogs += lineCogs;

      preparedLines.push({
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        unit: product.unit,
        quantity: item.quantity,
        unitPrice,
        costPrice: product.purchase_price,
        discountAmount: lineDisc,
        lineTotal: lineNet,
        minStockLevel: product.min_stock_level,
        currentTotalStock: product.current_stock,
        branchStockBefore,
      });
    }

    const orderDiscount = roundMoney(input.discountAmount || 0, decimals);
    const totalDiscount = Math.min(subtotal, roundMoney(totalLineDiscounts + orderDiscount, decimals));
    const discountedAmount = roundMoney(Math.max(0, subtotal - totalDiscount), decimals);

    const taxRate = Number(business.tax_rate || 0) / 100;
    let taxAmount = 0;
    let netRevenue = discountedAmount;
    let totalAmount = discountedAmount;

    if (taxRate > 0) {
      if (business.tax_inclusive) {
        netRevenue = roundMoney(discountedAmount / (1 + taxRate), decimals);
        taxAmount = roundMoney(discountedAmount - netRevenue, decimals);
        totalAmount = discountedAmount;
      } else {
        netRevenue = discountedAmount;
        taxAmount = roundMoney(discountedAmount * taxRate, decimals);
        totalAmount = roundMoney(netRevenue + taxAmount, decimals);
      }
    }

    // Validate electronic / credit payment integrity
    const electronicMethods = ['mpesa', 'bank_transfer', 'card', 'mobile_money'];
    let cashPaidBase = 0;
    let changeGiven = 0;
    const paymentRecords: Array<{
      method: string;
      amount: number;
      verificationMode: 'cash_tendered' | 'provider_callback' | 'manual_verified' | 'credit_account';
      referenceCode: string | null;
    }> = [];

    if (input.paymentMethod === 'split') {
      const legs = input.splitPayments || [];
      if (!legs.length) {
        throw Object.assign(new Error('Split payment requires at least one payment leg'), { status: 400 });
      }
      for (const leg of legs) {
        if (electronicMethods.includes(leg.method)) {
          if (!leg.referenceCode || !leg.verificationMode || leg.verificationMode === 'cash_tendered') {
            throw Object.assign(
              new Error(`Electronic payment (${leg.method}) requires confirmation mode and reference code`),
              { status: 400 }
            );
          }
        }
        const legBase = convertCurrency(leg.amount, input.exchangeRate, decimals);
        cashPaidBase += legBase;
        paymentRecords.push({
          method: leg.method,
          amount: legBase,
          verificationMode: electronicMethods.includes(leg.method)
            ? (leg.verificationMode as 'provider_callback' | 'manual_verified')
            : 'cash_tendered',
          referenceCode: leg.referenceCode || null,
        });
      }
      cashPaidBase = roundMoney(cashPaidBase, decimals);
      if (cashPaidBase > totalAmount) {
        changeGiven = roundMoney(cashPaidBase - totalAmount, decimals);
        cashPaidBase = totalAmount;
      }
    } else if (input.paymentMethod === 'credit') {
      if (!input.customerId) {
        throw Object.assign(new Error('Please select a customer for a credit sale'), { status: 400 });
      }
      const depositBase = convertCurrency(input.amountPaid || 0, input.exchangeRate, decimals);
      cashPaidBase = Math.min(totalAmount, depositBase);
      if (cashPaidBase > 0) {
        paymentRecords.push({
          method: 'cash',
          amount: cashPaidBase,
          verificationMode: 'cash_tendered',
          referenceCode: input.referenceCode || null,
        });
      }
    } else {
      if (electronicMethods.includes(input.paymentMethod)) {
        if (!input.referenceCode?.trim()) {
          throw Object.assign(
            new Error(`Please enter a verified confirmation reference for ${input.paymentMethod}`),
            { status: 400 }
          );
        }
        if (input.verificationMode !== 'provider_callback' && input.verificationMode !== 'manual_verified') {
          throw Object.assign(
            new Error('Electronic payment must be confirmed via provider callback or authorized manual verification'),
            { status: 400 }
          );
        }
      }
      const tenderedBase = convertCurrency(
        input.amountPaid > 0 ? input.amountPaid : totalAmount,
        input.exchangeRate,
        decimals
      );
      if (tenderedBase >= totalAmount) {
        cashPaidBase = totalAmount;
        changeGiven = roundMoney(tenderedBase - totalAmount, decimals);
      } else {
        if (!input.customerId) {
          throw Object.assign(
            new Error('Partial payment leaves an unpaid balance and requires selecting a customer'),
            { status: 400 }
          );
        }
        cashPaidBase = tenderedBase;
      }
      if (cashPaidBase > 0) {
        paymentRecords.push({
          method: input.paymentMethod,
          amount: cashPaidBase,
          verificationMode: electronicMethods.includes(input.paymentMethod)
            ? (input.verificationMode as 'provider_callback' | 'manual_verified')
            : 'cash_tendered',
          referenceCode: input.referenceCode || null,
        });
      }
    }

    const balanceDue = roundMoney(Math.max(0, totalAmount - cashPaidBase), decimals);
    const paymentStatus = balanceDue <= 0 ? 'paid' : cashPaidBase > 0 ? 'partial' : 'unpaid';

    if (balanceDue > 0 && !input.customerId) {
      throw Object.assign(new Error('Customer is required whenever a credit balance remains'), { status: 400 });
    }

    const saleId = crypto.randomUUID();
    const receiptNo = `DF-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    db.prepare(
      `INSERT INTO sales
        (id, business_id, branch_id, customer_id, cashier_user_id, receipt_number, client_mutation_id,
         status, payment_status, payment_method, currency, original_currency, exchange_rate,
         subtotal, discount_amount, tax_amount, net_revenue, total_cogs, total_amount,
         amount_paid, balance_due, change_given, due_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      saleId,
      businessId,
      branchId,
      input.customerId || null,
      userId,
      receiptNo,
      mutationId,
      paymentStatus,
      input.paymentMethod,
      business.currency,
      input.originalCurrency || business.currency,
      input.exchangeRate,
      subtotal,
      totalDiscount,
      taxAmount,
      netRevenue,
      totalCogs,
      totalAmount,
      cashPaidBase,
      balanceDue,
      changeGiven,
      input.dueDate || null,
      input.notes || null
    );

    const insertItem = db.prepare(
      `INSERT INTO sale_items
        (id, sale_id, business_id, product_id, product_name, sku, quantity, unit_price, cost_price, discount_amount, tax_amount, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    );

    for (const line of preparedLines) {
      insertItem.run(
        crypto.randomUUID(),
        saleId,
        businessId,
        line.productId,
        line.productName,
        line.sku,
        line.quantity,
        line.unitPrice,
        line.costPrice,
        line.discountAmount,
        line.lineTotal
      );

      const branchAfter = line.branchStockBefore - line.quantity;
      const totalAfter = line.currentTotalStock - line.quantity;

      db.prepare(
        `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))`
      ).run(branchId, line.productId, businessId, branchAfter);

      db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
        totalAfter,
        line.productId
      );

      db.prepare(
        `INSERT INTO inventory_movements
          (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reference_id, reason, performed_by_user_id)
         VALUES (?, ?, ?, ?, 'sale', ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        businessId,
        branchId,
        line.productId,
        -line.quantity,
        line.branchStockBefore,
        branchAfter,
        saleId,
        `POS Sale ${receiptNo}`,
        userId
      );

      if (totalAfter <= line.minStockLevel) {
        db.prepare(
          `INSERT INTO notifications (id, business_id, type, title, message, severity)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          businessId,
          totalAfter <= 0 ? 'out_of_stock' : 'low_stock',
          totalAfter <= 0 ? `Out of stock: ${line.productName}` : `Low stock: ${line.productName}`,
          `${line.productName} has ${totalAfter} ${line.unit} left after sale ${receiptNo}.`,
          totalAfter <= 0 ? 'error' : 'warning'
        );
      }
    }

    const insertPayment = db.prepare(
      `INSERT INTO payments
        (id, business_id, sale_id, customer_id, method, amount, currency, original_currency, original_amount, exchange_rate, reference_code, verification_mode, status, recorded_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`
    );
    for (const p of paymentRecords) {
      insertPayment.run(
        crypto.randomUUID(),
        businessId,
        saleId,
        input.customerId || null,
        p.method,
        p.amount,
        business.currency,
        input.originalCurrency || business.currency,
        p.amount,
        input.exchangeRate,
        p.referenceCode,
        p.verificationMode,
        userId
      );
    }

    if (balanceDue > 0 && input.customerId) {
      db.prepare(
        `UPDATE customers SET outstanding_debt = ROUND(outstanding_debt + ?, 4), updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      ).run(balanceDue, input.customerId, businessId);
    }

    db.prepare(
      `INSERT INTO notifications (id, business_id, type, title, message, severity)
       VALUES (?, ?, 'new_sale', ?, ?, 'success')`
    ).run(
      crypto.randomUUID(),
      businessId,
      `New sale ${receiptNo}`,
      `Completed ${input.paymentMethod} sale for ${business.currency} ${totalAmount.toFixed(decimals)}.`
    );

    db.prepare(
      `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json)
       VALUES (?, ?, ?, 'sale.created', 'sale', ?, ?)`
    ).run(
      crypto.randomUUID(),
      businessId,
      userId,
      saleId,
      JSON.stringify({ receiptNo, totalAmount, paymentMethod: input.paymentMethod, balanceDue })
    );

    const createdSale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown>;
    const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
    const payments = db.prepare('SELECT * FROM payments WHERE sale_id = ?').all(saleId);
    return { duplicate: false, sale: { ...createdSale, items, payments } };
  });
}

posRouter.post(
  '/businesses/:businessId/sales',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier']),
  (req: AuthenticatedRequest, res) => {
    try {
      const result = createSaleCore(getDb(), req.params.businessId, req.user!.id, req.body);
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err: unknown) {
      const e = err as { status?: number; message?: string };
      res.status(e.status || 500).json({ error: e.message || 'Failed to complete sale' });
    }
  }
);

posRouter.get(
  '/businesses/:businessId/sales',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'accountant']),
  (req, res) => {
    const db = getDb();
    const sales = db
      .prepare(
        `SELECT s.*, c.full_name AS customer_name, c.phone AS customer_phone,
                pr.full_name AS cashier_name, b.name AS branch_name
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         LEFT JOIN profiles pr ON pr.user_id = s.cashier_user_id
         LEFT JOIN branches b ON b.id = s.branch_id
         WHERE s.business_id = ?
         ORDER BY s.created_at DESC
         LIMIT 250`
      )
      .all(req.params.businessId) as Array<Record<string, unknown>>;

    const itemStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');
    const payStmt = db.prepare('SELECT * FROM payments WHERE sale_id = ?');
    const enriched = sales.map((s) => ({
      ...s,
      items: itemStmt.all(s.id as string),
      payments: payStmt.all(s.id as string),
    }));
    res.json({ sales: enriched });
  }
);

posRouter.post(
  '/businesses/:businessId/sales/:saleId/void',
  requireAuth,
  requireBusinessRole(['owner', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const reason = typeof req.body?.reason === 'string' && req.body.reason.trim() ? req.body.reason.trim() : 'Voided by authorized staff';
    const db = getDb();

    withTransaction(db, () => {
      const sale = db
        .prepare('SELECT * FROM sales WHERE id = ? AND business_id = ?')
        .get(req.params.saleId, req.params.businessId) as
        | { id: string; status: string; branch_id: string; customer_id: string | null; balance_due: number; receipt_number: string }
        | undefined;
      if (!sale) {
        throw Object.assign(new Error('Sale not found'), { status: 404 });
      }
      if (sale.status === 'voided') {
        throw Object.assign(new Error('Sale is already voided'), { status: 400 });
      }

      const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(sale.id) as Array<{
        product_id: string;
        quantity: number;
        returned_quantity: number;
      }>;

      for (const item of items) {
        const restoreQty = item.quantity - item.returned_quantity;
        if (restoreQty <= 0) continue;

        const brRow = db
          .prepare('SELECT stock FROM branch_inventory WHERE branch_id = ? AND product_id = ?')
          .get(sale.branch_id, item.product_id) as { stock: number } | undefined;
        const prodRow = db
          .prepare('SELECT current_stock FROM products WHERE id = ?')
          .get(item.product_id) as { current_stock: number } | undefined;

        const brBefore = brRow?.stock ?? prodRow?.current_stock ?? 0;
        const brAfter = brBefore + restoreQty;
        db.prepare(
          `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock, updated_at)
           VALUES (?, ?, ?, ?, datetime('now'))`
        ).run(sale.branch_id, item.product_id, req.params.businessId, brAfter);

        db.prepare(`UPDATE products SET current_stock = current_stock + ?, updated_at = datetime('now') WHERE id = ?`).run(
          restoreQty,
          item.product_id
        );

        db.prepare(
          `INSERT INTO inventory_movements
            (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reference_id, reason, performed_by_user_id)
           VALUES (?, ?, ?, ?, 'void_return', ?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          req.params.businessId,
          sale.branch_id,
          item.product_id,
          restoreQty,
          brBefore,
          brAfter,
          sale.id,
          `Void sale ${sale.receipt_number}: ${reason}`,
          req.user!.id
        );
      }

      if (sale.customer_id && sale.balance_due > 0) {
        db.prepare(
          `UPDATE customers SET outstanding_debt = MAX(0, ROUND(outstanding_debt - ?, 4)) WHERE id = ?`
        ).run(sale.balance_due, sale.customer_id);
      }

      db.prepare(
        `UPDATE sales SET status = 'voided', void_reason = ?, voided_by_user_id = ?, voided_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?`
      ).run(reason, req.user!.id, sale.id);

      db.prepare(
        `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json)
         VALUES (?, ?, ?, 'sale.voided', 'sale', ?, ?)`
      ).run(crypto.randomUUID(), req.params.businessId, req.user!.id, sale.id, JSON.stringify({ reason }));
    });
    res.json({ ok: true });
  }
);

posRouter.post(
  '/businesses/:businessId/sales/:saleId/refund',
  requireAuth,
  requireBusinessRole(['owner', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      amount: z.number().positive(),
      reason: z.string().trim().min(2).max(240),
      restockItems: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid refund payload' });
      return;
    }
    const { amount, reason, restockItems } = parsed.data;
    const db = getDb();

    withTransaction(db, () => {
      const sale = db
        .prepare('SELECT * FROM sales WHERE id = ? AND business_id = ?')
        .get(req.params.saleId, req.params.businessId) as
        | { id: string; status: string; branch_id: string; total_amount: number; receipt_number: string }
        | undefined;
      if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
      if (sale.status === 'voided' || sale.status === 'refunded') {
        throw Object.assign(new Error('Sale cannot be refunded in its current status'), { status: 400 });
      }
      if (amount > sale.total_amount) {
        throw Object.assign(new Error('Refund amount exceeds original sale total'), { status: 400 });
      }

      db.prepare(
        `INSERT INTO refunds (id, business_id, sale_id, branch_id, amount, reason, restock_items, processed_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        req.params.businessId,
        sale.id,
        sale.branch_id,
        amount,
        reason,
        restockItems ? 1 : 0,
        req.user!.id
      );

      if (restockItems && amount >= sale.total_amount) {
        const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(sale.id) as Array<{
          id: string;
          product_id: string;
          quantity: number;
          returned_quantity: number;
        }>;
        for (const item of items) {
          const restore = item.quantity - item.returned_quantity;
          if (restore <= 0) continue;
          const brRow = db
            .prepare('SELECT stock FROM branch_inventory WHERE branch_id = ? AND product_id = ?')
            .get(sale.branch_id, item.product_id) as { stock: number } | undefined;
          const before = brRow?.stock ?? 0;
          db.prepare(
            `INSERT OR REPLACE INTO branch_inventory (branch_id, product_id, business_id, stock, updated_at)
             VALUES (?, ?, ?, ?, datetime('now'))`
          ).run(sale.branch_id, item.product_id, req.params.businessId, before + restore);
          db.prepare(`UPDATE products SET current_stock = current_stock + ? WHERE id = ?`).run(
            restore,
            item.product_id
          );
          db.prepare(`UPDATE sale_items SET returned_quantity = quantity WHERE id = ?`).run(item.id);
          db.prepare(
            `INSERT INTO inventory_movements
              (id, business_id, branch_id, product_id, movement_type, quantity_change, stock_before, stock_after, reference_id, reason, performed_by_user_id)
             VALUES (?, ?, ?, ?, 'return', ?, ?, ?, ?, ?, ?)`
          ).run(
            crypto.randomUUID(),
            req.params.businessId,
            sale.branch_id,
            item.product_id,
            restore,
            before,
            before + restore,
            sale.id,
            `Refund ${sale.receipt_number}: ${reason}`,
            req.user!.id
          );
        }
      }

      const newStatus = amount >= sale.total_amount ? 'refunded' : 'partially_refunded';
      db.prepare(`UPDATE sales SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(newStatus, sale.id);
      db.prepare(
        `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details_json)
         VALUES (?, ?, ?, 'sale.refunded', 'sale', ?, ?)`
      ).run(crypto.randomUUID(), req.params.businessId, req.user!.id, sale.id, JSON.stringify({ amount, reason }));
    });
    res.json({ ok: true });
  }
);

// Offline synchronization batch endpoint with explicit conflict detection
posRouter.post(
  '/businesses/:businessId/sync',
  requireAuth,
  requireBusinessRole(['owner', 'manager', 'cashier', 'accountant']),
  (req: AuthenticatedRequest, res) => {
    const operations = Array.isArray(req.body?.operations) ? req.body.operations : [];
    const db = getDb();
    const results: Array<{ id: string; status: 'synced' | 'duplicate' | 'conflict' | 'error'; message?: string; data?: unknown }> = [];

    for (const op of operations) {
      const opId = String(op.id || op.clientMutationId || crypto.randomUUID());
      try {
        if (op.type === 'sale') {
          const out = createSaleCore(db, req.params.businessId, req.user!.id, {
            ...op.payload,
            clientMutationId: opId,
          });
          results.push({ id: opId, status: out.duplicate ? 'duplicate' : 'synced', data: out.sale });
        } else if (op.type === 'expense') {
          const existingExp = db
            .prepare('SELECT id FROM expenses WHERE business_id = ? AND client_mutation_id = ?')
            .get(req.params.businessId, opId);
          if (existingExp) {
            results.push({ id: opId, status: 'duplicate' });
          } else {
            const p = op.payload || {};
            const mainBr = db
              .prepare('SELECT id FROM branches WHERE business_id = ? ORDER BY is_main DESC LIMIT 1')
              .get(req.params.businessId) as { id: string } | undefined;
            db.prepare(
              `INSERT INTO expenses (id, business_id, branch_id, category_name, title, amount, expense_date, payment_method, description, client_mutation_id, recorded_by_user_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              crypto.randomUUID(),
              req.params.businessId,
              p.branchId || mainBr?.id,
              p.categoryName || 'Other Expenses',
              p.title || 'Offline Expense',
              Number(p.amount || 0),
              p.expenseDate || new Date().toISOString().slice(0, 10),
              p.paymentMethod || 'cash',
              p.description || null,
              opId,
              req.user!.id
            );
            results.push({ id: opId, status: 'synced' });
          }
        } else {
          results.push({ id: opId, status: 'error', message: `Unsupported operation type: ${op.type}` });
        }
      } catch (err: unknown) {
        const e = err as { status?: number; message?: string };
        results.push({
          id: opId,
          status: e.status === 409 ? 'conflict' : 'error',
          message: e.message || 'Synchronization failed',
        });
      }
    }

    res.json({ results });
  }
);
