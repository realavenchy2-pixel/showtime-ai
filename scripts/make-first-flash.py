"""The first screen: a real phone take, a flash, and the video it became.

Makes everything the front door shows out of one vertical clip that turns from raw to finished partway through,
the way the app's own "Raw to finished" export does:

  assets/hero/flash.mp4   the loop, small and silent
  assets/hero/flash.jpg   half raw, half finished: what's up before the loop plays, or when a phone won't play it
  public/icons/share.jpg  the picture a shared link shows

  python3 scripts/make-first-flash.py raw-to-finished.mp4 --flash 2 [--start 0 --end 4] [--raw 0.5 --finished 2.5 --face 0.29] [--shared 4.4 --middle 0.42]

One take, start to finish: the screen says "Same take, finished" over the second half. About four seconds, and it
should end where it starts, since it loops.

Times are seconds into the clip that goes in. --raw and --finished are the two moments the still is cut from: the
same move, before and after, with no words up yet. --face is where their face is across the frame, 0 to 1: the still changes sides there.
Then put how long it stays raw in FIRST_FLASH (src/lib/examples.ts), and which part of it stays when the screen is
another shape (`keep`, the same as in scripts/postbuild-web.mjs). Needs ffmpeg and Pillow.
"""
import argparse
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont

FONTS = 'node_modules/@expo-google-fonts/sora'
SIZE = (720, 1280)

ask = argparse.ArgumentParser()
ask.add_argument('clip')
ask.add_argument('--flash', type=float, required=True)
ask.add_argument('--start', type=float, default=0)
ask.add_argument('--end', type=float)
ask.add_argument('--raw', type=float)
ask.add_argument('--finished', type=float)
ask.add_argument('--face', type=float, default=0.5)
ask.add_argument('--shared', type=float, help='the finished side of the shared picture: a moment with words on it')
ask.add_argument('--middle', type=float, help='what that side is centered on, across the frame, 0 to 1')
ask.add_argument('--crf', type=int, default=27)
at = ask.parse_args()
raw_at = at.flash - 0.5 if at.raw is None else at.raw
finished_at = at.flash + 0.6 if at.finished is None else at.finished
fill = f'scale={SIZE[0]}:{SIZE[1]}:force_original_aspect_ratio=increase,crop={SIZE[0]}:{SIZE[1]}'

os.makedirs('assets/hero', exist_ok=True)
cut = ['-ss', str(at.start)] + (['-to', str(at.end)] if at.end else [])
subprocess.run(['ffmpeg', '-v', 'error', '-y', *cut, '-i', at.clip, '-an', '-vf', f'{fill},fps=24', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0',
                '-preset', 'veryslow', '-crf', str(at.crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'assets/hero/flash.mp4'], check=True)


def frame(seconds):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(seconds), '-i', at.clip, '-frames:v', '1', '-vf', fill, f'{d}/f.png'], check=True)
        return Image.open(f'{d}/f.png').convert('RGB')


raw, finished = frame(raw_at), frame(finished_at)
seam = round(SIZE[0] * at.face)
still = raw.copy()
still.paste(finished.crop((seam, 0, *SIZE)), (seam, 0))
# The line between them comes in under the logo, which is over the top of it on a phone.
line = Image.new('L', SIZE, 0)
for y in range(SIZE[1]):
    ImageDraw.Draw(line).line((seam - 2, y, seam + 1, y), fill=max(0, min(255, round((y - 110) / 90 * 255))))
still.paste('white', (0, 0), line)
still.save('assets/hero/flash.jpg', quality=72, optimize=True, progressive=True)

# The shared link: the words on the left, the same split on the right.
W, H = 1200, 630
card = Image.new('RGB', (W, H), 'black')
half = (296, H)


def upright(im, middle):
    """Them, from the hat down, at the height of the card."""
    k = 0.62
    im = im.resize((round(SIZE[0] * k), round(SIZE[1] * k)), Image.LANCZOS)
    x = max(0, min(im.width - half[0], round(im.width * middle) - half[0] // 2))
    return im.crop((x, 40, x + half[0], 40 + H))


card.paste(upright(raw, at.face), (W - half[0] * 2 - 4, 0))
card.paste(upright(finished if at.shared is None else frame(at.shared), at.middle or at.face), (W - half[0], 0))
draw = ImageDraw.Draw(card)
draw.rectangle((W - half[0] - 4, 0, W - half[0] - 1, H), fill='white')
font = lambda weight, name, px: ImageFont.truetype(f'{FONTS}/{weight}/{name}.ttf', px)
logo = Image.open('public/icons/logo.png').convert('RGBA')
logo = logo.resize((270, round(logo.height * 270 / logo.width)), Image.LANCZOS)
card.paste(logo, (52, 56), logo)
# The same words as the first screen (src/components/FrontDoor.tsx).
draw.multiline_text((56, 168), 'Drop your song.\nDo one take.\nPost a music video.', font=font('700Bold', 'Sora_700Bold', 47), fill='white', spacing=14)
draw.multiline_text((56, 390), 'Your first video is free.', font=font('600SemiBold', 'Sora_600SemiBold', 29), fill=(161, 161, 181), spacing=10)
# Who's directing, the way she sits in the corner of a call.
nova = Image.open('assets/directors/nova.jpg').convert('RGB')
side = min(nova.size)
nova = nova.crop(((nova.width - side) // 2, 0, (nova.width + side) // 2, side)).resize((84, 84), Image.LANCZOS)
round_ = Image.new('L', (84 * 4, 84 * 4), 0)
ImageDraw.Draw(round_).ellipse((0, 0, 84 * 4 - 1, 84 * 4 - 1), fill=255)
card.paste(nova, (56, 494), round_.resize((84, 84), Image.LANCZOS))
draw.text((160, 520), 'Nova, your AI director', font=font('600SemiBold', 'Sora_600SemiBold', 25), fill='white')
for x, words in ((W - half[0] * 2 + 14, 'RAW'), (W - half[0] + 18, 'FINISHED')):
    f = font('600SemiBold', 'Sora_600SemiBold', 19)
    w = draw.textlength(words, font=f)
    draw.rounded_rectangle((x, H - 58, x + w + 28, H - 22), radius=18, fill=(7, 7, 10))
    draw.text((x + 14, H - 52), words, font=f, fill='white')
card.save('public/icons/share.jpg', quality=86, optimize=True)
for path in ('assets/hero/flash.mp4', 'assets/hero/flash.jpg', 'public/icons/share.jpg'):
    print(path, os.path.getsize(path) // 1024, 'KB')
