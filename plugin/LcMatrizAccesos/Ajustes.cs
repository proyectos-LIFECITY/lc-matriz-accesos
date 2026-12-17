using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace LcMatrizAccesos;

/// <summary>%AppData%\LcMatrizAccesos\settings.json. El token va cifrado con DPAPI (solo este usuario de Windows).
/// Si aún no hay token propio se usa el del plugin Publicar BIM Hub (%AppData%\BimHubPublisher\settings.json).</summary>
public class Ajustes
{
    public const string AppUrlDefecto = "https://proyectos-lifecity.github.io/lc-matriz-accesos/";
    public const string HubUrlDefecto = "https://bim-hub-visor.lifecity.workers.dev";

    public string AppUrl { get; set; } = AppUrlDefecto;
    public string HubUrl { get; set; } = HubUrlDefecto;
    public string TokenProtected { get; set; } = "";

    static string Dir(string app) => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), app);
    static string Ruta => Path.Combine(Dir("LcMatrizAccesos"), "settings.json");

    public static Ajustes Cargar()
    {
        try { if (File.Exists(Ruta)) return JsonSerializer.Deserialize<Ajustes>(File.ReadAllText(Ruta)) ?? new(); } catch { }
        return new Ajustes();
    }

    public void Guardar()
    {
        Directory.CreateDirectory(Dir("LcMatrizAccesos"));
        File.WriteAllText(Ruta, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
    }

    public string Token()
    {
        string t = Descifrar(TokenProtected);
        if (t != "") return t;
        try   // token del plugin Publicar BIM Hub
        {
            string f = Path.Combine(Dir("BimHubPublisher"), "settings.json");
            if (!File.Exists(f)) return "";
            using var d = JsonDocument.Parse(File.ReadAllText(f));
            return d.RootElement.TryGetProperty("TokenProtected", out var p) ? Descifrar(p.GetString()) : "";
        }
        catch { return ""; }
    }

    public void PonerToken(string token) =>
        TokenProtected = Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(token.Trim()), null, DataProtectionScope.CurrentUser));

    static string Descifrar(string? s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(s), null, DataProtectionScope.CurrentUser)); }
        catch { return ""; }
    }
}
