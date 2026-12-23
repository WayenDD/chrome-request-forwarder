<div align="center">

<img src="./icons/icon128.png" width="76" alt="Request Forwarder">

# Request Forwarder (요청 포워딩 도우미)

**운영·스테이징 환경의 요청을 로컬이나 원하는 주소로 실시간 포워딩합니다.**  
로컬 개발 및 디버깅을 위해 설계된 미니멀한 Chrome MV3 확장 프로그램입니다.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-18181b?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-88%2B-18181b?style=flat-square)
[![Release](https://img.shields.io/badge/Release-v1.6.0-16a34a?style=flat-square)](https://github.com/WayenDD/chrome-request-forwarder/releases/tag/v1.6.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-52525b?style=flat-square)](./LICENSE)

[English](./README.md) | [简体中文](./README.zh-CN.md) | [日本語](./README.ja.md) | **한국어**

</div>

<p align="center">
  <img src="./docs/images/preview-overview.png" width="880" alt="Request Forwarder 라이트 및 다크 모드">
</p>

## 소개

마이크로서비스나 프론트엔드 리소스 하나를 로컬에서 디버깅할 때 별도의 프록시 도구를 켜거나 코드를 수정할 필요가 없습니다. Chrome 기본 `declarativeNetRequest` API를 기반으로 블로킹 없이, 외부 전송 없이, 100% 로컬에서 동작합니다.

## 주요 기능

- **2가지 포워딩 모드**
  - **접두사 치환(Prefix)**: 원본 주소와 대상 주소만 입력하면 경로와 쿼리 파라미터를 자동으로 유지합니다.
  - **정규식 치환(Regex)**: `regexFilter` 및 `regexSubstitution` 지원 (`$1` 입력 시 자동으로 `\1`로 변환).
- **규칙 이름 지정**: 각 규칙에 선택적으로 이름(최대 40자)을 붙일 수 있으며 목록, 휴지통, URL 테스트 결과에 표시됩니다. 이름이 없는 기존 규칙과도 완벽히 호환됩니다.
- **즉시 토글 & 3일 휴지통**: 개별 스위치 및 전체 마스터 스위치 제공. 삭제한 규칙은 3일간 휴지통에 보관되어 언제든 복원할 수 있습니다.
- **실시간 URL 테스트**: 하단 서랍에 URL을 붙여 넣으면 일치하는 규칙 이름과 실제 포워딩될 주소를 즉시 확인할 수 있습니다.
- **개별 오류 격리**: Chrome이 잘못된 규칙(예: 지원하지 않는 RE2 문법)을 거부하더라도 해당 규칙만 오류로 표시되고 나머지 규칙은 정상 동작합니다.
- **깔끔한 네이티브 UI**: 라이트 모드 중심의 모노크롬 디자인이며 `prefers-color-scheme: dark`로 다크 모드를 자동 지원합니다.
- **100% 로컬 저장**: 모든 규칙은 `chrome.storage.local`에만 저장되며 외부로 전송되지 않습니다.

<p align="center">
  <img src="./docs/images/preview-features.png" width="880" alt="규칙 편집기 및 URL 테스트">
</p>

## 설치 방법

### 방법 1: 릴리스 ZIP 다운로드 (권장)

1. [GitHub Releases](https://github.com/WayenDD/chrome-request-forwarder/releases/latest)에서 `request-forwarder-v1.6.0.zip`을 다운로드하고 압축을 풉니다.
2. Chrome(또는 Edge / Brave 등 Chromium 기반 브라우저)에서 `chrome://extensions/`로 이동합니다.
3. 오른쪽 상단의 **개발자 모드**를 켭니다.
4. **압축해제된 확장 프로그램을 로드합니다**를 클릭하고 `manifest.json`이 있는 폴더를 선택합니다.

### 방법 2: 소스에서 로드

```bash
git clone https://github.com/WayenDD/chrome-request-forwarder.git
```

위 2~4단계를 동일하게 진행하여 클론한 디렉터리를 선택하세요.

> 업데이트 시 폴더 파일을 덮어쓴 뒤 `chrome://extensions/`에서 **새로고침**을 누르면 기존 규칙이 그대로 유지됩니다.

## 사용법 및 예시

툴바 아이콘을 클릭하면 규칙 목록이 바로 열립니다. 상단 버튼으로 새 규칙을 추가하거나, 편집 아이콘 또는 **행을 더블클릭**하여 수정할 수 있습니다.

- **단축키**: `Enter` 저장, `Esc` 취소 / 돌아가기.
- **모드 잠금**: 기존 규칙 수정 시 모드(접두사 / 정규식)가 고정되어 불필요한 필드가 남는 것을 방지합니다.

### 접두사 치환

| 원본 요청 주소 | 포워딩 대상 |
| --- | --- |
| `https://test.example.com/api` | `http://localhost:8080/api` |
| `https://admin.example.com` | `http://localhost:8090` |
| `https://cdn.example.com/assets` | `http://localhost:5173/assets` |

예시: `https://test.example.com/api/user/1?x=2` → `http://localhost:8080/api/user/1?x=2`

### 경로 접두사 재작성 (정규식 불필요)

| 원본 요청 주소 | 포워딩 대상 |
| --- | --- |
| `https://staging.example.com/api-v1` | `http://localhost:8081/api` |

예시: `https://staging.example.com/api-v1/order/list` → `http://localhost:8081/api/order/list`

### 정규식 치환

`regexSubstitution`에서 캡처 그룹은 `\1`, `\2` 형식을 사용합니다 (`$1` 입력 시 `\1`로 자동 변환).

- **`regexFilter`**: `^https://test\.example\.com/api/v(\d+)/(.*)$`
- **`regexSubstitution`**: `http://localhost:8080/api/v\1/\2`

## 자주 묻는 질문

**Q: `https://` 페이지에서 `http://localhost`로 포워딩 시 차단됩니다.**  
브라우저의 혼합 콘텐츠(Mixed Content) 정책 때문입니다. 로컬 개발 서버에 HTTPS를 적용하거나 HTTP 페이지에서 테스트하세요.

**Q: CORS 오류가 발생합니다.**  
이 확장 프로그램은 요청 URL만 변경합니다. 응답 헤더는 로컬 서버가 반환하므로 로컬 개발 서버에서 CORS를 허용해야 합니다.

**Q: 정규식 규칙이 Chrome에서 거부됩니다.**  
`declarativeNetRequest`는 RE2 엔진을 사용하므로 전방 탐색 `(?=...)`, 후방 탐색 `(?<=...)`, 역참조 매칭은 지원하지 않습니다. 거부된 규칙은 목록에 원본 오류 메시지와 함께 표시됩니다.

## 권한 안내

| 권한 | 용도 |
| --- | --- |
| `declarativeNetRequest` | Chrome 기본 API를 통한 요청 리다이렉트 적용 |
| `storage` | 규칙 목록, 전체 스위치 상태 및 3일 휴지통 로컬 저장 |
| `<all_urls>` | 사용자가 지정한 모든 도메인 및 경로의 요청 매칭 |

## 라이선스

[MIT](./LICENSE) © 2026 WayenDD
