"""Verify (or rebuild with --write) smaller encodings of three shipped terrain textures.
Canonical PNGs remain available for older clients. Do not convert the indexed land.png:
the browser uses its original one-channel palette, including the unknown class.
"""
import argparse
from base64 import b64decode
from pathlib import Path
from PIL import Image
from offline_images import public_map_uri


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='rebuild lossless WebP twins from the canonical PNGs')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    for name in ('relief', 'tatra', 'surface'):
        source, compact = root / (name + '.png'), root / (name + '.webp')
        if args.write:
            header, encoded = public_map_uri(source).split(',', 1)
            if header != 'data:image/webp;base64':
                raise ValueError('encoding is not smaller: ' + name)
            compact.write_bytes(b64decode(encoded, validate=True))
        with Image.open(source) as a, Image.open(compact) as b:
            if (b.format != 'WEBP' or a.size != b.size or
                a.convert('RGBA').tobytes() != b.convert('RGBA').tobytes() or
                compact.stat().st_size >= source.stat().st_size):
                raise ValueError('invalid WebP twin: ' + name)
        print(f'{name}: identical RGBA; {source.stat().st_size:,} to {compact.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
