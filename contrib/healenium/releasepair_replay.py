import json,re,sys,html
from html.parser import HTMLParser
INTER={"button","link","checkbox","radio","textbox","combobox","listbox","option","tab","menuitem","switch","searchbox","slider","spinbutton"}
BTN={"submit","button","reset","image"}
TXT={"text","email","tel","password","search","url","number","date","datetime-local","month","week","time"}
class P(HTMLParser):
    def __init__(s): super().__init__(); s.tag=None; s.attrs={}
    def handle_starttag(s,t,a):
        if s.tag is None: s.tag=t.lower(); s.attrs={k.lower():(v or '') for k,v in a}
def parse(h):
    p=P()
    try: p.feed(h or '')
    except Exception: pass
    return p.tag or '', p.attrs
def b2n(v):
    if v is None: return None
    v=v.strip(); return v or None
def norm(t): return re.sub(r'\s+',' ',t).strip().lower()
def toks(t):
    out=[]
    for w in t.split(' '):
        w=re.sub(r'^[^\w]+|[^\w]+$','',w)
        if w and w not in out: out.append(w)
    return set(out)
def itype(a): return (a.get('type') or 'text').lower()
def role(tag,a):
    r=b2n(a.get('role'))
    if r: return r.split()[0].lower()
    if tag=='button': return 'button'
    if tag=='a': return 'link' if b2n(a.get('href')) else 'a'
    if tag=='select': return 'combobox'
    if tag=='textarea': return 'textbox'
    if tag=='option': return 'option'
    if tag=='input':
        t=itype(a)
        if t in BTN: return 'button'
        if t in ('checkbox','radio'): return t
        if t=='range': return 'slider'
        if t in ('hidden','file','color'): return 'input-'+t
        return 'textbox'
    return tag
def ctype(tag,a):
    if tag=='input': return itype(a)
    if tag=='button': return (a.get('type') or 'submit').lower()
    return None
def accname(tag,a,text):
    n=b2n(a.get('aria-label'))
    if n is None and tag=='input' and itype(a) in BTN: n=b2n(a.get('value'))
    if n is None and tag not in ('input','select','textarea'): n=b2n(text)
    for k in ('placeholder','title','alt'):
        if n is None: n=b2n(a.get(k))
    if n is None: return None
    n=norm(n); return None if len(n)>200 else n
def href(a):
    h=b2n(a.get('href'))
    if h is None or h.startswith('#') or h.lower().startswith('javascript:'): return None
    h=h.split('#')[0]
    if '://' in h:
        i=h.find('/',h.find('://')+3); h=h[i:] if i>=0 else '/'
    if len(h)>1 and h.endswith('/'): h=h[:-1]
    return h or None
def verify(bh,btext,ah,atext):
    v={'verdict':'MATCH','reasons':[],'n':0}
    def mm(r): v['verdict']='MISMATCH'; v['reasons'].append(r)
    def un(r):
        if v['verdict']!='MISMATCH': v['verdict']='UNCERTAIN'
        v['reasons'].append(r)
    bt,ba=parse(bh); at,aa=parse(ah)
    if not bt or not at: un('no html'); return v
    rb,ra=role(bt,ba),role(at,aa)
    v['n']+=1
    if rb!=ra: mm('role %s->%s'%(rb,ra))
    tb,ta=ctype(bt,ba),ctype(at,aa)
    if tb and ta and rb==ra:
        v['n']+=1
        if tb!=ta: (un if tb in TXT and ta in TXT else mm)('type %s->%s'%(tb,ta))
    inter=rb in INTER or ra in INTER
    nb,na=accname(bt,ba,btext),accname(at,aa,atext)
    if nb or na:
        v['n']+=1
        if not nb or not na: un('name appeared/disappeared')
        elif nb!=na:
            sb,sa=toks(nb),toks(na)
            if sb==sa or sa>=sb or sb>=sa: un('name copy edit')
            elif inter: mm("name '%s'->'%s'"%(nb,na))
            else: un('name changed (non-interactive)')
    def ex(lbl,x,y):
        if x is None and y is None: return
        v['n']+=1
        if x is None or y is None: un(lbl+' appeared/disappeared')
        elif x!=y: mm(lbl+' changed')
    ex('field name',b2n(ba.get('name')),b2n(aa.get('name')))
    if rb in ('checkbox','radio'): ex('value',b2n(ba.get('value')),b2n(aa.get('value')))
    ex('href',href(ba),href(aa))
    if v['n']<=1 and v['verdict']=='MATCH': un('only role')
    return v
rows=json.load(open(sys.argv[1]))
from collections import Counter
c=Counter(); ex=[]
for r in rows:
    if not r.get('hlm_healed'): continue
    lab=r.get('hlm_label')
    bt=(r.get('before_fp') or {}).get('text') or ''
    at=(r.get('hlm_fp') or {}).get('text') or ''
    v=verify(r.get('before_html'),bt,r.get('hlm_html'),at)
    c[(lab,v['verdict'])]+=1
    app=r['pair'].split('_')[0]
    c[('app',app,lab,v['verdict'])]+=1
for k in sorted([k for k in c if k[0]!='app'],key=str): print(k,c[k])
apps=sorted(set(k[1] for k in c if k[0]=='app'))
for a in apps:
    print(a,{(l,vv):c[('app',a,l,vv)] for (_,aa,l,vv) in [k for k in c if k[0]=='app' and k[1]==a]})
