import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanText } from '../../src/domain/text';

// Texts exactly as they were stored in production on 2026-12-29.
const STORED: Record<string, string> = JSON.parse(readFileSync('tests/fixtures/stored-texts-real.json', 'utf8'));
const starting = (name: string) => STORED[Object.keys(STORED).find((key) => key.startsWith(name)) ?? ''];

describe('cleaning a stored text', () => {
  it('takes out the start of the next section', () => {
    expect(starting('character 743')).toMatch(/\(Source: Wikipedia\)\n\n<div$/);
    expect(cleanText(starting('character 743'))).toMatch(/\(Source: Wikipedia\)$/);
    expect(cleanText('No biography written.\n\n<div')).toBe('No biography written.');
  });

  it.each([
    ['character 736', 'na&iuml;ve', 'naïve'],
    ['character 1263', '&gamma;', 'γ'],
    ['person 492', '&radic;', '√'],
    ['review', '&quot;fun&quot;', '"fun"'],
  ])('writes the character of an entity: %s', (name, entity, written) => {
    expect(starting(name)).toContain(entity);
    expect(cleanText(starting(name))).toContain(written);
    expect(cleanText(starting(name))).not.toMatch(/&[a-z]+;/i);
  });

  it.each(['character 2:', 'character 1261', 'character 5'])('leaves a right text as it is: %s', (name) => {
    expect(starting(name)).toMatch(/[&>]/);
    expect(cleanText(starting(name))).toBe(starting(name));
  });

  it.each([
    'Heckler & Koch',
    'AT&T; R&D',
    'if a < b && c > d',
    '1 <3 2',
    'a <div> is written with <div',
    '&nobody;',
    '&#99999999;',
    '',
  ])('leaves %j as it is', (text) => {
    expect(cleanText(text)).toBe(text);
  });

  it.each([
    ...Object.values(STORED),
    '&amp;quot;x&amp;amp;quot;',
    '&#38;amp;lt;b&#x26;gt;',
    '&amp;#39;',
    'a&nbsp;b',
    '&amp;lt;div',
    'x\n\n&amp;lt;div\n&lt;div',
  ])('gives the same text the second time (%#)', (text) => {
    expect(cleanText(cleanText(text))).toBe(cleanText(text));
  });

  // Anybody can write a review. These took from 0.5 to 10 seconds; now, under 10 ms. The limit is loose for CI.
  it.each([
    ['15,000 empty lines', '\n'.repeat(15_000), '\n'.repeat(15_000)],
    ['60,000 empty lines', `x${'\n'.repeat(60_000)}y`, `x${'\n'.repeat(60_000)}y`],
    ['60,000 empty lines and a section', `x${'\n'.repeat(60_000)}<div`, 'x'],
    ['20,000 sections', `x${'\n<div'.repeat(20_000)}`, 'x'],
    ['an escape repeated by name', `&${'amp;'.repeat(20_000)}quot;`, '"'],
    ['an escape repeated by number', `&${'#038;'.repeat(10_000)}quot;`, '"'],
    ['an escape repeated in hexadecimal', `&${'#x026;'.repeat(10_000)}quot;`, '"'],
  ])('is quick with %s', (_, text, clean) => {
    const start = performance.now();
    const result = cleanText(text);
    expect(performance.now() - start).toBeLessThan(250);
    expect(result === clean).toBe(true);
  });
});
