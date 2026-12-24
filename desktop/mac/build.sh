#!/bin/sh
# datamates.app 을 만든다. 결과: .build/datamates.app (애플 실리콘 맥)
#
#   sh desktop/mac/build.sh          # 처음에는 파이썬과 패키지를 내려받아 몇 분 걸린다. 다음부터는 1분 안쪽
#
# 필요한 것: uv, Xcode 명령줄 도구(clang · codesign). 만든 앱에는 아무것도 따로 설치할 필요가 없다.
set -eu
cd "$(dirname "$0")/../.."
B=.build PY=.build/python/bin/python3.12 APP=.build/datamates.app
mkdir -p "$B"

if [ ! -x "$PY" ]; then
  uv python install 3.12
  cp -R "$(dirname "$(dirname "$(uv python find --managed-python 3.12)")")" "$B/python"
fi
# 요구 목록이 바뀌었을 때만 다시 설치한다
if ! cmp -s desktop/requirements.txt "$B/requirements.done"; then
  uv pip install --break-system-packages --python "$PY" -r desktop/requirements.txt
  cp desktop/requirements.txt "$B/requirements.done"
fi
# DuckDB 확장. 앱에 넣어 두면 인터넷 없이 켜진다
[ -d "$B/duckdb_ext" ] || "$PY" -c "
import duckdb
duckdb.connect(config={'extension_directory': '$PWD/$B/duckdb_ext'}).execute('INSTALL ducklake; INSTALL sqlite')"

rm -rf "$APP"
R="$APP/Contents/Resources"
mkdir -p "$APP/Contents/MacOS" "$R/app"
clang -O2 -o "$APP/Contents/MacOS/datamates" desktop/mac/launcher.c
cp desktop/mac/DataMates.icns "$R/"
rsync -a --exclude __pycache__ --exclude /desktop/studio datamates ui desktop "$R/app/"
mkdir -p "$R/app/examples" && rsync -a --exclude target --exclude logs --exclude dbt_packages examples/olist "$R/app/examples/"
cp -R "$B/duckdb_ext" "$R/"
# 실행에 쓰지 않는 것은 뺀다(설치 도구 · 시험 · 헤더 · Tk)
rsync -a --exclude __pycache__ --exclude '/include' --exclude '/share' --exclude '/lib/pkgconfig' --exclude '/lib/tcl*' --exclude '/lib/tk*' \
  --exclude '/lib/libtcl*' --exclude '/lib/libtk*' --exclude '/lib/itcl*' --exclude '/lib/thread*' \
  --exclude '/lib/python3.12/test' --exclude '/lib/python3.12/idlelib' --exclude '/lib/python3.12/tkinter' --exclude '/lib/python3.12/ensurepip' \
  --exclude '/lib/python3.12/site-packages/pip*' --exclude '/lib/python3.12/site-packages/pyarrow/include' \
  --exclude '/lib/python3.12/site-packages/pyarrow/tests' --exclude '/lib/python3.12/site-packages/*/tests' \
  "$B/python/" "$R/python/"
# 앱은 꾸러미 안에 쓰지 않으므로 바이트코드를 미리 만들어 둔다(켜는 시간이 준다)
"$PY" -m compileall -q -j 0 --invalidation-mode unchecked-hash "$R/python/lib/python3.12" "$R/app" || true

VERSION=$(git log -1 --format=%cd --date=format:%Y.%m.%d)
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>datamates</string>
  <key>CFBundleDisplayName</key><string>datamates</string>
  <key>CFBundleIdentifier</key><string>local.datamates.app</string>
  <key>CFBundleExecutable</key><string>datamates</string>
  <key>CFBundleIconFile</key><string>DataMates</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleDevelopmentRegion</key><string>ko</string>
  <key>LSMinimumSystemVersion</key><string>14.4</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
# 이 컴퓨터에서 만들어 쓰는 앱이라 개발자 인증서 없이 서명한다(ad-hoc)
codesign --force --sign - "$APP"
codesign --verify "$APP"
echo "$PWD/$APP  $(du -sh "$APP" | cut -f1)"
