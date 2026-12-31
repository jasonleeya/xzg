"""重建六款水草合批数据。python scripts/pack_plants.py <包含六个原始 GLB 的目录>，需要 Pillow。"""
import json
import math
import struct
import sys
import io
from pathlib import Path
from PIL import Image

names = ['Hairgrass','Anubias','Cryptocoryne','JavaFern','Ludwigia','Vallisneria']
out = Path(__file__).resolve().parents[1] / 'assets'
atlas = Image.new('RGB',(3*384,2*384))
blob = bytearray()
doc = {'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':list(range(6))}],
       'nodes':[], 'meshes':[], 'bufferViews':[], 'accessors':[]}

def add(values, fmt, kind):
    while len(blob)%4: blob.append(0)
    b = b''.join(struct.pack('<'+fmt,*v) for v in values)
    i = len(doc['bufferViews'])
    doc['bufferViews'].append(dict(buffer=0,byteOffset=len(blob),byteLength=len(b)))
    blob.extend(b)
    ac = dict(bufferView=i,type=kind,count=len(values),componentType=5126 if fmt.endswith('f') else 5123)
    if kind=='VEC3':
        ac.update(min=list(map(min,zip(*values))),max=list(map(max,zip(*values))))
    doc['accessors'].append(ac)
    return i

def paths_for(name, xyz, uv, ix):
    # 只在打包阶段识别连通叶片和茎秆，记录中脉顶点编号，运行时不依赖贴图坐标推算落脚点。
    graph = [set() for p in xyz]
    for a,b,c in zip(ix[::3],ix[1::3],ix[2::3]):
        graph[a].update((b,c))
        graph[b].update((a,c))
        graph[c].update((a,b))
    seen=set()
    stems, blades=[],[]
    for index in range(len(xyz)):
        if index in seen: continue
        todo=[index]
        part=set()
        while todo:
            a=todo.pop()
            if a in part: continue
            part.add(a)
            todo.extend(graph[a]-part)
        seen.update(part)
        if name=='Hairgrass':continue
        ys=sorted(set(uv[i][1] for i in part),reverse=True)
        if len(ys)>2:
            blade=[]
            for y in ys:
                row=sorted((i for i in part if uv[i][1]==y),key=lambda i:uv[i][0])
                blade.append(row[len(row)//2])
            blades.append(blade)
        elif (name=='Ludwigia' and len(part)>=48) or len(part)==15:
            width=6 if name=='Ludwigia' else 5
            ordered=sorted(part,key=lambda i:xyz[i][1])
            rings=[ordered[i:i+width] for i in range(0,len(ordered),width)]
            stems.append([max(r,key=lambda i:xyz[i][2]) for r in rings])
    if name=='Ludwigia':return stems
    if name=='Vallisneria':return blades
    paths=[]
    for blade in blades:
        stem=min(stems,key=lambda s:math.dist(xyz[s[-1]],xyz[blade[0]]))
        stems.remove(stem)
        paths.append(stem[:-1]+blade)
    return paths

for slot,name in enumerate(names):
    src=(Path(sys.argv[1])/(name+'.glb')).read_bytes()
    size=struct.unpack_from('<I',src,12)[0]
    model=json.loads(src[20:20+size])
    content=src[28+size:]
    def view(i):
        v=model['bufferViews'][i]
        off=v.get('byteOffset',0)
        return content[off:off+v['byteLength']]
    def read(i,n):
        ac=model['accessors'][i]
        f={5123:'H',5125:'I',5126:'f'}[ac['componentType']]
        return list(struct.iter_unpack('<'+str(n)+f,view(ac['bufferView'])))
    m=model['meshes'][0]['primitives'][0]
    pos=read(m['attributes']['POSITION'],3)
    uv=read(m['attributes']['TEXCOORD_0'],2)
    idx=read(m['indices'],1)
    paths=paths_for(name,pos,uv,[i for i, in idx])
    assert len(paths)==[0,11,14,12,4,21][slot], (name,len(paths))
    pic=Image.open(io.BytesIO(view(model['images'][0]['bufferView']))).convert('RGB')
    left,top=slot%3*384,slot//3*384
    atlas.paste(pic.resize((384,384),Image.Resampling.LANCZOS),(left,top))
    # 使用游戏 TextureLoader 的 Y 向上约定，半像素内缩防止串色。
    coords=[((left+.5+383*u)/atlas.width,1-(top+.5+383*v)/atlas.height) for u,v in uv]
    primitive=dict(attributes=dict(POSITION=add(pos,'3f','VEC3'),TEXCOORD_0=add(coords,'2f','VEC2')),
                   indices=add(idx,'H','SCALAR'))
    doc['nodes'].append(dict(mesh=slot,name=name,extras=dict(paths=paths)))
    doc['meshes'].append(dict(primitives=[primitive]))
    print(name,len(idx)//3,len(paths))
doc['buffers']=[dict(byteLength=len(blob))]
text=json.dumps(doc,separators=(',',':')).encode()
text+=b' '*(-len(text)%4)
blob+=bytes(-len(blob)%4)
(out/'plants.glb').write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(text)+len(blob),len(text),b'JSON')+text+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
atlas.save(out/'leaves.webp',quality=89,method=6)

