"""Pose-aware correction of free feather ends on the studio white-fronted goose."""
from collections import defaultdict

import numpy as np
from scipy.spatial.transform import Rotation as R
from core import arr


def fit_free_tips(g, b, *, phases=None, repair=True):
    """Fit only outer coverts that emerge and re-enter the two underlying wing surfaces.
    Offline only. guide geometry, roots, primary feathers, normals, skeleton and
    clips are never written. Distances in the crossing test are millimetres.
    repair=False audits without mutating positions or skin weights."""
    if phases is None:
        phases = np.linspace(0.0, 1.0, 65)
    pr = g['meshes'][0]['primitives']
    q = next((p for p in pr if g['materials'][p['material']]['name'] == 'Scapulars and coverts'))
    points = arr(g, b, q['attributes']['POSITION'])[:, [0, 2, 1]]
    guides = [i for i, p in enumerate(pr) if g['materials'][p['material']]['name'] in {'Plumage / feather vane atlas', 'Covert field / matte continuous upper & underwing'}]
    assert len(guides) == 2 and len(points) % 35 == 0
    pos = []
    for pi in guides:
        p = pr[pi]
        v = arr(g, b, p['attributes']['POSITION'])[:, [0, 2, 1]]
        ix = arr(g, b, p['indices']).reshape(-1, 3)
        pos.append(v[ix])
    tr = np.concatenate(pos)
    xy = tr[:, :, :2]
    sz = 0.018
    grid = defaultdict(list)
    mi = np.floor(xy.min(1) / sz).astype(int)
    ma = np.floor(xy.max(1) / sz).astype(int)
    for i, ((ax, ay), (bx, by)) in enumerate(zip(mi, ma)):
        for x in range(ax, bx + 1):
            for y in range(ay, by + 1):
                grid[x, y].append(i)
    e0 = xy[:, 1] - xy[:, 0]
    e1 = xy[:, 2] - xy[:, 0]
    den = e0[:, 0] * e1[:, 1] - e0[:, 1] * e1[:, 0]
    ofs = []
    chosen = np.full(len(points), -1, dtype=int)
    barys = np.zeros((len(points), 3))
    counter = -1
    # Vertical ray against the actual triangles, not nearest free-standing vertices.
    for x, y, z in points:
        counter += 1
        ix = np.array(grid[tuple(np.floor(np.array([x, y]) / sz).astype(int))], dtype=int)
        dx = x - xy[ix, 0, 0]
        dy = y - xy[ix, 0, 1]
        with np.errstate(divide='ignore', invalid='ignore'):
            a = (dx * e1[ix, 1] - dy * e1[ix, 0]) / den[ix]
            c = (e0[ix, 0] * dy - e0[ix, 1] * dx) / den[ix]
        sel = (a >= -1e-05) & (c >= -1e-05) & (a + c <= 1.00001)
        i = ix[sel]
        if len(i):
            a = a[sel]
            c = c[sel]
            heights = tr[i, 0, 2] * (1 - a - c) + tr[i, 1, 2] * a + tr[i, 2, 2] * c
            best = heights.argmax()
            ofs.append(float(z - heights[best]))
            chosen[counter] = int(i[best])
            barys[counter] = [1 - a[best] - c[best], a[best], c[best]]
        else:
            ofs.append(np.nan)
    d = np.array(ofs) * 1000
    A = q['attributes']
    pp = arr(g, b, A['POSITION'])
    jj = arr(g, b, A['JOINTS_0'])
    ww = arr(g, b, A['WEIGHTS_0'])
    p0 = pp.copy()
    j0 = jj.copy()
    w0 = ww.copy()
    bins = []
    jw = []
    ws = []
    for pi in guides:
        p = pr[pi]
        a = p['attributes']
        ix = arr(g, b, p['indices']).reshape(-1, 3)
        bins.append(arr(g, b, a['POSITION'])[ix])
        jw.append(arr(g, b, a['JOINTS_0'])[ix])
        ws.append(arr(g, b, a['WEIGHTS_0'])[ix])
    triV = np.concatenate(bins)[chosen]
    triJ = np.concatenate(jw)[chosen]
    triW = np.concatenate(ws)[chosen]
    row = np.tile(np.repeat(np.arange(7), 5), len(pp) // 35)
    ok = (chosen >= 0) & (row >= 3)
    newW = np.zeros((len(pp), len(g['skins'][0]['joints'])))
    np.add.at(newW, (np.arange(len(pp))[:, None, None], triJ), barys[:, :, None] * triW)
    top = np.argsort(newW, axis=1)[:, -4:]
    topW = np.take_along_axis(newW, top, axis=1)
    topW /= np.maximum(topW.sum(1)[:, None], 1e-20)
    skin = g['skins'][0]
    ib = arr(g, b, skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    nodes = g['nodes']
    parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    mk = lambda v: np.concatenate((v, np.ones(v.shape[:-1] + (1,))), axis=-1)

    def pose(v, j, w, m):
        return np.einsum('...kij,...j,...k->...i', m[j], mk(v), w)[..., :3]

    # Follow glTF 2.0 LINEAR, STEP and Hermite CUBICSPLINE interpolation.
    def curve(frames, t, q):
        ts, vs, method = frames
        k = np.searchsorted(ts, t, side='right')
        if method == 'CUBICSPLINE':
            if k == 0:
                return vs[1]
            if k >= len(ts):
                return vs[-2]
            span = ts[k] - ts[k - 1]
            f = (t - ts[k - 1]) / span
            f2 = f * f
            f3 = f2 * f
            v = (2 * f3 - 3 * f2 + 1) * vs[3 * k - 2] + (f3 - 2 * f2 + f) * span * vs[3 * k - 1] + (-2 * f3 + 3 * f2) * vs[3 * k + 1] + (f3 - f2) * span * vs[3 * k]
            return v / np.linalg.norm(v) if q else v
        if method == 'STEP':
            return vs[max(0, k - 1)]
        assert method == 'LINEAR'
        if k == 0:
            return vs[0]
        if k >= len(ts):
            return vs[-1]
        f = (t - ts[k - 1]) / (ts[k] - ts[k - 1])
        a, b = (vs[k - 1], vs[k])
        if not q:
            return a + (b - a) * f
        dot = a @ b
        if dot < 0:
            b = -b
            dot = -dot
        if dot > 0.9995:
            c = a + (b - a) * f
            return c / np.linalg.norm(c)
        ang = np.arccos(np.clip(dot, -1, 1))
        return (a * np.sin((1 - f) * ang) + b * np.sin(f * ang)) / np.sin(ang)

    def matrices(tracks, tm):
        cache = {}

        def m(i):
            if i not in cache:
                node = nodes[i]

                def get(k, d):
                    return curve(tracks[i, k], tm, k == 'rotation') if (i, k) in tracks else node.get(k, d)
                v = np.eye(4)
                v[:3, :3] = R.from_quat(get('rotation', [0, 0, 0, 1])).as_matrix() * get('scale', [1] * 3)
                v[:3, 3] = get('translation', [0] * 3)
                cache[i] = m(parent[i]) @ v if i in parent else v
            return cache[i]
        return np.stack([m(i) for i in skin['joints']]) @ ib
    poses = [('rest', 0, matrices({}, 0))]
    for a in g['animations']:
        tracks = {}
        duration = 0
        for c in a['channels']:
            sm = a['samplers'][c['sampler']]
            ts = arr(g, b, sm['input']).ravel()
            v = arr(g, b, sm['output'])
            duration = max(duration, ts[-1])
            tracks[c['target']['node'], c['target']['path']] = (ts, v, sm.get('interpolation', 'LINEAR'))
        for fi in phases:
            poses.append((a['name'], fi, matrices(tracks, float(fi * duration))))

    def reading(m, p, j, w):
        tri = pose(triV, triJ, triW, m)
        reference = (tri * barys[:, :, None]).sum(1)
        n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        bindN = np.cross(triV[:, 1] - triV[:, 0], triV[:, 2] - triV[:, 0])
        n *= np.where(bindN[:, 1] > 0, 1, -1)[:, None]
        n /= np.maximum(np.linalg.norm(n, axis=1)[:, None], 1e-12)
        return np.einsum('ij,ij->i', pose(p, j, w, m) - reference, n) * 1000

    # In one longitudinal vane strip an exposed point must precede a re-entry.
    # The embedded root (first three rows) is untouched.
    def reentry(d, margin=1.0):
        e = d.reshape(-1, 7, 5)
        seen = np.roll(np.maximum.accumulate(e, axis=1), 1, axis=1)
        seen[:, 0, :] = -1000
        return (e.ravel() < -margin) & (seen.ravel() > margin) & ok
    baseDs = [reading(m, p0, j0, w0) for _, _, m in poses]
    if not repair:
        # Read-only audit uses the acceptance threshold. The modeller uses a
        # tighter 0.1mm margin so poses between sampled animation times stay clear.
        rec = [dict(clip=name, phase=float(t), original=int(reentry(old).sum()))
               for (name, t, _), old in zip(poses, baseDs)]
        return {'poses': rec}
    mask = np.logical_or.reduce([reentry(x, 0.9) for x in baseDs])
    dz = np.zeros(len(pp))
    for iteration in range(4):
        pp[:] = p0
        jj[:] = j0
        ww[:] = w0
        dz[:] = 0
        # Learn clearance from this tip's neighbours, not a uniform layer shift.
        for i in np.flatnonzero(mask & (d < 0.12)):
            f = i // 35 * 35
            r = (i - f) // 5
            c = i % 5
            n = [d[f + rr * 5 + cc] for rr in range(max(2, r - 1), min(7, r + 2)) for cc in range(max(0, c - 1), min(5, c + 2)) if d[f + rr * 5 + cc] > 0.15]
            gap = 0.36 * np.median(n) if n else 0.2
            target = np.clip(gap, 0.16, 2.6)
            dz[i] = (target - d[i]) / 1000
        pp[:, 1] += dz
        jj[mask] = top[mask]
        ww[mask] = topW[mask]
        rec = []
        remaining = np.zeros_like(mask)
        for (name, t, m), old in zip(poses, baseDs):
            new = reading(m, pp, jj, ww)
            remaining |= reentry(new, 0.9)
            rec.append(dict(clip=name, phase=float(t), original=int(reentry(old).sum()), candidate=int(reentry(new).sum()), fixed=int((reentry(old) & ~reentry(new)).sum()), new=int((~reentry(old) & reentry(new)).sum())))
        extra = remaining & ~mask
        if not extra.any():
            break
        mask |= extra
    for key in ['POSITION', 'WEIGHTS_0', 'JOINTS_0']:
        ac = g['accessors'][A[key]]
        val = arr(g, b, A[key])
        if 'min' in ac:
            assert np.allclose(ac['min'], val.min(0), atol=2e-07), key + ' min'
        if 'max' in ac:
            assert np.allclose(ac['max'], val.max(0), atol=2e-07), key + ' max'
    return {'poses': rec, 'correctedVertices': int(mask.sum()), 'movedVertices': int(np.count_nonzero(dz)), 'maxShiftMm': float(np.max(np.abs(dz)) * 1000), 'rootsChanged': int(mask[row < 3].sum())}


if __name__ == '__main__':
    import argparse
    from pathlib import Path
    from core import read

    parser = argparse.ArgumentParser(description='Read-only posed check of the white-fronted goose coverts.')
    parser.add_argument('model', type=Path, nargs='?', default=Path(__file__).parent / 'models/white-fronted-goose.glb')
    args = parser.parse_args()
    phases = np.random.default_rng(79331).random(53)
    readings = fit_free_tips(*read(args.model), phases=phases, repair=False)['poses']
    crossings = sum(p['original'] for p in readings)
    print(f'{len(readings)} samples (including bind): {crossings} free-vane re-entry events over 1 mm')
    raise SystemExit(bool(crossings))
