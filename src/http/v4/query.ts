import type { AppContext } from '../app-context';
import { InvalidParameter } from './errors';

/** Jikan's page size, which is also the most a page can have. */
export const MAX_LIMIT = 25;

/**
 * The query of a `/v4` request, read by Jikan's rules: an empty value is no value, a bare `?sfw` is true,
 * and a name Jikan never had is ignored, as Jikan did.
 */
export class JikanQuery {
  private readonly params: URLSearchParams;

  constructor(
    c: AppContext,
    /** The parameters of the route, out of `JIKAN_QUERY`. Reading another one is a mistake in the route. */
    private readonly declared: readonly string[],
  ) {
    this.params = new URL(c.req.url).searchParams;
  }

  private raw(name: string): string | undefined {
    if (!this.declared.includes(name)) throw new Error(`"${name}" is not declared for this /v4 route`);
    // PHP keeps the last one of a repeated name.
    return this.params.getAll(name).at(-1);
  }

  text(name: string): string | undefined {
    return this.raw(name)?.trim() || undefined;
  }

  oneOf<T extends string>(name: string, values: readonly T[]): T | undefined {
    const value = this.text(name)?.toLowerCase();
    if (value === undefined) return undefined;
    const found = values.find((allowed) => allowed.toLowerCase() === value);
    if (found === undefined)
      throw new InvalidParameter(name, `The selected ${spoken(name)} is invalid. Accepted: ${values.join(', ')}.`);
    return found;
  }

  flag(name: string): boolean {
    const value = this.raw(name)?.trim().toLowerCase();
    if (value === undefined || value === 'false' || value === '0') return false;
    if (value === '' || value === 'true' || value === '1') return true;
    throw new InvalidParameter(name, `The ${spoken(name)} field must be true or false.`);
  }

  /** A flag that means something when it is false and nothing when it is absent. */
  optionalFlag(name: string): boolean | undefined {
    return this.raw(name) === undefined ? undefined : this.flag(name);
  }

  number(name: string, min: number, max: number): number | undefined {
    const text = this.text(name);
    if (text === undefined) return undefined;
    const value = Number(text);
    if (!/^\d+(\.\d+)?$/.test(text)) throw new InvalidParameter(name, `The ${spoken(name)} must be a number.`);
    if (value < min || value > max)
      throw new InvalidParameter(name, `The ${spoken(name)} must be between ${min} and ${max}.`);
    return value;
  }

  private count(name: string, fallback: number): number {
    const text = this.text(name);
    if (text === undefined) return fallback;
    if (!/^-?\d+$/.test(text)) throw new InvalidParameter(name, `The ${spoken(name)} must be an integer.`);
    if (Number(text) < 1) throw new InvalidParameter(name, `The ${spoken(name)} must be at least 1.`);
    return Number(text);
  }

  /** Anything that is not a page is the first one: Jikan answered `page=null`, which apps do send. */
  page(): number {
    const text = this.text('page') ?? '';
    return /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : 1;
  }

  limit(): number {
    const limit = this.count('limit', MAX_LIMIT);
    if (limit > MAX_LIMIT)
      throw new InvalidParameter('limit', `Value ${limit} is higher than the configured '${MAX_LIMIT}' max value.`);
    return limit;
  }

  ids(name: string): number[] {
    const text = this.text(name);
    if (text === undefined) return [];
    // A trailing comma is common in links built by joining a list.
    const parts = text
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.some((part) => !/^[1-9]\d{0,9}$/.test(part)))
      throw new InvalidParameter(name, `The ${spoken(name)} must be ids separated by commas.`);
    return [...new Set(parts.map(Number))];
  }

  date(name: string): string | undefined {
    const text = this.text(name);
    if (text === undefined) return undefined;
    const date = new Date(`${text}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(date.getTime()) || !date.toISOString().startsWith(text))
      throw new InvalidParameter(name, `The ${spoken(name)} does not match the format Y-m-d.`);
    return text;
  }
}

const spoken = (name: string) => name.replace(/_/g, ' ');
