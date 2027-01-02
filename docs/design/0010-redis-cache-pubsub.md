# 0010: Redis as cache and pub/sub

Status: Built (2027-01-02), as [ADR 0023](../adr/0023-redis-cache-pubsub.md) says. Where the two differ, the ADR holds: the contract of section 5 became `@web-app/cache` and `@web-app/notices`, and a version is asked for one table at a time.

## 1. Requirement

The owner, 2026-12-30: "Vẫn cần tối ưu hệ thống hơn nữa. Ta đã hoàn thành mục tiêu mvp rồi. Ta thêm redis làm cache và pubsub nữa" (the system still needs optimising; the MVP goal is done; add Redis as cache and pub/sub).

Everything below that goes past those words is a proposal.

## 2. Rules

- PostgreSQL stays the authority. Redis holds only what may be lost at any moment.
- Losing Redis, or a message, makes the system slower or a little stale. It never grants more.
- Sessions, tokens, permissions and the sign-in lock stay in the database.
- Redis is optional. Without `REDIS_URL` an in-process implementation serves one instance.

## 3. What is cached

Only the answer of an anonymous `GET /api/:name` and `GET /api/:name/:id`. It is the traffic a public site produces, and it holds nothing that depends on who asks. A request with a token is never cached.

Flow of an anonymous read:

1. `identify` reads the metadata revision from the database (0009). One query.
2. The endpoint and its public grant come from the compiled metadata.
3. The data version of the endpoint's table comes from the cache.
4. The answer is looked up under revision, version, endpoint and arguments. A hit returns it.
5. A miss reads the database, then stores the answer.

A change of permissions, fields or endpoints raises the revision, so old answers are not found again. No deletion by pattern is needed.

The version is read before the data. A write that lands in between leaves the answer under the old version, which the next request no longer asks for.

### 3.1 Data versions

A version is a random token per table, replaced after a commit that changed the table. A token is used, not a counter: an evicted counter would start again and bring old answers back.

A write replaces the version of its table and of every table the database may change with it (`cascade` or `set null` on a foreign key, followed transitively). The compiled metadata gives that set.

Staleness is bounded by the time to live. It happens when the API stops between the commit and the replacement, when Redis is unreachable at that moment, or when the database is edited by hand.

## 4. Pub/sub

With the revision read on every request, no correctness depends on a message. Pub/sub carries notice of change between API instances.

Proposed consumer: `GET /changes`, a server-sent event stream, so a frontend deployed on its own learns that content changed without polling.

- An event is `{ "endpoint": "<name>" }`. No record, no id, no table name.
- Only endpoints whose `get` is public at the moment of sending are named.
- No replay. A client that reconnects reads again.
- A comment line every 30 s keeps the connection open. At most 1000 streams per instance, then 503.
- Shutdown ends the streams first, or the server would wait for them until it times out.

The write that commits on one instance publishes; every instance, the publisher included, receives and writes to its own streams.

`/site` stops using `'use cache'`: the API cache is correct after a write and the page cache of Next.js is not. `web` gets no Redis connection, which keeps ADR 0019 (a frontend uses only the public API).

## 5. Contract

In `@web-app/core`, `ports/`:

```ts
export interface Cache {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** The token of each name; a name without one is given one. */
  versions(names: readonly string[]): Promise<readonly string[]>;
  renew(names: readonly string[]): Promise<void>;
}

export interface Change {
  readonly tables: readonly string[];
}

export interface Bus {
  publish(change: Change): Promise<void>;
  /** Answers how to stop listening. */
  subscribe(listener: (change: Change) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}
```

- `core` holds the in-process implementations.
- A new package `@web-app/adapter-redis` holds the Redis ones and is the only importer of a Redis client. Lint refuses the import elsewhere.
- A `Cache` method never throws for an unreachable server: `get` answers `undefined`, `versions` answers new tokens (a miss), `set` and `renew` do nothing and the failure is logged, at most once a minute.
- A message from the channel is data from outside the process: it is parsed with a schema and dropped when it does not fit.

## 6. Names, limits, configuration

| Name                       | Value                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `REDIS_URL`                | `redis://` or `rediss://`; optional; never logged                                    |
| `CACHE_TTL_SECONDS`        | 1 to 3600, default 60                                                                |
| Key of an answer           | `wa:answer:<revision>:<version>:<endpoint>:list:<limit>:<offset>` or `...:item:<id>` |
| Key of a version           | `wa:version:<table>`                                                                 |
| Channel                    | `wa:changes`                                                                         |
| Largest cached answer      | 256 KB; a larger one is served and not stored                                        |
| Time for one Redis command | 100 ms, no queue while disconnected                                                  |

- Start: a `REDIS_URL` that cannot be reached stops the start, like the database. Later loss does not.
- `/ready` (plan 0014, M8) does not fail for Redis.
- Errors answered to clients do not change. A 404 is not cached.
- Two installations must not share one Redis database: the keys have a fixed prefix.

## 7. Server and client

The owner, 2026-12-30: "Vì tôi sẽ làm open source" (because I will make it open source). So the default server and every new package carry a permissive licence, and no user of the project is required to run Redis or Valkey.

- Server for development and the documentation: Valkey (BSD-3-Clause). Redis 8 is offered under RSALv2, SSPLv1 or AGPLv3, which needs the owner's decision (`.claude/rules/legal.md`). Both speak the same protocol, so an operator may run either.
- Client, proposed: `redis` (MIT, 6.4.0 on 2026-12-30). `ioredis` (MIT, 6.2.0) is the alternative. Their maintenance was not compared, and their dependencies were not licence-checked.
- `compose.yaml` gets a `valkey` service on `127.0.0.1:56379`, and CI the same service, because a skipped test fails `verify`.

## 8. Slices

| Slice | Content                                      | Done when                                                                                                         |
| ----- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| C1    | Ports, in-process cache, cached public reads | A second identical read reads only the revision; a write, a permission change and a cascade are each seen at once |
| C2    | `adapter-redis`, configuration, compose, CI  | The same tests pass against Valkey; with Valkey stopped, reads still answer                                       |
| C3    | `/site` without its page cache               | An edit in the admin shows on the next load                                                                       |
| C4    | Bus, `GET /changes`                          | Two instances: a write on one is announced by the other                                                           |

C1 gives the gain with no new dependency. Measure with `benchmark` before C1 and after C2.

## 9. Rejected

- Sessions or permissions in Redis: a missed deletion would keep a revoked user signed in.
- Holding the revision in memory and updating it by pub/sub: saves the one query, but a lost message would leave a withdrawn endpoint open.
- Deleting cached answers by pattern: scans the key space and races with readers.
- Pub/sub as the queue for webhooks (M7): a message with no listener is gone. Webhooks need a table in the database.
- `web` subscribing to Redis: ties both deployments to one server and goes against ADR 0019.

## 10. Test ideas

- Cache: hit, miss, expiry, an answer over 256 KB, an unreachable server.
- Invalidation: create, update, delete, a cascade across two tables, an endpoint made private, a field removed from an endpoint.
- A request with a token neither reads nor fills the cache.
- Stream: a private endpoint is never named; a malformed message is dropped; shutdown with an open stream ends in time.

## 11. Not checked

- No load was measured; the gain is counted from code.
- How `/site` must be restructured for Next.js once `'use cache'` is gone.
