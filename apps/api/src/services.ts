/** The one place that knows how the services are put together. */
import type { Adapter } from '@web-app/database';
import { createDefinitionCache, type DefinitionCache } from '@web-app/metadata';
import { AccessCheck, RoleService } from '@web-app/access';
import { RecordService, type Registry, type WriteHooks } from '@web-app/records';
import { type AuthOptions, AuthService, UsersModel } from '@web-app/identity';
import { EndpointService } from '@web-app/endpoints';
import { ChangeService, DefinitionService } from '@web-app/schema-change';
import { createWorker, JobQueue, type Worker } from '@web-app/jobs';
import { Kernel, type Module } from '@web-app/kernel';
import { asClass, asFunction, asValue, createContainer, InjectionMode } from 'awilix';
import { databaseModule, type DatabaseOptions, modelsModule } from './modules.ts';

interface Cradle {
  readonly adapter: Adapter;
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
  /** Does the jobs in this process, once started. */
  worker(log: (line: string) => void): Worker;
  /** Refuses a database that is away or lags behind. */
  start(): Promise<void>;
  /** Closes the adapter. */
  close(): Promise<void>;
}

export interface ServiceOptions extends AuthOptions, DatabaseOptions {
  /** What this installation adds: model classes and hooks. */
  readonly modules?: readonly Module[];
}

export function createServices(
  adapter: Adapter,
  options: ServiceOptions = { sessionDays: 7 },
): Services {
  const kernel = new Kernel();
  const container = createContainer<Cradle>({ injectionMode: InjectionMode.PROXY, strict: true });
  container.register({
    adapter: asValue(adapter),
    definitions: asFunction(({ adapter }: Cradle) => createDefinitionCache(adapter)).singleton(),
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
    worker: (log) => createWorker(cradle.adapter, cradle.definitions, log),
    start: () => kernel.start(),
    close: () => kernel.stop(),
  };
}
