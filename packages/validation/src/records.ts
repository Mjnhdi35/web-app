/**
 * One schema for each record of the system tables (ADR 0026). `bootstrap.json` of the core
 * stays the model the database is made from; a test there holds the two equal. A column that
 * may be empty is also accepted when left out, as the records of that file are written.
 */
import { meanings } from './column-meanings.ts';
import * as z from 'zod';
import { autoValues, columnTypes, formats, widgets } from './field-values.ts';

const id = z.int();
const text = z.string();
const time = z.iso.datetime({ offset: true });
const json = z.unknown();
/** A name of a table, field or relation. */
export const recordName = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);

const size = z.int().min(0);
/** What only some types have, kept in `sys_fields.options`; an absent key is not set. */
export const fieldOptions = z.strictObject({
  length: size.optional(),
  precision: size.optional(),
  scale: size.optional(),
  default: z.unknown().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  format: z.enum(formats).optional(),
  choices: z.array(z.string()).min(1).optional(),
  label: z.string().optional(),
  widget: z.enum(widgets).optional(),
  auto: z.enum(autoValues).optional(),
  meaning: z.enum(meanings).optional(),
});

/** What identifies a record: a number the database counts up, or a UUID anyone can make. */
export const idTypes = ['integer', 'uuid'] as const;
export const onDeleteActions = ['cascade', 'restrict', 'set_null', 'no_action'] as const;
export const changeStatuses = ['planned', 'applying', 'applied', 'failed'] as const;
export const stepCosts = ['instant', 'scan', 'rewrite'] as const;
export const permissionActions = ['read', 'create', 'update', 'delete'] as const;
export const endpointMethods = ['get', 'post', 'patch', 'delete'] as const;

// A developer may add columns to the two, so other keys are kept.
const tableRecord = z.object({
  id,
  name: recordName,
  description: text.nullish(),
  version: z.int(),
  is_system: z.boolean(),
  created_at: time.nullish(),
  updated_at: time.nullish(),
  label: text.nullish(),
  display_field_id: id.nullish(),
  // Empty for the system tables and for tables older than the choice: a number.
  id_type: z.enum(idTypes).nullish(),
});

export const sysTable = tableRecord.loose();

const fieldRecord = z.object({
  id,
  table_id: id,
  name: recordName,
  position: z.int(),
  type: z.enum(columnTypes, { error: 'unknown type' }),
  is_nullable: z.boolean({ error: 'is_nullable must be a boolean' }),
  is_unique: z.boolean(),
  is_indexed: z.boolean(),
  is_system: z.boolean(),
  is_hidden: z.boolean(),
  description: text.nullish(),
  options: fieldOptions,
});

export const sysField = fieldRecord.loose();

export const sysRelation = z.object({
  id,
  field_id: id,
  target_table_id: id,
  name: recordName.nullish(),
  reverse_name: recordName.nullish(),
  on_delete: z.enum(onDeleteActions),
});

export const sysManyToMany = z.object({
  id,
  source_relation_id: id,
  target_relation_id: id,
  name: recordName,
});

export const sysIndex = z.object({ id, table_id: id, is_unique: z.boolean() });

export const sysIndexField = z.object({
  id,
  index_id: id,
  field_id: id.nullish(),
  position: z.int(),
  descending: z.boolean(),
});

export const sysCheck = z.object({ id, table_id: id, condition: json });

export const sysSchemaChange = z.object({
  id,
  actor_id: id.nullish(),
  base_change_id: id.nullish(),
  request: json,
  status: z.enum(changeStatuses),
  error: text.nullish(),
  created_at: time,
  finished_at: time.nullish(),
});

export const sysSchemaChangeStep = z.object({
  id,
  change_id: id,
  position: z.int(),
  operation: json,
  cost: z.enum(stepCosts),
  loses_data: z.boolean(),
  status: z.enum(changeStatuses),
  error: text.nullish(),
});

export const sysRole = z.object({
  id,
  name: text,
  description: text.nullish(),
  is_administrator: z.boolean(),
  created_at: time.nullish(),
  updated_at: time.nullish(),
});

/** Developers add fields to this table, so other keys are kept. */
export const sysUser = z.looseObject({
  id,
  email: text,
  password_hash: text,
  is_disabled: z.boolean(),
  role_id: id.nullish(),
  created_at: time.nullish(),
  updated_at: time.nullish(),
});

