export interface Picture {
  imageUrl: string;
  thumbnailUrl: string | null;
}

// v3: an entry with no pictures is an empty list instead of an error.
export const PICTURES_PARSER_VERSION = 'pictures-html-v3';
