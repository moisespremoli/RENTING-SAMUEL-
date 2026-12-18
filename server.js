const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Pool}=require('pg');
const PASS=process.env.APP_PASSWORD||'';
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const KINDS=['cars','rents','expenses','fines','settings'];
const MIME={'.html':'text/html; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.js':'text/javascript'};
const TZ='Europe/Lisbon';
const clip=(v,n)=>String(v==null?'':v).slice(0,n);
const lisbon=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return{date:`${p.year}-${p.month}-${p.day}`,hour:+p.hour}};
const dayDiff=(a,b)=>Math.round((new Date(b+'T00:00:00Z')-new Date(a+'T00:00:00Z'))/864e5);
const fd=s=>s.split('-').reverse().join('/');
const eur=n=>(+n||0).toLocaleString('pt-PT',{style:'currency',currency:'EUR'});
const cookieVal=()=>crypto.createHmac('sha256',PASS).update('photo').digest('hex');
const okCookie=h=>{const m=/(?:^|;\s*)pk=([a-f0-9]+)/.exec(h||'');if(!m||!PASS)return false;const a=Buffer.from(m[1]),b=Buffer.from(cookieVal());return a.length===b.length&&crypto.timingSafeEqual(a,b)};
const ok=p=>{const a=Buffer.from(p||''),b=Buffer.from(PASS);return PASS&&a.length===b.length&&crypto.timingSafeEqual(a,b)};
const send=(res,code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj))};
const body=req=>new Promise((r,j)=>{let d='';req.on('data',c=>{d+=c;if(d.length>1e6)req.destroy()});req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch(e){j(e)}})});
const raw=(req,max)=>new Promise((r,j)=>{const a=[];let n=0;req.on('data',c=>{n+=c.length;if(n>max){j(new Error('big'));req.destroy()}else a.push(c)});req.on('end',()=>r(Buffer.concat(a)));req.on('error',j)});

/* valores de um aluguer (igual ao painel) */
const baseDays=r=>Math.max(1,dayDiff(r.start,r.baseEnd||r.end));
const total=r=>baseDays(r)*r.daily+(r.ext||[]).reduce((a,e)=>a+Math.max(1,dayDiff(e.from,e.to))*e.daily+(+e.fee||0),0);
const paid=r=>(r.pays||[]).reduce((a,p)=>a+(+p.amount||0),0);

async function settings(){const {rows}=await pool.query("select data from items where kind='settings' and id='main'");return rows[0]?.data||{}}

