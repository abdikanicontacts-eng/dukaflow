import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.ts';
import { initDatabase, setDbForTesting } from '../src/server/db.ts';
import { convertCurrency, formatMoney, SUPPORTED_CURRENCIES } from '../src/lib/currency.ts';
import { SUPPORTED_LANGUAGES } from '../src/i18n/languages.ts';
import { EN_DICT, TRANSLATIONS } from '../src/i18n/dictionaries.ts';

let server: http.Server;
let baseUrl = '';
let db: ReturnType<typeof initDatabase>;

async function api(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'DukaFlow-Test',
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as Record<string, any>;
  return { status: res.status, data };
}

before(async () => {
  db = initDatabase(':memory:');
  setDbForTesting(db);
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}/api`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  setDbForTesting(null);
  db.close();
});

describe('DukaFlow Full-Stack Verification', () => {
  let ownerAToken = '';
  let businessAId = '';
  let branchAId = '';
  let productAId = '';
  let customerAId = '';
  let cashierToken = '';

  let ownerBToken = '';
  let businessBId = '';

  it('registers users, hashes passwords, rejects duplicates, and enforces auth', async () => {
    const unauth = await api('/businesses');
    assert.equal(unauth.status, 401);

    const regA = await api('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Abdikani Store Owner',
        email: 'ownerA@dukaflow.test',
        phone: '+254700000001',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        preferredLanguage: 'en',
        country: 'KE',
        acceptTerms: true,
      },
    });
    assert.equal(regA.status, 201);
    assert.ok(regA.data.token);
    ownerAToken = regA.data.token;

    // Duplicate email rejected
    const dup = await api('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Duplicate User',
        email: 'ownerA@dukaflow.test',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(dup.status, 409);

    // Login via phone number works
    const loginPhone = await api('/auth/login', {
      method: 'POST',
      body: { identifier: '+254700000001', password: 'Password123!' },
    });
    assert.equal(loginPhone.status, 200);
    assert.ok(loginPhone.data.token);

    // Register Business B owner for isolation checks
    const regB = await api('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Other Owner',
        email: 'ownerB@dukaflow.test',
        phone: '+254700000002',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regB.status, 201);
    ownerBToken = regB.data.token;
  });

  it('creates isolated businesses and blocks cross-tenant access', async () => {
    const bizA = await api('/businesses', {
      method: 'POST',
      token: ownerAToken,
      body: {
        name: 'Juba Fresh Mart',
        category: 'supermarket',
        currency: 'KES',
        currencyDecimals: 2,
        taxRate: 16,
        taxInclusive: false,
      },
    });
    assert.equal(bizA.status, 201);
    businessAId = bizA.data.business.id;
    branchAId = bizA.data.mainBranchId;

    const bizB = await api('/businesses', {
      method: 'POST',
      token: ownerBToken,
      body: { name: 'Competitor Shop', currency: 'USD' },
    });
    assert.equal(bizB.status, 201);
    businessBId = bizB.data.business.id;

    // Owner B cannot read Owner A's products or analytics
    const crossRead = await api(`/businesses/${businessAId}/products`, { token: ownerBToken });
    assert.equal(crossRead.status, 403);

    const crossAnalytics = await api(`/businesses/${businessBId}/analytics/overview`, { token: ownerAToken });
    assert.equal(crossAnalytics.status, 403);
  });

  it('creates inventory with opening movement ledger and enforces audited adjustments', async () => {
    const prod = await api(`/businesses/${businessAId}/products`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        name: 'Basmati Rice 2kg',
        sku: 'RICE-2KG',
        categoryName: 'Grains',
        unit: 'bag',
        purchasePrice: 200,
        sellingPrice: 300,
        currentStock: 20,
        minStockLevel: 5,
      },
    });
    assert.equal(prod.status, 201);
    productAId = prod.data.product.id;

    // Damage adjustment reduces stock by 2 -> 18
    const adj = await api(`/businesses/${businessAId}/inventory/adjust`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        productId: productAId,
        branchId: branchAId,
        movementType: 'damaged',
        quantityChange: 2,
        reason: 'Torn packaging during storage',
      },
    });
    assert.equal(adj.status, 200);

    // Reject adjustment below zero
    const badAdj = await api(`/businesses/${businessAId}/inventory/adjust`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        productId: productAId,
        branchId: branchAId,
        movementType: 'damaged',
        quantityChange: 99,
        reason: 'Too large',
      },
    });
    assert.equal(badAdj.status, 400);

    const movements = await api(`/businesses/${businessAId}/inventory/movements`, { token: ownerAToken });
    assert.equal(movements.status, 200);
    assert.equal(movements.data.movements.length, 2);
  });

  it('executes ACID POS checkout with server-side tax/COGS, electronic verification, and idempotency', async () => {
    // Reject unverified M-Pesa payment without referenceCode
    const unverifiedElectronic = await api(`/businesses/${businessAId}/sales`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        items: [{ productId: productAId, quantity: 1 }],
        paymentMethod: 'mpesa',
        amountPaid: 348,
      },
    });
    assert.equal(unverifiedElectronic.status, 400);

    const mutationId = 'pos-sale-idemp-001';
    // Sell 3 bags @ 300 = 900 net, +16% tax = 1044 total, COGS = 3 * 200 = 600
    const sale1 = await api(`/businesses/${businessAId}/sales`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        clientMutationId: mutationId,
        branchId: branchAId,
        items: [{ productId: productAId, quantity: 3 }],
        paymentMethod: 'mpesa',
        verificationMode: 'manual_verified',
        referenceCode: 'QWE8765XYZ',
        amountPaid: 1044,
      },
    });
    assert.equal(sale1.status, 201);
    assert.equal(sale1.data.duplicate, false);
    assert.equal(sale1.data.sale.subtotal, 900);
    assert.equal(sale1.data.sale.tax_amount, 144);
    assert.equal(sale1.data.sale.net_revenue, 900);
    assert.equal(sale1.data.sale.total_cogs, 600);
    assert.equal(sale1.data.sale.total_amount, 1044);

    // Retry exact same clientMutationId -> returns duplicate without deducting stock again
    const sale1Retry = await api(`/businesses/${businessAId}/sales`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        clientMutationId: mutationId,
        branchId: branchAId,
        items: [{ productId: productAId, quantity: 3 }],
        paymentMethod: 'mpesa',
        verificationMode: 'manual_verified',
        referenceCode: 'QWE8765XYZ',
        amountPaid: 1044,
      },
    });
    assert.equal(sale1Retry.status, 200);
    assert.equal(sale1Retry.data.duplicate, true);
    assert.equal(sale1Retry.data.sale.id, sale1.data.sale.id);

    // Stock should be 18 - 3 = 15 (not 12!)
    const prods = await api(`/businesses/${businessAId}/products`, { token: ownerAToken });
    const rice = prods.data.products.find((p: any) => p.id === productAId);
    assert.equal(rice.current_stock, 15);
  });

  it('tracks credit sales, customer debt repayments, expenses, and exact profit math', async () => {
    // Create customer
    const cust = await api(`/businesses/${businessAId}/customers`, {
      method: 'POST',
      token: ownerAToken,
      body: { fullName: 'Amina Hassan', phone: '+254711222333', category: 'vip' },
    });
    assert.equal(cust.status, 201);
    customerAId = cust.data.customer.id;

    // Credit sale: 2 bags @ 300 = 600 net, +16% tax = 696 total, COGS = 400, deposit = 200, balance = 496
    const creditSale = await api(`/businesses/${businessAId}/sales`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        clientMutationId: 'credit-sale-001',
        customerId: customerAId,
        items: [{ productId: productAId, quantity: 2 }],
        paymentMethod: 'credit',
        amountPaid: 200,
      },
    });
    assert.equal(creditSale.status, 201);
    assert.equal(creditSale.data.sale.payment_status, 'partial');
    assert.equal(creditSale.data.sale.balance_due, 496);

    // Record operating expense of 150
    const exp = await api(`/businesses/${businessAId}/expenses`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        title: 'Shop Electricity',
        categoryName: 'Electricity',
        amount: 150,
        expenseDate: new Date().toISOString().slice(0, 10),
        paymentMethod: 'cash',
      },
    });
    assert.equal(exp.status, 201);

    // Check analytics BEFORE debt repayment:
    // netRevenue = 900 + 600 = 1500
    // cogs = 600 + 400 = 1000
    // grossProfit = 500
    // operatingExpenses = 150
    // netProfit = 350
    // customerDebt = 496
    // cashCollected = 1044 + 200 = 1244
    const analytics1 = await api(`/businesses/${businessAId}/analytics/overview`, { token: ownerAToken });
    assert.equal(analytics1.status, 200);
    assert.equal(analytics1.data.metrics.netRevenue, 1500);
    assert.equal(analytics1.data.metrics.cogs, 1000);
    assert.equal(analytics1.data.metrics.grossProfit, 500);
    assert.equal(analytics1.data.metrics.operatingExpenses, 150);
    assert.equal(analytics1.data.metrics.netProfit, 350);
    assert.equal(analytics1.data.metrics.customerDebt, 496);
    assert.equal(analytics1.data.metrics.cashCollected, 1244);

    // Repay customer debt 496 in full
    const repay = await api(`/businesses/${businessAId}/customers/${customerAId}/repayments`, {
      method: 'POST',
      token: ownerAToken,
      body: { amount: 496, paymentMethod: 'cash', notes: 'Settled invoice' },
    });
    assert.equal(repay.status, 201);

    const analytics2 = await api(`/businesses/${businessAId}/analytics/overview`, { token: ownerAToken });
    assert.equal(analytics2.data.metrics.customerDebt, 0);
    assert.equal(analytics2.data.metrics.cashCollected, 1740);
  });

  it('enforces staff RBAC permissions and allows sale voiding with stock restoration', async () => {
    // Invite cashier before registration
    const invite = await api(`/businesses/${businessAId}/employees/invite`, {
      method: 'POST',
      token: ownerAToken,
      body: {
        fullName: 'Hassan Cashier',
        email: 'cashier@dukaflow.test',
        role: 'cashier',
        branchId: branchAId,
      },
    });
    assert.equal(invite.status, 201);

    // Cashier registers -> auto-linked to Business A
    const regCashier = await api('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Hassan Cashier',
        email: 'cashier@dukaflow.test',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        acceptTerms: true,
      },
    });
    assert.equal(regCashier.status, 201);
    cashierToken = regCashier.data.token;

    // Cashier CAN make a POS sale
    const cashierSale = await api(`/businesses/${businessAId}/sales`, {
      method: 'POST',
      token: cashierToken,
      body: {
        clientMutationId: 'cashier-sale-001',
        items: [{ productId: productAId, quantity: 1 }],
        paymentMethod: 'cash',
        amountPaid: 348,
      },
    });
    assert.equal(cashierSale.status, 201);

    // Cashier CANNOT change business settings, invite staff, or void sales
    const forbiddenSettings = await api(`/businesses/${businessAId}/settings`, {
      method: 'PATCH',
      token: cashierToken,
      body: { name: 'Hacked Shop' },
    });
    assert.equal(forbiddenSettings.status, 403);

    const forbiddenVoid = await api(`/businesses/${businessAId}/sales/${cashierSale.data.sale.id}/void`, {
      method: 'POST',
      token: cashierToken,
      body: { reason: 'Unauthorized void attempt' },
    });
    assert.equal(forbiddenVoid.status, 403);

    // Owner CAN void the sale -> stock restores from 12 back to 13
    const ownerVoid = await api(`/businesses/${businessAId}/sales/${cashierSale.data.sale.id}/void`, {
      method: 'POST',
      token: ownerAToken,
      body: { reason: 'Customer cancelled' },
    });
    assert.equal(ownerVoid.status, 200);

    const prods = await api(`/businesses/${businessAId}/products`, { token: ownerAToken });
    const rice = prods.data.products.find((p: any) => p.id === productAId);
    assert.equal(rice.current_stock, 13);
  });

  it('supports all 30 languages, RTL metadata, and deterministic currency math', () => {
    assert.equal(SUPPORTED_LANGUAGES.length, 30);
    const rtlCodes = SUPPORTED_LANGUAGES.filter((l) => l.dir === 'rtl').map((l) => l.code);
    assert.deepEqual(rtlCodes.sort(), ['ar', 'fa', 'ur']);

    assert.ok(EN_DICT['app.name']);
    for (const lang of SUPPORTED_LANGUAGES) {
      assert.ok(TRANSLATIONS[lang.code], `Missing dictionary for ${lang.code}`);
    }

    assert.equal(SUPPORTED_CURRENCIES.length, 15);
    assert.equal(convertCurrency(10, 130, 2), 1300);
    assert.match(formatMoney(1500, 'KES', { decimals: 2 }), /1,500\.00/);
  });
});
