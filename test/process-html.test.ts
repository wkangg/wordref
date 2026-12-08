import { describe, expect, mock, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import wordref, { processHtml, type WordResult } from '../src/index.js';

const html = readFileSync(new URL('./fixtures/enfr-rainbow.html', import.meta.url), 'utf8');

describe('processHtml (en -> fr "rainbow")', () => {
  const result = processHtml(html);

  test('word and pronunciation', () => {
    expect(result.word).toBe('rainbow');
    expect(result.pronWR).toBe('/ˈreɪnbəʊ/');
  });

  test('audio files', () => {
    expect(result.audio).toContain('/audio/en/us/us/en069238.mp3');
    expect(result.audio.every(a => a.endsWith('.mp3'))).toBe(true);
  });

  test('sections', () => {
    expect(result.translations.map(s => s.title)).toEqual(['Principal Translations', 'Compound Forms']);
  });

  test('principal translation with examples', () => {
    expect(result.translations[0]?.translations[0]).toEqual({
      from: 'rainbow',
      fromType: 'n',
      fromSense: '(arc of colour)',
      to: 'arc-en-ciel',
      toType: 'nm',
      toSense: '',
      example: {
        from: ['After the rain, the sun reappeared and Daisy saw a rainbow arching over the fields.'],
        to: ['Après la pluie, le soleil est réapparu et Daisy a vu un arc-en-ciel au-dessus des champs.']
      }
    });
  });

  test('compound forms', () => {
    const trout = result.translations[1]?.translations.find(t => t.from === 'rainbow trout');
    expect(trout).toMatchObject({ to: 'truite arc-en-ciel', toType: 'nf', fromSense: '(variety of fish)' });
  });
});

describe('processHtml (en -> es "run", verbs)', () => {
  const result = processHtml(readFileSync(new URL('./fixtures/enes-run.html', import.meta.url), 'utf8'));
  const all = result.translations.flatMap(s => s.translations);
  const find = (to: string, fromSense: string) => all.find(t => t.to === to && t.fromSense === fromSense);

  test('drops conjugation links', () => {
    expect(all.find(t => t.from === 'run' && t.fromSense === '(sprint, jog)')?.to).toBe('correr');
    expect(all.some(t => t.to.includes('⇒'))).toBe(false);
  });

  test('reads target-language senses into toSense, not fromSense', () => {
    expect(find('tener', '(maintain a business)')?.toSense).toBe('(ser propietario)');
    expect(find('ejecutar', '(computer, etc.: use)')?.toSense).toBe('(programa, código)');
  });

  test('extra translations inherit the entry and examples stay on the entry', () => {
    const entry = find('manejar, usar', '(operate a machine)');
    const extra = find('operar', '(operate a machine)');
    expect(entry?.example.to).toEqual(['¿Sabes manejar un generador de gas?']);
    expect(extra).toMatchObject({ from: 'run [sth]', fromType: 'vtr', example: { from: [], to: [] } });
  });

  test('target examples that follow an extra translation belong to it', () => {
    const late = all.filter(t => t.from === 'run late');
    expect(late.map(t => [t.to, t.example.to.length])).toEqual([
      ['estar llegando tarde', 1],
      ['ir con retraso, ir tarde', 1]
    ]);
    expect(late[1]?.example.to[0]).toContain('voy con retraso');
  });
});

describe('lookup errors (stubbed fetch)', () => {
  // `run` returns unknown: bun:test types `.rejects.toThrow()` as void though it's a promise
  const stub = async (response: Response, run: () => unknown) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = mock(() => Promise.resolve(response)) as unknown as typeof fetch;
    try {
      await run();
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  test('HTTP errors reject', () =>
    stub(new Response('', { status: 404 }), () => expect(wordref('rainbow')).rejects.toThrow('HTTP 404')));

  test('HTTP status survives a failing body cancel', () => {
    const body = new ReadableStream({ cancel: () => Promise.reject(new Error('cancel failed')) });
    return stub(new Response(body, { status: 503 }), () => expect(wordref('rainbow')).rejects.toThrow('HTTP 503'));
  });

  test('bot-check page rejects', () =>
    stub(new Response('<script>document.cookie = "nginx_wr_human=1"</script>'), () =>
      expect(wordref('rainbow')).rejects.toThrow('bot-check')
    ));

  test('null options are accepted', () =>
    stub(new Response(html), async () => {
      expect((await wordref('rainbow', 'en', 'fr', null)).word).toBe('rainbow');
    }));
});

describe('input validation', () => {
  test('rejects unsupported pairs', async () => {
    await expect(wordref('rainbow', 'en', 'xx')).rejects.toThrow('Unsupported language pair');
    await expect(wordref('rainbow', 'fr', 'fr')).rejects.toThrow('Unsupported language pair');
    await expect(wordref('rainbow', 'e', 'nfr')).rejects.toThrow('Unsupported language pair');
  });

  test('rejects empty words', async () => {
    await expect(wordref('  ')).rejects.toThrow(TypeError);
  });
});

describe('deprecated callback', () => {
  test('is called with the result and warns once', async () => {
    const realFetch = globalThis.fetch;
    const emitWarning = spyOn(process, 'emitWarning').mockImplementation(() => {});
    globalThis.fetch = mock(() => Promise.resolve(new Response(html))) as unknown as typeof fetch;
    try {
      const callback = mock((result: WordResult) => result.word.toUpperCase());
      expect(await wordref('rainbow', 'en', 'fr', callback)).toBe('RAINBOW');
      expect(callback.mock.calls[0]?.[0].word).toBe('rainbow');
      // Default languages with a callback (also checks the overload types)
      expect(await wordref('rainbow', undefined, undefined, r => r.translations.length)).toBe(2);
      expect(emitWarning).toHaveBeenCalledTimes(1);
      expect(emitWarning.mock.calls[0]?.[1]).toMatchObject({ type: 'DeprecationWarning', code: 'WORDREF_CALLBACK' });
    } finally {
      globalThis.fetch = realFetch;
      emitWarning.mockRestore();
    }
  });
});

describe.skipIf(process.env.LIVE !== '1')('live (LIVE=1)', () => {
  test('looks up a word on wordreference.com', async () => {
    const result = await wordref('rainbow', 'en', 'fr');
    expect(result.word).toBe('rainbow');
    expect(result.translations.length).toBeGreaterThan(0);
  }, 15000);
});
