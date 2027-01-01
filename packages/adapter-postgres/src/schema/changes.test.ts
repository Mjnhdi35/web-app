import type { Adapter } from '@web-app/database';
import { createDefinitionCache } from '@web-app/metadata';
import { administrator } from '@web-app/access';
import {
  type ApplyOptions,
  ChangeService,
  DefinitionService,
  type PlanToApply,
  type SchemaChange,
} from '@web-app/schema-change';
import knex, { type Knex } from 'knex';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { adapterFor, createPostgresAdapter } from '../index.ts';
import { migrate } from '../migrate/migrate.ts';

const url = process.env['DATABASE_URL'];

type ColumnSpec = Extract<SchemaChange, { kind: 'add_column' }>['column'];

const column = (name: string, type: 'string' | 'integer' = 'string') => ({
  name,
  type,
  is_nullable: true,
});

const shop: SchemaChange[] = [
  { kind: 'create_table', table: 'product', columns: [column('title')] },
  { kind: 'create_table', table: 'order', columns: [column('customer')] },
  {
    kind: 'create_table',
    table: 'order_item',
    columns: [column('order_id', 'integer'), column('product_id', 'integer')],
  },
];

const changeService = (adapter: Adapter) =>
  new ChangeService({ adapter, definitions: createDefinitionCache(adapter) });

/** The change service as the administrator uses it. */
const changesAs = (adapter: Adapter) => {
  const changes = changeService(adapter);
  return {
    plan: (wanted: readonly SchemaChange[]) => changes.plan(administrator, wanted),
    apply: (plan: PlanToApply, options?: ApplyOptions) =>
      changes.apply(administrator, plan, options),
  };
};

