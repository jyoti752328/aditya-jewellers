const CACHE_NAME="aditya-jewellers-shell-v5";
const APP_SCOPE="/aditya-jewellers/";
self.addEventListener("install",event=>{event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll([APP_SCOPE+"manifest.json",APP_SCOPE+"daybook.html",APP_SCOPE+"icons/aditya-jewellers-logo.jpg",APP_SCOPE+"icons/aditya-jewellers-app.svg",APP_SCOPE+"icons/aditya-icon-192.png",APP_SCOPE+"icons/aditya-launcher-192.jpg"])).then(()=>self.skipWaiting()));});
self.addEventListener("activate",event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE_NAME).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener("fetch",event=>{
 const request=event.request;
 if(request.method!=="GET")return;
 const url=new URL(request.url);
 if(url.origin!==self.location.origin)return;
 if(request.mode==="navigate"&&url.pathname.endsWith("/daybook.html")){event.respondWith(fetch(request).then(response=>{const copy=response.clone();caches.open(CACHE_NAME).then(cache=>cache.put(request,copy));return response;}).catch(()=>caches.match(request)));return;}\n if(request.mode==="navigate"){event.respondWith(fetch(request).catch(()=>new Response("<!doctype html><meta name='viewport' content='width=device-width'><title>Offline</title><main style='font-family:Arial;padding:2rem;color:#35101b'><h2>Aditya Jewellers</h2><p>Internet connection is required to securely access your account. Please reconnect and try again.</p></main>",{headers:{"Content-Type":"text/html; charset=utf-8"}})));return;}
 if(url.pathname.endsWith("/manifest.json")||url.pathname.endsWith("/aditya-icon.svg")||url.pathname.endsWith("/aditya-jewellers-logo.jpg")||url.pathname.endsWith("/aditya-jewellers-app.svg")||url.pathname.endsWith("/aditya-icon-192.png")||url.pathname.endsWith("/aditya-launcher-192.jpg"))event.respondWith(caches.match(request).then(hit=>hit||fetch(request)));
});
