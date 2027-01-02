/** The one place that knows how the services are put together. */
import { Answers, ChangedTables, watched } from '@web-app/answers';
import type { Cache } from '@web-app/cache';
import type { Adapter } from '@web-app/database';
import { createDefinitionCache, type DefinitionCache } from '@web-app/metadata';
import { AccessCheck, RoleService } from '@web-app/access';
import { RecordService, type Registry, type WriteHooks } from '@web-app/records';
import { type AuthOptions, AuthService, UsersModel } from '@web-app/identity';
import { EndpointService } from '@web-app/endpoints';
import { ChangeService, DefinitionService } from '@web-app/schema-change';
import { createWorker, JobQueue, type Worker } from '@web-app/jobs';
import { LocalNotices, type Notices } from '@web-app/notices';
import { Kernel, type Module } from '@web-app/kernel';
import { asClass, asFunction, asValue, createContainer, InjectionMode } from 'awilix';
import { databaseModule, type DatabaseOptions, modelsModule } from './modules.ts';

interface Cradle {
  readonly adapter: Adapter;
  readonly answers: Answers | undefined;
  readonly definitions: DefinitionCache;
  readonly access: AccessCheck;
  readonly authOptions: AuthOptions;
  readonly hooks: WriteHooks;
  readonly definitionService: DefinitionService;
  readonly changeService: ChangeService;
  readonly recordService: RecordService;
  readonly authService: AuthService;
  readonly usersModel: UsersModel;
  readonly registry: Registry;
  readonly roleService: RoleService;
  readonly endpointService: EndpointService;
  readonly jobQueue: JobQueue;
}

export interface Services {
  readonly definitions: DefinitionService;
  readonly changes: ChangeService;
  readonly records: RecordService;
  readonly auth: AuthService;
  readonly users: UsersModel;
  readonly roles: RoleService;
  readonly endpoints: EndpointService;
  readonly jobs: JobQueue;
  readonly notices: Notices;
  /** Does the jobs in this process, once started. */
  worker(log: (line: string) => void): Worker;
  /** Refuses a database that is away or lags behind. */
  start(): Promise<void>;
  /** Closes the adapter. */
  close(): Promise<void>;
}

/** Where public answers are kept, and for how many seconds at most (ADR 0023). */
export interface Keeping {
  readonly cache: Cache;
  readonly seconds: number;
}

export interface ServiceOptions extends AuthOptions, DatabaseOptions {
  /** Without it every public read asks the database. */
  readonly keeping?: Keeping | undefined;
  /** Where it is said which tables changed; within this process when nothing is given. */
  readonly notices?: Notices | undefined;
  /** What this installation adds: model classes and hooks. */
  readonly modules?: readonly Module[];
}

export function createServices(
  database: Adapter,
  options: ServiceOptions = { sessionDays: 7 },
): Services {
  const kernel = new Kernel();
  const definitions = createDefinitionCache(database);
  const answers = options.keeping && new Answers(options.keeping);
  const notices = options.notices ?? new LocalNotices();
  const changed = new ChangedTables(database, definitions);
  const adapter = watched(database, async (what) => {
    const tables = await changed.by(what);
    if (tables.length === 0) return;
    await answers?.forget(tables);
    await notices.tell(tables);
  });
  const container = createContainer<Cradle>({ injectionMode: InjectionMode.PROXY, strict: true });
  container.register({
    adapter: asValue(adapter),
    answers: asValue(answers),
    definitions: asValue(definitions),
    access: asClass(AccessCheck).singleton(),
    authOptions: asValue(options),
    hooks: asValue({}),
    definitionService: asClass(DefinitionService).singleton(),
    changeService: asClass(ChangeService).singleton(),
    recordService: asClass(RecordService).singleton(),
    authService: asClass(AuthService).singleton(),
    usersModel: asClass(UsersModel).singleton(),
    registry: asValue(kernel.registry),
    roleService: asClass(RoleService).singleton(),
    endpointService: asClass(EndpointService).singleton(),
    jobQueue: asFunction(
      ({ adapter, definitions }: Cradle) => new JobQueue({ adapter, definitions }),
    ).singleton(),
  });
  // Resolved now, so that a missing registration stops the start and not a later request.
  const { cradle } = container;
  kernel.use(databaseModule(cradle.adapter, options)).use(modelsModule(cradle.definitions));
  for (const module of options.modules ?? []) kernel.use(module);
  return {
    definitions: cradle.definitionService,
    changes: cradle.changeService,
    records: cradle.recordService,
    auth: cradle.authService,
    users: cradle.usersModel,
    roles: cradle.roleService,
    endpoints: cradle.endpointService,
    jobs: cradle.jobQueue,
    notices,
    worker: (log) => createWorker(cradle.adapter, cradle.definitions, log),
    start: () => kernel.start(),
    close: () => kernel.stop(),
  };
}
