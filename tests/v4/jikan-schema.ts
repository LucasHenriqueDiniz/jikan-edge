import { readFileSync } from 'node:fs';

// Holds an answer to Jikan's official schema, more strictly than the schema asks. None of its 126 schemas has
// `required`, so a validator would take `{}` for an anime: here every declared field has to be present, a
// field that is not declared is an error, and `null` is only for the fields that say so.

interface Schema {
  $ref?: string;
  type?: string;
  nullable?: boolean;
  properties?: Record<string, Schema>;
  items?: Schema;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  enum?: unknown[];
}
interface Document {
  components: { schemas: Record<string, Schema> };
  paths: Record<string, { get: { responses: Record<string, { content: Record<string, { schema: Schema }> }> } }>;
}
const document = JSON.parse(readFileSync('tests/fixtures/jikan/api-docs.json', 'utf8')) as Document;

export interface Difference {
  /** The field, with `[]` for an entry of a list: `data[].favorites`. */
  field: RegExp;
  allow: 'extra' | 'missing' | 'null' | 'type' | 'value';
  why: string;
}

/**
 * Where Jikan's own answers disagree with its schema, read in the answers the web archive kept. The answer
 * wins: it is what the clients were written against.
 */
export const REAL_ANSWERS: Difference[] = [
  { field: /trailer\.images$/, allow: 'extra', why: 'every real trailer has it' },
  { field: /(aired|published)\.string$/, allow: 'extra', why: 'the schema puts it inside `prop`' },
  { field: /(aired|published)\.prop\.string$/, allow: 'missing', why: 'the real one is outside `prop`' },
  { field: /data(\[\])?\.scored$/, allow: 'extra', why: 'a duplicate of `score` on every real manga' },
  { field: /data(\[\])?\.title_synonyms$/, allow: 'extra', why: 'on every real manga, and not declared for it' },
  { field: /data\[\]\.favorites$/, allow: 'extra', why: 'on every real entry of a cast' },
  { field: /jpg\.small_image_url$/, allow: 'missing', why: 'a real character has it on the `webp` alone' },
  { field: /data(\[\])?\.(rating|status|type)$/, allow: 'value', why: 'the enumerations lack values it answers' },
  { field: /^pagination(\.(current_page|items))?$/, allow: 'extra', why: 'the archived lists have it' },
  { field: /data\[\]\.images$/, allow: 'missing', why: 'the archived pictures are not inside `images`' },
  { field: /data\[\]\.(jpg|webp)$/, allow: 'extra', why: 'the same' },
  { field: /data\[\]\.(url|votes)$/, allow: 'extra', why: 'the schema puts them beside the entries of the list' },
  { field: /data\[\]\.date$/, allow: 'extra', why: 'on every archived recommendation' },
  { field: /episodes\[\]\.mal_id$/, allow: 'type', why: 'the archived episodes to watch have a number' },
  { field: /data\.(updates\.)?manga\[\]\.volumes_(read|total)$/, allow: 'missing', why: 'on no archived update' },
  { field: /data\[\]\.chapters_read$/, allow: 'extra', why: 'on every archived review of a manga' },
  { field: /data\[\]\.episodes_watched$/, allow: 'null', why: 'null on a finished review' },
  { field: /^data\.(favorites|updates|about)$/, allow: 'extra', why: "the code of Jikan's full profile answers them" },
  { field: /characters\[\]\.(type|title)$/, allow: 'missing', why: 'a character has a name, and neither of these' },
  { field: /people\[\]\.images\.webp$/, allow: 'missing', why: 'a person has only the `jpg`' },
];

/** What a title or a character that is not stored here cannot say. Jikan had every one of them stored. */
export const NOT_STORED: Difference[] = [
  { field: /data\[\]\.status$/, allow: 'null', why: 'no list prints the status' },
  { field: /data\[\]\.favorites$/, allow: 'null', why: 'a search prints no favorites' },
  { field: /data\[\]\.count$/, allow: 'null', why: 'only the directory counts the titles' },
];

function resolve(schema: Schema): Schema {
  if (!schema.$ref) return schema;
  return resolve(document.components.schemas[schema.$ref.split('/').at(-1) as string]);
}

