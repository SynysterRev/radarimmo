# Installe une tâche Windows qui lance le radar toutes les 2 heures (et rattrape au réveil du PC).
# Usage : clic droit > "Exécuter avec PowerShell", ou :  powershell -ExecutionPolicy Bypass -File .\installer-tache.ps1
# Pour désinstaller : Unregister-ScheduledTask -TaskName "Radar Immo" -Confirm:$false

$dossier = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = (Get-Command node -ErrorAction Stop).Source

$action = New-ScheduledTaskAction -Execute "cmd.exe" `
  -Argument "/c `"`"$node`" src\run.js >> data\journal.txt 2>&1`"" -WorkingDirectory $dossier
$declencheur = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddHours(7) `
  -RepetitionInterval (New-TimeSpan -Hours 2)
$reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20)

Register-ScheduledTask -TaskName "Radar Immo" -Action $action -Trigger $declencheur -Settings $reglages `
  -Description "Cherche les nouvelles maisons et envoie les alertes" -Force | Out-Null

Write-Host "OK : le radar tournera toutes les 2 heures depuis $dossier" -ForegroundColor Green
