# Build, upload secrets from ..\.env / .env / .dev.vars, and deploy SafeBlog Console to Cloudflare Workers.
# Run from the console root directory AFTER `npx wrangler login`.

$ErrorActionPreference = 'Stop'

$envFiles = @('..\.env', '.env', '.dev.vars') | Where-Object { Test-Path $_ }
if ($envFiles.Count -eq 0) {
    Write-Host 'No .env or .dev.vars file found. Copy .env.example to .env first.' -ForegroundColor Red
    exit 1
}

$secrets = @{}
foreach ($file in $envFiles) {
    foreach ($line in Get-Content $file) {
        $t = $line.Trim()
        if (-not $t -or $t.StartsWith('#')) { continue }
        $i = $t.IndexOf('=')
        if ($i -gt 0) {
            $secrets[$t.Substring(0, $i)] = $t.Substring($i + 1)
        }
    }
}

if (-not $secrets.ContainsKey('BACKEND_NODES') -or [string]::IsNullOrWhiteSpace($secrets['BACKEND_NODES'])) {
    $secrets['BACKEND_NODES'] = 'https://safeblog-be.himanshu-codeyogi.workers.dev,https://safeblog-be.wearepartnerha.workers.dev,https://safeblog-be.aaryankumar13084.workers.dev,https://safeblog-be.codeyogiai.workers.dev,https://safeblog-be.aipenthar.workers.dev,https://safeblog-be.krishna-codeyogi.workers.dev'
}

Write-Host 'Building Astro Cloudflare bundle...' -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host 'Deploying Worker...' -ForegroundColor Cyan
npx wrangler deploy
if ($LASTEXITCODE -ne 0) { exit 1 }

$wanted = @('MONGODB_URI', 'JWT_SECRET', 'GOOGLE_CLIENT_ID', 'GIPHY_API_KEY', 'BACKEND_NODES', 'CONSOLE_ADMIN_PASSWORD')
foreach ($name in $wanted) {
    if (-not $secrets.ContainsKey($name) -or [string]::IsNullOrWhiteSpace($secrets[$name])) {
        Write-Host "SKIP  $name" -ForegroundColor Yellow
        continue
    }
    $secrets[$name] | npx wrangler secret put $name 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "OK    $name" -ForegroundColor Green
    } else {
        Write-Host "FAIL  $name" -ForegroundColor Red
        exit 1
    }
}

Write-Host ''
Write-Host 'Deployed SafeBlog Console to Cloudflare Workers!' -ForegroundColor Green
