const CACHE_NAME="macroservice-v5.16";
const ASSETS=[
  "./",
  "./index.html",
  "./styles.css?v=5.16",
  "./integrations.js?v=5.16",
  "./catalog.js?v=5.16",
  "./procedures.js?v=5.16",
  "./relatorio-os.js?v=5.16",
  "./orcamento-assistente.js?v=5.16",
  "./tabela-precos.js?v=5.16",
  "./vendor/qrcode.js?v=5.16",
  "./planilha-precos.js?v=5.16",
  "./nota-servico.js?v=5.16",
  "./app.js?v=5.16",
  "./cadastro-pecas.js?v=5.16",
  "./documentos-macro.js?v=5.16",
  "./macro-516.css?v=5.16",
  "./cabecalho-macroservice.webp",
  "./logo.png",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./manifest.webmanifest"
];

self.addEventListener("install",event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate",event=>{
  event.waitUntil(
    caches.keys().then(keys=>Promise.all(
      keys.filter(k=>k.startsWith("macroservice-v") && k!==CACHE_NAME).map(k=>caches.delete(k))
    ))
  );
  self.clients.claim();
});

const recursosDoApp=new Set(ASSETS.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET" || new URL(req.url).origin!==self.location.origin)return;
  const pagina=req.mode==="navigate";
  if(!pagina && !recursosDoApp.has(req.url))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE_NAME);
    try{
      const res=await fetch(req,pagina?{cache:"no-cache"}:undefined);
      if(res.ok && recursosDoApp.has(req.url))await cache.put(req,res.clone()).catch(()=>{});
      return res;
    }catch(err){
      const salvo=await cache.match(req) || (pagina && await cache.match("./index.html"));
      if(salvo)return salvo;
      throw err;
    }
  })());
});
