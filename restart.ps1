# Startet den Entwicklungsserver neu. Beendet NUR Next.js-Prozesse dieses Projekts, nie fremde Prozesse auf Port 3000/3001.
$projekt = (Get-Location).Path
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like "*$projekt*" -and $_.CommandLine -like "*next*" } |
  ForEach-Object { Write-Host "Beende eigenen Next-Prozess $($_.ProcessId)"; Stop-Process -Id $_.ProcessId -Force }
Remove-Item -Recurse -Force .next -ErrorAction SilentlyContinue
npm run dev   # lauscht nur auf 127.0.0.1
