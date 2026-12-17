# Prueba del asistente sin conectar con un servidor ni abrir el navegador.
$ErrorActionPreference = 'Stop'
$global:cnmTest_launcher = Join-Path $PSScriptRoot 'iniciar.ps1'
function Assert-True($condition, $message) { if (-not $condition) { throw $message } }
function Reset-TestState($answers) {
    $global:cnmTest_answers = [Collections.Generic.Queue[string]]::new()
    foreach ($answer in $answers) { $global:cnmTest_answers.Enqueue($answer) }
    $global:cnmTest_sshCalls = @()
    $global:cnmTest_opened = @()
    $global:cnmTest_messages = @()
    $global:cnmTest_sshFailure = $false
    $global:cnmTest_browserFailure = $false
    $global:LASTEXITCODE = 0
}
function Read-Host { param($Prompt) return $global:cnmTest_answers.Dequeue() }
function Write-Host { param([Parameter(Position=0)]$Object, $ForegroundColor) $global:cnmTest_messages += [string]$Object }
function ssh {
    param([Parameter(ValueFromRemainingArguments=$true)]$Arguments)
    $global:cnmTest_sshCalls += ,$Arguments
    if ($global:cnmTest_sshFailure) { $global:LASTEXITCODE = 255; return }
    $global:LASTEXITCODE = 0
    'Consultando recursos.'
    'ENLACE PRIVADO: http://127.0.0.1:18765/test-token/'
}
function Start-Process {
    param($FilePath)
    if ($global:cnmTest_browserFailure) { throw 'Navegador no disponible' }
    $global:cnmTest_opened += $FilePath
}

Reset-TestState @('dedicado.example', '', '')
& $global:cnmTest_launcher -Revision ('a' * 40)
Assert-True ($global:cnmTest_sshCalls.Count -eq 1) 'Debe conectar una sola vez.'
Assert-True ($global:cnmTest_opened.Count -eq 1) 'Debe abrir el informe automáticamente.'
Assert-True ($global:cnmTest_opened[0] -match '^http://127\.0\.0\.1:\d+/test-token/$') 'Solo debe abrir el enlace local validado.'
$sshText = $global:cnmTest_sshCalls[0] -join ' '
Assert-True ($sshText -match 'root@dedicado.example') 'El usuario por defecto debe ser root.'
Assert-True ($sshText -match ('bootstrap.sh \| bash -s -- ' + ('a' * 40))) 'La descarga debe usar la versión fijada.'
Assert-True ($sshText -notmatch 'StrictHostKeyChecking=no|UserKnownHostsFile=/dev/null') 'No desactivar la verificación de identidad de SSH.'
Assert-True ($sshText -match '127.0.0.1:\d+:127.0.0.1:18765') 'El informe solo debe reenviarse por loopback.'

Reset-TestState @('dedicado.example;comando', '', '')
& $global:cnmTest_launcher
Assert-True ($global:cnmTest_sshCalls.Count -eq 0) 'Debe rechazar direcciones con comandos.'

Reset-TestState @('dedicado.example', 'root;comando', '')
& $global:cnmTest_launcher
Assert-True ($global:cnmTest_sshCalls.Count -eq 0) 'Debe rechazar usuarios con comandos.'

Reset-TestState @('dedicado.example', 'usuario', '70000')
& $global:cnmTest_launcher
Assert-True ($global:cnmTest_sshCalls.Count -eq 0) 'Debe rechazar un puerto inválido.'

Reset-TestState @('dedicado.example', 'usuario', '2222')
$global:cnmTest_sshFailure = $true
& $global:cnmTest_launcher
Assert-True ($global:cnmTest_opened.Count -eq 0) 'No debe abrir un informe si falla SSH.'
Assert-True (($global:cnmTest_messages -join ' ') -match 'no terminó correctamente') 'Debe explicar el fallo de conexión.'

Reset-TestState @('dedicado.example', 'usuario', '')
$global:cnmTest_browserFailure = $true
& $global:cnmTest_launcher
Assert-True (($global:cnmTest_messages -join ' ') -match 'Copia el enlace anterior') 'Debe conservar una alternativa si el navegador no abre.'

[Console]::WriteLine('6 casos del asistente comprobados sin conexión remota.')

