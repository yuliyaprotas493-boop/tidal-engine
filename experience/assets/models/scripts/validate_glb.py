import json, struct, os, glob
root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
for path in sorted(glob.glob(os.path.join(root, "*.glb"))):
    data = open(path, "rb").read()
    magic, ver, total = struct.unpack("<III", data[:12])
    clen, ctype = struct.unpack("<II", data[12:20])
    j = json.loads(data[20:20+clen].decode("utf-8"))
    tris = 0
    for m in j.get("meshes", []):
        for p in m.get("primitives", []):
            if "indices" in p:
                tris += j["accessors"][p["indices"]]["count"] // 3
    anims = []
    for a in j.get("animations", []):
        dur = 0.0
        for s in a.get("samplers", []):
            acc = j["accessors"][s["input"]]
            dur = max(dur, acc.get("max", [0])[0])
        anims.append((a.get("name"), len(a.get("channels", [])), round(dur, 3)))
    bad = []
    for b in j.get("buffers", []):
        if "uri" in b: bad.append(b["uri"])
    print(f"{os.path.basename(path)} | {len(data):,}B | v{ver} | nodes={len(j.get('nodes',[]))} meshes={len(j.get('meshes',[]))} mats={len(j.get('materials',[]))} skins={len(j.get('skins',[]))} tris_in_file={tris} anims={anims} ext_uri={bad}")
