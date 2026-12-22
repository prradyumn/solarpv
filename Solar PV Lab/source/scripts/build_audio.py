#!/usr/bin/env python3
"""Make narration audio (Ogg Opus + AAC) for Tamil (tl), Telugu (te), and Odia (od).

  pip install edge-tts          (free Microsoft Edge neural voices, needs internet)
  ffmpeg must be on PATH
  python scripts/build_audio.py tl te
  python scripts/build_audio.py en hi --only tree,shrub      (just these clips)

  Odia (od) has no Edge voice, so its .txt files use "indictts:or female": AI4Bharat Indic-TTS, a real female Odia speaker
  (FastPitch + HiFi-GAN, 22 kHz, runs locally). It needs Coqui TTS in a Python 3.10-3.12 environment (see scripts/indictts_synth.py):
    set INDICTTS_PYTHON=<that python.exe>   and   INDICTTS_MODELS=<folder holding the unzipped or/ model (or.zip, 1.5 GB)>
  python scripts/build_audio.py od

Each assets/audio/<lang>/<key>.txt has the voice on line 1 and the spoken text from line 2.
The script writes <key>.opus and <key>.m4a next to it, then updates the language in
assets/audio/manifest.json and the new files in assets/asset-sizes.json.
Voice line "edge:<voice>" uses Edge TTS; "indictts:<lang> <female|male>" uses AI4Bharat Indic-TTS;
"mms:<model>" uses a Hugging Face MMS-TTS (VITS) model. MMS has one (male) voice per language; " female" after the model
pitch-shifts it (~1.6x), which works but sounds muffled and warbly, so prefer indictts: where AI4Bharat has the language.
"""
import asyncio, json, os, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUD = os.path.join(ROOT, 'assets', 'audio')

_mms = {}
def mms_wav(model_id, text, wav):
    os.environ.setdefault('USE_TF', '0'); os.environ.setdefault('USE_FLAX', '0')   # transformers must not import TensorFlow
    if sys.version_info[:3] == (3, 9, 0): _fix_py390_typing()
    import torch, soundfile
    from transformers import VitsModel, AutoTokenizer
    if model_id not in _mms: _mms[model_id] = (VitsModel.from_pretrained(model_id), AutoTokenizer.from_pretrained(model_id))
    model, tok = _mms[model_id]; torch.manual_seed(0)   # VITS is stochastic: fixed seed = same clip every build
    with torch.no_grad(): w = model(**tok(text, return_tensors='pt')).waveform[0].numpy()
    soundfile.write(wav, w, model.config.sampling_rate)
    return model.config.sampling_rate

PITCH, FORMANT = 1.6, 1.17
def female_filter(sr):
    # rubberband moves the pitch with the formants kept, then asetrate + atempo moves pitch and formants together by FORMANT
    return (f'rubberband=pitch={PITCH / FORMANT:.4f}:formant=preserved:pitchq=quality,'
            f'asetrate={round(sr * FORMANT)},aresample={sr},atempo={1 / FORMANT:.4f}')

def _fix_py390_typing():
    # Python 3.9.0 typing.Union crashes on unhashable args ("unhashable type: 'list'") when transformers imports; fixed in 3.9.1
    import typing
    def flat(parameters):
        params = []
        for p in parameters:
            if isinstance(p, typing._UnionGenericAlias): params.extend(p.__args__)
            elif isinstance(p, tuple) and p and p[0] is typing.Union: params.extend(p[1:])
            else: params.append(p)
        out = []
        for p in params:
            if p not in out: out.append(p)
        return tuple(out)
    typing._remove_dups_flatten = flat

# Indic-TTS output: gate the faint vocoder hiss between words (gate only: a spectral denoiser dulls the consonants),
# then a plain gain to the loudness of the Edge clips (-21 LUFS; no compressor, which would lift the hiss again)
TARGET_LUFS = -21
INDIC_CLEAN = 'highpass=f=60,agate=threshold=0.01:ratio=6:range=0.01:attack=3:release=150'
def lufs(wav, af):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', wav, '-af', af + ',ebur128', '-f', 'null', '-'], capture_output=True, text=True)
    return float([l for l in r.stderr.splitlines() if l.strip().startswith('I:')][-1].split()[1])

