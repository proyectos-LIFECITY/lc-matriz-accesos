# -*- coding: utf-8 -*-
"""Publicar matriz de accesos desde Revit (Life City BIM).

Lee del modelo abierto los contenedores de informacion del proyecto (modelo anfitrion,
vinculos de Revit por disciplina y planos agrupados por disciplina), escribe
revit-export.json y abre la app de la matriz (node matriz.mjs) uniendo lo nuevo con la
matriz que ya existia: participantes y celdas se conservan.

Corre en: puente revit-claude (revit_execute_python), nodo Python de Dynamo o pyRevit.
Compatible con IronPython 2.7 y 3.4.
"""
import io, json, os, re, datetime
import clr
clr.AddReference("System")
import System
from Autodesk.Revit.DB import (Element, FilteredElementCollector, RevitLinkType, ViewSheet,
                               FilteredWorksetCollector, WorksetKind)

try:
    doc  # revit-claude / Dynamo
except NameError:
    doc = __revit__.ActiveUIDocument.Document  # pyRevit

# --- Configuracion -----------------------------------------------------------
# Carpeta de la app (donde esta matriz.mjs). Se puede fijar con la variable LC_MATRIZ_DIR.
MATRIZ_DIR = os.environ.get("LC_MATRIZ_DIR") or globals().get("MATRIZ_DIR_IN") or \
    os.path.join(os.environ["USERPROFILE"], "LifeCity", "matriz-accesos")
# Carpeta donde queda la matriz de cada proyecto
SALIDA_BASE = globals().get("SALIDA_IN") or os.path.join(os.environ["USERPROFILE"], "Documents", "Matrices BIM")
ABRIR_APP = globals().get("ABRIR_APP_IN", True)

DISC = {"arq": "Arquitectura", "est": "Estructura", "hid": "Hidrosanitario", "elec": "Electrico",
        "hvac": "HVAC", "gas": "Gas", "pisc": "Piscinas", "coord": "Coordinacion / General"}


def sin_tildes(s):
    import unicodedata
    return u"".join(c for c in unicodedata.normalize("NFD", u"%s" % s) if unicodedata.category(c) != "Mn")


def disciplina(nombre):
    # Misma regla que disciplinaDe() en app/core.js
    s = sin_tildes(nombre or u"").upper()
    reglas = [("pisc", r"PISC|POOL|GROTTO"), ("hvac", r"HVAC|MEC|AIRE|VENTIL|CLIMA|EXTRAC"),
              ("gas", r"\bGAS|_GAS|-GAS|GN\d"), ("elec", r"ELE|ILUM|CCTV|SDI|COMUNIC|VOZ|DATOS|TEL|RCI"),
              ("hid", r"HID|SANIT|PLOM|AGUA|DREN|AF\b|ACS|DESAG|HS\b|RED CONTRA"),
              ("est", r"EST|STR|ESTRUC|CIMENT"), ("arq", r"ARQ|ARC|ARQUIT|ARCH")]
    for k, rx in reglas:
        if re.search(rx, s):
            return k
    return "coord"


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", sin_tildes(s).lower()).strip("-") or "proyecto"


def limpio(nombre):
    return re.sub(r"\.rvt$", "", u"%s" % nombre, flags=re.I).strip()


pi = doc.ProjectInformation
titulo = limpio(doc.Title)
nombre_proy = (pi.Name or u"").strip() if pi else u""
if not nombre_proy or nombre_proy.lower() in (u"nombre del proyecto", u"project name"):
    nombre_proy = titulo
usuario = u"%s" % doc.Application.Username

contenedores = []
vistos = set()


def agregar(cid, nombre, tipo, disc, detalle=u""):
    if cid in vistos:
        return
    vistos.add(cid)
    contenedores.append({"id": cid, "nombre": nombre, "tipo": tipo, "disciplina": disc, "detalle": detalle})


# 1) Modelo anfitrion
agregar("mod-" + slug(titulo), u"Modelo " + titulo, "modelo", disciplina(titulo), u"Modelo anfitrion")

# 2) Vinculos de Revit (cada uno es un contenedor de su disciplina)
for lt in FilteredElementCollector(doc).OfClass(RevitLinkType):
    try:
        nm = limpio(Element.Name.GetValue(lt))   # ElementType.Name falla en IronPython
    except Exception:
        try:
            nm = limpio(lt.Name)
        except Exception:
            continue
    if not nm:
        continue
    agregar("mod-" + slug(nm), u"Modelo " + nm, "modelo", disciplina(nm), u"Vinculo de Revit")

# 3) Planos agrupados por disciplina (prefijo del numero, y si no, el nombre)
grupos = {}
for vs in FilteredElementCollector(doc).OfClass(ViewSheet):
    if vs.IsPlaceholder:
        continue
    num, nom = u"%s" % vs.SheetNumber, u"%s" % vs.Name
    d = disciplina(re.split(r"[-_ .]?\d", num)[0] or nom)
    if d == "coord":
        d = disciplina(nom)
    grupos.setdefault(d, []).append(num)
for d in sorted(grupos):
    nums = sorted(grupos[d])
    agregar("pl-" + d, u"Planos " + DISC[d], "planos", d,
            u"%d planos (%s ... %s)" % (len(nums), nums[0], nums[-1]))

# 4) Usuarios de Revit que tienen worksets tomados (pista para llenar participantes)
usuarios = set([usuario]) if usuario else set()
if doc.IsWorkshared:
    for ws in FilteredWorksetCollector(doc).OfKind(WorksetKind.UserWorkset):
        if ws.Owner:
            usuarios.add(u"%s" % ws.Owner)

export = {
    "formato": "lc-matriz-revit", "version": 1,
    "proyecto": {
        "nombre": nombre_proy, "numero": (pi.Number or u"") if pi else u"",
        "cliente": (pi.ClientName or u"") if pi else u"",
        "archivo": titulo, "rutaRevit": u"%s" % (doc.PathName or u""),
        "versionRevit": u"%s" % doc.Application.VersionNumber,
        "publicado": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "publicadoPor": usuario,
    },
    "contenedores": contenedores,
    "usuariosRevit": sorted(usuarios),
}

carpeta = os.path.join(SALIDA_BASE, slug(nombre_proy))
if not os.path.isdir(carpeta):
    os.makedirs(carpeta)
ruta_export = os.path.join(carpeta, "revit-export.json")
ruta_matriz = os.path.join(carpeta, "matriz-accesos.json")
with io.open(ruta_export, "w", encoding="utf-8") as f:
    f.write(u"%s" % json.dumps(export, ensure_ascii=False, indent=2))

msg = u"%d contenedores -> %s" % (len(contenedores), ruta_export)
mjs = os.path.join(MATRIZ_DIR, "matriz.mjs")
if ABRIR_APP:
    if os.path.isfile(mjs):
        # Ventana de consola propia: el servidor de la app sigue vivo hasta cerrarla
        args = u'/c start "Matriz de accesos" node "%s" abrir "%s" --revit "%s"' % (mjs, ruta_matriz, ruta_export)
        psi = System.Diagnostics.ProcessStartInfo("cmd.exe", args)
        psi.UseShellExecute = False
        psi.CreateNoWindow = True
        System.Diagnostics.Process.Start(psi)
        msg += u"\nApp abierta (matriz: %s)" % ruta_matriz
    else:
        msg += u"\nNo encontre %s: abre la app con  node matriz.mjs abrir \"%s\" --revit \"%s\"" % (mjs, ruta_matriz, ruta_export)

print(msg)
result = {"contenedores": contenedores, "export": ruta_export, "matriz": ruta_matriz}
