# 하루가나 v8 / 1.8 APK 빌드 기록

## 현재 상태

2026년 12월 2일 후속 APK 제작·업로드 요청에 따라 여행 회화와 UI 변경을 Android 프로젝트에 통합했다. **컴파일과 APK 구성 검증은 완료했으며, 설치용 서명은 기존 키가 없어 대기 중**이다. 임의의 새 키를 만들지 않았다.

- 검증용 산출물: [`apk/harukana-v8-unsigned.apk`](../../apk/harukana-v8-unsigned.apk)
- **이 파일은 미서명이며 휴대폰에 설치할 수 없다.** 기존 앱 삭제나 데이터 초기화가 해결 방법이 아니다.
- 기존 설치용 `apk/harukana.apk`는 v7 그대로 유지한다.
- `main` 병합과 기존 설치용 APK 교체는 수행하지 않았다.
- 원본 음원·분리 보컬·그 음원을 내장한 HTML/ZIP은 포함하지 않았다. 일본어 학습 음성을 실제 인물의 목소리로 복제·교체하는 기능은 없다.

## 포함한 기능과 Android 보완

오사카 여행 회화 100문장, 한국어 뜻과 발음, 듣기·퀴즈·검색·즐겨찾기·하루 10분 복습, 사쿠라·밤벚꽃 UI, 반응형 화면과 기존 학습 기능을 APK에 넣었다. 개인 음원은 사용자가 기기 파일을 직접 골라 재생한다.

Android 파일 선택기는 음원과 학습 기록의 MIME 조건을 전달하며, 선택 취소·실행 실패·Activity 종료 시 콜백을 정리한다. 네이티브 `stopSpeech()`를 추가해 여행 문장 중단, 기존 MP3 또는 개인 음원 시작 때 기기 TTS도 중단한다. 음성 요청과 중단은 UI 스레드에서 생명주기 처리와 순서대로 실행한다. WebView 복원 실패 시 원래 시작 화면으로 돌아온다.

| 항목 | 값 |
|---|---|
| 앱 ID | `io.github.fnskd.harukana` 유지 |
| versionCode / versionName | `8` / `1.8` |
| 기존 설치용 버전 | `7` / `1.7` |
| WebView 주소 | `https://appassets.androidplatform.net/assets/www/index.html` 유지 |
| 기존 학습 저장 키 | `harukana:v1` 유지 |
| 여행 학습 저장 키 | `harukana:travel:v1` 유지 |
| 최소 Android / targetSdk / compileSdk | API `26` / `34` / `35` |
| 개인 음원 내장 | 없음 |

이 구성은 같은 서명으로 업데이트할 때 기존 앱 데이터 위치를 유지하기 위한 것이다. **실제 기기에서 덮어 설치해 기록 보존을 확인한 결과는 아니다.**

## 빌드와 검증 결과

`assembleRelease lintRelease`는 성공했다. 새 빌드 스크립트 `bash android/build-apk.sh --unsigned`도 실제 실행해 성공했고, 검증을 통과한 뒤에만 결과 파일을 복사하는 흐름을 확인했다.

| 검증 | 결과 |
|---|---|
| Java 컴파일·DEX·Android 리소스·APK 패키징 | 성공 |
| JavaScript 자동 검사 | **69/69 통과**, 실패·취소·생략 0 |
| Android Lint | **오류 0, 경고 5** |
| APK 안의 웹 자원 | **567개**, 현재 소스와 바이트 일치 |
| 기존 일본어 MP3 | **547개**, 원본과 바이트 일치 |
| ZIP 무결성·중복 항목 | 정상 |
| APK 정렬 | `zipalign -c -P 16 4` 통과 |
| 서명 상태 | 미서명 확인, 설치 불가 |
| 실제 기기 설치·업데이트·파일 선택·S펜 | 미검증 |

검증 파일:

- [apk-validation.json](apk-validation.json): 패키지·버전·해시·포함 자산·서명 상태
- [apk-unit-tests.tap](apk-unit-tests.tap): 69개 자동 검사
- [apk-lint-summary.json](apk-lint-summary.json): Lint 경고의 종류와 저장소 내 위치
- [APK_INDEPENDENT_REVIEW.md](APK_INDEPENDENT_REVIEW.md): 제작과 별도로 수행한 검수

