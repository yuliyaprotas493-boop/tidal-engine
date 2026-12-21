"""Restore the canonical 3104 browser input from a local official archive.
This script does not download or upload. Keep its output out of the web root.
"""
import math,pandas as pd,numpy as np,io,hashlib,json,sys
from pathlib import Path
URL='https://datarepository.movebank.org/server/api/core/bitstreams/0a262590-49e2-4e47-a290-dbfd6649579f/content'
RAW_SHA='a082db589c27564fe79f872ede02fedf84bc084afd4c59e5cd002a382893759b'
JSON_SHA='d966722fbd1cb9709ced7aa5a370d9d1ad51e8164dda6b33f5481c12e13738e2'
if len(sys.argv)!=3: raise SystemExit('Usage: python experience/engine/scripts/restore_fig1_3104.py /path/to/front.csv /path/to/private-output-folder')
raw=Path(sys.argv[1]).read_bytes()
if not (len(raw)==16806763 and hashlib.sha256(raw).hexdigest()==RAW_SHA): raise SystemExit('official source checksum mismatch')
f={'individual-taxon-canonical-name':'species','individual-local-identifier':'bird_id','timestamp':'timestamp','location-lat':'lat','location-long':'lon','height-above-ellipsoid':'h','event-id':'event_id'}
fields=[*f,'visible','sensor-type'];d=pd.read_csv(io.BytesIO(raw),usecols=fields,dtype={'individual-local-identifier':str,'visible':str,'sensor-type':str}).rename(columns=f)
if not (len(d)==79234): raise SystemExit('Unexpected Fig1 input or archive invariant on line 11')
del raw
d['timestamp']=pd.to_datetime(d.timestamp,utc=True)
d=d[(d.bird_id=='3104')&(d.species=='Anser albifrons')&(d.visible.str.lower()!='false')&(d['sensor-type'].str.lower()=='gps')&d.lat.between(-90,90)&d.lon.between(-180,180)&d.timestamp.notna()]
d=d.drop_duplicates(['timestamp'],keep='first').sort_values(['timestamp']).reset_index(drop=True)
def steps(d):
 times=d.timestamp.array.as_unit('ns').asi8
 X,Z=np.radians(d[['lat','lon']].to_numpy().T)
 h=np.sin(np.diff(X)/2)**2+np.cos(X[1:])*np.cos(X[:-1])*np.sin(np.diff(Z)/2)**2
 secs=np.diff(times)/1e9
 if not ((secs>0).all()): raise SystemExit('Unexpected Fig1 input or archive invariant on line 20')
 km=2*6371.0088*np.arcsin(np.sqrt(h.clip(0,1)))
 return secs,km,times
secs,km,times=steps(d)
keep=np.ones(len(d),bool)
accepted=0
la,lo=np.radians(d[['lat','lon']].to_numpy().T)
for index in np.flatnonzero(km*3600/secs>150)+1:
 if index<=accepted:continue
 a=index-1;keep[index]=False
 for j in range(index+1,len(d)):
  h=math.sin((la[j]-la[a])/2)**2+math.cos(la[a])*math.cos(la[j])*math.sin((lo[j]-lo[a])/2)**2
  if 2*6371.0088*math.asin(math.sqrt(min(1.,h)))<=150*(times[j]-times[a])/3.6e12:
   accepted=j;break
  keep[j]=False
 else:break
