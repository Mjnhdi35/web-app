import { describe, expect, it } from 'vitest';
import { columnMeanings, meaningProblem, meanings } from './column-meanings.ts';
import { ruleProblem } from './field-values.ts';

describe('the meaning of a column', () => {
  it.each(meanings)('accepts what %s itself settles and refuses another type', (meaning) => {
    const { type, fixed } = columnMeanings[meaning];
    const choices = meaning === 'choice' ? ['a'] : undefined;
    expect(meaningProblem({ meaning, type, ...fixed, choices })).toBeUndefined();
    const other = type === 'integer' ? 'text' : 'integer';
    expect(meaningProblem({ meaning, type: other, ...fixed, choices })).toContain(type);
  });

  it('refuses a choice without choices, and choices of anything else', () => {
    expect(meaningProblem({ meaning: 'choice', type: 'string' })).toBe('choice needs choices');
    const text = { meaning: 'short_text', type: 'string', widget: 'text' } as const;
    expect(meaningProblem({ ...text, choices: ['a'] })).toBe('only choice has choices');
  });
});

describe('the formats that come with meanings', () => {
  it.each([
    ['url', 'https://example.test/a?b=c', true],
    ['url', 'javascript:alert(1)', false],
    ['url', 'data:text/html,x', false],
    ['phone', '+84 (90) 000-0000', true],
    ['phone', 'call me', false],
    ['color', '#1a2b3c', true],
    ['color', 'red', false],
  ] as const)('%s: %s', (format, value, passes) => {
    expect(ruleProblem({ format }, value) === undefined).toBe(passes);
  });
});

describe('the digits of a decimal', () => {
  const rules = { precision: 5, scale: 2 };

  it.each([
    ['123.45', true],
    ['-123.4500', true],
    ['00123.4', true],
    ['123.456', false],
    ['123.4501', false],
    ['1234.5', false],
  ])('%s fits: %s', (value, passes) => {
    expect(ruleProblem(rules, value) === undefined).toBe(passes);
  });

  it('are counted at once in a very long text', () => {
    const began = performance.now();
    expect(ruleProblem(rules, `1.${'0'.repeat(200_000)}1`)).toContain('at most 2 digits');
    expect(performance.now() - began).toBeLessThan(1000);
  });
});
