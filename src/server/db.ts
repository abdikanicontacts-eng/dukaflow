import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let _db: DatabaseSync | null = null;

export function getDbPath(): string {
  if (process.env.DB_PATH) return process.env.DB_PATH;
  return path.resolve(process.cwd(), 'data', 'dukaflow.db');
}

export function initDatabase(customPath?: string): DatabaseSync {
  if (_db && !customPath) return _db;

  const dbPath = customPath || getDbPath();
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), 'database', 'migrations', '001_sqlite_schema.sql'),
    'utf-8'
  );
  db.exec(schemaSql);

  seedSubscriptionPlans(db);

  if (!customPath) {
    _db = db;
  }
  return db;
}

export function getDb(): DatabaseSync {
  if (!_db) {
    return initDatabase();
  }
  return _db;
}

export function setDbForTesting(db: DatabaseSync | null): void {
  _db = db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if already rolled back
    }
    throw err;
  }
}

function seedSubscriptionPlans(db: DatabaseSync): void {
  const plans = [
    {
      id: 'plan_free',
      code: 'free',
      name: 'Free Starter',
      description: 'Essential POS & inventory tools for a single shop.',
      monthly_price_kes: 0,
      max_businesses: 1,
      max_branches: 1,
      max_employees: 1,
      features_json: JSON.stringify([
        '1 business & 1 branch',
        'Basic POS & receipt printing',
        'Product & inventory management',
        'Basic sales history & dashboard',
      ]),
    },
    {
      id: 'plan_standard',
      code: 'standard',
      name: 'Growth Standard',
      description: 'Debt tracking, suppliers, low-stock alerts, and multi-staff.',
      monthly_price_kes: 300,
      max_businesses: 2,
      max_branches: 2,
      max_employees: 5,
      features_json: JSON.stringify([
        'Up to 2 businesses & 2 branches',
        'Up to 5 staff accounts with RBAC',
        'Customer debt & repayment tracking',
        'Supplier & purchase management',
        'Low-stock & overdue debt alerts',
      ]),
    },
    {
      id: 'plan_pro',
      code: 'pro',
      name: 'DukaFlow Pro',
      description: 'Multi-branch operations, advanced financial exports, and priority support.',
      monthly_price_kes: 500,
      max_businesses: 10,
      max_branches: 15,
      max_employees: 50,
      features_json: JSON.stringify([
        'Up to 10 businesses & 15 branches',
        'Up to 50 employees with branch controls',
        'Inter-branch stock transfers & comparisons',
        'PDF, Excel & CSV financial reports',
        'Cloud-ready data backups & priority support',
      ]),
    },
  ];

  const insert = db.prepare(`
    INSERT OR IGNORE INTO subscription_plans
      (id, code, name, description, monthly_price_kes, currency, max_businesses, max_branches, max_employees, features_json)
    VALUES (?, ?, ?, ?, ?, 'KES', ?, ?, ?, ?)
  `);

  for (const p of plans) {
    insert.run(
      p.id,
      p.code,
      p.name,
      p.description,
      p.monthly_price_kes,
      p.max_businesses,
      p.max_branches,
      p.max_employees,
      p.features_json
    );
  }
}
