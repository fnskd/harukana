# APK 후속 요청 · 독립 검수

검수 범위는 공개 브랜치의 여행 회화·전체 UI를 Android 앱에 포함하고, 기존 설치 앱의 학습 기록을 보존하는 업데이트를 준비하는 작업이다. 제작 담당과 별도의 검수 담당이 소스, 기존 APK, 자동 검사와 빌드 보호 동작을 확인했다.

## 현재 판정

- 소스 검수에서 발견한 서비스 워커 검사 버전 불일치와 네이티브 TTS 실행·중단 경합은 수정 후 다시 확인했다.
- 자동 검사 **69/69 통과**, 실패·취소·생략 0.
- 기존 v7 APK의 패키지·버전·서명 인증서·SHA-256을 직접 확인했다.
- 새 미서명 APK의 컴파일 산출물을 직접 열어 manifest·DEX·웹 자원·원본 음원·ZIP 무결성·정렬과 미서명 상태를 확인했다.
- **설치용 업데이트 배포는 아직 완료로 판정할 수 없다.** 산출물은 미서명으로 휴대폰에 설치할 수 없으며, 기존 개인 키를 사용한 서명과 설치·기기 실행 검수는 완료하지 않았다. 임의의 새 키로 기존 앱을 대체하지 않는다.

## 기존 앱과의 호환 조건

| 항목 | 확인한 기준 |
|---|---|
| applicationId | `io.github.fnskd.harukana` 유지 |
| WebView 시작 주소 | `https://appassets.androidplatform.net/assets/www/index.html` 유지 |
| 기본 기록 저장 키 | `harukana:v1` 유지 |
| 여행 기록 저장 키 | `harukana:travel:v1` 유지 |
| 원본 APK 버전 | versionCode `7`, versionName `1.7` |
| 새 소스 버전 | versionCode `8`, versionName `1.8` |
| 원본 APK SHA-256 | `4ab17150850421c64f0d78d59aeabaf3d7163990b9ac5f9c2101d969345f0a7b` |
| 원본 서명 인증서 SHA-256 | `5e2088195b56ad28c9894118d80230068231a64852d201ff4e536eb4430168f7` |

기존 APK에 대해 Android SDK의 `aapt dump badging`과 `apksigner verify --verbose --print-certs`를 직접 실행했으며, 공개된 [`release-baseline.json`](../../android/release-baseline.json)과 일치했다. 인증서 지문은 공개 정보이며 서명용 개인 키가 아니다. 같은 패키지·서명 인증서를 유지한 업데이트가 준비되기 전에는 기존 앱 위의 설치 성공이나 실제 사용자 기록 보존을 완료로 표시하지 않는다.

## 실제 실행한 검사

| 검사 | 결과 |
|---|---|
| 여행·소리·캐시·필기·개인 음원 회귀 검사 | **69/69 통과** |
| `android/build-apk.sh` 셸 문법 | `bash -n` 통과 |
| `scripts/verify-apk.py` Python 문법 | `py_compile` 통과 |
| 기본 서명 빌드에 기존 키 미제공 | 빌드 전에 종료 코드 1, 기존 APK 시험 바이트 유지 |
| 빌드 스크립트에 알 수 없는 인수 전달 | 종료 코드 2, 기존 APK 시험 바이트 유지 |
| HTML의 로컬 자원 | 17개 참조 모두 존재 |
| 기존 일본어 MP3 | 547개, 총 1,911,399 bytes, 원본과 전부 바이트 일치 |
| 개인 음원 자동 내장 | `<audio src>` 0개, 기기 파일 선택 방식 유지 |
| Android lint 보고서 직접 확인 | 오류 0, 경고 5 |

빌드 실패 보호 검사는 별도 임시 시험 폴더에 복사한 스크립트와 기존 APK를 나타내는 시험 파일로 수행했다. 실제 기존 배포 APK를 교체하거나 사용자 기록에 접근하지 않았다. 자동 검사 로그는 [apk-unit-tests.tap](apk-unit-tests.tap)에 있다.

## 새 컴파일 산출물 직접 검증

제작 담당이 실행한 `assembleRelease`와 `lintRelease` 이후, 검수 담당은 생성된 APK를 별도로 열고 Android SDK 도구를 실행했다. 제작 담당의 검증 스크립트 결과만 인용하지 않고 ZIP과 포함 파일 바이트를 독립 검사했다. 세부 결과는 [apk-independent-artifact.json](apk-independent-artifact.json)에 있다.

