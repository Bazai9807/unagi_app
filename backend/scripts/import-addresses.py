"""Build the North Ossetia address index from Geofabrik OSM PBF (pip install osmium).
python scripts/import-addresses.py north-caucasus-fed-district-latest.osm.pbf .data/addresses.json
Output is derived from OpenStreetMap contributors under ODbL 1.0.
"""
import osmium as osm,sys,json,collections,hashlib
from pathlib import Path
src=Path(sys.argv[1])
places=[]
rows=[]
def capture(obj,lat,lon):
    if not(42.89<lat<43.52 and 44.12<lon<45.12):return
    t=obj.tags
    if t.get('place') in ('city','town','village','hamlet','suburb') and t.get('name'):
        places.append([t['name'],lat,lon,t['place']])
    if t.get('addr:housenumber') and t.get('addr:street'):
        rows.append([t.get('addr:city',''),t['addr:street'],t['addr:housenumber'],round(lat,6),round(lon,6)])
for obj in osm.FileProcessor(str(src)).with_locations('flex_mem').with_filter(osm.filter.KeyFilter('addr:housenumber','place')):
    if obj.is_node():capture(obj,obj.location.lat,obj.location.lon)
    elif obj.is_way():
        pts=[(n.lat,n.lon) for n in obj.nodes if n.location.valid()]
        if len(pts)>1 and pts[0]==pts[-1]:pts.pop()
        if pts:capture(obj,*[sum(x)/len(x) for x in zip(*pts)])
print(len(rows),collections.Counter(x[0] for x in rows).most_common(10),len(places))


areas=[]
factory= osm.geom.GeoJSONFactory()
for a in osm.FileProcessor(str(src)).with_areas().with_filter(osm.filter.EntityFilter(osm.osm.AREA)).with_filter(osm.filter.KeyFilter('place','boundary')):
    name=a.tags.get('name')
    if not name or not(a.tags.get('place') or a.tags.get('admin_level') in ['8','9','10']):continue
    try:
        g=json.loads(factory.create_multipolygon(a))['coordinates']
        lon,lat=g[0][0][0]
        if 42.8<lat<43.5 and 44.1<lon<45.15:
            areas.append([name,a.tags.get('place'),a.tags.get('admin_level'),g])
    except (RuntimeError,IndexError):pass

# Classify buildings by real settlement boundaries, never by nearest town.
def inside(x,y,ring):
    odd=False
    a,b=ring[-1]
    for c,d in ring:
        if (b>y)!=(d>y) and x<(c-a)*(y-b)/(d-b)+a:odd=not odd
        a,b=c,d
    return odd

bounds=[]
for name,place,level,polygons in areas:
    if place not in ('city','town','village','hamlet'):continue
    for polygon in polygons:
        xs,ys=zip(*polygon[0])
        bounds.append((min(xs),min(ys),max(xs),max(ys),name,polygon))
index={}
for city,street,house,y,x in rows:
    if not(42.90<=y<=43.36 and 44.27<=x<=44.91):continue
    names={name for l,b,r,t,name,poly in bounds if l<=x<=r and b<=y<=t and inside(x,y,poly[0]) and not any(inside(x,y,h) for h in poly[1:])}
    if not city and len(names)==1:city=next(iter(names))
    if not city:continue
    street=street.strip()
    house=house.strip()
    key=(city.strip(),street,house)
    if key in index:
        pos=index[key]
        if pos and ((pos[0]-y)**2+(pos[1]-x)**2)>.0015**2:index[key]=None
    else:index[key]=[y,x]
result=[]
for key,point in sorted(index.items()):
    if point:
        ident=hashlib.sha256('|'.join(key).encode()).hexdigest()[:16]
        result.append([ident,*key,*point])
print(len(result),collections.Counter(x[1] for x in result).most_common(10))
Path(sys.argv[2]).write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf8')
