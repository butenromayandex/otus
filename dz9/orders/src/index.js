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
    compensationFailed: row.compensation_failed,
    paymentId: row.payment_id,
    warehouseReservationId: row.warehouse_reservation_id,
    deliveryReservationId: row.delivery_reservation_id,
  };
}

function orderResponse(order) {
  return orderOf({
    id: order.id,
    user_id: order.userId,
    sku: order.sku,
    qty: order.qty,
    slot: order.slot,
    amount: order.amount,
    status: order.status,
    failed: order.failed,
    compensation_failed: order.compensationFailed,
    payment_id: order.paymentId,
    warehouse_reservation_id: order.warehouseReservationId,
    delivery_reservation_id: order.deliveryReservationId,
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function call(url, { method = 'GET', body } = {}) {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (_err) {
        data = { message: text };
      }
    }
    return { status: response.status, data };
  } catch (err) {
    return { status: 0, data: { message: err.message } };
  }
}

function compensationsOf(order) {
  const actions = [];
  if (order.paymentId) {
    actions.push({
      name: 'billing',
      run: () => call(`${billingUrl}/billing/payments/${order.paymentId}/cancel`, { method: 'POST' }),
    });
  }
  if (order.warehouseReservationId) {
    actions.push({
      name: 'warehouse',
      run: () =>
        call(`${warehouseUrl}/warehouse/reservations/${order.warehouseReservationId}/cancel`, {
          method: 'POST',
        }),
    });
  }
  if (order.deliveryReservationId) {
    actions.push({
      name: 'delivery',
      run: () =>
        call(`${deliveryUrl}/delivery/reservations/${order.deliveryReservationId}/cancel`, {
          method: 'POST',
        }),
    });
  }
  return actions;
}

async function compensate(actions) {
  const failed = [];
  for (let i = actions.length - 1; i >= 0; i -= 1) {
    const action = actions[i];
    let ok = false;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const result = await action.run();
      if (result.status === 200) {
        ok = true;
        break;
      }
      if (attempt < 3) {
        await sleep(200);
      }
    }
    if (!ok) {
      failed.push(action.name);
    }
  }
  return failed;
}

async function waitForDb() {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.log(`postgres not ready (${attempt}): ${err.message}`);
      await sleep(2000);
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
      compensation_failed TEXT,
      payment_id TEXT,
      warehouse_reservation_id TEXT,
      delivery_reservation_id TEXT
    )
  `);
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS compensation_failed TEXT');
}

async function saveOrder(order) {
  await pool.query(
    `UPDATE orders
     SET status = $2,
         failed = $3,
         compensation_failed = $4,
         payment_id = $5,
         warehouse_reservation_id = $6,
         delivery_reservation_id = $7
     WHERE id = $1`,
    [
      order.id,
      order.status,
      order.failed,
      order.compensationFailed,
      order.paymentId,
      order.warehouseReservationId,
      order.deliveryReservationId,
    ],
  );
}

function fromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    sku: row.sku,
    qty: row.qty,
    slot: row.slot,
    amount: row.amount,
    status: row.status,
    failed: row.failed,
    compensationFailed: row.compensation_failed,
    paymentId: row.payment_id,
    warehouseReservationId: row.warehouse_reservation_id,
    deliveryReservationId: row.delivery_reservation_id,
  };
}

async function finishCompensation(order) {
  const failed = await compensate(compensationsOf(order));
  if (failed.length) {
    order.status = 'compensating';
    order.compensationFailed = failed.join(',');
    await saveOrder(order);
    return { ok: false, order };
  }
  order.status = 'cancelled';
  order.compensationFailed = null;
  await saveOrder(order);
  return { ok: true, order };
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
  '/orders/:id/compensations',
  asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    const row = result.rows[0];
    if (!row) {
      return res.status(404).json({ message: 'order not found' });
    }
    const order = fromRow(row);
    if (order.status === 'confirmed') {
      return res.status(409).json({ message: 'confirmed order cannot be compensated' });
    }
    if (order.status === 'cancelled') {
      return res.json(orderResponse(order));
    }
    const finished = await finishCompensation(order);
    if (!finished.ok) {
      return res.status(503).json(orderResponse(finished.order));
    }
    return res.json(orderResponse(finished.order));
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
      compensationFailed: null,
      paymentId: null,
      warehouseReservationId: null,
      deliveryReservationId: null,
    };
    await pool.query(
      `INSERT INTO orders (
         id, user_id, sku, qty, slot, amount, status, failed, compensation_failed,
         payment_id, warehouse_reservation_id, delivery_reservation_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        order.id,
        order.userId,
        order.sku,
        order.qty,
        order.slot,
        order.amount,
        order.status,
        order.failed,
        order.compensationFailed,
        order.paymentId,
        order.warehouseReservationId,
        order.deliveryReservationId,
      ],
    );

    const fail = async (step) => {
      order.failed = step;
      await saveOrder(order);
      const finished = await finishCompensation(order);
      if (!finished.ok) {
        return res.status(503).json(orderResponse(finished.order));
      }
      return res.status(409).json(orderResponse(finished.order));
    };

    const payment = await call(`${billingUrl}/billing/payments`, {
      method: 'POST',
      body: { orderId: order.id, userId, amount },
    });
    if (payment.status !== 201) {
      return fail('billing');
    }
    order.paymentId = payment.data.id;
    await saveOrder(order);

    const stock = await call(`${warehouseUrl}/warehouse/reservations`, {
      method: 'POST',
      body: { orderId: order.id, sku, qty },
    });
    if (stock.status !== 201) {
      return fail('warehouse');
    }
    order.warehouseReservationId = stock.data.id;
    await saveOrder(order);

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
    return res.status(201).json(orderResponse(order));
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
