# Кладёт ключ приложения Alchemy на сервер baleen (раздел Tokens на /admin/wallets).
# Ключ вводится скрытно, проверяется одним запросом и передаётся по ssh; на экран не выводится.
# Запуск: & .\deploy\set-alchemy-key.ps1
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$secure = Read-Host "Вставьте ключ Alchemy и нажмите Enter (символы не показываются)" -AsSecureString
$key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)).Trim()
if ($key -notmatch '^[A-Za-z0-9_-]{16,80}$') { Write-Host "Это не похоже на ключ: нужны только буквы, цифры, - и _. Ничего не записано." -ForegroundColor Red; return }

Write-Host "Проверяю ключ..."
$body = '{"addresses":[{"address":"0x0000000000000000000000000000000000000001","networks":["robinhood-mainnet","elysium-mainnet"]}],"withMetadata":true,"withPrices":false}'
try { $null = Invoke-RestMethod -Method Post -Uri "https://api.g.alchemy.com/data/v1/$key/assets/tokens/by-address" -ContentType "application/json" -Body $body -TimeoutSec 30 }
catch { $code = $_.Exception.Response.StatusCode.value__; Write-Host "Alchemy не принял запрос (код $code). Ничего не записано." -ForegroundColor Red; return }
Write-Host "Ключ работает." -ForegroundColor Green

Write-Host "Записываю на сервер..."
"ALCHEMY_API_KEY=$key" | ssh baleen 'umask 077; tr -d ''\r'' > /etc/baleen/alchemy.env && mkdir -p /etc/systemd/system/baleen-test.service.d && printf ''[Service]\nEnvironmentFile=-/etc/baleen/alchemy.env\n'' > /etc/systemd/system/baleen-test.service.d/alchemy.conf && chmod 644 /etc/systemd/system/baleen-test.service.d/alchemy.conf && systemctl daemon-reload'
if ($LASTEXITCODE -ne 0) { Write-Host "На сервер записать не удалось (ssh вернул $LASTEXITCODE)." -ForegroundColor Red; return }
Write-Host "Сервер: ключ в /etc/baleen/alchemy.env. Служба подхватит его при перезапуске во время выкладки." -ForegroundColor Green

if ((Read-Host "Сохранить копию на этом компьютере для локальной проверки? (y/n)") -eq "y") {
  $dir = Join-Path $HOME ".config\baleen"
  $null = New-Item -ItemType Directory -Force $dir
  Set-Content -Path (Join-Path $dir "alchemy.env") -Value "ALCHEMY_API_KEY=$key" -Encoding ascii
  Write-Host "Локально: $dir\alchemy.env"
}
$key = $null
