[CmdletBinding()]
param(
 [ValidateSet('Audit','Install','Ollama','N8n','Whisper','Pair','Bridge','Smoke')][string]$Action='Audit',
 [string]$Audio=''
)
$ErrorActionPreference='Stop'
if($env:OS -ne 'Windows_NT'){throw 'Ejecuta este archivo en Windows.'}
$root=Join-Path $env:LOCALAPPDATA 'JacareHQ'
$runtime=Join-Path $root 'runtime'
$nodeVersion='v24.24.0'
$arch=if($env:PROCESSOR_ARCHITECTURE -eq 'ARM64'){'arm64'}elseif($env:PROCESSOR_ARCHITECTURE -eq 'AMD64'){'x64'}else{''}
$nodeFolder="node-$nodeVersion-win-$arch"
$nodeHome=Join-Path $runtime $nodeFolder
$node=Join-Path $nodeHome 'node.exe'
$npm=Join-Path $nodeHome 'npm.cmd'
$n8nHome=Join-Path $runtime 'n8n'
$n8nBin=Join-Path $n8nHome 'node_modules\n8n\bin\n8n'
$python=Join-Path $runtime 'whisper\Scripts\python.exe'
$pairFile=Join-Path $root 'bridge.dpapi'
$settings=Join-Path $root 'models.json'
$cache=Join-Path $root 'whisper-models'
function FindCmd([string]$Name,[string]$Fallback=''){
 $cmd=Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1
 if($cmd){return $cmd.Source}
 if($Fallback -and (Test-Path -LiteralPath $Fallback)){return $Fallback}
 return $null
}
function Native([string]$Exe,[string[]]$ArgsList){
 & $Exe @ArgsList
 if($LASTEXITCODE -ne 0){throw "Fallo $([IO.Path]::GetFileName($Exe)) (codigo $LASTEXITCODE)."}
}
function GetOllama { FindCmd 'ollama.exe' (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe') }
function ProveLoopback([int]$Port){
 $listeners=@(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq $Port)
 if($listeners | Where-Object {$_.LocalAddress -notin @('127.0.0.1','::1')}){throw "Puerto $Port no restringido a localhost. Revisalo antes de seguir."}
 return $listeners.Count -gt 0
}
function LocalResponse([string]$Url){
 Invoke-RestMethod -Uri $Url -TimeoutSec 10 -MaximumRedirection 0
}
function Hardware {
 $system=Get-CimInstance Win32_ComputerSystem
 $os=Get-CimInstance Win32_OperatingSystem
 $disk=Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3"
 [pscustomobject]@{
 operatingSystem=$os.Caption; windowsBuild=$os.BuildNumber; architecture=$arch
 ramGiB=[math]::Round($system.TotalPhysicalMemory/1GB,1)
 cpu=@(Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors)
 gpu=@(Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion)
 disks=@($disk | ForEach-Object {[pscustomobject]@{drive=$_.DeviceID; freeGiB=[math]::Round($_.FreeSpace/1GB,1); totalGiB=[math]::Round($_.Size/1GB,1)}})
 }
}
function Installed {
 $result=[ordered]@{}
 $tools=@{Ollama=(GetOllama);n8n=(FindCmd 'n8n.cmd');Python=(FindCmd 'python.exe');Node=(FindCmd 'node.exe');Docker=(FindCmd 'docker.exe');Git=(FindCmd 'git.exe')}
 foreach($name in $tools.Keys){
   $exe=$tools[$name]
   if(-not $exe -or ($name -eq 'Python' -and $exe -like '*\Microsoft\WindowsApps\*')){$result[$name]='No detectado en PATH';continue}
   try{
    $param=if($name -eq 'Docker'){@('--version')}else{@('--version')}
    $value=& $exe @param 2>$null
    if($LASTEXITCODE -eq 0){$result[$name]=(@($value) -join ' ').Trim()}else{$result[$name]='Encontrado; version no confirmada'}
   }catch{$result[$name]='Encontrado; version no confirmada'}
 }
 $result['n8nHQ']=if(Test-Path $n8nBin){'Instalacion privada presente'}else{'Pendiente'}
 $result['NodeHQ']=if(Test-Path $node){$nodeVersion}else{'Pendiente'}
 $result['WhisperHQ']=if(Test-Path $python){'Entorno privado presente'}else{'Pendiente'}
 return $result
}
function Models {
 if(-not (Test-Path $settings)){throw 'Primero ejecuta Install para seleccionar modelos.'}
 $selection=Get-Content $settings -Raw|ConvertFrom-Json
 if($selection.llm -notin @('qwen2.5:1.5b','qwen2.5:3b','qwen2.5:7b') -or $selection.voice -notin @('tiny','base','small')){throw 'Seleccion de modelos invalida.'}
 return $selection
}
function InstallMissing {
 $h=Hardware
 $drive=[IO.Path]::GetPathRoot($root).TrimEnd('\')
 $free=@($h.disks|Where-Object drive -eq $drive)[0].freeGiB
 if($h.ramGiB -lt 7 -or $free -lt 12 -or -not $arch){throw 'Revisa el informe: se necesitan RAM, espacio y arquitectura compatibles antes de instalar.'}
 $winget=FindCmd 'winget.exe'
 if(-not $winget){throw 'Winget no encontrado. Instala las dependencias desde las paginas oficiales indicadas.'}
 if(-not (FindCmd 'git.exe')){Native $winget @('install','--id','Git.Git','--exact','--source','winget','--disable-interactivity')}
 $py=FindCmd 'py.exe' (Join-Path $env:LOCALAPPDATA 'Programs\Python\Launcher\py.exe')
 $py312=$null
 if($py){try{ $value=& $py -3.12 -c 'import sys;print(sys.executable)' 2>$null; if($LASTEXITCODE -eq 0){$py312=$value} }catch{}}
 if(-not $py312 -or -not (Test-Path -LiteralPath $py312)){
   Native $winget @('install','--id','Python.Python.3.12','--exact','--source','winget','--disable-interactivity')
   $candidate=Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'
   if(-not (Test-Path $candidate)){throw 'Python instalado o pendiente: abre PowerShell de nuevo y repite Install.'}
   $py312=$candidate
 }
 if(-not (GetOllama)){
   Native $winget @('install','--id','Ollama.Ollama','--exact','--source','winget','--disable-interactivity')
   if(-not (GetOllama)){throw 'Abre PowerShell de nuevo para detectar Ollama y repite Install.'}
 }
 if(-not (Test-Path $node)){
   $file=Join-Path $runtime ($nodeFolder+'.zip')
   $sha=@{x64='97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc';arm64='e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f'}
   try{
     Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$nodeVersion/$nodeFolder.zip" -OutFile $file
     if((Get-FileHash $file -Algorithm SHA256).Hash -ne $sha[$arch]){throw 'La suma del archivo Node.js no coincide.'}
     Expand-Archive -LiteralPath $file -DestinationPath $runtime
   }finally{if(Test-Path $file){Remove-Item -LiteralPath $file}}
 }
 $env:PATH="$nodeHome;$env:PATH"
 New-Item -ItemType Directory -Path $n8nHome -Force|Out-Null
 if(-not (Test-Path $n8nBin)){Native $npm @('install','--prefix',$n8nHome,'--save-exact','--registry=https://registry.npmjs.org','--no-fund','n8n@2.50.11')}
 if(-not (Test-Path $python)){Native $py312 @('-m','venv',(Join-Path $runtime 'whisper'))}
 Native $python @('-m','pip','--isolated','install','--index-url','https://pypi.org/simple','faster-whisper==1.2.1')
 $llm=if($h.ramGiB -ge 22 -and $free -ge 27){'qwen2.5:7b'}elseif($h.ramGiB -ge 11){'qwen2.5:3b'}else{'qwen2.5:1.5b'}
 $voice=if($h.ramGiB -ge 11){'base'}else{'tiny'}
 @{llm=$llm;voice=$voice}|ConvertTo-Json|Set-Content -LiteralPath $settings -Encoding ASCII
 Native $python @((Join-Path $PSScriptRoot 'transcribe.py'),'--cache',$cache,'--model',$voice)
 if(ProveLoopback 11434){
   $env:OLLAMA_HOST='127.0.0.1:11434';Native (GetOllama) @('pull',$llm)
 }else{Write-Host "Ollama no esta abierto. Ejecuta Ollama en otra ventana y repite Install para descargar $llm."}
}
if($Action -eq 'Audit'){
 $report=[ordered]@{hardware=(Hardware);installed=(Installed); note='No incluye contrasenas, IP, usuarios, rutas ni tokens.'}
 $report|ConvertTo-Json -Depth 7
 return
}
New-Item -ItemType Directory -Path $runtime -Force|Out-Null
switch($Action){
 'Install'{InstallMissing}
 'Ollama'{
   if(ProveLoopback 11434){LocalResponse 'http://127.0.0.1:11434/api/version';return}
   $exe=GetOllama;if(-not $exe){throw 'Instala Ollama primero.'}
   $env:OLLAMA_HOST='127.0.0.1:11434';$env:OLLAMA_MAX_LOADED_MODELS='1';$env:OLLAMA_NUM_PARALLEL='1';$env:OLLAMA_NO_CLOUD='1'
   Native $exe @('serve')
 }
 'N8n'{
   if(ProveLoopback 5678){throw 'Ya hay un servicio en 5678. No se detuvo ni reemplazo.'}
   if(-not (Test-Path $n8nBin)){throw 'Ejecuta Install primero.'}
   $env:PATH="$nodeHome;$env:PATH"
   $env:N8N_USER_FOLDER=Join-Path $root 'n8n-data'
   New-Item -ItemType Directory -Path $env:N8N_USER_FOLDER -Force|Out-Null
   $env:DB_TYPE='sqlite';$env:N8N_LISTEN_ADDRESS='127.0.0.1';$env:N8N_HOST='localhost';$env:N8N_PORT='5678';$env:N8N_PROTOCOL='http'
   $env:N8N_DIAGNOSTICS_ENABLED='false';$env:N8N_PERSONALIZATION_ENABLED='false';$env:N8N_SECURE_COOKIE='false'
   $env:N8N_BLOCK_ENV_ACCESS_IN_NODE='true';$env:N8N_PUBLIC_API_DISABLED='true'
   $env:NODES_EXCLUDE='["n8n-nodes-base.executeCommand","n8n-nodes-base.ssh","n8n-nodes-base.localFileTrigger","n8n-nodes-base.readWriteFile"]'
   Native $node @($n8nBin,'start')
 }
 'Whisper'{
   if(-not $Audio){throw 'Indica un archivo local con -Audio.'}
   $m=Models;Native $python @((Join-Path $PSScriptRoot 'transcribe.py'),'--cache',$cache,'--model',$m.voice,'--offline','--audio',$Audio)
 }
 'Pair'{
   if(Test-Path -LiteralPath $pairFile){throw 'Ya hay un enlace guardado; no se reemplazo.'}
   $bytes=New-Object byte[] 32;$rng=[Security.Cryptography.RandomNumberGenerator]::Create()
   try{$rng.GetBytes($bytes)}finally{$rng.Dispose()}
   $token=[Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
   ConvertTo-SecureString $token -AsPlainText -Force|ConvertFrom-SecureString|Set-Content -LiteralPath $pairFile -Encoding ASCII
   $digest=[Security.Cryptography.SHA256]::Create()
   try{$hash=([BitConverter]::ToString($digest.ComputeHash([Text.Encoding]::ASCII.GetBytes($token)))).Replace('-','').ToLowerInvariant()}finally{$digest.Dispose()}
   Write-Host "Configura SOLO este hash en Render como HQ_BRIDGE_TOKEN_SHA256: $hash"
 }
 'Bridge'{
   if(-not (ProveLoopback 11434)){throw 'Ollama no esta listo en localhost.'}
   if(-not (Test-Path $pairFile)){throw 'Primero usa Pair y habilita el hash correspondiente en Central.'}
   $secret=Get-Content $pairFile -Raw|ConvertTo-SecureString
   $handle=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
   try{
     $env:HQ_BRIDGE_TOKEN=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($handle)
     $env:HQ_LOCAL_MODEL=(Models).llm
     Native $node @((Join-Path $PSScriptRoot 'worker.mjs'))
   }finally{
     Remove-Item Env:HQ_BRIDGE_TOKEN -ErrorAction SilentlyContinue
     [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($handle)
   }
 }
 'Smoke'{
   $model=Models;$checks=[ordered]@{}
   try{if(-not (ProveLoopback 5678)){throw 'n8n detenido'};$null=LocalResponse 'http://127.0.0.1:5678/healthz';$checks.n8n='HTTP local responde'}catch{$checks.n8n='No verificado; revisa puerto y consola'}
   try{
     if(-not (ProveLoopback 11434)){throw 'Ollama detenido'}
     $payload=@{model=$model.llm;prompt='Responde solo con la palabra listo.';stream=$false;keep_alive=0;options=@{num_ctx=1024;num_predict=20}}|ConvertTo-Json -Depth 4
     $answer=Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/generate' -Method Post -ContentType 'application/json' -Body $payload -TimeoutSec 75 -MaximumRedirection 0
     if(-not $answer.done -or -not $answer.response){throw 'Respuesta vacia'}
     $checks.ollama='Inferencia local respondio'
   }catch{$checks.ollama='No verificado; revisa modelo y consola'}
   try{
     $params=@((Join-Path $PSScriptRoot 'transcribe.py'),'--cache',$cache,'--model',$model.voice,'--offline')
     $expectAudio=[bool]$Audio
     if($expectAudio){$params+=@('--audio',$Audio)}
     $voice=& $python @params
     if($LASTEXITCODE -ne 0 -or -not ("$voice".Trim())){throw 'Sin resultado'}
     $checks.whisper=if($expectAudio){'Transcripcion local no vacia'}else{'Modelo local cargado; falta validar un audio'}
   }catch{$checks.whisper='No verificado; revisa modelo y entorno privado'}
   $checks|ConvertTo-Json
 }
}
