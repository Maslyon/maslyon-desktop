# Maslyon logoları: aynı M, sağ altta uygulamayı ayıran renkli rozet. Çalıştır: python3 ciz-rozet.py
# Yeni uygulama: M'sini (ciz*.py) çiz, aşağıya bir satır ekle.
import re, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
X, Y, R = 742, 742, 150   # rozetin yeri ve boyu
HARF = {
    'U': 'M-52 -70V12A52 52 0 0 0 52 12V-70',
    'D': 'M-46 -68V68H-8A68 68 0 0 0 -8 -68Z',
}
def harf(ad):
    return f'<path d="{HARF[ad]}" fill="none" stroke="#fff" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/>'
# Desktop bir uygulama değil, hepsinin durduğu yer: dört kare
def kareler():
    return '<g fill="#fff">' + ''.join(f'<rect x="{x}" y="{y}" width="66" height="66" rx="17"/>' for y in (-76, 10) for x in (-76, 10)) + '</g>'
ROZET = {
    'maslyon-desktop.svg': ('#4b9bff', '#1f6fe5', kareler()),
    'maslyon-upscale.svg': ('#2fc48d', '#0f9a68', harf('U')),
    '../uygulamalar/maslyon-dikte/logo/maslyon-dikte.svg': ('#ff7a66', '#e8432f', harf('D')),
}
for dosya, (ust, alt, isaret) in ROZET.items():
    svg = re.sub(r'<g id="rozet">.*?</g><!--rozet-->', '', open(dosya).read(), flags=re.S)
    rozet = (f'<g id="rozet"><linearGradient id="r" x1="0" y1="0" x2="0" y2="1"><stop stop-color="{ust}"/><stop offset="1" stop-color="{alt}"/></linearGradient>'
             f'<circle cx="{X}" cy="{Y}" r="{R+26}" fill="#19181b"/><circle cx="{X}" cy="{Y}" r="{R}" fill="url(#r)"/>'
             f'<g transform="translate({X} {Y})">{isaret}</g></g><!--rozet-->')
    open(dosya, 'w').write(svg.replace('</svg>', rozet + '</svg>'))
