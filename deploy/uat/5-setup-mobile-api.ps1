# One-time AWS setup for the mobile API's CI/CD on UAT (run from your PC, signed in with `aws login`):
#   1. lets the deploy role apex-hrms-uat-api-deploy upload under mobile-api/ and run HRMS-DeployMobileApi
#   2. creates (or updates) the SSM document HRMS-DeployMobileApi
#   3. on Core-UAT-API: setup-mobile-api.sh (service, env file with a new signing key, the shared announcement and
#      employee photo folders in hrms.env, deploy script)
#   4. on Core-UAT-API: nginx-mobile-api.py (/api/v1/ -> the mobile API)
# Safe to run again. After it, a push to uat_deploy_ui that changes mobile-api/ deploys the mobile API.
$ErrorActionPreference = 'Stop'
$aws = 'C:\Program Files\Amazon\AWSCLIV2\aws.exe'
$region = 'ap-southeast-1'
$instance = 'i-05c31f0b585a64cef'
$server = Join-Path $PSScriptRoot 'server'

function Invoke-Aws { & $aws @args; if ($LASTEXITCODE -ne 0) { throw "aws $($args[0]) $($args[1]) failed" } }

Write-Host '== Identity'
Invoke-Aws sts get-caller-identity --query Arn --output text

Write-Host '== 1. Deploy role policy'
Invoke-Aws iam put-role-policy --role-name apex-hrms-uat-api-deploy --policy-name uat-api-artifacts-ssm `
    --policy-document "file://$server\iam-uat-api-deploy-policy.json"

Write-Host '== 2. SSM document HRMS-DeployMobileApi'
$doc = "file://$server\ssm-document-HRMS-DeployMobileApi.json"
# The checks below answer through the exit code; PowerShell 5.1 would stop on their stderr.
$ErrorActionPreference = 'Continue'
& $aws ssm describe-document --region $region --name HRMS-DeployMobileApi --query Document.Name --output text 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) {
    & $aws ssm update-document --region $region --name HRMS-DeployMobileApi --content $doc --document-format JSON `
        --document-version '$LATEST' --query DocumentDescription.LatestVersion --output text 2>$null
    if ($LASTEXITCODE -eq 0) {
        $latest = & $aws ssm describe-document --region $region --name HRMS-DeployMobileApi --query Document.LatestVersion --output text
        Invoke-Aws ssm update-document-default-version --region $region --name HRMS-DeployMobileApi --document-version $latest | Out-Null
    } else { Write-Host '   (unchanged)' }
} else {
    Invoke-Aws ssm create-document --region $region --name HRMS-DeployMobileApi --document-type Command `
        --document-format JSON --content $doc --query DocumentDescription.Status --output text
}

Write-Host '== 3-4. Server setup and nginx'
$files = @('setup-mobile-api.sh', 'hrms-deploy-mobile-api', 'nginx-mobile-api.py')
$commands = @('set -euo pipefail', 'd=$(mktemp -d /root/hrms-mobile-setup.XXXXXX)')
foreach ($f in $files) {
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $server $f)))
    $commands += "echo '$b64' | base64 -d | tr -d '\r' > `"`$d/$f`""
}
$commands += 'bash "$d/setup-mobile-api.sh"', 'python3 "$d/nginx-mobile-api.py"', 'rm -rf "$d"'
$params = Join-Path $env:TEMP 'hrms-mobile-setup.json'
@{ commands = $commands } | ConvertTo-Json -Depth 3 | Set-Content -Encoding ascii $params
$id = & $aws ssm send-command --region $region --instance-ids $instance --document-name AWS-RunShellScript `
    --comment 'mobile API setup' --parameters "file://$params" --query Command.CommandId --output text
if ($LASTEXITCODE -ne 0 -or -not $id) { throw 'ssm send-command failed' }
Remove-Item -LiteralPath $params -ErrorAction SilentlyContinue
do {
    Start-Sleep 5
    $status = & $aws ssm get-command-invocation --region $region --command-id $id --instance-id $instance --query Status --output text 2>$null
} while ($status -in @('Pending', 'InProgress', 'Delayed', $null, ''))
& $aws ssm get-command-invocation --region $region --command-id $id --instance-id $instance `
    --query '[StandardOutputContent,StandardErrorContent]' --output text
Write-Host "Status: $status"
if ($status -ne 'Success') { exit 1 }
Write-Host 'Done. Push to uat_deploy_ui (mobile-api/ changes) or run the "Deploy UAT Mobile API" workflow by hand.'