/* ---------- API privada ---------- */
async function api(req,res,u){
  const parts=u.pathname.split('/').filter(Boolean);
  if(!ok(req.headers['x-pass']))return send(res,401,{error:'unauthorized'});
  if(req.method==='GET'&&parts[1]==='state'){
    const {rows}=await pool.query('select kind,id,data from items');
    const out={cars:[],rents:[],expenses:[],fines:[],settings:{}};
    rows.forEach(r=>{if(r.kind==='settings')out.settings=r.data;else out[r.kind].push(r.data)});
    return send(res,200,out);
  }
  if(req.method==='GET'&&parts[1]==='ping')return send(res,200,{ok:true});
  if(req.method==='POST'&&parts[1]==='login'){
    const sec=req.headers['x-forwarded-proto']==='https'?'; Secure':'';
    res.setHeader('set-cookie',`pk=${cookieVal()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${sec}`);return send(res,200,{ok:true});
  }
  if(req.method==='GET'&&parts[1]==='pdf'){
    const {rows}=await pool.query("select kind,id,data from items where (kind='rents' and id=$1) or kind='cars' or (kind='settings' and id='main') or (kind='fines' and id=$2)",[parts[3],u.searchParams.get('fine')||'']);
    const r=rows.find(x=>x.kind==='rents')?.data;if(!r)return send(res,404,{error:'Aluguer não encontrado'});
    const c=rows.find(x=>x.kind==='cars'&&x.id===r.car)?.data||{},st=rows.find(x=>x.kind==='settings')?.data||{};
    let ph={S:[],E:[]};
    if(parts[2]==='vistoria'){for(const [k,key] of [['S','out'],['E','in']]){const ids=((r.insp&&r.insp[key]&&r.insp[key].photos)||[]).slice(0,8);if(ids.length){const q=await pool.query('select id,data from photos where id=any($1)',[ids]);ph[k]=ids.map(i=>q.rows.find(x=>x.id===i)?.data).filter(Boolean)}}}
    const fine=rows.find(x=>x.kind==='fines')?.data||null;
    const buf=await makePdf(parts[2],r,c,st,ph,fine);
    res.writeHead(200,{'content-type':'application/pdf','content-disposition':`inline; filename="${parts[2]}-${(c.plate||'aluguer').replace(/[^\w-]/g,'')}.pdf"`});return res.end(buf);
  }
  if(parts[1]==='photos'){
    if(req.method==='POST'){
      const buf=await raw(req,6e6);if(buf.length<100)return send(res,400,{error:'Imagem inválida.'});
      const mime=/^image\/(jpeg|png|webp)$/.test(req.headers['content-type']||'')?req.headers['content-type']:'image/jpeg';
      const id='p'+Date.now().toString(36)+crypto.randomBytes(3).toString('hex');
      await pool.query('insert into photos(id,mime,data) values($1,$2,$3)',[id,mime,buf]);
      return send(res,200,{id});
    }
    if(req.method==='DELETE'&&parts[2]){await pool.query('delete from photos where id=$1',[parts[2]]);return send(res,200,{ok:true})}
  }
  if(parts[1]==='notify-test'&&req.method==='POST')return send(res,200,await notify(['Este é um aviso de teste do seu painel de alugueres.'],null,true));
  const kind=parts[1],id=parts[2];
  if(!KINDS.includes(kind)||!id)return send(res,404,{error:'not found'});
  if(req.method==='PUT'){
    const data=await body(req);data.id=id;
    await pool.query('insert into items(kind,id,data,updated_at) values($1,$2,$3,now()) on conflict(kind,id) do update set data=$3,updated_at=now()',[kind,id,data]);
    if(kind==='rents'&&data.insp&&data.insp.out)setTimeout(()=>check().catch(()=>{}),1500);
    return send(res,200,{ok:true});
  }
  if(req.method==='DELETE'){await pool.query('delete from items where kind=$1 and id=$2',[kind,id]);return send(res,200,{ok:true})}
  send(res,405,{error:'method'});
}


/* ---------- mensagem ao cliente e PDFs ---------- */
const DEFAULT_MSG='Olá {cliente}, o seu aluguer do {carro} termina {quando}. Pretende prolongar? Diga-nos até quando e tratamos de tudo. Obrigado!';
function clientMsg(s,r,c,left){
  const quando=left<0?'já terminou a '+fd(r.end):left===0?'hoje ('+fd(r.end)+')':left===1?'amanhã ('+fd(r.end)+')':'a '+fd(r.end);
  return (s.clientMsg||DEFAULT_MSG).replace(/\{cliente\}/g,r.client).replace(/\{carro\}/g,c.model||'carro').replace(/\{matricula\}/g,c.plate||'').replace(/\{data\}/g,fd(r.end)).replace(/\{quando\}/g,quando);
}
const waLink=(phone,text)=>{let d=String(phone||'').replace(/\D/g,'');if(d.length===9)d='351'+d;return d?`https://wa.me/${d}?text=${encodeURIComponent(text)}`:''};
const PDFDocument=require('pdfkit');

