/** The one place that knows how the services are put together. */
import {
  AccessCheck,
  AuthService,
  ChangeService,
  createDefinitionCache,
  DefinitionService,
  RecordService,
  RoleService,
  UserService,
  type Adapter,
  type AuthOptions,
  type DefinitionCache,
  type WriteHooks,
} from '@web-app/core';
import { asClass, asFunction, asValue, createContainer, InjectionMode } from 'awilix';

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
  readonly userService: UserService;
  readonly roleService: RoleService;
}

export interface Services {
  readonly definitions: DefinitionService;
  readonly changes: ChangeService;
  readonly records: RecordService;
  readonly auth: AuthService;
  readonly users: UserService;
  readonly roles: RoleService;
  /** Closes the adapter. */
  close(): Promise<void>;
}

export function createServices(
  adapter: Adapter,
  options: AuthOptions = { sessionDays: 7 },
): Services {
  const container = createContainer<Cradle>({ injectionMode: InjectionMode.PROXY, strict: true });
  container.register({
    adapter: asFunction(() => adapter)
      .singleton()
      .disposer((own) => own.close()),
    definitions: asFunction(({ adapter }: Cradle) => createDefinitionCache(adapter)).singleton(),
    access: asClass(AccessCheck).singleton(),
    authOptions: asValue(options),
    hooks: asValue({}),
    definitionService: asClass(DefinitionService).singleton(),
    changeService: asClass(ChangeService).singleton(),
    recordService: asClass(RecordService).singleton(),
    authService: asClass(AuthService).singleton(),
    userService: asClass(UserService).singleton(),
    roleService: asClass(RoleService).singleton(),
  });
  // Resolved now, so that a missing registration stops the start and not a later request.
  const { cradle } = container;
  return {
    definitions: cradle.definitionService,
    changes: cradle.changeService,
    records: cradle.recordService,
    auth: cradle.authService,
    users: cradle.userService,
    roles: cradle.roleService,
    close: () => container.dispose(),
  };
}
