#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || ! -f "$1" ]]; then
  echo 'Expected exactly one built DMG' >&2
  exit 1
fi

arch=$(node -p 'process.arch')
case "${EXPECTED_MAC_ARCH:-$arch}" in
  arm64) cpu=arm64 ;;
  x64) cpu=x86_64 ;;
  *) echo 'Unsupported Mac architecture' >&2; exit 1 ;;
esac
if [[ "$arch" != "${EXPECTED_MAC_ARCH:-$arch}" || "$(uname -m)" != "$cpu" || "$(sysctl -in sysctl.proc_translated)" == 1 ]]; then
  echo 'Expected a native Mac runner matching the requested DMG architecture' >&2
  exit 1
fi

work_dir=$(mktemp -d)
mount_dir="$work_dir/mount"
mounted=false
app_pid=
cleanup() {
  if [[ -n "$app_pid" ]]; then
    kill "$app_pid" 2>/dev/null || true
    wait "$app_pid" 2>/dev/null || true
  fi
  if [[ "$mounted" == true ]]; then
    hdiutil detach "$mount_dir" || return
  fi
  rm -rf -- "$work_dir"
}
trap cleanup EXIT
mkdir "$mount_dir"
hdiutil attach -readonly -nobrowse -mountpoint "$mount_dir" "$1"
mounted=true

apps=("$mount_dir"/*.app)
if [[ ${#apps[@]} -ne 1 || ! -d "${apps[0]}" ]]; then
  echo 'Expected exactly one application in the DMG' >&2
  exit 1
fi
app="$work_dir/${apps[0]##*/}"
ditto "${apps[0]}" "$app"
hdiutil detach "$mount_dir"
mounted=false

codesign --verify --deep --strict --verbose=2 "$app"
executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
lipo "$app/Contents/MacOS/$executable" -verify_arch "$(uname -m)"
core="$app/Contents/Resources/workbench-core/codex"
test -x "$core"
lipo "$core" -verify_arch "$(uname -m)"
node scripts/workbench/check-packed.mjs "$app/Contents/Resources/app.asar" "darwin-$arch"
"$core" --version
touch "$work_dir/launch.log"
"$app/Contents/MacOS/$executable" --enable-logging=stderr --user-data-dir="$work_dir/profile" >"$work_dir/launch.log" 2>&1 &
app_pid=$!

sleep 8
if ! kill -0 "$app_pid" 2>/dev/null; then
  cat "$work_dir/launch.log" >&2
  reports="$HOME/Library/Logs/DiagnosticReports"
  if [[ -d "$reports" ]]; then
    find "$reports" -maxdepth 1 -name '*.ips' -newer "$work_dir" -exec head -c 16000 {} \; >&2
  fi
  echo 'The packaged macOS app exited during startup' >&2
  exit 1
fi
echo 'The installed app stayed running through startup'
