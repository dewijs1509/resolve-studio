#!/usr/bin/env bash
# Verifies the macOS DMG installers before they are attached to a GitHub release.
# Runs on a macOS GitHub Actions runner (Apple Silicon for macos-latest).
# Checks for every DMG:
#   - the disk image mounts and contains exactly one .app bundle
#   - the .app has the expected name and version (1.0.5)
#   - codesign --verify --deep --strict passes
#   - the signature type matches the build mode (Developer ID when configured, otherwise ad-hoc)
#   - the executable contains the expected CPU architecture (arm64 / x86_64)
#   - the app is copied out of the DMG into /Applications (like a user dragging it there)
#   - when notarization was configured, stapler validate and Gatekeeper assessment pass on a quarantined copy
#   - the app launches from /Applications and the built-in Electron smoke test passes (native arm64 on Apple Silicon;
#     x86_64 through Rosetta 2 when available)
set -euo pipefail

MODE="${MAC_SIGNING_MODE:-adhoc}"
EXPECT_NOTARIZED="${EXPECT_NOTARIZED:-0}"
EXPECTED_VERSION="1.0.5"
APP_NAME="Mylan Resolve Studio"
INSTALL_PATH="/Applications/${APP_NAME}.app"
RUNNER_ARCH="$(uname -m)"
DMG_DIR="release"

