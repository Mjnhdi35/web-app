import type { Knex } from 'knex';

interface Column {
  readonly table: string;
  readonly name: string;
  readonly type: 'integer' | 'string' | 'datetime';
  readonly length?: number;
}

function sqlType({ type, length }: Column): string {
  switch (type) {
    case 'integer':
      return 'integer';
    case 'string':
      return `varchar(${String(length)})`;
    case 'datetime':
      return 'timestamptz';
  }
}

/** Adds columns that may be empty, and the field records the core reads them from. */
export async function addSystemColumns(db: Knex, columns: readonly Column[]): Promise<void> {
  await db.transaction(async (trx) => {
    for (const column of columns) {
      const { table, name, type, length } = column;
      const tables: unknown[] = await trx('sys_tables').where({ name: table }).pluck('id');
      const [tableId] = tables;
      if (typeof tableId !== 'number') throw new Error(`${table} has no record in sys_tables`);
      const fields: { name: string; position: number }[] = await trx('sys_fields')
        .where({ table_id: tableId })
        .select('name', 'position');
      // A developer may have added a field of this name to the users.
      if (fields.some((field) => field.name === name)) {
        throw new Error(`${table}.${name} exists already; rename that field and migrate again`);
      }
      await trx.raw(`alter table ?? add column ?? ${sqlType(column)}`, [table, name]);
      await trx('sys_fields').insert({
        table_id: tableId,
        name,
        position: Math.max(0, ...fields.map((field) => field.position)) + 1,
        type,
        is_nullable: true,
        is_unique: false,
        is_indexed: false,
        is_system: true,
        is_hidden: false,
        options: JSON.stringify(length === undefined ? {} : { length }),
      });
    }
  });
}
