#!/usr/bin/env bash
set -euo pipefail
[[ $(uname -s) == Darwin && ${GITHUB_ACTIONS:-} == true ]]
arch=$(node -p process.arch)
[[ "$arch" == "$EXPECTED_MAC_ARCH" ]]
case "$arch" in
  arm64) cpu=arm64 ;;
  x64) cpu=x86_64 ;;
  *) exit 1 ;;
esac
[[ $(uname -m) == "$cpu" && $(sysctl -in sysctl.proc_translated) != 1 ]]
root=$(mktemp -d "$RUNNER_TEMP/p09.XXXXXXXX")
mkdir "$root/mount"
stage() (
  cd "$1"
  images=(release/*.dmg)
  [[ ${#images[@]} == 1 && -f "${images[0]}" ]]
  hdiutil attach -readonly -nobrowse -mountpoint "$root/mount" "${images[0]}"
  trap 'hdiutil detach "$root/mount"' EXIT
  apps=("$root/mount/"*.app)
  [[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
  app="$root/$2.app"
  ditto "${apps[0]}" "$app"
  codesign --verify --deep --strict "$app"
  bin=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
  lipo "$app/Contents/MacOS/$bin" -verify_arch "$cpu"
  core="$app/Contents/Resources/workbench-core/codex"
  lipo "$core" -verify_arch "$cpu"
  node scripts/workbench/check-packed.mjs "$app/Contents/Resources/app.asar" "darwin-$arch"
  "$core" --version
  printf '%s' "$bin" > "$root/$2.name"
)
stage previous installed
stage . candidate
cmp "$root/installed.name" "$root/candidate.name"
export WORKBENCH_MAC_STAGE="$root"
export WORKBENCH_PREVIOUS_APP="$root/installed.app"
export WORKBENCH_PACKED_EXE="$root/installed.app/Contents/MacOS/$(cat "$root/installed.name")"
npx --no-install playwright test e2e/workbench/upgrade-profile.spec.ts --workers=1 --reporter=github
