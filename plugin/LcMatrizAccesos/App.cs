using System.Reflection;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Autodesk.Revit.UI;

namespace LcMatrizAccesos;

/// <summary>Botón "Matriz de accesos" en su propio panel (Gestión BIM) de la pestaña Life City BIM.</summary>
public class App : IExternalApplication
{
    public const string Tab = "Life City BIM";
    public const string Panel = "Gestión BIM";

    public Result OnStartup(UIControlledApplication application)
    {
        RibbonPanel panel = GetOrCreatePanel(application);
        var data = new PushButtonData("LC_MatrizAccesos", "Matriz de\naccesos",
            Assembly.GetExecutingAssembly().Location, typeof(MatrizCommand).FullName)
        {
            ToolTip = "Matriz de niveles de acceso del entorno de coordinación BIM: participantes × modelos, planos y CDE.",
            LongDescription = "Lee del modelo abierto el modelo anfitrión, los vínculos y los planos por disciplina, abre la matriz "
                            + "(página alojada en GitHub) y la envía al BIM Hub: usuarios con su rol y función, y el PDF de la matriz.",
        };
        try { data.LargeImage = Icono(32); data.Image = Icono(16); } catch { }
        panel.AddItem(data);
        return Result.Succeeded;
    }

    public Result OnShutdown(UIControlledApplication application) => Result.Succeeded;

    static RibbonPanel GetOrCreatePanel(UIControlledApplication app)
    {
        try
        {
            try { app.CreateRibbonTab(Tab); } catch { /* ya existe (p. ej. la crea BimHubPublisher) */ }
            return app.GetRibbonPanels(Tab).FirstOrDefault(p => p.Name == Panel) ?? app.CreateRibbonPanel(Tab, Panel);
        }
        catch
        {
            return app.GetRibbonPanels().FirstOrDefault(p => p.Name == Panel) ?? app.CreateRibbonPanel(Panel);
        }
    }

    /// <summary>Icono de matriz (cuadrícula 3×3 con celdas llenas) dibujado en código.</summary>
    internal static BitmapSource Icono(int size)
    {
        var verde = new SolidColorBrush(Color.FromRgb(0x1F, 0x7A, 0x4D));
        var claro = new SolidColorBrush(Color.FromRgb(0xC7, 0xEC, 0xD6));
        var dv = new DrawingVisual();
        using (var dc = dv.RenderOpen())
        {
            double s = size / 24.0, c = 6.4, g = 1.2, o = 1.4;
            bool[] llenas = { true, true, true, false, true, true, false, false, true };
            for (int i = 0; i < 9; i++)
            {
                double x = o + (i % 3) * (c + g), y = o + (i / 3) * (c + g);
                dc.DrawRoundedRectangle(llenas[i] ? verde : claro, null, new System.Windows.Rect(x * s, y * s, c * s, c * s), 1.2 * s, 1.2 * s);
            }
        }
        var bmp = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32);
        bmp.Render(dv);
        return bmp;
    }
}
