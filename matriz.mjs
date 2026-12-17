// Matriz de niveles de acceso — servidor local + envío al BIM Hub (Life City)
// (Alternativa a la ventana de Revit: misma página, mismas operaciones.)
//
//   node matriz.mjs abrir  <matriz.json> [--revit <revit-export.json>] [--puerto 5178] [--no-navegador]
//   node matriz.mjs enviar <matriz.json> [--slug <proyecto>] [--aplicar] [--solo-pdf]
//       Sin --aplicar solo muestra la vista previa.
//
// Token del hub: variable HUB_TOKEN, --token-file, o el token.txt de la skill subir-bim-hub. Nunca se imprime.
import http from "node:http";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn, execFile } from "node:child_process";
import { tmpdir, homedir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const APP = join(here, "docs");
const C = createRequire(import.meta.url)(join(APP, "core.js"));

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const bool = (n) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };
const tokenFile = flag("--token-file");

// ── Archivo ─────────────────────────────────────────────
async function leerMatriz(ruta) {
  if (!existsSync(ruta)) return C.nueva();
  const j = JSON.parse((await readFile(ruta, "utf8")).replace(/^\uFEFF/, ""));
  if (j.formato === "lc-matriz-revit") return C.unirRevit(null, j);
  if (j.formato !== "lc-matriz-accesos") throw new Error(ruta + " no es una matriz de accesos");
  return j;
}
async function guardarMatriz(ruta, m) {
  const copia = { ...m }; delete copia._archivo;
  await mkdir(dirname(ruta), { recursive: true });
  await writeFile(ruta, JSON.stringify(copia, null, 2), "utf8");
  return { ...copia, _archivo: ruta };
}

// ── Hub ─────────────────────────────────────────────────
function token() {
  const tf = tokenFile || join(homedir(), ".claude", "skills", "subir-bim-hub", "token.txt");
  const t = (process.env.HUB_TOKEN || (existsSync(tf) ? readFileSync(tf, "utf8") : "")).trim();
  if (!t) { const e = new Error("falta el token del hub (HUB_TOKEN o --token-file)"); e.sinToken = true; throw e; }
  return t;
}
const BASE = (m) => (process.env.HUB_URL || m?.hub?.url || "https://bim-hub-visor.lifecity.workers.dev").replace(/\/$/, "");
// Solo las rutas que usa la matriz
const RUTA_OK = /^\/api\/(me|admin\/projects\/[\w-]+\/(members|members\/funcion|planos|upload))(\?.*)?$/;
async function llamar(m, method, path, body, raw) {
  if (!RUTA_OK.test(path)) throw new Error("ruta no permitida: " + path);
  const headers = { Authorization: "Bearer " + token(), "User-Agent": "LcMatrizAccesos/1.0" };
  if (raw) headers["Content-Type"] = raw.type; else if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(BASE(m) + path, { method, headers, body: raw ? raw.buf : body !== undefined ? JSON.stringify(body) : undefined });
  const txt = await r.text();
  if (!r.ok) { const e = new Error(`${method} ${path} → ${r.status} ${txt.slice(0, 200)}`); e.sinToken = r.status === 401; throw e; }
  try { return JSON.parse(txt); } catch { return txt; }
}
const subir = (m, slug, key, buf, type) => llamar(m, "PUT", `/api/admin/projects/${slug}/upload?key=${encodeURIComponent(key)}`, undefined, { buf, type });

