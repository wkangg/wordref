import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';

export interface Translation {
  from: string;
  fromType: string;
  fromSense: string;
  to: string;
  toType: string;
  toSense: string;
  example: { from: string[]; to: string[] };
}

export interface TranslationSection {
  title: string;
  translations: Translation[];
}

export interface WordResult {
  word: string;
  pronWR: string;
  /** Paths relative to https://www.wordreference.com */
  audio: string[];
  translations: TranslationSection[];
}

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Parse a wordreference.com results page. */
export default function processHtml(html: string): WordResult {
  const $ = cheerio.load(html);

  const pron = $('.pronWR').first().clone();
  pron.children('span').remove();

  return {
    word: clean($('.headerWord').first().text()),
    pronWR: clean(pron.text()),
    audio: parseAudio(html),
    translations: $('table.WRD')
      .toArray()
      .map(table => parseTable($, $(table)))
      .filter(section => section.translations.length > 0)
  };
}

function parseAudio(html: string): string[] {
  const match = html.match(/audioFiles\s*=\s*\[([^\]]*)\]/);
  if (!match?.[1]) return [];
  return [...match[1].matchAll(/'([^']+)'|"([^"]+)"/g)].flatMap(m => m[1] ?? m[2] ?? []);
}

function parseTable($: CheerioAPI, table: Cheerio<Element>): TranslationSection {
  const header = table.find('tr.wrtopsection td').first();
  const section: TranslationSection = {
    title: header.attr('title') || clean(header.text()),
    translations: []
  };

  // The entry (row with an id) that following extra-translation rows and source examples belong to
  let entry: Translation | undefined;
  // First translation since the entry or the last example row; target examples belong to it
  let group: Translation | undefined;
  let afterExample = false;

  table.find('tr.odd, tr.even').each((_, el) => {
    const row = $(el);
    let translation: Translation | undefined;

    if (row.find('.FrEx').length) {
      entry?.example.from.push(clean(row.find('.FrEx').text()));
      afterExample = true;
    } else if (row.find('.ToEx').length) {
      group?.example.to.push(clean(row.find('.ToEx').text()));
      afterExample = true;
    } else if (row.attr('id')) {
      translation = entry = parseTranslation(row);
    } else if (entry && row.find('.ToWrd').length) {
      // Extra translation of the entry (no FrWrd of its own)
      const { from, fromType, fromSense } = entry;
      translation = { ...parseTranslation(row), from, fromType, fromSense };
    }

    if (translation) {
      section.translations.push(translation);
      if (afterExample || translation === entry) group = translation;
      afterExample = false;
    }
  });

  return section;
}

function parseTranslation(row: Cheerio<Element>): Translation {
  const fr = row.children('.FrWrd');
  const to = row.children('.ToWrd').clone();
  // The middle cell holds the source sense plus any target-language sense (.dsense / .To2)
  const sense = row.children('.ToWrd').prev('td').clone();

  const toType = clean(to.find('em.POS2').text());
  const toSense = clean(sense.find('.dsense, .To2').text());
  sense.find('.dsense, .To2').remove();
  to.find('em.POS2, .tooltip, a.conjugate').remove();

  return {
    from: clean(fr.find('strong').text()),
    fromType: clean(fr.find('em.POS2').text()),
    fromSense: clean(sense.text()),
    to: clean(to.text()),
    toType,
    toSense,
    example: { from: [], to: [] }
  };
}
