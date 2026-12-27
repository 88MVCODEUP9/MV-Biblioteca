import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from 'vite'

// https://vitejs.dev/config/
// Service worker: guarda a estrutura do site (nunca os .epub) e as capas já vistas.
const offlineShell = (): Plugin => ({
  name: 'offline-shell', apply: 'build',
  generateBundle(_, bundle) {
    const base = '/MV-Biblioteca/', files = [base, ...Object.keys(bundle).map(f => base + f)]
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const C='mv-shell-${Date.now()}',F=${JSON.stringify(files)};
addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('mv-shell-')&&n!==C).map(n=>caches.delete(n))))));
addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||/\\.(epub|pdf)($|\\?)/i.test(r.url))return;
if(r.mode==='navigate')e.respondWith(fetch(r).catch(()=>caches.match('${base}')));
else if(r.destination==='image')e.respondWith(caches.match(r).then(h=>h||fetch(r).then(n=>{const x=n.clone();caches.open('mv-img').then(c=>c.put(r,x));return n})));
else e.respondWith(caches.match(r).then(h=>h||fetch(r)))});` })
  },
})

export default defineConfig({
  plugins: [react(), offlineShell()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // O repositório no GitHub se chama MV-Biblioteca (hífen) — o base precisa
  // bater com o nome do repo, senão todos os assets dão 404 e a página fica branca.
  base: '/MV-Biblioteca/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    // Sem manualChunks: a chunking manual jogava clsx/jszip para os chunks dos
    // leitores, e o Rollup aí puxava pdf (425kB) + epub (359kB) no carregamento
    // inicial via <link rel="modulepreload">. Com a chunking padrão do Vite,
    // pdf/epub só são baixados quando o livro é aberto.
  },
  server: {
    port: 5173,
    host: true,
  },
  preview: {
    port: 4173,
    host: true,
  }
});
