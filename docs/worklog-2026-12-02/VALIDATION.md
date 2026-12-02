# 공개 게시본 검증 · 2026-12-02

대상은 여행 회화·전체 UI와 **기기 파일 선택형** 녹음 플레이어를 포함한 공개 소스다. 과거 보컬 내장 검토본의 결과와 구분한다. 기준 원격 커밋은 `d01624bb01c51b932e10bdb5d9deb87f7d27dd33`이다.

## 자동 검증

아래 명령을 공개 게시본에서 실행했다. 독립 검수 담당자도 별도로 재실행했다.

```sh
node --test tests/core.test.cjs tests/audio.test.cjs tests/sw.test.cjs tests/write-resize.test.cjs tests/recordings.test.cjs
python3 scripts/build-preview.py
```

| 검사 | 결과 |
|---|---|
| 전체 단위·회귀 검사 | **65/65 통과**, 실패·취소·생략 0 |
| 녹음 파일 선택 검사 | 위 65개 중 **10개**. 선택·취소·유효성·Blob URL 교체/해제·오류·자동재생 방지·기존 함수 계약·화면 이동·BFCache 확인 |
| 서비스 워커 | 위 65개 중 **20개**. 실제 필수 파일의 존재와 설치 성공, 개인 음원 의존성 없음, 캐시 범위와 복구 확인 |
| 미리보기 스크립트 | 인라인 JavaScript **10개 문법 검사 통과** |
| 기록 가져오기 | 저장 성공·저장 차단·용량 초과·임시 기록 보존 **4/4 통과** |
| 생성 HTML 크기 | 3,093,634 bytes |
| 생성 HTML SHA-256 | `4d2c0c4d89affa7bfd0b7c3f9247ca45954ce13a19ba8479febb00807edb0c65` |
| 기존 일본어 MP3 | **547개**, 원본 파일 및 HTML 내부 디코딩 바이트 모두 일치 |
| 개인 녹음 자동 내장 | 없음. 파일 선택 후 현재 페이지의 Blob URL만 사용 |
| 미리보기 자동 외부 자원 | 0개. 새 서비스 워커 등록·Cache Storage 접근 없음 |
| DOM | 기존 ID 누락 0, 중복 ID 0 |

실행 로그는 [unit-tests.tap](unit-tests.tap), 미리보기 요약은 [preview-build.json](preview-build.json), 독립 확인은 [INDEPENDENT_REVIEW.md](INDEPENDENT_REVIEW.md)에 있다. 서로 다른 담당자의 같은 검사 실행 횟수를 합산하지 않는다.

## 원본 보존

원격 트리의 Git blob SHA와 기존 로컬 원본 578개를 대조해 모두 일치함을 확인한 뒤 변경 파일을 덧붙였다. 이 578개 중 573개는 바이트 동일하며 `app.js`, `index.html`, `sw.js`, `vocab-data.js`, `README.md`의 5개만 의도적으로 수정했다. 기존 `style.css`, 가나·강의·영상 데이터, 음성 인덱스, manifest, 회사 지침, Android 소스와 README의 기존 본문을 보존했다.

원격에만 있던 기존 APK 1개와 문서 이미지 6개는 원격 base tree를 그대로 상속해 보존한다. 이 작업은 기존 파일을 삭제하는 동기화를 하지 않는다. 자세한 기준값은 [SOURCE_SNAPSHOT.json](SOURCE_SNAPSHOT.json)에 기록했다.

서비스 워커는 `harukana-v7-travel-20261202-5`, 필수 자산은 20개다. 선택한 개인 음원을 필수 캐시 파일에 넣지 않아 음원 없이도 설치할 수 있다. 새 플레이어는 학습 저장소를 읽거나 쓰지 않는다.

## 이번 브라우저 확인과 한계

Cloud Chrome에서 공개용 단일 HTML의 홈, 밤벚꽃 테마, `내 음성 자료` 카드, `기기에서 음성 선택` 버튼과 초기 안내가 표시되는 것을 직접 확인했다. 이전 미리보기의 별도 시험 기록도 그대로 표시되었다.

무음 MP3 시험 파일을 기기 파일 선택기에 전달하는 과정에서 브라우저 연결이 끊어져 `Unknown CDP tab` 오류가 발생했다. 따라서 **이번 공개판의 파일 선택 완료 후 실제 재생·오프라인 재생은 브라우저에서 검증 완료로 표시하지 않는다.** 파일 선택, Blob URL 생성·교체·정리와 재생 조정은 위 자동 검사와 독립 코드 검수로 확인했다.

과거 UI 33개 화면·크기 조합 검사와 보컬 내장판의 서버 중지 후 재생 검사는 [historical](historical/)의 당시 기록이다. 공개판에서 동일한 브라우저 검사를 다시 마쳤다는 의미는 아니다.

실제 Galaxy 기기, Samsung Internet, S펜, Android WebView의 파일 선택·기기 TTS, APK 빌드·서명·설치·배포는 이번 검증 범위에 포함하지 않는다. 목소리 복제나 헤비 목소리의 일본어 학습 음성 생성은 구현하지 않았다.