Lint 경고는 기존 targetSdk 34/compileSdk 35 사용, WebView의 JavaScript 활성화, 최소 버전과 겹치는 아이콘 폴더 한정자, 단색 런처 아이콘 미지정이다. 경고를 숨기거나 오류 검사를 끄지 않았다. Gradle 9로의 업그레이드 호환성에 관한 Gradle 경고도 있으므로 현재 빌드는 8.13을 사용한다.

### 산출물 식별

```text
파일: harukana-v8-unsigned.apk
크기: 4,091,023 bytes
SHA-256: e05949d7950c24aec279b3c2c44d6fdd9ba86b62eda044a68563203bb40a973f
서명: 없음
설치 가능: 아니오
```

## 기존 APK와 서명 기준

기존 APK는 기준 커밋 `d01624bb01c51b932e10bdb5d9deb87f7d27dd33`에서 받았고, Git blob SHA를 저장소 파일과 대조했다. `aapt`와 `apksigner`로 앱 ID·버전과 유효한 v2 서명을 확인했다.

```text
기존 APK SHA-256:
4ab17150850421c64f0d78d59aeabaf3d7163990b9ac5f9c2101d969345f0a7b

기존 서명 인증서 SHA-256:
5e2088195b56ad28c9894118d80230068231a64852d201ff4e536eb4430168f7
```

이는 공개 APK에서 읽을 수 있는 **인증서 지문**이며 개인 서명키가 아니다. 기준은 [`android/release-baseline.json`](../../android/release-baseline.json)에 기록했다. 설치용 빌드 스크립트는 이 인증서와 일치하지 않으면 `apk/harukana.apk`를 교체하지 않는다.

기존 앱의 업데이트에는 기존 서명키가 필요하다. [Android 공식 앱 서명 설명](https://developer.android.com/studio/publish/app-signing)에 설명된 업데이트 인증서 비교 조건을 따른다. 현재 작업 환경과 확인 가능한 보관 자료에서는 `harukana-release.jks`와 비밀번호를 확보하지 못했다. 공개된 APK의 인증서로 개인 키를 대신할 수 없다.

## 다시 빌드하기

필요 도구는 JDK 17 이상, Gradle 8.13, Android SDK `platforms;android-35`와 `build-tools;35.0.0`, Python 3이다. 이번 검증은 Eclipse Temurin JDK 21.0.13.1, Gradle 8.13, AGP 8.13.2, Build Tools 35.0.0으로 수행했다.

컴파일 검증용 미서명 빌드:

```bash
bash android/build-apk.sh --unsigned
```

기존 키가 확보된 후 설치용 빌드:

```bash
export HARUKANA_KEYSTORE_PATH="/secure/path/harukana-release.jks"
read -rsp "기존 서명키 비밀번호: " HARUKANA_KEYSTORE_PASSWORD
export HARUKANA_KEYSTORE_PASSWORD
bash android/build-apk.sh
unset HARUKANA_KEYSTORE_PASSWORD
```

`HARUKANA_KEY_ALIAS` 기본값은 `harukana`다. 개인 키 비밀번호가 키 저장소 비밀번호와 다르면 `HARUKANA_KEY_PASSWORD`로 별도 제공한다. 키·비밀번호는 공개 저장소에 넣지 않는다. `ANDROID_HOME`과 선택적으로 `HARUKANA_GRADLE`로 도구 경로를 지정할 수 있다.

빌드 스크립트는 기본적으로 서명키를 요구한다. `--unsigned`를 지정해야만 미서명 파일을 만들며, 미서명 파일은 기존 설치용 파일과 다른 이름을 사용한다. [검증기](../../scripts/verify-apk.py)는 앱 ID·새 버전·웹 자원·원본 음성·개인 파일 제외·인증서·APK 정렬을 확인한다.

## 남은 작업과 오프라인 범위

1. 기존 `harukana-release.jks`와 해당 빌드 환경의 비밀번호 설정 확보.
2. 같은 인증서로 서명하고 검사 통과 후 설치용 APK 업로드.
3. 기존 앱 위에 업데이트 설치해 학습 기록·테마 유지 및 Galaxy 실기기 파일 선택·필기·음성 동작 확인.

회화 문장·퀴즈·기존 547개 음성은 APK 안에 들어 있다. 여행 문장의 새 읽기는 기기의 일본어 TTS를 사용하므로 **인터넷 없이 듣기까지 사용하려면 기기에 오프라인 일본어 음성 데이터가 설치되어 있어야 한다.** 이 APK에 여행 100문장의 별도 녹음 파일이나 개인 음원을 넣은 것은 아니다.
