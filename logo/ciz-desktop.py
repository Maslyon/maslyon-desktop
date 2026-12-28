# Maslyon Desktop logosu: aynı M; ortası aşağı inen bir ok. Çalıştır: python3 ciz-desktop.py
import re
C,X,Y,G=72,224,260,10
eski=open('maslyon-upscale.svg').read()
kare=eski[:re.search(r'<g fill="#e8b23a"',eski).start()].replace('Maslyon Upscale','Maslyon Desktop')
ayak=lambda x:f'<rect x="{x}" y="{Y}" width="{2*C}" height="{7*C}"/>'
sol,sag,orta=X+2*C+G,X+6*C-G,512
ust=lambda x:Y+abs(abs(x-orta)-2*C)          # 45 derecelik kol
ok=f'M{sol} {ust(sol)}L{orta} {ust(orta)}L{sag} {ust(sag)}V{ust(sag)+2*C}L{orta} {ust(orta)+2*C}L{sol} {ust(sol)+2*C}Z'
open('maslyon-desktop.svg','w').write(f'{kare}<g fill="#f6f1e6">{ayak(X)}{ayak(X+6*C)}</g><path fill="#e8b23a" d="{ok}"/></svg>\n')