// Needs a real PostgreSQL. Each test runs in a transaction that is rolled back.
describe.skipIf(url === undefined)('schema changes', () => {
  let db: Knex;
  let trx: Knex.Transaction;
  let schema: ReturnType<typeof changesAs>;

  const apply = async (changes: SchemaChange[], confirmDataLoss = false) =>
    schema.apply(await schema.plan(changes), { confirmDataLoss });

  const columnsOf = async (table: string) => {
    const definition = await adapterFor(trx).loadTable(table);
    return definition?.definition.columns.map((c) => c.name);
  };

  const tableExists = async (table: string) =>
    trx.schema.withSchema('schema_changes_test').hasTable(table);

  beforeAll(() => {
    db = knex({ client: 'pg', connection: url ?? '' });
  });

  beforeEach(async () => {
    trx = await db.transaction();
    await trx.raw('create schema schema_changes_test');
    await trx.raw('set local search_path to schema_changes_test');
    await migrate(trx);
    schema = changesAs(adapterFor(trx));
  });

  afterEach(async () => {
    await trx.rollback();
  });

  afterAll(async () => {
    await db.destroy();
  });

  it('U1: creates related tables, each with a numbered id', async () => {
    await apply(shop);
    await expect(columnsOf('order_item')).resolves.toEqual(['id', 'order_id', 'product_id']);
    await trx('order_item').insert({ order_id: 1, product_id: 2 });
    await expect(trx('order_item').select('id')).resolves.toEqual([{ id: 1 }]);
  });

  it('U2: renames a column and a table, and the data stays', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    await apply([
      { kind: 'rename_column', table: 'product', column: 'title', to: 'name' },
      { kind: 'rename_table', table: 'product', to: 'item' },
    ]);
    await expect(trx('item').select('name')).resolves.toEqual([{ name: 'tea' }]);
    await expect(columnsOf('item')).resolves.toEqual(['id', 'name']);
    await expect(columnsOf('product')).resolves.toBeUndefined();
    // The old name is free again.
    await apply([{ kind: 'create_table', table: 'product', columns: [] }]);
  });

  it('U3: shows how many records lose a value, and needs confirmation', async () => {
    await apply(shop);
    await trx('product').insert([{ title: 'tea' }, { title: null }, { title: 'cup' }]);
    const drop: SchemaChange[] = [{ kind: 'delete_column', table: 'product', column: 'title' }];
    const plan = await schema.plan(drop);
    expect(plan).toMatchObject({ destructive: true, steps: [{ lost: 2 }] });
    await expect(schema.apply(plan)).rejects.toThrow('confirm');
    await expect(columnsOf('product')).resolves.toEqual(['id', 'title']);
    await schema.apply(plan, { confirmDataLoss: true });
    await expect(columnsOf('product')).resolves.toEqual(['id']);
  });

  it('deletes a table and its records', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    const plan = await schema.plan([{ kind: 'delete_table', table: 'product' }]);
    expect(plan.steps).toMatchObject([{ destructive: true, lost: 1 }]);
    await schema.apply(plan, { confirmDataLoss: true });
    await expect(tableExists('product')).resolves.toBe(false);
    await expect(trx('sys_tables').where({ name: 'product' })).resolves.toEqual([]);
  });

  it('adds columns of every type with their defaults', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    const added: Omit<ColumnSpec, 'is_nullable'>[] = [
      { name: 'note', type: 'text', default: "it's ? fine" },
      { name: 'stock', type: 'integer', default: 3 },
      { name: 'sold', type: 'bigint', default: 4 },
      { name: 'price', type: 'decimal', precision: 10, scale: 2, default: 1.5 },
      { name: 'active', type: 'boolean', default: true },
      { name: 'since', type: 'date', default: '2026-01-02' },
      { name: 'seen', type: 'datetime', default: '2026-01-02T03:04:05Z' },
      { name: 'code', type: 'uuid', default: '123e4567-e89b-42d3-a456-426614174000' },
      { name: 'extra', type: 'json', default: { a: [1, '?'] } },
    ];
    await apply(
      added.map((c): SchemaChange => ({
        kind: 'add_column',
        table: 'product',
        column: { ...c, is_nullable: false },
      })),
    );
    await expect(
      trx('product').first('note', 'stock', 'sold', 'price', 'active', 'extra'),
    ).resolves.toEqual({
      note: "it's ? fine",
      stock: 3,
      sold: '4',
      price: '1.50',
      active: true,
      extra: { a: [1, '?'] },
    });
    const loaded = await adapterFor(trx).loadTable('product');
    expect(loaded?.definition.columns.map((c) => c.default)).toEqual([
      null,
      null,
      ...added.map((c) => c.default),
    ]);
  });

  it.each(['a?b', 'a\\?b', 'a\\\\?b', "it's \\ ?"])(
    'keeps %s unchanged as a default and in a check',
    async (text) => {
      const note = (name: string) => ({ ...column(name), default: text });
      await apply([{ kind: 'create_table', table: 'note', columns: [note('first')] }]);
      await trx.raw('insert into note default values');
      // The check is counted against the record already there before it is added.
      await apply([
        { kind: 'add_column', table: 'note', column: note('second') },
        { kind: 'add_column', table: 'note', column: column('third') },
        {
          kind: 'add_constraint',
          table: 'note',
          constraint: { kind: 'check', condition: { column: 'first', op: 'in', value: [text] } },
        },
      ]);
      await apply([{ kind: 'alter_column', table: 'note', column: 'third', default: text }]);
      await trx.raw('insert into note default values');
      await expect(trx('note').orderBy('id').select('first', 'second', 'third')).resolves.toEqual([
        { first: text, second: text, third: null },
        { first: text, second: text, third: text },
      ]);
      await expect(
        trx.transaction((inner) => inner('note').insert({ first: 'other' })),
      ).rejects.toThrow('check');
    },
  );

  it.each<[string, SchemaChange, string]>([
    ['a system table', { kind: 'delete_table', table: 'sys_tables' }, 'system'],
    ['a system name', { kind: 'create_table', table: 'sys_x', columns: [] }, 'reserved'],
    ['an unsafe name', { kind: 'create_table', table: 'a b', columns: [] }, 'name'],
    ['a name in use', { kind: 'create_table', table: 'product', columns: [] }, 'exists'],
    ['a missing table', { kind: 'delete_table', table: 'nope' }, 'no table'],
    ['the id column', { kind: 'delete_column', table: 'product', column: 'id' }, 'id'],
    [
      'a default of the wrong type',
      {
        kind: 'add_column',
        table: 'product',
        column: { name: 'n', type: 'integer', is_nullable: true, default: 'x' },
      },
      'default',
    ],
    [
      'a required column without a default on a table with records',
      {
        kind: 'add_column',
        table: 'product',
        column: { name: 'n', type: 'integer', is_nullable: false },
      },
      'default',
    ],
  ])('refuses %s', async (_case, change, message) => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    await expect(schema.plan([change])).rejects.toThrow(message);
  });

  it('leaves nothing half done when a step fails, and records the failure', async () => {
    await apply(shop);
    // The id sequence of "product" holds this name, which only the database knows.
    await expect(
      apply([
        { kind: 'add_column', table: 'product', column: column('colour') },
        { kind: 'create_table', table: 'product_id_seq', columns: [] },
      ]),
    ).rejects.toThrow('name');
    await expect(columnsOf('product')).resolves.toEqual(['id', 'title']);
    await expect(
      trx.schema.withSchema('schema_changes_test').hasColumn('product', 'colour'),
    ).resolves.toBe(false);
    await expect(trx('sys_schema_changes').orderBy('id', 'desc').first('status')).resolves.toEqual({
      status: 'failed',
    });
    const steps: unknown[] = await trx('sys_schema_change_steps')
      .select('status')
      .orderBy('id', 'desc')
      .limit(2);
    expect(steps).toEqual([{ status: 'failed' }, { status: 'planned' }]);
  });

  it('refuses a plan made before another change', async () => {
    const early = await schema.plan(shop);
    await apply([{ kind: 'create_table', table: 'other', columns: [] }]);
    await expect(schema.apply(early)).rejects.toThrow('changed');
  });

  it('refuses a change while another one holds the lock', async () => {
    await apply(shop);
    const other = createPostgresAdapter(url ?? '');
    try {
      await expect(other.changeSchema(() => Promise.resolve())).rejects.toThrow('another');
    } finally {
      await other.close();
    }
  });

  /** A shop where every item belongs to an order and a product. */
  const relate = () =>
    apply([
      ...shop,
      {
        kind: 'add_relation',
        table: 'order_item',
        column: 'order_id',
        target: 'order',
        name: 'order',
        reverseName: 'items',
        onDelete: 'cascade',
      },
      {
        kind: 'add_relation',
        table: 'order_item',
        column: 'product_id',
        target: 'product',
        name: 'product',
      },
    ]);
  const alter = (change: Partial<Extract<SchemaChange, { kind: 'alter_column' }>>) => ({
    kind: 'alter_column' as const,
    table: 'product',
    column: 'title',
    ...change,
  });

  it('U4: refuses to make a column required while records are empty', async () => {
    await apply(shop);
    await trx('product').insert([{ title: null }, { title: 'tea' }]);
    await expect(schema.plan([alter({ is_nullable: false })])).rejects.toThrow('1 record');
    await trx('product').whereNull('title').update({ title: 'cup' });
    const plan = await schema.plan([alter({ is_nullable: false })]);
    expect(plan.steps).toMatchObject([{ cost: 'scan', destructive: false }]);
    await schema.apply(plan);
    await expect(trx('product').insert({ title: null })).rejects.toThrow('null');
  });

  it('U5: refuses a type change while a value does not convert', async () => {
    await apply(shop);
    await trx('product').insert([{ title: '12' }, { title: 'tea' }]);
    await expect(schema.plan([alter({ type: 'integer' })])).rejects.toThrow('1 value');
    await trx('product').where({ title: 'tea' }).update({ title: '007' });
    // "007" becomes 7, which is not the same text.
    const plan = await schema.plan([alter({ type: 'integer' })]);
    expect(plan).toMatchObject({
      destructive: true,
      steps: [{ cost: 'rewrite', destructive: true, lost: 1 }],
    });
    await expect(schema.apply(plan)).rejects.toThrow('confirm');
    await schema.apply(plan, { confirmDataLoss: true });
    await expect(trx('product').pluck('title').orderBy('id')).resolves.toEqual([12, 7]);
  });

  it('counts shortened text as not convertible, and allows a longer one at once', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'a long title' });
    await expect(schema.plan([alter({ length: 4 })])).rejects.toThrow('1 value');
    await expect(schema.plan([alter({ length: 500 })])).resolves.toMatchObject({
      destructive: false,
      steps: [{ cost: 'instant' }],
    });
    await expect(schema.plan([alter({ type: 'text' })])).resolves.toMatchObject({
      steps: [{ cost: 'instant' }],
    });
  });

  it('adds and drops unique rules, checks and indexes, refusing data that breaks them', async () => {
    await apply(shop);
    await trx('product').insert([{ title: 'tea' }, { title: 'tea' }]);
    const unique: SchemaChange = {
      kind: 'add_constraint',
      table: 'product',
      constraint: { kind: 'unique', columns: ['title'] },
    };
    const check: SchemaChange = {
      kind: 'add_constraint',
      table: 'product',
      constraint: { kind: 'check', condition: { column: 'title', op: 'ne', value: 'tea' } },
    };
    await expect(schema.plan([unique])).rejects.toThrow('1 record');
    await expect(schema.plan([check])).rejects.toThrow('2 record');
    await trx('product').update({ title: trx.raw(`'t' || id`) });
    await apply([
      unique,
      check,
      { kind: 'add_index', table: 'product', columns: [{ name: 'title', descending: true }] },
    ]);
    await expect(
      trx.transaction(async (s) => {
        await s('product').insert({ title: 'tea' });
      }),
    ).rejects.toThrow('check');

    const definition = (await adapterFor(trx).loadTable('product'))?.definition;
    expect(definition?.constraints.map((c) => c.kind)).toEqual(['primary_key', 'unique', 'check']);
    expect(definition?.indexes).toMatchObject([{ columns: [{ descending: true }] }]);

    const removeColumn: SchemaChange = { kind: 'delete_column', table: 'product', column: 'title' };
    await expect(schema.plan([removeColumn])).rejects.toThrow('uses the column');
    await apply(
      [
        ...(definition?.constraints.slice(1) ?? []).map((c): SchemaChange => ({
          kind: 'drop_constraint',
          table: 'product',
          constraint: c.name,
        })),
        {
          kind: 'drop_index',
          table: 'product',
          index: definition?.indexes[0]?.name ?? '',
        },
        removeColumn,
      ],
      true,
    );
    await expect(columnsOf('product')).resolves.toEqual(['id']);
  });

  it('refuses what one flag or one rule cannot say twice', async () => {
    await apply(shop);
    const index = (descending: boolean, is_unique = false): SchemaChange => ({
      kind: 'add_index',
      table: 'product',
      columns: [{ name: 'title', descending }],
      is_unique,
    });
    await apply([index(false, true)]);
    const again: SchemaChange = {
      kind: 'add_constraint',
      table: 'product',
      constraint: { kind: 'unique', columns: ['title'] },
    };
    await expect(schema.plan([again])).rejects.toThrow('unique already');
    await apply([index(false)]);
    await expect(schema.plan([index(false)])).rejects.toThrow('indexed already');
    await expect(schema.plan([index(true, true)])).rejects.toThrow('no direction');
    const describeId: SchemaChange = {
      kind: 'describe',
      table: 'product',
      column: 'id',
      description: 'x',
    };
    await expect(schema.plan([describeId])).rejects.toThrow('cannot be changed');
  });

  it('U11: a referenced record cannot be deleted, and a cascade deletes with it', async () => {
    await relate();
    await trx('product').insert({ title: 'tea' });
    await trx('order').insert({ customer: 'an' });
    await trx('order_item').insert({ order_id: 1, product_id: 1 });
    await expect(
      trx.transaction(async (s) => {
        await s('product').delete();
      }),
    ).rejects.toThrow('foreign key');
    await trx('order').delete();
    await expect(trx('order_item')).resolves.toEqual([]);
    await expect(schema.plan([{ kind: 'delete_table', table: 'product' }])).rejects.toThrow(
      'refers to',
    );
  });

  it('refuses a relation while a value points at nothing', async () => {
    await apply(shop);
    await trx('order_item').insert({ order_id: 9, product_id: 9 });
    await expect(relate_again()).rejects.toThrow('1 record');
  });
  const relate_again = () =>
    schema.plan([
      {
        kind: 'add_relation',
        table: 'order_item',
        column: 'order_id',
        target: 'order',
        name: 'order',
      },
    ]);

  it('names a relation through a junction table on both sides', async () => {
    await relate();
    await apply([
      {
        kind: 'add_many_to_many',
        table: 'order',
        name: 'products',
        through: 'order_item',
        column: 'order_id',
        targetColumn: 'product_id',
        reverseName: 'orders',
      },
    ]);
    const links: unknown[] = await trx('sys_many_to_many as l')
      .join('sys_relations as r', 'r.id', 'l.source_relation_id')
      .join('sys_tables as t', 't.id', 'r.target_table_id')
      .select('t.name as table', 'l.name')
      .orderBy('l.id');
    expect(links).toEqual([
      { table: 'order', name: 'products' },
      { table: 'product', name: 'orders' },
    ]);
  });

  const relationsOf = async (table: string) =>
    (await adapterFor(trx).loadTable(table))?.definition.relations;

  it.each([
    ['another table', 'tag', ['book_id', 'tag_id']],
    ['the same table', 'book', ['book_id', 'other_book_id']],
  ])(
    'links a table with %s in one change, beside a table of the same name',
    async (_, target, columns) => {
      await apply([
        { kind: 'create_table', table: 'book', idType: 'uuid', columns: [] },
        { kind: 'create_table', table: 'tag', columns: [] },
        { kind: 'create_table', table: 'book_linked', columns: [] },
      ]);
      await apply([
        { kind: 'link_tables', table: 'book', name: 'linked', target, reverseName: 'linking' },
      ]);
      await expect(columnsOf('book_linked_2')).resolves.toEqual(['id', ...columns]);
      await expect(relationsOf('book')).resolves.toContainEqual({
        kind: 'many_to_many',
        name: 'linked',
        target,
        through: 'book_linked_2',
        column: columns[0],
        targetColumn: columns[1],
      });
      await expect(relationsOf(target)).resolves.toContainEqual(
        expect.objectContaining({ kind: 'many_to_many', name: 'linking', target: 'book' }),
      );

      // The same pair twice is refused, and the links go with either end.
      const book = '01890a5d-ac96-774b-bcce-b302099a8057';
      await trx('book').insert({ id: book });
      await trx('tag').insert({});
      const [first = '', second = ''] = columns;
      const link = { [first]: book, [second]: target === 'tag' ? 1 : book };
      await trx('book_linked_2').insert(link);
      await expect(trx.transaction((inner) => inner('book_linked_2').insert(link))).rejects.toThrow(
        'duplicate',
      );
      await trx('book').delete();
      await expect(trx('book_linked_2').select('id')).resolves.toEqual([]);

      await apply([{ kind: 'delete_table', table: 'book_linked_2' }], true);
      await expect(relationsOf('book')).resolves.toEqual([]);
    },
  );

  it('deletes a column with the rules it alone carries, and not with a shared one', async () => {
    await relate();
    const drop = (column: string): SchemaChange[] => [
      { kind: 'delete_column', table: 'order_item', column, withRules: true },
    ];
    const plan = await schema.plan(drop('order_id'));
    expect(plan).toMatchObject({ destructive: true });
    await apply(drop('order_id'), true);
    await expect(columnsOf('order_item')).resolves.toEqual(['id', 'product_id']);
    await expect(relationsOf('order_item')).resolves.not.toContainEqual(
      expect.objectContaining({ name: 'order' }),
    );

    await apply([
      { kind: 'add_column', table: 'order_item', column: column('code') },
      {
        kind: 'add_constraint',
        table: 'order_item',
        constraint: { kind: 'unique', columns: ['code', 'product_id'] },
      },
    ]);
    await expect(schema.plan(drop('code'))).rejects.toThrow('a constraint or index uses');
  });

  it('U6: keeps the state of a failed change readable', async () => {
    await apply(shop);
    await expect(
      apply([{ kind: 'create_table', table: 'product_id_seq', columns: [] }]),
    ).rejects.toThrow('name');
    const step: unknown = await trx('sys_schema_change_steps')
      .orderBy('id', 'desc')
      .first('status', 'error');
    expect(step).toMatchObject({ status: 'failed' });
    expect(JSON.stringify(step)).toContain('name');
  });

  it('U8: a second instance sees a new column without a restart', async () => {
    await apply(shop);
    let time = 0;
    const second = createDefinitionCache(adapterFor(trx), { now: () => time });
    await second.get('product');
    await apply([{ kind: 'add_column', table: 'product', column: column('colour') }]);
    time += 5000;
    const definition = await second.get('product');
    expect(definition?.columns.map((c) => c.name)).toEqual(['id', 'title', 'colour']);
  });

  it('says "rewrite" exactly when PostgreSQL rewrites the table', async () => {
    await apply(shop);
    await apply([
      {
        kind: 'add_column',
        table: 'product',
        column: { name: 'price', type: 'decimal', precision: 8, scale: 2, is_nullable: true },
      },
    ]);
    await trx('product').insert({ title: 'tea', price: 1.5 });
    const file = async () => {
      const answer: { rows: { file: string }[] } = await trx.raw(
        `select pg_relation_filenode('product')::text as file`,
      );
      return answer.rows[0]?.file;
    };
    const changes = [
      alter({ length: 500 }),
      alter({ type: 'text' }),
      alter({ column: 'price', precision: 12 }),
      alter({ default: 'x' }),
      alter({ is_nullable: false }),
      alter({ type: 'string', length: 50 }),
      alter({ column: 'price', scale: 3 }),
    ];
    const rewritten: boolean[] = [];
    const said: boolean[] = [];
    for (const change of changes) {
      const before = await file();
      const plan = await schema.plan([change]);
      await schema.apply(plan);
      rewritten.push((await file()) !== before);
      said.push(plan.steps[0]?.cost === 'rewrite');
    }
    expect(said).toEqual([false, false, false, false, false, true, true]);
    expect(rewritten).toEqual(said);
  });

  it('refuses a relation that reaches a system table', async () => {
    await apply(shop);
    const relation = {
      kind: 'add_relation',
      table: 'order_item',
      column: 'order_id',
      target: 'sys_tables',
      name: 'owner',
      onDelete: 'cascade',
    } as const;
    await expect(schema.plan([relation])).rejects.toThrow('system tables');
    const many = {
      kind: 'add_many_to_many',
      table: 'product',
      through: 'sys_permission_fields',
      column: 'permission_id',
      targetColumn: 'field_id',
      name: 'links',
    } as const;
    await expect(schema.plan([many])).rejects.toThrow('system tables');
  });

  it('locks the tables of a change before it counts their records', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    const calls: string[] = [];
    const real = adapterFor(trx);
    const watched = changesAs({
      ...real,
      changeSchema: (work) =>
        real.changeSchema((writer) =>
          work({
            ...writer,
            lockTables: async (names) => {
              calls.push(`lock ${names.join(', ')}`);
              await writer.lockTables(names);
            },
            countRows: (table, column) => {
              calls.push(`count ${table}`);
              return writer.countRows(table, column);
            },
          }),
        ),
    });
    const plan = await schema.plan([{ kind: 'delete_column', table: 'product', column: 'title' }]);
    await watched.apply(plan, { confirmDataLoss: true });
    expect(calls).toEqual(['lock product', 'count product']);
  });

  const describeTable = (name: string) =>
    new DefinitionService({ adapter: adapterFor(trx) }).getTable(administrator, name);

  it('P1.1 and P1.2: descriptions are returned, changed and kept', async () => {
    await apply([
      {
        kind: 'create_table',
        table: 'product',
        description: 'Goods',
        columns: [{ ...column('title'), description: 'Shown name' }],
      },
    ]);
    await apply([
      { kind: 'rename_column', table: 'product', column: 'title', to: 'name' },
      { kind: 'alter_column', table: 'product', column: 'name', type: 'text' },
    ]);
    await expect(describeTable('product')).resolves.toMatchObject({
      description: 'Goods',
      columns: [{ name: 'id' }, { name: 'name', description: 'Shown name' }],
    });
    await apply([
      { kind: 'describe', table: 'product', description: null },
      { kind: 'describe', table: 'product', column: 'name', description: 'Label' },
    ]);
    const changed = await describeTable('product');
    expect(changed).not.toHaveProperty('description');
    expect(changed.columns[1]).toMatchObject({ description: 'Label' });
  });

  it('P1.3 and P1.6: a column is declared unique and read back so', async () => {
    await apply([
      { kind: 'create_table', table: 'product', columns: [{ ...column('sku'), is_unique: true }] },
    ]);
    await apply([
      { kind: 'add_column', table: 'product', column: { ...column('code'), is_unique: true } },
      { kind: 'add_column', table: 'product', column: column('title') },
    ]);
    const { columns } = await describeTable('product');
    expect(columns.map((c) => [c.name, c.is_unique])).toEqual([
      ['id', true],
      ['sku', true],
      ['code', true],
      ['title', false],
    ]);
    await trx('product').insert({ sku: 'a' });
    await expect(trx('product').insert({ sku: 'a' })).rejects.toThrow();
  });

  it('P1.4: refuses a unique column whose default would repeat', async () => {
    await apply(shop);
    await trx('product').insert([{ title: 'tea' }, { title: 'oil' }]);
    const added = { ...column('sku'), default: 'x', is_unique: true };
    await expect(
      schema.plan([{ kind: 'add_column', table: 'product', column: added }]),
    ).rejects.toThrow('repeat a value');
  });

  it('P1.5: adds a reference as one change', async () => {
    await apply(shop);
    await apply([
      {
        kind: 'add_reference',
        table: 'order_item',
        name: 'buyer',
        target: 'order',
        reverseName: 'bought',
        is_nullable: false,
        onDelete: 'cascade',
      },
    ]);
    await expect(describeTable('order_item')).resolves.toMatchObject({
      relations: [{ kind: 'many_to_one', name: 'buyer', target: 'order', column: 'buyer_id' }],
    });
    await expect(describeTable('order')).resolves.toMatchObject({
      relations: [{ kind: 'one_to_many', name: 'bought', targetColumn: 'buyer_id' }],
    });
  });
});

// Two sessions must see the same table, so this one is committed and then removed.

describe.skipIf(url === undefined)('table locks', () => {
  const probe = `lock_probe_${String(process.pid)}`;
  let db: Knex;

  beforeAll(async () => {
    db = knex({ client: 'pg', connection: url ?? '' });
    await db.schema.createTable(probe, (table) => {
      table.increments();
    });
  });

  afterAll(async () => {
    await db.schema.dropTableIfExists(probe);
    await db.destroy();
  });

  it('wait for a write that is under way, then count it', async () => {
    const writing = await db.transaction();
    await writing.raw('insert into ?? default values', [probe]);
    let locked = false;
    const counted = adapterFor(db).changeSchema(async (writer) => {
      await writer.lockTables([probe, 'no_such_table']);
      locked = true;
      return writer.countRows(probe);
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(locked).toBe(false);
    await writing.commit();
    await expect(counted).resolves.toBe(1);
  });
});