def indictts_batch(model, speaker, jobs):
    # jobs: [(text, wav)]; one run of scripts/indictts_synth.py in the Coqui Python, so the model loads once
    py, models = os.environ.get('INDICTTS_PYTHON'), os.environ.get('INDICTTS_MODELS')
    if not (py and models): raise SystemExit('indictts: voices need INDICTTS_PYTHON and INDICTTS_MODELS (see the top of this file)')
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf8') as f: json.dump(jobs, f, ensure_ascii=False)
    try: subprocess.run([py, os.path.join(ROOT, 'scripts', 'indictts_synth.py'), os.path.join(models, model), speaker, f.name], check=True)
    finally: os.unlink(f.name)

async def one(edge_tts, voice, text, out, wav=None):
    with tempfile.TemporaryDirectory() as d:
        mp3 = os.path.join(d, 'a.wav' if voice.startswith('mms:') else 'a.mp3'); af = []
        if wav:   # already made by indictts_batch
            mp3 = wav; af = ['-af', f'{INDIC_CLEAN},volume={TARGET_LUFS - lufs(wav, INDIC_CLEAN):.2f}dB,alimiter=limit=0.89']
        elif voice.startswith('mms:'):
            model_id, *opts = voice[4:].split()
            sr = mms_wav(model_id, text, mp3)
            if 'female' in opts: af = ['-af', female_filter(sr)]
        else: await edge_tts.Communicate(text, voice).save(mp3)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', mp3, *af, '-c:a', 'libopus', '-b:a', '24k', '-ac', '1', out], check=True)
        m4a = os.path.splitext(out)[0] + '.m4a'
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', mp3, *af, '-c:a', 'aac', '-b:a', '32k', '-ac', '1', m4a], check=True)

async def main(langs, only=None):
    try: import edge_tts
    except ImportError: edge_tts = None   # only needed for edge: voices
    man_p = os.path.join(AUD, 'manifest.json'); man = json.load(open(man_p, encoding='utf8'))
    siz_p = os.path.join(ROOT, 'assets', 'asset-sizes.json'); siz = json.load(open(siz_p, encoding='utf8'))
    for lang in langs:
        folder = os.path.join(AUD, lang); entry = dict(man.get(lang, {})) if only else {}; clips = []
        for f in sorted(os.listdir(folder)):
            if not f.endswith('.txt') or (only and f[:-4] not in only): continue
            first, _, text = open(os.path.join(folder, f), encoding='utf8').read().partition('\n')
            clips.append((f[:-4], first.strip().replace('edge:', '', 1), text.strip()))
        tmp = tempfile.TemporaryDirectory(); made = {}
        for voice in {v for _, v, _ in clips if v.startswith('indictts:')}:
            model, speaker = (voice[9:].split() + ['female'])[:2]
            mine = {k: (t, os.path.join(tmp.name, k + '.wav')) for k, v, t in clips if v == voice}
            indictts_batch(model, speaker, list(mine.values())); made.update({k: w for k, (_, w) in mine.items()})
        for key, voice, text in clips:
            out = os.path.join(folder, key + '.opus')
            if not voice.startswith(('mms:', 'indictts:')) and edge_tts is None: raise SystemExit('pip install edge-tts')
            for attempt in range(3):
                try: await one(edge_tts, voice, text, out, made.get(key)); break
                except Exception as e:
                    if attempt == 2: raise
                    await asyncio.sleep(2)
            entry[key] = f'{lang}/{key}.opus'; siz[f'assets/audio/{lang}/{key}.opus'] = os.path.getsize(out)
            siz[f'assets/audio/{lang}/{key}.m4a'] = os.path.getsize(os.path.splitext(out)[0] + '.m4a')
            print(lang, key)
        tmp.cleanup(); man[lang] = entry
        json.dump(man, open(man_p, 'w', encoding='utf8'), ensure_ascii=False, indent=2)
        json.dump(siz, open(siz_p, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print('done: manifest.json and asset-sizes.json updated')

if __name__ == '__main__':
    # --only tree,shrub   rebuilds just those clips (the other entries of the language stay in the manifest)
    args, only = sys.argv[1:], None
    if '--only' in args: i = args.index('--only'); only = set(args[i + 1].split(',')); del args[i:i + 2]
    asyncio.run(main(args or ['tl'], only))
