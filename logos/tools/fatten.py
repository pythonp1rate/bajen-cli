# Makes a fatter version of an ANSI Shadow figlet logo: the solid blocks get thicker,
# and the thin shadow lines are redrawn around them the same way the font draws them.
import sys, collections, subprocess
src, times = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 1
import os
train = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ansi-shadow-sample.txt')

def grid(lines):
    w = max(len(x) for x in lines); return [x.ljust(w) for x in lines]
def feats(m, r, c):
    def f(rr, cc): return 1 if 0 <= rr < len(m) and 0 <= cc < len(m[0]) and m[rr][cc] else 0
    return tuple(f(r+dr, c+dc) for dr in (-1, 0, 1) for dc in (-1, 0, 1))

# learn shadow characters from real ANSI Shadow output
table = collections.defaultdict(collections.Counter)
block = []
for l in open(train).read().split('\n') + ['']:
    if l.strip(): block.append(l); continue
    if block:
        g = grid(block); m = [[ch == '█' for ch in row] for row in g]
        for r in range(len(g)):
            for c in range(len(g[0])):
                if not m[r][c]: table[feats(m, r, c)][g[r][c]] += 1
        block = []

g = grid([l.rstrip() for l in open(src) if l.strip()])
mask = [[ch == '█' for ch in row] for row in g]
# The strokes (narrow pieces found in at least 2 rows) get thicker by repeating their
# first column; everything else (bars, curves, gaps) keeps its shape.
rows = len(mask)
for _ in range(times):
    def short(row, c):  # this block is part of a narrow piece (a stroke), not a long bar
        if not row[c]: return False
        a = c
        while a > 0 and row[a-1]: a -= 1
        b = c
        while b + 1 < len(row) and row[b+1]: b += 1
        return b - a + 1 <= 2 * (_ + 1) + 1
    upright = [sum(short(row, c) for row in mask) >= 2 for c in range(len(mask[0]))]
    first = {c for c in range(len(upright)) if upright[c] and (c == 0 or not upright[c-1])}
    mask = [[v for c, v in enumerate(row) for v in ([v, v] if c in first else [v])] for row in mask]

H, W = len(mask) + 1, len(mask[0]) + 1
mask = [row + [False] for row in mask] + [[False] * W]
out = []
for r in range(H):
    line = ''
    for c in range(W):
        if mask[r][c]: line += '█'; continue
        k = feats(mask, r, c)
        if k in table: ch = table[k].most_common(1)[0][0]
        else:
            # pattern the font never shows: fall back to the nearest simple line
            up = mask[r-1][c] if r else False; left = mask[r][c-1] if c else False; ul = mask[r-1][c-1] if r and c else False
            ch = '║' if left and not up else '═' if up and not left else '╝' if up and left else ' '
        line += ch
    out.append(line.rstrip())
print('\n'.join(l for l in out if l.strip()))
