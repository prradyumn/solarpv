#!/usr/bin/env python3
"""Lesson voice-over: one clip per spoken line, read straight from site/assets/text/strings.json.

  pip install edge-tts   ·   ffmpeg on PATH   ·   needs internet (only the lesson text is sent to the speech service)
  python source/scripts/build_lesson_audio.py en            all English clips
  python source/scripts/build_lesson_audio.py gu --only s02.instr,b.mod#1
  python source/scripts/build_lesson_audio.py --index       rebuild manifest.json + asset-sizes.json from the files on disk

A studio recording can replace any clip: save it under the same name as .opus and .m4a in site/assets/audio/<lang>/, then run --index.
"""
import asyncio, json, os, re, subprocess, sys, tempfile
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'site'); AUD = os.path.join(SITE, 'assets', 'audio')
VOICE = {'en': ('en-IN-NeerjaExpressiveNeural', '-4%'), 'gu': ('gu-IN-DhwaniNeural', '-6%')}
S = json.load(open(os.path.join(SITE, 'assets', 'text', 'strings.json'), encoding='utf8'))

def fname(k): return re.sub(r'[^A-Za-z0-9.]', '_', k)

def lines(lang):
    T = S[lang]; t = lambda k, **v: re.sub(r'\{(\w+)\}', lambda m: str(v.get(m[1], '')), T.get(k) or S['en'][k]); L = {}
    add = lambda k, *parts: L.__setitem__(k, ' '.join(p if re.search(r'[.!?…]$', p) else p + '.' for p in parts if p))
    pair = lambda k, title, body: add(k, t(title), t(body))
    for k in S['en']:
        if re.fullmatch(r's\d\dt?\.instr|s02\.ppe|s01\.film|hint\..*|where\..*|cfu\.\w+\.(q|hint|needArray)|b\.t\.\w+\.do|demo\.\d', k) and '{' not in t(k): add(k, t(k))
        if re.fullmatch(r'cfu\.\w+\.explain', k): add(k, t(k))
        if re.fullmatch(r'(ppe|hazard|comp|h)\.\w+\.f', k): pair(k, k[:-2], k)
        if re.fullmatch(r's2_\w+D', k): pair(k, k[:-1], k)
    for k in 'ballast structure tilt ajb dcdb inverter acdb meter earth la sw done installed dArray dBoard dOn'.split(): add('b.' + k, t('b.' + k))
    for n in range(1, 9): add(f'b.mod#{n}', t('b.mod', n=n))
    for n in (1, 2): add(f'b.str#{n}', t('b.str', n=n))
    for k in 'm.needEvidence m.dxCorrect m.remedyWrong m.solved'.split(): add(k, t(k))
    for k in [k for k in S['en'] if k.startswith('rm.')]: add('m.remedyShow#' + k, t('m.showFix') + ' ' + t(k))
    for k in ('m.allSolved', 'm.doneCloud', 'm.doneHeat', 'm.doneEarly', 'm.stillLow'):                 # the numbers are on the screen; the voice says the rest
        add(k + '#v', t(k + '.vo'))
    pair('sum.lead', 'sum.title', 'sum.lead')
    for a, b in (('tWelcome', 'tWelcomeB'), ('tour.panel', 'tour.panelB'), ('tour.side', 'tour.sideB'), ('tour.dock', 'tour.dockB'), ('tLang', 'tLangB'), ('tTheme', 'tThemeB'), ('tFs', 'tFsB'), ('tReplay', 'tReplayB')): pair(a, a, b)
    add('tExplore', t('tExplore')); add('demo.solar', t('demo.solar'))
    return {k: spoken(v, lang) for k, v in L.items()}

UNITS = {'en': [('MΩ', ' megaohms'), ('Ω', ' ohms'), ('°C', ' degrees Celsius'), ('°', ' degrees'), ('kWh', ' kilowatt hours'), ('kW', ' kilowatts'), ('W/m²', ' watts per square metre'), ('W', ' watts'), ('V', ' volts'), ('A', ' amperes')],
         'gu': [('MΩ', ' મેગાઓહ્મ'), ('Ω', ' ઓહ્મ'), ('°C', ' ડિગ્રી સેલ્સિયસ'), ('°', ' ડિગ્રી'), ('kWh', ' કિલોવોટ અવર'), ('kW', ' કિલોવોટ'), ('W/m²', ' વોટ પ્રતિ ચોરસ મીટર'), ('W', ' વોટ'), ('V', ' વોલ્ટ'), ('A', ' એમ્પિયર')]}
