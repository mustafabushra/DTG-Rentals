import json
C=[json.loads(l) for l in open('c.json')]; U={json.loads(l)['id'].split('/')[-1] for l in open('u.json')}; P=[json.loads(l) for l in open('p.json')]
today='2026-12-11'
for c in C:
  c['id']=c['id'].split('/')[-1]
for c in C:
  if c['st'] not in ('active','expired') or c['closed'] or not c.get('e') or c['e']>=today: continue
  same_u=[o for o in C if o['id']!=c['id'] and o['u']==c['u']]
  same_t=[o for o in C if o['id']!=c['id'] and o['t']==c['t']]
  unpaid=sum(1 for p in P if p['c']==c['id'] and p['st']!='paid')
  print('ROW', c['id'][-5:], 'unit', (c['u'] or 'NONE')[-4:], 'unitExists', c['u'] in U, c['s'], c['e'], c['st'], 'unpaid', unpaid, 'unitOthers', [(o['id'][-5:], o['s'], o['st']) for o in same_u], 'tenantOthers', [(o['id'][-5:], o['s'], o['st'], (o['u'] or '')[-4:]) for o in same_t])
