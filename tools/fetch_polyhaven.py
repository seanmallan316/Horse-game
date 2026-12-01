#!/usr/bin/env python3
"""Downloads CC0 Poly Haven models (glTF, 1k textures) into assets/env/<name>/."""
import json, os, sys, urllib.request
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "env")
def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (game asset fetch)"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()
def fetch_model(name, res="1k"):
    files = json.loads(get(f"https://api.polyhaven.com/files/{name}"))
    g = files["gltf"][res]["gltf"]
    d = os.path.join(OUT, name)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, os.path.basename(g["url"])), "wb") as f:
        f.write(get(g["url"]))
    for rel, inc in g.get("include", {}).items():
        p = os.path.join(d, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(get(inc["url"]))
    print("model", name, "ok")
if __name__ == "__main__":
    for n in sys.argv[1:]:
        try:
            fetch_model(n)
        except Exception as e:
            print("FAILED", n, e)


def fetch_texture(name, res="1k", maps=("Diffuse", "nor_gl", "arm")):
    files = json.loads(get(f"https://api.polyhaven.com/files/{name}"))
    d = os.path.join(OUT, "..", "textures", name)
    os.makedirs(d, exist_ok=True)
    for m in maps:
        if m not in files:
            continue
        u = files[m][res]["jpg"]["url"]
        with open(os.path.join(d, f"{name}_{m.lower()}_{res}.jpg"), "wb") as f:
            f.write(get(u))
    print("texture", name, "ok")


def fetch_hdri(name, res):
    files = json.loads(get(f"https://api.polyhaven.com/files/{name}"))
    u = files["hdri"][res]["hdr"]["url"]
    d = os.path.join(OUT, "..", "sky", res)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, f"{name}.hdr"), "wb") as f:
        f.write(get(u))
    print("hdri", name, res, "ok")
