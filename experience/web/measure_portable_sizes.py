"""Measure actual offline public artifacts; the 20 MB reference is informational only.

The four calls below run the normal --demo --music packer. Pillow's four validated
map encodings are shared only within this process. No private records or network.
"""
from filecmp import cmp
from pathlib import Path
from tempfile import TemporaryDirectory
import os, runpy, sys

WEB=Path(__file__).resolve().parent
MUSIC=('bgm-escort-v3.ogg','bgm-sunshine-loop.ogg')
SITES=('default','riisa','koeru','tatra')
REFERENCE=20_000_000
# Measured at #84; fixed historical comparison, not the preceding commit.
BASELINE={'default':19_517_048,'riisa':19_928_496,'koeru':20_021_060}


def measure(directory, sources):
    files={p.relative_to(directory).as_posix():p for p in directory.rglob('*') if p.is_file()}
    expected={'demo.html',*('tidal-music/'+n for n in MUSIC)}
    if missing:=expected-files.keys():
        raise ValueError('missing required offline files: '+', '.join(sorted(missing)))
    for n in MUSIC:
        if not cmp(files['tidal-music/'+n],sources/n,shallow=False):
            raise ValueError('original OGG sidecar differs: '+n)
    return {k:p.stat().st_size for k,p in sorted(files.items())}


def report(site,sizes):
    total=sum(sizes.values())
    change=(f'change vs #84: {total-BASELINE[site]:+,}' if site in BASELINE
            else 'no #84 baseline recorded for this site')
    return '\n'.join([f'{site} package (actual bytes, not online initial transfer):',
          *(f'  {k}: {v:,}' for k,v in sizes.items()),
          f'  TOTAL: {total:,}; {change}; '
          f'vs 20 MB reference (not a limit): {total-REFERENCE:+,} bytes'])


def main():
    original=sys.argv
    reports=[]
    try:
        with TemporaryDirectory(prefix='tidal-public-size-') as d:
            for site in SITES:
                base=Path(d)/site;base.mkdir()
                sys.argv=[str(WEB/'pack_private.py'),'--demo',str(base/'demo.html'),'--music']
                if site!='default':sys.argv.append('--terrain='+site)
                runpy.run_path(sys.argv[0],run_name='__main__')
                reports.append(report(site,measure(base,WEB.parent/'atlas/web')))
    finally:
        sys.argv=original
    message='\n'.join(reports)
    print(message)
    if summary:=os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(summary,'a',encoding='utf-8') as f:f.write('\n```text\n'+message+'\n```\n')


if __name__=='__main__':main()