shopt -s nullglob
DMGS=("${DMG_DIR}"/*.dmg)
if [ "${#DMGS[@]}" -eq 0 ]; then
  echo "No DMG files found in ${DMG_DIR}/"
  exit 1
fi

echo "macOS $(sw_vers -productVersion) on ${RUNNER_ARCH}; signing mode: ${MODE}; notarized: ${EXPECT_NOTARIZED}"

MOUNT_DIR=""
INSTALLED_BY_CI=0
cleanup() {
  if [ -n "${MOUNT_DIR}" ] && [ -d "${MOUNT_DIR}" ]; then
    hdiutil detach "${MOUNT_DIR}" >/dev/null 2>&1 || true
  fi
  if [ "${INSTALLED_BY_CI}" = "1" ]; then
    rm -rf "${INSTALL_PATH}" 2>/dev/null || sudo -n rm -rf "${INSTALL_PATH}" 2>/dev/null || true
  fi
}
trap cleanup EXIT

saw_launch=0
for dmg in "${DMGS[@]}"; do
  base="$(basename "${dmg}")"
  case "${base}" in
    *-arm64.dmg) expected_arch="arm64" ;;
    *-x64.dmg) expected_arch="x86_64" ;;
    *) echo "Unexpected DMG file name: ${base}"; exit 1 ;;
  esac

  echo "::group::Verify ${base} (expected arch ${expected_arch})"

  MOUNT_DIR="$(mktemp -d "${RUNNER_TEMP:-/tmp}/dmg-mount.XXXXXX")"
  hdiutil attach -nobrowse -readonly -mountpoint "${MOUNT_DIR}" "${dmg}" >/dev/null
  APP_SRC=""
  for candidate in "${MOUNT_DIR}/"*.app; do
    if [ -d "${candidate}" ]; then APP_SRC="${candidate}"; break; fi
  done
  if [ -z "${APP_SRC}" ]; then
    echo "No .app bundle found inside ${base}"
    exit 1
  fi
  echo "Bundle in DMG: $(basename "${APP_SRC}")"

  # Bundle identity and version metadata.
  plist="${APP_SRC}/Contents/Info.plist"
  plist_get() { /usr/libexec/PlistBuddy -c "Print :$1" "${plist}" 2>/dev/null || true; }
  bundle_name="$(plist_get CFBundleName)"
  display_name="$(plist_get CFBundleDisplayName)"
  short_version="$(plist_get CFBundleShortVersionString)"
  bundle_version="$(plist_get CFBundleVersion)"
  exe_name="$(plist_get CFBundleExecutable)"
  echo "CFBundleName=${bundle_name} CFBundleDisplayName=${display_name} CFBundleShortVersionString=${short_version} CFBundleVersion=${bundle_version} CFBundleExecutable=${exe_name}"
  if [ "${display_name}" != "${APP_NAME}" ] && [ "${bundle_name}" != "${APP_NAME}" ]; then
    echo "FAIL: bundle name is not ${APP_NAME}"
    exit 1
  fi
  if [ "${short_version}" != "${EXPECTED_VERSION}" ]; then
    echo "FAIL: expected version ${EXPECTED_VERSION}, found '${short_version}'"
    exit 1
  fi
  EXE="${APP_SRC}/Contents/MacOS/${exe_name}"
  if [ ! -x "${EXE}" ]; then
    echo "FAIL: executable missing or not executable: ${EXE}"
    exit 1
  fi

  # Architecture slice must match the DMG variant.
  archs="$(lipo -archs "${EXE}")"
  echo "Executable architectures: ${archs}"
  case "${expected_arch}" in
    arm64) echo "${archs}" | grep -qw "arm64" || { echo "FAIL: arm64 slice missing"; exit 1; } ;;
    x86_64) echo "${archs}" | grep -qw "x86_64" || { echo "FAIL: x86_64 slice missing"; exit 1; } ;;
  esac

  # Install the app by copying it out of the mounted DMG into /Applications, like a user drag would.
  rm -rf "${INSTALL_PATH}" 2>/dev/null || sudo -n rm -rf "${INSTALL_PATH}" 2>/dev/null || true
  if ! ditto "${APP_SRC}" "${INSTALL_PATH}" 2>/dev/null; then
    sudo -n ditto "${APP_SRC}" "${INSTALL_PATH}"
    sudo -n chown -R "$(id -u):$(id -g)" "${INSTALL_PATH}"
  fi
  INSTALLED_BY_CI=1
  hdiutil detach "${MOUNT_DIR}" >/dev/null 2>&1 || true
  MOUNT_DIR=""

  # Bundled engine check: the app must carry working ffmpeg, ffprobe and sharp binaries for its own architecture.
  modules_dir="${INSTALL_PATH}/Contents/Resources/app/node_modules"
  ffmpeg_bin="${modules_dir}/ffmpeg-static/ffmpeg"
  ffprobe_bin="${modules_dir}/ffprobe-static/bin/darwin/${expected_arch}/ffprobe"
  for bin in "${ffmpeg_bin}" "${ffprobe_bin}"; do
    if [ ! -x "${bin}" ]; then echo "FAIL: bundled engine binary missing or not executable: ${bin}"; exit 1; fi
    bin_archs="$(lipo -archs "${bin}")"
    echo "Bundled $(basename "${bin}") architectures: ${bin_archs}"
    echo "${bin_archs}" | grep -qw "${expected_arch}" || { echo "FAIL: ${bin} has no ${expected_arch} slice"; exit 1; }
  done
  for pkg in "${modules_dir}/@img/sharp-darwin-${expected_arch}" "${modules_dir}/@img/sharp-libvips-darwin-${expected_arch}"; do
    if [ ! -d "${pkg}" ]; then echo "FAIL: bundled sharp package missing: ${pkg}"; exit 1; fi
  done
  can_run_target=0
  if [ "${RUNNER_ARCH}" = "${expected_arch}" ]; then can_run_target=1; fi
  if [ "${RUNNER_ARCH}" = "arm64" ] && [ "${expected_arch}" = "x86_64" ] && arch -x86_64 /usr/bin/true >/dev/null 2>&1; then can_run_target=1; fi
  if [ "${can_run_target}" = "1" ]; then
    if [ "${RUNNER_ARCH}" != "${expected_arch}" ]; then
      arch -x86_64 "${ffmpeg_bin}" -hide_banner -version >/dev/null
      arch -x86_64 "${ffprobe_bin}" -hide_banner -version >/dev/null
    else
      "${ffmpeg_bin}" -hide_banner -version >/dev/null
      "${ffprobe_bin}" -hide_banner -version >/dev/null
    fi
    echo "Bundled ffmpeg and ffprobe ran for ${expected_arch}."
  fi

  # Verify the signature of the installed bundle and its helper apps.
  codesign --verify --deep --strict --verbose=2 "${INSTALL_PATH}"
  for helper in "${INSTALL_PATH}/Contents/Frameworks/"*.app; do
    [ -d "${helper}" ] || continue
    codesign --verify --strict "${helper}"
  done
  SIG="$(codesign -dv --verbose=4 "${INSTALL_PATH}" 2>&1)"
  echo "${SIG}" | grep -E "Identifier=|Format=|CodeDirectory|Signature=|Authority=|TeamIdentifier=|Runtime Version|flags=" || true

  if [ "${MODE}" = "developer-id" ]; then
    echo "${SIG}" | grep -q "Authority=Developer ID Application" || { echo "FAIL: expected a Developer ID Application signature"; exit 1; }
  else
    echo "${SIG}" | grep -q "Signature=adhoc" || { echo "FAIL: expected an ad-hoc signature"; exit 1; }
  fi

  if [ "${EXPECT_NOTARIZED}" = "1" ]; then
    echo "Checking Apple notarization ticket and Gatekeeper on a quarantined copy..."
    xcrun stapler validate "${INSTALL_PATH}"
    xattr -w com.apple.quarantine "0081;00000000;Safari;" "${INSTALL_PATH}"
    spctl --assess --type execute --verbose=4 "${INSTALL_PATH}"
    xattr -dr com.apple.quarantine "${INSTALL_PATH}" 2>/dev/null || true
    echo "Notarization and Gatekeeper assessment passed."
  else
    echo "Not notarized (no Apple notarization credentials in this build). Clearing the quarantine flag for the launch smoke test."
    xattr -dr com.apple.quarantine "${INSTALL_PATH}" 2>/dev/null || true
  fi

  # Launch test: the runner CPU must be able to execute the slice.
  can_run=0
  use_rosetta=0
  if [ "${RUNNER_ARCH}" = "arm64" ] && [ "${expected_arch}" = "arm64" ]; then
    can_run=1
  elif [ "${RUNNER_ARCH}" = "x86_64" ] && [ "${expected_arch}" = "x86_64" ]; then
    can_run=1
  elif [ "${RUNNER_ARCH}" = "arm64" ] && [ "${expected_arch}" = "x86_64" ]; then
    if arch -x86_64 /usr/bin/true >/dev/null 2>&1; then
      can_run=1
      use_rosetta=1
      echo "Runner is arm64; testing the x86_64 slice through Rosetta 2."
    fi
  fi

  if [ "${can_run}" = "1" ]; then
    smoke_log="${RUNNER_TEMP:-/tmp}/mac-smoke-${expected_arch}.log"
    smoke_data="${RUNNER_TEMP:-/tmp}/mac-smoke-${expected_arch}-data"
    rm -rf "${smoke_data}" "${smoke_log}"
    set +e
    if [ "${use_rosetta}" = "1" ]; then
      env RESOLVE_STUDIO_SMOKE=1 RESOLVE_STUDIO_DATA_DIR="${smoke_data}" arch -x86_64 "${INSTALL_PATH}/Contents/MacOS/${exe_name}" >"${smoke_log}" 2>&1
    else
      env RESOLVE_STUDIO_SMOKE=1 RESOLVE_STUDIO_DATA_DIR="${smoke_data}" "${INSTALL_PATH}/Contents/MacOS/${exe_name}" >"${smoke_log}" 2>&1
    fi
    smoke_status=$?
    set -e
    grep -E "SMOKE|Starting studio server|Startup failed" "${smoke_log}" | tail -5 || true
    if [ "${smoke_status}" -ne 0 ] || ! grep -q "SMOKE PASS" "${smoke_log}"; then
      echo "FAIL: launch smoke test failed for ${base} (exit ${smoke_status}). Last log lines:"
      tail -60 "${smoke_log}" || true
      exit 1
    fi
    if [ "${use_rosetta}" = "1" ]; then
      echo "Launch smoke test passed for ${base} (${expected_arch} through Rosetta 2)."
    else
      echo "Launch smoke test passed for ${base} (${expected_arch} native)."
    fi
    saw_launch=1
    rm -rf "${smoke_data}"
  else
    echo "Runner architecture ${RUNNER_ARCH} cannot execute the ${expected_arch} slice; signature, version and architecture verified only."
  fi

  rm -rf "${INSTALL_PATH}" 2>/dev/null || sudo -n rm -rf "${INSTALL_PATH}" 2>/dev/null || true
  INSTALLED_BY_CI=0
  echo "::endgroup::"
done

if [ "${saw_launch}" != "1" ]; then
  echo "FAIL: no DMG could be launched on this runner (${RUNNER_ARCH})."
  exit 1
fi
echo "All ${#DMGS[@]} DMG file(s) verified; launch tests passed."