d=d.iloc[keep].reset_index(drop=True)
secs,km,times=steps(d)
if not ((km*3600/secs<=150).all()): raise SystemExit('Unexpected Fig1 input or archive invariant on line 38')
if not (len(d)==6058): raise SystemExit('r0014 entire-route points differ from catalogue')
dt=d.timestamp.diff().dt.total_seconds().to_numpy()
h=d.h.to_numpy(float);valid=(h>=-450)&(h<=9000)
jumps=valid & np.roll(valid,1) & (abs(h-np.roll(h,1))>20*dt)
valid&=~(jumps|np.roll(jumps,-1))
frame=pd.DataFrame(dict(utc=d.timestamp,lat=d.lat,lon=d.lon,height=d.h.where(valid),event=d.event_id.astype('int64'),gap=dt>5400))
full=frame.to_json(orient='values',date_unit='ms',double_precision=10)
digest=hashlib.sha256(full.encode()).hexdigest()
selection=frame.iloc[6008:6031]
a=selection.utc.iloc[0];b=selection.utc.iloc[-1];dsec=dt[6009:6031]
if not (len(selection)==23 and (b-a).total_seconds()==39600): raise SystemExit('Unexpected Fig1 input or archive invariant on line 49')
if not (str(a)=='2014-09-30 17:00:06+00:00' and str(b)=='2014-10-01 04:00:06+00:00'): raise SystemExit('Unexpected Fig1 input or archive invariant on line 50')
km_distance=km[6008:6030].sum()
if not (abs(km_distance-860.14)<.006 and (dsec==1800).all()): raise SystemExit('Unexpected Fig1 input or archive invariant on line 52')
if not (not selection.gap.any()): raise SystemExit('Unexpected Fig1 input or archive invariant on line 53')
print(json.dumps(dict(raw_bytes=16806763,raw_sha256=RAW_SHA,v1_archive_count=len(d),fig1_entire_route_sha256=digest,fig1_registered_sha256=JSON_SHA,fig1_exact_match=(digest==JSON_SHA),observed=23,time_start=str(a),time_end=str(b),duration_sec=(b-a).total_seconds(),cadence_sec=sorted(set(dsec.tolist())),range_m=[float(selection.height.min()),float(selection.height.max())],height_datum='WGS84 ellipsoid (source field height-above-ellipsoid; no geoid or AGL conversion)',missing_heights=int(selection.height.isna().sum()),break_count=int(selection.gap.sum()),total_ground_km=float(km_distance),max_derived_link_speed_kmh=float((km[6008:6030]*3600/dsec).max())), indent=2))
if len(sys.argv)>1:
 if not (digest==JSON_SHA): raise SystemExit('Fig1 cannot be staged without exact match')
 out=Path(sys.argv[2])
 out.mkdir(mode=0o700,parents=True,exist_ok=True)
 import os
 import tempfile
 fd,p=tempfile.mkstemp(prefix='.track-',suffix='.json',dir=out)
 with os.fdopen(fd,'w') as f:
  json.dump(dict(schema_version=1,species='Anser albifrons',individual_id='3104',route='Fig1/r0014',source_index_inclusive=[6008,6030],raw_source_doi='10.5441/001/1.31c2v92f',raw_source_sha256=RAW_SHA,fig1_replayed_sha256=digest,fig1_registered_sha256=JSON_SHA,fig1_matches_registered_sha256=(digest==JSON_SHA),height_ref='ellipsoid',columns=['utc_ms','lat','lon','height_m','event_id','gap_before'],points=json.loads(selection.to_json(orient='values',date_unit='ms',double_precision=10)),evidence='All 23 rows are original recorded GPS fixes. Display only can spherical-interpolate within contiguous valid pairs; no estimated positions in points; gap_before true forbids bridging; height is not MSL or above-ground.'),f,ensure_ascii=False,separators=(',',':'))
  f.flush();os.fsync(f.fileno())
 os.replace(p,out/'track.json')
 fd,p=tempfile.mkstemp(prefix='.points-',suffix='.json',dir=out)
 with os.fdopen(fd,'w',encoding='utf-8') as f:
  json.dump([row[:4] for row in json.loads(selection.to_json(orient='values',date_unit='ms',double_precision=10))],f,separators=(',',':'))
  f.flush();os.fsync(f.fileno())
 os.replace(p,out/'track-points.json')
 print('private_track_written: yes')
