const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');

const port = Number(process.env.PORT || 3000);
const billingUrl = process.env.BILLING_URL;
const warehouseUrl = process.env.WAREHOUSE_URL;
const deliveryUrl = process.env.DELIVERY_URL;

if (!billingUrl || !warehouseUrl || !deliveryUrl) {
  console.error('нужны BILLING_URL, WAREHOUSE_URL и DELIVERY_URL');
  process.exit(1);
}

const pool = new Pool({
  host: process.env.POSTGRES_HOST,
  port: Number(process.env.POSTGRES_PORT || 5432),
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.POSTGRES_DB,
});

const app = express();
app.use(express.json());

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function orderOf(row) {
  return {
    id: row.id,
    userId: row.user_id,
    sku: row.sku,
    qty: row.qty,
    slot: row.slot,
    amount: row.amount,
    status: row.status,
    failed: row.failed,
    paymentId: row.payment_id,
    warehouseReservationId: row.warehouse_reservation_id,
    deliveryReservationId: row.delivery_reservation_id,
  };
}

async function call(url, { method = 'GET', body } = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  return { status: response.status, data };
}

async function compensate(actions) {
  for (let i = actions.length - 1; i >= 0; i -= 1) {
    const result = await actions[i]();
    if (result.status !== 200) {
      throw new Error(`compensation failed with ${result.status}`);
    }
  }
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
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      qty INTEGER NOT NULL,
      slot TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      failed TEXT,
      payment_id TEXT,
      warehouse_reservation_id TEXT,
      delivery_reservation_id TEXT
    )
  `);
}

async function saveOrder(order) {
  await pool.query(
    `UPDATE orders
     SET status = $2,
         failed = $3,
         payment_id = $4,
         warehouse_reservation_id = $5,
         delivery_reservation_id = $6
     WHERE id = $1`,
    [
      order.id,
      order.status,
      order.failed,
      order.paymentId,
      order.warehouseReservationId,
      order.deliveryReservationId,
    ],
  );
}

app.get(
  '/healthz',
  asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    const checks = await Promise.all([
      fetch(`${billingUrl}/healthz`),
      fetch(`${warehouseUrl}/healthz`),
      fetch(`${deliveryUrl}/healthz`),
    ]);
    if (checks.some((response) => !response.ok)) {
      return res.status(500).json({ status: 'DOWN' });
    }
    return res.json({ status: 'OK' });
  }),
);

app.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    const order = result.rows[0];
    if (!order) {
      return res.status(404).json({ message: 'order not found' });
    }
    return res.json(orderOf(order));
  }),
);

app.post(
  '/orders',
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId || '').trim();
    const sku = String(req.body?.sku || '').trim();
    const slot = String(req.body?.slot || '').trim();
    const qty = req.body?.qty;
    const amount = req.body?.amount;
    if (!userId || !sku || !slot || !Number.isInteger(qty) || qty <= 0 || !Number.isInteger(amount) || amount <= 0) {
      return res.status(400).json({ message: 'userId, sku, slot, positive qty and amount are required' });
    }

    const order = {
      id: crypto.randomUUID(),
      userId,
      sku,
      qty,
      slot,
      amount,
      status: 'pending',
      failed: null,
      paymentId: null,
      warehouseReservationId: null,
      deliveryReservationId: null,
    };
    await pool.query(
      `INSERT INTO orders (
         id, user_id, sku, qty, slot, amount, status, failed,
         payment_id, warehouse_reservation_id, delivery_reservation_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        order.id,
        order.userId,
        order.sku,
        order.qty,
        order.slot,
        order.amount,
        order.status,
        order.failed,
        order.paymentId,
        order.warehouseReservationId,
        order.deliveryReservationId,
      ],
    );

    const compensations = [];
    const fail = async (step) => {
      await compensate(compensations);
      order.status = 'cancelled';
      order.failed = step;
      await saveOrder(order);
      return res.status(409).json(orderOf({
        id: order.id,
        user_id: order.userId,
        sku: order.sku,
        qty: order.qty,
        slot: order.slot,
        amount: order.amount,
        status: order.status,
        failed: order.failed,
        payment_id: order.paymentId,
        warehouse_reservation_id: order.warehouseReservationId,
        delivery_reservation_id: order.deliveryReservationId,
      }));
    };

    const payment = await call(`${billingUrl}/billing/payments`, {
      method: 'POST',
      body: { orderId: order.id, userId, amount },
    });
    if (payment.status !== 201) {
      return fail('billing');
    }
    order.paymentId = payment.data.id;
    compensations.push(() => call(`${billingUrl}/billing/payments/${payment.data.id}/cancel`, { method: 'POST' }));

    const stock = await call(`${warehouseUrl}/warehouse/reservations`, {
      method: 'POST',
      body: { orderId: order.id, sku, qty },
    });
    if (stock.status !== 201) {
      return fail('warehouse');
    }
    order.warehouseReservationId = stock.data.id;
    compensations.push(() =>
      call(`${warehouseUrl}/warehouse/reservations/${stock.data.id}/cancel`, { method: 'POST' }),
    );

    const courier = await call(`${deliveryUrl}/delivery/reservations`, {
      method: 'POST',
      body: { orderId: order.id, slot },
    });
    if (courier.status !== 201) {
      return fail('delivery');
    }
    order.deliveryReservationId = courier.data.id;
    order.status = 'confirmed';
    await saveOrder(order);
    return res.status(201).json(orderOf({
      id: order.id,
      user_id: order.userId,
      sku: order.sku,
      qty: order.qty,
      slot: order.slot,
      amount: order.amount,
      status: order.status,
      failed: order.failed,
      payment_id: order.paymentId,
      warehouse_reservation_id: order.warehouseReservationId,
      delivery_reservation_id: order.deliveryReservationId,
    }));
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

initDb()
  .then(() => {
    app.listen(port, () => console.log(`orders listening on ${port}`));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