const CS=require('./public/carshape.js');
function drawFuel(d,x,y,w,val){const i=CS.fuelIdx?CS.fuelIdx(val):-1;if(i<0)return 0;const k=w/240,cx=x+120*k,cy=y+112*k,r=88*k,P=(n,rr)=>{const a=Math.PI*(1-n/8);return[cx+rr*Math.cos(a),cy-rr*Math.sin(a)]};
  const arc=(n,col)=>{const a=P(0,r),b=P(n,r);d.save().lineWidth(14*k).strokeColor(col).path(`M ${a[0]} ${a[1]} A ${r} ${r} 0 0 1 ${b[0]} ${b[1]}`).stroke().restore()};
  arc(8,'#e4e4df');if(i>0)arc(i,i<=2?'#d92d20':'#ffc400');
  for(let n=0;n<=8;n++){const a=P(n,r-12*k),b=P(n,r+(n%2?4:9)*k);d.save().lineWidth(n%2?.8:1.6).strokeColor('#111').moveTo(a[0],a[1]).lineTo(b[0],b[1]).stroke().restore()}
  d.font('Helvetica-Bold').fontSize(8).fillColor('#111');[[0,'E'],[4,'1/2'],[8,'F']].forEach(q=>{const t=P(q[0],r-26*k);d.text(q[1],t[0]-10,t[1]-4,{width:20,align:'center',lineBreak:false})});
  const nd=P(i,r-6*k);d.save().lineWidth(2.4).strokeColor('#111').moveTo(cx,cy).lineTo(nd[0],nd[1]).stroke().restore();d.circle(cx,cy,4*k+1).fill('#111');return 122*k+6}
