# Makes public/cut.bin and public/body.bin: the two nets that cut a person out, and the code that runs them, small
# enough for a phone.
#
#   pip install onnx onnxruntime numpy ziglang
#   python3 scripts/cutout/make.py selfie.onnx body.onnx
#
# The first is quick and good at edges: MediaPipe's selfie segmentation (Google, Apache 2.0), onnx/model.onnx from
# https://huggingface.co/onnx-community/mediapipe_selfie_segmentation
# The second knows a body when it sees one, hat, hood and all: PP-HumanSeg v2 Lite (PaddlePaddle, Apache 2.0),
# model.onnx from https://huggingface.co/clickup/pp-humansegv2-lite-onnx

import json, os, struct, subprocess, sys, tempfile
import numpy as np, onnx, onnxruntime as ort
from onnx import helper, numpy_helper as nh

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, '..', '..', 'public')
ACT = {'Relu': 1, 'HardSwish': 2, 'Sigmoid': 3}
FIRST, PW, DW, GAP, SCALE, ADD, GROW, LAST, POOL, CAT = range(10)
eight = lambda n: (n + 7) // 8 * 8


class Net:
    """A net as a list of steps, and its numbers laid out the way cut.c reads them. `side` is what it was trained on. A
    size is written as how many times smaller than the picture it is, and 0 is one number a channel."""

    def __init__(self, graph, side, byte):
        """`byte`: what a byte of the picture is multiplied by, and what's added to it."""
        ini = {t.name: nh.to_array(t) for t in graph.initializer}
        self.side, self.runs, self.count, self.steps = side, [], 0, []
        pic = next(i.name for i in graph.input if i.name not in ini)
        self.shape, self.ids, self.sizes, self.says = {pic: (1, 4)}, {pic: 0}, [0], None
        # What's only there to work out how big something is, is worked out here instead.
        sums = set(ini) | {''}
        for n in graph.node:
            if n.op_type == 'Shape' or all(i in sums for i in n.input): sums.update(n.output)
        nodes = [n for n in graph.node if n.output[0] not in sums]
        users = {}
        for n in nodes:
            for i in n.input: users.setdefault(i, []).append(n)
        fused, same, steps = set(), {}, self.steps
        for n in nodes:
            if n.name in fused: continue
            a = {x.name: helper.get_attribute_value(x) for x in n.attribute}
            x, out, kind = same.get(n.input[0], n.input[0]), n.output[0], 0
            after = users.get(out, [])
            if n.op_type == 'Conv':
                if len(after) == 1 and after[0].op_type in ACT: kind = ACT[after[0].op_type]
                elif after and after[0].op_type == 'HardSigmoid':
                    steep = round(helper.get_attribute_value(next(q for q in after[0].attribute if q.name == 'alpha')), 3)
                    # Times itself, that's a hard swish. On its own it's a gate.
                    if len(after) == 2: assert after[1].op_type == 'Mul' and steep == 0.167; kind = 2; fused.add(after[0].name); after = after[1:]
                    else: assert steep == 0.2; kind = 4
                if kind: fused.add(after[0].name); out = after[0].output[0]
                self.conv(n, a, x, out, kind, ini, pic, byte)
                continue
            by, c = self.shape.get(x, (None, None))
            if n.op_type in ('ReduceMean', 'GlobalAveragePool'): steps.append([GAP, self.ids[x], self.new(out, 0, c), by, c])
            elif n.op_type == 'Mul':
                y = n.input[1]
                if self.shape[x][0] == 0: x, y = y, x
                by, c = self.shape[x]; steps.append([SCALE, self.ids[x], self.ids[y], self.new(out, by, c), by, c])
            elif n.op_type == 'Add':
                y = same.get(n.input[1], n.input[1]); assert self.shape[y] == self.shape[x]
                steps.append([ADD, self.ids[x], self.ids[y], self.new(out, by, c), by, c])
            elif n.op_type == 'Resize':
                to = side // int(ini[n.input[3]][2]) if len(n.input) > 3 and n.input[3] in ini else by // 2
                if self.says is not None: break  # The last thing it does is make its answer as big as the picture.
                if to == by: same[out] = x
                else: steps.append([GROW, self.ids[x], self.new(out, to, c), by, to, c])
            elif n.op_type == 'AveragePool':
                # Split four by four or two by two, however that was written down.
                size = {2: 4, 3: 2}[a['kernel_shape'][0]]; end = n
                while users[end.output[0]][0].op_type == 'Gather': end = users[end.output[0]][0]; fused.add(end.name)
                steps.append([POOL, self.ids[x], self.new(end.output[0], side // size, c), by, size, c])
            elif n.op_type == 'Concat':
                of = [same.get(i, i) for i in n.input]; cs = [self.shape[i][1] for i in of]; by = self.shape[of[0]][0]
                steps.append([CAT, [self.ids[i] for i in of], self.new(out, by, sum(cs)), by, cs])
            elif n.op_type == 'ConvTranspose': w = ini[n.input[1]]; steps.append([LAST, self.ids[x], by, c, self.put(w[:, 0].transpose(1, 2, 0)), float(ini[n.input[2]][0])])
            elif n.op_type != 'Sigmoid': raise Exception(n.op_type)
        self.rooms()

    def new(self, name, by, c):
        self.ids[name] = len(self.sizes); self.sizes.append((self.side // by) ** 2 * c if by else c); self.shape[name] = (by, c); return self.ids[name]

    def put(self, a, by_column=False):
        a = np.ascontiguousarray(a, dtype=np.float32); at = self.count; self.runs.append((a.reshape(-1, a.shape[-1]), by_column)); self.count += a.size; return at

    def conv(self, n, a, x, out, kind, ini, pic, byte):
        by, c = self.shape[x]
        w = ini[n.input[1]].astype(np.float32); b = ini[n.input[2]].astype(np.float32) if len(n.input) > 2 else np.zeros(w.shape[0], np.float32)
        s, k = a['strides'][0], w.shape[2]; p = a['pads'][0] if a.get('pads') else k // 2; o = w.shape[0]
        if o == 2:
            # Them or not, one against the other: how sure it is that it's them is all that's needed.
            w = np.concatenate([w[1:] - w[:1], np.zeros((7, *w.shape[1:]), np.float32)]); b = np.concatenate([b[1:] - b[:1], np.zeros(7, np.float32)]); o = 8
        if o % 8: b = np.pad(b, (0, eight(o) - o)); w = np.pad(w, ((0, eight(o) - o), (0, 0), (0, 0), (0, 0))); o = eight(o)
        if x == pic: self.steps.append([FIRST, self.new(out, by * s, o), by, o, self.put(w.transpose(2, 3, 1, 0), True), self.put(b), kind, p, *byte])
        elif a['group'] > 1: assert w.shape[1] == 1; self.steps.append([DW, self.ids[x], self.new(out, by * s, o), by, o, k, s, p, self.put(w[:, 0].transpose(1, 2, 0), True), self.put(b), kind])
        else:
            assert k == 1
            if w.shape[1] != c: w = np.pad(w, ((0, 0), (0, c - w.shape[1]), (0, 0), (0, 0)))
            self.steps.append([PW, self.ids[x], self.new(out, by, o), by, c, o, self.put(w[:, :, 0, 0].T, True), self.put(b), kind])
        if ini[n.input[1]].shape[0] == 2: self.says = self.ids[out]

    def rooms(self):
        """Who needs which room, and until when: what's done with is used again."""
        reads = lambda s: {FIRST: [], SCALE: s[1:3], ADD: s[1:3], CAT: s[1]}.get(s[0], [s[1]]) if s[0] != FIRST else []
        makes = lambda s: {FIRST: s[1:2], SCALE: s[3:4], ADD: s[3:4], LAST: []}.get(s[0], s[2:3])
        until = {t: i for i, s in enumerate(self.steps) for t in reads(s)}
        self.at, live, self.room = [0] * len(self.sizes), [], 0
        for i, s in enumerate(self.steps):
            for t in makes(s):
                size = eight(self.sizes[t]); live.sort(); spot = 0
                for a, b, _ in live:
                    if a - spot >= size: break
                    spot = max(spot, b)
                self.at[t] = spot; live.append((spot, spot + size, t)); self.room = max(self.room, spot + size)
            live = [x for x in live if until.get(x[2], -1) > i]


pad = lambda b, to=4, by=b' ': b + by * (-len(b) % to)
lean = lambda o: json.dumps(o, separators=(',', ':')).encode()

# ---------- The quick one, and the code ----------
with tempfile.TemporaryDirectory() as tmp:
    wasm = os.path.join(tmp, 'cut.wasm')
    subprocess.run([sys.executable, '-m', 'ziglang', 'cc', '--target=wasm32-freestanding', '-O3', '-msimd128', '-nostdlib', '-fvisibility=hidden', '-Wall',
                    '-Wl,--no-entry', '-Wl,--import-memory', '-Wl,--export-dynamic', '-Wl,--export=__heap_base', '-Wl,-z,stack-size=65536', '-Wl,--strip-all', '-o', wasm, os.path.join(HERE, 'cut.c')], check=True)
    code = open(wasm, 'rb').read()
    # What's worked out beforehand is, and the steps that only look after another one go into it.
    o = ort.SessionOptions(); o.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC; o.optimized_model_filepath = os.path.join(tmp, 'body.onnx')
    ort.InferenceSession(sys.argv[2], o, providers=['CPUExecutionProvider'])
    big = onnx.load(o.optimized_model_filepath).graph

net = Net(onnx.load(sys.argv[1]).graph, 256, [1 / 255, 0])
numbers = np.concatenate([a.ravel() for a, _ in net.runs]).astype('<f2').tobytes()
plan = pad(lean({'steps': net.steps, 'at': net.at, 'room': net.room}))
with open(os.path.join(PUBLIC, 'cut.bin'), 'wb') as f:
    f.write(struct.pack('<4sIII', b'CUT2', len(code), len(plan), net.count)); f.write(pad(code, by=b'\0')); f.write(plan); f.write(numbers)
    print(f'cut.bin: {len(net.steps)} steps, {net.count} numbers, {len(code)} bytes of code, {net.room * 4 / 1e6:.1f} MB of room, {f.tell()} bytes in all')

# ---------- The one that knows a body ----------
# Its numbers are a byte each, times how big the biggest one in their column is.
net = Net(big, 192, [2 / 255, -1])
runs, body = [], b''
for a, by_column in net.runs:
    rows, columns = a.shape
    if not by_column: runs.append([0, rows * columns]); body += pad(a.astype('<f2').tobytes()); continue
    most = np.abs(a).max(0) / 127; most[most == 0] = 1e-6; most = most.astype('<f4')
    runs.append([1, rows, columns]); body += most.tobytes() + pad(np.round(a / most).clip(-127, 127).astype('i1').tobytes(), by=b'\0')
plan = pad(lean({'steps': net.steps, 'at': net.at, 'room': net.room, 'says': net.says, 'side': net.side, 'runs': runs}))
with open(os.path.join(PUBLIC, 'body.bin'), 'wb') as f:
    f.write(struct.pack('<4sIII', b'BOD1', len(plan), net.count, 0)); f.write(plan); f.write(body)
    print(f'body.bin: {len(net.steps)} steps, {net.count} numbers, {net.room * 4 / 1e6:.1f} MB of room, {f.tell()} bytes in all')
