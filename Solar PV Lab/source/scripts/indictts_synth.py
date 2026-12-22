#!/usr/bin/env python3
"""Batch helper for build_audio.py: AI4Bharat Indic-TTS (FastPitch + HiFi-GAN, Coqui TTS) -> 22.05 kHz WAV files.

Runs in its own Python because Coqui needs Python 3.10-3.12:
  pip install "torch==2.8.*" coqui-tts "transformers>=4.57,<5" soundfile
Models: https://github.com/AI4Bharat/Indic-TTS/releases/tag/v1-checkpoints-release  (e.g. or.zip, unzipped)

  python indictts_synth.py <model dir, e.g. models/or> <speaker: female|male> <jobs.json: [[text, out.wav], ...]>
The model is loaded once for all clips.
"""
import json, os, sys
import numpy as np, soundfile as sf
from TTS.utils.synthesizer import Synthesizer

model, speaker, jobs = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3], encoding='utf8'))
fp, hg = os.path.join(model, 'fastpitch'), os.path.join(model, 'hifigan')
spk = os.path.join(fp, 'speakers.pth')
cfg = json.load(open(os.path.join(fp, 'config.json'), encoding='utf8'))   # the released config points at the trainer's own paths
cfg['speakers_file'] = cfg['model_args']['speakers_file'] = spk
local_cfg = os.path.join(fp, 'config_local.json')
json.dump(cfg, open(local_cfg, 'w', encoding='utf8'), ensure_ascii=False)
syn = Synthesizer(tts_checkpoint=os.path.join(fp, 'best_model.pth'), tts_config_path=local_cfg, tts_speakers_file=spk,
                  vocoder_checkpoint=os.path.join(hg, 'best_model.pth'), vocoder_config=os.path.join(hg, 'config.json'), use_cuda=False)
# The vocabulary has the precomposed nukta letters only (Odia ଡ଼ ଢ଼ ୟ); text written as letter + nukta (U+0B3C) would lose the nukta
NUKTA = {'ଡ଼': 'ଡ଼', 'ଢ଼': 'ଢ଼', 'ଯ଼': 'ୟ'}
for text, out in jobs:
    for a, b in NUKTA.items(): text = text.replace(a, b)
    sf.write(out, np.array(syn.tts(text, speaker_name=speaker)), syn.output_sample_rate)
    print('ok', os.path.basename(out), flush=True)
