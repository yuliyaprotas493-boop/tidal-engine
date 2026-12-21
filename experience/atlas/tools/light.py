"""从原始地形计算八向地平线，输出两张并排的四通道纹理。"""
import gzip, hashlib, json
from pathlib import Path
import numpy as np

root = Path(__file__).resolve().parents[1]
meta = json.loads((root / "web/source.json").read_text())


def load():
    dem = np.empty((1280, 1280), dtype=np.float32)
    for y in range(8):
        for x in range(8):
            key = f"{x}-{y}"
            data = gzip.decompress((root / f"web/tiles/{key}.gz").read_bytes())
            if hashlib.sha256(data).hexdigest() != meta["tiles"][key]:
                raise ValueError(key)
            dem[y*160:y*160+160,x*160:x*160+160] = np.frombuffer(
                data, "<u2", 25600).reshape(160,160)*.1
    return dem


def slopes(h):
    # 只看有效邻域，地图外不循环，也不虚构高度。
    result = []
    for dx,dy in [(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)]:
        peak = np.zeros_like(h)
        for r in (1,2,3,4,6,9,13,19,28,42,63,94):
            if r >= min(h.shape):
                break
            x,y = r*dx,r*dy
            a = h[max(0,y):h.shape[0]+min(0,y),max(0,x):h.shape[1]+min(0,x)]
            b = (slice(max(0,-y),h.shape[0]-max(0,y)),slice(max(0,-x),h.shape[1]-max(0,x)))
            np.maximum(peak[b],(a-h[b])/(np.hypot(x,y)*meta["step_m"]),out=peak[b])
        result.append(peak)
    return result


if __name__ == "__main__":
    test = np.zeros((16,16),dtype=np.float32)
    assert not any(a.any() for a in slopes(test))
    test[:,8] = meta["step_m"]
    east,_,_,_,west,*_ = slopes(test)
    assert np.isclose(east[5,6],.5) and west[5,6]==0 and east[5,15]==0
    h=load()
    layers=[]
    for field in slopes(h):
        mean=field.reshape(320,4,320,4).mean((1,3))
        layers.append(np.rint(np.clip(mean*96,0,63)).astype("u1"))
    out=np.concatenate([np.stack(group,axis=2) for group in (layers[:4],layers[4:])],axis=1)
    print("DEM",h.min(),h.max(),"slope",np.percentile(out,[50,95,100]),"sha256",hashlib.sha256(out).hexdigest())
    (root/"src/light.bin").write_bytes(out.tobytes())
