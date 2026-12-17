# Compila e instala el add-in "Matriz de accesos" para Revit 2025 y 2026 (los que estén instalados).
# Uso:  powershell -ExecutionPolicy Bypass -File plugin\instalar.ps1     (con Revit cerrado)
$proj = Join-Path $PSScriptRoot "LcMatrizAccesos\LcMatrizAccesos.csproj"
foreach ($anio in 2025, 2026) {
    if (Test-Path "C:\Program Files\Autodesk\Revit $anio\RevitAPI.dll") {
        Write-Host "== Revit $anio ==" -ForegroundColor Green
        dotnet build $proj -c Release -p:RevitYear=$anio -v:minimal
    }
}
Write-Host "Listo. Abre Revit: pestaña Life City BIM -> panel Gestion BIM -> Matriz de accesos." -ForegroundColor Green
