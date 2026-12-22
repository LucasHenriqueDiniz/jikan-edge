import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePictures } from '../../src/parsers/pictures.parser';

const html = readFileSync('tests/fixtures/pictures/anime-pics-valid.html', 'utf8');

describe('pictures parser', () => {
  it('extracts full-size and thumbnail image pairs', () => {
    const pictures = parsePictures(html);
    expect(pictures).toEqual([
      {
        imageUrl: 'https://cdn.myanimelist.net/images/anime/7/3791l.jpg',
        thumbnailUrl: 'https://cdn.myanimelist.net/images/anime/7/3791.jpg',
      },
      {
        imageUrl: 'https://cdn.myanimelist.net/images/anime/12/19609l.jpg',
        thumbnailUrl: 'https://cdn.myanimelist.net/images/anime/12/19609.jpg',
      },
    ]);
  });

  it.each(['anime-empty-real', 'character-empty-real', 'person-empty-real'])(
    'reads %s, a page with no picture added, as an empty list',
    (name) => {
      expect(parsePictures(readFileSync(`tests/fixtures/pictures/${name}.html`, 'utf8'))).toEqual([]);
    },
  );

  it('still refuses a page without the section, and one with pictures it cannot read', () => {
    expect(() => parsePictures('<h2>Information</h2>')).toThrow('empty_pictures_page');
    expect(() => parsePictures(html.replaceAll('js-picture-gallery', 'renamed'))).toThrow('empty_pictures_page');
    const renamed = readFileSync('tests/fixtures/pictures/person-pics-real.html', 'utf8')
      .replaceAll('js-picture-gallery', 'renamed')
      .replaceAll('picSurround', 'renamed');
    expect(() => parsePictures(renamed)).toThrow('empty_pictures_page');
  });
});
