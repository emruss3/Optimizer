"""Build a metre-scaled herringbone-like joint swatch from the bundled CC0 scan (Pillow)."""
from pathlib import Path
from PIL import Image
import random,math
P=Path(__file__).resolve().parent/'textures'
N=768
scan=Image.open(P/'alley-pavers.jpg').convert('L').resize((N,N))
s=scan.load()
rng=random.Random(36);C,R=6,11
palette=[[rng.gauss(0,6.2) for i in range(C)] for k in range(R)]
c=[];height=[]
for y in range(N):
 r=y*R/N;row=int(r);v=r%1
 for x in range(N):
  q=x*C/N+(.5 if row%2 else 0);i=int(q)%C;u=q%1
  dist=min(u*N/C,(1-u)*N/C,v*N/R,(1-v)*N/R)
  # 4–5 mm joint in a 1.55 m texture repeat, with the edge softened.
  j=max(0,min(1,(dist-.88)/1.30))
  base=palette[row][i]+(s[x,y]-128)*.38+math.sin(x*.052+y*.071)*1.45
  rgb=[round(max(0,min(255,j*(b+base)+(1-j)*m))) for b,m in zip((182,175,161),(125,121,111))]
  c.append(tuple(rgb));height.append(j*.66+s[x,y]/255*.06)
nr=[]
for y in range(N):
 for x in range(N):
  dx=(height[y*N+(x+1)%N]-height[y*N+(x-1)%N])*.57
  dy=(height[((y+1)%N)*N+x]-height[((y-1)%N)*N+x])*.57
  L=math.sqrt(dx*dx+dy*dy+1)
  nr.append((round(127.5*(1-dx/L)),round(127.5*(1+dy/L)),round(127.5*(1+1/L))))
for name,px in [('warwick-pavers-natural.jpg',c),('warwick-pavers-joint-normal.jpg',nr)]:
 im=Image.new('RGB',(N,N));im.putdata(px);im.save(P/name,quality=94,subsampling=0)
