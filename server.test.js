const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { createServer } = require('./server');

async function openWallet(t) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(method, path, body) {
    const response = await fetch(base + path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return [response.status, await response.json()];
  }

  async function createAccount() {
    const [status, account] = await request('POST', '/accounts');
    assert.equal(status, 201);
    assert.equal(account.balancePaise, 0);
    return account.accountId;
  }

  const fromAccountId = await createAccount();
  const toAccountId = await createAccount();
  assert.deepEqual(await request('POST', `/accounts/${fromAccountId}/deposits`, {
    amountPaise: 100
  }), [200, { accountId: fromAccountId, balancePaise: 100 }]);

  return {
    transfer: amountPaise => request('POST', '/transfers', {
      fromAccountId, toAccountId, amountPaise
    }),
    async balances() {
      return Promise.all([fromAccountId, toAccountId].map(async accountId => {
        const [status, account] = await request('GET', `/accounts/${accountId}/balance`);
        assert.equal(status, 200);
        assert.equal(account.accountId, accountId);
        return account.balancePaise;
      }));
    }
  };
}

test('a transfer debits the sender and credits the recipient', async t => {
  const wallet = await openWallet(t);
  assert.deepEqual(await wallet.transfer(35), [200, {
    fromBalancePaise: 65, toBalancePaise: 35
  }]);
  assert.deepEqual(await wallet.balances(), [65, 35]);
});

test('a refused transfer leaves both balances unchanged', async t => {
  const wallet = await openWallet(t);
  assert.deepEqual(await wallet.transfer(101), [409, { error: 'insufficient_funds' }]);
  assert.deepEqual(await wallet.balances(), [100, 0]);
});

test('concurrent transfers conserve funds and cannot overdraw the sender', async t => {
  const wallet = await openWallet(t);
  const results = await Promise.all(Array.from({ length: 20 }, () => wallet.transfer(10)));
  const expectedStatuses = [...Array(10).fill(200), ...Array(10).fill(409)];
  assert.deepEqual(results.map(([status]) => status).sort((a, b) => a - b), expectedStatuses);
  assert.deepEqual(await wallet.balances(), [0, 100]);
});
