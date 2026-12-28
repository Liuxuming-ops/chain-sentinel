import base64, tarfile, hashlib, urllib.request, json, pathlib, concurrent.futures, os, time

sha="ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a"
def check(condition, msg):
    if not condition: raise ValueError(msg)
def download(package,filename):
    version='0.1.0-alpha.1'
    for trial in range(4):
        try:
            print(package, 'metadata', flush=True)
            target=pathlib.Path('tmp',package+'.tgz')
            pkg=json.load(urllib.request.urlopen('https://registry.npmjs.org/'+package+'/'+version,timeout=30))
            url='https://registry.npmjs.org/'+package+'/-/'+package+'-'+version+'.tgz'
            check(pkg['name']==package and pkg['version']==version and pkg['dist']['tarball']==url,'npm metadata mismatch')
            integrity=pkg['dist']['integrity']
            check(integrity.startswith('sha512-'), 'missing SHA512')
            if not target.exists():
                print(package,'downloading',flush=True)
                tmp=target.with_suffix('.pending')
                with urllib.request.urlopen(url,timeout=120) as r,tmp.open('wb') as f:
                    while True:
                        buf=r.read(512*1024)
                        if not buf:break
                        f.write(buf)
                        check(f.tell()<84000000,'oversized download')
                tmp.replace(target)
            if 'sha512-'+base64.b64encode(hashlib.sha512(target.read_bytes()).digest()).decode()!=integrity:
                target.unlink()
                raise ValueError('npm integrity mismatch')
            with tarfile.open(target,'r:gz') as t:
                member=t.getmember('package/'+filename)
                check(member.isfile() and member.size<=80000000,'file size or type')
                out=t.extractfile(member).read()
                if filename=='provenance.json':
                    for s in ('LICENSE','NOTICE'):
                        tmem=t.getmember('package/'+s)
                        check(tmem.isfile() and tmem.size<20000,'license')
                        pathlib.Path('Qwen3-'+s).write_bytes(t.extractfile(tmem).read())
                print(package,'SHA512 verified',len(out),flush=True)
                return out
        except Exception as e:
            print(package,e,flush=True)
            time.sleep(2)
    raise RuntimeError(package)

def part(item):
    name=item['npmPackage']
    check(name in ['tripilot-model-qwen-part-'+str(i) for i in range(1,6)],'package name mismatch')
    data=download(name,'artifacts/weights.part')
    check(len(data)==item['bytes'] and hashlib.sha256(data).hexdigest()==item['sha256'],'part checksum failed')
    p=pathlib.Path('tmp',name+'.part')
    p.write_bytes(data)
    return p
meta=download('tripilot-model-qwen','provenance.json')
model=json.loads(meta)['model']
check(model['sha256']==sha and model['bytes']==396705472,'model SHA mismatch')
pathlib.Path('Qwen3-provenance.json').write_bytes(meta)
with concurrent.futures.ThreadPoolExecutor(5) as pool:
    files=list(pool.map(part,model['parts']))
pending=pathlib.Path('tmp','model.gguf')
digest=hashlib.sha256()
with pending.open('wb') as o:
    for f in files:
        data=f.read_bytes()
        digest.update(data)
        o.write(data)
check(digest.hexdigest()==sha and pending.stat().st_size==396705472,'final model checksum failed')
pending.replace('Qwen3-0.6B-Q4_K_M.gguf')
print('Model verified',sha,flush=True)
for f in files:
    f.unlink()
    f.with_suffix('.tgz').unlink()
