# Push and release — Smart ResCafe

Everything here is committed already: one commit on `main` with the source, the build
config, `.github/workflows/release.yml`, and `BUILD.md`. `node_modules`, `dist`, `data`,
`shots` and `vendor/vendor-private.pem` are excluded on purpose.

Run these where you have write access to the account that owns PharmaDesk and SwiftPOS.

## 1. Create the private repo and push main

```bash
cd smartrescafe
git remote add origin https://github.com/Omarmohammed05/smartrescafe.git
gh repo create Omarmohammed05/smartrescafe --private --source=. --remote=origin --push
# or, without gh:
#   git remote add origin https://github.com/Omarmohammed05/smartrescafe.git
#   git push -u origin main
```

The commit is already there; do not re-init.

## 2. Tag v0.1.0 and let the runners build

```bash
git tag v0.1.0
git push origin v0.1.0
```

That fires `.github/workflows/release.yml`:

| runner | output |
| --- | --- |
| macos-latest | `SmartResCafe-0.1.0-arm64.dmg`, `SmartResCafe-0.1.0-x64.dmg` |
| windows-latest | `SmartResCafe-Setup-0.1.0.exe` |
| ubuntu-latest | `SmartResCafe-0.1.0.AppImage`, `smartrescafe_0.1.0_amd64.deb` |

The `publish` job attaches all of them to the GitHub release for the tag. Each job runs
`npm test` first, and sets `CSC_IDENTITY_AUTO_DISCOVERY: false` so the unsigned macOS
build does not fail hunting for a certificate.

You can also run it by hand without a tag: Actions → release → Run workflow (artifacts
land on the run page instead of a release).

## 3. The link to give Omar

`https://github.com/Omarmohammed05/smartrescafe/releases/latest`

Put this line next to the macOS download, the same as his other two apps:

> macOS will say the app is damaged the first time. It is not signed. Fix:
> `xattr -dr com.apple.quarantine "/Applications/Smart ResCafe.app"`
> (or right-click the app → Open).

## Notes

- The build needs no secrets. The app carries only the public licence key
  (`app/core/vendor-pub.pem`); the signing key stays off GitHub.
- If `npm ci` complains on a runner, the workflow already falls back to `npm install`.
- Native module: `electron-builder` rebuilds `better-sqlite3` per platform and per arch
  on the runner, so never copy a built `node_modules` between machines.
- Data lives in the user's app-data folder, not inside the app bundle:
  macOS `~/Library/Application Support/Smart ResCafe/data`,
  Windows `%APPDATA%\Smart ResCafe\data`.
