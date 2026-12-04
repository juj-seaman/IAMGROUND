# 지능정보화팀 정보화문의 앱

한국해양수산연수원 지능정보화팀의 IT 관련 문의 안내를 위한 앱입니다. 자주 묻는 질문과 담당 부서 정보를 확인하고, 자료에서 답을 찾지 못한 문의는 담당자에게 이관할 수 있도록 돕습니다.

이 문서에서 서비스와 프로젝트 자료를 안내합니다. PRD 기준 경로는 `docs/PRD.md`입니다.

## 서비스 개요

아이엠그라운드 정보화 문의는 기관 임직원의 반복 정보화 문의를 돕습니다. MVP에서는 승인된 상위 FAQ 자료에서만 답변하고, 답변 근거와 담당 부서를 표시합니다. 자료에서 확인할 수 없는 질문은 답변을 보류하고 이관합니다.

첫 실행은 합성 FAQ와 합성 부서 표를 사용하며, 이관 요청은 시연 화면에서 생성됩니다. 보안 시나리오 확대, Android 패키징, 대국민 대상 확대는 후속 범위입니다.

## 서비스 주소

- [아이엠그라운드 정보화 문의 — 개발 배포](https://sage-fire-3127.gencow.app/)
- Gencow 앱 ID: `sage-fire-3127` (`gencow.json`)

위 주소는 개발 배포 주소입니다. 운영 환경 주소로 사용하지 마세요.

## 제품 문서

- [PRD](./PRD.md) — 요구사항, 범위, 변경 이력
- [FAQ 및 담당 부서 표](./FAQ.md) — 질문 분류, 답변 근거, 담당 부서
- [MVP 검수표](./MVP-QA.md) — 성공 기준과 검수 결과

## 검토용 스프레드시트

- [지능정보화팀 담당업무·연락처](./지능정보화팀-담당업무-연락처.xlsx)
- [문의·답변 검토표](../outputs/faq-review/문의-답변-검토.xlsx)

스프레드시트는 각각 부서 연락처 기준과 답변 검토용으로 목적이 달라 별도 유지합니다. 공개 저장소에 올릴 때는 개인정보·내부 연락처를 확인하고 마스킹해야 합니다.

## 기술 문서

- [Gencow 개발 안내](../gencow/README.md)
- [Gencow 보안 안내](../gencow/SECURITY.md)

Gencow 파일은 플랫폼별 개발·보안 안내이므로 제품 문서와 분리해 둡니다.

## English

# Information Support App by the Intelligent Information Team

This app provides IT inquiry guidance from the Intelligent Information Team at the Korea Institute of Maritime and Fisheries Technology. It helps staff find answers to frequently asked questions, identify the responsible department, and route inquiries when the available materials do not provide an answer.

### Service Overview

The MVP answers questions only from approved FAQ materials and shows the supporting source and responsible department. If the materials do not contain an answer, the app withholds a response and routes the inquiry for follow-up.

The initial demo uses synthetic FAQ and department data. Inquiry handoff is demonstrated in the interface and is not connected to a live intake channel. Expanded security scenarios, Android packaging, and public-facing service are future scope.

### Service URL

- [Information Support App — Development Deployment](https://sage-fire-3127.gencow.app/)
- Gencow app ID: `sage-fire-3127` (`gencow.json`)

This is a development deployment URL, not a production service address.

### Product Documents

- [PRD](./PRD.md) — Requirements, scope, and change history
- [FAQ and Department Routing](./FAQ.md) — Question categories, answer sources, and responsible departments
- [MVP QA Checklist](./MVP-QA.md) — Success criteria and review results

### Review Spreadsheets

- [Intelligent Information Team Responsibilities and Contacts](./지능정보화팀-담당업무-연락처.xlsx)
- [Inquiry and Answer Review](../outputs/faq-review/문의-답변-검토.xlsx)

These spreadsheets serve different purposes: the team contact reference and answer review. Before sharing them in a public repository, check for personal information and mask it.

### Technical Documents

- [Gencow Development Guide](../gencow/README.md)
- [Gencow Security Guide](../gencow/SECURITY.md)

Gencow-specific development and security guidance is kept separate from product documentation.
