param(
    [ValidatePattern('^(main|[a-f0-9]{40})$')]
    [string]$Revision = 'main'
)

# Asistente local para Windows. SSH conserva la autenticación y sus claves.
# No recibe, guarda ni envía la contraseña a ningún servicio adicional.
$ErrorActionPreference = 'Stop'

try {
    if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
        throw 'Este equipo no tiene el cliente OpenSSH. Actívalo en las características opcionales de Windows antes de continuar.'
    }
    Write-Host ''
    Write-Host 'Diagnóstico del dedicado - Colegio Nuevo Mundo' -ForegroundColor Cyan
    Write-Host 'Revisa el servidor y genera un informe. No instala la página ni cambia sus servicios.'
    Write-Host ''
    $serverAddress = (Read-Host 'Dirección IP o nombre del dedicado').Trim()
    if ([string]::IsNullOrWhiteSpace($serverAddress) -or
        $serverAddress -notmatch '^[a-zA-Z0-9.:-]+$' -or
        [Uri]::CheckHostName($serverAddress) -eq [UriHostNameType]::Unknown) {
        throw 'La dirección no es válida. Escribe solo la IP o el nombre, sin https:// ni una ruta.'
    }
    $serverUser = (Read-Host 'Usuario de acceso [root]').Trim()
    if (-not $serverUser) { $serverUser = 'root' }
    if ($serverUser -notmatch '^[a-z_][a-z0-9_-]{0,31}$') {
        throw 'El usuario no es válido. Escribe únicamente el nombre de tu cuenta del servidor.'
    }
    $sshPortText = (Read-Host 'Puerto de acceso [22; pulsa Enter si no lo has cambiado]').Trim()
    [int]$sshPort = 22
    if ($sshPortText -and (-not [int]::TryParse($sshPortText, [ref]$sshPort) -or $sshPort -lt 1 -or $sshPort -gt 65535)) {
        throw 'El puerto debe ser un número entre 1 y 65535.'
    }
    # Elegir un puerto local libre. SSH aborta si otro proceso lo toma después.
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    try {
        $listener.Start()
        $localPort = $listener.LocalEndpoint.Port
    } finally {
        $listener.Stop()
    }
    $remotePort = 18765
    $remoteCommand = "curl -fsSL --connect-timeout 10 --max-time 60 https://raw.githubusercontent.com/jhonretana2002-del/colegio-nuevo-mundo-preview/$Revision/infra/diagnostico/bootstrap.sh | bash -s -- $Revision"
    $sshArguments = @('-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=20',
        '-L', "127.0.0.1:${localPort}:127.0.0.1:${remotePort}", '-p', "$sshPort", "$serverUser@$serverAddress", $remoteCommand)
    Write-Host ''
    Write-Host 'Conectando. SSH puede pedirte confirmar la identidad del servidor y tu contraseña habitual.'
    Write-Host 'Confirma la identidad solo si corresponde a tu servidor. La contraseña no aparecerá al escribirla.'
    Write-Host 'El análisis incluye unos 30 segundos de observación; algunas consultas pueden tardar más.'
    Write-Host 'Al terminar se abrirá el navegador. Mantén esta ventana abierta mientras lees el informe.'
    $openedReport = $false
    & ssh @sshArguments | ForEach-Object {
        $line = [string]$_
        if ($line -match '^ENLACE PRIVADO: http://127\.0\.0\.1:18765/([A-Za-z0-9_-]+)/$') {
            $reportLink = "http://127.0.0.1:$localPort/$($Matches[1])/"
            $openedReport = $true
            Write-Host ''
            Write-Host 'Informe listo. Ábrelo aquí si el navegador no aparece:' -ForegroundColor Green
            Write-Host $reportLink
            Write-Host 'Descarga el informe para compartirlo. El enlace solo funciona en este ordenador y caduca en una hora.'
            try { Start-Process -FilePath $reportLink } catch { Write-Host 'No se pudo abrir el navegador automáticamente. Copia el enlace anterior.' }
        } elseif ($line -notmatch '^Ábralo en el equipo') {
            Write-Host $line
        }
    }
    if ($LASTEXITCODE -ne 0) {
        throw 'La conexión o el diagnóstico no terminó correctamente. Revisa el mensaje anterior; no se instalará nada para resolverlo automáticamente.'
    }
    if (-not $openedReport) {
        throw 'No se recibió un enlace de informe. Revisa dirección, acceso y requisitos indicados arriba.'
    }
} catch {
    Write-Host ''
    Write-Host $_.Exception.Message -ForegroundColor Red
}
