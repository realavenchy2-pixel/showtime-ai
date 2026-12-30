# Makes public/cut.bin: the net that cuts a person out, and the code that runs it, in one small file for the phone.
#
#   pip install onnx numpy ziglang
#   python3 scripts/cutout/make.py model.onnx
#
# The model is MediaPipe's selfie segmentation (Google, Apache 2.0), from
# https://huggingface.co/onnx-community/mediapipe_selfie_segmentation/tree/main/onnx

import json, os, struct, subprocess, sys, tempfile
import numpy as np, onnx
from onnx import numpy_helper as nh

HERE = os.path.dirname(os.path.abspath(__file__))
SIDE = 256  # what it was trained on. Anything that divides by 16, up to this, works.
ACT = {'Relu': 1, 'HardSwish': 2, 'Sigmoid': 3}
FIRST, PW, DW, GAP, SCALE, ADD, UP, LAST = range(8)

g = onnx.load(sys.argv[1]).graph
ini = {t.name: nh.to_array(t).astype(np.float32) for t in g.initializer}
nodes = [n for n in g.node if n.op_type not in ('Shape', 'Slice', 'Concat', 'Constant', 'Cast')]
users = {}
for n in nodes:
    for i in n.input: users.setdefault(i, []).append(n)

# ---------- The net as a list of steps, and one run of numbers laid out the way cut.c reads them ----------
# A size is written as how many times smaller than the picture it is. 0 is one number a channel.
blob, count = [], 0
def put(a):
    global count
    a = np.ascontiguousarray(a, dtype=np.float32).ravel(); at = count; blob.append(a); count += len(a); return at

pic = next(i.name for i in g.input if i.name not in ini)
shape = {pic: (1, 4)}; ids = {pic: 0}; sizes = [0]; steps = []; fused = set()
def new(name, by, c):
    ids[name] = len(sizes); sizes.append((SIDE // by) ** 2 * c if by else c); shape[name] = (by, c); return ids[name]

for n in nodes:
    if n.name in fused: continue
    a = {x.name: (x.i if x.type == 2 else list(x.ints)) for x in n.attribute if x.type in (2, 7)}
    x, out, kind = n.input[0], n.output[0], 0
    after = users.get(out, [])
    if n.op_type == 'Conv' and len(after) == 1 and after[0].op_type in ACT:
        kind = ACT[after[0].op_type]; fused.add(after[0].name); out = after[0].output[0]
    by, c = shape.get(x, (None, None))
    if n.op_type == 'Conv':
        w, b = ini[n.input[1]], ini[n.input[2]]; s, k, p, o = a['strides'][0], w.shape[2], a['pads'][0], w.shape[0]
        assert o % 8 == 0
        if x == pic: steps.append([FIRST, new(out, by * s, o), by, o, put(w.transpose(2, 3, 1, 0)), put(b), kind])
        elif a['group'] > 1: assert w.shape[1] == 1; steps.append([DW, ids[x], new(out, by * s, o), by, o, k, s, p, put(w[:, 0].transpose(1, 2, 0)), put(b), kind])
        else: assert k == 1; steps.append([PW, ids[x], new(out, by, o), by, c, o, put(w[:, :, 0, 0].T), put(b), kind])
    elif n.op_type == 'ReduceMean': steps.append([GAP, ids[x], new(out, 0, c), by, c])
    elif n.op_type == 'Mul':
        y = n.input[1]
        if shape[x][0] == 0: x, y = y, x
        by, c = shape[x]; steps.append([SCALE, ids[x], ids[y], new(out, by, c), by, c])
    elif n.op_type == 'Add': assert shape[n.input[1]] == shape[x]; steps.append([ADD, ids[x], ids[n.input[1]], new(out, by, c), by, c])
    elif n.op_type == 'Resize': steps.append([UP, ids[x], new(out, by // 2, c), by, c])
    elif n.op_type == 'ConvTranspose': w = ini[n.input[1]]; steps.append([LAST, ids[x], by, c, put(w[:, 0].transpose(1, 2, 0)), float(ini[n.input[2]][0])])
    elif n.op_type == 'Sigmoid': pass
    else: raise Exception(n.op_type)

# Who needs which room, and until when: what's done with is used again.
reads = lambda s: {FIRST: [], SCALE: [s[1], s[2]], ADD: [s[1], s[2]]}.get(s[0], [s[1]])
makes = lambda s: {FIRST: s[1:2], SCALE: s[3:4], ADD: s[3:4], LAST: []}.get(s[0], s[2:3])
until = {t: i for i, s in enumerate(steps) for t in reads(s)}
at, live, room = [0] * len(sizes), [], 0
for i, s in enumerate(steps):
    for t in makes(s):
        size = (sizes[t] + 7) // 8 * 8; live.sort(); spot = 0
        for a, b, _ in live:
            if a - spot >= size: break
            spot = max(spot, b)
        at[t] = spot; live.append((spot, spot + size, t)); room = max(room, spot + size)
    live = [x for x in live if until.get(x[2], -1) > i]

# ---------- The code ----------
with tempfile.TemporaryDirectory() as tmp:
    wasm = os.path.join(tmp, 'cut.wasm')
    subprocess.run([sys.executable, '-m', 'ziglang', 'cc', '--target=wasm32-freestanding', '-O3', '-msimd128', '-nostdlib', '-fvisibility=hidden', '-Wall',
                    '-Wl,--no-entry', '-Wl,--import-memory', '-Wl,--export-dynamic', '-Wl,--export=__heap_base', '-Wl,-z,stack-size=65536', '-Wl,--strip-all', '-o', wasm, os.path.join(HERE, 'cut.c')], check=True)
    code = open(wasm, 'rb').read()

numbers = np.concatenate(blob).astype('<f2').tobytes()
plan = json.dumps({'steps': steps, 'at': at, 'room': room}, separators=(',', ':')).encode()
pad = lambda b: b + b' ' * (-len(b) % 4)
plan = pad(plan)
out = os.path.join(HERE, '..', '..', 'public', 'cut.bin')
with open(out, 'wb') as f:
    f.write(struct.pack('<4sIII', b'CUT1', len(code), len(plan), count)); f.write(code + b'\0' * (-len(code) % 4)); f.write(plan); f.write(numbers)
print(f'{len(steps)} steps, {count} numbers, {len(code)} bytes of code, {room * 4 / 1e6:.1f} MB of room, {os.path.getsize(out)} bytes in all')
