# 0023: Redis for cache and pub/sub

- Status: Accepted
- Date: 2026-12-30, accepted 2027-01-02
- Design: [0010](../design/0010-redis-cache-pubsub.md)

## Context

The owner considers the MVP done and asked to optimise further and to add Redis as cache and pub/sub. The API may run apart from its frontends and as more than one instance. Asked on 2027-01-02 to approve this and [0022](0022-metadata-revision.md), the owner answered: "ok commit rồi tiếp" (ok, commit, then go on).

## Decision

- Redis is optional and holds only what may be lost. PostgreSQL stays the authority for data, metadata, sessions and permissions.
- Only answers of anonymous reads of public endpoints are kept, under the metadata revision (ADR 0022) and a version of their table. Nothing is kept for an endpoint whose table has a model class of the owner's own code.
- The adapter of the database is wrapped once, so that every committed write says which tables it changed, those included that a foreign key changes. No service has to remember it.
- Pub/sub carries that notice between API processes, and `GET /changes` passes it on to pages that listen. It names public endpoints and nothing else. No correctness depends on a notice.
- `@web-app/cache` and `@web-app/notices` hold the contracts and a version for one process. `@web-app/adapter-redis` is the only importer of a Redis client, `@redis/client` (MIT, no dependencies of its own).
- Valkey (BSD-3-Clause) is the server used in development and CI.

## Consequences

- A kept public read costs one database query, for the revision.
- With `REDIS_URL`, an answer can be older than the data only when a renewal is lost, and then for `CACHE_TTL_SECONDS` at most.
- Several processes without `REDIS_URL` do not hear of each other's writes: each may show public content up to `CACHE_TTL_SECONDS` old. `CACHE_TTL_SECONDS=0` keeps nothing.
- Data changed by hand in the database shows after the same time.
- Two installations, or a database that was replaced, must not meet in one Redis database: the keys have a fixed prefix.
- One more service to run for those who want it, and in CI.
