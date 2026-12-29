# 가족노트 (가족 공유 홈 화면 앱)

대리운전 정산 · 여행 · 독서를 가족이 휴대폰 홈 화면 앱으로 함께 봅니다. 메뉴는 로그인한 사람에 따라 다릅니다(관리자: 전부, 부모: 정산·여행·독서, 아이: 여행·독서).

## 자료와 권한
- 자료는 Firebase Firestore에 있고, 저장소와 사이트에는 금액·엑셀 원본·비밀번호를 올리지 않습니다.
- 누가 무엇을 읽고 쓰는지는 Firestore 규칙(`tools/firestore.rules`)이 막습니다. 앱은 화면만 나눕니다.
- 엑셀 정산 자료는 PC 자동반영(`tools/home-sync.js`, `drive-sync.js`, `travel-sync.js`)이 주고받습니다.

## 빨리 열리는 방식
1. 앱 파일은 `sw.js`가 기기에 받아 둔 것으로 바로 열고, 새 파일은 뒤에서 받습니다.
2. `family.js`가 이 기기의 지난번 로그인·자료로 화면을 먼저 띄우고, 로그인·역할 확인과 새 자료 받기는 뒤에서 합니다. 로그아웃하면 남겨 둔 자료(IndexedDB `family-saved`)를 지웁니다.

**앱 파일(js·css·html)을 고쳐 올릴 때는 `sw.js`의 `VERSION` 숫자를 꼭 올리세요.** 올리면 앱을 한 번 여는 것만으로 새 화면으로 바뀝니다. 파일을 새로 만들었으면 `SHELL` 목록에도 넣습니다.

## 파일
- `index.html`, `app.js`, `style.css`, `travel.css` – 뼈대(로그인·메뉴·화면 전환)와 디자인
- `dash.js`(Monthly) · `drive.js`(입력) · `settle.js`(대리운전 정산) · `travel.js`(여행) · `books.js`(독서)
- `family.js`, `travel-config.js` – 가족 로그인·저장소, Firebase 주소
- `sw.js`, `manifest.webmanifest`, `icons/` – 홈 화면 설치·오프라인
- `vendor/firebase-13.4.0.js` – Firebase에서 쓰는 기능만 묶은 파일(만드는 법은 `tools/firebase-entry.js`)
- `vendor/xlsx.full.min.js` – SheetJS 0.18.5(여행 계획 엑셀을 올릴 때만 불러옴, PC 도구도 사용)
- `preview/` – 시험 화면(예시 자료, 저장 안 됨)