function drawSheet(d,x,y,w,S,E,B){
  const k=w/CS.W;
  CS.shapes.forEach(sh=>{d.save();d.transform(k*sh.m[0],0,0,k*sh.m[3],x+k*sh.m[4],y+k*sh.m[5]);d.path(sh.d).lineWidth((sh.w||1.4)*.75/k).strokeColor('#3a3a38');if(sh.f)d.fillColor(sh.f).fillAndStroke();else d.stroke();d.restore()});
  d.font('Helvetica').fontSize(5.5).fillColor('#777777');
  CS.labels.forEach(l=>d.text(l.t,l.a==='m'?x+k*l.x-60:x+k*l.x,y+k*l.y-4,{width:l.a==='m'?120:300,align:l.a==='m'?'center':'left',lineBreak:false}));
  const marks=(I,tag,col)=>{if(!I)return;
    (I.strokes||[]).forEach(st=>{if(st.length<2)return;d.lineWidth(1.6).strokeColor(col).lineCap('round').lineJoin('round').moveTo(x+k*st[0][0],y+k*st[0][1]);st.slice(1).forEach(p=>d.lineTo(x+k*p[0],y+k*p[1]));d.stroke()});
    (I.pins||[]).forEach((p,i)=>{const cx=x+k*p.x,cy=y+k*p.y;d.circle(cx,cy,5.6).fillColor(col).fill();d.font('Helvetica-Bold').fontSize(5.6).fillColor('#ffffff').text(tag+(i+1),cx-8,cy-2.6,{width:16,align:'center',lineBreak:false})})};
  marks(B,'R','#6b7b8c');marks(S,'S','#222222');marks(E,'E','#b3261e');
  return CS.H*k;
}
const insTxt=(I,tag)=>((I&&I.pins)||[]).map((p,i)=>`${tag}${i+1}  ${p.n||'(sem nota)'}`);
function makePdf(kind,r,c,s,ph,fine){ph=ph||{S:[],E:[]};
  return new Promise(resolve=>{
    const d=new PDFDocument({size:'A4',margin:50,info:{Title:kind==='contrato'?'Contrato de aluguer':kind==='vistoria'?'Relatório de vistoria':kind==='condutor'?'Identificação do condutor':'Extrato do aluguer'}}),bufs=[];
    d.on('data',b=>bufs.push(b));d.on('end',()=>resolve(Buffer.concat(bufs)));
    const L=50,W=495,ink='#111111',mute='#666666';
    d.font('Helvetica-Bold').fontSize(18).fillColor(ink).text((s.name||'Aluguer de automóveis').toUpperCase(),L,50);
    d.font('Helvetica').fontSize(9).fillColor(mute).text([s.nif&&'NIF '+s.nif,s.address,s.phone,s.email].filter(Boolean).join('  ·  ')||' ',L,d.y+2);
    d.rect(L,d.y+10,60,4).fill('#ffc400');d.y+=28;
    d.font('Helvetica-Bold').fontSize(14).fillColor(ink).text(kind==='contrato'?'CONTRATO DE ALUGUER DE AUTOMÓVEL':kind==='vistoria'?'RELATÓRIO DE VISTORIA':kind==='condutor'?'IDENTIFICAÇÃO DO CONDUTOR':'EXTRATO DO ALUGUER',L,d.y);d.moveDown(.6);
    const h=t=>{d.moveDown(.7);d.font('Helvetica-Bold').fontSize(9).fillColor(mute).text(t.toUpperCase(),L,d.y,{characterSpacing:1});d.moveTo(L,d.y+2).lineTo(L+W,d.y+2).lineWidth(.7).strokeColor('#bbbbbb').stroke();d.y+=7};
    const row=(a,b,bold)=>{if(d.y>740)d.addPage();const y=d.y;d.font('Helvetica').fontSize(10).fillColor(mute).text(a,L,y,{width:150});const h1=d.heightOfString(a,{width:150});
      d.font(bold?'Helvetica-Bold':'Helvetica').fillColor(ink).text(String(b??''),L+155,y,{width:W-155});d.y=Math.max(y+h1,d.y)+3};
    const XS=[0,250,290,360,420];
    const cols=(vals,bold)=>{if(d.y>740)d.addPage();const y=d.y;let hh=15;
      vals.forEach((v,i)=>{d.font(bold?'Helvetica-Bold':'Helvetica').fontSize(9.5).fillColor(bold?mute:ink);const w=(XS[i+1]||W)-XS[i]-6;d.text(String(v),L+XS[i],y,{width:w,align:i>=1?'right':'left'});if(i===0)hh=Math.max(hh,d.heightOfString(String(v),{width:w})+5)});d.y=y+hh};

    const sig=(b64,x,y,w,hh)=>{try{if(b64&&String(b64).startsWith('data:image'))d.image(Buffer.from(String(b64).split(',')[1],'base64'),x,y,{fit:[w,hh]})}catch{}};
    const sigRow=I=>{if(d.y>712)d.addPage();const y=d.y+4;
      sig(I&&I.sigA,L,y,200,44);sig(I&&I.sigC,L+285,y,200,44);
      d.moveTo(L,y+48).lineTo(L+210,y+48).moveTo(L+285,y+48).lineTo(L+495,y+48).lineWidth(.7).strokeColor(ink).stroke();
      d.font('Helvetica').fontSize(8.5).fillColor(mute).text('O Avaliador'+(I&&I.by?' — '+I.by:''),L,y+52,{width:260,lineBreak:false}).text('O Locatário',L+285,y+52,{width:210,lineBreak:false});d.y=y+68};
    const insBlock=(title,I,tag,prior)=>{
      if(d.y>520)d.addPage();h(title);
      if(I){row('Data',fd(I.date||'')+(I.by?'   ·   Avaliador: '+I.by:''));row('Km / combustível / limpeza',[I.km?I.km+' km':'',I.fuel&&'combustível '+I.fuel,I.clean&&I.clean].filter(Boolean).join('   ·   ')||'—');
        {const gy=d.y+2,gh=drawFuel(d,L,gy,100,I.fuel);if(gh){d.font('Helvetica').fontSize(8.5).fillColor(mute).text('Combustível: '+I.fuel,L+112,gy+22,{lineBreak:false});d.y=gy+gh}}
        const have=CS.items.filter(x=>I.items&&I.items[x[0]]).map(x=>x[1]);row('Itens presentes',have.length?have.join(', '):'—')}
      else row('Estado','Vistoria não registada');
      const base=(I&&I.base)||(prior&&prior.base)||null,y0=d.y+4,hh=drawSheet(d,L,y0,190,prior,I,base);
      const list=[...insTxt(base,'R').map(t=>t+'  (já existia)'),...(prior?insTxt(prior,'S'):[]),...insTxt(I,tag)];
      d.font('Helvetica-Bold').fontSize(8.5).fillColor(mute).text('DANOS E NOTAS',L+215,y0);let yy=y0+14;
      d.font('Helvetica').fontSize(9).fillColor(ink);
      (list.length?list:['Sem danos assinalados.']).forEach(t=>{d.text(t,L+215,yy,{width:W-215});yy=d.y+3});
      if(I&&I.notes){d.font('Helvetica-Bold').fontSize(8.5).fillColor(mute).text('NOTAS GERAIS',L+215,yy+4);d.font('Helvetica').fontSize(9).fillColor(ink).text(I.notes,L+215,d.y+2,{width:W-215})}
      d.y=Math.max(y0+hh+6,d.y+6);
      if(I&&kind==='vistoria')sigRow(I);
    };
    const photos=(arr,label)=>{if(!arr.length)return;if(d.y>690)d.addPage();d.font('Helvetica-Bold').fontSize(8.5).fillColor(mute).text(label,L,d.y);let x=L,y=d.y+12;
      arr.slice(0,8).forEach(b=>{try{if(x+120>L+W){x=L;y+=92}if(y>740){d.addPage();y=50}d.image(b,x,y,{fit:[118,86]});x+=124}catch{}});d.y=y+92};
    h('Cliente');row('Nome',r.client,true);if(r.phone)row('Telemóvel',r.phone);if(r.email)row('Email',r.email);if(r.nif)row('NIF',r.nif);if(r.license)row('Carta de condução',r.license);
    h('Veículo');row('Marca / modelo',c.model);row('Matrícula',c.plate,true);if(c.color)row('Cor',c.color);if(r.kmOut)row('Km à saída',r.kmOut);if(r.kmIn)row('Km à entrada',r.kmIn);
    h('Período');row('Levantamento',fd(r.start));row('Entrega',fd(r.end),true);row('Duração',`${baseDays(r)+(r.ext||[]).reduce((a,e)=>a+Math.max(1,dayDiff(e.from,e.to)),0)} dias`);
    if(kind==='vistoria'){
      insBlock('Vistoria de saída',r.insp&&r.insp.out,'S',null);photos(ph.S,'FOTOGRAFIAS À SAÍDA');
      insBlock('Vistoria de entrada (danos a vermelho são os registados à entrada)',r.insp&&r.insp.in,'E',r.insp&&r.insp.out);photos(ph.E,'FOTOGRAFIAS À ENTRADA');
      d.font('Helvetica').fontSize(8).fillColor(mute).text('Documento gerado a '+fd(lisbon().date),L,785,{width:W,align:'right',lineBreak:false});d.end();return;
    }
    if(kind==='condutor'){
      const f=fine||{};
      h('Infração');row('Tipo',f.kind||'Multa');if(f.ref)row('Auto / processo',f.ref);if(f.entity)row('Entidade',f.entity);row('Data e hora',fd(f.date||'')+(f.time?'  ·  '+f.time:''),true);if(f.amount)row('Valor',eur(f.amount));
      h('Condutor identificado');row('Nome',r.client,true);if(r.nif)row('NIF',r.nif);if(r.license)row('Carta de condução',r.license);if(r.address)row('Morada',r.address);if(r.phone)row('Telemóvel',r.phone);if(r.email)row('Email',r.email);
      d.moveDown(1.2);d.font('Helvetica').fontSize(10).fillColor(ink).text(`Na qualidade de locador, declaramos que o veículo com a matrícula ${c.plate||''} se encontrava, à data e hora da infração acima indicada, alugado ao condutor identificado, ao abrigo de contrato de aluguer de veículo sem condutor com início a ${fd(r.start)} e termo previsto a ${fd(r.end)}. Solicita-se que as notificações relativas a esta infração sejam dirigidas ao locatário.`,L,d.y,{width:W,align:'justify'});
      d.y=Math.max(d.y+70,640);d.moveTo(L+285,d.y).lineTo(L+495,d.y).lineWidth(.7).strokeColor(ink).stroke();d.font('Helvetica').fontSize(9).fillColor(mute).text('O Locador',L+285,d.y+4,{width:210});
      d.font('Helvetica').fontSize(8).fillColor(mute).text('Documento gerado a '+fd(lisbon().date),L,780,{width:W,align:'right',lineBreak:false});d.end();return;
    }
    h('Valores');
    cols(['Descrição','Dias','Diária','Taxa','Valor'],true);
    cols([`Aluguer base (${fd(r.start)} a ${fd(r.baseEnd||r.end)})`,baseDays(r),eur(r.daily),'—',eur(baseDays(r)*r.daily)],false);
    (r.ext||[]).forEach(e=>{const n=Math.max(1,dayDiff(e.from,e.to));cols([`Prolongamento (${fd(e.from)} a ${fd(e.to)})`,n,eur(e.daily),e.fee?eur(e.fee):'—',eur(n*e.daily+(+e.fee||0))],false)});
    d.moveDown(.4);row('Total',eur(total(r)),true);row('Caução',eur(r.deposit));
    if(kind==='extrato'){
      h('Pagamentos');if((r.pays||[]).length){r.pays.forEach(p=>row(fd(p.date)+(p.method?'  ·  '+p.method:''),eur(p.amount)))}else row('—','Sem pagamentos registados');
      d.moveDown(.4);row('Total pago',eur(paid(r)));row('Em falta',eur(total(r)-paid(r)),true);
      if(r.closed)row('Caução',r.depositReturned?'Devolvida':'Por devolver');
    }else{
      insBlock('Estado do veículo à saída',r.insp&&r.insp.out,'S',null);
      h('Condições');
      ['O locatário recebe o veículo em bom estado e compromete-se a devolvê-lo nas mesmas condições, na data acordada.','A caução é devolvida na entrega do veículo, após verificação do seu estado.','Qualquer prolongamento deve ser acordado previamente com o locador e implica o pagamento do valor correspondente.','O locatário é responsável por multas, portagens e infrações ocorridas durante o aluguer.','O veículo só pode ser conduzido pelo locatário, titular de carta de condução válida.']
        .forEach((t,i)=>{d.font('Helvetica').fontSize(9.5).fillColor(ink).text(`${i+1}. ${t}`,L,d.y,{width:W});d.moveDown(.3)});
      if(d.y>660)d.addPage();d.y=Math.max(d.y+60,690);
      sig(r.insp&&r.insp.out&&r.insp.out.sigA,L,d.y-46,200,42);sig(r.insp&&r.insp.out&&r.insp.out.sigC,L+285,d.y-46,200,42);
      d.moveTo(L,d.y).lineTo(L+210,d.y).moveTo(L+285,d.y).lineTo(L+495,d.y).lineWidth(.7).strokeColor(ink).stroke();
      d.font('Helvetica').fontSize(9).fillColor(mute).text('O Locador',L,d.y+4,{width:210}).text('O Locatário',L+285,d.y+4-9.5,{width:210});
    }
    d.font('Helvetica').fontSize(8).fillColor(mute).text('Documento gerado a '+fd(lisbon().date),L,780,{width:W,align:'right',lineBreak:false});
    d.end();
  });
}

