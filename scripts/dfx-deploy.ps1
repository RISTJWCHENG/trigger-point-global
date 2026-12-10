# Windows cannot run the replica. Use WSL, from the repo directory:
#   wsl -e bash -lc "./scripts/dfx-deploy.sh"
#   wsl -e bash -lc "./scripts/force-shard.sh"
Write-Error "dfx start needs WSL. Open a WSL shell in this repo and run ./scripts/dfx-deploy.sh"
exit 1
