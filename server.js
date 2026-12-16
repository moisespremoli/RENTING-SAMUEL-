const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Pool}=require('pg');
const PASS=process.env.APP_PASSWORD||'';
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const KINDS=['cars','rents'];
const MIME={'.html':'text/html; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.js':'text/javascript'};
const ok=p=>{const a=Buffer.from(p||''),b=Buffer.from(PASS);return PASS&&a.length===b.length&&crypto.timingSafeEqual(a,b)};
const send=(res,code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj))};
const body=req=>new Promise((r,j)=>{let d='';req.on('data',c=>{d+=c;if(d.length>1e6)req.destroy()});req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch(e){j(e)}})});

async function api(req,res,u){
  if(!ok(req.headers['x-pass']))return send(res,401,{error:'unauthorized'});
  const parts=u.pathname.split('/').filter(Boolean); // api, kind, id
  if(req.method==='GET'&&parts[1]==='state'){
    const {rows}=await pool.query('select kind,id,data from items');
    const out={cars:[],rents:[]};rows.forEach(r=>out[r.kind].push(r.data));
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
    let f=u.pathname==='/'?'/index.html':u.pathname;
    const full=path.join(__dirname,'public',path.normalize(f).replace(/^(\.\.[/\\])+/,''));
    if(!full.startsWith(path.join(__dirname,'public'))||!fs.existsSync(full)||fs.statSync(full).isDirectory()){res.writeHead(404);return res.end('404')}
    res.writeHead(200,{'content-type':MIME[path.extname(full)]||'application/octet-stream','cache-control':f==='/sw.js'?'no-cache':'public, max-age=300'});
    fs.createReadStream(full).pipe(res);
  }catch(e){console.error(e);send(res,500,{error:'server'})}
}).listen(process.env.PORT||8080,async()=>{
  await pool.query('create table if not exists items(kind text not null,id text not null,data jsonb not null,updated_at timestamptz not null default now(),primary key(kind,id))');
  console.log('up; password set:',!!PASS);
});