def spoken(s, lang):                                                       # symbols written out, so that they are read correctly
    s = re.sub(r'<[^>]+>', '', s).replace('|', ' ').replace('_', ' ')
    for u, w in UNITS[lang]: s = re.sub(r'(?<=\d)\s?' + re.escape(u) + r'(?![A-Za-z])', w, s)
    en = lang == 'en'
    s = s.replace('°C', 'degree Celsius' if en else 'ડિગ્રી સેલ્સિયસ')
    for a, b in (('≈', ' about ' if en else ' આશરે '), ('×', ' times ' if en else ' ગુણ્યા '), ('→', ', '), (' / ', ' or ' if en else ' અથવા '), ('IN +', 'IN plus' if en else 'IN પ્લસ'), ('IN −', 'IN minus' if en else 'IN માઇનસ'), ('−', ' minus ' if en else ' માઇનસ '), (' + ', ' plus ' if en else ' પ્લસ '), ('·', ',')): s = s.replace(a, b)
    return re.sub(r'\s+([.,])', r'\1', re.sub(r'\s+', ' ', s)).strip()

async def make(lang, only):
    import edge_tts
    os.makedirs(os.path.join(AUD, lang), exist_ok=True); sem = asyncio.Semaphore(6); voice, rate = VOICE[lang]; bad = []
    async def one(k, text):
        out = os.path.join(AUD, lang, fname(k))
        async with sem:
            for n in range(4):
                try:
                    with tempfile.TemporaryDirectory() as d:
                        mp3 = os.path.join(d, 'a.mp3'); await edge_tts.Communicate(text, voice, rate=rate).save(mp3)
                        enc = ['ffmpeg', '-y', '-loglevel', 'error', '-i', mp3, '-ac', '1']
                        await asyncio.to_thread(subprocess.run, enc + ['-c:a', 'libopus', '-b:a', '32k', out + '.opus', '-ac', '1', '-c:a', 'aac', '-b:a', '40k', out + '.m4a'], check=True)
                    return
                except Exception as e:
                    if n == 3: bad.append((k, str(e)[:80]))
                    await asyncio.sleep(1.5 * (n + 1))
    todo = {k: v for k, v in lines(lang).items() if (k in only if only else not os.path.exists(os.path.join(AUD, lang, fname(k) + '.m4a')))}
    await asyncio.gather(*(one(k, v) for k, v in todo.items())); print(lang, len(todo), 'clips, failed:', bad)

def index():
    mp, sp = os.path.join(AUD, 'manifest.json'), os.path.join(SITE, 'assets', 'asset-sizes.json')
    man, siz = json.load(open(mp, encoding='utf8')), json.load(open(sp, encoding='utf8'))
    siz = {k: v for k, v in siz.items() if not k.startswith('assets/audio/')}
    for lang in VOICE:
        man[lang] = {}
        for k in lines(lang):
            b = os.path.join(AUD, lang, fname(k))
            if os.path.exists(b + '.opus') and os.path.exists(b + '.m4a'):
                man[lang][k] = f'{lang}/{fname(k)}.opus'
                for e in ('.opus', '.m4a'): siz[f'assets/audio/{lang}/{fname(k)}{e}'] = os.path.getsize(b + e)
        print(lang, len(man[lang]), 'of', len(lines(lang)))
    json.dump(man, open(mp, 'w', encoding='utf8'), indent=1); json.dump(siz, open(sp, 'w', encoding='utf8'))

if __name__ == '__main__':
    a = sys.argv[1:]; only = set(a[a.index('--only') + 1].split(',')) if '--only' in a else None
    for l in [x for x in a if x in VOICE]: asyncio.run(make(l, only))
    if '--index' in a: index()
