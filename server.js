const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Pool}=require('pg');
const PASS=process.env.APP_PASSWORD||'';
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const KINDS=['cars','rents','leads','expenses','settings'];
const hits=new Map();
const MIME={'.html':'text/html; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.js':'text/javascript'};
const TZ='Europe/Lisbon';
const clip=(v,n)=>String(v==null?'':v).slice(0,n);
const lisbon=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return{date:`${p.year}-${p.month}-${p.day}`,hour:+p.hour}};
const dayDiff=(a,b)=>Math.round((new Date(b+'T00:00:00Z')-new Date(a+'T00:00:00Z'))/864e5);
const fd=s=>s.split('-').reverse().join('/');
const eur=n=>(+n||0).toLocaleString('pt-PT',{style:'currency',currency:'EUR'});
const ok=p=>{const a=Buffer.from(p||''),b=Buffer.from(PASS);return PASS&&a.length===b.length&&crypto.timingSafeEqual(a,b)};
const send=(res,code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj))};
const body=req=>new Promise((r,j)=>{let d='';req.on('data',c=>{d+=c;if(d.length>1e6)req.destroy()});req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch(e){j(e)}})});
const raw=(req,max)=>new Promise((r,j)=>{const a=[];let n=0;req.on('data',c=>{n+=c.length;if(n>max){j(new Error('big'));req.destroy()}else a.push(c)});req.on('end',()=>r(Buffer.concat(a)));req.on('error',j)});
const baseUrl=()=>process.env.PUBLIC_URL||(process.env.RAILWAY_PUBLIC_DOMAIN?'https://'+process.env.RAILWAY_PUBLIC_DOMAIN:'');

/* valores de um aluguer (igual ao painel) */
const baseDays=r=>Math.max(1,dayDiff(r.start,r.baseEnd||r.end));
const total=r=>baseDays(r)*r.daily+(r.ext||[]).reduce((a,e)=>a+Math.max(1,dayDiff(e.from,e.to))*e.daily+(+e.fee||0),0);
const paid=r=>(r.pays||[]).reduce((a,p)=>a+(+p.amount||0),0);

async function settings(){const {rows}=await pool.query("select data from items where kind='settings' and id='main'");return rows[0]?.data||{}}

