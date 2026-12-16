const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Pool}=require('pg');
const PASS=process.env.APP_PASSWORD||'';
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const KINDS=['cars','rents','leads'];
const hits=new Map();
const todayStr=()=>new Date().toISOString().slice(0,10);
const clip=(v,n)=>String(v==null?'':v).slice(0,n);
const MIME={'.html':'text/html; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.js':'text/javascript'};
const ok=p=>{const a=Buffer.from(p||''),b=Buffer.from(PASS);return PASS&&a.length===b.length&&crypto.timingSafeEqual(a,b)};
const send=(res,code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj))};
const body=req=>new Promise((r,j)=>{let d='';req.on('data',c=>{d+=c;if(d.length>1e6)req.destroy()});req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch(e){j(e)}})});

async function pub(req,res,parts){
  const what=parts[2];
  if(req.method==='GET'&&what==='config')return send(res,200,{name:process.env.BUSINESS_NAME||'',phone:process.env.PHONE||'',whatsapp:(process.env.WHATSAPP||'').replace(/\D/g,''),city:process.env.CITY||''});
  if(req.method==='GET'&&what==='fleet'){
    const {rows}=await pool.query('select kind,data from items where kind in ($1,$2)',['cars','rents']);
    const t=todayStr();
    const rents=rows.filter(r=>r.kind==='rents').map(r=>r.data).filter(r=>!r.closed);
    const cars=rows.filter(r=>r.kind==='cars').map(r=>r.data).filter(c=>c.publish).map(c=>{
      const cur=rents.filter(r=>r.car===c.id&&r.start<=t&&r.end>=t).sort((a,b)=>b.end.localeCompare(a.end))[0];
      return {id:c.id,model:clip(c.model,80),category:clip(c.category,40),daily:+c.daily||0,img:clip(c.img,500),available:!cur,availableFrom:cur?cur.end:null};
    });
    return send(res,200,{cars});
  }
  if(req.method==='POST'&&what==='inquiry'){
    const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();
    const now=Date.now(),h=(hits.get(ip)||[]).filter(x=>now-x<36e5);
    if(h.length>=5)return send(res,429,{error:'Demasiados pedidos. Tente mais tarde ou contacte-nos por telefone.'});
    const b=await body(req);
    const l={id:'l'+now.toString(36)+Math.random().toString(36).slice(2,6),name:clip(b.name,100).trim(),phone:clip(b.phone,40).trim(),car:clip(b.car,40),start:clip(b.start,10),end:clip(b.end,10),message:clip(b.message,600),created:new Date().toISOString()};
    if(!l.name||l.phone.replace(/\D/g,'').length<6)return send(res,400,{error:'Indique o nome e um telemóvel válido.'});
    if(b.website)return send(res,200,{ok:true}); // honeypot
    h.push(now);hits.set(ip,h);
    await pool.query('insert into items(kind,id,data) values($1,$2,$3)',['leads',l.id,l]);
    return send(res,200,{ok:true});
  }
  send(res,404,{error:'not found'});
}
async function api(req,res,u){
  const parts=u.pathname.split('/').filter(Boolean);
  if(parts[1]==='public')return pub(req,res,parts);
  if(!ok(req.headers['x-pass']))return send(res,401,{error:'unauthorized'});
  if(req.method==='GET'&&parts[1]==='state'){
    const {rows}=await pool.query('select kind,id,data from items');
    const out={cars:[],rents:[],leads:[]};rows.forEach(r=>out[r.kind].push(r.data));
    return send(res,200,out);
  }
  if(req.method==='GET'&&parts[1]==='ping')return send(res,200,{ok:true});
  const kind=parts[1],id=parts[2];
  if(!KINDS.includes(kind)||!id)return send(res,404,{error:'not found'});
  if(req.method==='PUT'){
    const data=await body(req);data.id=id;
    await pool.query('insert into items(kind,id,data,updated_at) values($1,$2,$3,now()) on conflict(kind,id) do update set data=$3,updated_at=now()',[kind,id,data]);
    return send(res,200,{ok:true});
  }
  if(req.method==='DELETE'){
    await pool.query('delete from items where kind=$1 and id=$2',[kind,id]);
    return send(res,200,{ok:true});
  }
  send(res,405,{error:'method'});
}

http.createServer(async(req,res)=>{
  try{
    const u=new URL(req.url,'http://x');
    if(u.pathname.startsWith('/api/'))return await api(req,res,u);
    let f=u.pathname==='/'?'/index.html':u.pathname==='/admin'||u.pathname==='/admin/'?'/admin.html':u.pathname;
    const full=path.join(__dirname,'public',path.normalize(f).replace(/^(\.\.[/\\])+/,''));
    if(!full.startsWith(path.join(__dirname,'public'))||!fs.existsSync(full)||fs.statSync(full).isDirectory()){res.writeHead(404);return res.end('404')}
    res.writeHead(200,{'content-type':MIME[path.extname(full)]||'application/octet-stream','cache-control':'no-cache'});
    fs.createReadStream(full).pipe(res);
  }catch(e){console.error(e);send(res,500,{error:'server'})}
}).listen(process.env.PORT||8080,async()=>{
  await pool.query('create table if not exists items(kind text not null,id text not null,data jsonb not null,updated_at timestamptz not null default now(),primary key(kind,id))');
  console.log('up; password set:',!!PASS);
});
