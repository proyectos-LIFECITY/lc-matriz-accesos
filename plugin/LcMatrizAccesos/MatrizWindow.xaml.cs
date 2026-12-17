using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Windows;
using Microsoft.Web.WebView2.Core;

namespace LcMatrizAccesos;

/// <summary>Ventana XAML con WebView2 que muestra la página de la matriz (GitHub Pages; copia local si no hay red)
/// y le sirve de anfitrión: datos de Revit, guardar el archivo y llamadas al BIM Hub con el token del usuario.
/// Mensajes de la página: { id, tipo, datos } → respuesta { id, ok, datos | error, sinToken }.</summary>
public partial class MatrizWindow : Window
{
    const string HostLocal = "matriz.local";
    // Solo las rutas del hub que usa la matriz
    static readonly Regex RutaOk = new(@"^/api/(me|admin/projects/[\w-]+/(members|members/funcion|planos|upload))(\?.*)?$");
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMinutes(3) };

    readonly JsonObject export;
    readonly string rutaMatriz;
    readonly Ajustes ajustes = Ajustes.Cargar();
    bool usandoLocal;

    public MatrizWindow(JsonObject export, string rutaMatriz)
    {
        InitializeComponent();
        this.export = export;
        this.rutaMatriz = rutaMatriz;
        Estado.Text = "Matriz: " + rutaMatriz;
        Loaded += async (_, _) => await Iniciar();
    }

    string WebDir => Path.Combine(Path.GetDirectoryName(typeof(MatrizWindow).Assembly.Location)!, "web");

    async Task Iniciar()
    {
        try
        {
            string datos = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LcMatrizAccesos", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, datos);
            await Web.EnsureCoreWebView2Async(env);
            var cw = Web.CoreWebView2;
            if (Directory.Exists(WebDir)) cw.SetVirtualHostNameToFolderMapping(HostLocal, WebDir, CoreWebView2HostResourceAccessKind.Allow);
            cw.Settings.AreDevToolsEnabled = true;
            cw.WebMessageReceived += AlRecibir;
            cw.NewWindowRequested += (_, e) => { e.Handled = true; Abrir(e.Uri); };
            cw.NavigationCompleted += (_, e) =>
            {
                Cargando.Visibility = Visibility.Collapsed;
                if (!e.IsSuccess && !usandoLocal && Directory.Exists(WebDir))
                {   // GitHub no responde → copia local que viene con el add-in
                    usandoLocal = true;
                    cw.Navigate($"https://{HostLocal}/index.html");
                }
                Estado.Text = (usandoLocal ? "Copia local (sin conexión a GitHub)" : ajustes.AppUrl) + "   ·   Matriz: " + rutaMatriz;
            };
            cw.Navigate(ajustes.AppUrl + (ajustes.AppUrl.Contains('?') ? "&" : "?") + "v=" + DateTime.Now.ToString("yyyyMMddHHmm"));
        }
        catch (Exception ex)
        {
            Cargando.Text = "No se pudo iniciar el navegador (WebView2): " + ex.Message;
        }
    }

    bool OrigenPermitido(string fuente)
    {
        if (!Uri.TryCreate(fuente, UriKind.Absolute, out var u)) return false;
        if (u.Host == HostLocal) return true;
        return Uri.TryCreate(ajustes.AppUrl, UriKind.Absolute, out var app) && u.Scheme == app.Scheme && u.Host == app.Host;
    }

    async void AlRecibir(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!OrigenPermitido(e.Source)) return;
        JsonNode? msg; try { msg = JsonNode.Parse(e.WebMessageAsJson); } catch { return; }
        var id = msg?["id"]?.GetValue<int>() ?? 0;
        var tipo = (string?)msg?["tipo"] ?? "";
        var datos = msg?["datos"];
        var resp = new JsonObject { ["id"] = id };
        try
        {
            resp["datos"] = await Atender(tipo, datos);
            resp["ok"] = true;
        }
        catch (HubException ex) { resp["ok"] = false; resp["error"] = ex.Message; resp["sinToken"] = ex.SinToken; }
        catch (Exception ex) { resp["ok"] = false; resp["error"] = ex.Message; }
        Web.CoreWebView2?.PostWebMessageAsJson(resp.ToJsonString());
    }

    async Task<JsonNode?> Atender(string tipo, JsonNode? d)
    {
        switch (tipo)
        {
            case "cargar":
                JsonNode? matriz = null;
                if (File.Exists(rutaMatriz)) try { matriz = JsonNode.Parse(await File.ReadAllTextAsync(rutaMatriz)); } catch { }
                return new JsonObject { ["matriz"] = matriz, ["revit"] = export.DeepClone(), ["archivo"] = rutaMatriz };

            case "guardar":
                var m = d?["matriz"] ?? throw new Exception("falta la matriz");
                if ((string?)m["formato"] != "lc-matriz-accesos") throw new Exception("formato inválido");
                Directory.CreateDirectory(Path.GetDirectoryName(rutaMatriz)!);
                await File.WriteAllTextAsync(rutaMatriz, m.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
                return new JsonObject { ["archivo"] = rutaMatriz };

            case "hub":
                return await Hub((string?)d?["method"] ?? "GET", (string?)d?["path"] ?? "", d?["body"]);

            case "pdf":
            {
                string slug = (string?)d?["slug"] ?? "", key = (string?)d?["key"] ?? "";
                string tmp = Path.Combine(Path.GetTempPath(), $"matriz-{Guid.NewGuid():N}.pdf");
                var cw = Web.CoreWebView2;
                var ps = cw.Environment.CreatePrintSettings();
                ps.Orientation = CoreWebView2PrintOrientation.Landscape;
                ps.PageWidth = 16.54; ps.PageHeight = 11.69;              // A3
                ps.MarginTop = ps.MarginBottom = ps.MarginLeft = ps.MarginRight = 0.4;
                ps.ShouldPrintBackgrounds = true;
                ps.ShouldPrintHeaderAndFooter = false;
                if (!await cw.PrintToPdfAsync(tmp, ps)) throw new Exception("no se pudo generar el PDF");
                byte[] pdf = await File.ReadAllBytesAsync(tmp);
                File.Delete(tmp);
                await Subir(slug, key, pdf, "application/pdf");
                return new JsonObject { ["kb"] = pdf.Length / 1024 };
            }

            case "json":
            {
                string slug = (string?)d?["slug"] ?? "", key = (string?)d?["key"] ?? "";
                byte[] b = Encoding.UTF8.GetBytes((d?["obj"] ?? new JsonObject()).ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
                return await Subir(slug, key, b, "application/json");
            }

            case "token":
                string t = (string?)d?["token"] ?? "";
                if (!t.StartsWith("hub_")) throw new Exception("el token del hub empieza por hub_");
                ajustes.PonerToken(t); ajustes.Guardar();
                return new JsonObject { ["ok"] = true };

            case "abrir":
                Abrir((string?)d?["url"] ?? "");
                return null;
        }
        throw new Exception("operación desconocida: " + tipo);
    }

    // ── BIM Hub ──────────────────────────────────────────
    sealed class HubException(string msg, bool sinToken) : Exception(msg) { public bool SinToken { get; } = sinToken; }

    HttpRequestMessage Pedido(HttpMethod metodo, string path)
    {
        if (!RutaOk.IsMatch(path)) throw new Exception("ruta no permitida: " + path);
        string token = ajustes.Token();
        if (token == "") throw new HubException("Falta el token del BIM Hub", true);
        var req = new HttpRequestMessage(metodo, ajustes.HubUrl.TrimEnd('/') + path);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        req.Headers.UserAgent.ParseAdd("LcMatrizAccesos/1.0");
        return req;
    }

    async Task<JsonNode?> Enviar(HttpRequestMessage req)
    {
        using var r = await Http.SendAsync(req);
        string txt = await r.Content.ReadAsStringAsync();
        if (!r.IsSuccessStatusCode)
            throw new HubException($"{req.Method} {req.RequestUri?.AbsolutePath} → {(int)r.StatusCode} {(txt.Length > 200 ? txt[..200] : txt)}", r.StatusCode == System.Net.HttpStatusCode.Unauthorized);
        try { return JsonNode.Parse(txt); } catch { return JsonValue.Create(txt); }
    }

    Task<JsonNode?> Hub(string metodo, string path, JsonNode? body)
    {
        var req = Pedido(new HttpMethod(metodo), path);
        if (body != null) req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        return Enviar(req);
    }

    Task<JsonNode?> Subir(string slug, string key, byte[] buf, string tipo)
    {
        if (!key.StartsWith(slug + "/")) throw new Exception("clave inválida");
        var req = Pedido(HttpMethod.Put, $"/api/admin/projects/{slug}/upload?key={Uri.EscapeDataString(key)}");
        req.Content = new ByteArrayContent(buf);
        req.Content.Headers.ContentType = new MediaTypeHeaderValue(tipo);
        return Enviar(req);
    }

    // ── Varios ───────────────────────────────────────────
    static void Abrir(string url)
    {
        if (url.StartsWith("https://") || url.StartsWith("http://"))
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    void Recargar_Click(object sender, RoutedEventArgs e) => Web.CoreWebView2?.Reload();

    void Carpeta_Click(object sender, RoutedEventArgs e)
    {
        string dir = Path.GetDirectoryName(rutaMatriz)!;
        Directory.CreateDirectory(dir);
        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
    }
}