| 항목 | 독립 확인 결과 |
|---|---|
| 검사한 파일 | `app-release-unsigned.apk` |
| 크기 | 4,091,023 bytes |
| SHA-256 | `e05949d7950c24aec279b3c2c44d6fdd9ba86b62eda044a68563203bb40a973f` |
| manifest | applicationId `io.github.fnskd.harukana`, versionCode `8`, versionName `1.8`, minSdk `26`, targetSdk `34` |
| 실행 Activity | `io.github.fnskd.harukana.MainActivity` |
| 컴파일된 내용 | `AndroidManifest.xml`, `classes.dex`, `resources.arsc` 존재 |
| ZIP | 671개 엔트리, 중복 0, 전체 CRC 검사 통과 |
| 웹 자산 | `assets/www/`의 567개 파일 모두 현재 소스와 바이트 일치, 추가·누락 0 |
| 기본 일본어 MP3 | 547개 모두 원본 v7 APK 안의 파일과 바이트 일치 |
| WebView origin과 중단 API | DEX에서 기존 시작 URL과 `stopSpeech` 확인 |
| 저장 키 | 포함된 앱에서 기본·여행 저장 키 유지 확인 |
| 개인 자료 | 녹음 폴더, 추가 MP3, 개인 키·keystore·ZIP, 개인 음원 자동 내장 없음 |
| 서명 | `apksigner verify`가 서명 없는 파일로 실패, v1 서명 엔트리와 APK Signing Block 모두 없음 |
| 정렬 | `zipalign -c -P 16 4` 통과 |
| 설치 가능 여부 | **불가 — 미서명 산출물** |

Android lint XML 원본을 읽어 오류 0·경고 5를 확인했다. 경고는 기존 target/compile SDK 버전, WebView JavaScript 활성화, minSdk와 중복되는 `v26` 리소스 폴더, 단색 런처 아이콘 부재다. 자세한 항목은 [apk-lint-summary.json](apk-lint-summary.json)에 있다. lint 오류가 없다는 결과를 보안 보장이나 실제 기기 실행 성공으로 해석하지 않는다.

## 소스 검토와 수정 확인

### Android 파일 선택과 기록

`FileChooserParams.createIntent()`와 `parseResult()`를 함께 사용한다. 음원과 기록 선택 제목을 구분하고, 한 파일만 받으며, 이미 열린 선택기의 결과를 다른 요청의 callback에 전달하지 않는다. 선택기를 열 수 없거나 Activity가 종료되는 경우 callback을 정리한다. 반환 URI의 `content` scheme을 검사하며 앱 자체의 공유 파일 provider는 거부한다.

기존 `setAllowFileAccess(false)`와 `setAllowContentAccess(false)`를 유지했다. 기기 파일 앱과 실제 Android WebView에서 선택한 파일을 끝까지 읽고 재생하는 검사는 아직 수행하지 않았다. 일반 백업과 여행 백업의 기존 저장 키·공유 경로·복원 코드는 유지했다.

### 음성 실행과 중단

새 `stopSpeech()` bridge를 기본 MP3 시작, 여행 음성 정리, 개인 음원 재생에서 조건부로 호출한다. 이전 APK에 이 메서드가 없어도 동작하며 종료 중인 엔진 오류가 웹 학습 정리를 막지 않도록 처리했다.

초기 검수에서 bridge 호출과 `onPause()`가 다른 스레드에서 엇갈릴 가능성을 확인했다. 제작 담당은 `speak()`와 `stopSpeech()`를 UI 큐로 직렬화하고, 실제 발화 runnable 안에서 준비 상태와 Activity 전경 상태를 다시 확인하도록 수정했다. 검수 담당이 변경 코드를 다시 읽어 확인했다.

### 빌드와 배포 보호

서명 빌드는 기본 경로이며 기존 키와 비밀번호가 없으면 중단한다. `--unsigned`를 명시해야 컴파일 확인용 미서명 파일을 별도 이름으로 만들도록 구성했다. 이 파일을 설치 가능한 업데이트라고 표시하지 않는다.

APK 검증기는 패키지·버전·SDK·실행 Activity, ZIP 중복·무결성, 포함 웹 자원의 실제 바이트, 기존 MP3 개수·경로, 개인 키·녹음 자료의 포함 여부, 서명, 정렬을 확인한다. 서명된 업데이트는 원본 인증서와 일치해야 하며 검증 성공 후에만 다운로드용 APK를 교체한다.

서비스 워커 버전 변경 직후 기존 캐시명 기대값 때문에 검사 7개가 실패했다. 기대 버전을 새 배포와 맞춘 뒤 전체 69개를 독립 재실행해 모두 통과했다.

## 남아 있는 검증 범위

- 기존 개인 키를 사용한 서명 및 기존 인증서 일치 검증.
- 기존 설치 앱에서 새 APK로 업데이트한 후 실제 기록·테마 유지 확인.
- Galaxy S26 Ultra·Tab S9+의 실제 설치, 파일 선택·재생, 화면 회전·분할 화면·S펜 확인.
- 일본어 TTS 데이터가 설치된 실제 기기에서 비행기 모드 듣기 확인.

APK 안의 문장·퀴즈·기존 MP3와 기기 일본어 TTS는 구분한다. 여행 100문장은 기기 TTS를 사용하므로 APK만으로 모든 기기의 오프라인 듣기를 보장하지 않는다.

## 검토에 사용한 공식 API 문서

- [WebView.addJavascriptInterface](https://developer.android.com/reference/android/webkit/WebView#addJavascriptInterface(java.lang.Object,%20java.lang.String)): JavaScript bridge 호출 스레드와 thread safety.
- [WebChromeClient.FileChooserParams](https://developer.android.com/reference/android/webkit/WebChromeClient.FileChooserParams): 파일 선택 intent 생성·결과 전달 및 반환 URI 검증.
