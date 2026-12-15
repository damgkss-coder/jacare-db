'use strict';
window.hqScene=(()=>{
 const canvas=document.getElementById('scene'),ctx=canvas.getContext('2d');
 let angle=Math.PI/4,zoom=1,jobs=[],hits=[],frame=0,w=0,h=0;
 const agents=[['Tuki',1.5,1.5,'#9efab4'],['Nexus',4.5,1.5,'#64caff'],['Maya',7.5,1.5,'#ffce85'],['Sentinel',10.5,1.5,'#8aafff'],['Jack',1.5,4.8,'#a6f5c8'],['Atlas',4.5,4.8,'#b0a0ff'],['Vega',7.5,4.8,'#ff96cb'],['Echo',10.5,4.8,'#9fdfef']];
 const colors={pending:'#a6b4c3',work:'#7dffa5',wait:'#ffcb76',error:'#ff8e9d',idle:'#91a1b6'},labels={pending:'En cola',work:'Trabajando',wait:'Autorizar',error:'Error',idle:'Disponible'};
 function status(a){return ['work','wait','pending','error'].find(s=>jobs.some(j=>j.status===s&&j.steps[j.index]===a))||'idle';}
 function shade(hex,k){let n=parseInt(hex.slice(1),16);return 'rgb('+[n>>16,(n>>8)&255,n&255].map(v=>Math.min(255,Math.round(v*k))).join(',')+')';}
 function draw(){
  const rect=canvas.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1);if(!rect.width||!rect.height)return;
  if(w!==rect.width||h!==rect.height){w=rect.width;h=rect.height;canvas.width=w*dpr;canvas.height=h*dpr;}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  const scale=Math.min(w/17,h/11)*zoom,cs=Math.cos(angle),sn=Math.sin(angle),tilt=.53;
  const project=([x,y,z])=>{x-=6;y-=3.65;return [w/2+(x*cs-y*sn)*scale,h*.57+(x*sn+y*cs)*scale*tilt-z*scale*.85];};
  const depth=([x,y,z])=>(x-6)*sn+(y-3.65)*cs+z*.62;
  const faces=[];
  function poly(pts,color,stroke){faces.push({pts,color,stroke,d:pts.reduce((a,p)=>a+depth(p),0)/pts.length});}
  function box(x,y,z,dx,dy,dz,col){
   const a=[x,y,z],b=[x+dx,y,z],c=[x+dx,y+dy,z],d=[x,y+dy,z],A=[x,y,z+dz],B=[x+dx,y,z+dz],C=[x+dx,y+dy,z+dz],D=[x,y+dy,z+dz];
   // Only front-facing sides, plus top; 3D world coordinates are reprojected with camera rotation.
   if(cs<0)poly([a,b,B,A],shade(col,.76));else poly([d,c,C,D],shade(col,.72));
   if(sn<0)poly([a,d,D,A],shade(col,.57));else poly([b,c,C,B],shade(col,.59));
   poly([A,B,C,D],col);
  }
  const paint=(pts,col,stroke)=>{ctx.beginPath();pts.forEach((p,i)=>{const [x,y]=project(p);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();ctx.fillStyle=col;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=.7;ctx.stroke();}};
  paint([[0,0,-.15],[12,0,-.15],[12,7.3,-.15],[0,7.3,-.15]],'#15222a');
  paint([[0,7.3,-.24],[12,7.3,-.24],[12,7.3,0],[0,7.3,0]],'#233238');paint([[12,0,-.24],[12,7.3,-.24],[12,7.3,0],[12,0,0]],'#1e2c33');
  for(let x=0;x<12;x++)for(let y=0;y<7;y++)paint([[x,y,.005],[x+1,y,.005],[x+1,y+1,.005],[x,y+1,.005]],(x+y)%2?'#34464b':'#3b4f52','#45575b');
  // Low partitions keep all eight stations visible even when rotating.
  box(0,0,0,12,.13,.72,'#62747a');box(0,0,0,.13,7.3,.72,'#62747a');
  box(5.8,3.4,0,.13,.95,.56,'#657d81');box(.2,3.55,0,2.4,.08,.5,'#617c80');box(9.4,3.55,0,2.4,.08,.5,'#617c80');
  // Central meeting island, wall display and greenery.
  box(4.9,3.0,0,2.1,.65,.12,'#657d81');box(5,3.05,.12,1.9,.55,.48,'#7c6150');
  box(5.1,.12,.5,1.8,.13,.85,'#111c29');box(3.2,.18,0,.56,.45,1.35,'#253b4d');for(let z=.2;z<1.2;z+=.2)box(3.25,.64,z,.44,.02,.07,'#78d9ba');box(5.2,.27,.62,1.6,.02,.62,'#83b6a2');
  for(const [x,y] of [[.35,.35],[11.3,.35],[.35,6.7],[11.3,6.7]]){box(x,y,0,.38,.38,.4,'#bf9b72');box(x-.03,y-.03,.4,.44,.44,.52,'#4fa66d');box(x+.05,y+.05,.92,.25,.25,.25,'#7bcb80');}
  for(const [a,x,y,c] of agents){
   const s=status(a),bob=s==='work'&&!matchMedia('(prefers-reduced-motion: reduce)').matches?Math.sin(frame*.09)*.04:0;
   box(x-.95,y-.48,0,1.9,1.95,.035,a==='Tuki'?'#456e61':a==='Nexus'?'#3b536d':a==='Maya'?'#736345':'#46595f');
   for(const dx of [-.66,.52])for(const dy of [-.28,.39])box(x+dx,y+dy,.05,.13,.13,.62,'#a28d75');
   box(x-.82,y-.42,.66,1.62,.98,.15,'#b69b78');
   box(x-.33,y-.35,.82,.66,.16,.43,'#13232c');box(x-.28,y-.17,.88,.56,.025,.31,s==='work'?'#8cffad':c);
   box(x-.08,y-.12,.82,.16,.16,.09,'#22323a');box(x-.31,y+.19,.82,.62,.17,.03,'#e0d5ba');
   box(x-.28,y+.92,.05,.56,.54,.3,'#4b6166');box(x-.32,y+1.32,.35,.64,.12,.68,'#52696e');
   box(x-.25,y+.94,.35,.5,.4,.53,c);box(x-.2,y+.99,.88+bob,.4,.35,.37,'#e5ba91');box(x-.22,y+.97,1.17+bob,.44,.4,.13,'#3b302d');
   box(x-.39,y+.73,.62,.14,.34,.15,'#e5ba91');box(x+.25,y+.73,.62,.14,.34,.15,'#e5ba91');
  }
  faces.sort((a,b)=>a.d-b.d);for(const f of faces)paint(f.pts,f.color,f.stroke);
  hits=[];for(const [a,x,y] of agents){const [px,py]=project([x,y+.8,1.65]),s=status(a);ctx.font='600 11px system-ui';const title=a+' · '+labels[s],tw=ctx.measureText(title).width+20;ctx.fillStyle='#10212a';ctx.beginPath();ctx.roundRect(px-tw/2,py-14,tw,23,7);ctx.fill();ctx.strokeStyle=colors[s];ctx.stroke();ctx.fillStyle=colors[s];ctx.textAlign='center';ctx.fillText(title,px,py+1);if(s==='work'||s==='wait'){ctx.fillStyle=colors[s];ctx.beginPath();ctx.arc(px+tw/2-3,py-13,4+Math.sin(frame*.09),0,Math.PI*2);ctx.fill();}hits.push({a,x:px-tw/2,y:py-14,w:tw,h:23});}
 }
 function tick(){frame++;draw();requestAnimationFrame(tick);}
 canvas.addEventListener('click',e=>{const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,hit=[...hits].reverse().find(p=>x>=p.x&&x<=p.x+p.w&&y>=p.y&&y<=p.y+p.h);if(hit){document.getElementById('agent').value=hit.a;document.getElementById('title').focus();}});
 for(const [id,fn] of [['left',()=>angle-=Math.PI/8],['right',()=>angle+=Math.PI/8],['zoomOut',()=>zoom=Math.max(.65,zoom-.15)],['zoomIn',()=>zoom=Math.min(1.4,zoom+.15)]])document.getElementById(id).onclick=fn;
 requestAnimationFrame(tick);return {update(value){jobs=value||[];}};
})();
