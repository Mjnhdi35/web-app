# 0023: Redis for cache and pub/sub

Status: Proposed (2026-12-30). Design: [0010](../design/0010-redis-cache-pubsub.md).

## Context

The owner considers the MVP done and asked to optimise further and to add Redis as cache and pub/sub. The API may run apart from its frontends and, later, as more than one instance.

## Decision

- Redis is optional and holds only what may be lost. PostgreSQL stays the authority for data, metadata, sessions and permissions.
- Only answers of anonymous reads of public endpoints are cached, keyed by the metadata revision (ADR 0022) and a version of the table.
- Pub/sub carries notice of change between API instances. No correctness depends on a message.
- `core` defines `Cache` and `Bus`; `@web-app/adapter-redis` is the only importer of a Redis client.
- Valkey is the server used in development and CI.

## Consequences

- A cached public read costs one database query for the revision.
- A cached answer can be stale for at most the time to live when an invalidation is lost.
- One more service to run for those who want it, and in CI.
- A new dependency, which needs the owner's approval when it is added.
