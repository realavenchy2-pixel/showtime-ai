"""The app's fonts for the web: the same six, down to the letters a page here can show, as WOFF2 in assets/fonts.

Whole, Inter is 340 KB a weight, and the first screen waits for all of them. Anything outside this set (Greek, Cyrillic,
emoji) falls back to the phone's own font, which is what happens to it in Sora anyway. The phone app keeps the full files.

  python3 scripts/make-web-fonts.py     (needs fonttools and brotli)
"""
import os
import subprocess

ROOT = 'node_modules/@expo-google-fonts'
FONTS = ['sora/600SemiBold/Sora_600SemiBold', 'sora/700Bold/Sora_700Bold', 'sora/800ExtraBold/Sora_800ExtraBold',
         'inter/400Regular/Inter_400Regular', 'inter/500Medium/Inter_500Medium', 'inter/600SemiBold/Inter_600SemiBold']
# Latin with every accent (loose ones too: that's how a Mac writes them in a file name), punctuation, money, and
# the few signs the app writes.
LETTERS = 'U+0020-007E,U+00A0-017F,U+0192,U+0218-021B,U+02C6-02DD,U+0300-0304,U+0306-030C,U+0323,U+0327-0328,U+1E00-1EFF,U+2002-200A,U+2010-2027,U+202F-203A,U+2044,U+20A0-20BF,U+2122,U+2190-2193,U+2212,U+2215,U+221E,U+2248,U+2260,U+2264-2265,U+25CF,U+2713'
FEATURES = 'kern,mark,mkmk,liga,calt,ccmp,locl,tnum'

os.makedirs('assets/fonts', exist_ok=True)
for path in FONTS:
    out = f'assets/fonts/{os.path.basename(path)}.woff2'
    subprocess.run(['pyftsubset', f'{ROOT}/{path}.ttf', f'--unicodes={LETTERS}', f'--layout-features={FEATURES}', '--flavor=woff2', f'--output-file={out}'], check=True)
    print(out, os.path.getsize(f'{ROOT}/{path}.ttf') // 1024, '->', os.path.getsize(out) // 1024, 'KB')
