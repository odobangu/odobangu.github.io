# odobangu.github.io — 쓸얘기

정책 변화, 생활정보, 찬반이 갈리는 이슈, 실용 가이드를 매일 정리해서 올리는 블로그. Jekyll + GitHub Pages (별도 빌드 설정 없이 push만 하면 자동 배포).

## 배포 방법

1. GitHub에서 `odobangu.github.io` 이름으로 저장소 생성 (Public)
2. 이 폴더 전체를 push
   ```bash
   git init
   git add .
   git commit -m "init: 블로그 뼈대"
   git branch -M main
   git remote add origin https://github.com/odobangu/odobangu.github.io.git
   git push -u origin main
   ```
3. 저장소 → Settings → Pages 에서 Source를 `Deploy from a branch`, 브랜치는 `main` / `/(root)`로 지정
4. 몇 분 후 https://odobangu.github.io 에서 확인 가능

## 매일 운영 방식

1. Claude가 그날의 주제를 정하고 글 초안을 작성해서 채팅으로 보여줌
2. 사용자가 내용 확인 후 승인
3. 승인 후 Claude가 `_posts/YYYY-MM-DD-제목.md` 파일로 커밋 + push
4. GitHub Pages가 자동으로 빌드해서 반영 (보통 1~2분 내)

## 글 작성 규칙

- 파일명: `_posts/YYYY-MM-DD-영문슬러그.md`
- 프론트매터: `title`, `category`, `summary` (본문에는 노출되지 않고, 홈 목록 카드에만 뜨는 한줄 미리보기)
- 찬반이 갈리는 이슈 글은 `for`, `against` 필드를 추가하면 목록 카드에 요약 비교 박스가 자동으로 표시됨
- 본문 안에서 `<div class="side-block a">...</div>` 는 A측(파란색), `<div class="side-block b">...</div>` 는 B측(주황색) 입장 강조 블록
- **뉴스/정책 관련 글은 본문 맨 마지막에 `## 간단 요약` 섹션을 추가하고, 핵심 내용을 5줄 이내 불릿으로 정리한다** (글 앞부분에는 요약을 넣지 않음 — 다 읽은 뒤 정리용)
- **모든 글에 이미지 최소 2장을 넣는다** (`assets/images/`에 저장, `<p class="img-caption">` 로 출처 표기)
  1. **실사진 1장 이상** — Pexels API 등 무료 상업적 이용 가능 라이선스에서 검색해서 다운로드 (촬영자명 캡션 필수)
  2. **카드뉴스형 요약 이미지 1장** — 글의 핵심을 한눈에 보여주는 자체 제작 SVG 카드 (제목 + 핵심 포인트 3~5개, 사이트 다크 테마 색상 사용). 보통 글 맨 위나 `## 간단 요약` 섹션 근처에 배치
- **얕은 나열식 정리로 끝내지 말 것** — 검색 시 구체적 수치·기관명·날짜 등 실제 근거를 최대한 찾아서 반영하고, 필요하면 비교표를 넣어 정보 밀도를 높인다

## 로컬 미리보기 (선택, Ruby 필요)

```bash
bundle install
bundle exec jekyll serve
```
`http://localhost:4000` 에서 확인 가능

## 애드센스 신청 전 체크리스트

- [ ] 포스트 15~20개 이상 누적 (원본 콘텐츠, 최소 분량 확보)
- [x] 개인정보처리방침(`/privacy-policy/`), 이용약관(`/terms/`) 페이지
- [ ] `ads.txt` — 승인 후 실제 pub ID로 교체 필요 (현재 플레이스홀더)
- [ ] 애드센스 계정 생성 및 사이트 등록은 **사용자가 직접** 진행 (계정 생성/결제 정보 입력은 Claude가 대신 할 수 없음)
- [ ] 승인 후 발급받는 광고 코드 스니펫을 `_layouts/default.html`의 `<head>`에 반영 요청
