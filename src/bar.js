let w=e.w,
S=(c,s,k)=>JSX.jsx(`span`,{className:`block `+c,style:s,children:k}),
u=ROUND(e.usedPercent),
l=100-u,
d=e.display==`used`,
r=w&&Math.min(100,(w.resetsAt-new Date)/w.windowMinutes/600),
p=d?100-r:r;
return S(`relative rounded-full ${e.trackClassName??`bg-muted`} ${e.className}`,{},[
S(`h-full rounded-full ${COLOR(w&&u>49?u>79?90:80:u,e.tone)}`,{width:(d?u:l)+`%`,backgroundImage:!d&&r>0&&`linear-gradient(90deg,#0000 ${r/l*100}%,#f0b100 0)`}),
r>l&&S(`absolute inset-y-0`,{left:(d?p:l)+`%`,width:r-l+`%`,background:`repeating-linear-gradient(135deg,#f0b100 0 1.5px,#0000 0 4px)`}),
r>0&&S(`absolute rounded-full bg-foreground`,{inset:-2,left:`min(${p}%,100% - 2px)`,width:2/devicePixelRatio})
])