export const sysSession = z.object({ id, user_id: id, token_digest: text, expires_at: time });

export const sysSignInAttempt = z.object({
  id,
  user_id: id,
  address: text,
  failures: z.int(),
  until: time,
});

export const sysWriteKey = z.object({
  id,
  key_digest: text,
  request_digest: text,
  record_ids: z.array(z.union([z.int(), z.string()])),
  created_at: time,
});

export const jobStates = ['waiting', 'running', 'done', 'failed'] as const;

export const sysJob = z.object({
  id,
  kind: text,
  input: json,
  state: z.enum(jobStates),
  attempts: z.int(),
  due_at: time.nullish(),
  once_key: text.nullish(),
  last_error: text.nullish(),
  created_at: time,
  ended_at: time.nullish(),
});

export const sysMeta = z.object({ id, revision: z.int() });

export const sysApiToken = z.object({
  id,
  user_id: id,
  name: text,
  token_digest: text,
  expires_at: time.nullish(),
  created_at: time.nullish(),
  updated_at: time.nullish(),
});

export const sysPermission = z.object({
  id,
  role_id: id,
  table_id: id,
  action: z.enum(permissionActions),
  filter: json.nullish(),
  all_fields: z.boolean(),
});

export const sysPermissionField = z.object({ id, permission_id: id, field_id: id });

export const sysEndpoint = z.object({
  id,
  name: text,
  table_id: id,
  description: text.nullish(),
  created_at: time.nullish(),
  updated_at: time.nullish(),
});

export const sysEndpointMethod = z.object({
  id,
  endpoint_id: id,
  method: z.enum(endpointMethods),
  is_public: z.boolean(),
  filter: json.nullish(),
});

export const sysEndpointField = z.object({ id, endpoint_method_id: id, field_id: id });

export const sysEndpointRole = z.object({ id, endpoint_method_id: id, role_id: id });

export const systemRecords = {
  sys_tables: sysTable,
  sys_fields: sysField,
  sys_relations: sysRelation,
  sys_many_to_many: sysManyToMany,
  sys_indexes: sysIndex,
  sys_index_fields: sysIndexField,
  sys_checks: sysCheck,
  sys_schema_changes: sysSchemaChange,
  sys_schema_change_steps: sysSchemaChangeStep,
  sys_roles: sysRole,
  sys_users: sysUser,
  sys_sessions: sysSession,
  sys_api_tokens: sysApiToken,
  sys_permissions: sysPermission,
  sys_permission_fields: sysPermissionField,
  sys_endpoints: sysEndpoint,
  sys_endpoint_methods: sysEndpointMethod,
  sys_endpoint_fields: sysEndpointField,
  sys_endpoint_roles: sysEndpointRole,
  sys_sign_in_attempts: sysSignInAttempt,
  sys_write_keys: sysWriteKey,
  sys_jobs: sysJob,
  sys_meta: sysMeta,
} as const;

// The columns every database has, without those a developer added.
export type SysTable = z.output<typeof tableRecord>;
export type SysField = z.output<typeof fieldRecord>;
export type SysRelation = z.output<typeof sysRelation>;
export type SysManyToMany = z.output<typeof sysManyToMany>;
export type SysIndex = z.output<typeof sysIndex>;
export type SysIndexField = z.output<typeof sysIndexField>;
export type SysCheck = z.output<typeof sysCheck>;
export type SysSchemaChange = z.output<typeof sysSchemaChange>;
export type SysSchemaChangeStep = z.output<typeof sysSchemaChangeStep>;
export type SysRole = z.output<typeof sysRole>;
export type SysUser = z.output<typeof sysUser>;
export type SysSession = z.output<typeof sysSession>;
export type SysSignInAttempt = z.output<typeof sysSignInAttempt>;
export type SysApiToken = z.output<typeof sysApiToken>;
export type SysPermission = z.output<typeof sysPermission>;
export type SysPermissionField = z.output<typeof sysPermissionField>;
export type SysEndpoint = z.output<typeof sysEndpoint>;
export type SysEndpointMethod = z.output<typeof sysEndpointMethod>;
export type SysEndpointField = z.output<typeof sysEndpointField>;
export type SysEndpointRole = z.output<typeof sysEndpointRole>;
