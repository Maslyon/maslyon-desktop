# Maslyon Upscale logosu: M harfinin solu iri piksel, sağı pürüzsüz. Çalıştır: python3 ciz.py
import math
C=72                       # bir pikselin kenarı; harf 8 x 7 piksel
X,Y=512-4*C,512-3.5*C
def squircle(c=512,r=412,n=5):
    p=[]
    for a in range(0,360,2):
        t=math.radians(a);p.append((c+r*abs(math.cos(t))**(2/n)*(1 if math.cos(t)>=0 else -1),c+r*abs(math.sin(t))**(2/n)*(1 if math.sin(t)>=0 else -1)))
    return 'M'+'L'.join(f'{x:.1f} {y:.1f}' for x,y in p)+'Z'
cells=[(i,j) for i in (0,1) for j in range(7)]+[(2,1),(2,2),(3,2),(3,3)]
def mark(ink,pix,gap):
    r=''.join(f'<rect x="{X+i*C+gap/2:g}" y="{Y+j*C+gap/2:g}" width="{C-gap}" height="{C-gap}" rx="{gap*.7:g}"/>' for i,j in cells)
    a=lambda i,j:f'{X+i*C+gap/2*(i==4):g} {Y+j*C+gap/2*(j==0)-gap/2*(j==7):g}'
    return f'<g fill="{pix}">{r}</g><path fill="{ink}" d="M{a(4,2)}L{a(6,0)}H{X+8*C:g}V{Y+7*C-gap/2:g}H{X+6*C:g}V{Y+2*C:g}L{a(4,4)}Z"/>'
s=squircle()
icon=f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
<title>Maslyon Upscale</title>
<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2b2a2e"/><stop offset="1" stop-color="#141316"/></linearGradient><linearGradient id="e" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".35"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<path d="{s}" fill="url(#b)"/><path d="{s}" fill="none" stroke="url(#e)" stroke-width="6"/>
{mark('#f6f1e6','#e8b23a',10)}</svg>
'''
open('maslyon-upscale.svg','w').write(icon)