/* ---------- API pública ---------- */
async function pub(req,res,parts){
  const what=parts[2];
  if(req.method==='GET'&&what==='config'){const s=await settings();
    return send(res,200,{name:s.name||process.env.BUSINESS_NAME||'',phone:s.phone||process.env.PHONE||'',whatsapp:(s.whatsapp||process.env.WHATSAPP||'').replace(/\D/g,''),email:s.email||'',city:s.city||process.env.CITY||'',address:s.address||''})}
  if(req.method==='GET'&&what==='fleet'){
    const {rows}=await pool.query("select kind,data from items where kind in ('cars','rents')");
    const t=lisbon().date;
    const rents=rows.filter(r=>r.kind==='rents').map(r=>r.data).filter(r=>!r.closed&&r.end>=t);
    const cars=rows.filter(r=>r.kind==='cars').map(r=>r.data).filter(c=>c.publish).map(c=>{
      const mine=rents.filter(r=>r.car===c.id),cur=mine.filter(r=>r.start<=t).sort((a,b)=>b.end.localeCompare(a.end))[0];
      return {id:c.id,model:clip(c.model,80),category:clip(c.category,40),year:+c.year||null,seats:+c.seats||null,trans:clip(c.trans,20),fuel:clip(c.fuel,20),
        daily:+c.daily||0,daily7:+c.daily7||0,daily30:+c.daily30||0,photos:(c.photos||[]).slice(0,12),available:!cur,availableFrom:cur?cur.end:null,
        busy:mine.map(r=>({start:r.start,end:r.end}))};
    });
    return send(res,200,{cars});
  }
  if(req.method==='GET'&&what==='rental'){
    const {rows}=await pool.query("select data from items where kind='rents' and data->>'token'=$1",[clip(parts[3],60)]);
    const r=rows[0]?.data;if(!r)return send(res,404,{error:'Aluguer não encontrado.'});
    const c=(await pool.query("select data from items where kind='cars' and id=$1",[r.car])).rows[0]?.data||{};
    const s=await settings();
    const pend=(await pool.query("select 1 from items where kind='leads' and data->>'rent'=$1 limit 1",[r.id])).rowCount>0;
    return send(res,200,{rent:{id:r.id,client:r.client,start:r.start,end:r.end,daily:r.daily,closed:!!r.closed},car:{model:c.model,plate:c.plate,photo:(c.photos||[])[0]||null},
      contact:{name:s.name||'',phone:s.phone||'',whatsapp:(s.whatsapp||'').replace(/\D/g,'')},pending:pend});
  }
  const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();
  const limited=()=>{const now=Date.now(),h=(hits.get(ip)||[]).filter(x=>now-x<36e5);if(h.length>=8)return true;h.push(now);hits.set(ip,h);return false};
  if(req.method==='POST'&&what==='inquiry'){
    if(limited())return send(res,429,{error:'Demasiados pedidos. Tente mais tarde ou contacte-nos por telefone.'});
    const b=await body(req),now=Date.now();
    const l={id:'l'+now.toString(36)+Math.random().toString(36).slice(2,6),type:'reserva',name:clip(b.name,100).trim(),phone:clip(b.phone,40).trim(),email:clip(b.email,120).trim(),car:clip(b.car,40),start:clip(b.start,10),end:clip(b.end,10),message:clip(b.message,600),created:new Date().toISOString()};
    if(!l.name||l.phone.replace(/\D/g,'').length<6)return send(res,400,{error:'Indique o nome e um telemóvel válido.'});
    if(b.website)return send(res,200,{ok:true});
    await pool.query('insert into items(kind,id,data) values($1,$2,$3)',['leads',l.id,l]);
    return send(res,200,{ok:true});
  }
  if(req.method==='POST'&&what==='extend'){
    if(limited())return send(res,429,{error:'Demasiados pedidos. Tente mais tarde.'});
    const b=await body(req);
    const {rows}=await pool.query("select data from items where kind='rents' and data->>'token'=$1",[clip(b.token,60)]);
    const r=rows[0]?.data;if(!r||r.closed)return send(res,404,{error:'Aluguer não encontrado.'});
    if(!/^\d{4}-\d\d-\d\d$/.test(b.newEnd||'')||b.newEnd<=r.end)return send(res,400,{error:'Escolha uma data depois da entrega atual.'});
    if(dayDiff(r.end,b.newEnd)>60)return send(res,400,{error:'Para mais de 60 dias, contacte-nos.'});
    const now=Date.now(),l={id:'l'+now.toString(36)+Math.random().toString(36).slice(2,6),type:'ext',rent:r.id,name:r.client,phone:r.phone||'',car:r.car,start:r.end,end:b.newEnd,message:clip(b.message,400),created:new Date().toISOString()};
    await pool.query('insert into items(kind,id,data) values($1,$2,$3)',['leads',l.id,l]);
    return send(res,200,{ok:true});
  }
  send(res,404,{error:'not found'});
}