/* ---------- avisos (WhatsApp / email) ---------- */
async function sendEmail(to,subject,text){
  const key=process.env.RESEND_API_KEY;if(!key)return 'RESEND_API_KEY em falta';
  const r=await fetch(process.env.RESEND_URL||'https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
    body:JSON.stringify({from:process.env.MAIL_FROM||'Alugueres <onboarding@resend.dev>',to:[to],subject,text})});
  return r.ok?null:'email: '+r.status+' '+(await r.text()).slice(0,200);
}
async function sendWhats(phone,apikey,text){
  const r=await fetch(`${process.env.CALLMEBOT_URL||'https://api.callmebot.com/whatsapp.php'}?phone=${encodeURIComponent(phone.startsWith('+')?phone:'+'+phone.replace(/\D/g,''))}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apikey)}`);
  return r.ok?null:'whatsapp: '+r.status;
}
async function sendTelegram(token,chat,text){
  const r=await fetch(`${process.env.TELEGRAM_URL||'https://api.telegram.org'}/bot${token}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:chat,text,disable_web_page_preview:true})});
  if(r.ok)return null;let d='';try{d=(await r.json()).description||''}catch{}return 'telegram: '+r.status+(d?' ('+d+')':'');
}
async function sendGreen(id,token,phone,text,base){
  const n=String(phone).replace(/\D/g,'');
  const r=await fetch(`${process.env.GREENAPI_URL||(base||'https://api.green-api.com').replace(/\/$/,'')}/waInstance${id}/sendMessage/${token}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chatId:n+'@c.us',message:text})});
  if(r.ok)return null;let d='';try{d=JSON.stringify(await r.json()).slice(0,120)}catch{}return 'whatsapp (Green API): '+r.status+(d?' '+d:'');
}
async function notify(lines,s,force){
  s=s||await settings();const text=lines.join('\n\n'),res={sent:[],errors:[]};
  if(s.chEmail&&s.notifyEmail||force&&s.notifyEmail){const e=await sendEmail(s.notifyEmail,'Aviso de alugueres',text).catch(e=>String(e));e?res.errors.push(e):res.sent.push('email')}
  if(s.chWhats&&s.callmebotPhone&&s.callmebotKey||force&&s.callmebotPhone&&s.callmebotKey){const e=await sendWhats(s.callmebotPhone,s.callmebotKey,text).catch(e=>String(e));e?res.errors.push(e):res.sent.push('whatsapp')}
  if(s.chGreen&&s.gaId&&s.gaToken&&s.gaPhone||force&&s.gaId&&s.gaToken&&s.gaPhone){const e=await sendGreen(String(s.gaId).trim(),String(s.gaToken).trim(),s.gaPhone,text,s.gaUrl).catch(e=>String(e));e?res.errors.push(e):res.sent.push('whatsapp')}
  if(s.chTelegram&&s.tgToken&&s.tgChat||force&&s.tgToken&&s.tgChat){const e=await sendTelegram(s.tgToken.trim(),String(s.tgChat).trim(),text).catch(e=>String(e));e?res.errors.push(e):res.sent.push('telegram')}
  if(!res.sent.length&&!res.errors.length)res.errors.push('Nenhum canal configurado (Telegram, WhatsApp ou email) nas Definições.');
  return res;
}
async function firstTime(key){const r=await pool.query('insert into sent(key) values($1) on conflict do nothing',[key]);return r.rowCount===1}
let busyCheck=false;
async function check(){
  if(busyCheck)return;busyCheck=true;
  try{
    const s=await settings(),L=lisbon();
    const {rows}=await pool.query("select kind,data from items where kind in ('cars','rents')");
    const cars=Object.fromEntries(rows.filter(r=>r.kind==='cars').map(r=>[r.data.id,r.data]));
    /* aviso imediato: o carro saiu (vistoria de saída guardada) */
    if(s.notifyOut!==false){
      const outL=[],outU=[];
      for(const {kind,data:r} of rows){
        const I=r.insp&&r.insp.out;if(kind!=='rents'||!I||r.closed)continue;
        if(dayDiff(I.date||r.start,L.date)>1)continue;
        const key=`out:${r.id}`;if(!await firstTime(key))continue;outU.push(key);
        const c=cars[r.car]||{},n=((I.pins||[]).length+(I.strokes||[]).length);
        outL.push(`🚗 O carro saiu: ${c.plate||''} ${c.model||''}\nCliente: ${r.client}${r.phone?' · '+r.phone:''}\nSaída: ${fd(r.start)}  →  entrega prevista: ${fd(r.end)} (${dayDiff(r.start,r.end)||1} dia(s))\nAvaliador: ${I.by||'—'}${I.km?' · '+I.km+' km':''}${I.fuel?' · comb. '+I.fuel:''}\n${n?'Danos assinalados à saída: '+n:'Sem danos assinalados à saída'}`);
      }
      if(outL.length){const r=await notify(outL,s);if(!r.sent.length)for(const k of outU)await pool.query('delete from sent where key=$1',[k]);console.log('aviso saída',JSON.stringify(r))}
    }
    if(L.hour<(s.hour??9))return;
    const lines=[],undo=[];
    for(const {kind,data:r} of rows){
      if(kind!=='rents'||r.closed||r.start>L.date)continue;
      const left=dayDiff(L.date,r.end),c=cars[r.car]||{},type=left===1&&s.d1!==false?'d1':left===0&&s.d0!==false?'d0':left<0&&s.late!==false?'late':null;
      if(!type)continue;
      const key=`${type}:${r.id}:${r.end}`;if(!await firstTime(key))continue;undo.push(key);
      const owed=total(r)-paid(r),when=type==='d1'?'AMANHÃ':type==='d0'?'HOJE':`há ${-left} dia(s), em atraso`;
      const msg=clientMsg(s,r,c,left),link=waLink(r.phone,msg);
      lines.push(`🚗 Aluguer termina ${when}: ${c.plate||''} ${c.model||''}\nCliente: ${r.client}${r.phone?' · '+r.phone:''}\nEntrega: ${fd(r.end)}${owed>0.005?'\nEm falta: '+eur(owed):''}${link?'\n\n👉 Perguntar ao cliente se quer prolongar (toque para abrir o WhatsApp com a mensagem pronta):\n'+link:''}`);
      if(s.notifyClient&&r.email&&type!=='late')sendEmail(r.email,`O seu aluguer termina ${type==='d1'?'amanhã':'hoje'}`,`${msg}\n\n${s.name||''}${s.phone?'\n'+s.phone:''}`).catch(()=>{});
    }
    for(const {kind,data:c} of rows){
      if(kind!=='cars')continue;
      for(const [f,label] of [['insuranceUntil','Seguro'],['inspectionUntil','Inspeção (IPO)'],['serviceDate','Revisão']]){
        if(!c[f])continue;const left=dayDiff(L.date,c[f]);
        if(left>=0&&left<=7){const key=`m:${f}:${c.id}:${c[f]}:${left<=1?1:7}`;if(await firstTime(key)){undo.push(key);lines.push(`🔧 ${label} de ${c.plate} (${c.model||''}) a ${left===0?'terminar HOJE':left===1?'terminar AMANHÃ':'terminar em '+left+' dias'} (${fd(c[f])}).`)}}
      }
    }
    if(lines.length){const r=await notify(lines,s);if(!r.sent.length)for(const k of undo)await pool.query('delete from sent where key=$1',[k]);console.log('avisos',JSON.stringify(r))}
  }catch(e){console.error('check',e)}finally{busyCheck=false}
}

