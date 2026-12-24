# Platform comparison

Read on 2026-12-24, from documentation and public pages only. No code from these projects was read or copied. "Vendor or third party" marks a claim that is not from the project's own documentation.

## How users are modeled

| Platform   | Operators (run the backend) | End users (use the application)                                        | Machines                                    |
| ---------- | --------------------------- | ---------------------------------------------------------------------- | ------------------------------------------- |
| Directus   | `directus_users`            | The same collection; roles and policies separate them                  | A user can be a service                     |
| Strapi     | Administrator accounts      | A separate, extensible `User` type                                     | API tokens: read-only, full, custom; expiry |
| Payload    | An auth-enabled collection  | Any collection can be auth-enabled, so there can be several user types | Optional API key per user                   |
| PocketBase | `_superusers` collection    | Auth collections                                                       | Not checked                                 |
| Supabase   | Not checked                 | One record in the `auth` schema, several identities, anonymous users   | Not checked                                 |
| Hasura     | Not checked                 | Authentication by an external service; Hasura applies roles            | Not checked                                 |
| Appwrite   | Not checked                 | Users, grouped by teams and labels                                     | Not checked                                 |

Sources: [Directus users](https://directus.com/docs/guides/auth/creating-users), [Directus access control](https://directus.com/docs/guides/auth/access-control), [Strapi end users](https://docs.strapi.io/cms/features/users-permissions), [Strapi administrators](https://docs.strapi.io/cms/features/rbac), [Strapi API tokens](https://docs.strapi.io/cms/features/api-tokens), [Payload authentication](https://payloadcms.com/docs/authentication/overview), [PocketBase authentication](https://pocketbase.io/docs/authentication/), [Supabase users](https://supabase.com/docs/guides/auth/users), [Hasura authentication](https://hasura.io/docs/2.0/auth/overview/), [Appwrite authentication](https://appwrite.io/docs/products/auth).

## Strengths to learn, weaknesses to avoid

| Subject      | Learn                                                                                                                   | Avoid                                                                                                                                                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permissions  | Directus: users start with none, and policies only add                                                                  | Supabase: row level security is powerful and hard to learn (third party: [reviews](https://www.g2.com/products/supabase-supabase))                                                                  |
| User tables  | Strapi: administrators and end users are apart                                                                          | Supabase: a view over `auth.users` can expose every user ([advisors](https://supabase.com/docs/guides/monitoring-and-debugging/advisors.md))                                                        |
| Schema       | Payload: versioned migration files with `up` and `down` ([migrations](https://payloadcms.com/docs/database/migrations)) | Payload: push mode and migrations must not be mixed on one database. Strapi: sync purges undeclared tables (third party: [migration guide](https://roboto.vercel.app/migration/strapi-to-directus)) |
| Environments | Snapshot and apply                                                                                                      | Directus: promoting a schema takes extra steps ([community thread](https://community.directus.io/t/feedback-on-schema-migration-sync-strategy/424))                                                 |
| Operations   | PocketBase: one small program ([FAQ](https://pocketbase.io/faq/))                                                       | PocketBase: one server only, SQLite only                                                                                                                                                            |
| Ownership    | Open source that runs on standard databases                                                                             | Hosted SaaS keeps the data and may use its own query language (third party: [comparison](https://www.buildwithmatija.com/blog/cms-vendor-lock-in-sanity-payload-2026))                              |
| Sessions     | Payload: server-side sessions can be revoked                                                                            | Stateless tokens stay valid until they expire, even after a password change                                                                                                                         |

## Definitions, queries and limits

| Platform  | What it does                                                                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Directus  | Definitions in `directus_collections`, `directus_fields`, `directus_relations`; records in ordinary tables; no composite keys ([collections](https://directus.com/docs/guides/data-model/collections)) |
| Directus  | Configurable limits on body size, relation depth, batch size and filter size ([limits](https://directus.com/docs/configuration/security-limits))                                                       |
| Strapi    | REST filters, sort, field selection, pagination and relation loading ([parameters](https://docs.strapi.io/cms/api/rest/parameters))                                                                    |
| PostgREST | Rich filter operators, ordering, bulk insert and upsert; warns that an unfiltered update or delete hits every row ([reference](https://docs.postgrest.org/en/latest/references/api/tables_views.html)) |

Learn: ordinary tables, limits that can be configured, one filter language. Avoid: an unfiltered write, unlimited depth.

## Not covered

Pricing, performance, admin interfaces and file storage were not compared. Appwrite and Hasura were read only at overview level.
