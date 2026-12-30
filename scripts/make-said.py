"""How words are said, for telling which ones sound alike (server/src/alike.mjs): server/models/said.txt.

Out of the CMU Pronouncing Dictionary (https://github.com/cmusphinx/cmudict, its license is in public/licenses.txt), one
letter a sound, the first way a word is said and no stress. `pip install cmudict`, then `python3 scripts/make-said.py`.
"""
import re
from pathlib import Path

import cmudict

LETTER = dict(AA='a', AE='@', AH='^', AO='o', AW='W', AY='Y', EH='e', ER='E', EY='A', IH='i', IY='I', OW='O', OY='9', UH='u', UW='U', B='b', CH='c', D='d', DH='D', F='f', G='g', HH='h', JH='j', K='k', L='l', M='m', N='n', NG='N', P='p', R='r', S='s', SH='S', T='t', TH='T', V='v', W='w', Y='y', Z='z', ZH='Z')
out = {}
for word, ways in cmudict.dict().items():
    if re.fullmatch(r"[a-z']{2,11}", word) and ways:
        out[word] = ''.join(LETTER[re.sub(r'\d', '', p)] for p in ways[0])
to = Path(__file__).parent.parent / 'server/models/said.txt'
to.write_text('\n'.join(f'{w} {p}' for w, p in sorted(out.items())))
print(len(out), 'words', to.stat().st_size, 'bytes')
