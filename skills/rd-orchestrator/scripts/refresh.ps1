# Run after loading the orca-cli guide. Read-only Orca traffic.
param([Parameter(Mandatory)][string]$Orca,[string]$Manager="研发总负责人")
$ErrorActionPreference='Stop'
$OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$rd=Join-Path $PSScriptRoot 'rd.cjs'
$seen=@{}
$cursor=$null
do {
  $query=@("bot","item","list","--bot",$Manager,"--all","--limit","100","--json","--environment","local")
  if ($cursor) {$query+=@('--cursor',$cursor)}
  $response=(& $Orca @query | ConvertFrom-Json)
  if (!$response.ok -or $response.result.botName -ne $Manager){throw "Orca item list failed: $($response.error.message)"}
  $rows=$response.result
  $rows | ConvertTo-Json -Compress -Depth 20 | node $rd import-native
  if ($LASTEXITCODE) {throw 'Orca item sync failed'}
  $cursor=$rows.nextCursor
  if(!$cursor){$cursor=$rows.cursor}
  if($cursor -and $seen.ContainsKey($cursor)){throw "Orca cursor repeated"}
  if($cursor){$seen[$cursor]=$true}
}while ($cursor)
node $rd pending
if($LASTEXITCODE){throw 'pending check failed'}
