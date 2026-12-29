# 작업 메모 (Claude용)

## 배포
- 앱: `main`에 푸시하면 GitHub Actions가 GitHub Pages로 배포해요(`deploy-2026sambong6-pages.yml`).
- **Firestore 규칙(`2026sambong6/firestore.rules`)을 바꾸면 항상 배포까지 해요.** (선생님 요청, 2026-11-13)
  - 저장소에 `FIREBASE_SERVICE_ACCOUNT` 시크릿이 없어서 `deploy-firestore-rules.yml`은 테스트만 하고 배포는 건너뛰어요.
  - 그래서 Google Cloud 콘솔 → Firestore → 보안 규칙(`console.cloud.google.com/firestore/databases/-default-/security/rules?project=sambong-world-2026`)에서
    새 규칙 세트에 저장소의 `firestore.rules` 전체를 그대로 붙여 넣고 게시해요. 콘솔 규칙과 저장소 파일이 늘 같아야 해요.
  - 시크릿이 등록되면 워크플로가 자동으로 배포하니 콘솔 작업은 필요 없어요.

## 데이터 안전
- Firestore 시점 복구(PITR)·예약 백업이 없어요(무료 요금제일 때 적은 내용이에요). 예전 값은 최대 1시간만 남아요.
- 요금제: 2026-12-30 에 콘솔을 보니 **Blaze(사용한 만큼만 지불)** 예요(그전 메모에는 무료 요금제로 적혀 있었어요). 하루 무료 한도를 넘으면 요금이 나올 수 있으니 읽기·쓰기 줄이기 규칙은 그대로 지켜요.
- 부동산 자리표는 바뀌기 직전 상태를 `estate/history`에 자동 백업하고, 마스터 화면 「자리표 되돌리기」로 되돌려요(#105).
- 무료 요금제였을 때: 하루 한도(읽기 5만·쓰기 2만)가 다 차면 오후 5시(한국 시간, 태평양 자정)까지 모든 저장·읽기가 `RESOURCE_EXHAUSTED`(Quota exceeded)로 실패해요.
  공개 읽기 REST(`firestore.googleapis.com/v1/projects/sambong-world-2026/.../documents/...`)가 429를 주면 한도 초과예요(2026-11-16 확인).
  실패한 저장을 자동으로 되풀이하는 코드(되돌리고 다시 쓰기, 1분 미만 재시도 루프)는 만들지 않아요.
- 읽기 줄이기(v1.83): 학생 문서 저장 한 번 = 접속한 반 전체가 그 문서를 한 번씩 읽어요. 그래서 펫의 잦은 일(먹이·놀이·경험치 팩·강화·이름·대표 펫)은
  `petMode.js`의 `commit(..., { batch: true })`로 15초(최대 8건)씩 모아 한 번에 저장해요. 탐험·보스 방 목록 알림(`raidCallBanner`)은 도전 탭을 볼 때만 구독해요.

## 실시간 저장소(Realtime Database)
- 주소: `sambong-world-2026-default-rtdb`(싱가포르). **다른 게임과 함께 써요**: `rooms`(러시안 룰렛) · `mafiaLobby`·`mafiaRooms`(마피아) · `dongneRooms`(동네방네). 삼봉월드 것은 `bossRaid`(다 같이 보스전) 하나예요.
- 규칙은 콘솔(Realtime Database → 규칙)에만 있어요. 고칠 때는 콘솔 편집기에서 **`bossRaid` 덩어리만** `2026sambong6/tools/classboss/bossraid.rules.json` 내용으로 바꾸고 게시해요. 다른 게임 규칙은 건드리지 않아요.
  `firebase deploy --only database` 는 쓰지 않아요(규칙 전체를 덮어써서 다른 게임이 멈춰요).
- 학생 이름은 적지 않아요. `s`+학번만 적고, 이름은 각 기기가 아는 명단으로 바꿔 보여 줘요. 판이 끝나면 방을 지워요.
- 평소에는 연결하지 않아요. 선생님이 보스전을 열고 참가했을 때만 이어지고, 나오면 끊어요(`src/classBossLink.js`).
- 시험: `npm run test:boss`(에뮬레이터에서 진짜 SDK 와 규칙으로 13대를 붙여 봐요).
