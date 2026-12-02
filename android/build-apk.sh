#!/usr/bin/env bash
# 하루가나 APK 빌드. 서명키/비밀번호는 Git에 넣지 않아요.
# 기본: 기존 키로 서명하고 인증서 검증 후 ../apk/harukana.apk 생성
# --unsigned: 컴파일 검증용 ../apk/harukana-v8-unsigned.apk 생성 (설치 불가)
set -euo pipefail
cd "$(dirname "$0")"

mode="signed"
case "${1:-}" in
  --unsigned) mode="unsigned" ;;
  --help|-h)
    echo "사용법: ./android/build-apk.sh [--unsigned]"
    echo "설치용: HARUKANA_KEYSTORE_PATH, HARUKANA_KEYSTORE_PASSWORD (기존 키 필요)"
    echo "선택값: HARUKANA_KEY_ALIAS, HARUKANA_KEY_PASSWORD, HARUKANA_GRADLE"
    exit 0 ;;
  "") ;;
  *) echo "알 수 없는 인수: $1" >&2; exit 2 ;;
esac
if [ "$#" -gt 1 ]; then echo "인수는 --unsigned 하나만 사용할 수 있어요." >&2; exit 2; fi

if [ "$mode" = "signed" ]; then
  export HARUKANA_KEYSTORE_PATH="${HARUKANA_KEYSTORE_PATH:-$(pwd)/harukana-release.jks}"
  if [ ! -f "$HARUKANA_KEYSTORE_PATH" ]; then
    echo "기존 서명키가 필요해요. HARUKANA_KEYSTORE_PATH에 원래 .jks 파일의 절대 경로를 지정해 주세요." >&2
    echo "새 키로 대체하지 않아요. 컴파일만 확인하려면 --unsigned를 사용하세요." >&2
    exit 1
  fi
  if [ -z "${HARUKANA_KEYSTORE_PASSWORD:-}" ]; then
    echo "HARUKANA_KEYSTORE_PASSWORD가 필요해요. 비밀번호를 코드나 GitHub에 저장하지 마세요." >&2
    exit 1
  fi
fi

export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}"
gradle_command="${HARUKANA_GRADLE:-gradle}"
if ! command -v "$gradle_command" >/dev/null 2>&1; then
  echo "Gradle 8.13이 필요해요. HARUKANA_GRADLE에 실행 파일 경로를 지정할 수 있어요." >&2
  exit 1
fi

gradle_args=(--no-daemon --console=plain)
verify_args=(--root .. --sdk-root "$ANDROID_HOME")
if [ "$mode" = "unsigned" ]; then
  gradle_args+=(-PharukanaUnsigned=true)
  verify_args+=(--unsigned)
  source_apk="app/build/outputs/apk/release/app-release-unsigned.apk"
  output_apk="../apk/harukana-v8-unsigned.apk"
else
  source_apk="app/build/outputs/apk/release/app-release.apk"
  output_apk="../apk/harukana.apk"
fi

"$gradle_command" "${gradle_args[@]}" assembleRelease lintRelease
mkdir -p ../apk
report="${output_apk%.apk}.validation.json"
# 잘못된 키/누락 자원/낮은 버전의 결과는 기존 APK를 덮어쓰지 않아요.
python3 ../scripts/verify-apk.py "${verify_args[@]}" --apk "$source_apk" --report "$report"
cp "$source_apk" "${output_apk}.tmp"
mv "${output_apk}.tmp" "$output_apk"
if [ "$mode" = "unsigned" ]; then
  echo "컴파일 검증 완료: $output_apk (미서명, 휴대폰에 설치할 수 없음)"
else
  echo "기존 서명 인증서 일치 확인 완료: $output_apk"
fi
