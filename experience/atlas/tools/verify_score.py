"""Verify lossless Ogg repacking, independently of any online service.
Run from a full git checkout, or supply --original-dir with both original Ogg files.
FFmpeg is build/test only, not a runtime dependency.
"""
from argparse import ArgumentParser
import hashlib, pathlib, subprocess, tempfile

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def pcm_hash(path, decoder):
    r = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-c:a", decoder, "-i", str(path),
                        "-map", "0:a:0", "-f", "hash", "-hash", "sha256", "-c:a", "pcm_f32le", "-"],
                        capture_output=True, check=True)
    return r.stdout.strip()

def run():
    base = pathlib.Path(__file__).resolve().parents[1] / "web"
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--original-dir", type=pathlib.Path)
    args = parser.parse_args()
    # Immutable original Git blob IDs, not a moving release branch.
    records = [
        ("bgm-escort-v3.ogg", "8f84f226950403e9c39609a4e1cee610416fa691", "b887c1f3e07320f412c6798f6d8c179e781e713005a4ef75adee8593dd40bf30"),
        ("bgm-sunshine-loop.ogg", "eaa6de6bac934337650bbda6b80c59da159f1e89", "93012a36c62c665a7bdac1d69527330ac3eb2c0d3d0247061571c3f6ebc952d1"),
    ]
    with tempfile.TemporaryDirectory() as tmp:
        for name, blob, expected in records:
            target = base / name
            if args.original_dir:
                source = args.original_dir / name
            else:
                source = pathlib.Path(tmp) / name
                with source.open("wb") as out:
                    subprocess.run(["git", "cat-file", "blob", blob], cwd=base, stdout=out, check=True)
            if digest(source) != expected:
                raise ValueError(f"incorrect reference: {name}")
            if target.stat().st_size >= source.stat().st_size:
                raise ValueError(f"no size reduction: {name}")
            for decoder in ("vorbis", "libvorbis"):
                original, optimized = pcm_hash(source, decoder), pcm_hash(target, decoder)
                if original != optimized:
                    raise ValueError(f"{name}: decoded samples differ in {decoder}")
                print(name, decoder, optimized.decode())
if __name__ == "__main__":
    run()
