const http = require('node:http');
const { randomUUID } = require('node:crypto');

const MAX_BODY_BYTES = 4096;

class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

async function readAmount(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw new ApiError(413, 'body_too_large');

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'invalid_json');
  }
  if (!Number.isSafeInteger(body?.amountPaise) || body.amountPaise <= 0) {
    throw new ApiError(400, 'invalid_amount');
  }
  return body;
}

function createServer() {
  const balances = new Map();

  function balanceOf(accountId) {
    if (!balances.has(accountId)) throw new ApiError(404, 'account_not_found');
    return balances.get(accountId);
  }

  function credit(balance, amount) {
    const result = balance + amount;
    if (!Number.isSafeInteger(result)) throw new ApiError(409, 'balance_limit_exceeded');
    return result;
  }

  async function route(request) {
    const path = request.url.split('?', 1)[0];
    const method = request.method;

    if (method === 'POST' && path === '/accounts') {
      const accountId = randomUUID();
      balances.set(accountId, 0);
      return [201, { accountId, balancePaise: 0 }];
    }

    const balanceRoute = /^\/accounts\/([^/]+)\/balance$/.exec(path);
    if (method === 'GET' && balanceRoute) {
      const [, accountId] = balanceRoute;
      return [200, { accountId, balancePaise: balanceOf(accountId) }];
    }

    const depositRoute = /^\/accounts\/([^/]+)\/deposits$/.exec(path);
    if (method === 'POST' && depositRoute) {
      const [, accountId] = depositRoute;
      const { amountPaise } = await readAmount(request);
      const balancePaise = credit(balanceOf(accountId), amountPaise);
      balances.set(accountId, balancePaise);
      return [200, { accountId, balancePaise }];
    }

    if (method === 'POST' && path === '/transfers') {
      const { fromAccountId, toAccountId, amountPaise } = await readAmount(request);
      if (typeof fromAccountId !== 'string' || !fromAccountId ||
          typeof toAccountId !== 'string' || !toAccountId ||
          fromAccountId === toAccountId) {
        throw new ApiError(400, 'invalid_transfer_accounts');
      }

      // Keep both balance reads, validation and writes synchronous so requests
      // in this process cannot interleave during a transfer.
      const fromBalance = balanceOf(fromAccountId);
      const toBalance = balanceOf(toAccountId);
      if (fromBalance < amountPaise) throw new ApiError(409, 'insufficient_funds');
      const fromBalancePaise = fromBalance - amountPaise;
      const toBalancePaise = credit(toBalance, amountPaise);
      balances.set(fromAccountId, fromBalancePaise);
      balances.set(toAccountId, toBalancePaise);
      return [200, { fromBalancePaise, toBalancePaise }];
    }

    throw new ApiError(404, 'route_not_found');
  }

  return http.createServer(async (request, response) => {
    let status;
    let body;
    try {
      [status, body] = await route(request);
    } catch (error) {
      if (error instanceof ApiError) {
        status = error.status;
        body = { error: error.message };
      } else {
        console.error(error);
        status = 500;
        body = { error: 'internal_error' };
      }
    }
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(body));
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 3000);
  createServer().listen(port, '127.0.0.1', function () {
    console.log(`Wallet API listening at http://127.0.0.1:${this.address().port}`);
  });
}

module.exports = { createServer };
