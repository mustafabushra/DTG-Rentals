import os, json, base64, io, subprocess, urllib.request, datetime
from PIL import Image
AT = os.environ['AT']; BASE = 'https://firestore.googleapis.com/v1/projects/dtg-rentals/databases/(default)/documents'
def req(method, url, body=None):
    r = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Authorization': f'Bearer {AT}', 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(r).read() or b'{}')
def query(col, field=None, val=None):
    q = {'from': [{'collectionId': col, 'allDescendants': True}]}
    if field: q['where'] = {'fieldFilter': {'field': {'fieldPath': field}, 'op': 'EQUAL', 'value': {'stringValue': val}}}
    return [x['document'] for x in req('POST', BASE + ':runQuery', {'structuredQuery': q}) if 'document' in x]
def enc(v):
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: enc(x) for k, x in v.items()}}}
    return {'stringValue': str(v)}
def patch(path, data):
    mask = '&'.join(f'updateMask.fieldPaths={k}' for k in data)
    return req('PATCH', f'https://firestore.googleapis.com/v1/{path}?{mask}', {'fields': {k: enc(v) for k, v in data.items()}})

# 1) ملف الشيكات
att = query('attachments', 'name', 'شيكات')[0]
org_prefix = att['name'].rsplit('/attachments/', 1)[0]  # projects/.../documents/orgs/{org}
chunks = sorted(query('fileChunks', 'fileId', att['name'].split('/')[-1]), key=lambda d: int(d['fields']['index']['integerValue']))
pdf = base64.b64decode(''.join(c['fields']['data']['stringValue'] for c in chunks).split(',', 1)[1])
open('/tmp/c.pdf', 'wb').write(pdf)
subprocess.run(['pdftoppm', '-r', '150', '-png', '/tmp/c.pdf', '/tmp/pg'], check=True)
pages = {1: Image.open('/tmp/pg-1.png'), 2: Image.open('/tmp/pg-2.png'), 3: Image.open('/tmp/pg-3.png')}
CROPS = {'000002': (1, .060, .000, .945, .313), '000003': (1, .060, .313, .945, .625),
         '000004': (1, .060, .625, .945, .935), '000005': (2, .000, .172, .995, .828), 'atm': (3, 0, 0, 1, 1)}
def img(key):
    pg, l, t, r, b = CROPS[key]; im = pages[pg]; W, H = im.size
    c = im.crop((int(l*W), int(t*H), int(r*W), int(b*H))).convert('RGB')
    buf = io.BytesIO(); c.save(buf, 'JPEG', quality=82)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode(), len(buf.getvalue())

now = datetime.datetime.utcnow().isoformat() + 'Z'
def add_attachment(aid, name, entity_type, entity_id, key):
    uri, size = img(key)
    assert len(uri) < 700000
    req('PATCH', f'https://firestore.googleapis.com/v1/{org_prefix}/fileChunks/{aid}_0', {'fields': {k: enc(v) for k, v in {'fileId': aid, 'index': 0, 'data': uri}.items()}})
    req('PATCH', f'https://firestore.googleapis.com/v1/{org_prefix}/attachments/{aid}', {'fields': {k: enc(v) for k, v in {
        'id': aid, 'entityType': entity_type, 'entityId': entity_id, 'name': name, 'uri': '', 'chunks': 1,
        'mimeType': 'image/jpeg', 'type': 'image', 'size': size, 'category': 'payment',
        'uploadedAt': now, 'uploadedBy': 'مصطفى (من ملف الشيكات)'}.items()}})
    print('attachment', aid, size)

C = 'c1784037533992'
pay = lambda n: f'pay_{C}_{n}'
# 2) الشيكات على الأقساط
cheques = {
  2: {'number': '000002', 'bank': 'Emirates NBD', 'date': '2026-11-02', 'status': 'cleared', 'receivedAt': '2026-07-13', 'depositedAt': '2026-07-13', 'clearedAt': '2026-12-03'},
  3: {'number': '000003', 'bank': 'Emirates NBD', 'date': '2027-02-02', 'status': 'deposited', 'receivedAt': '2026-07-13', 'depositedAt': '2026-07-13'},
  4: {'number': '000004', 'bank': 'Emirates NBD', 'date': '2027-05-02', 'status': 'deposited', 'receivedAt': '2026-07-13', 'depositedAt': '2026-07-13'},
}
for n, ch in cheques.items():
    patch(f'{org_prefix}/payments/{pay(n)}', {'cheque': ch}); print('cheque', n)
    add_attachment(f'att_chq_{ch["number"]}', f'شيك {ch["number"]} — القسط {n}', 'payment', pay(n), ch['number'])
# 3) التأمين
patch(f'{org_prefix}/contracts/{C}', {'deposit': {'amount': 3000, 'status': 'held', 'method': 'cheque', 'chequeNumber': '000005', 'receivedDate': '2026-12-03'}})
add_attachment('att_chq_000005', 'شيك التأمين 000005', 'contract', C, '000005')
add_attachment('att_chq_atm_20260713', 'إيصال إيداع الشيكات — 13 يوليو 2026', 'contract', C, 'atm')
# 4) سجل الإجراءات
lid = 'log_hakan_cheques_20261203'
req('PATCH', f'https://firestore.googleapis.com/v1/{org_prefix}/auditLogs/{lid}', {'fields': {k: enc(v) for k, v in {
    'id': lid, 'action': 'edit', 'entityType': 'شيكات', 'entityName': 'هاكان غوندوز — W1-220', 'userId': 'z70x4OkpfZcOuYjCbihlOmYx5MB2',
    'userName': 'مصطفى بشرى حسن', 'timestamp': now,
    'details': 'تسجيل شيكات الأقساط 000002-000004 وتأمين 3,000 درهم (شيك 000005) مع صور الشيكات، من ملف الشيكات المرفوع'}.items()}})
# تحقق
for n in (2, 3, 4):
    d = req('GET', f'https://firestore.googleapis.com/v1/{org_prefix}/payments/{pay(n)}')
    print('verify', n, d['fields'].get('cheque', {}).get('mapValue', {}).get('fields', {}).get('number'), d['fields']['amount'])
d = req('GET', f'https://firestore.googleapis.com/v1/{org_prefix}/contracts/{C}')
print('verify deposit', json.dumps(d['fields'].get('deposit'), ensure_ascii=False)[:300])
