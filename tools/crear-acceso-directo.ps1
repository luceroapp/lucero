# Crea un acceso directo "Lucero" que abre la app sin ventana de consola.
# Uso:  powershell -ExecutionPolicy Bypass -File tools\crear-acceso-directo.ps1            (en la carpeta del proyecto)
#       powershell -ExecutionPolicy Bypass -File tools\crear-acceso-directo.ps1 -Escritorio  (en el escritorio)
param([switch]$Escritorio)

$root = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electron)) {
  Write-Error "No encuentro Electron. Corré 'npm install' en $root primero."
  exit 1
}
$dir = if ($Escritorio) { [Environment]::GetFolderPath('Desktop') } else { $root }
$lnk = Join-Path $dir 'Lucero.lnk'

$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $electron
$s.Arguments = '"' + $root + '"'
$s.WorkingDirectory = $root
$s.IconLocation = (Join-Path $root 'assets\icon.ico')
$s.Description = 'Lucero - control de luces'
$s.Save()
Write-Output "Acceso directo creado: $lnk"
