import { z } from 'zod';
import type { Picture } from '../domain/picture';
import { ParserError } from './html';

export const pictureSchema = z.object({ imageUrl: z.string().url(), thumbnailUrl: z.string().url().nullable() });

// Where the pictures would be: under the section heading, or in place of it on the page of a person
// with none.
const SECTION = /Pictures<\/h2>|No additional pictures have been added yet\./i;
const PICTURE_FILE = /\/images\/(?:anime|manga|characters|voiceactors)\/\d/i;

export function parsePictures(html: string): Picture[] {
  const pictures: Picture[] = [];
  for (const match of html.matchAll(
    /<a href="([^"]+)"[^>]*class="js-picture-gallery"[^>]*>\s*<img[^>]*data-src="([^"]+)"/gi,
  )) {
    const parsed = pictureSchema.safeParse({ imageUrl: match[1], thumbnailUrl: match[2] });
    if (parsed.success) pictures.push(parsed.data);
  }
  if (pictures.length > 0) return pictures;
  // No picture is an answer only on a page that has the section and no picture file from there on. One
  // this parser could not read is a layout change, and must not replace the stored list with nothing.
  const section = html.search(SECTION);
  if (section === -1 || PICTURE_FILE.test(html.slice(section))) throw new ParserError('empty_pictures_page');
  return [];
}
