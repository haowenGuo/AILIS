<p align="center"><sub><a href="README.md">English</a> · <a href="README.zh-CN.md">中文</a> · <a href="README.ja.md">日本語</a> · <strong>한국어</strong> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a></sub></p>

<p align="center">
  <img src="docs/assets/home/ailis.webp" width="100%" alt="AILIS · 오픈 소스 데스크톱 AI 동반자">
</p>

<h3 align="center">오픈 소스 데스크톱 AI 어시스턴트</h3>

<p align="center">원하는 모델을 연결해 음성으로 대화하고, 지난 대화를 검색하거나 로컬 파일을 다룰 수 있습니다.</p>

<p align="center">
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-Setup-1.8.2-win-x64.exe"><img src="docs/assets/home/windows.svg" width="136" alt="Windows x64 · Setup"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-arm64.dmg"><img src="docs/assets/home/mac-arm64.svg" width="136" alt="macOS Apple Silicon"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-x64.dmg"><img src="docs/assets/home/mac-x64.svg" width="136" alt="macOS Intel"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-linux-x86_64.AppImage"><img src="docs/assets/home/linux.svg" width="136" alt="Linux x64 · AppImage"></a>
</p>

<p align="center"><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2"><strong>v1.8.2</strong></a> · <a href="#빠른-시작">시작하기</a> · <a href="docs/README.md">안내서</a> · <a href="#평가-결과">평가</a> · <a href="#기여하기">참여</a></p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/chat-ko-still.webp">
    <img src="docs/assets/home/chat-ko.webp" width="660" alt="AILIS가 일정표 두 개를 비교한 뒤 시연 날짜를 5월 14일에서 16일로 미룬 이유를 설명합니다.">
  </picture>
  <br><em>AILIS 1.8 데스크톱 채팅 화면과 예시 대화</em>
</p>

## 빠른 시작

1. 위에서 운영체제에 맞는 설치 파일을 선택하세요. [릴리스 페이지](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)에 포터블 버전, DEB, ZIP과 SHA-256 체크섬도 있습니다.
2. 트레이에서 제어판을 열고 [모델 연결과 권한](docs/guide/configuration.md)을 설정하세요. 연결을 확인하고 신뢰할 수 있는 작업 폴더를 선택하세요.
3. 바탕 화면의 Live2D 캐릭터를 두 번 클릭하면 채팅창이 열립니다.

로컬 음성 인식용 Whisper Small이 포함되어 있습니다. 온라인 모델과 원격 음성 합성에는 인터넷이 필요하며 비용이 발생할 수 있습니다. 대화, 첨부 파일, 도구 실행 결과가 모델 제공업체로 전송될 수 있습니다. [첫 실행 안내](docs/guide/desktop.md) · [릴리스 노트](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)

<details>
<summary><strong>예시: 두 일정표 비교하기</strong></summary>

같은 채팅창에 차례로 보내세요.

```text
초안: 5월 14일 시연, 5월 30일 출시.
수정안: 5월 16일 시연, 5월 30일 출시.
키보드 조작을 테스트할 시간이 이틀 더 필요해.
두 일정 중 어느 날짜가 바뀌었어?
```

```text
왜 바꿨지? 팀 공지를 두 문장으로 써 줘. 아직 보내지 마.
```

문서 두 개를 첨부한 후 이렇게 요청해도 됩니다.

> 두 일정표를 비교해서 날짜가 바뀐 부분만 원문과 함께 보여 줘. 두 파일은 그대로 둬.

</details>

## 주요 기능

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/moments-still.webp">
    <img src="docs/assets/home/moments.webp" width="100%" alt="손을 흔들고, 생각에 잠기고, 하품하는 AILIS.">
  </picture>
  <br><sub>내장 Live2D 동작 세 가지입니다. 배경은 시연용입니다.</sub>
</p>

**음성과 표정.** 짧은 답변은 음성으로 듣고 전체 내용은 채팅에서 읽을 수 있습니다. Live2D R12는 동작 21종과 표정 17종을 지원하며 소리에 맞춰 입을 움직입니다.

**대화 이어 가기.** 긴 대화는 요약하고 필요할 때 이전 메시지를 찾습니다. 작업 도중에도 질문에 답하거나 요청을 추가할 수 있습니다.

**도구 실행.** 호환되는 Codex 연결에서는 V3 프로토콜로 필요한 도구를 불러옵니다. 권한은 로컬에서 확인하며 Agent Lab에서 실행 기록을 살펴볼 수 있습니다. [작동 원리](docs/design/agent-runtime.md)

## 평가 결과

프로젝트 자체 실험 결과입니다. 설치 패키지 검증과 공식 순위는 별도로 집계합니다.

<img src="docs/assets/home/evaluations.svg" width="100%" alt="GAIA 147 / 165 (89.09%); LoCoMo 1315 / 1540 (85.39%); Terminal-Bench 2.1 70 / 78 (89.74%); Agents’ Last Exam 49.35 / 100 (n = 98).">

GAIA에서 126문항(76.36%)이 자동으로 일치했고, Codex가 기존 답변을 오프라인으로 재검토해 21문항(사선 부분)을 추가로 인정했습니다.<br>\* Terminal-Bench는 89개 중 78개 과제입니다. Agents’ Last Exam은 통과율이 아닌 평균 보상입니다.

<details>
<summary><strong>상세 결과와 채점 방식, 실험 보고서 보기</strong></summary>

| 평가 | 결과 | 범위 |
| --- | ---: | --- |
| [GAIA](docs/evaluation.md) | **89.09%** | 자동 채점 126문항 정답, Codex의 오프라인 답변 검토 후 총 147 / 165문항 정답 |
| [LoCoMo](docs/evaluation-locomo-20261218.md) | **85.39%** | 일반 질문 1,540개 중 1,315개 정답, 블라인드 평가 |
| [Terminal-Bench 2.1](README.md#how-does-the-agent-perform) | **89.74%** | 안전상 89개 중 11개를 제외하고 78개 중 70개 통과 |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | **49.35/100** | Docker 작업 98개의 부분 점수를 포함한 평균 보상 |

</details>

## 기여하기

로컬 빌드 및 테스트 방법은 [개발 가이드](docs/engineering/development.md)를 참고하세요. PR을 보내기 전에 [기여 가이드](CONTRIBUTING.md)를 읽어 주세요.

[이슈 목록](https://github.com/haowenGuo/AILIS/issues) · [버그 신고](https://github.com/haowenGuo/AILIS/issues/new?template=bug_report.yml) · [기능 제안](https://github.com/haowenGuo/AILIS/issues/new?template=feature_request.yml)

## 라이선스

소스 코드에는 [MIT 라이선스](LICENSE)가 적용됩니다. 캐릭터 리소스와 Live2D Cubism의 이용 조건은 [별도 안내](installer/R12-THIRD-PARTY-NOTICES.txt)를 참조하세요.
