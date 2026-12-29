import { describe, expect, it } from 'vitest';
import { check, describeProblems, integerText, parse, scalar, z } from './index.ts';

const order = z.object({ items: z.array(z.object({ quantity: z.int() })) });

describe('check', () => {
  it('gives the value with defaults and transforms applied', () => {
    const schema = z.object({ name: z.string().toLowerCase(), size: z.int().default(5) });
    expect(check(schema, { name: 'AB' })).toEqual({ ok: true, value: { name: 'ab', size: 5 } });
  });

  it('gives the path of a nested problem', () => {
    const result = check(order, { items: [{ quantity: 1 }, { quantity: 'two' }] });
    expect(result).toMatchObject({ ok: false, problems: [{ path: 'items.1.quantity' }] });
  });

  it('gives an empty path for the value itself', () => {
    expect(check(z.int(), 'no')).toMatchObject({ ok: false, problems: [{ path: '' }] });
  });
});

describe('parse', () => {
  it('gives the value and does not ask for an error', () => {
    const refuse = () => {
      throw new Error('asked');
    };
    expect(parse(z.int(), 3, refuse)).toBe(3);
  });

  it('throws what the caller makes from the problems', () => {
    const refused = new RangeError('mine');
    const seen: string[] = [];
    expect(() =>
      parse(order, { items: [{}] }, (problems) => {
        seen.push(...problems.map((p) => p.path));
        return refused;
      }),
    ).toThrow(refused);
    expect(seen).toEqual(['items.0.quantity']);
  });
});

describe('describeProblems', () => {
  const problems = [
    { path: 'a', message: 'bad' },
    { path: '', message: 'worse' },
  ];

  it('joins path and message', () => {
    expect(describeProblems(problems)).toBe('a: bad; : worse');
  });

  it('puts a prefix before every path', () => {
    expect(describeProblems(problems, 'row')).toBe('row.a: bad; row: worse');
  });
});

describe('integerText', () => {
  const port = integerText({ min: 1, max: 65535, fallback: 3000 });

  it('reads digits and uses the fallback when absent', () => {
    expect(check(port, '8080')).toEqual({ ok: true, value: 8080 });
    expect(check(port, undefined)).toEqual({ ok: true, value: 3000 });
  });

  it.each(['0', '65536', '1e3', '-1', ' 1', '', 'abc'])('refuses %j', (text) => {
    expect(check(port, text).ok).toBe(false);
  });
});

describe('scalar', () => {
  it('takes a string, a number or a boolean only', () => {
    expect(['a', 1, false].every((value) => check(scalar, value).ok)).toBe(true);
    expect([null, {}, []].some((value) => check(scalar, value).ok)).toBe(false);
  });
});
