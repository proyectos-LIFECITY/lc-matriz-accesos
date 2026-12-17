# Matriz de niveles de acceso · Coordinación BIM (Life City)

Botón **Matriz de accesos** en Revit ➜ ventana con la página (alojada aquí, en GitHub Pages) ➜ BIM Hub Visor.

- Página: **https://proyectos-lifecity.github.io/lc-matriz-accesos/** (`docs/`)
- Add-in de Revit 2025 / 2026: `plugin/LcMatrizAccesos` (pestaña *Life City BIM* → panel *Gestión BIM*)

```
Revit (botón) ──▶ ventana XAML + WebView2 ──▶ página de GitHub Pages (copia local si no hay red)
   lee modelo, vínculos y planos      │  el add-in es el anfitrión de la página:
                                      │  datos de Revit · guardar matriz-accesos.json · llamadas al hub con el token
                                      ▼
                              BIM Hub: usuarios + rol + función · PDF MAT-001 en «Gestión BIM» · copia JSON
```

## Niveles
| Cód. | Nivel | Qué permite |
|---|---|---|
| — | Sin acceso | No ve el contenedor |
| C | Consulta | Ve y descarga |
| R | Revisión | Comenta, crea temas BCF e incidencias |
| E | Edición | Carga y reemplaza modelos / planos |
| G | Gestión | Aprueba, publica y administra |

Filas = participantes (correo, empresa, **función** del hub). Columnas = contenedores: modelos (anfitrión y vínculos),
planos por disciplina y gestión del CDE. Cada celda sigue la **plantilla de la función** (`plantilla()` en `docs/core.js`)
salvo que se cambie a mano (clic sube, clic derecho baja; queda con borde).

**Rol en el hub** (el hub da permisos por proyecto, no por contenedor): nivel máx. E o G → Editor, C o R → Visor,
todo en — → no se agrega. Propietario solo si se elige a mano. Nunca se retira a nadie ni se baja a un propietario.
Los usuarios nuevos reciben la invitación del hub por correo.

## Add-in de Revit
```powershell
cd plugin/LcMatrizAccesos
dotnet build -c Release -p:RevitYear=2025   # .NET 8
dotnet build -c Release -p:RevitYear=2026   # .NET 10
```
Se copia solo a `%AppData%\Autodesk\Revit\Addins\<año>\`. Usa el WebView2 que trae Revit.

- La matriz de cada proyecto queda en `Documents\Matrices BIM\<proyecto>\matriz-accesos.json`. Volver a pulsar el botón
  actualiza los contenedores desde Revit y conserva participantes y celdas.
- **Token del hub**: usa el del plugin *Publicar BIM Hub* si ya está guardado; si no, la página lo pide una vez y queda
  cifrado (DPAPI) en `%AppData%\LcMatrizAccesos\settings.json`. Ahí también se puede cambiar `AppUrl` / `HubUrl`.
- Solo acepta mensajes de la página de GitHub Pages o de su copia local, y solo llama a las rutas del hub que usa la matriz.

## Sin Revit
- Abrir la página en el navegador: guarda en el navegador, importa/exporta JSON (no envía al hub).
- Servidor local con envío al hub: `node matriz.mjs abrir "matriz-accesos.json"` ·
  `node matriz.mjs enviar "matriz-accesos.json" --slug <proyecto> [--aplicar]` (token: `HUB_TOKEN`).
- `revit/publicar_matriz.py`: misma lectura del modelo para Dynamo / pyRevit / puente revit-claude.
