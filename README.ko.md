# AILIS

[v1.7.0 후보 버전](docs/releases/v1.7.0.md)은 화면과 백그라운드 서비스에 사용할 수 있는 편집 가능한 TypeScript 템플릿을 추가합니다. Whisper Small 오프라인 음성 인식은 계속 포함됩니다.

AILIS는 텍스트·음성 대화, 도구 기반 작업, 지속적인 컨텍스트와 R12 Live2D 아바타를 제공하는 데스크톱 앱입니다.

## 실행

저장소 루트에서 pnpm 10.33.0을 사용합니다.

```powershell
pnpm install --frozen-lockfile
pnpm desktop:dev
```

제어판에서 모델 서비스를 설정하세요. 음성, 이미지 및 외부 도구에는 별도 설정과 의존성이 필요합니다.

[중국어 매뉴얼](docs/README.md) · [English](README.md) · [기여 안내](CONTRIBUTING.md) · [License](LICENSE)

상세 기술 문서는 중국어로 통합 관리합니다. 외부 모델과 리소스에는 각각의 이용 조건이 적용됩니다.
