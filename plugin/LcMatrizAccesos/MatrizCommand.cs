using System.IO;
using System.Text.Json.Nodes;
using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;

namespace LcMatrizAccesos;

/// <summary>Lee el modelo abierto (datos crudos: modelos y planos) y abre la ventana de la matriz.
/// La página agrupa por disciplina (core.js), así la regla vive en un solo lugar.</summary>
[Transaction(TransactionMode.ReadOnly)]
public class MatrizCommand : IExternalCommand
{
    static MatrizWindow? abierta;

    public Result Execute(ExternalCommandData commandData, ref string message, ElementSet elements)
    {
        Document? doc = commandData.Application.ActiveUIDocument?.Document;
        if (doc == null) { message = "Abre un modelo de Revit primero."; return Result.Failed; }

        JsonObject export = Exportar(doc);
        string nombre = (string?)export["proyecto"]!["nombre"] ?? "proyecto";
        string carpeta = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Matrices BIM", Slug(nombre));
        Directory.CreateDirectory(carpeta);
        File.WriteAllText(Path.Combine(carpeta, "revit-export.json"), export.ToJsonString(new() { WriteIndented = true }));

        // Una sola ventana: si ya hay una, se cierra y se abre con los datos nuevos
        try { abierta?.Close(); } catch { }
        abierta = new MatrizWindow(export, Path.Combine(carpeta, "matriz-accesos.json"));
        new System.Windows.Interop.WindowInteropHelper(abierta).Owner = commandData.Application.MainWindowHandle;
        abierta.Closed += (_, _) => abierta = null;
        abierta.Show();
        return Result.Succeeded;
    }

    internal static JsonObject Exportar(Document doc)
    {
        string titulo = Limpio(doc.Title);
        ProjectInfo? pi = doc.ProjectInformation;
        string nombre = pi?.Name?.Trim() ?? "";
        if (nombre == "" || nombre.Equals("Nombre del proyecto", StringComparison.OrdinalIgnoreCase) || nombre.Equals("Project Name", StringComparison.OrdinalIgnoreCase))
            nombre = titulo;
        string usuario = doc.Application.Username ?? "";

        var modelos = new JsonArray { new JsonObject { ["nombre"] = titulo, ["origen"] = "Modelo anfitrión" } };
        foreach (RevitLinkType lt in new FilteredElementCollector(doc).OfClass(typeof(RevitLinkType)).Cast<RevitLinkType>())
        {
            string n = Limpio(lt.Name);
            if (n != "") modelos.Add(new JsonObject { ["nombre"] = n, ["origen"] = "Vínculo de Revit" });
        }

        var planos = new JsonArray();
        foreach (ViewSheet vs in new FilteredElementCollector(doc).OfClass(typeof(ViewSheet)).Cast<ViewSheet>())
            if (!vs.IsPlaceholder) planos.Add(new JsonObject { ["numero"] = vs.SheetNumber, ["nombre"] = vs.Name });

        var usuarios = new SortedSet<string>();
        if (usuario != "") usuarios.Add(usuario);
        if (doc.IsWorkshared)
            foreach (Workset ws in new FilteredWorksetCollector(doc).OfKind(WorksetKind.UserWorkset))
                if (!string.IsNullOrWhiteSpace(ws.Owner)) usuarios.Add(ws.Owner);

        return new JsonObject
        {
            ["formato"] = "lc-matriz-revit",
            ["version"] = 2,
            ["proyecto"] = new JsonObject
            {
                ["nombre"] = nombre,
                ["numero"] = pi?.Number ?? "",
                ["cliente"] = pi?.ClientName ?? "",
                ["archivo"] = titulo,
                ["rutaRevit"] = doc.PathName ?? "",
                ["versionRevit"] = doc.Application.VersionNumber,
                ["publicado"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"),
                ["publicadoPor"] = usuario,
            },
            ["modelos"] = modelos,
            ["planos"] = planos,
            ["usuariosRevit"] = new JsonArray(usuarios.Select(u => (JsonNode?)JsonValue.Create(u)).ToArray()),
        };
    }

    static string Limpio(string? s) => System.Text.RegularExpressions.Regex.Replace(s ?? "", @"\.rvt$", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();

    internal static string Slug(string s)
    {
        string n = new string(s.Normalize(System.Text.NormalizationForm.FormD)
            .Where(c => System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.NonSpacingMark).ToArray());
        n = System.Text.RegularExpressions.Regex.Replace(n.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        return n == "" ? "proyecto" : n;
    }
}
