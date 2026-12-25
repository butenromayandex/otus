const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');

const port = Number(process.env.PORT || 3002);
const pool = new Pool({
  host: process.env.POSTGRES_HOST,
  port: Number(process.env.POSTGRES_PORT || 5432),
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.POSTGRES_DB,
});

const app = express();
app.use(express.json());

let unavailable = false;

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function reservationOf(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    sku: row.sku,
    qty: row.qty,
    status: row.status,
  };
}

async function waitForDb() {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.log(`postgres not ready (${attempt}): ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw new Error('postgres unavailable');
}

async function initDb() {
  await waitForDb();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      sku TEXT PRIMARY KEY,
      stock INTEGER NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      qty INTEGER NOT NULL,
      status TEXT NOT NULL
    )
  `);
}

app.get(
  '/healthz',
  asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    return res.json({ status: 'OK' });
  }),
);

app.post(
  '/warehouse/unavailable',
  asyncHandler(async (req, res) => {
    unavailable = Boolean(req.body?.enabled);
    return res.json({ enabled: unavailable });
  }),
);

app.post(
  '/warehouse/products',
  asyncHandler(async (req, res) => {
    const sku = String(req.body?.sku || '').trim();
    const stock = req.body?.stock;
    if (!sku || !Number.isInteger(stock) || stock < 0) {
      return res.status(400).json({ message: 'sku and non-negative stock are required' });
    }
    try {
      await pool.query('INSERT INTO products (sku, stock) VALUES ($1, $2)', [sku, stock]);
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ message: 'product already exists' });
      }
      throw err;
    }
    return res.status(201).json({ sku, stock });
  }),
);

app.get(
  '/warehouse/products/:sku',
  asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT sku, stock FROM products WHERE sku = $1', [req.params.sku]);
    const product = result.rows[0];
    if (!product) {
      return res.status(404).json({ message: 'product not found' });
    }
    return res.json(product);
  }),
);

app.post(
  '/warehouse/reservations',
  asyncHandler(async (req, res) => {
    const orderId = String(req.body?.orderId || '').trim();
    const sku = String(req.body?.sku || '').trim();
    const qty = req.body?.qty;
    if (!orderId || !sku || !Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ message: 'orderId, sku and positive qty are required' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        'UPDATE products SET stock = stock - $1 WHERE sku = $2 AND stock >= $1 RETURNING sku',
        [qty, sku],
      );
      if (updated.rowCount === 0) {
        await client.query('ROLLBACK');
        const existing = await pool.query('SELECT 1 FROM products WHERE sku = $1', [sku]);
        if (existing.rowCount === 0) {
          return res.status(404).json({ message: 'product not found' });
        }
        return res.status(409).json({ message: 'not enough stock' });
      }
      const id = crypto.randomUUID();
      const inserted = await client.query(
        `INSERT INTO reservations (id, order_id, sku, qty, status)
         VALUES ($1, $2, $3, $4, 'reserved')
         RETURNING id, order_id, sku, qty, status`,
        [id, orderId, sku, qty],
      );
      await client.query('COMMIT');
      return res.status(201).json(reservationOf(inserted.rows[0]));
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }),
);

app.get(
  '/warehouse/reservations/:id',
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      'SELECT id, order_id, sku, qty, status FROM reservations WHERE id = $1',
      [req.params.id],
    );
    const reservation = result.rows[0];
    if (!reservation) {
      return res.status(404).json({ message: 'reservation not found' });
    }
    return res.json(reservationOf(reservation));
  }),
);

app.post(
  '/warehouse/reservations/:id/cancel',
  asyncHandler(async (req, res) => {
    if (unavailable) {
      return res.status(503).json({ message: 'warehouse unavailable' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query(
        'SELECT id, order_id, sku, qty, status FROM reservations WHERE id = $1 FOR UPDATE',
        [req.params.id],
      );
      const reservation = found.rows[0];
      if (!reservation) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'reservation not found' });
      }
      if (reservation.status === 'cancelled') {
        await client.query('COMMIT');
        return res.json(reservationOf(reservation));
      }
      await client.query('UPDATE products SET stock = stock + $1 WHERE sku = $2', [
        reservation.qty,
        reservation.sku,
      ]);
      const updated = await client.query(
        `UPDATE reservations SET status = 'cancelled' WHERE id = $1
         RETURNING id, order_id, sku, qty, status`,
        [reservation.id],
      );
      await client.query('COMMIT');
      return res.json(reservationOf(updated.rows[0]));
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

initDb()
  .then(() => {
    app.listen(port, () => console.log(`warehouse listening on ${port}`));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
