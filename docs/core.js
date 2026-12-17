// Lógica compartida de la Matriz de niveles de acceso (navegador y Node).
// En el navegador queda como window.MatrizCore; en Node, require("./core.js").
(function (root) {
  "use strict";

  // Niveles de acceso por contenedor (ISO 19650: quién puede hacer qué sobre cada contenedor de información)
  const NIVELES = [
    { n: 0, cod: "—", nombre: "Sin acceso",  desc: "No ve el contenedor" },
    { n: 1, cod: "C", nombre: "Consulta",    desc: "Ve y descarga" },
    { n: 2, cod: "R", nombre: "Revisión",    desc: "Comenta, crea temas BCF e incidencias" },
    { n: 3, cod: "E", nombre: "Edición",     desc: "Carga y reemplaza modelos / planos" },
    { n: 4, cod: "G", nombre: "Gestión",     desc: "Aprueba, publica y administra" },
  ];

  // Mismas funciones que members.funcion del BIM Hub
  const FUNCIONES = {
    coordinacion: "Coordinación",
    oficina: "Oficina",
    obra: "Obra",
    modelador: "Modelador",
    diseno_arquitectonico: "Diseño arquitectónico",
    diseno_estructural: "Diseño estructural",
    diseno_plomeria: "Diseño plomería",
    diseno_electrico: "Diseño eléctrico",
    diseno_hvac: "Diseño HVAC",
    diseno_gas: "Diseño gas",
  };

  const DISCIPLINAS = {
    arq: "Arquitectura", est: "Estructura", hid: "Hidrosanitario", elec: "Eléctrico",
    hvac: "HVAC", gas: "Gas", pisc: "Piscinas", coord: "Coordinación / General",
  };
  const DISC_DE_FUNCION = {
    diseno_arquitectonico: "arq", diseno_estructural: "est", diseno_plomeria: "hid",
    diseno_electrico: "elec", diseno_hvac: "hvac", diseno_gas: "gas",
  };

  const TIPOS = { modelo: "Modelos", planos: "Planos", gestion: "Gestión del CDE" };

  const ROLES_HUB = { visor: "Visor", editor: "Editor", admin: "Propietario" };

  // Disciplina a partir de un nombre (modelo, vínculo, prefijo de plano…)
  function disciplinaDe(nombre) {
    const s = String(nombre || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (/PISC|POOL|GROTTO/.test(s)) return "pisc";
    if (/HVAC|MEC|AIRE|VENTIL|CLIMA|EXTRAC/.test(s)) return "hvac";
    if (/\bGAS|_GAS|-GAS|GN\d/.test(s)) return "gas";
    if (/ELE|ILUM|CCTV|SDI|COMUNIC|VOZ|DATOS|TEL|RCI/.test(s)) return "elec";
    if (/HID|SANIT|PLOM|AGUA|DREN|AF\b|ACS|DESAG|HS\b|RED CONTRA/.test(s)) return "hid";
    if (/EST|STR|ESTRUC|CIMENT/.test(s)) return "est";
    if (/ARQ|ARC|ARQUIT|ARCH/.test(s)) return "arq";
    return "coord";
  }

  // Plantilla: nivel sugerido por función y contenedor (se puede sobrescribir celda a celda)
  function plantilla(funcion, cont) {
    if (!funcion || !cont) return 0;
    const tipo = cont.tipo, disc = cont.disciplina || "coord";
    // Temas BCF / incidencias: en el hub cualquier miembro con función los crea y comenta
    if (cont.id === "gestion-bcf") return funcion === "coordinacion" || funcion === "oficina" ? 4 : 2;
    switch (funcion) {
      case "coordinacion": return 4;
      case "oficina":   return tipo === "gestion" ? 4 : tipo === "planos" ? 3 : 2;
      case "obra":      return tipo === "planos" ? 2 : 1;
      case "modelador": return tipo === "gestion" ? 1 : 3;
    }
    const propia = DISC_DE_FUNCION[funcion];
    if (!propia) return 1;
    if (tipo === "gestion") return 1;
    if (disc === propia) return 3;
    return 2;                                  // revisa lo de las otras disciplinas (coordinación)
  }

  const clave = (email, contId) => String(email).toLowerCase() + "|" + contId;

  // Nivel efectivo: valor guardado en la celda, o el de la plantilla de su función
  function nivel(m, part, cont) {
    const v = m.accesos ? m.accesos[clave(part.email, cont.id)] : undefined;
    return v === undefined || v === null ? plantilla(part.funcion, cont) : Number(v);
  }
  const esManual = (m, part, cont) => m.accesos && m.accesos[clave(part.email, cont.id)] !== undefined;

  // Rol que recibe en el BIM Hub (el hub da permisos por proyecto, no por contenedor):
  //   nivel máx. ≥ 3 → editor, ≥ 1 → visor, 0 → no se agrega. "Propietario" solo si se elige a mano.
  function rolHub(m, part) {
    const max = Math.max(0, ...(m.contenedores || []).map((c) => nivel(m, part, c)));
    if (part.rolHub && part.rolHub !== "auto") return max === 0 && part.rolHub !== "admin" ? null : part.rolHub;
    if (max >= 3) return "editor";
    if (max >= 1) return "visor";
    return null;
  }

  function validar(m) {
    const avisos = [];
    const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || "");
    const vistos = new Set();
    for (const p of m.participantes || []) {
      if (!emailOk(p.email)) avisos.push({ tipo: "error", txt: `Correo inválido: "${p.email || "(vacío)"}" (${p.nombre || "sin nombre"})` });
      const e = String(p.email || "").toLowerCase();
      if (vistos.has(e)) avisos.push({ tipo: "error", txt: `Correo repetido: ${e}` });
      vistos.add(e);
      if (!p.funcion) avisos.push({ tipo: "aviso", txt: `${p.nombre || p.email}: sin función (no recibe planos ni correos por especialidad en el hub)` });
    }
    for (const c of m.contenedores || []) {
      const resp = (m.participantes || []).filter((p) => nivel(m, p, c) >= 3);
      if (!resp.length) avisos.push({ tipo: "aviso", txt: `"${c.nombre}" no tiene responsable con Edición o Gestión` });
    }
    if ((m.participantes || []).length && !(m.participantes || []).some((p) => rolHub(m, p) === "admin"))
      avisos.push({ tipo: "info", txt: "Nadie queda como Propietario en el hub (los propietarios actuales se conservan)" });
    return avisos;
  }

  // Resumen que se envía al hub: un registro por participante con acceso
  function resumenHub(m) {
    return (m.participantes || [])
      .map((p) => ({ email: String(p.email || "").trim().toLowerCase(), nombre: p.nombre || "", funcion: p.funcion || null, rol: rolHub(m, p) }))
      .filter((r) => r.email && r.rol);
  }

  // Plan de envío al hub a partir de los miembros actuales del proyecto (GET /members)
  function planHub(m, miembros) {
    const hoy = new Map((miembros || []).map((x) => [String(x.email).toLowerCase(), x]));
    const res = resumenHub(m);
    const plan = res.map((r) => {
      const antes = hoy.get(r.email) || null;
      const acciones = [];
      let rol = r.rol;
      if (!antes) acciones.push("nuevo");
      else if (antes.role === "admin" && rol !== "admin") { rol = "admin"; acciones.push("conserva"); } // nunca se baja a un propietario
      else if (antes.role !== rol) acciones.push("rol");
      const funcion = r.funcion || (antes && antes.funcion) || null;   // sin función en la matriz → se deja la del hub
      if (r.funcion && (!antes || antes.funcion !== r.funcion)) acciones.push("funcion");
      if (!acciones.length) acciones.push("igual");
      return { email: r.email, rol, funcion, antes: antes && { role: antes.role, funcion: antes.funcion }, acciones };
    });
    const enMatriz = new Set(res.map((r) => r.email));
    const fuera = [...hoy.keys()].filter((e) => !enMatriz.has(e));
    const cambios = plan.filter((x) => x.acciones.some((a) => a === "nuevo" || a === "rol" || a === "funcion")).length;
    return { plan, fuera, cambios };
  }

  // Lo que se sube al hub: plano PDF en «Gestión BIM» y copia JSON
  const HUB_DOC = {
    grupo: "Gestión BIM", numero: "MAT-001", nombre: "Matriz de niveles de acceso",
    keyPdf: (slug) => `${slug}/planos/gestion-bim/mat-001-matriz-de-niveles-de-acceso.pdf`,
    keyJson: (slug) => `${slug}/gestion/matriz-accesos.json`,
  };

  // Envío completo usando un "hub" que expone call(method, path, body) y subirPdf(slug, key) / subirJson(slug, key, obj).
  // Lo usan la app (Revit o servidor local) y la consola, así la regla es una sola.
  async function enviarHub(m, hub, { soloPdf = false, antesDelPdf } = {}) {
    const slug = m.hub.slug;
    const A = `/api/admin/projects/${slug}`;
    const { members } = await hub.call("GET", `${A}/members`);
    const pv = planHub(m, members);
    const log = [];
    if (!soloPdf) {
      const porRol = {};
      for (const x of pv.plan) if (x.acciones.includes("nuevo") || x.acciones.includes("rol")) (porRol[x.rol] = porRol[x.rol] || []).push(x.email);
      for (const role of Object.keys(porRol)) {
        const r = await hub.call("POST", `${A}/members`, { emails: porRol[role], role });
        log.push(`${porRol[role].length} usuario(s) como ${ROLES_HUB[role]}${r && r.invited ? ` · ${r.invited} invitación(es) enviadas` : ""}`);
      }
      let nf = 0;
      for (const x of pv.plan) if (x.acciones.includes("funcion")) { await hub.call("POST", `${A}/members/funcion`, { email: x.email, funcion: x.funcion }); nf++; }
      if (nf) log.push(`${nf} función(es) actualizadas`);
    }
    m.revision = (m.revision || 0) + 1;
    m.hub = { ...m.hub, ultimoEnvio: new Date().toISOString() };
    m.historial = [...(m.historial || []), { fecha: m.hub.ultimoEnvio, evento: `Enviada al hub (rev. ${m.revision})`, por: "", detalle: [slug, ...log].join(" · ") }];
    if (antesDelPdf) m = (await antesDelPdf(m)) || m;          // guardar y redibujar con la revisión nueva
    const kb = await hub.subirPdf(slug, HUB_DOC.keyPdf(slug));
    await hub.call("POST", `${A}/planos`, { grupo: HUB_DOC.grupo, number: HUB_DOC.numero, name: HUB_DOC.nombre, file_key: HUB_DOC.keyPdf(slug) });
    log.push(`PDF ${HUB_DOC.numero} en «${HUB_DOC.grupo}»${kb ? ` (${kb} KB)` : ""}`);
    const copia = { ...m }; delete copia._archivo;
    await hub.subirJson(slug, HUB_DOC.keyJson(slug), copia);
    log.push("copia JSON en gestion/matriz-accesos.json");
    return { matriz: m, log };
  }

  function nueva(nombre) {
    return {
      formato: "lc-matriz-accesos", version: 1,
      proyecto: { nombre: nombre || "Proyecto nuevo", numero: "", cliente: "", archivo: "", publicado: null, publicadoPor: "" },
      hub: { slug: "", url: "https://bim-hub-visor.lifecity.workers.dev" },
      contenedores: [
        { id: "gestion-cde", nombre: "Documentos del CDE (BEP, actas, matriz)", tipo: "gestion", disciplina: "coord", origen: "manual" },
        { id: "gestion-bcf", nombre: "Temas BCF / incidencias", tipo: "gestion", disciplina: "coord", origen: "manual" },
      ],
      participantes: [],
      accesos: {},
      revision: 0,
      historial: [],
    };
  }

  // Une lo que llega de Revit con la matriz existente: se conservan participantes y celdas;
  // los contenedores de Revit se reemplazan por los nuevos y los manuales se mantienen.
  // El add-in de Revit manda datos crudos (modelos y planos); aquí se vuelven contenedores por disciplina.
  function contenedoresDeRevit(r) {
    const out = (r.contenedores || []).map((c) => ({ ...c, disciplina: c.disciplina || disciplinaDe(c.nombre) }));
    const slug = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    for (const md of r.modelos || [])
      out.push({ id: "mod-" + slug(md.nombre), nombre: "Modelo " + md.nombre, tipo: "modelo", disciplina: disciplinaDe(md.nombre), detalle: md.origen || "" });
    const grupos = {};
    // Prefijos cortos usuales del número de plano
    const PREF = { A: "arq", AR: "arq", ARQ: "arq", S: "est", ES: "est", EST: "est", E: "elec", EL: "elec", IE: "elec", ELE: "elec",
      H: "hid", HS: "hid", P: "hid", IH: "hid", HID: "hid", M: "hvac", MEC: "hvac", AA: "hvac", G: "gas", GN: "gas" };
    for (const pl of r.planos || []) {
      const pre = String(pl.numero).toUpperCase().split(/[-_ .]?\d/)[0];
      let d = PREF[pre] || disciplinaDe(pre || pl.nombre);
      if (d === "coord") d = disciplinaDe(pl.nombre);
      (grupos[d] = grupos[d] || []).push(String(pl.numero));
    }
    for (const d of Object.keys(grupos).sort()) {
      const nums = grupos[d].sort();
      out.push({ id: "pl-" + d, nombre: "Planos " + DISCIPLINAS[d], tipo: "planos", disciplina: d, detalle: `${nums.length} planos (${nums[0]} … ${nums[nums.length - 1]})` });
    }
    const vistos = new Set();
    return out.filter((c) => !vistos.has(c.id) && vistos.add(c.id));
  }

  function unirRevit(actual, deRevit) {
    const base = actual && actual.formato === "lc-matriz-accesos" ? actual : nueva(deRevit.proyecto && deRevit.proyecto.nombre);
    const manuales = (base.contenedores || []).filter((c) => c.origen !== "revit");
    const nuevos = contenedoresDeRevit(deRevit).map((c) => ({ ...c, origen: "revit" }));
    const ids = new Set([...manuales, ...nuevos].map((c) => c.id));
    const accesos = {};
    for (const k in base.accesos || {}) if (ids.has(k.split("|").slice(1).join("|"))) accesos[k] = base.accesos[k];
    const antes = new Set((base.contenedores || []).map((c) => c.id));
    return {
      ...base,
      proyecto: { ...base.proyecto, ...deRevit.proyecto },
      contenedores: [...nuevos, ...manuales],
      accesos,
      usuariosRevit: deRevit.usuariosRevit || base.usuariosRevit || [],
      historial: [...(base.historial || []), {
        fecha: (deRevit.proyecto && deRevit.proyecto.publicado) || new Date().toISOString(),
        evento: "Publicado desde Revit",
        por: (deRevit.proyecto && deRevit.proyecto.publicadoPor) || "",
        detalle: `${nuevos.length} contenedores de Revit (${nuevos.filter((c) => !antes.has(c.id)).length} nuevos)`,
      }],
    };
  }

  const api = { NIVELES, FUNCIONES, DISCIPLINAS, DISC_DE_FUNCION, TIPOS, ROLES_HUB, disciplinaDe, plantilla, clave, nivel, esManual, rolHub, validar, resumenHub, planHub, HUB_DOC, enviarHub, nueva, unirRevit };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MatrizCore = api;
})(typeof window !== "undefined" ? window : globalThis);
