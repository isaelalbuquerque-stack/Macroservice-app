const CACHE_NAME="macroservice-v5.15";
const ASSETS=[
  "./",
  "./index.html",
  "./styles.css?v=5.15",
  "./integrations.js?v=5.15",
  "./catalog.js?v=5.15",
  "./procedures.js?v=5.15",
  "./relatorio-os.js?v=5.15",
  "./orcamento-assistente.js?v=5.15",
  "./tabela-precos.js?v=5.15",
  "./vendor/qrcode.js?v=5.15",
  "./planilha-precos.js?v=5.15",
  "./nota-servico.js?v=5.15",
  "./app.js?v=5.15",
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

self.addEventListener("fetch",event=>{
  if(event.request.method!=="GET" || new URL(event.request.url).pathname.startsWith("/rest/v1/"))return;
  event.respondWith(
    fetch(event.request, event.request.mode === "navigate" ? {cache: "no-cache"} : undefined)
      .then(response=>{
        const copy=response.clone();
        caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy));
        return response;
      })
      .catch(()=>caches.match(event.request).then(cached=>cached||caches.match("./")))
  );
});
