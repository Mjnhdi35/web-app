# 0003. Headless CMS: models and features of Directus, Strapi and others

Read on 2026-12-29 from public documentation and public pages. No competitor source code was opened. Pages were read through a summarising fetch tool; rows marked _excerpt_ come from search results only. Nothing here is approved.

## Question

What do headless CMS products model and offer, and what is this project missing if it is to be like them? It serves the choice of the next phases.

## 1. Terms

| Term            | Meaning                                                                         |
| --------------- | ------------------------------------------------------------------------------- |
| CMS             | A system where people create, organise and publish content without writing code |
| Traditional CMS | Stores content and renders the pages itself                                     |
| Decoupled CMS   | Front end and back end are apart; a built-in front end is still optional        |
| Headless CMS    | Content only, delivered as data through an API; any web, mobile or other client |

Sources (_excerpt_, mostly vendor pages): [Sanity](https://www.sanity.io/headless-vs-traditional-cms), [Contentful](https://contentful.com/blog/headless-cms-benefits-versus-traditional-cms/), [Wikipedia](https://en.wikipedia.org/wiki/Headless_content_management_system). Sources differ on whether headless is a kind of decoupled.

Directus calls itself a backend over your database ([overview](https://directus.com/docs/getting-started/overview)); Strapi is a CMS with a content-type builder and a content manager ([introduction](https://docs.strapi.io/cms/intro)).

## 2. The shared model

| Concept          | Directus                | Strapi                    | Contentful         | Here                          |
| ---------------- | ----------------------- | ------------------------- | ------------------ | ----------------------------- |
| Type of content  | Collection              | Collection type           | Content type       | Table (collection)            |
| One-record type  | Singleton toggle        | Single type               | Not seen           | None                          |
| Attribute        | Field                   | Attribute                 | Field              | Field                         |
| Record           | Item                    | Document (`documentId`)   | Entry              | Record                        |
| Reusable group   | Not seen                | Component                 | Not seen           | None                          |
| Free-form blocks | Many to Any             | Dynamic zone              | Array of links     | None                          |
| Binary file      | File                    | Media                     | Asset              | None                          |
| Isolated copy    | Not checked             | Not checked               | Space, environment | One database per installation |
| Language         | Translations (junction) | Locale per type and field | Locale             | None                          |

## 3. Directus

### Model

- A collection is a real table plus metadata kept in `directus_*` system tables; removing those leaves ordinary tables. Existing tables are introspected; composite keys and views are not supported. Keys: integer, big integer, UUID or a typed string. ([collections](https://directus.com/docs/guides/data-model/collections))
- Collection options: note, icon, colour, display template, hidden, singleton, translated names, archive field, manual sort field, revision and activity tracking, content versioning, preview URL. ([collections](https://directus.com/docs/guides/data-model/collections))
- Field types: string, text, UUID, hash, integer, big integer, float, decimal, boolean, timestamp, datetime, date, time, binary, JSON, CSV, geometry, and alias (no column). Each field has schema settings, interface (editor widget), display, validation and conditions. Flags fill creator and time values, mask or encrypt. ([fields](https://directus.com/docs/guides/data-model/fields))
- Relations: many-to-one, one-to-many, many-to-many, many-to-any, translations. ([relationships](https://directus.com/docs/guides/data-model/relationships))

### Features

| Area       | What it offers                                                                                                             | Source                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| API        | REST, GraphQL, SDK, realtime                                                                                               | [overview](https://directus.com/docs/getting-started/overview)                |
| Queries    | Fields, filter, search, sort, limit, offset, page, aggregate, group, nested query, alias, export, total counts (_excerpt_) | [query parameters](https://directus.com/docs/guides/connect/query-parameters) |
| Access     | Users, nested roles, additive policies, create/read/update/delete/share, row and field rules, presets, public role, IP     | [access control](https://directus.com/docs/guides/auth/access-control)        |
| Automation | Flows: triggers (event, webhook, schedule, other flow, manual) and chained operations (_excerpt_)                          | [flows](https://directus.io/docs/guides/automate/flows)                       |
| History    | Activity log, revisions, draft and named versions (_excerpt_)                                                              | [versioning](https://directus.com/docs/guides/content/content-versioning)     |
| Files      | Upload, storage adapters, image transformation by request (_excerpt_)                                                      | [features](https://directus.com/features)                                     |
| Realtime   | WebSocket and GraphQL subscriptions, off by default (_excerpt_)                                                            | [realtime](https://directus.com/docs/guides/realtime/subscriptions)           |
| Extensions | Interface and layout extensions, operations, endpoints, hooks, a marketplace (_excerpt_, old pages)                        | [keynote](https://directus.com/tv/leap-week/02-keynote)                       |
| Interface  | Data Studio: content, files, users, dashboards                                                                             | [overview](https://directus.com/docs/getting-started/overview)                |
| Hosting    | Cloud, or self-hosted with Docker                                                                                          | [overview](https://directus.com/docs/getting-started/overview)                |
| License    | MSCL-1.0-GPL: competing use is forbidden; GPL-3.0 after four years. Extra features need a paid key                         | [license](https://directus.com/license)                                       |

## 4. Strapi

### Model

- Content types are collection types or single types, defined in `schema.json` files. Components are reusable groups; dynamic zones are a mixed list of components. ([models](https://docs.strapi.io/cms/backend-customization/models))
- Field types: short and long text, blocks and Markdown rich text, numbers (integer, big integer, decimal, float), date, datetime, time, media, relation, boolean, JSON, email, password, enumeration, UID (slug), component, dynamic zone, custom. Settings include required, unique, private, localised, and show-on-condition. ([builder](https://docs.strapi.io/cms/features/content-type-builder))
- Relations: one-way, one-to-one, one-to-many, many-to-one, many-to-many, many-way. ([builder](https://docs.strapi.io/cms/features/content-type-builder))
- The content-type builder works in development only; deleting a type keeps its data in the database. ([builder](https://docs.strapi.io/cms/features/content-type-builder))

### Features

| Area            | What it offers                                                                                         | Source                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| REST            | Five routes per collection type; `data`, `meta` (with total) and `error`                               | [REST](https://docs.strapi.io/cms/api/rest)                                    |
| Queries         | Filters, text search, sort, fields, populate, pagination, locale, draft or published                   | [parameters](https://docs.strapi.io/cms/api/rest/parameters)                   |
| Other API       | GraphQL                                                                                                | [API](https://docs.strapi.io/cms/api/content-api)                              |
| End users       | Public and authenticated roles, more roles, JWT, refresh, providers, email confirmation, reset, limits | [users and permissions](https://docs.strapi.io/cms/features/users-permissions) |
| Administrators  | Separate accounts with roles                                                                           | [RBAC](https://docs.strapi.io/cms/features/rbac)                               |
| API tokens      | Read-only, full or custom; 7, 30, 90 days or unlimited                                                 | [tokens](https://docs.strapi.io/cms/features/api-tokens)                       |
| Draft & publish | Per type: draft, published, modified; bulk publish                                                     | [draft and publish](https://docs.strapi.io/cms/features/draft-and-publish)     |
| Localisation    | Per type and field                                                                                     | [i18n](https://docs.strapi.io/cms/features/internationalization)               |
| Media           | Folders, crop, image sizes; local, S3, Cloudinary; signed URLs                                         | [media library](https://docs.strapi.io/cms/features/media-library)             |
| Events          | Lifecycle hooks; webhooks for entry and media events                                                   | [webhooks](https://docs.strapi.io/cms/backend-customization/webhooks)          |
| Data transfer   | Command-line export, import and transfer between instances                                             | [data management](https://docs.strapi.io/cms/features/data-management)         |
| Paid            | Content history, releases (scheduled publishing), SSO, audit logs, review workflows                    | [features](https://docs.strapi.io/cms/features)                                |
| License         | Community edition is MIT; paid plans add features                                                      | [pricing](https://strapi.io/pricing-self-hosted)                               |

## 5. Others

| Product    | What differs                                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contentful | Hosted. Content types (up to 50 fields), entries, assets, links; separate delivery, preview and management APIs ([data model](https://www.contentful.com/developers/docs/concepts/data-model/))                          |
| Sanity     | Schemas written in code with conditions and validation ([schema types](https://www.sanity.io/docs/studio/schema-types)). Hosted data store (third party, _excerpt_)                                                      |
| Payload    | Collections, globals, fields, hooks and access rules in code; local, REST and GraphQL APIs; PostgreSQL, SQLite, MongoDB ([concepts](https://payloadcms.com/docs/getting-started/concepts)). MIT (third party, unchecked) |
| Keystone   | Schema in code generates GraphQL and an admin interface; MIT (third party, _excerpt_)                                                                                                                                    |
| Ghost      | Publishing platform; MIT (third party, _excerpt_)                                                                                                                                                                        |

## 6. Gap against this project

Checked by reading the code and README, not by a run. Updated the same day for pull request 34.

| Area          | Here today                                                                            | Missing                                                                 |
| ------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Modelling     | Tables, fields, unique, check, index, relations, many-to-many, at run time, previewed | Singletons, components, blocks, many-to-any                             |
| Field types   | Numbers with bounds, string, text, boolean, date, datetime, uuid, json                | Time, email, enumeration, slug; editor metadata; conditions             |
| System values | Integer `id`                                                                          | UUID keys, created and updated time and user                            |
| Queries       | Fields, filter (also through relations), text matching, total, sort, pages, include   | Full-text search, aggregation                                           |
| API           | REST for every table; schema plan and apply                                           | OpenAPI, GraphQL, SDK, CORS, realtime                                   |
| Access        | Users, sessions, machine tokens, one role per user, row and field rules               | Public access, several roles or policies, reset and confirm, SSO, limit |
| Content       | None                                                                                  | Draft and publish, versions, revisions, activity log, localisation      |
| Files         | None                                                                                  | Upload, storage adapter, image sizes                                    |
| Automation    | Hooks on writes, in code                                                              | Webhooks, flows, schedules, extensions                                  |
| Operations    | Auto-migrate, change history, Compose database                                        | Application image, readiness, definition export, data import and export |
| Interface     | None                                                                                  | Admin application                                                       |

What this project already does that the pages read for Strapi do not show: changing tables on a running server with a preview of what would be lost.

## 7. Proposal

Proposed by the agent. Reaching the products above is years of their work; "like them" should mean the same core concepts, added in this order.

| #   | Phase                                                                        | Why here                                    | Needs first       |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------- | ----------------- |
| 1   | CORS (text filters and total count were added the same day, pull request 34) | A browser client on another origin needs it | -                 |
| 2   | Created and updated time and user; enumeration, email, slug, time            | Every content type uses them; cheap now     | ADR, migration    |
| 3   | Public read                                                                  | A headless CMS serves a public website      | ADR 0014 accepted |
| 4   | OpenAPI from the stored definitions                                          | Clients and a later interface read it       | -                 |
| 5   | Files: upload, metadata, storage adapter, access                             | Content needs images                        | ADR               |
| 6   | Draft and publish, then revisions                                            | What separates a CMS from a database API    | ADR               |
| 7   | Events and webhooks                                                          | Rebuilding a site on publish                | ADR               |
| 8   | Admin application                                                            | Without it editors cannot use the product   | Own plan          |
| 9   | Localisation, singletons, components and blocks                              | Larger model changes; wait for a real need  | ADR each          |

An application image and `/ready` (plan 0010, S1) can go before phase 1. GraphQL, flows, realtime, dashboards, a marketplace and a second database stay later.

Model additions this implies, as sketches for the designer role, not a design:

| Addition       | Possible shape                                                              |
| -------------- | --------------------------------------------------------------------------- |
| Field metadata | Columns or a table beside `sys_fields`: label, help, widget, options        |
| Files          | `sys_files`: storage, key, name, type, size; a field type that refers to it |
| Draft state    | A flag per table; a status column or a separate draft store                 |
| Revisions      | `sys_revisions`: table, record id, data, user, time                         |
| Webhooks       | `sys_webhooks` and an outbox written in the same transaction                |
| Localisation   | A translation table per localised table, as ordinary tables (N9)            |

## 8. Decisions for the owner

1. [Plan 0010](../plans/0010-mvp.md) recommended a small backend with safe schema changes rather than matching features. Being "like Directus and Strapi" is its option A. Which holds?
2. Backend only until the phases are done, or an admin application earlier?
3. Which comes first: serving websites (phases 3, 5, 6) or serving application backends (phases 1, 2, 4)?

## Legal

Features and concepts were summarised in our own words. Code, schema files, interface text, names and marks of these products must not be copied (`.claude/rules/legal.md`). Patents and trademarks were not checked.

## Not checked

- No product was installed or run; performance was not compared.
- Directus files, flows, realtime, extensions and dashboards rest on search excerpts.
- Strapi GraphQL, preview and custom routes were not opened.
- Keystone and Ghost documentation was not opened; Supabase, Appwrite and PocketBase were left out (users are compared in an earlier report, in Git history).
- Whether our filter and field rules cover every case these products cover.
