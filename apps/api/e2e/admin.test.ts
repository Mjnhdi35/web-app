// The built admin against the built API, in a real browser: signing in and what it may reach.
import { randomBytes } from 'node:crypto';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { channel, startApi, startWeb, type Program } from './programs.ts';

const url = process.env['DATABASE_URL'];
const password = randomBytes(12).toString('hex');

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('signing in to the admin', () => {
  let database: { url: string; drop: () => Promise<void> };
  let api: Program | undefined;
  let admin: Program | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext;
  let page: Page;
  let base: string;
  let apiUrl: string;
  let adminToken: string;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const started = await startApi(database.url);
    api = started;
    apiUrl = started.url;
    adminToken = started.token;

    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const owner = await operator.users.create({ email: 'ann@example.test', password });
    await operator.users.create({ email: 'bob@example.test', password });
    const role = await operator.roles.create({ name: 'owner', is_administrator: true });
    await operator.users.setRole(owner, role);
    const column = (name: string, type: string, is_nullable = true) => ({
      name,
      type,
      is_nullable,
    });
    const plan = await operator.schema.plan([
      {
        kind: 'create_table',
        table: 'product',
        columns: [
          column('title', 'string', false),
          column('price', 'decimal'),
          column('stock', 'integer'),
          column('active', 'boolean'),
          column('released', 'datetime'),
        ],
      },
    ]);
    await operator.schema.apply(plan);

    admin = await startWeb(apiUrl);
    base = admin.url;
    browser = await chromium.launch({ channel });
  });

  afterAll(async () => {
    await browser?.close();
    await admin?.stop();
    await api?.stop();
    await database.drop();
  });

  beforeEach(async () => {
    if (browser === undefined) throw new Error('no browser');
    context = await browser.newContext({ baseURL: base });
    // Below the timeout of the test, so a failure names the step it waited on.
    context.setDefaultTimeout(8000);
    page = await context.newPage();
  });

  afterEach(async () => {
    await context.close();
  });

  const signIn = async (email: string, given: string) => {
    await page.goto('/admin/sign-in');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(given);
    await page.getByRole('button', { name: 'Sign in' }).click();
  };
  const sidebar = () => page.getByRole('navigation', { name: 'Main' });
  const main = () => page.getByRole('main');
  const session = async () => (await context.cookies()).find((c) => c.name === '__Host-session');
  const problem = () => page.getByRole('alert').filter({ hasText: /\S/ }).textContent();

  it('refuses a wrong password and sets no cookie', async () => {
    await signIn('ann@example.test', 'not the password');

    await expect(problem()).resolves.toBe('the email or password is not right');
    await expect(session()).resolves.toBeUndefined();
  });

  it('keeps out a user who is no administrator', async () => {
    await signIn('bob@example.test', password);

    await expect(problem()).resolves.toBe('this account is not an administrator');
    await expect(session()).resolves.toBeUndefined();
  });

  it('signs an administrator in with a cookie scripts cannot read, and out again', async () => {
    await signIn('ann@example.test', password);
    await page.getByText('ann@example.test').waitFor();

    await expect(session()).resolves.toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
    });
    await expect(page.evaluate('document.cookie')).resolves.toBe('');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByLabel('Password').waitFor();
    await expect(session()).resolves.toBeUndefined();
  });

  it('forwards to the API for the session, and only what a browser may ask', async () => {
    await signIn('ann@example.test', password);
    await page.getByText('ann@example.test').waitFor();
    const call = async (path: string, options: { method?: string; origin?: string } = {}) => {
      const { method = 'GET', origin = base } = options;
      const answer = await context.request.fetch(path, {
        method,
        headers: { origin },
        data: method === 'GET' ? undefined : { email: 'ann@example.test', password },
      });
      return { status: answer.status(), text: await answer.text() };
    };

    await expect(call('/admin/api/system/schema/tables')).resolves.toMatchObject({ status: 200 });
    await expect(call('/admin/api/system/auth/sign-in', { method: 'POST' })).resolves.toMatchObject(
      {
        status: 404,
      },
    );
    await expect(
      call('/admin/api/system/data/%2e%2e/auth/sign-in', { method: 'POST' }),
    ).resolves.toMatchObject({
      status: 404,
    });
    const foreign = { method: 'POST', origin: 'http://evil.test' };
    await expect(call('/admin/api/system/roles', foreign)).resolves.toMatchObject({ status: 403 });
    await expect(call('/admin/session', foreign)).resolves.toMatchObject({ status: 403 });
    const signedIn = await call('/admin/session', { method: 'POST' });
    expect(signedIn).toEqual({ status: 204, text: '' });
  });

  const openProducts = async () => {
    await signIn('ann@example.test', password);
    await sidebar().getByRole('link', { name: 'product' }).click();
    await page.getByRole('heading', { name: 'product' }).waitFor();
  };
  // A page that was left stays in the document, hidden.
  const input = (label: string) => page.getByLabel(label).filter({ visible: true });
  const cell = (text: string) => page.getByRole('cell', { name: text, exact: true });

  it('adds a record and shows it in the list, then changes and deletes it', async () => {
    await openProducts();
    await page.getByRole('button', { name: 'New record' }).click();
    await input('title').fill('Green tea');
    await input('price').fill('4.50');
    await input('active').selectOption('true');
    await input('released').fill('2026-03-04T09:30');
    await page.getByRole('button', { name: 'Save' }).click();

    await cell('Green tea').waitFor();
    await cell('4.50').waitFor();
    await cell('2026-03-04T09:30:00.000').waitFor();

    await page.getByRole('button', { name: 'Edit' }).click();
    await input('title').fill('Black tea');
    await page.getByRole('button', { name: 'Save' }).click();
    await cell('Black tea').waitFor();
    // A second new record starts empty.
    await page.getByRole('button', { name: 'New record' }).click();
    await page.getByRole('heading', { name: 'New product' }).waitFor();
    await expect(input('title').inputValue()).resolves.toBe('');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await cell('Black tea').waitFor();
    // What was not touched keeps its value.
    await cell('4.50').waitFor();

    page.on('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByText('0 records, page 1 of 1').waitFor();
  });

  it('shows the label of a table and picks a related record by its name', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const apply = async (changes: readonly object[]) =>
      operator.schema.apply(await operator.schema.plan(changes));
    const title = { name: 'title', type: 'string', is_nullable: true };
    await apply([{ kind: 'create_table', table: 'shelf', columns: [title] }]);
    await apply([{ kind: 'create_table', table: 'book', columns: [title] }]);
    await apply([
      { kind: 'describe', table: 'shelf', displayColumn: 'title' },
      { kind: 'describe', table: 'book', label: 'Books' },
      { kind: 'add_reference', table: 'book', name: 'shelf', target: 'shelf', is_nullable: true },
    ]);
    await operator.records.create('shelf', [{ title: 'Poetry' }, { title: 'History' }]);

    await signIn('ann@example.test', password);
    await sidebar().getByRole('link', { name: 'Books' }).click();
    await page.getByRole('heading', { name: 'Books' }).waitFor();
    await page.getByRole('button', { name: 'New record' }).click();
    await input('title').fill('Odes');
    await input('shelf_id').selectOption({ label: 'History' });
    await page.getByRole('button', { name: 'Save' }).click();

    await cell('Odes').waitFor();
    await cell('History').waitFor();
    await expect(operator.records.list('book')).resolves.toMatchObject({
      data: [{ title: 'Odes', shelf_id: 2 }],
    });
  });

  it('makes a public endpoint that a stranger can then call', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const made = await operator.records.create('product', [{ title: 'Oolong', price: '7.00' }]);
    await signIn('ann@example.test', password);
    await sidebar().getByRole('link', { name: 'Endpoints' }).click();
    // The form is made anew once the tables arrive, so the table is chosen first.
    await input('Table').selectOption('product');
    await input('Endpoint name').fill('catalog');
    await page.getByRole('button', { name: 'Create endpoint' }).click();
    await main().getByRole('link', { name: 'catalog' }).click();

    await page.getByLabel('Method', { exact: true }).selectOption('get');
    await input('Public').check();
    await input('Fields').fill('title');
    await page.getByRole('button', { name: 'Save method' }).click();
    await page.getByRole('cell', { name: 'get', exact: true }).waitFor();

    const found = await createClient({ baseUrl: apiUrl }).endpoint('catalog').list();
    expect(found).toContainEqual(expect.objectContaining({ title: 'Oolong' }));
    expect(found.every((row) => !('price' in row))).toBe(true);
    await operator.endpoints.remove('catalog');
    // The tests share the table.
    await operator.records.remove('product', { ids: made });
  });

  it('shows the error on the field and keeps the form', async () => {
    await openProducts();
    await page.getByRole('button', { name: 'New record' }).click();
    await input('stock').fill('many');
    await page.getByRole('button', { name: 'Save' }).click();

    await page.getByText('is required').waitFor();
    await page.getByText('must be of type integer').waitFor();
    await expect(input('title').getAttribute('aria-invalid')).resolves.toBe('true');
    expect(new URL(page.url()).pathname).toBe('/admin/content/product/new');
  });

  it('refuses to save over a newer value and shows both', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const ids = await operator.records.create('product', [{ title: 'Sencha', price: '3.00' }]);
    const [id] = ids;
    await signIn('ann@example.test', password);
    await page.getByText('ann@example.test').waitFor();
    await page.goto(`/admin/content/product/${String(id)}`);
    await input('title').fill('Sencha by Ann');
    await operator.records.update('product', { ids }, { title: 'Sencha by Bob', price: '3.50' });

    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText('is now: Sencha by Bob').waitFor();
    await expect(input('title').inputValue()).resolves.toBe('Sencha by Ann');
    await expect(operator.records.get('product', Number(id))).resolves.toMatchObject({
      title: 'Sencha by Bob',
    });

    await page.getByRole('button', { name: 'Save' }).click();
    await cell('Sencha by Ann').waitFor();
    // Only the field that was typed in is written.
    await expect(operator.records.get('product', Number(id))).resolves.toMatchObject({
      title: 'Sencha by Ann',
      price: '3.50',
    });
    await operator.records.remove('product', { ids });
  });

  it('keeps what was typed when the session ends, and saves it after signing in again', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    await openProducts();
    await page.getByRole('button', { name: 'New record' }).click();
    await input('title').fill('Typed for an hour');
    const token = (await session())?.value ?? '';
    await createClient({ baseUrl: apiUrl, token }).auth.signOut();

    await page.getByRole('button', { name: 'Save' }).click();
    const again = page.getByRole('dialog', { name: 'Your session has ended' });
    await again.getByLabel('Password').fill('not the password');
    await again.getByRole('button', { name: 'Sign in' }).click();
    await again.getByText('the email or password is not right').waitFor();
    await again.getByLabel('Password').fill(password);
    await again.getByRole('button', { name: 'Sign in' }).click();

    await cell('Typed for an hour').waitFor();
    const { data } = await operator.records.query('product', {
      filter: { column: 'title', op: 'eq', value: 'Typed for an hour' },
    });
    expect(data).toHaveLength(1);
    await operator.records.remove('product', { ids: data.map((row) => Number(row['id'])) });
  });

  it('asks before leaving a page with unsaved text', async () => {
    await openProducts();
    await page.getByRole('button', { name: 'New record' }).click();
    await input('title').fill('Not saved');

    const questions: string[] = [];
    page.once('dialog', (dialog) => {
      questions.push(dialog.message());
      void dialog.dismiss();
    });
    await sidebar().getByRole('link', { name: 'Users', exact: true }).click();
    await expect(input('title').inputValue()).resolves.toBe('Not saved');
    page.once('dialog', (dialog) => {
      questions.push(dialog.message());
      void dialog.accept();
    });
    await sidebar().getByRole('link', { name: 'Users', exact: true }).click();
    await page.getByRole('heading', { name: 'Users', exact: true }).waitFor();
    expect(questions).toHaveLength(2);
  });

  it('sorts, filters and pages on the server', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const titles = Array.from({ length: 25 }, (_, index) => `item ${String(index + 10)}`);
    await operator.records.create(
      'product',
      titles.map((title) => ({ title })),
    );
    await openProducts();
    await page.getByText('25 records, page 1 of 2').waitFor();

    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText('25 records, page 2 of 2').waitFor();
    await page.getByRole('button', { name: 'title', exact: true }).click();
    await cell('item 10').waitFor();
    await page.getByRole('button', { name: 'title', exact: true }).click();
    await cell('item 34').waitFor();

    await page.getByLabel('Filter field').selectOption('title');
    await page.getByLabel('Filter operator').selectOption('contains');
    await page.getByLabel('Filter value').fill('item 2');
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByText('10 records, page 1 of 1').waitFor();
    // A filter value stays out of the address.
    expect(page.url()).not.toContain('item');
  });

  const open = async (link: string, heading: string) => {
    await signIn('ann@example.test', password);
    await sidebar().getByRole('link', { name: link, exact: true }).click();
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
  };
  // By role, so a form of a page that was left is not found.
  const form = (name: string) => page.getByRole('form', { name });
  const plan = () => page.getByRole('region', { name: 'Plan' });
  const apply = async () => {
    await plan().getByRole('button', { name: 'Apply' }).click();
    await plan().waitFor({ state: 'detached' });
  };

  it('makes a table and a field, and deletes data only after it is accepted', async () => {
    await open('Create table', 'New table');
    await form('New table').getByLabel('What is it called?').fill('Thẻ màu');
    await form('New table').getByRole('button', { name: 'Save and add fields' }).click();
    await main().getByRole('heading', { name: 'Thẻ màu' }).waitFor();
    expect(new URL(page.url()).pathname).toBe('/admin/model/the_mau');
    await sidebar().getByRole('link', { name: 'Thẻ màu' }).waitFor();

    const add = async (kind: string, name: string) => {
      await page.getByText(kind, { exact: true }).click();
      await form('New field').getByLabel('Name', { exact: true }).fill(name);
      await form('New field').getByRole('button', { name: 'Add to the list' }).click();
    };
    await add('Short text', 'Label');
    await add('Money', 'Price');
    await page.getByText('Choice', { exact: true }).click();
    await form('New field').getByLabel('Choices').fill('new\nused');
    await add('Choice', 'label');
    // Two fields with one technical name: none is saved, and the second says why.
    await page.getByRole('button', { name: 'Save 3 fields' }).click();
    const waiting = page.getByRole('list', { name: 'Not saved yet' });
    const refused = waiting.getByRole('listitem').filter({ hasText: 'the name already exists' });
    await expect(refused.textContent()).resolves.toContain('Choice');
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    await expect(operator.schema.table('the_mau')).resolves.toMatchObject({
      columns: { length: 5 },
    });
    await page.getByRole('button', { name: 'Change label', exact: true }).click();
    await expect(form('New field').getByLabel('Choices').inputValue()).resolves.toBe('new\nused');
    await form('New field').getByLabel('Name', { exact: true }).fill('State');
    await form('New field').getByRole('button', { name: 'Add to the list' }).click();
    await page.getByRole('button', { name: 'Save 3 fields' }).click();
    await cell('State').waitFor();
    await cell('Price').waitFor();
    await cell('Label').waitFor();
    await expect(operator.schema.table('the_mau')).resolves.toMatchObject({
      displayColumn: 'label',
    });

    await operator.records.create('the_mau', [{ label: 'green' }]);
    await page.getByRole('button', { name: 'Delete field label' }).click();
    await plan().getByText('loses data: 1 values').waitFor();
    const confirm = plan().getByRole('button', { name: 'Apply' });
    await expect(confirm.isDisabled()).resolves.toBe(true);
    await plan().getByLabel('I accept losing this data').check();
    await apply();
    await cell('Label').waitFor({ state: 'detached' });
    const table = await operator.schema.table('the_mau');
    expect(table.columns.map((column) => column.name)).not.toContain('label');
  });

  it('makes a table identified by UUIDs and keeps its records', async () => {
    await open('Create table', 'New table');
    await form('New table').getByLabel('What is it called?').fill('message');
    await form('New table').getByText('More').click();
    await form('New table').getByLabel('Primary key').selectOption('uuid');
    await form('New table').getByRole('button', { name: 'Save and add fields' }).click();
    await main().getByRole('heading', { name: 'message' }).waitFor();

    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const body = { name: 'body', type: 'string', is_nullable: true };
    const changes = [
      { kind: 'add_column', table: 'message', column: body },
      { kind: 'describe', table: 'message', displayColumn: 'body' },
      {
        kind: 'add_reference',
        table: 'message',
        name: 'answers',
        target: 'message',
        is_nullable: true,
      },
    ];
    await operator.schema.apply(await operator.schema.plan(changes));
    const [first] = await operator.records.create('message', [{ body: 'hello' }]);

    await page.goto('/admin/content/message/new');
    await input('body').fill('hi there');
    await input('answers_id').selectOption({ label: 'hello' });
    await page.getByRole('button', { name: 'Save' }).click();
    await cell('hi there').waitFor();
    const row = page.getByRole('row').filter({ hasText: 'hi there' });
    await row.getByRole('button', { name: 'Edit' }).click();
    await input('body').fill('changed');
    await page.getByRole('button', { name: 'Save' }).click();
    await cell('changed').waitFor();
    const { data } = await operator.records.list('message');
    expect(data).toContainEqual(expect.objectContaining({ body: 'changed', answers_id: first }));

    page.once('dialog', (dialog) => void dialog.accept());
    await page
      .getByRole('row')
      .filter({ hasText: 'changed' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await cell('changed').waitFor({ state: 'detached' });
    await expect(operator.records.list('message')).resolves.toMatchObject({
      data: [{ id: first, body: 'hello' }],
    });
  });

  it('deletes a field with its own rule, and says why a table that is referred to stays', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const column = { name: 'code', type: 'string', is_nullable: true, is_unique: true };
    await operator.schema.apply(
      await operator.schema.plan([
        { kind: 'create_table', table: 'coupon', columns: [column] },
        { kind: 'create_table', table: 'sale', columns: [] },
        {
          kind: 'add_reference',
          table: 'sale',
          name: 'coupon',
          target: 'coupon',
          is_nullable: true,
        },
      ]),
    );
    await open('Data model', 'Data model');
    await main().getByRole('link', { name: 'coupon', exact: true }).click();
    await page.getByRole('button', { name: 'Delete table' }).click();
    await expect(problem()).resolves.toContain('sale refers to it');
    await page.getByRole('button', { name: 'Delete field code' }).click();
    await plan().getByLabel('I accept losing this data').check();
    await apply();
    await cell('code').first().waitFor({ state: 'detached' });
  });

  it('makes each kind of relation without a technical name, and takes one away', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    await operator.schema.apply(
      await operator.schema.plan([
        { kind: 'create_table', table: 'sach', label: 'Sách', columns: [] },
        { kind: 'create_table', table: 'ke', label: 'Kệ', columns: [] },
      ]),
    );
    await open('Data model', 'Data model');
    await main().getByRole('link', { name: 'sach', exact: true }).click();
    await main().getByRole('link', { name: 'Relations' }).click();
    const add = async (sentence: string, label: string) => {
      await main().getByLabel('The other table').selectOption('ke');
      await main().getByLabel(sentence, { exact: true }).check();
      await form('New relation').getByLabel('What is it called in Sách?').fill(label);
      await form('New relation').getByRole('button', { name: 'Add relation' }).click();
    };
    await add('Each Sách has one Kệ', 'Kệ chính');
    await cell('Kệ chính').waitFor();
    await add('Each Sách has many Kệ, each Kệ has one Sách', 'Kệ phụ');
    await cell('ke_phu').waitFor();
    await add('Each Sách has many Kệ, each Kệ has many Sách', 'Kệ chung');
    await cell('ke_chung').waitFor();
    const { relations } = await operator.schema.table('sach');
    expect(relations.map(({ kind, name }) => `${kind} ${name}`).sort()).toEqual([
      'many_to_many ke_chung',
      'many_to_one ke_chinh',
      'one_to_many ke_phu',
    ]);
    await page.getByRole('button', { name: 'Delete relation Kệ chính' }).click();
    await plan().getByLabel('I accept losing this data').check();
    await apply();
    await cell('Kệ chính').waitFor({ state: 'detached' });
  });

  it('goes from a new table to a record with linked records', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const text = { name: 'title', type: 'string', is_nullable: true };
    await operator.schema.apply(
      await operator.schema.plan([
        { kind: 'create_table', table: 'genre', label: 'Genre', columns: [text] },
        { kind: 'describe', table: 'genre', displayColumn: 'title' },
      ]),
    );
    const genres = Array.from({ length: 130 }, (_, n) => ({ title: `genre ${String(n)}` }));
    await operator.records.create('genre', genres);

    await open('Create table', 'New table');
    await form('New table').getByLabel('What is it called?').fill('Album');
    await form('New table').getByRole('button', { name: 'Save and add fields' }).click();
    await main().getByRole('heading', { name: 'Album' }).waitFor();
    await form('New field').getByLabel('Name', { exact: true }).fill('Title');
    await form('New field').getByRole('button', { name: 'Add to the list' }).click();
    await page.getByRole('button', { name: 'Save 1 field' }).click();
    await cell('Title').waitFor();
    await main().getByRole('link', { name: 'Relations' }).click();
    for (const sentence of [
      'Each Album has one Genre',
      'Each Album has many Genre, each Genre has many Album',
    ]) {
      await main().getByLabel('The other table').selectOption('genre');
      await main().getByLabel(sentence, { exact: true }).check();
      await form('New relation').getByRole('button', { name: 'Add relation' }).click();
      await cell(sentence.includes('one') ? 'Genre' : 'genre_2')
        .first()
        .waitFor();
    }

    await main().getByRole('link', { name: 'Data', exact: true }).click();
    await page.getByRole('button', { name: 'New record' }).click();
    await input('Title').fill('Blue');
    // More than a list shows, so both are searched on the server.
    const pick = async (at: number, search: string) => {
      await main().getByRole('combobox', { name: 'Genre' }).nth(at).fill(search);
      await page.getByRole('option', { name: search, exact: true }).click();
    };
    await pick(0, 'genre 125');
    await pick(1, 'genre 7');
    await pick(1, 'genre 128');
    await page.getByRole('button', { name: 'Save' }).click();
    await cell('genre 125').waitFor();
    const read = async () => {
      const { data } = await operator.records.query('album', {
        fields: ['title'],
        include: { genre_2: { fields: ['title'] } },
      });
      return data;
    };
    await expect(read()).resolves.toMatchObject([
      { title: 'Blue', genre_2: [{ title: 'genre 7' }, { title: 'genre 128' }] },
    ]);

    await page.getByRole('button', { name: 'Edit' }).click();
    await main().getByRole('button', { name: 'Remove genre 7' }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await cell('Blue').waitFor();
    await expect(read()).resolves.toMatchObject([{ genre_2: [{ title: 'genre 128' }] }]);

    // A hidden column stays hidden after a reload.
    await main().getByText('Columns', { exact: true }).click();
    await main().getByRole('checkbox', { name: 'Title' }).uncheck();
    await page.reload();
    await cell('genre 125').waitFor();
    await expect(cell('Blue').count()).resolves.toBe(0);
  });

  it('marks a name that is taken, keeps the rest, and proposes another', async () => {
    await open('Create table', 'New table');
    const name = form('New table').getByLabel('Technical name');
    await form('New table').getByLabel('What is it called?').fill('Product');
    await form('New table').getByLabel('Remember who').uncheck();
    await form('New table').getByRole('button', { name: 'Save and add fields' }).click();

    // "More" opened by itself, because the refused input is in it.
    await form('New table').getByText('product_2 is free', { exact: false }).first().waitFor();
    await expect(name.getAttribute('aria-invalid')).resolves.toBe('true');
    await expect(form('New table').getByLabel('What is it').inputValue()).resolves.toBe('Product');
    await name.fill('product_2');
    // A name somebody typed is not overwritten by the label.
    await form('New table').getByLabel('What is it called?').fill('Products of the shop');
    await expect(name.inputValue()).resolves.toBe('product_2');
    await form('New table').getByRole('button', { name: 'Save and add fields' }).click();
    await main().getByRole('heading', { name: 'Products of the shop' }).waitFor();
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const table = await operator.schema.table('product_2');
    expect(table.columns.map((column) => column.name)).toEqual(['id']);
    await operator.schema.apply(
      await operator.schema.plan([{ kind: 'delete_table', table: 'product_2' }]),
      { confirmDataLoss: true },
    );
  });

  it('plans again when the schema changed after the plan was made', async () => {
    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const apply1 = async (change: object) =>
      operator.schema.apply(await operator.schema.plan([change]));
    const body = { name: 'body', type: 'string', is_nullable: true };
    await apply1({ kind: 'create_table', table: 'note', columns: [body] });
    await open('Data model', 'Data model');
    await main().getByRole('link', { name: 'note', exact: true }).click();
    await page.getByRole('button', { name: 'Delete field body' }).click();
    const accept = () => plan().getByLabel('I accept losing this data').check();
    await accept();
    await apply1({ kind: 'create_table', table: 'other', columns: [] });

    await plan().getByRole('button', { name: 'Apply' }).click();
    await plan().getByRole('button', { name: 'Plan again' }).click();
    // The new plan has to be accepted anew.
    await plan().getByRole('button', { name: 'Apply' }).waitFor();
    await accept();
    await apply();
    await cell('body').first().waitFor({ state: 'detached' });
  });

  it('gives a new user a role and a token that may do what the role grants', async () => {
    await open('Roles', 'Roles');
    await form('New role').getByLabel('Role name').fill('reader');
    await form('New role').getByRole('button', { name: 'Create role' }).click();
    await main().getByRole('link', { name: 'reader', exact: true }).click();
    await form('Grant').getByLabel('Table').selectOption('product');
    await form('Grant').getByLabel('Action').selectOption('read');
    await form('Grant').getByRole('button', { name: 'Grant' }).click();
    await cell('read').waitFor();

    await sidebar().getByRole('link', { name: 'Users', exact: true }).click();
    await form('New user').getByLabel('Email').fill('carol@example.test');
    await form('New user').getByLabel('Password').fill(password);
    await form('New user').getByRole('button', { name: 'Create user' }).click();
    const row = page.getByRole('row').filter({ hasText: 'carol@example.test' });
    await row.getByRole('combobox').selectOption({ label: 'reader' });
    await row.getByRole('button', { name: 'Manage' }).click();
    await form('New token').getByLabel('Token name').fill('site');
    await form('New token').getByRole('button', { name: 'Issue token' }).click();
    const token = (await page.getByRole('status').locator('code').textContent()) ?? '';

    const carol = createClient({ baseUrl: apiUrl, token });
    await expect(carol.records.query('product', { limit: 1 })).resolves.toBeDefined();
    await expect(carol.records.create('product', [{ title: 'no' }])).rejects.toMatchObject({
      status: 403,
    });
    await page.getByRole('button', { name: 'Revoke' }).click();
    await page.getByRole('button', { name: 'Revoke' }).waitFor({ state: 'detached' });
    await expect(carol.records.query('product', { limit: 1 })).rejects.toMatchObject({
      status: 401,
    });
  });

  it('asks to sign in again when the session was ended elsewhere', async () => {
    await signIn('ann@example.test', password);
    await page.getByText('ann@example.test').waitFor();
    const token = (await session())?.value;
    await createClient({
      baseUrl: apiUrl,
      ...(token === undefined ? {} : { token }),
    }).auth.signOut();

    await page.reload();

    await page.getByLabel('Password').waitFor();
    expect(new URL(page.url()).pathname).toBe('/admin/sign-in');
  });
});
