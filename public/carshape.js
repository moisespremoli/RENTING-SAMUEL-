/* Desenho do carro (topo, lados, frente, traseira) e listas da vistoria. Usado no painel e nos PDFs. */
var CARSHAPES={W:460,H:690,
 fuel:['Vazio','1/8','1/4','3/8','1/2','5/8','3/4','7/8','Cheio'],clean:['Limpo','Normal','Sujo'],
 items:[['chaves','Chaves'],['docs','Documentos do veículo'],['kit','Triângulo e colete'],['suplente','Pneu suplente / kit'],['tapetes','Tapetes'],['acess','Acessórios (rádio, GPS…)']],
 shapes:(function(){
  var I=[1,0,0,1,0,0],B=[1.19,0,0,1,-43.7,0],M=[-1,0,0,1,460,0],G='#e4e4df',T='#c9c9c3',out=[];
  function add(d,f,w){out.push({d:d,m:B,f:f,w:w})}
  function bothD(d,f,w){out.push({d:d,m:[1,0,0,1,-16,0],f:f,w:w});out.push({d:d,m:[-1,0,0,1,476,0],f:f,w:w})}
  function both(d,f,w){out.push({d:d,m:I,f:f,w:w});out.push({d:d,m:M,f:f,w:w})}
  /* carroçaria vista de cima, com frente para cima */
  add('M162 72 Q230 58 298 72 L312 200 L314 300 L314 450 L304 590 Q230 612 156 590 L146 450 L146 300 L148 200 Z','#ffffff',2.2);
  add('M156 74 Q230 60 304 74 M150 200 L310 200 M150 456 L310 456 M156 590 Q230 606 304 590');
  add('M174 204 L286 204 L272 262 L188 262 Z',G);                 /* pára-brisas */
  add('M188 262 L272 262 L272 398 L188 398 Z M200 292 L260 292 L260 368 L200 368 Z','#f4f4f1'); /* tejadilho */
  add('M188 398 L272 398 L288 452 L172 452 Z',G);                 /* vidro traseiro */
  add('M200 110 Q230 100 260 110 M230 78 L230 196 M176 96 Q176 150 182 196 M284 96 Q284 150 278 196'); /* capô */
  add('M200 470 L260 470 M176 478 L176 580 M284 478 L284 580'); /* mala */
  /* para-choques */
  add('M160 66 L160 42 Q160 22 192 20 L268 20 Q300 22 300 42 L300 66 Z','#ffffff',2);
  add('M168 30 h30 v12 h-30 z M262 30 h30 v12 h-30 z M208 32 h44 v10 h-44 z M196 52 h68','#f4f4f1');
  add('M160 624 L300 624 L300 646 Q300 670 268 670 L192 670 Q160 670 160 646 Z','#ffffff',2);
  add('M168 632 h32 v10 h-32 z M260 632 h32 v10 h-32 z M208 640 h44 v14 h-44 z M196 660 h68','#f4f4f1');
  /* rodas */
  [[130,170],[130,505]].forEach(function(c){var x=c[0],y=c[1];
   both('M'+(x-27)+' '+y+' a27 27 0 1 0 54 0 a27 27 0 1 0 -54 0','#d2d2cc',2);
   both('M'+(x-16)+' '+y+' a16 16 0 1 0 32 0 a16 16 0 1 0 -32 0','#ffffff');
   both('M'+x+' '+(y-14)+' L'+x+' '+(y+14)+' M'+(x-14)+' '+y+' L'+(x+14)+' '+y+' M'+(x-10)+' '+(y-10)+' L'+(x+10)+' '+(y+10)+' M'+(x+10)+' '+(y-10)+' L'+(x-10)+' '+(y+10));
   both('M'+(x-4)+' '+y+' a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0','#d2d2cc')});
  /* portas abertas (lado esquerdo e espelhada no direito) */
  bothD('M146 212 L146 324 L82 330 Q68 330 66 316 L64 236 Q64 220 80 218 Z','#ffffff',2);
  bothD('M80 226 L138 222 L138 268 L76 270 Z',G);
  bothD('M76 284 L138 284 M120 296 h14');
  bothD('M146 332 L146 444 L82 438 Q68 438 66 424 L64 350 Q64 334 80 334 Z','#ffffff',2);
  bothD('M80 342 L138 340 L138 384 L76 388 Z',G);
  bothD('M76 398 L138 398 M120 410 h14');
  /* espelhos retrovisores */
  bothD('M146 204 L124 198 Q114 198 114 208 L118 216 L146 214 Z','#ffffff');
  return out})(),
 labels:[{t:'FRENTE',x:230,y:12,a:'m'},{t:'TRASEIRA',x:230,y:686,a:'m'},{t:'ESQUERDA',x:40,y:60,a:'m'},{t:'DIREITA',x:420,y:60,a:'m'}]
};
/* Indicador de combustível: posição 0 (Vazio) à esquerda … 8 (Cheio) à direita */
CARSHAPES.fuelIdx=function(v){var i=CARSHAPES.fuel.indexOf(v);if(i<0&&v==='3/4')i=6;return i};
CARSHAPES.fuelSvg=function(v,id){var i=CARSHAPES.fuelIdx(v),cx=120,cy=112,r=88,P=function(k,rr){var a=Math.PI*(1-k/8);return[(cx+rr*Math.cos(a)).toFixed(1),(cy-rr*Math.sin(a)).toFixed(1)]},o='<svg'+(id?' id="'+id+'"':'')+' viewBox="0 0 240 140" class="fgs" role="img" aria-label="Combustível: '+(i<0?'não indicado':v)+'">';
 var a0=P(0,r),a1=P(8,r);o+='<path d="M'+a0+' A'+r+' '+r+' 0 0 1 '+a1+'" fill="none" stroke="#e4e4df" stroke-width="16" stroke-linecap="butt"/>';
 if(i>0){var e=P(i,r);o+='<path d="M'+a0+' A'+r+' '+r+' 0 0 1 '+e+'" fill="none" stroke="'+(i<=2?'#d92d20':'#ffc400')+'" stroke-width="16"/>'}
 for(var k=0;k<=8;k++){var t0=P(k,r-12),t1=P(k,r+(k%2?4:9));o+='<line x1="'+t0[0]+'" y1="'+t0[1]+'" x2="'+t1[0]+'" y2="'+t1[1]+'" stroke="#111" stroke-width="'+(k%2?1.2:2.4)+'"/>'}
 [[0,'E'],[4,'½'],[8,'F']].forEach(function(q){var t=P(q[0],r-28);o+='<text x="'+t[0]+'" y="'+(+t[1]+5)+'" text-anchor="middle" font-size="15" font-weight="700" font-family="Archivo,Arial,sans-serif" fill="#111">'+q[1]+'</text>'});
 if(i>=0){var n=P(i,r-6);o+='<line x1="'+cx+'" y1="'+cy+'" x2="'+n[0]+'" y2="'+n[1]+'" stroke="#111" stroke-width="4" stroke-linecap="round"/>'}
 o+='<circle cx="'+cx+'" cy="'+cy+'" r="8" fill="#111"/><circle cx="'+cx+'" cy="'+cy+'" r="3" fill="#ffc400"/></svg>';return o};
if(typeof module!=='undefined')module.exports=CARSHAPES;
