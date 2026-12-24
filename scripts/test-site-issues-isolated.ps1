param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
$previous = @{}
$container = $null
try {
    if (-not $SkipBuild) {
        pnpm.cmd demo:build
        if ($LASTEXITCODE) { throw 'Backend build failed' }
    }
    $password = [guid]::NewGuid().ToString('N')
    $container = docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_USER=pbl6 -e "POSTGRES_PASSWORD=$password" postgres:17-alpine
    if ($LASTEXITCODE -or $container -notmatch '^[a-f0-9]{64}$') { throw 'PostgreSQL startup failed' }
    $port = (docker port $container 5432/tcp).Split(':')[-1]
    for ($i = 0; $i -lt 60; $i++) {
        docker exec $container pg_isready -h 127.0.0.1 -U pbl6 -q
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Seconds 1
    }
    if ($i -eq 60) { throw 'PostgreSQL timeout' }
    Get-Content infrastructure/postgres/dev-databases.sql | Select-String '^SELECT .*_test_db' | ForEach-Object { $_.Line } | docker exec -i $container psql -U pbl6 -v ON_ERROR_STOP=1
    if ($LASTEXITCODE) { throw 'Test database setup failed' }
    foreach ($service in 'identity','organization','asset','maintenance','workorder','service_request','inventory','notification') {
        $key = $service.ToUpperInvariant() + '_TEST_DATABASE_URL'
        $previous[$key] = [Environment]::GetEnvironmentVariable($key)
        [Environment]::SetEnvironmentVariable($key, "postgresql://pbl6:$password@127.0.0.1:$port/$($service)_test_db")
    }
    node scripts/test-branch-service-management.cjs --site-issues
    if ($LASTEXITCODE) { throw 'Site issues test failed' }
} finally {
    foreach ($key in $previous.Keys) { [Environment]::SetEnvironmentVariable($key, $previous[$key]) }
    if ($container -match '^[a-f0-9]{64}$') { docker stop $container | Out-Null }
    Pop-Location
}
