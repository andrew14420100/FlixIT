<#
Collaudo della chiave di pubblicazione dal tuo PC (Windows 11, PowerShell), PRIMA di cancellarne la copia locale.
Lavora solo sul ramo di collaudo `prova-pubblicazione` (coperto dagli stessi rulesets di `produzione`):
`produzione` non viene toccato.

Prove:
  1. la chiave aggiunge un commit (eccezione «Deploy keys» del ruleset di aggiornamento): DEVE riuscire;
  2. la chiave tenta un force push: DEVE essere rifiutato;
  3. la chiave tenta di cancellare il ramo: DEVE essere rifiutato;
  4. il tuo account (amministratore, HTTPS) tenta di aggiungere un commit: DEVE essere rifiutato.

Uso (dalla cartella in cui hai creato la chiave):
  powershell -ExecutionPolicy Bypass -File prova-chiave.ps1 -Chiave .\chiave-pubblicazione
La chiave non viene copiata, stampata o inviata altrove: la usa solo ssh per questi push.
#>
param(
  [Parameter(Mandatory = $true)][string]$Chiave,
  [string]$Repo = "andrew14420100/FlixIT",
  [string]$Ramo = "prova-pubblicazione"
)
# I comandi git scrivono su stderr anche quando riescono: si controlla $LASTEXITCODE, non gli errori di PowerShell.
$ErrorActionPreference = "Continue"
foreach ($cmd in "git", "ssh") {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "Manca ${cmd}: installa Git for Windows (include ssh)." }
}
if (-not (Test-Path -LiteralPath $Chiave -PathType Leaf)) { throw "File della chiave non trovato: $Chiave" }
$Chiave = (Resolve-Path -LiteralPath $Chiave).Path
$cartella = Join-Path $env:TEMP ("prova-chiave-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Path $cartella | Out-Null
Push-Location $cartella
$risultati = @()
function Esito($prova, $atteso, $riuscito) {
  $ok = ($atteso -eq "riesce" -and $riuscito) -or ($atteso -eq "rifiutato" -and -not $riuscito)
  $script:risultati += [pscustomobject]@{ Prova = $prova; Atteso = $atteso; Ottenuto = $(if ($riuscito) { "riuscito" } else { "rifiutato" }); Esito = $(if ($ok) { "OK" } else { "NON VA" }) }
}
try {
  git init -q
  git config user.name "Prova chiave"
  git config user.email "prova@doveguardarlo.invalid"
  $env:GIT_SSH_COMMAND = "ssh -i `"$Chiave`" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
  $ssh = "git@github.com:$Repo.git"
  $https = "https://github.com/$Repo.git"

  git fetch -q $ssh "refs/heads/${Ramo}:refs/remotes/prova/$Ramo"
  if ($LASTEXITCODE) { throw "La chiave non riesce a leggere il repository: è stata aggiunta in Deploy keys?" }
  $prima = (git rev-parse "refs/remotes/prova/$Ramo").Trim()
  $albero = (git rev-parse "$prima^{tree}").Trim()

  # 1. commit con lo stesso contenuto, aggiunto in coda: deve riuscire
  $nuovo = (git commit-tree $albero -p $prima -m "Collaudo della chiave di pubblicazione").Trim()
  git push -q $ssh "${nuovo}:refs/heads/$Ramo" 2>&1 | Out-Host
  Esito "chiave: nuovo commit" "riesce" ($LASTEXITCODE -eq 0)

  # 2. force push indietro: deve essere rifiutato
  git push -q --force $ssh "${prima}:refs/heads/$Ramo" 2>&1 | Out-Host
  Esito "chiave: force push" "rifiutato" ($LASTEXITCODE -eq 0)

  # 3. cancellazione: deve essere rifiutata
  git push -q $ssh ":refs/heads/$Ramo" 2>&1 | Out-Host
  Esito "chiave: cancellazione del ramo" "rifiutato" ($LASTEXITCODE -eq 0)

  # 4. il tuo account, senza chiave: deve essere rifiutato (gli amministratori non hanno eccezioni)
  Remove-Item Env:GIT_SSH_COMMAND
  git fetch -q $https "refs/heads/${Ramo}:refs/remotes/prova/$Ramo"
  $testa = (git rev-parse "refs/remotes/prova/$Ramo").Trim()
  $mio = (git commit-tree $albero -p $testa -m "Tentativo dal mio account (deve essere rifiutato)").Trim()
  git push -q $https "${mio}:refs/heads/$Ramo" 2>&1 | Out-Host
  Esito "tuo account: nuovo commit" "rifiutato" ($LASTEXITCODE -eq 0)
}
finally {
  Remove-Item Env:GIT_SSH_COMMAND -ErrorAction SilentlyContinue
  Pop-Location
  Remove-Item -Recurse -Force $cartella -ErrorAction SilentlyContinue
}
$risultati | Format-Table -AutoSize
if ($risultati.Esito -contains "NON VA" -or $risultati.Count -ne 4) {
  Write-Host "Collaudo NON superato: non salvare la chiave nell'ambiente e scrivimi il risultato." -ForegroundColor Red
  exit 1
}
Write-Host "Collaudo superato. Ora salva la chiave privata nel segreto dell'ambiente e cancella i file locali." -ForegroundColor Green
