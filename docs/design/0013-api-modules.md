# 0013: The API as modules, in the manner of NestJS

Status: Proposed (2026-12-30).

## 1. Requirement

The owner, 2026-12-30: "Ở api nên viết như module giống nestjs á, naming file cũng vậy." (The API should be written as modules like NestJS, file naming too.)

It is the shape and the names that are taken. NestJS itself is not added: Express and `awilix` stay ([0012](0012-startup-to-request.md), section 3.5). Its decorators cannot be used, because Node runs the source by stripping types, so a module and a controller say in code what a decorator would.

## 2. Contract

```ts
/** Who may call every route of a controller. It has no default. */
export type Guard = 'open' | 'optional' | 'user' | 'administrator';

export interface Controller {
  readonly path: string;
  readonly guard: Guard;
  /** The largest body read, after the guard has let the caller through; none without it. */
  readonly bodyLimit?: string;
  routes(router: ControllerRouter): void;
}

export interface ApiModule {
  readonly name: string;
  readonly imports?: readonly ApiModule[];
  /** `awilix` registrations: services, repositories and controllers. */
  readonly providers: Providers;
  readonly controllers: readonly (keyof Cradle)[];
}
```

- `ControllerRouter` hands each handler the caller as an argument: `Caller` behind `user` and `administrator`, `Caller | undefined` behind `optional`, nothing behind `open`. A handler cannot read a caller that was not checked. Today `callerOf` answers administrator when there is none.
- `app.factory.ts` mounts controllers by guard, so the order of the modules cannot open a route.
- Answers stay as they are: without a token an unknown path is 401; a user who is no administrator gets 403 outside `/data`.
- `ApiModule` is the composition of the HTTP layer. The `Module` of the core kernel stays what it is, a part with a start and a stop.

## 3. Files

`<name>.<kind>.ts`, in kebab case. Kinds: `module`, `controller`, `service`, `repository`, `guard`, `middleware`, `filter`, `pipe`, `dto`, `config`, `spec`.

```
apps/api/src/
  main.ts
  app.module.ts          the list of modules
  app.factory.ts         builds Express from them
  common/
    api-module.ts        the contract of section 2
    guards/              authentication.guard.ts
    middleware/          cors.middleware.ts  request-log.middleware.ts  body-check.middleware.ts
    filters/             http-error.filter.ts
    pipes/               id.pipe.ts
    shutdown.ts
  config/                app.config.ts
  database/              database.module.ts
  modules/
    health/              health.module.ts  health.controller.ts
    auth/                auth.module.ts  auth.controller.ts
    users/               users.module.ts  users.controller.ts
    roles/               roles.module.ts  roles.controller.ts
    schema/              schema.module.ts  schema.controller.ts  schema.dto.ts
    data/                data.module.ts  data.controller.ts  data.dto.ts
    endpoints/           endpoints.module.ts  endpoints.controller.ts
                         public-endpoints.controller.ts  openapi.service.ts
  commands/              migrate.command.ts  benchmark.command.ts
```

- Business rules stay in `@web-app/core` (ADR 0005). A module of the API registers those classes as its providers; it gets a `.service.ts` of its own only for what belongs to HTTP, such as the OpenAPI document.
- Tests move next to what they test, as `*.spec.ts`; `e2e/` uses `*.e2e-spec.ts`. `vitest.config.ts`, `vitest.e2e.config.ts` and `vitest.source.config.ts` must find both endings, because the other packages keep `*.test.ts`. A check in the slice compares the number of tests before and after.

## 4. Slices

| Slice | Content                                                                   | Done when                                              |
| ----- | ------------------------------------------------------------------------- | ------------------------------------------------------ |
| A1    | Move and rename only, with `git mv`; test patterns                        | The same number of tests runs and passes               |
| A2    | Modules, controllers, guards, typed caller; `createApp` takes the modules | Existing HTTP tests pass with only their setup changed |

A2 is done together with S4 of 0012: both rewrite how the services are wired. A1 needs a green `verify` first, or a broken test cannot be told from a moved one.

## 5. Rejected

- Adding `@nestjs/*`: a framework and a build step for decorators, to get a layout.
- One module per route file with no contract: the names change and the order of `app.use` still decides who gets in.

## 6. Test ideas

- A controller without a guard does not compile.
- For each guard: no token, a wrong token, a user, an administrator.
- A module listed twice, or a provider name used by two modules, stops the start.

## 7. Not checked

- Whether `awilix` alone reports a name registered twice; the factory may have to.
