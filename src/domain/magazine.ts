export interface Magazine {
  malId: number;
  name: string;
  count: number;
  url: string;
}

// v3: every magazine with parentheses in its name was left out, 41 of MAL's 1,503.
export const MAGAZINE_PARSER_VERSION = 'magazine-html-v3';