http.createServer(async(req,res)=>{
  try{
    const u=new URL(req.url,'http://x');
    if(u.pathname.startsWith('/api/'))return await api(req,res,u);
    if(u.pathname.startsWith('/photo/')){
      if(!okCookie(req.headers.cookie)){res.writeHead(401);return res.end()}
      const {rows}=await pool.query('select mime,data from photos where id=$1',[u.pathname.slice(7)]);
      if(!rows[0]){res.writeHead(404);return res.end()}
      res.writeHead(200,{'content-type':rows[0].mime,'cache-control':'private, max-age=31536000, immutable'});return res.end(rows[0].data);
    }
    if(u.pathname==='/robots.txt'){res.writeHead(200,{'content-type':'text/plain'});return res.end('User-agent: *\nDisallow: /\n')}
    let f=u.pathname==='/'||u.pathname==='/admin'||u.pathname==='/admin/'?'/admin.html':u.pathname;
    const full=path.join(__dirname,'public',path.normalize(f).replace(/^(\.\.[/\\])+/,''));
    if(!full.startsWith(path.join(__dirname,'public'))||!fs.existsSync(full)||fs.statSync(full).isDirectory()){res.writeHead(404);return res.end('404')}
    res.writeHead(200,{'content-type':MIME[path.extname(full)]||'application/octet-stream','cache-control':'no-cache'});
    fs.createReadStream(full).pipe(res);
  }catch(e){console.error(e);if(!res.headersSent)send(res,e.message==='big'?413:500,{error:'server'})}
}).listen(process.env.PORT||8080,async()=>{
  await pool.query('create table if not exists items(kind text not null,id text not null,data jsonb not null,updated_at timestamptz not null default now(),primary key(kind,id))');
  await pool.query('create table if not exists photos(id text primary key,mime text not null,data bytea not null,created_at timestamptz not null default now())');
  await pool.query('create table if not exists sent(key text primary key,at timestamptz not null default now())');
  console.log('up; password set:',!!PASS);
  setInterval(check,5*60*1000);setTimeout(check,15000);
});
