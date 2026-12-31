"""How often do the city tests raise a false alarm? Feeds them pure noise.

    python scripts/false_alarms.py
"""
import sys; sys.path.insert(0, ".")
import numpy as np
from pipeline.analyse import *
from pipeline.phases import classify
rng=np.random.default_rng(0); hits=tot=c=th=0
for k in range(400):
    x=0;w=[]
    for i in range(76*12): x=.9*x+rng.normal(0,.28); w.append(x+.7*np.sin(i/7.3))
    rows=[dict(season=SEASONS[i%12],year=1950+i//12,phase=p,roni=w[i]) for i,p in enumerate(classify(w))]
    r={f"{y}-{m:02d}":float(rng.gamma(4,1)) for y in range(1981,2026) for m in range(1,13)}
    s=compare_seasons(r,'rain',by_season(rows,'phase'),[1983,1991,1992,1993],None,by_season(rows,'roni'))
    f=[a[p]['status'] in('mixed','signal','signal_unchecked') for a in s for p in('el_nino','la_nina','link') if 'p' in a[p]]
    hits+=sum(f);tot+=len(f);c+=any(f); th+= city_trend(r,'rain')['status']!='no_signal'
print(f"null: {hits}/{tot} comparisons flagged, {c}/400 cities with any; trend {th}/400")