/** What the page of MyAnimeList that is read does not print, or prints and /v1 does not keep. */
export const NOT_PRINTED: Difference[] = [
  { field: /data\[\]\.(forum_url|comments)$/, allow: 'null', why: 'printed beside the news, and not kept by /v1' },
  { field: /data\[\]\.(category|created)$/, allow: 'null', why: 'the list of clubs has neither' },
  { field: /access$/, allow: 'null', why: 'no page says it to who is not signed in' },
  { field: /data\[\]\.last_online$/, allow: 'null', why: 'a search of users has the day they joined' },
  { field: /data\[\]\.(volumes|chapters)_(read|total)$/, allow: 'null', why: 'MyAnimeList has it as unknown' },
];

/** The fields of an object schema, with the ones it takes from others. Null when it is not an object. */
function fieldsOf(raw: Schema): Record<string, Schema> | null {
  const schema = resolve(raw);
  // One list has the fields of its entries beside them, and is a list.
  if (schema.type === 'array') return null;
  if (schema.allOf) {
    const parts = schema.allOf.map(fieldsOf).filter((part) => part !== null);
    return parts.length > 0 ? Object.assign({}, ...parts) : null;
  }
  return schema.properties ?? null;
}

function check(raw: Schema, value: unknown, at: string, allowed: Difference[], problems: string[]): void {
  const schema = resolve(raw);
  const allows = (kind: Difference['allow'], field = at) =>
    allowed.some((difference) => difference.allow === kind && difference.field.test(field));
  if (value === null) {
    if (!schema.nullable && !allows('null')) problems.push(`${at} is null`);
    return;
  }
  const alternatives = schema.oneOf ?? schema.anyOf;
  if (alternatives) {
    const tries = alternatives.map((alternative) => {
      const found: string[] = [];
      check(alternative, value, at, allowed, found);
      return found;
    });
    problems.push(...tries.sort((a, b) => a.length - b.length)[0]);
    return;
  }
  const fields = fieldsOf(schema);
  if (fields) {
    if (typeof value !== 'object' || Array.isArray(value)) {
      problems.push(`${at} is not an object`);
      return;
    }
    const object = value as Record<string, unknown>;
    for (const [name, field] of Object.entries(fields)) {
      const path = at ? `${at}.${name}` : name;
      if (name in object) check(field, object[name], path, allowed, problems);
      else if (!allows('missing', path)) problems.push(`${path} is missing`);
    }
    for (const name of Object.keys(object)) {
      const path = at ? `${at}.${name}` : name;
      if (!(name in fields) && !allows('extra', path)) problems.push(`${path} is not in the schema`);
    }
    return;
  }
  const single = schema.allOf?.length === 1 ? resolve(schema.allOf[0]) : schema;
  if (single.type === 'array') {
    if (!Array.isArray(value)) problems.push(`${at} is not a list`);
    else for (const entry of value) check(single.items as Schema, entry, `${at}[]`, allowed, problems);
    return;
  }
  const kinds: Record<string, (candidate: unknown) => boolean> = {
    string: (candidate) => typeof candidate === 'string',
    integer: Number.isInteger,
    number: (candidate) => typeof candidate === 'number',
    float: (candidate) => typeof candidate === 'number',
    boolean: (candidate) => typeof candidate === 'boolean',
  };
  const kind = kinds[single.type ?? ''];
  if (!kind) problems.push(`${at} has a schema this check does not know: ${single.type}`);
  else if (!kind(value) && !allows('type')) problems.push(`${at} is ${typeof value}, not ${single.type}`);
  if (single.enum && !single.enum.includes(value) && !allows('value')) problems.push(`${at} cannot be ${value}`);
}

/** What is wrong with the answer of a route of Jikan's, written as its schema writes it: `/anime/{id}`. */
export function schemaProblems(route: string, body: unknown, allowed: Difference[] = REAL_ANSWERS): string[] {
  const problems: string[] = [];
  const schema = document.paths[route].get.responses['200'].content['application/json'].schema;
  check(schema, body, '', allowed, problems);
  return [...new Set(problems)];
}

interface Parameter {
  $ref?: string;
  name?: string;
  in?: string;
}

/** The query parameters the schema gives a route, written with its own names in braces. */
export function queryNames(route: string): string[] {
  const { paths, components } = document as unknown as {
    paths: Record<string, { get: { parameters?: Parameter[] } }>;
    components: { parameters: Record<string, Parameter> };
  };
  return (paths[route].get.parameters ?? [])
    .map((entry) => (entry.$ref ? components.parameters[entry.$ref.split('/').at(-1) as string] : entry))
    .filter((parameter) => parameter.in === 'query')
    .map((parameter) => parameter.name as string);
}
