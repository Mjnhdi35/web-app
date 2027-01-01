# 0033. Wrong passwords are counted for a user and an address together

- Status: Accepted as part of lot 7 of [plan 0019](../plans/0019-whole-project-in-lots.md), which the owner approved on 2027-01-01. The numbers and the settings are a proposal made while building it
- Date: 2027-01-02
- Changes [ADR 0006](0006-users-sessions-tokens.md), section "Guessing"

## Context

Ten wrong passwords locked the account for 15 minutes, for everybody. Whoever knew an email address could keep its owner out (open case P5). Lot 7 is done when a stranger cannot lock out an account.

## Decision

- `sys_sign_in_attempts` counts for one user and one address. After 10 failures with less than 15 minutes between them, that address is refused for that user for 15 minutes. Other addresses go on. A right password deletes the count.
- The answer stays the same for an unknown email, a wrong password and a refused address.
- The count stays in the database, so it holds with several processes. Counts that are over are deleted when a new one starts.
- For IPv6 the first 64 bits count, because one visitor holds all addresses behind them.
- `TRUSTED_PROXIES` names the proxies whose `X-Forwarded-For` is believed; nobody is when it is unset. `BEHIND_PROXY=true` makes the admin pass the address on.
- Migration 010 drops `failed_sign_ins` and `locked_until` from `sys_users`.

## Not chosen

- A limit for the whole account beside it: it brings the lock-out back for whoever has more addresses.
- A limit for the whole address: without a trusted proxy everybody in the admin shares one, and one stranger would stop them all.

## Consequences

- Many addresses together may each guess 10 passwords in 15 minutes. Long passwords are the defence until there is a second factor.
- One address may try 10 passwords on each of many accounts.
- Without the two settings everybody who signs in through the admin has the address of the admin app, so a stranger there can still block a user there. Lot 7c sets both for one address.
- The address of a person is stored after a wrong password, until it is no longer needed.
