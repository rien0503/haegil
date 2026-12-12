# 해길 — 해의 길 지도

일출·일몰 방향, 골든아워·블루아워, 3D 건물 그림자를 시간대별로 보여주는 촬영 계획용 웹앱.
아이폰 Safari에서 열고 공유 → "홈 화면에 추가" 하면 앱처럼 쓸 수 있습니다.

- 지도: MapLibre GL + OpenFreeMap (OpenStreetMap)
- 날씨: Open-Meteo
- 해 계산: NOAA 태양 공식 (`sun.js`), 테스트 `npm test`
- `?demo` 를 주소 뒤에 붙이면 가짜 건물로 동작 확인

## 촬영 계획서 리포트 만들기

```bash
NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node tools/plan-report.js plans.json 출력폴더
```

`plans.json` 형식은 `tools/plan-report.js` 맨 위 주석 참고. 결과:
- `report.pdf` — 장소마다 지도 캡처(촬영 시각, 해를 바라보는 방향), 하늘에서 본 해의 길, 하루 해 높이 그래프, 일출·일몰·골든·블루 시간
- `code.txt` — 해길 앱 메뉴 → 가져오기 에 붙여넣으면 계획이 한 번에 추가됨

필요한 접속: tiles.openfreemap.org (지도), photon.komoot.io (장소 검색), api.open-meteo.com (구름 예보, 선택)

## 주소로 장소·시각 열기

`?at=위도,경도&date=YYYY-MM-DD&time=HH:MM&name=이름` (+ `zoom`, `pitch`, `bearing`, 화면 요소를 숨기는 `shot`)