/* ---------- API privada ---------- */
async function api(req,res,u){
  const parts=u.pathname.split('/').filter(Boolean);
  if(parts[1]==='public')return pub(req,res,parts);
  if(!ok(req.headers['x-pass']))return send(res,401,{error:'unauthorized'});
  if(req.method==='GET'&&parts[1]==='state'){
    const {rows}=await pool.query('select kind,id,data from items');
    const out={cars:[],rents:[],leads:[],expenses:[],settings:{}};
    rows.forEach(r=>{if(r.kind==='settings')out.settings=r.data;else out[r.kind].push(r.data)});
    return send(res,200,out);
  }
  if(req.method==='GET'&&parts[1]==='ping')return send(res,200,{ok:true});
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
    return send(res,200,{ok:true});
  }
  if(req.method==='DELETE'){await pool.query('delete from items where kind=$1 and id=$2',[kind,id]);return send(res,200,{ok:true})}
  send(res,405,{error:'method'});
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
async function notify(lines,s,force){
  s=s||await settings();const text=lines.join('\n\n'),res={sent:[],errors:[]};
  if(s.chEmail&&s.notifyEmail||force&&s.notifyEmail){const e=await sendEmail(s.notifyEmail,'Aviso de alugueres',text).catch(e=>String(e));e?res.errors.push(e):res.sent.push('email')}
  if(s.chWhats&&s.callmebotPhone&&s.callmebotKey||force&&s.callmebotPhone&&s.callmebotKey){const e=await sendWhats(s.callmebotPhone,s.callmebotKey,text).catch(e=>String(e));e?res.errors.push(e):res.sent.push('whatsapp')}
  if(!res.sent.length&&!res.errors.length)res.errors.push('Nenhum canal configurado (email ou WhatsApp) nas Definições.');
  return res;
}
async function firstTime(key){const r=await pool.query('insert into sent(key) values($1) on conflict do nothing',[key]);return r.rowCount===1}
let busyCheck=false;
async function check(){
  if(busyCheck)return;busyCheck=true;
  try{
    const s=await settings(),L=lisbon();
    if(L.hour<(s.hour??9))return;
    const {rows}=await pool.query("select kind,data from items where kind in ('cars','rents')");
    const cars=Object.fromEntries(rows.filter(r=>r.kind==='cars').map(r=>[r.data.id,r.data]));
    const lines=[],undo=[],base=baseUrl();
    for(const {kind,data:r} of rows){
      if(kind!=='rents'||r.closed||r.start>L.date)continue;
      const left=dayDiff(L.date,r.end),c=cars[r.car]||{},type=left===1&&s.d1!==false?'d1':left===0&&s.d0!==false?'d0':left<0&&s.late!==false?'late':null;
      if(!type)continue;
      const key=`${type}:${r.id}:${r.end}`;if(!await firstTime(key))continue;undo.push(key);
      const owed=total(r)-paid(r),when=type==='d1'?'AMANHÃ':type==='d0'?'HOJE':`há ${-left} dia(s), em atraso`;
      lines.push(`🚗 Aluguer termina ${when}: ${c.plate||''} ${c.model||''}\nCliente: ${r.client}${r.phone?' · '+r.phone:''}\nEntrega: ${fd(r.end)}${owed>0.005?'\nEm falta: '+eur(owed):''}`);
      if(s.notifyClient&&r.email&&type!=='late'){
        const link=base&&r.token?`\n\nPara prolongar o aluguer, use este link: ${base}/r/${r.token}`:'';
        sendEmail(r.email,`O seu aluguer termina ${type==='d1'?'amanhã':'hoje'}`,`Olá ${r.client},\n\no aluguer do ${c.model||'automóvel'} termina ${type==='d1'?'amanhã':'hoje'} (${fd(r.end)}).${link}\n\n${s.name||''}${s.phone?'\n'+s.phone:''}`).catch(()=>{});
      }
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
      const {rows}=await pool.query('select mime,data from photos where id=$1',[u.pathname.slice(7)]);
      if(!rows[0]){res.writeHead(404);return res.end()}
      res.writeHead(200,{'content-type':rows[0].mime,'cache-control':'public, max-age=31536000, immutable'});return res.end(rows[0].data);
    }
    let f=u.pathname==='/'?'/index.html':u.pathname==='/admin'||u.pathname==='/admin/'?'/admin.html':u.pathname.startsWith('/r/')?'/rental.html':u.pathname;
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
