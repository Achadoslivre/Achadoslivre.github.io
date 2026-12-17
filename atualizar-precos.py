import json, os, re, urllib.request, urllib.parse

CID=os.environ['ML_CLIENT_ID']; SECRET=os.environ['ML_CLIENT_SECRET']
def req(url, data=None, headers=None):
    r=urllib.request.Request(url, data=data, headers=headers or {})
    with urllib.request.urlopen(r, timeout=30) as resp:
        return resp.status, resp.geturl(), resp.read().decode('utf-8','ignore')

# token client_credentials
body=urllib.parse.urlencode({'grant_type':'client_credentials','client_id':CID,'client_secret':SECRET}).encode()
_,_,txt=req('https://api.mercadolibre.com/oauth/token', body, {'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'})
token=json.loads(txt)['access_token']

with open('produtos.json',encoding='utf-8') as f: data=json.load(f)
def fmt(v): return 'R$ '+f'{v:,.2f}'.replace(',','X').replace('.',',').replace('X','.')
changed=0
for p in data.get('links',[]):
    url=p.get('url','')
    if 'meli.la' not in url and 'mercadolivre' not in url: continue
    try:
        _,final,_=req(url, headers={'User-Agent':'Mozilla/5.0'})
        m=re.search(r'(MLB-?\d+)', final)
        if not m: print('sem id', p.get('title')); continue
        iid=m.group(1).replace('-','')
        _,_,txt=req(f'https://api.mercadolibre.com/items/{iid}', headers={'Authorization':'Bearer '+token})
        item=json.loads(txt)
        price=item.get('price'); old=item.get('original_price')
        if price:
            new=fmt(price)
            if p.get('price')!=new:
                print(p.get('title'), p.get('price'),'->',new); p['price']=new; changed+=1
            p['oldPrice']=fmt(old) if old and old>price else ''
    except Exception as e:
        print('erro', p.get('title'), e)
with open('produtos.json','w',encoding='utf-8') as f: json.dump(data,f,ensure_ascii=False,indent=2)
print('mudaram',changed)
