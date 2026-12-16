/* Desenho do carro (topo, lados, frente, traseira) e listas da vistoria. Usado no painel e nos PDFs. */
var CARSHAPES={W:640,H:450,
 fuel:['Vazio','1/4','1/2','3/4','Cheio'],clean:['Limpo','Normal','Sujo'],
 items:[['chaves','Chaves'],['docs','Documentos do veículo'],['kit','Triângulo e colete'],['suplente','Pneu suplente / kit'],['tapetes','Tapetes'],['acess','Acessórios (rádio, GPS…)']],
 shapes:[
  /* topo */
  {d:'M62 30 Q100 6 138 30 L150 100 L152 150 L152 320 L146 388 Q100 414 54 388 L48 320 L48 150 L50 100 Z',m:[1,0,0,1,20,10]},
  {d:'M66 120 L134 120 L128 160 L72 160 Z M72 160 L128 160 L128 268 L72 268 Z M72 268 L128 268 L136 304 L64 304 Z',m:[1,0,0,1,20,10]},
  {d:'M70 62 Q100 50 130 62 M70 358 Q100 370 130 358 M48 200 L152 200',m:[1,0,0,1,20,10]},
  {d:'M36 74 h12 v40 h-12 z M152 74 h12 v40 h-12 z M36 300 h12 v40 h-12 z M152 300 h12 v40 h-12 z M48 128 l-10 4 l0 10 l10 -2 z M152 128 l10 4 l0 10 l-10 -2 z',m:[1,0,0,1,20,10]},
  /* lado esquerdo (frente à esquerda) e direito (espelhado) */
  {d:'M8 92 L8 74 Q8 62 28 58 L84 52 Q112 22 152 20 L226 20 Q262 24 288 52 L332 58 Q352 62 352 76 L352 92 Z',m:[1,0,0,1,250,20]},
  {d:'M104 52 L128 28 L186 28 L186 52 Z M194 52 L194 28 L228 28 Q248 32 266 52 Z M190 28 L190 92',m:[1,0,0,1,250,20]},
  {d:'M78 92 a22 22 0 1 0 44 0 a22 22 0 1 0 -44 0 M248 92 a22 22 0 1 0 44 0 a22 22 0 1 0 -44 0',m:[1,0,0,1,250,20]},
  {d:'M8 92 L8 74 Q8 62 28 58 L84 52 Q112 22 152 20 L226 20 Q262 24 288 52 L332 58 Q352 62 352 76 L352 92 Z',m:[-1,0,0,1,610,160]},
  {d:'M104 52 L128 28 L186 28 L186 52 Z M194 52 L194 28 L228 28 Q248 32 266 52 Z M190 28 L190 92',m:[-1,0,0,1,610,160]},
  {d:'M78 92 a22 22 0 1 0 44 0 a22 22 0 1 0 -44 0 M248 92 a22 22 0 1 0 44 0 a22 22 0 1 0 -44 0',m:[-1,0,0,1,610,160]},
  /* frente e traseira */
  {d:'M14 96 L14 66 Q14 54 32 50 L42 34 Q50 16 90 14 Q130 16 138 34 L148 50 Q166 54 166 66 L166 96 Z M48 48 L56 30 Q70 24 90 24 Q110 24 124 30 L132 48 Z M24 66 h28 v10 h-28 z M128 66 h28 v10 h-28 z M62 76 h56 v12 h-56 z M20 96 h18 v16 h-18 z M142 96 h18 v16 h-18 z',m:[1,0,0,1,250,300]},
  {d:'M14 96 L14 66 Q14 54 32 50 L42 34 Q50 16 90 14 Q130 16 138 34 L148 50 Q166 54 166 66 L166 96 Z M48 48 L56 30 Q70 24 90 24 Q110 24 124 30 L132 48 Z M24 66 h28 v10 h-28 z M128 66 h28 v10 h-28 z M70 78 h40 v14 h-40 z M20 96 h18 v16 h-18 z M142 96 h18 v16 h-18 z',m:[1,0,0,1,450,300]}
 ],
 labels:[{t:'TOPO',x:120,y:444,a:'m'},{t:'LADO ESQUERDO  (frente à esquerda)',x:250,y:34,a:'s'},{t:'LADO DIREITO  (frente à direita)',x:250,y:174,a:'s'},{t:'FRENTE',x:340,y:440,a:'m'},{t:'TRASEIRA',x:540,y:440,a:'m'}]
};
if(typeof module!=='undefined')module.exports=CARSHAPES;
