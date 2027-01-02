/** The names of the system tables, and of what the database makes from their records. */
export const TABLES = 'sys_tables';
export const FIELDS = 'sys_fields';
export const RELATIONS = 'sys_relations';
export const LINKS = 'sys_many_to_many';
export const INDEXES = 'sys_indexes';
export const INDEX_FIELDS = 'sys_index_fields';
export const CHECKS = 'sys_checks';
export const USERS = 'sys_users';
export const ROLES = 'sys_roles';
export const SESSIONS = 'sys_sessions';
export const WRITE_KEYS = 'sys_write_keys';
export const JOBS = 'sys_jobs';
export const META = 'sys_meta';
export const ATTEMPTS = 'sys_sign_in_attempts';
export const TOKENS = 'sys_api_tokens';
export const CHANGES = 'sys_schema_changes';
export const CHANGE_STEPS = 'sys_schema_change_steps';
export const PERMISSIONS = 'sys_permissions';
export const PERMISSION_FIELDS = 'sys_permission_fields';
export const ENDPOINTS = 'sys_endpoints';
export const ENDPOINT_METHODS = 'sys_endpoint_methods';
export const ENDPOINT_FIELDS = 'sys_endpoint_fields';
export const ENDPOINT_ROLES = 'sys_endpoint_roles';

/** The `id` column has no field record; a stored filter names it by this id. */
export const ID_FIELD = 0;

/**
 * Names of constraints and indexes come from the ids of the records that describe them, so
 * they are not stored, and no rename can make two collide.
 */
export const names = {
  primaryKey: (tableId: number) => `sys_t${String(tableId)}_pkey`,
  uniqueField: (fieldId: number) => `sys_f${String(fieldId)}_key`,
  indexedField: (fieldId: number) => `sys_f${String(fieldId)}_idx`,
  foreignKey: (relationId: number) => `sys_r${String(relationId)}_fkey`,
  check: (checkId: number) => `sys_c${String(checkId)}_check`,
  index: (indexId: number) => `sys_x${String(indexId)}`,
};