// PDF de la matriz con Edge/Chrome sin ventana (la app en modo impresión)
async function pdfDeMatriz(urlApp) {
  const navs = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"];
  const exe = navs.find((n) => existsSync(n));
  if (!exe) throw new Error("no encontré Edge ni Chrome para generar el PDF");
  const out = join(tmpdir(), `matriz-${Date.now()}.pdf`), perfil = join(tmpdir(), `matriz-perfil-${Date.now()}`);
  await new Promise((ok, mal) => execFile(exe, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${perfil}`,
    "--virtual-time-budget=4000", `--print-to-pdf=${out}`, urlApp], { timeout: 90000 }, (e) => (e && !existsSync(out) ? mal(e) : ok())));
  const buf = await readFile(out);
  await rm(out, { force: true }); await rm(perfil, { recursive: true, force: true }).catch(() => {});
  return buf;
}
const hubDe = (ruta, urlApp) => ({
  call: async (method, path, body) => llamar(await leerMatriz(ruta), method, path, body),
  subirPdf: async (slug, key) => { const buf = await pdfDeMatriz(urlApp); await subir(await leerMatriz(ruta), slug, key, buf, "application/pdf"); return Math.round(buf.length / 1024); },
  subirJson: async (slug, key, obj) => subir(await leerMatriz(ruta), slug, key, Buffer.from(JSON.stringify(obj, null, 2)), "application/json"),
});

// ── Servidor local ──────────────────────────────────────
function servir(ruta, puerto) {
  const tipos = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };
  const json = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };
  let urlApp = "";
  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, "http://x");
      let body = null;
      if (req.method !== "GET") { let s = ""; for await (const ch of req) s += ch; body = s ? JSON.parse(s) : {}; }
      if (u.pathname === "/api/matriz" && req.method === "GET") return json(res, 200, { ...(await leerMatriz(ruta)), _archivo: ruta });
      if (u.pathname === "/api/matriz" && req.method === "PUT") {
        if (body.formato !== "lc-matriz-accesos") return json(res, 400, { error: "formato inválido" });
        return json(res, 200, await guardarMatriz(ruta, body));
      }
      const H = hubDe(ruta, urlApp + "?print=1");
      if (u.pathname === "/api/hub" && req.method === "POST") return json(res, 200, await H.call(body.method, body.path, body.body));
      if (u.pathname === "/api/pdf" && req.method === "POST") return json(res, 200, { kb: await H.subirPdf(body.slug, body.key) });
      if (u.pathname === "/api/json" && req.method === "POST") return json(res, 200, await H.subirJson(body.slug, body.key, body.obj));
      if (u.pathname.startsWith("/api/")) return json(res, 404, { error: "no existe" });
      const p = join(APP, u.pathname === "/" ? "index.html" : basename(u.pathname));
      if (!existsSync(p)) { res.writeHead(404); return res.end("no existe"); }
      res.writeHead(200, { "Content-Type": tipos[extname(p)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(await readFile(p));
    } catch (e) { json(res, 500, { error: e.message, sinToken: !!e.sinToken }); }
  });
  return new Promise((ok, mal) => {
    srv.on("error", mal);
    srv.listen(puerto, "127.0.0.1", () => { urlApp = `http://127.0.0.1:${srv.address().port}/`; ok({ srv, url: urlApp }); });
  });
}
function abrirNavegador(url) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

// ── CLI ─────────────────────────────────────────────────
const [cmd, archivo] = argv;
if (cmd === "abrir" && archivo) {
  const revit = flag("--revit"), puerto = Number(flag("--puerto") || 5178), sinNav = bool("--no-navegador");
  const ruta = resolve(archivo);
  let m = await leerMatriz(ruta);
  if (revit) {
    const r = JSON.parse((await readFile(resolve(revit), "utf8")).replace(/^\uFEFF/, ""));
    m = C.unirRevit(existsSync(ruta) ? m : null, r);
    console.log(`✔ Revit: ${r.contenedores.length} contenedores de "${r.proyecto?.archivo || r.proyecto?.nombre}"`);
  }
  await guardarMatriz(ruta, m);
  let s;
  try { s = await servir(ruta, puerto); } catch (e) { if (e.code !== "EADDRINUSE") throw e; s = await servir(ruta, 0); }
  console.log(`✔ Matriz: ${ruta}\n✔ App:    ${s.url}   (Ctrl+C para cerrar)`);
  if (!sinNav) abrirNavegador(s.url);
} else if (cmd === "enviar" && archivo) {
  const slug = flag("--slug"), aplicar = bool("--aplicar"), soloPdf = bool("--solo-pdf");
  const ruta = resolve(archivo);
  let m = await leerMatriz(ruta);
  if (slug) m.hub = { ...m.hub, slug };
  if (!m.hub.slug) throw new Error("falta --slug");
  const errores = C.validar(m).filter((a) => a.tipo === "error");
  if (errores.length) throw new Error(errores.map((a) => a.txt).join("; "));
  const me = await llamar(m, "GET", "/api/me");
  const p = (me.projects || []).find((x) => x.slug === m.hub.slug);
  if (!p) throw new Error(`el proyecto "${m.hub.slug}" no está entre los tuyos en el hub`);
  const { members } = await llamar(m, "GET", `/api/admin/projects/${m.hub.slug}/members`);
  const pv = C.planHub(m, members);
  console.log(`Proyecto: ${p.name}  ${BASE(m)}/p/${p.share_id}`);
  for (const x of pv.plan) console.log(`  ${x.acciones.join(",").padEnd(14)} ${x.email.padEnd(36)} ${C.ROLES_HUB[x.rol]} · ${C.FUNCIONES[x.funcion] || "sin función"}`);
  if (pv.fuera.length) console.log(`  (en el hub, no en la matriz; no se tocan: ${pv.fuera.length})`);
  if (!aplicar) console.log(`\nVista previa. ${pv.cambios} cambio(s) de usuarios + PDF ${C.HUB_DOC.numero}. Agrega --aplicar para enviar.`);
  else {
    m = await guardarMatriz(ruta, m);
    const s = await servir(ruta, 0);
    try {
      const r = await C.enviarHub(m, hubDe(ruta, s.url + "?print=1"), { soloPdf, antesDelPdf: (mm) => guardarMatriz(ruta, mm) });
      await guardarMatriz(ruta, r.matriz);
      console.log("✔ " + r.log.join("\n✔ ") + `\n${BASE(m)}/p/${p.share_id}`);
    } finally { s.srv.close(); }
  }
} else {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(0, 9).join("\n"));
}
