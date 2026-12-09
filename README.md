# Small Wallet API

Run `npm start` from this directory with Node.js 18 or newer. The API listens on `http://127.0.0.1:3000` and accepts an optional `PORT` environment variable. No dependencies need installing.

## Tests

Run `npm test`. The local run passed all three tests.

- A successful transfer debits the sender and credits the recipient.
- An overdraft refusal leaves both balances unchanged.
- Concurrent transfers conserve funds and cannot overdraw the sender.

## API

| Method | Path | JSON request body | Success response |
| --- | --- | --- | --- |
| POST | `/accounts` | None | `201` with `accountId`, `balancePaise` |
| POST | `/accounts/:accountId/deposits` | `{"amountPaise":100}` | `200` with `accountId`, `balancePaise` |
| POST | `/transfers` | `{"fromAccountId":"…","toAccountId":"…","amountPaise":35}` | `200` with `fromBalancePaise`, `toBalancePaise` |
| GET | `/accounts/:accountId/balance` | None | `200` with `accountId`, `balancePaise` |

Create two accounts, deposit 100 paise into the first, then transfer 35 paise using the two IDs. The balance endpoints will show 65 and 35 paise respectively.

Accounts start at zero. Amounts must be positive safe integers in paise, and each balance is capped at JavaScript's maximum safe integer. Errors use a JSON object with an `error` code. Invalid input returns `400`, missing accounts return `404`, and insufficient funds or a balance overflow returns `409`.

The service stores balances in memory in a single process. It validates both balances before writing either, and it completes the balance updates synchronously. A restart clears all accounts, and repeating a successful deposit or transfer applies it again.

## What I would change

I would store balances in SQLite and use a single database transaction for both sides of a transfer so that balances survive restarts.
